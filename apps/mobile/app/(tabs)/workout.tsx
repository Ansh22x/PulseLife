import React from 'react';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { colors, radii } from '@pulselife/ui-tokens';

export default function WorkoutPlaceholderScreen() {
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Workout — Next Screen in Phase 3</Text>
        <Text style={styles.sub}>Active Session (M6) and Routines & Plans (M7) will be implemented next.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas, padding: 16 },
  card: { backgroundColor: colors.surface, borderRadius: radii.card, padding: 20, borderWidth: 1, borderColor: colors.border },
  title: { fontSize: 16, fontWeight: '800', color: colors.slate.primary },
  sub: { fontSize: 13, color: colors.slate.secondary, marginTop: 6 },
});
