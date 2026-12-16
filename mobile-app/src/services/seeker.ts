import { TldParser } from '@onsol/tldparser'
import {
  getPrimarySkrDomain,
  getSkrDomains,
  normalizeSkrName,
  resolveSkrDomain,
} from '@solana-mobile/skr-domain'
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { transact } from '@solana-mobile/mobile-wallet-adapter-protocol'
import { address, createSolanaRpc } from '@solana/kit'
import { TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'

import { APP_ICON, APP_NAME, APP_URI, SOLANA_MAINNET_RPC, WSOL_MINT } from '@/config/app'

const kitRpc = createSolanaRpc(SOLANA_MAINNET_RPC)
const web3Connection = new Connection(SOLANA_MAINNET_RPC, 'confirmed')
const tldParser = new TldParser(web3Connection)

export interface WalletTokenBalance {
  mint: string
  uiAmount: number
  amountAtomic: string
  decimals: number
}

export function ellipsify(str: string, len = 4): string {
  if (str.length <= len * 2 + 3) return str
  return `${str.slice(0, len)}...${str.slice(-len)}`
}

export function isValidSolanaPubkey(value: string): boolean {
  try {
    new PublicKey(value.trim())
    return true
  } catch {
    return false
  }
}

/**
 * Forward-resolves a .skr SeekerID domain to a Solana wallet address.
 * Uses @solana-mobile/skr-domain first, with @onsol/tldparser fallback.
 */
export async function resolveSkrToAddress(input: string): Promise<string | null> {
  const trimmed = input.trim().toLowerCase()
  if (!trimmed) return null
  if (isValidSolanaPubkey(trimmed)) return trimmed

  try {
    const normalized = normalizeSkrName(trimmed)
    const resolved = await resolveSkrDomain(kitRpc, normalized)
    if (resolved?.owner) {
      return resolved.owner.toString()
    }
  } catch {
    // Fall through to @onsol/tldparser
  }

  try {
    const domainWithTld = trimmed.endsWith('.skr') ? trimmed : `${trimmed}.skr`
    const owner = await tldParser.getOwnerFromDomainTld(domainWithTld)
    if (owner) {
      return typeof owner === 'string' ? owner : owner.toBase58()
    }
  } catch {
    return null
  }

  return null
}

/**
 * Reverse-resolves a Solana wallet address to its primary .skr SeekerID.
 */
export async function resolveAddressToSkr(pubkey: string): Promise<string | null> {
  if (!pubkey) return null

  try {
    const addr = address(pubkey)
    const primary = await getPrimarySkrDomain(kitRpc, addr)
    if (primary) return primary
    const all = await getSkrDomains(kitRpc, addr)
    if (all.length > 0 && all[0]) return all[0]
  } catch {
    // Fall through to @onsol/tldparser
  }

  try {
    const domains = await tldParser.getParsedAllUserDomainsFromTld(
      new PublicKey(pubkey),
      'skr'
    )
    if (domains.length > 0 && domains[0]?.domain) {
      return domains[0].domain
    }
  } catch {
    return null
  }

  return null
}

/**
 * Checks whether the wallet holds a Seeker Genesis Token (Token-2022 SGT).
 */
export async function checkSeekerGenesisToken(pubkey: string): Promise<string[]> {
  if (!pubkey) return []
  try {
    const tokens = await getSeekerGenesisTokens(kitRpc, address(pubkey))
    return tokens.map((t) => t.mint.toString())
  } catch {
    return []
  }
}

/**
 * Fetches native SOL and all non-zero SPL token balances for a wallet.
 */
export async function fetchWalletBalances(
  pubkey: string
): Promise<WalletTokenBalance[]> {
  const owner = new PublicKey(pubkey)
  const balances: WalletTokenBalance[] = []

  const [lamports, tokenAccounts] = await Promise.all([
    web3Connection.getBalance(owner, 'confirmed'),
    web3Connection.getParsedTokenAccountsByOwner(owner, {
      programId: TOKEN_PROGRAM_ID,
    }),
  ])

  if (lamports > 0) {
    balances.push({
      mint: WSOL_MINT,
      uiAmount: lamports / LAMPORTS_PER_SOL,
      amountAtomic: String(lamports),
      decimals: 9,
    })
  }

  for (const { account } of tokenAccounts.value) {
    const parsed = account.data.parsed?.info as
      | {
          mint?: string
          tokenAmount?: {
            amount?: string
            decimals?: number
            uiAmount?: number | null
          }
        }
      | undefined
    const mint = parsed?.mint
    const uiAmount = parsed?.tokenAmount?.uiAmount ?? 0
    const amountAtomic = parsed?.tokenAmount?.amount ?? '0'
    const decimals = parsed?.tokenAmount?.decimals ?? 0

    if (mint && uiAmount > 0) {
      balances.push({
        mint,
        uiAmount,
        amountAtomic,
        decimals,
      })
    }
  }

  return balances
}

/**
 * Launches Mobile Wallet Adapter (Seed Vault / Fake Wallet) to sign and send
 * a base64-encoded VersionedTransaction returned by api-proxy.
 */
export async function signAndSendBase64Transaction(
  serializedTxBase64: string,
  authToken?: string | null
): Promise<string> {
  const signatureBase64 = await transact(async (wallet) => {
    await wallet.authorize({
      chain: 'solana:mainnet',
      identity: { name: APP_NAME, uri: APP_URI, icon: APP_ICON },
      auth_token: authToken ?? undefined,
    })

    const result = await wallet.signAndSendTransactions({
      payloads: [serializedTxBase64],
    })

    const firstSig = result.signatures?.[0]
    if (!firstSig) {
      throw new Error('Wallet did not return a transaction signature')
    }
    return firstSig
  })

  // MWA returns base64-encoded signature bytes; convert to base58 for Solana Explorer
  const sigBytes = Buffer.from(signatureBase64, 'base64')
  return bs58.encode(sigBytes)
}
