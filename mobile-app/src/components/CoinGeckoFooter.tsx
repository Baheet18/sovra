import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { COINGECKO_ATTRIBUTION, THEME } from '@/config/app'

export function CoinGeckoFooter({ onCarbon = false }: { onCarbon?: boolean }) {
  return (
    <View style={styles.container}>
      <Text
        style={[
          styles.text,
          onCarbon && { color: 'rgba(247, 246, 242, 0.55)' },
        ]}
      >
        {COINGECKO_ATTRIBUTION}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  text: {
    color: THEME.textSecondary,
    fontSize: 11,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
})
