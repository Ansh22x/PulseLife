import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  computeSessionRemainingSeconds,
  EMERGENCY_ALLOW_MINUTES,
  EMERGENCY_WAIT_SECONDS,
} from '@pulselife/domain';
import { colors, radii } from '@pulselife/ui-tokens';
import {
  beginInterruptionLocal,
  endOpenInterruptionLocal,
  getActiveOrPausedFocusSessionLocal,
} from '../lib/sqlite-focus';
import { grantEmergencyAccessLocal, isAppBlockingActiveNow } from '../lib/sqlite-appblock';
import { syncAppBlockerWithState } from '../lib/app-blocker';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export default function BlockedScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ pkg?: string; label?: string }>();
  const pkg = typeof params.pkg === 'string' ? params.pkg : '';
  const appLabel = typeof params.label === 'string' && params.label ? params.label : pkg || 'App';

  const [remainingS, setRemainingS] = useState(0);
  const [countdownLeft, setCountdownLeft] = useState<number | null>(null);
  const [emergencyGranted, setEmergencyGranted] = useState(false);

  useEffect(() => {
    const updateRemaining = () => {
      const sess = getActiveOrPausedFocusSessionLocal();
      const state = isAppBlockingActiveNow(Boolean(sess), Date.now());
      if (sess && sess.planned_min) {
        setRemainingS(computeSessionRemainingSeconds(sess, Date.now()) ?? 0);
      } else {
        setRemainingS(state.manualRemainingS);
      }
    };
    updateRemaining();
    const id = setInterval(updateRemaining, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (countdownLeft === null || countdownLeft <= 0) return;
    const id = setTimeout(() => {
      const next = countdownLeft - 1;
      setCountdownLeft(next);
      if (next <= 0 && pkg) {
        grantEmergencyAccessLocal(pkg, Date.now());
        const sess = getActiveOrPausedFocusSessionLocal();
        if (sess) {
          // Record emergency access as a distraction on the active session.
          beginInterruptionLocal({ sessionId: sess.id, cause: 'left_app' });
          endOpenInterruptionLocal(sess.id);
        }
        syncAppBlockerWithState(Boolean(sess), Date.now());
        setEmergencyGranted(true);
      }
    }, 1000);
    return () => clearTimeout(id);
  }, [countdownLeft, pkg]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark" size={44} color="#818CF8" />
        </View>

        <Text style={styles.kicker}>APP BLOCKED DURING FOCUS</Text>
        <Text style={styles.title}>{appLabel} is paused</Text>
        <Text style={styles.subtitle}>
          Stay with your session. Time remaining: {remainingS > 0 ? formatClock(remainingS) : 'Active'}
        </Text>

        <Pressable
          onPress={() => router.replace('/(tabs)/focus' as never)}
          style={styles.primaryBtn}
        >
          <Text style={styles.primaryBtnText}>Back to focus</Text>
        </Pressable>

        {pkg ? (
          emergencyGranted ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoText}>
                Emergency access granted for {appLabel} ({EMERGENCY_ALLOW_MINUTES} minutes). This was
                recorded as a distraction.
              </Text>
            </View>
          ) : countdownLeft !== null ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoText}>
                Emergency access unlocks {appLabel} for {EMERGENCY_ALLOW_MINUTES} minutes in{' '}
                {countdownLeft}s (recorded as a distraction)...
              </Text>
            </View>
          ) : (
            <Pressable
              onPress={() => setCountdownLeft(EMERGENCY_WAIT_SECONDS)}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>
                Emergency access ({EMERGENCY_WAIT_SECONDS}s wait)
              </Text>
            </Pressable>
          )
        ) : null}

        <Text style={styles.honestNote}>
          Honest note: No normal app can make blocking unbreakable — a determined user can still
          disable Accessibility permission in Android Settings.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0F172A' },
  container: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center', gap: 16 },
  iconWrap: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: { fontSize: 11, fontWeight: '800', color: '#818CF8', letterSpacing: 1 },
  title: { fontSize: 26, fontWeight: '900', color: '#F8FAFC', textAlign: 'center' },
  subtitle: { fontSize: 15, fontWeight: '700', color: '#CBD5E1', textAlign: 'center' },
  primaryBtn: {
    width: '100%',
    backgroundColor: colors.brand.indigo,
    borderRadius: radii.button,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryBtn: {
    width: '100%',
    backgroundColor: '#1E293B',
    borderRadius: radii.button,
    paddingVertical: 13,
    alignItems: 'center',
  },
  secondaryBtnText: { color: '#CBD5E1', fontSize: 13, fontWeight: '700' },
  infoBox: { width: '100%', backgroundColor: '#1E293B', borderRadius: 14, padding: 14 },
  infoText: { color: '#FDE68A', fontSize: 13, fontWeight: '700', textAlign: 'center', lineHeight: 19 },
  honestNote: { color: '#64748B', fontSize: 11, textAlign: 'center', lineHeight: 16, marginTop: 12 },
});
