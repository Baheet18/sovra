import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider, createSolanaMainnet } from '@wallet-ui/react-native-kit'
import { StatusBar } from 'expo-status-bar'
import { HeroUINativeProvider } from 'heroui-native/provider'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import type { PropsWithChildren, ReactNode } from 'react'

import { APP_ICON, APP_NAME, APP_URI, SOLANA_MAINNET_RPC, THEME } from '@/config/app'

const identity: AppIdentity = { name: APP_NAME, uri: APP_URI, icon: APP_ICON }
const queryClient = new QueryClient()
const mainnetCluster = createSolanaMainnet({ url: SOLANA_MAINNET_RPC })

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
        <QueryClientProvider client={queryClient}>
          <AppWalletProviders>{children}</AppWalletProviders>
        </QueryClientProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}

function AppWalletProviders({ children }: PropsWithChildren) {
  return (
    <MobileWalletProvider cluster={mainnetCluster} identity={identity}>
      <View style={{ flex: 1, backgroundColor: THEME.bg }}>
        {children}
        <StatusBar animated style="dark" />
      </View>
    </MobileWalletProvider>
  )
}
