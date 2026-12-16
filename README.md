# Sovra — Seeker-Native Local-Currency Checkout & Bill-Splitting Terminal

**Website:** [baheet18.github.io/sovra](https://baheet18.github.io/sovra/) · [Privacy](https://baheet18.github.io/sovra/privacy.html) · [Terms](https://baheet18.github.io/sovra/terms.html)

## Download the APK

**[Download the latest Sovra APK](https://github.com/Baheet18/sovra/releases/latest/download/app-release.apk)**

Install `app-release.apk` on a Solana Seeker or any Android device that can sideload a release build. This is the submission build. You do not need to compile the app to try checkout, QR scanning, or wallet connect.

## Judge Testing Utilities (Single-Device Evaluation)

A normal point-of-sale payment needs two devices, and the verified holder tier needs a physical Seeker Genesis Token. The release APK includes two controls so a reviewer can evaluate the full flow on one phone.

**Load Demo Bill (Scanner Screen).** Injects a sample invoice into the checkout drawer without a second screen showing a QR code. Use it to test CoinGecko DEX liquidity checks and Mobile Wallet Adapter signing immediately.

**Simulate Seeker Genesis Holder (Wallet & Identity Sheet).** Lets reviewers on a standard Android phone, or a wallet that does not hold a Genesis token, preview the verified Seeker Genesis holder tier and perk flow.

---

**Sovra** is a native Android point-of-sale and P2P payment app for the **Solana Seeker** ecosystem. Anyone can request money in their local fiat currency (`NGN`, `USD`, `EUR`, `GBP`, `KES`), and the payer settles using **any long-tail SPL token** in their wallet. **CoinGecko** underwrites liquidity and token security at the counter so the recipient receives **USDC** in one atomic transaction.

## Screenshots

![Request keypad](mockups/sovra_1_keypad_home.png)

![Payment pass QR](mockups/sovra_2_payment_pass.png)

![Camera QR scanner](mockups/sovra_3_camera_scanner.png)

![Checkout drawer](mockups/sovra_4_checkout_drawer.png)

## Local setup

No live API keys are committed. Copy the example env files and fill in your own values locally. `.env` files are gitignored. `.env.example` files are safe to commit because they only contain placeholders.

### 1. Start `api-proxy`

```bash
cd api-proxy
cp .env.example .env
npm install
npm run build && npm start
```

`api-proxy/.env.example` documents every server variable. After you copy it, edit `.env` only on your machine:

| Variable | Example value | Notes |
| --- | --- | --- |
| `COINGECKO_API_KEY` | `your_key_here` | Replace the placeholder with your own key. Never commit the real value. |
| `COINGECKO_PLAN` | `pro` | Use `pro` or `demo`. The proxy falls back from Pro to Demo on `401`/`403`. |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | RPC used to read mint authorities and build the USDC settlement transaction. |
| `PORT` | `3001` | Local listen port. Render sets the same value. |

The CoinGecko key stays on the server. The mobile app never receives it.

`render.yaml` at the repo root deploys this proxy as the Render web service `sovra-api-proxy` (`rootDir: api-proxy`). Set `COINGECKO_API_KEY` in the Render dashboard (`sync: false`). The blueprint sets `COINGECKO_PLAN=pro` and the public mainnet RPC. Render assigns `PORT`; locally the proxy still defaults to `3001`. The build command installs dev dependencies so `tsc` is available when `NODE_ENV=production`.

### 2. Run `mobile-app` on Android

```bash
cd mobile-app
cp .env.example .env
npm install
npx expo run:android
```

`mobile-app/.env.example` only has public client settings:

- `EXPO_PUBLIC_API_URL` — `http://localhost:3001` for a local proxy, a LAN IP, or your deployed HTTPS proxy. For a USB device, `adb reverse tcp:3001 tcp:3001` lets the phone reach localhost.
- `EXPO_PUBLIC_SOLANA_RPC_URL` — defaults to `https://api.mainnet-beta.solana.com`.

Leave both unset to use those same defaults in code. Do not add `COINGECKO_API_KEY` to the mobile env.

The Android project is a native Expo app (`expo run:android` / `expo prebuild -p android`), package `com.sovra.app`, with the camera permission declared for QR scanning.

## How CoinGecko API is used

CoinGecko is the pricing and underwriting source. `api-proxy` holds the key and calls CoinGecko. The app only talks to the proxy.

**Fiat conversion.** `GET /api/rates` calls CoinGecko `/simple/price` for `usd-coin` and `solana` against `ngn`, `usd`, `eur`, `gbp`, and `kes`. The keypad divides the fiat amount by the USDC rate so the payer sees the exact USDC the recipient will receive. Rates refresh about every 30 seconds.

**On-chain DEX pool liquidity.** `POST /api/evaluate-tokens` looks up each SPL mint the payer holds:

- `/onchain/networks/solana/tokens/multi/{addresses}` for price, 24h volume, and reserve
- `/onchain/networks/solana/tokens/{address}/pools` for the deepest DEX pool's USD liquidity

Tiers at the counter:

- **`INSTANT_CLEAR`:** top pool liquidity above $25,000 and no blocking risk flags
- **`CAUTION`:** liquidity between $5,000 and $25,000, or a minor risk flag
- **`ILLIQUID_BLOCKED`:** liquidity under $5,000, no price, or unindexed — checkout is blocked before the payer signs

**Token security checks.** The same evaluation reads `/onchain/networks/solana/tokens/{address}/info` for honeypot flags, GT score, and reported mint or freeze authority, then compares that with the on-chain mint account. Active mint authority, freeze authority, honeypot flags, a low GT score, or a payment that is large relative to pool depth downgrade or block the token. Canonical USDC, USDT, and wSOL are treated as known assets.

**In-app attribution.** Responses include `attribution: "Powered by CoinGecko"`. The app renders that line through `CoinGeckoFooter` (`COINGECKO_ATTRIBUTION` in `mobile-app/src/config/app.ts`) on the request and pay screens.

## How Solana Mobile is used

Sovra is built as a native Android Expo app, not a web wrapper. `app.json` sets the Android package, adaptive icon, and `expo-camera` permission. `npx expo run:android` compiles the dev client and release APK against the Solana Mobile libraries.

**Mobile Wallet Adapter connect and sign.** `MobileWalletProvider` from `@wallet-ui/react-native-kit` wraps the app with the identity name `Sovra`, URI `https://baheet18.github.io/sovra/`, and icon `icon.png` on that site. Connect uses `useMobileWallet().connect()`. Sign-in uses `signIn()` with a statement that verifies the `.skr` identity. Checkout uses `@solana-mobile/mobile-wallet-adapter-protocol` `transact`: `authorize` on `solana:mainnet` with that same identity, then `signAndSendTransactions` for the base64 versioned transaction from `api-proxy`. Wallets show Sovra and that website on the approval sheet. Seed Vault, Phantom, Solflare, Backpack, and Fake Wallet can all complete that flow.

**`.skr` domain resolution.** `@solana-mobile/skr-domain` forward-resolves a SeekerID (`resolveSkrDomain`) to a wallet address and reverse-resolves the connected wallet (`getPrimarySkrDomain`, `getSkrDomains`). If the Solana Mobile lookup fails, `@onsol/tldparser` is the fallback. The header shows the `.skr` name once the wallet is connected.

**Seeker Genesis Token verification.** After connect, `@solana-mobile/skr-genesis-token` `getSeekerGenesisTokens` checks the Token-2022 Seeker Genesis Token mint `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te`. A local demo toggle covers non-Seeker test devices. The header sheet shows whether the wallet holds a real SGT.

**Camera QR scanning.** The pay screen uses `expo-camera` `CameraView` with `barcodeTypes: ['qr']`. Scanning a Sovra payment pass opens the liquidity checkout for that bill.

**Shake-to-scan.** On the home screen, `expo-sensors` `Accelerometer` samples every 100ms. A shake (vector magnitude above 1.85, debounced by 2 seconds) opens `/pay` so the cashier can start a scan without tapping.

**Haptic feedback.** `expo-haptics` fires a light impact on keypad taps, a medium impact when a shake opens the scanner or a QR code is read, a warning notification when a token is `CAUTION` or `ILLIQUID_BLOCKED`, and success or error notifications when the signed settlement completes or fails.

## Architecture

```text
sovra/
├── render.yaml         # Render web service sovra-api-proxy
├── api-proxy/          # Node.js + Express + TypeScript proxy (holds COINGECKO_API_KEY)
│   ├── src/
│   │   ├── index.ts    # /health, /api/rates, /api/evaluate-tokens, /api/build-payment
│   │   ├── coingecko.ts# Pro / Demo / keyless client with 401/403 fallback
│   │   └── cache.ts    # 30-second in-memory TTL cache
│   └── .env.example
└── mobile-app/         # Native Android Expo / React Native app
    ├── .env.example
    └── src/
        ├── config/app.ts             # Branding, MWA identity URI, CoinGecko attribution
        ├── services/api.ts           # Typed api-proxy client
        ├── services/seeker.ts        # MWA signing, .skr resolution, SGT check, SPL balances
        ├── context/SeekerSessionContext.tsx
        ├── components/
        │   ├── SeekerHeader.tsx      # Wordmark, .skr pill, Seeker Genesis sheet
        │   └── CoinGeckoFooter.tsx   # "Powered by CoinGecko" attribution
        └── app/
            ├── index.tsx             # Keypad, shake-to-scan, payment-pass QR
            └── pay.tsx               # Camera scanner, liquidity checkout, receipt
```

## Verified mainnet settlements

- **SOL → USDC atomic checkout:** [`5AF7T5pt...tpw8J`](https://explorer.solana.com/tx/5AF7T5pt8Mr5hMHiMfwCb7RKw2WPMpLbWWkVtnMtCBrKsuBe3CRTAJAsPgk15fHpvaggGpp1REpNcNHmDiHtpw8J) (settled `+0.073200 USDC` to the recipient)
- **BONK → USDC long-tail settlement:** [`Et4fnw44...u82Zdqg`](https://explorer.solana.com/tx/Et4fnw44WQUMtnW6HxfkTN2NhELpznnAh7gmk5CdjLuMrgAK6t7K7QFX875y5tUMUg5P8CY7jX41bHHLu82Zdqg) (`-1,123.5088 BONK` → `+0.002200 USDC` to the recipient in one atomic Jupiter `ExactOut` swap)

Powered by CoinGecko.
