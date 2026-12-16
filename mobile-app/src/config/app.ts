/**
 * Centralized product & environment configuration.
 * Change APP_NAME and APP_TAGLINE here to rebrand the entire app (e.g. "Sovra").
 */
export const APP_NAME = 'Sovra'
export const APP_TAGLINE = 'Local-currency checkout powered by long-tail liquidity'
export const APP_SCHEME = 'sovra'
// Trailing slash so the wallet resolves icon.png on this site, not the host root.
export const APP_URI = 'https://baheet18.github.io/sovra/'
export const APP_ICON = 'icon.png'

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3001'

export const SOLANA_MAINNET_RPC =
  process.env.EXPO_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'
export const SEEKER_GENESIS_GROUP_MINT = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te'

/**
 * Warm Alabaster & Carbon design system
 */
export const THEME = {
  bg: '#F7F6F2', // Warm Alabaster
  surface: '#FFFFFF', // Pure White
  surfaceElevated: '#F0EFEA',
  carbon: '#111315', // Deep Carbon
  border: 'rgba(17, 19, 21, 0.08)',
  textPrimary: '#111315', // Carbon
  textSecondary: '#6B7280', // Warm Slate
  textMuted: '#9CA3AF',
  textOnCarbon: '#F7F6F2',
  emerald: '#16A34A', // Crisp Emerald
  emeraldDim: 'rgba(22, 163, 74, 0.10)',
  amber: '#D97706', // Warm Amber
  amberDim: 'rgba(217, 119, 6, 0.12)',
  crimson: '#DC2626', // Crimson
  crimsonDim: 'rgba(220, 38, 38, 0.10)',
} as const

export interface FiatCurrency {
  code: 'NGN' | 'USD' | 'EUR' | 'GBP' | 'KES'
  symbol: string
  name: string
}

export const SUPPORTED_CURRENCIES: FiatCurrency[] = [
  { code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'KES', symbol: 'KSh', name: 'Kenyan Shilling' },
]

export const COINGECKO_ATTRIBUTION = 'Powered by CoinGecko'
