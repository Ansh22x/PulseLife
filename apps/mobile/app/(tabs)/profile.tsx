import React from 'react';
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { colors, radii } from '@pulselife/ui-tokens';
import { supabase } from '../../lib/supabase';

export default function ProfilePlaceholderScreen() {
  const handleSignOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      Alert.alert('Sign-out error', error.message);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Profile & Targets — Next Screen in Phase 3</Text>
        <Text style={styles.sub}>M1 Biometrics & Targets editor will be implemented next.</Text>
        <Pressable onPress={handleSignOut} style={styles.signOutButton}>
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas, padding: 16 },
  card: { backgroundColor: colors.surface, borderRadius: radii.card, padding: 20, borderWidth: 1, borderColor: colors.border },
  title: { fontSize: 16, fontWeight: '800', color: colors.slate.primary },
  sub: { fontSize: 13, color: colors.slate.secondary, marginTop: 6 },
  signOutButton: { marginTop: 20, backgroundColor: colors.accent.coral, borderRadius: radii.button, paddingVertical: 14, alignItems: 'center' },
  signOutText: { color: colors.surface, fontSize: 14, fontWeight: '700' },
});
