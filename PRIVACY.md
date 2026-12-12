# Sovra Privacy Policy

**Effective date:** 12 December 2026

Sovra is a non-custodial point-of-sale app for Solana Mobile. This policy describes what the app does with information when you request or pay a bill. It applies to the Android app distributed from the repository [github.com/Baheet18/sovra](https://github.com/Baheet18/sovra).

Sovra does not create an off-chain user account. It does not ask for your name, email, phone number, or government identity. It does not collect, transmit, or store your wallet private key, seed phrase, or any other signing secret.

## Who controls the app

The app is published from the public repository [github.com/Baheet18/sovra](https://github.com/Baheet18/sovra). Questions about this policy can be opened there.

## What stays in your wallet

Payments are signed with Mobile Wallet Adapter. Your wallet (Seed Vault, Phantom, Solflare, Backpack, or another compatible wallet) shows the transaction and signs it only if you approve. Sovra never holds the key that produces that signature, and it cannot move funds without that approval.

The public wallet address, a `.skr` name if one resolves, and whether that address holds a Seeker Genesis Token are read so the app can show who is connected and which fee tier applies. Those values are public blockchain data. They are used for the session on the device. They are not saved as a Sovra profile.

## What stays on the device

- **Camera.** The camera is used to scan a Sovra payment-pass QR code. The image is read on the device. Sovra does not upload camera frames.
- **Motion.** The accelerometer detects a shake that opens the scanner. Those samples are used on the device and are not stored or sent.
- **A local demo switch.** One boolean, `demo_sgt_enabled`, is stored on the device with MMKV so a reviewer can preview the Seeker Genesis holder tier. That switch is a local preview. It is not identity information and it is not written on-chain. Uninstalling the app removes it.

## What is sent to complete a payment

To quote a fiat amount and build a settlement, the app calls a stateless proxy. A request can include the fiat amount, the SPL mint you choose to pay with, the recipient’s public address, and the public address of the connected wallet. The proxy does not have user accounts, and it does not receive private keys.

The proxy uses that request to:

- read public market and pool data from CoinGecko (price, liquidity, and token risk flags), and
- read public Solana chain data through a public RPC, then return an unsigned transaction.

The default RPC is `https://api.mainnet-beta.solana.com`. You sign the transaction in your own wallet. Once it is submitted, the Solana ledger is public: addresses, amounts, token mints, and the signature can be read by anyone.

The proxy is not a custody service. It does not keep a profile of you. Hosting and RPC providers can still see ordinary technical data that any HTTPS or RPC request exposes, such as an IP address and the time of the request, under their own policies.

## CoinGecko

Token prices, pool liquidity, and token risk flags come from CoinGecko through the proxy. The app shows “Powered by CoinGecko” on the request and pay screens. CoinGecko’s own privacy policy applies to data they process.

## Children

Sovra is not directed at children under 13, and it does not knowingly collect personal information from them.

## Changes

If this policy changes, the updated version will replace this file in the repository, and the effective date above will change. Continued use of a build that links to the updated policy means you are using the app under that version.
