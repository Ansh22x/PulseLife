import React, { useEffect, useState } from 'react';
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { colors, radii } from '@pulselife/ui-tokens';
import { supabase } from '../../lib/supabase';

export default function TodayPlaceholderScreen() {
  const [userEmail, setUserEmail] = useState<string>('Loading...');
  const [userId, setUserId] = useState<string>('');

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUserEmail(data.user?.email ?? 'Signed-in user');
      setUserId(data.user?.id ?? '');
    });
  }, []);

  const handleSignOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      Alert.alert('Sign-out error', error.message);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.heading}>Gate 2 — Auth & Session Verified</Text>
        <Text style={styles.meta}>Email: {userEmail}</Text>
        <Text style={styles.meta}>User ID: {userId || '—'}</Text>
        <Text style={styles.hint}>
          Force-quit and reopen the app to confirm SecureStore persistence, then tap Sign Out to verify keychain cleanup.
        </Text>

        <Pressable onPress={handleSignOut} style={styles.signOutButton}>
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
    padding: 20,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heading: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.slate.primary,
    marginBottom: 10,
  },
  meta: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.slate.secondary,
    marginBottom: 4,
  },
  hint: {
    fontSize: 12,
    color: colors.slate.muted,
    marginTop: 12,
    lineHeight: 18,
  },
  signOutButton: {
    marginTop: 20,
    backgroundColor: colors.accent.coral,
    borderRadius: radii.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  signOutText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
});
