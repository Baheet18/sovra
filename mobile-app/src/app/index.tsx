import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { useFocusEffect, useRouter } from 'expo-router'
import { Accelerometer } from 'expo-sensors'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CoinGeckoFooter } from '@/components/CoinGeckoFooter'
import { SeekerHeader } from '@/components/SeekerHeader'
import {
  APP_NAME,
  COINGECKO_ATTRIBUTION,
  FiatCurrency,
  SUPPORTED_CURRENCIES,
  THEME,
} from '@/config/app'
import { useSeekerSession } from '@/context/SeekerSessionContext'
import { fetchRates } from '@/services/api'
import {
  ellipsify,
  isValidSolanaPubkey,
  resolveSkrToAddress,
} from '@/services/seeker'

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫']

function formatDisplayAmount(raw: string): string {
  const [intPart = '0', decPart] = raw.split('.')
  const formattedInt = Number(intPart || '0').toLocaleString()
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt
}

function getHeroFontSize(displayLen: number): number {
  if (displayLen <= 5) return 64
  if (displayLen <= 7) return 54
  if (displayLen <= 9) return 44
  return 36
}

export default function KeypadHomeScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { address, skrName, setWalletSheetVisible } = useSeekerSession()

  const [currency, setCurrency] = useState<FiatCurrency>(SUPPORTED_CURRENCIES[0]!)
  const [currencyPickerOpen, setCurrencyPickerOpen] = useState(false)
  const [amountStr, setAmountStr] = useState('0')
  const [note, setNote] = useState('')
  const [recipientInput, setRecipientInput] = useState('')
  const [noteModalOpen, setNoteModalOpen] = useState(false)
  const [qrPayload, setQrPayload] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const lastShakeRef = useRef<number>(0)

  useEffect(() => {
    if (!recipientInput && (skrName || address)) {
      setRecipientInput(skrName ?? address ?? '')
    }
  }, [skrName, address, recipientInput])

  // Hands-free shake-to-scan from Home screen
  useFocusEffect(
    useCallback(() => {
      Accelerometer.setUpdateInterval(100)
      const sub = Accelerometer.addListener(({ x, y, z }) => {
        if (qrPayload || noteModalOpen || currencyPickerOpen) return
        const magnitude = Math.sqrt(x * x + y * y + z * z)
        const now = Date.now()
        if (magnitude > 1.85 && now - lastShakeRef.current > 2000) {
          lastShakeRef.current = now
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
          router.push('/pay')
        }
      })
      return () => sub.remove()
    }, [qrPayload, noteModalOpen, currencyPickerOpen, router])
  )

  const { data: ratesData } = useQuery({
    queryKey: ['coingecko-rates'],
    queryFn: () => fetchRates('ngn,usd,eur,gbp,kes'),
    staleTime: 30_000,
    refetchInterval: 30_000,
  })

  const fiatAmount = parseFloat(amountStr) || 0
  const fxRate =
    ratesData?.rates?.[currency.code.toLowerCase()] ??
    (currency.code === 'USD' ? 1 : 0)
  const usdcAmount = fxRate > 0 ? Number((fiatAmount / fxRate).toFixed(4)) : 0

  const handleKeyPress = (key: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    setErrorMsg(null)
    if (key === '⌫') {
      setAmountStr((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)))
      return
    }
    if (key === '.') {
      if (amountStr.includes('.')) return
      setAmountStr((prev) => `${prev}.`)
      return
    }
    setAmountStr((prev) => {
      if (prev === '0') return key
      if (prev.includes('.') && prev.split('.')[1]!.length >= 2) return prev
      if (prev.length >= 10) return prev
      return `${prev}${key}`
    })
  }

  const handleRequest = async () => {
    setErrorMsg(null)
    if (fiatAmount <= 0) return
    if (usdcAmount <= 0) {
      setErrorMsg('Fetching live CoinGecko rate...')
      return
    }

    const rawRecipient = (recipientInput || skrName || address || '').trim()
    if (!rawRecipient) {
      setNoteModalOpen(true)
      setErrorMsg('Connect a wallet or enter a .skr / Solana address.')
      return
    }

    setResolving(true)
    try {
      let resolvedAddress: string | null = null
      let resolvedSkr: string | null = null

      if (isValidSolanaPubkey(rawRecipient)) {
        resolvedAddress = rawRecipient
      } else {
        resolvedAddress = await resolveSkrToAddress(rawRecipient)
        resolvedSkr = rawRecipient.endsWith('.skr')
          ? rawRecipient
          : `${rawRecipient}.skr`
      }

      if (!resolvedAddress) {
        setNoteModalOpen(true)
        setErrorMsg(`Could not resolve "${rawRecipient}"`)
        return
      }

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {})

      setQrPayload(
        JSON.stringify({
          v: 1,
          app: APP_NAME,
          recipient: resolvedAddress,
          skrName: resolvedSkr ?? (skrName || undefined),
          fiatCurrency: currency.code,
          fiatAmount,
          usdcAmount,
          memo: note.trim() || undefined,
        })
      )
    } finally {
      setResolving(false)
    }
  }

  const displayStr = formatDisplayAmount(amountStr)
  const heroSize = getHeroFontSize(displayStr.length + currency.symbol.length)
  const recipientDisplay = recipientInput
    ? isValidSolanaPubkey(recipientInput)
      ? ellipsify(recipientInput, 4)
      : recipientInput
    : 'Set recipient'

  return (
    <View
      style={[
        styles.container,
        { paddingBottom: Math.max(insets.bottom, 16) },
      ]}
    >
      <SeekerHeader />

      {/* Top Center Currency Pill */}
      <View style={styles.currencyCenter}>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
              () => {}
            )
            setCurrencyPickerOpen(true)
          }}
          style={({ pressed }) => [
            styles.currencyPill,
            pressed && { transform: [{ scale: 0.96 }] },
          ]}
        >
          <Text style={styles.currencyPillText}>
            {currency.code} {currency.symbol}
          </Text>
          <Ionicons
            name="chevron-down"
            size={14}
            color={THEME.textSecondary}
          />
        </Pressable>
      </View>

      {/* Center Focal Point: Oversized Fiat Numeral + Quiet USDC + Note Pill */}
      <View style={styles.heroCenter}>
        <View style={styles.heroRow}>
          <Text
            style={[
              styles.heroSymbol,
              { fontSize: Math.round(heroSize * 0.56) },
            ]}
          >
            {currency.symbol}
          </Text>
          <Text
            style={[styles.heroAmount, { fontSize: heroSize }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {displayStr}
          </Text>
        </View>

        <Text style={styles.usdcSubtitle}>
          ≈ {usdcAmount.toFixed(2)} USDC · {COINGECKO_ATTRIBUTION}
        </Text>

        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
              () => {}
            )
            setNoteModalOpen(true)
          }}
          style={({ pressed }) => [
            styles.notePill,
            pressed && { opacity: 0.75 },
          ]}
        >
          <Text style={styles.notePillText} numberOfLines={1}>
            {note.trim() ? note.trim() : '+ Add note'}
          </Text>
        </Pressable>

        {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
      </View>

      {/* Borderless 3x4 Tactile Numeric Keypad */}
      <View style={styles.keypad}>
        {KEYPAD_KEYS.map((key) => (
          <Pressable
            key={key}
            onPress={() => handleKeyPress(key)}
            onLongPress={
              key === '⌫'
                ? () => {
                    Haptics.impactAsync(
                      Haptics.ImpactFeedbackStyle.Medium
                    ).catch(() => {})
                    setAmountStr('0')
                  }
                : undefined
            }
            style={({ pressed }) => [
              styles.keyBtn,
              pressed && {
                transform: [{ scale: 0.9 }],
                backgroundColor: THEME.surfaceElevated,
              },
            ]}
          >
            {key === '⌫' ? (
              <Ionicons
                name="backspace-outline"
                size={24}
                color={THEME.textPrimary}
              />
            ) : (
              <Text style={styles.keyText}>{key}</Text>
            )}
          </Pressable>
        ))}
      </View>

      {/* Bottom Dual Pill Action Bar */}
      <View style={styles.actionBar}>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
              () => {}
            )
            router.push('/pay')
          }}
          style={({ pressed }) => [
            styles.scanPillBtn,
            pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 },
          ]}
        >
          <Ionicons name="camera-outline" size={18} color={THEME.textPrimary} />
          <Text style={styles.scanPillText}>Scan to Pay</Text>
        </Pressable>

        <Pressable
          disabled={fiatAmount <= 0 || resolving}
          onPress={handleRequest}
          style={({ pressed }) => [
            styles.requestPillBtn,
            (fiatAmount <= 0 || resolving) && styles.requestPillDisabled,
            pressed && fiatAmount > 0 && { transform: [{ scale: 0.97 }] },
          ]}
        >
          <Text style={styles.requestPillText}>
            {resolving ? 'Resolving...' : 'Request'}
          </Text>
        </Pressable>
      </View>

      {/* Compact Currency Picker Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={currencyPickerOpen}
        onRequestClose={() => setCurrencyPickerOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setCurrencyPickerOpen(false)}
        >
          <View style={styles.pickerSheet}>
            <Text style={styles.pickerTitle}>Select Currency</Text>
            {SUPPORTED_CURRENCIES.map((item) => {
              const selected = item.code === currency.code
              return (
                <Pressable
                  key={item.code}
                  onPress={() => {
                    Haptics.impactAsync(
                      Haptics.ImpactFeedbackStyle.Light
                    ).catch(() => {})
                    setCurrency(item)
                    setCurrencyPickerOpen(false)
                  }}
                  style={[
                    styles.pickerRow,
                    selected && styles.pickerRowSelected,
                  ]}
                >
                  <View>
                    <Text style={styles.pickerCode}>
                      {item.code} · {item.symbol}
                    </Text>
                    <Text style={styles.pickerName}>{item.name}</Text>
                  </View>
                  {selected && (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={THEME.emerald}
                    />
                  )}
                </Pressable>
              )
            })}
          </View>
        </Pressable>
      </Modal>

      {/* Note & Recipient Drawer */}
      <Modal
        animationType="slide"
        transparent
        visible={noteModalOpen}
        onRequestClose={() => setNoteModalOpen(false)}
      >
        <Pressable
          style={styles.backdropBottom}
          onPress={() => setNoteModalOpen(false)}
        >
          <Pressable style={styles.whiteSheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Payment Details</Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>NOTE</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Dinner split, coffee, invoice #12"
                placeholderTextColor={THEME.textMuted}
                style={styles.sheetInput}
                autoFocus={!note}
              />
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.rowBetween}>
                <Text style={styles.fieldLabel}>
                  RECIPIENT (.SKR OR SOLANA ADDRESS)
                </Text>
                {!address && (
                  <Pressable
                    onPress={() => {
                      setNoteModalOpen(false)
                      setWalletSheetVisible(true)
                    }}
                  >
                    <Text style={styles.connectLink}>Connect wallet</Text>
                  </Pressable>
                )}
              </View>
              <TextInput
                value={recipientInput}
                onChangeText={setRecipientInput}
                placeholder="alice.skr or base58 pubkey"
                placeholderTextColor={THEME.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.sheetInput}
              />
            </View>

            <Pressable
              onPress={() => setNoteModalOpen(false)}
              style={styles.carbonDoneBtn}
            >
              <Text style={styles.carbonDoneText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Physical-Card Deep Carbon Payment Pass Modal */}
      <Modal
        animationType="slide"
        transparent
        visible={Boolean(qrPayload)}
        onRequestClose={() => setQrPayload(null)}
      >
        <View style={styles.backdropBottom}>
          <View style={styles.passSheetWrapper}>
            <View style={styles.carbonCard}>
              <View style={styles.passTopRow}>
                <View style={styles.passBadge}>
                  <View style={styles.passBadgeDot} />
                  <Text style={styles.passBadgeText}>
                    {skrName ?? recipientDisplay}
                  </Text>
                </View>
                <Text style={styles.passBrandTag}>{APP_NAME}</Text>
              </View>

              <Text style={styles.passFiat}>
                {currency.symbol}
                {fiatAmount.toLocaleString()}
              </Text>
              <Text style={styles.passUsdc}>
                Settles {usdcAmount.toFixed(2)} USDC
              </Text>
              {note.trim().length > 0 && (
                <Text style={styles.passNote}>“{note.trim()}”</Text>
              )}

              <View style={styles.qrWhiteFrame}>
                {qrPayload && (
                  <QRCode
                    value={qrPayload}
                    size={200}
                    backgroundColor="#FFFFFF"
                    color="#111315"
                  />
                )}
              </View>

              <CoinGeckoFooter onCarbon />
            </View>

            <View style={styles.passBottomBtns}>
              <Pressable
                onPress={() => {
                  Share.share({
                    message: `${APP_NAME} Request: ${currency.symbol}${fiatAmount.toLocaleString()} ${currency.code} (${usdcAmount.toFixed(2)} USDC) to ${skrName ?? recipientDisplay}`,
                  }).catch(() => {})
                }}
                style={styles.sharePassBtn}
              >
                <Ionicons name="share-outline" size={18} color={THEME.carbon} />
                <Text style={styles.sharePassText}>Share Pass</Text>
              </Pressable>

              <Pressable
                onPress={() => setQrPayload(null)}
                style={styles.closePassBtn}
              >
                <Text style={styles.closePassText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.bg,
    justifyContent: 'space-between',
  },
  currencyCenter: {
    alignItems: 'center',
    paddingTop: 4,
  },
  currencyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  currencyPillText: {
    color: THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  heroCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 8,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 4,
  },
  heroSymbol: {
    color: THEME.textPrimary,
    fontWeight: '700',
  },
  heroAmount: {
    color: THEME.textPrimary,
    fontWeight: '800',
    letterSpacing: -2,
    fontVariant: ['tabular-nums'],
  },
  usdcSubtitle: {
    color: THEME.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  notePill: {
    marginTop: 6,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: '80%',
  },
  notePillText: {
    color: THEME.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  errorText: {
    color: THEME.crimson,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    rowGap: 6,
  },
  keyBtn: {
    width: '31%',
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    color: THEME.textPrimary,
    fontSize: 28,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  actionBar: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 4,
  },
  scanPillBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingVertical: 16,
    borderRadius: 999,
  },
  scanPillText: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  requestPillBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.carbon,
    paddingVertical: 16,
    borderRadius: 999,
  },
  requestPillDisabled: {
    opacity: 0.25,
  },
  requestPillText: {
    color: THEME.textOnCarbon,
    fontSize: 15,
    fontWeight: '700',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 19, 21, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  pickerSheet: {
    backgroundColor: THEME.surface,
    borderRadius: 24,
    padding: 18,
    gap: 6,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  pickerTitle: {
    color: THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
    paddingHorizontal: 6,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 14,
  },
  pickerRowSelected: {
    backgroundColor: THEME.bg,
  },
  pickerCode: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  pickerName: {
    color: THEME.textSecondary,
    fontSize: 12,
  },
  backdropBottom: {
    flex: 1,
    backgroundColor: 'rgba(17, 19, 21, 0.50)',
    justifyContent: 'flex-end',
  },
  whiteSheet: {
    backgroundColor: THEME.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 34,
    gap: 14,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(17, 19, 21, 0.14)',
    alignSelf: 'center',
    marginBottom: 2,
  },
  sheetTitle: {
    color: THEME.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  fieldGroup: {
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fieldLabel: {
    color: THEME.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  connectLink: {
    color: THEME.emerald,
    fontSize: 12,
    fontWeight: '700',
  },
  sheetInput: {
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: THEME.textPrimary,
    fontSize: 14,
  },
  carbonDoneBtn: {
    backgroundColor: THEME.carbon,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  carbonDoneText: {
    color: THEME.textOnCarbon,
    fontSize: 15,
    fontWeight: '700',
  },
  passSheetWrapper: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 20,
    paddingBottom: 32,
    gap: 16,
  },
  carbonCard: {
    backgroundColor: THEME.carbon,
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  passTopRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  passBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(247, 246, 242, 0.10)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  passBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.emerald,
  },
  passBadgeText: {
    color: THEME.textOnCarbon,
    fontSize: 12,
    fontWeight: '700',
  },
  passBrandTag: {
    color: 'rgba(247, 246, 242, 0.55)',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  passFiat: {
    color: THEME.textOnCarbon,
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  passUsdc: {
    color: 'rgba(247, 246, 242, 0.72)',
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  passNote: {
    color: 'rgba(247, 246, 242, 0.60)',
    fontSize: 12,
    fontStyle: 'italic',
  },
  qrWhiteFrame: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 20,
    marginVertical: 10,
  },
  passBottomBtns: {
    flexDirection: 'row',
    gap: 12,
  },
  sharePassBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 999,
    paddingVertical: 15,
  },
  sharePassText: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  closePassBtn: {
    flex: 1,
    backgroundColor: THEME.carbon,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
  },
  closePassText: {
    color: THEME.textOnCarbon,
    fontSize: 15,
    fontWeight: '700',
  },
})
