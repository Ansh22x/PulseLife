import React, { useEffect } from 'react';
import { Slot, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { ProfileProvider, useProfile } from '../lib/profile-context';
import { getActiveOrPausedFocusSessionLocal } from '../lib/sqlite-focus';
import { restoreAppRemindersAfterFocus } from '../lib/notifications';
import { disableFocusDnd } from '../modules/pulselife-interruption/src';

function ProfileGate() {
  const { profile } = useProfile();
  const segments = useSegments();
  const router = useRouter();
  const navigationState = useRootNavigationState();

  useEffect(() => {
    // Navigating before the root navigator has mounted throws; wait until it is ready.
    if (!navigationState?.key) return;
    const firstSegment = segments[0] as string | undefined;
    const inOnboarding = firstSegment === '(onboarding)';

    if (!profile && !inOnboarding) {
      router.replace('/(onboarding)/create-profile' as any);
    } else if (profile && inOnboarding) {
      router.replace('/(tabs)');
    }
  }, [profile, segments, router, navigationState?.key]);

  return <Slot />;
}

export default function RootLayout() {
  useEffect(() => {
    // Safety guarantee: never leave the phone stuck in Focus DND if no session is active on launch.
    const active = getActiveOrPausedFocusSessionLocal();
    if (!active) {
      disableFocusDnd().catch(() => {});
      restoreAppRemindersAfterFocus().catch(() => {});
    }
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <BottomSheetModalProvider>
        <ProfileProvider>
          <StatusBar style="dark" />
          <ProfileGate />
        </ProfileProvider>
      </BottomSheetModalProvider>
    </GestureHandlerRootView>
  );
}
