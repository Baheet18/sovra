import Ionicons from '@expo/vector-icons/Ionicons'
import * as Haptics from 'expo-haptics'
import React from 'react'
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  APP_NAME,
  SEEKER_GENESIS_GROUP_MINT,
  THEME,
} from '@/config/app'
import { useSeekerSession } from '@/context/SeekerSessionContext'
import { ellipsify } from '@/services/seeker'

export function SeekerHeader() {
  const insets = useSafeAreaInsets()
  const {
    address,
    connected,
    skrName,
    hasRealSgt,
    demoSgtEnabled,
    isSeekerVerified,
    isConnecting,
    walletSheetVisible,
    setWalletSheetVisible,
    setDemoSgtEnabled,
    connectWallet,
    signInWithSolana,
    disconnectWallet,
  } = useSeekerSession()

  const displayIdentity = skrName ?? (address ? ellipsify(address) : 'Connect')

  return (
    <>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) }]}>
        <View style={styles.brandRow}>
          <Image
            source={require('../../assets/images/icon.png')}
            style={styles.brandLogo}
          />
          <Text style={styles.wordmark}>{APP_NAME}</Text>
        </View>

        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
            setWalletSheetVisible(true)
          }}
          style={({ pressed }) => [
            styles.walletPill,
            pressed && { transform: [{ scale: 0.97 }], opacity: 0.85 },
          ]}
        >
          {isSeekerVerified ? (
            <View style={styles.emeraldDot} />
          ) : (
            <View
              style={[
                styles.statusDot,
                { backgroundColor: connected ? THEME.carbon : THEME.textMuted },
              ]}
            />
          )}
          <Text style={styles.walletPillText}>{displayIdentity}</Text>
        </Pressable>
      </View>

      <Modal
        animationType="slide"
        transparent
        visible={walletSheetVisible}
        onRequestClose={() => setWalletSheetVisible(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setWalletSheetVisible(false)}
        >
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Wallet & Identity</Text>

            <View style={styles.card}>
              <Text style={styles.cardLabel}>SOLANA MOBILE WALLET</Text>
              {connected && address ? (
                <>
                  <Text style={styles.skrPrimary}>
                    {skrName ?? 'No .skr domain'}
                  </Text>
                  <Text style={styles.pubkeyText}>{address}</Text>
                </>
              ) : (
                <Text style={styles.disconnectedText}>
                  Connect Seed Vault or any Solana Mobile wallet.
                </Text>
              )}

              <View style={styles.buttonRow}>
                {!connected ? (
                  <>
                    <Pressable
                      disabled={isConnecting}
                      onPress={connectWallet}
                      style={[styles.carbonBtn, { flex: 1 }]}
                    >
                      <Text style={styles.carbonBtnText}>
                        {isConnecting ? 'Authorizing...' : 'Connect Wallet'}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={isConnecting}
                      onPress={signInWithSolana}
                      style={[styles.ghostBtn, { flex: 1 }]}
                    >
                      <Text style={styles.ghostBtnText}>SIWS Sign In</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    onPress={disconnectWallet}
                    style={[styles.dangerBtn, { flex: 1 }]}
                  >
                    <Text style={styles.dangerBtnText}>Disconnect</Text>
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.cardLabel}>SEEKER GENESIS TOKEN</Text>
                  <Text style={styles.sgtStatusTitle}>
                    {isSeekerVerified
                      ? 'Seeker Verified · 0% Fee'
                      : 'Standard Tier'}
                  </Text>
                  <Text style={styles.sgtHint}>
                    Group {ellipsify(SEEKER_GENESIS_GROUP_MINT, 6)}
                    {hasRealSgt ? ' · On-chain SGT active' : ''}
                  </Text>
                </View>
                <Ionicons
                  name={
                    isSeekerVerified ? 'shield-checkmark' : 'shield-outline'
                  }
                  size={24}
                  color={isSeekerVerified ? THEME.emerald : THEME.textMuted}
                />
              </View>

              <View style={styles.divider} />

              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.demoLabel}>
                    Demo: Simulate Seeker Genesis Holder
                  </Text>
                  <Text style={styles.sgtHint}>
                    Preview verified Seeker badge on test devices
                  </Text>
                </View>
                <Switch
                  value={demoSgtEnabled}
                  onValueChange={(val) => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                      () => {}
                    )
                    setDemoSgtEnabled(val)
                  }}
                  trackColor={{
                    false: 'rgba(17,19,21,0.12)',
                    true: THEME.emeraldDim,
                  }}
                  thumbColor={demoSgtEnabled ? THEME.emerald : '#FFFFFF'}
                />
              </View>
            </View>

            <Pressable
              onPress={() => setWalletSheetVisible(false)}
              style={styles.doneBtn}
            >
              <Text style={styles.doneBtnText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingBottom: 8,
    backgroundColor: THEME.bg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandLogo: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  wordmark: {
    color: THEME.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  emeraldDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: THEME.emerald,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  walletPillText: {
    color: THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 19, 21, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: THEME.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    borderTopWidth: 1,
    borderColor: THEME.border,
    gap: 14,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(17, 19, 21, 0.14)',
    alignSelf: 'center',
    marginBottom: 4,
  },
  sheetTitle: {
    color: THEME.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  card: {
    backgroundColor: THEME.bg,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.border,
    gap: 8,
  },
  cardLabel: {
    color: THEME.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  skrPrimary: {
    color: THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  pubkeyText: {
    color: THEME.textSecondary,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  disconnectedText: {
    color: THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  carbonBtn: {
    backgroundColor: THEME.carbon,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
  },
  carbonBtnText: {
    color: THEME.textOnCarbon,
    fontWeight: '700',
    fontSize: 14,
  },
  ghostBtn: {
    backgroundColor: THEME.surface,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: THEME.border,
  },
  ghostBtnText: {
    color: THEME.textPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  dangerBtn: {
    backgroundColor: THEME.crimsonDim,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
  },
  dangerBtnText: {
    color: THEME.crimson,
    fontWeight: '700',
    fontSize: 14,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sgtStatusTitle: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 2,
  },
  sgtHint: {
    color: THEME.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: THEME.border,
    marginVertical: 4,
  },
  demoLabel: {
    color: THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  doneBtn: {
    backgroundColor: THEME.surfaceElevated,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  doneBtnText: {
    color: THEME.textPrimary,
    fontWeight: '700',
    fontSize: 15,
  },
})
