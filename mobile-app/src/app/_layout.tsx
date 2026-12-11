import '../global.css'

import { Stack } from 'expo-router'
import React from 'react'
import { View } from 'react-native'
import { THEME } from '@/config/app'
import { SeekerSessionProvider } from '@/context/SeekerSessionContext'
import { AppProviders } from '@/features/core/data-access/app-providers'

export default function Layout() {
  return (
    <AppProviders>
      <SeekerSessionProvider>
        <View style={{ flex: 1, backgroundColor: THEME.bg }}>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: THEME.bg },
              animation: 'slide_from_bottom',
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="pay" />
          </Stack>
        </View>
      </SeekerSessionProvider>
    </AppProviders>
  )
}
