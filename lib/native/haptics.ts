/**
 * Native Haptic Feedback Service for PulseLife
 * 
 * Provides tactile feedback for:
 * - Workout set completion & PRs
 * - Rest timer expiration (multi-pulse vibration)
 * - Plate loading & weight increments
 * - Water tracker and to-do checks
 * 
 * Works seamlessly via Capacitor Haptics with graceful Web Vibration API fallback.
 */

import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

export async function hapticImpact(style: 'light' | 'medium' | 'heavy' = 'medium'): Promise<void> {
  try {
    const impactMap = {
      light: ImpactStyle.Light,
      medium: ImpactStyle.Medium,
      heavy: ImpactStyle.Heavy,
    };
    await Haptics.impact({ style: impactMap[style] });
  } catch (e) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      const ms = style === 'light' ? 15 : style === 'medium' ? 30 : 60;
      navigator.vibrate(ms);
    }
  }
}

export async function hapticSuccess(): Promise<void> {
  try {
    await Haptics.notification({ type: NotificationType.Success });
  } catch (e) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([40, 60, 80]);
    }
  }
}

export async function hapticWarning(): Promise<void> {
  try {
    await Haptics.notification({ type: NotificationType.Warning });
  } catch (e) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([60, 40, 60]);
    }
  }
}

export async function hapticSelection(): Promise<void> {
  try {
    await Haptics.selectionChanged();
  } catch (e) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(10);
    }
  }
}

/**
 * High-intensity vibration alert when rest timer hits zero
 * Multi-pulse pattern: vibrate 300ms, pause 150ms, vibrate 500ms
 */
export async function hapticTimerAlert(): Promise<void> {
  try {
    await Haptics.vibrate({ duration: 800 });
  } catch (e) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([300, 150, 500]);
    }
  }
}
