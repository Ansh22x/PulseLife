import React, { useEffect } from 'react';
import { Slot, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { ProfileProvider, useProfile } from '../lib/profile-context';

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
    const inAuth = firstSegment === '(auth)';

    if (!profile && !inOnboarding) {
      router.replace('/(onboarding)/create-profile' as any);
    } else if (profile && (inOnboarding || inAuth)) {
      router.replace('/(tabs)');
    }
  }, [profile, segments, router, navigationState?.key]);

  return <Slot />;
}

export default function RootLayout() {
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
