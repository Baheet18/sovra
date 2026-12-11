import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import {
  Connection,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  getMint,
} from '@solana/spl-token';
import { fetchCoinGecko } from './coingecko';
import { TtlCache } from './cache';

const PORT = Number(process.env.PORT || 3001);
const DEFAULT_SOLANA_RPC_URL = 'https://api.mainnet-beta.solana.com';

function resolveSolanaRpcUrl(): string {
  const raw = (process.env.SOLANA_RPC_URL || '').trim().replace(/^['"]|['"]$/g, '');
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw) {
    console.warn(
      '[sovra] Ignoring SOLANA_RPC_URL because it does not start with http:// or https://. Using the public mainnet RPC.'
    );
  }
  return DEFAULT_SOLANA_RPC_URL;
}

const SOLANA_RPC_URL = resolveSolanaRpcUrl();

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_DECIMALS = 6;

// Regulated canonical stablecoins whose issuer freeze authority is expected
const CANONICAL_SAFE_MINTS = new Set<string>([
  USDC_MINT,
  WSOL_MINT,
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

const connection = new Connection(SOLANA_RPC_URL, 'confirmed');
const evaluationCache = new TtlCache<EvaluatedToken[]>(30_000);

export type SafetyTier = 'INSTANT_CLEAR' | 'CAUTION' | 'ILLIQUID_BLOCKED';

export interface EvaluatedToken {
  mint: string;
  symbol: string;
  name: string;
  logoUri: string | null;
  priceUsd: number;
  volume24hUsd: number;
  topPoolLiquidityUsd: number;
  mintAuthorityRisk: boolean;
  freezeAuthorityRisk: boolean;
  riskFlags: string[];
  safetyTier: SafetyTier;
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'sovra-api-proxy',
    plan: process.env.COINGECKO_PLAN || 'pro',
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/rates?vs_currencies=ngn,usd,eur,gbp,kes
 * Queries CoinGecko /simple/price for USDC and SOL and returns normalized fiat rates.
 */
app.get('/api/rates', async (req: Request, res: Response) => {
  try {
    const rawCurrencies =
      typeof req.query.vs_currencies === 'string' && req.query.vs_currencies.trim()
        ? req.query.vs_currencies
        : 'ngn,usd,eur,gbp,kes';

    const currencies = rawCurrencies
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter((c) => /^[a-z]{3,5}$/.test(c));

    if (currencies.length === 0) {
      res.status(400).json({ error: 'No valid vs_currencies provided' });
      return;
    }

    const queryList = currencies.join(',');
    const data = await fetchCoinGecko<Record<string, Record<string, number>>>(
      `/simple/price?ids=usd-coin,solana&vs_currencies=${encodeURIComponent(queryList)}`
    );

    const usdcRates = data['usd-coin'] ?? {};
    const solRates = data['solana'] ?? {};

    const normalizedRates: Record<string, number> = {};
    for (const currency of currencies) {
      const rate = usdcRates[currency];
      if (typeof rate === 'number' && rate > 0) {
        normalizedRates[currency] = rate;
      }
    }

    res.json({
      base: 'usd-coin',
      vsCurrencies: currencies,
      rates: normalizedRates,
      solRates,
      updatedAt: new Date().toISOString(),
      attribution: 'Powered by CoinGecko',
    });
  } catch (error) {
    console.error('[/api/rates] Error:', error);
    res.status(502).json({
      error: 'Failed to fetch live exchange rates from CoinGecko',
      details: error instanceof Error ? error.message : String(error),
    });
  }
});

interface OnChainTokenMultiItem {
  id?: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    image_url?: string | null;
    price_usd?: string | null;
    volume_usd?: { h24?: string | null };
    total_reserve_in_usd?: string | null;
  };
}

interface OnChainPoolItem {
  attributes?: {
    name?: string;
    reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
  };
}

interface OnChainTokenInfo {
  data?: {
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      image_url?: string | null;
      gt_score?: number | null;
      is_honeypot?: boolean | string | null;
      mint_authority?: string | boolean | null;
      freeze_authority?: string | boolean | null;
    };
  };
}

function isAuthorityActive(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return (
    normalized.length > 0 &&
    !['no', 'false', 'none', 'disabled', 'null', 'unknown'].includes(normalized)
  );
}

function isHoneypotFlagged(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'yes' || normalized === 'true';
}

function computeSafetyTier(
  topPoolLiquidityUsd: number,
  priceUsd: number,
  mintAuthorityRisk: boolean,
  freezeAuthorityRisk: boolean,
  hasMinorFlag: boolean
): SafetyTier {
  if (topPoolLiquidityUsd < 5000 || priceUsd <= 0) {
    return 'ILLIQUID_BLOCKED';
  }
  if (
    topPoolLiquidityUsd > 25000 &&
    !mintAuthorityRisk &&
    !freezeAuthorityRisk &&
    !hasMinorFlag
  ) {
    return 'INSTANT_CLEAR';
  }
  return 'CAUTION';
}

/**
 * POST /api/evaluate-tokens
 * Accepts { mints: string[], targetUsdAmount: number }
 * Evaluates each token using CoinGecko On-Chain multi, pools, and info endpoints.
 */
app.post('/api/evaluate-tokens', async (req: Request, res: Response) => {
  try {
    const body = req.body as { mints?: unknown; targetUsdAmount?: unknown };
    if (!Array.isArray(body.mints) || body.mints.length === 0) {
      res.status(400).json({ error: 'mints must be a non-empty array of strings' });
      return;
    }

    const mints = Array.from(
      new Set(
        body.mints
          .filter((m): m is string => typeof m === 'string')
          .map((m) => m.trim())
          .filter((m) => m.length >= 32 && m.length <= 44)
      )
    );

    if (mints.length === 0) {
      res.status(400).json({ error: 'No valid Solana mint addresses provided' });
      return;
    }

    const targetUsdAmount =
      typeof body.targetUsdAmount === 'number' && body.targetUsdAmount > 0
        ? body.targetUsdAmount
        : 0;

    const cacheKey = `${mints.slice().sort().join(',')}:${targetUsdAmount}`;
    const cached = evaluationCache.get(cacheKey);
    if (cached) {
      res.json({
        tokens: cached,
        targetUsdAmount,
        attribution: 'Powered by CoinGecko',
      });
      return;
    }

    // 1. Batch fetch token market data from /onchain/networks/solana/tokens/multi/{addresses}
    const multiMap = new Map<string, OnChainTokenMultiItem['attributes']>();
    for (let i = 0; i < mints.length; i += 30) {
      const batch = mints.slice(i, i + 30);
      try {
        const multiRes = await fetchCoinGecko<{ data?: OnChainTokenMultiItem[] }>(
          `/onchain/networks/solana/tokens/multi/${batch.join(',')}`
        );
        for (const item of multiRes.data ?? []) {
          const addr = item.attributes?.address;
          if (addr) {
            multiMap.set(addr, item.attributes);
          }
        }
      } catch (err) {
        console.warn('[/api/evaluate-tokens] multi fetch warning:', err);
      }
    }

    // 2. Inspect top DEX pools, Token Info security flags, and on-chain authorities
    const evaluated: EvaluatedToken[] = await Promise.all(
      mints.map(async (mint): Promise<EvaluatedToken> => {
        const base = multiMap.get(mint);
        let topPoolLiquidityUsd = Number(base?.total_reserve_in_usd ?? 0) || 0;
        let volume24hUsd = Number(base?.volume_usd?.h24 ?? 0) || 0;
        let priceUsd = Number(base?.price_usd ?? 0) || 0;
        let symbol = base?.symbol || (mint === WSOL_MINT ? 'SOL' : mint.slice(0, 4));
        let name = base?.name || (mint === WSOL_MINT ? 'Solana' : 'Unknown Token');
        let logoUri: string | null = base?.image_url ?? null;

        const [poolsResult, infoResult, mintAccountResult] = await Promise.allSettled([
          fetchCoinGecko<{ data?: OnChainPoolItem[] }>(
            `/onchain/networks/solana/tokens/${mint}/pools`
          ),
          fetchCoinGecko<OnChainTokenInfo>(
            `/onchain/networks/solana/tokens/${mint}/info`
          ),
          CANONICAL_SAFE_MINTS.has(mint)
            ? Promise.resolve(null)
            : getMint(connection, new PublicKey(mint)),
        ]);

        if (poolsResult.status === 'fulfilled') {
          const pools = poolsResult.value.data ?? [];
          if (pools.length > 0) {
            const bestReserve = pools.reduce((max, pool) => {
              const reserve = Number(pool.attributes?.reserve_in_usd ?? 0) || 0;
              return reserve > max ? reserve : max;
            }, 0);
            if (bestReserve > 0) {
              topPoolLiquidityUsd = bestReserve;
            }
            if (volume24hUsd === 0) {
              volume24hUsd = Number(pools[0]?.attributes?.volume_usd?.h24 ?? 0) || 0;
            }
          }
        }

        const riskFlags: string[] = [];
        let mintAuthorityRisk = false;
        let freezeAuthorityRisk = false;
        let hasMinorFlag = false;

        if (infoResult.status === 'fulfilled') {
          const attrs = infoResult.value.data?.attributes;
          if (attrs) {
            if (attrs.image_url && !logoUri) logoUri = attrs.image_url;
            if (attrs.symbol && symbol === mint.slice(0, 4)) symbol = attrs.symbol;
            if (attrs.name && name === 'Unknown Token') name = attrs.name;

            if (!CANONICAL_SAFE_MINTS.has(mint)) {
              if (isAuthorityActive(attrs.mint_authority)) {
                mintAuthorityRisk = true;
                riskFlags.push('Active Mint Authority');
              }
              if (isAuthorityActive(attrs.freeze_authority)) {
                freezeAuthorityRisk = true;
                riskFlags.push('Active Freeze Authority');
              }
              if (isHoneypotFlagged(attrs.is_honeypot)) {
                hasMinorFlag = true;
                riskFlags.push('Honeypot Risk');
              }
              if (typeof attrs.gt_score === 'number' && attrs.gt_score < 50) {
                hasMinorFlag = true;
                riskFlags.push(`Low GT Score (${attrs.gt_score})`);
              }
            }
          }
        }

        if (mintAccountResult.status === 'fulfilled' && mintAccountResult.value) {
          const onChainMint = mintAccountResult.value;
          if (onChainMint.mintAuthority && !mintAuthorityRisk) {
            mintAuthorityRisk = true;
            riskFlags.push('On-chain Mint Authority Active');
          }
          if (onChainMint.freezeAuthority && !freezeAuthorityRisk) {
            freezeAuthorityRisk = true;
            riskFlags.push('On-chain Freeze Authority Active');
          }
        }

        if (mint === USDC_MINT && priceUsd <= 0) {
          priceUsd = 1;
          symbol = 'USDC';
          name = 'USD Coin';
        }

        if (topPoolLiquidityUsd < 5000) {
          riskFlags.push('Thin DEX Liquidity (<$5k)');
        } else if (topPoolLiquidityUsd <= 25000) {
          riskFlags.push('Moderate Liquidity ($5k-$25k)');
        }

        if (targetUsdAmount > 0 && topPoolLiquidityUsd > 0) {
          const depthRatio = targetUsdAmount / topPoolLiquidityUsd;
          if (depthRatio > 0.05) {
            hasMinorFlag = true;
            riskFlags.push('High Slippage vs Pool Depth');
          }
        }

        const safetyTier = computeSafetyTier(
          topPoolLiquidityUsd,
          priceUsd,
          mintAuthorityRisk,
          freezeAuthorityRisk,
          hasMinorFlag
        );

        return {
          mint,
          symbol,
          name,
          logoUri,
          priceUsd,
          volume24hUsd,
          topPoolLiquidityUsd,
          mintAuthorityRisk,
          freezeAuthorityRisk,
          riskFlags,
          safetyTier,
        };
      })
    );

    evaluationCache.set(cacheKey, evaluated);
    res.json({
      tokens: evaluated,
      targetUsdAmount,
      attribution: 'Powered by CoinGecko',
    });
  } catch (error) {
    console.error('[/api/evaluate-tokens] Error:', error);
    res.status(500).json({
      error: 'Failed to evaluate tokens',
      details: error instanceof Error ? error.message : String(error),
    });
  }
});

/**
 * POST /api/build-payment
 * Builds either a direct unsigned USDC SPL VersionedTransaction or an atomic
 * Jupiter v6 ExactOut swap-and-transfer settling exact USDC to recipientPubkey.
 */
app.post('/api/build-payment', async (req: Request, res: Response) => {
  try {
    const {
      payerPubkey,
      recipientPubkey,
      inputMint,
      inputAmountAtomic,
      targetUsdcAtomic,
    } = req.body as {
      payerPubkey?: string;
      recipientPubkey?: string;
      inputMint?: string;
      inputAmountAtomic?: string | number;
      targetUsdcAtomic?: string | number;
    };

    if (!payerPubkey || !recipientPubkey || !inputMint || !targetUsdcAtomic) {
      res.status(400).json({
        error:
          'payerPubkey, recipientPubkey, inputMint, and targetUsdcAtomic are required',
      });
      return;
    }

    const payer = new PublicKey(payerPubkey);
    const recipient = new PublicKey(recipientPubkey);
    const usdcMintKey = new PublicKey(USDC_MINT);
    const targetAmountBigInt = BigInt(targetUsdcAtomic);

    if (targetAmountBigInt <= 0n) {
      res.status(400).json({ error: 'targetUsdcAtomic must be positive' });
      return;
    }

    const recipientUsdcAta = getAssociatedTokenAddressSync(usdcMintKey, recipient);

    if (inputMint === USDC_MINT) {
      const payerUsdcAta = getAssociatedTokenAddressSync(usdcMintKey, payer);
      const { blockhash } = await connection.getLatestBlockhash('confirmed');

      const instructions = [
        createAssociatedTokenAccountIdempotentInstruction(
          payer,
          recipientUsdcAta,
          recipient,
          usdcMintKey
        ),
        createTransferCheckedInstruction(
          payerUsdcAta,
          usdcMintKey,
          recipientUsdcAta,
          payer,
          targetAmountBigInt,
          USDC_DECIMALS
        ),
      ];

      const messageV0 = new TransactionMessage({
        payerKey: payer,
        recentBlockhash: blockhash,
        instructions,
      }).compileToV0Message();

      const tx = new VersionedTransaction(messageV0);
      const serializedTxBase64 = Buffer.from(tx.serialize()).toString('base64');

      res.json({
        serializedTxBase64,
        quoteSummary: {
          mode: 'DIRECT_USDC',
          inputMint: USDC_MINT,
          outputMint: USDC_MINT,
          inAmount: targetAmountBigInt.toString(),
          outAmount: targetAmountBigInt.toString(),
          priceImpactPct: '0',
          recipientUsdcAta: recipientUsdcAta.toBase58(),
        },
      });
      return;
    }

    // Jupiter Swap v1 ExactOut swap settling directly to recipient's USDC ATA
    const quoteUrl = new URL('https://lite-api.jup.ag/swap/v1/quote');
    quoteUrl.searchParams.set('inputMint', inputMint);
    quoteUrl.searchParams.set('outputMint', USDC_MINT);
    quoteUrl.searchParams.set('amount', targetAmountBigInt.toString());
    quoteUrl.searchParams.set('swapMode', 'ExactOut');
    quoteUrl.searchParams.set('slippageBps', '100');

    const quoteRes = await fetch(quoteUrl.toString());
    if (!quoteRes.ok) {
      const errText = await quoteRes.text().catch(() => '');
      res.status(502).json({
        error: `Jupiter quote failed (${quoteRes.status})`,
        details: errText.slice(0, 300),
      });
      return;
    }

    const quoteResponse = (await quoteRes.json()) as {
      inAmount?: string;
      outAmount?: string;
      priceImpactPct?: string;
      routePlan?: Array<{ swapInfo?: { label?: string } }>;
    };

    const swapRes = await fetch('https://lite-api.jup.ag/swap/v1/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quoteResponse,
        userPublicKey: payer.toBase58(),
        destinationTokenAccount: recipientUsdcAta.toBase58(),
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
    });

    if (!swapRes.ok) {
      const errText = await swapRes.text().catch(() => '');
      res.status(502).json({
        error: `Jupiter swap build failed (${swapRes.status})`,
        details: errText.slice(0, 300),
      });
      return;
    }

    const swapData = (await swapRes.json()) as { swapTransaction?: string };
    if (!swapData.swapTransaction) {
      res.status(502).json({ error: 'Jupiter swap returned no swapTransaction' });
      return;
    }

    res.json({
      serializedTxBase64: swapData.swapTransaction,
      quoteSummary: {
        mode: 'JUPITER_EXACT_OUT',
        inputMint,
        outputMint: USDC_MINT,
        inAmount: quoteResponse.inAmount ?? String(inputAmountAtomic ?? '0'),
        outAmount: quoteResponse.outAmount ?? targetAmountBigInt.toString(),
        priceImpactPct: quoteResponse.priceImpactPct ?? '0',
        recipientUsdcAta: recipientUsdcAta.toBase58(),
        routes: (quoteResponse.routePlan ?? [])
          .map((r) => r.swapInfo?.label)
          .filter(Boolean),
      },
    });
  } catch (error) {
    console.error('[/api/build-payment] Error:', error);
    res.status(500).json({
      error: 'Failed to build payment transaction',
      details: error instanceof Error ? error.message : String(error),
    });
  }
});

app.listen(PORT, () => {
  console.log(`Sovra api-proxy listening on http://localhost:${PORT}`);
});
