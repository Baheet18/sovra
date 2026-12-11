import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { createMMKV } from 'react-native-mmkv'
import { APP_NAME } from '@/config/app'
import {
  checkSeekerGenesisToken,
  resolveAddressToSkr,
} from '@/services/seeker'

const storage = createMMKV({ id: 'sovra-session' })
const DEMO_SGT_KEY = 'demo_sgt_enabled'

export interface SeekerSessionState {
  address: string | null
  connected: boolean
  skrName: string | null
  sgtMints: string[]
  hasRealSgt: boolean
  demoSgtEnabled: boolean
  isSeekerVerified: boolean
  isConnecting: boolean
  walletSheetVisible: boolean
  setWalletSheetVisible: (visible: boolean) => void
  setDemoSgtEnabled: (enabled: boolean) => void
  connectWallet: () => Promise<void>
  signInWithSolana: () => Promise<void>
  disconnectWallet: () => Promise<void>
}

const SeekerSessionContext = createContext<SeekerSessionState | null>(null)

export function SeekerSessionProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const { account, connect, disconnect, signIn } = useMobileWallet()
  const [skrName, setSkrName] = useState<string | null>(null)
  const [sgtMints, setSgtMints] = useState<string[]>([])
  const [demoSgtEnabled, setDemoSgtState] = useState<boolean>(
    () => storage.getBoolean(DEMO_SGT_KEY) ?? false
  )
  const [isConnecting, setIsConnecting] = useState(false)
  const [walletSheetVisible, setWalletSheetVisible] = useState(false)

  const address = account?.address ? account.address.toString() : null
  const connected = Boolean(address)

  useEffect(() => {
    let active = true
    if (!address) {
      setSkrName(null)
      setSgtMints([])
      return
    }

    resolveAddressToSkr(address)
      .then((name) => {
        if (active) setSkrName(name)
      })
      .catch(() => {})

    checkSeekerGenesisToken(address)
      .then((mints) => {
        if (active) setSgtMints(mints)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [address])

  const setDemoSgtEnabled = (enabled: boolean) => {
    setDemoSgtState(enabled)
    storage.set(DEMO_SGT_KEY, enabled)
  }

  const connectWallet = async () => {
    setIsConnecting(true)
    try {
      await connect()
    } catch (err) {
      console.warn('[SeekerSession] connect cancelled or failed:', err)
    } finally {
      setIsConnecting(false)
    }
  }

  const signInWithSolana = async () => {
    setIsConnecting(true)
    try {
      await signIn({
        statement: `Sign in to ${APP_NAME} to verify your .skr identity`,
      })
    } catch (err) {
      console.warn('[SeekerSession] signIn cancelled or failed:', err)
    } finally {
      setIsConnecting(false)
    }
  }

  const disconnectWallet = async () => {
    try {
      await disconnect()
    } catch (err) {
      console.warn('[SeekerSession] disconnect error:', err)
    }
  }

  const hasRealSgt = sgtMints.length > 0
  const isSeekerVerified = hasRealSgt || demoSgtEnabled

  const value = useMemo<SeekerSessionState>(
    () => ({
      address,
      connected,
      skrName,
      sgtMints,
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
    }),
    [
      address,
      connected,
      skrName,
      sgtMints,
      hasRealSgt,
      demoSgtEnabled,
      isSeekerVerified,
      isConnecting,
      walletSheetVisible,
    ]
  )

  return (
    <SeekerSessionContext.Provider value={value}>
      {children}
    </SeekerSessionContext.Provider>
  )
}

export function useSeekerSession(): SeekerSessionState {
  const ctx = useContext(SeekerSessionContext)
  if (!ctx) {
    throw new Error('useSeekerSession must be used inside SeekerSessionProvider')
  }
  return ctx
}
