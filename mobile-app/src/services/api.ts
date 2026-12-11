import { API_BASE_URL } from '@/config/app'

export type SafetyTier = 'INSTANT_CLEAR' | 'CAUTION' | 'ILLIQUID_BLOCKED'

export interface RatesResponse {
  base: string
  vsCurrencies: string[]
  rates: Record<string, number>
  solRates: Record<string, number>
  updatedAt: string
  attribution: string
}

export interface EvaluatedToken {
  mint: string
  symbol: string
  name: string
  logoUri: string | null
  priceUsd: number
  volume24hUsd: number
  topPoolLiquidityUsd: number
  mintAuthorityRisk: boolean
  freezeAuthorityRisk: boolean
  riskFlags: string[]
  safetyTier: SafetyTier
}

export interface EvaluateTokensResponse {
  tokens: EvaluatedToken[]
  targetUsdAmount: number
  attribution: string
}

export interface BuildPaymentRequest {
  payerPubkey: string
  recipientPubkey: string
  inputMint: string
  inputAmountAtomic: string
  targetUsdcAtomic: string
}

export interface BuildPaymentResponse {
  serializedTxBase64: string
  quoteSummary: {
    mode: 'DIRECT_USDC' | 'JUPITER_EXACT_OUT'
    inputMint: string
    outputMint: string
    inAmount: string
    outAmount: string
    priceImpactPct: string
    recipientUsdcAta: string
    routes?: string[]
  }
}

export async function fetchRates(
  vsCurrencies = 'ngn,usd,eur,gbp,kes'
): Promise<RatesResponse> {
  const res = await fetch(
    `${API_BASE_URL}/api/rates?vs_currencies=${encodeURIComponent(vsCurrencies)}`
  )
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Rates fetch failed (${res.status}): ${body.slice(0, 120)}`)
  }
  return res.json() as Promise<RatesResponse>
}

export async function evaluateTokens(
  mints: string[],
  targetUsdAmount: number
): Promise<EvaluateTokensResponse> {
  const res = await fetch(`${API_BASE_URL}/api/evaluate-tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mints, targetUsdAmount }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Token evaluation failed (${res.status}): ${body.slice(0, 120)}`)
  }
  return res.json() as Promise<EvaluateTokensResponse>
}

export async function buildPayment(
  payload: BuildPaymentRequest
): Promise<BuildPaymentResponse> {
  const res = await fetch(`${API_BASE_URL}/api/build-payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Build payment failed (${res.status}): ${body.slice(0, 160)}`)
  }
  return res.json() as Promise<BuildPaymentResponse>
}
