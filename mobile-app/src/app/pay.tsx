import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CoinGeckoFooter } from '@/components/CoinGeckoFooter'
import { APP_NAME, SUPPORTED_CURRENCIES, THEME } from '@/config/app'
import { useSeekerSession } from '@/context/SeekerSessionContext'
import {
  buildPayment,
  EvaluatedToken,
  evaluateTokens,
  fetchRates,
  SafetyTier,
} from '@/services/api'
import {
  ellipsify,
  fetchWalletBalances,
  signAndSendBase64Transaction,
  WalletTokenBalance,
} from '@/services/seeker'

interface PaymentPass {
  v: number
  app?: string
  recipient: string
  skrName?: string
  fiatCurrency: string
  fiatAmount: number
  usdcAmount: number
  memo?: string
}

const DEMO_BILL: PaymentPass = {
  v: 1,
  app: APP_NAME,
  recipient: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
  skrName: 'lagos-cafe.skr',
  fiatCurrency: 'NGN',
  fiatAmount: 1500,
  usdcAmount: 1.1,
  memo: 'Espresso & Croissant',
}

function formatTokenQty(amount: number): string {
  if (amount >= 10_000) return Math.round(amount).toLocaleString()
  if (amount >= 1) return amount.toFixed(2)
  if (amount >= 0.001) return amount.toFixed(4)
  return amount.toFixed(6)
}

function getTierBadge(tier: SafetyTier) {
  switch (tier) {
    case 'INSTANT_CLEAR':
      return {
        label: 'Instant Clear',
        dotColor: THEME.emerald,
        textColor: THEME.emerald,
        bgColor: THEME.emeraldDim,
      }
    case 'CAUTION':
      return {
        label: 'Thin Pool · Caution',
        dotColor: THEME.amber,
        textColor: THEME.amber,
        bgColor: THEME.amberDim,
      }
    case 'ILLIQUID_BLOCKED':
      return {
        label: 'Illiquid · Blocked',
        dotColor: THEME.crimson,
        textColor: THEME.crimson,
        bgColor: THEME.crimsonDim,
      }
  }
}

export default function PayScannerScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { address, connected, isSeekerVerified, setWalletSheetVisible } =
    useSeekerSession()
  const [permission, requestPermission] = useCameraPermissions()

  const [bill, setBill] = useState<PaymentPass | null>(null)
  const [selectedMint, setSelectedMint] = useState<string | null>(null)
  const [isPaying, setIsPaying] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  const [txSignature, setTxSignature] = useState<string | null>(null)
  const [paidSummary, setPaidSummary] = useState<string | null>(null)

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      requestPermission().catch(() => {})
    }
  }, [permission, requestPermission])

  const handleQrScanned = ({ data }: { data: string }) => {
    if (bill) return
    try {
      const parsed = JSON.parse(data) as PaymentPass
      if (!parsed.recipient || typeof parsed.usdcAmount !== 'number') {
        return
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
      setBill(parsed)
      setSelectedMint(null)
      setPayError(null)
      setTxSignature(null)
      setPaidSummary(null)
    } catch {
      // Ignore unrelated QR codes
    }
  }

  const handleLoadDemoBill = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    setBill(DEMO_BILL)
    setSelectedMint(null)
    setPayError(null)
    setTxSignature(null)
    setPaidSummary(null)
  }

  const { data: ratesData } = useQuery({
    queryKey: ['coingecko-rates'],
    queryFn: () => fetchRates('ngn,usd,eur,gbp,kes'),
    staleTime: 30_000,
  })

  const {
    data: walletEval,
    isLoading: evalLoading,
    isFetching: evalFetching,
    refetch: refetchEval,
  } = useQuery({
    queryKey: ['wallet-eval', address, bill?.usdcAmount],
    enabled: Boolean(connected && address && bill),
    queryFn: async () => {
      const balances = await fetchWalletBalances(address!)
      if (balances.length === 0) {
        return {
          balances: [] as WalletTokenBalance[],
          evaluated: [] as EvaluatedToken[],
        }
      }
      const mints = balances.map((b) => b.mint)
      const evalRes = await evaluateTokens(mints, bill!.usdcAmount)
      return { balances, evaluated: evalRes.tokens }
    },
  })

  const fiatMeta =
    SUPPORTED_CURRENCIES.find((c) => c.code === bill?.fiatCurrency) ??
    SUPPORTED_CURRENCIES[1]!
  const fiatPerUsd =
    ratesData?.rates?.[fiatMeta.code.toLowerCase()] ??
    (bill ? bill.fiatAmount / Math.max(bill.usdcAmount, 0.0001) : 1)

  const tokenRows = (walletEval?.balances ?? []).map((bal) => {
    const info = walletEval?.evaluated.find((e) => e.mint === bal.mint)
    const priceUsd = info?.priceUsd ?? 0
    const usdValue = priceUsd * bal.uiAmount
    const fiatValue = usdValue * fiatPerUsd
    const estSpend =
      bill && priceUsd > 0 ? bill.usdcAmount / priceUsd : null
    return { bal, info, priceUsd, usdValue, fiatValue, estSpend }
  })

  const selectedRow = tokenRows.find((r) => r.bal.mint === selectedMint)

  const handleSelectToken = (mint: string, tier?: SafetyTier) => {
    setSelectedMint(mint)
    setPayError(null)
    if (tier === 'CAUTION' || tier === 'ILLIQUID_BLOCKED') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => {}
      )
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    }
  }

  const handleConfirmAndPay = async () => {
    if (!bill || !address || !selectedRow?.info) return
    if (selectedRow.info.safetyTier === 'ILLIQUID_BLOCKED') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => {}
      )
      return
    }

    setIsPaying(true)
    setPayError(null)
    try {
      const targetUsdcAtomic = String(Math.round(bill.usdcAmount * 1_000_000))
      const built = await buildPayment({
        payerPubkey: address,
        recipientPubkey: bill.recipient,
        inputMint: selectedRow.bal.mint,
        inputAmountAtomic: selectedRow.bal.amountAtomic,
        targetUsdcAtomic,
      })

      const sig = await signAndSendBase64Transaction(built.serializedTxBase64)
      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {})
      const spendStr = selectedRow.estSpend
        ? `~${formatTokenQty(selectedRow.estSpend)} ${selectedRow.info.symbol}`
        : selectedRow.info.symbol
      setPaidSummary(spendStr)
      setTxSignature(sig)
    } catch (err) {
      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {})
      setPayError(err instanceof Error ? err.message : 'Payment failed')
    } finally {
      setIsPaying(false)
    }
  }

  const billFiatFormatted = bill
    ? `${fiatMeta.symbol}${bill.fiatAmount.toLocaleString()}`
    : ''

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Full-Bleed Camera Viewfinder */}
      {permission?.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleQrScanned}
        />
      ) : (
        <View style={styles.permissionFallback}>
          <Ionicons name="camera-outline" size={40} color={THEME.textMuted} />
          <Text style={styles.permissionText}>
            Camera access lets you scan {APP_NAME} payment passes
          </Text>
          <Pressable
            onPress={() => requestPermission().catch(() => {})}
            style={styles.grantBtn}
          >
            <Text style={styles.grantBtnText}>Enable Camera</Text>
          </Pressable>
        </View>
      )}

      {/* Minimalist Scanner Overlay */}
      {!bill && (
        <View
          style={[
            styles.overlay,
            {
              paddingTop: Math.max(insets.top, 16) + 8,
              paddingBottom: Math.max(insets.bottom, 20) + 12,
            },
          ]}
        >
          <View style={styles.scannerTopBar}>
            <Pressable
              onPress={() => router.back()}
              style={styles.closeCircle}
              hitSlop={10}
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
            <View style={styles.instructionPill}>
              <Text style={styles.instructionText}>Scan a payment pass</Text>
            </View>
            <View style={{ width: 40 }} />
          </View>

          <View style={styles.reticle}>
            <View style={styles.cornerTL} />
            <View style={styles.cornerTR} />
            <View style={styles.cornerBL} />
            <View style={styles.cornerBR} />
          </View>

          <Pressable
            onPress={handleLoadDemoBill}
            style={({ pressed }) => [
              styles.demoPill,
              pressed && { transform: [{ scale: 0.96 }], opacity: 0.9 },
            ]}
          >
            <Ionicons name="flash" size={14} color={THEME.textOnCarbon} />
            <Text style={styles.demoPillText}>Load Demo Bill</Text>
          </Pressable>
        </View>
      )}

      {/* Pure White Liquidity-Checked Checkout Drawer */}
      {bill && (
        <View style={styles.drawerBackdrop}>
          <View
            style={[
              styles.checkoutDrawer,
              { paddingBottom: Math.max(insets.bottom, 20) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />

            {!txSignature ? (
              <>
                {/* Drawer Header */}
                <View style={styles.drawerHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.merchantRow}>
                      <Text style={styles.merchantName}>
                        {bill.skrName ?? ellipsify(bill.recipient, 6)}
                      </Text>
                      {isSeekerVerified && (
                        <View style={styles.seekerPill}>
                          <View style={styles.seekerDot} />
                          <Text style={styles.seekerPillText}>0% Fee</Text>
                        </View>
                      )}
                    </View>
                    {bill.memo && (
                      <Text style={styles.billMemo}>“{bill.memo}”</Text>
                    )}
                  </View>

                  <Pressable
                    onPress={() => {
                      setBill(null)
                      setSelectedMint(null)
                      setPayError(null)
                    }}
                    hitSlop={10}
                    style={styles.drawerCloseBtn}
                  >
                    <Ionicons
                      name="close"
                      size={20}
                      color={THEME.textSecondary}
                    />
                  </Pressable>
                </View>

                <View style={styles.billAmountBlock}>
                  <Text style={styles.billFiatHero}>{billFiatFormatted}</Text>
                  <Text style={styles.billUsdcSub}>
                    ≈ {bill.usdcAmount.toFixed(2)} USDC settlement
                  </Text>
                </View>

                {/* Wallet Connect Prompt if Disconnected */}
                {!connected ? (
                  <Pressable
                    onPress={() => setWalletSheetVisible(true)}
                    style={styles.connectBox}
                  >
                    <Ionicons
                      name="wallet-outline"
                      size={20}
                      color={THEME.carbon}
                    />
                    <Text style={styles.connectBoxText}>
                      Connect your Solana wallet to pay
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={THEME.textSecondary}
                    />
                  </Pressable>
                ) : (
                  <>
                    <View style={styles.listHeader}>
                      <Text style={styles.listLabel}>PAY WITH</Text>
                      <Pressable
                        disabled={evalFetching}
                        onPress={() => {
                          Haptics.impactAsync(
                            Haptics.ImpactFeedbackStyle.Light
                          ).catch(() => {})
                          refetchEval()
                        }}
                      >
                        <Text style={styles.refreshLink}>
                          {evalFetching ? 'Refreshing...' : 'Refresh'}
                        </Text>
                      </Pressable>
                    </View>

                    <ScrollView
                      style={styles.tokenList}
                      contentContainerStyle={{ gap: 8 }}
                      showsVerticalScrollIndicator={false}
                    >
                      {evalLoading ||
                      (evalFetching && tokenRows.length === 0) ? (
                        <View style={styles.loadingBox}>
                          <ActivityIndicator color={THEME.carbon} />
                          <Text style={styles.loadingText}>
                            Checking DEX pool liquidity...
                          </Text>
                        </View>
                      ) : tokenRows.length === 0 ? (
                        <Text style={styles.emptyTokens}>
                          No SOL or SPL token balances found in this wallet.
                        </Text>
                      ) : (
                        tokenRows.map(({ bal, info, fiatValue, estSpend }) => {
                          const tier = info?.safetyTier ?? 'ILLIQUID_BLOCKED'
                          const badge = getTierBadge(tier)
                          const selected = selectedMint === bal.mint
                          const symbol =
                            info?.symbol ?? ellipsify(bal.mint, 4)

                          return (
                            <Pressable
                              key={bal.mint}
                              onPress={() => handleSelectToken(bal.mint, tier)}
                              style={[
                                styles.tokenCard,
                                selected && styles.tokenCardSelected,
                              ]}
                            >
                              {info?.logoUri ? (
                                <Image
                                  source={{ uri: info.logoUri }}
                                  style={styles.tokenLogo}
                                />
                              ) : (
                                <View style={styles.tokenLogoFallback}>
                                  <Text style={styles.tokenLogoLetter}>
                                    {symbol.slice(0, 2).toUpperCase()}
                                  </Text>
                                </View>
                              )}

                              <View style={{ flex: 1, gap: 3 }}>
                                <View style={styles.tokenTopRow}>
                                  <Text style={styles.tokenSymbol}>
                                    {symbol}
                                  </Text>
                                  <View
                                    style={[
                                      styles.tierPill,
                                      { backgroundColor: badge.bgColor },
                                    ]}
                                  >
                                    <View
                                      style={[
                                        styles.tierDot,
                                        { backgroundColor: badge.dotColor },
                                      ]}
                                    />
                                    <Text
                                      style={[
                                        styles.tierText,
                                        { color: badge.textColor },
                                      ]}
                                    >
                                      {badge.label}
                                    </Text>
                                  </View>
                                </View>

                                <Text style={styles.tokenQty}>
                                  {formatTokenQty(bal.uiAmount)} {symbol}
                                  {estSpend !== null
                                    ? ` · Pay ~${formatTokenQty(estSpend)}`
                                    : ''}
                                </Text>
                              </View>

                              <Text style={styles.tokenFiatVal}>
                                {fiatMeta.symbol}
                                {fiatValue.toLocaleString(undefined, {
                                  maximumFractionDigits: 2,
                                })}
                              </Text>
                            </Pressable>
                          )
                        })
                      )}
                    </ScrollView>
                  </>
                )}

                {selectedRow?.info?.safetyTier === 'ILLIQUID_BLOCKED' && (
                  <Text style={styles.blockedReason}>
                    Pool liquidity is below $5,000 — route blocked to protect
                    you from extreme slippage.
                  </Text>
                )}

                {payError && <Text style={styles.errorText}>{payError}</Text>}

                <View style={styles.drawerFooter}>
                  <CoinGeckoFooter />

                  {connected && (
                    <Pressable
                      disabled={
                        isPaying ||
                        !selectedRow?.info ||
                        selectedRow.info.safetyTier === 'ILLIQUID_BLOCKED'
                      }
                      onPress={handleConfirmAndPay}
                      style={({ pressed }) => [
                        styles.confirmBtn,
                        (!selectedRow?.info ||
                          selectedRow.info.safetyTier === 'ILLIQUID_BLOCKED') &&
                          styles.confirmBtnDisabled,
                        pressed && { transform: [{ scale: 0.98 }] },
                      ]}
                    >
                      {isPaying ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={styles.confirmBtnText}>
                          {selectedRow?.info?.safetyTier === 'ILLIQUID_BLOCKED'
                            ? 'Route Blocked · Illiquid Pool'
                            : `Confirm & Pay ${billFiatFormatted}`}
                        </Text>
                      )}
                    </Pressable>
                  )}
                </View>
              </>
            ) : (
              /* Minimal Receipt Sheet */
              <View style={styles.receiptWrap}>
                <View style={styles.receiptCheck}>
                  <Ionicons name="checkmark" size={30} color="#FFFFFF" />
                </View>
                <Text style={styles.receiptTitle}>
                  Paid {billFiatFormatted}
                </Text>
                <Text style={styles.receiptSub}>
                  {paidSummary ?? 'SPL Token'} settled as{' '}
                  {bill.usdcAmount.toFixed(2)} USDC to{' '}
                  {bill.skrName ?? ellipsify(bill.recipient, 6)}
                </Text>

                <Pressable
                  onPress={() =>
                    Linking.openURL(
                      `https://explorer.solana.com/tx/${txSignature}`
                    )
                  }
                  style={styles.explorerPill}
                >
                  <Text style={styles.explorerText}>
                    View on Solana Explorer
                  </Text>
                  <Ionicons
                    name="open-outline"
                    size={15}
                    color={THEME.carbon}
                  />
                </Pressable>

                <Pressable
                  onPress={() => router.back()}
                  style={styles.receiptDoneBtn}
                >
                  <Text style={styles.receiptDoneText}>Done</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  )
}

const CORNER_SIZE = 28
const CORNER_BASE = {
  position: 'absolute' as const,
  width: CORNER_SIZE,
  height: CORNER_SIZE,
  borderColor: '#FFFFFF',
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  permissionFallback: {
    flex: 1,
    backgroundColor: THEME.carbon,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 14,
  },
  permissionText: {
    color: THEME.textOnCarbon,
    fontSize: 15,
    textAlign: 'center',
    opacity: 0.8,
  },
  grantBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 999,
  },
  grantBtnText: {
    color: THEME.carbon,
    fontWeight: '700',
    fontSize: 14,
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    backgroundColor: 'rgba(17, 19, 21, 0.25)',
  },
  scannerTopBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(17, 19, 21, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  instructionPill: {
    backgroundColor: 'rgba(17, 19, 21, 0.65)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  instructionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  reticle: {
    width: 240,
    height: 240,
    position: 'relative',
  },
  cornerTL: {
    ...CORNER_BASE,
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 14,
  },
  cornerTR: {
    ...CORNER_BASE,
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 14,
  },
  cornerBL: {
    ...CORNER_BASE,
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 14,
  },
  cornerBR: {
    ...CORNER_BASE,
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: 14,
  },
  demoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(17, 19, 21, 0.72)',
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
  },
  demoPillText: {
    color: THEME.textOnCarbon,
    fontSize: 13,
    fontWeight: '700',
  },
  drawerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 19, 21, 0.55)',
    justifyContent: 'flex-end',
  },
  checkoutDrawer: {
    backgroundColor: THEME.surface,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 12,
    maxHeight: '86%',
    gap: 12,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(17, 19, 21, 0.14)',
    alignSelf: 'center',
    marginBottom: 4,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  merchantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  merchantName: {
    color: THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  seekerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: THEME.emeraldDim,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  seekerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.emerald,
  },
  seekerPillText: {
    color: THEME.emerald,
    fontSize: 10,
    fontWeight: '700',
  },
  billMemo: {
    color: THEME.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  drawerCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  billAmountBlock: {
    paddingVertical: 4,
    gap: 2,
  },
  billFiatHero: {
    color: THEME.textPrimary,
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  billUsdcSub: {
    color: THEME.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  connectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 16,
    padding: 16,
  },
  connectBoxText: {
    flex: 1,
    color: THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  listLabel: {
    color: THEME.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  refreshLink: {
    color: THEME.emerald,
    fontSize: 12,
    fontWeight: '700',
  },
  tokenList: {
    maxHeight: 260,
  },
  loadingBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: THEME.textSecondary,
    fontSize: 12,
  },
  emptyTokens: {
    color: THEME.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  tokenCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 16,
    padding: 12,
  },
  tokenCardSelected: {
    backgroundColor: THEME.surface,
    borderColor: THEME.carbon,
    borderWidth: 1.5,
  },
  tokenLogo: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.surfaceElevated,
  },
  tokenLogoFallback: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenLogoLetter: {
    color: THEME.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  tokenTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  tokenSymbol: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  tierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tierDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tierText: {
    fontSize: 10,
    fontWeight: '700',
  },
  tokenQty: {
    color: THEME.textSecondary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  tokenFiatVal: {
    color: THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  blockedReason: {
    color: THEME.crimson,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorText: {
    color: THEME.crimson,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  drawerFooter: {
    gap: 8,
    paddingTop: 2,
  },
  confirmBtn: {
    backgroundColor: THEME.emerald,
    borderRadius: 999,
    paddingVertical: 16,
    alignItems: 'center',
  },
  confirmBtnDisabled: {
    backgroundColor: THEME.surfaceElevated,
    opacity: 0.6,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  receiptWrap: {
    alignItems: 'center',
    paddingVertical: 16,
    gap: 12,
  },
  receiptCheck: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: THEME.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptTitle: {
    color: THEME.textPrimary,
    fontSize: 26,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  receiptSub: {
    color: THEME.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 12,
  },
  explorerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    marginTop: 4,
  },
  explorerText: {
    color: THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  receiptDoneBtn: {
    width: '100%',
    backgroundColor: THEME.carbon,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  receiptDoneText: {
    color: THEME.textOnCarbon,
    fontSize: 15,
    fontWeight: '700',
  },
})
