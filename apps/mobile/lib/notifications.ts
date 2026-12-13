import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const REMINDERS_KEY = 'pulselife_daily_reminders_enabled';
const DAILY_REMINDER_ID_KEY = 'pulselife_daily_reminder_id';
const REMINDERS_SUPPRESSED_KEY = 'pulselife_reminders_suppressed_for_focus';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      // Android 13+ will not show the permission prompt until a channel exists.
      await Notifications.setNotificationChannelAsync('default', {
        name: 'PulseLife',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const current = await Notifications.getPermissionsAsync();
    if (current.status === 'granted') return true;
    const req = await Notifications.requestPermissionsAsync();
    return req.status === 'granted';
  } catch {
    return false;
  }
}

export async function scheduleRestTimerNotification(seconds: number): Promise<string | null> {
  try {
    const ok = await ensureNotificationPermission();
    if (!ok) return null;
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Rest Timer Complete',
        body: 'Time to hit your next set in PulseLife!',
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, Math.round(seconds)),
      },
    });
    return id;
  } catch {
    return null;
  }
}

export async function cancelScheduledNotification(id: string | null): Promise<void> {
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // ignore if already fired or dismissed
  }
}

export async function getDailyRemindersEnabled(): Promise<boolean> {
  try {
    const val = await SecureStore.getItemAsync(REMINDERS_KEY);
    return val === '1';
  } catch {
    return false;
  }
}

export async function toggleDailyReminders(nextEnabled: boolean): Promise<boolean> {
  try {
    const existingId = await SecureStore.getItemAsync(DAILY_REMINDER_ID_KEY);
    if (existingId) {
      await cancelScheduledNotification(existingId);
      await SecureStore.deleteItemAsync(DAILY_REMINDER_ID_KEY);
    }

    if (nextEnabled) {
      const ok = await ensureNotificationPermission();
      if (!ok) {
        await SecureStore.setItemAsync(REMINDERS_KEY, '0');
        return false;
      }
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'PulseLife Daily Check-In',
          body: 'Log your morning weigh-in, hydration, and meals to stay on track.',
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: 9,
          minute: 0,
        },
      });
      await SecureStore.setItemAsync(DAILY_REMINDER_ID_KEY, id);
      await SecureStore.setItemAsync(REMINDERS_KEY, '1');
      return true;
    }

    await SecureStore.setItemAsync(REMINDERS_KEY, '0');
    return false;
  } catch {
    return false;
  }
}

/**
 * Schedules the end-of-session Focus/Study alert on a high-priority alarm-compatible channel
 * so it still reaches the user when DND is active.
 */
async function ensureFocusAlarmChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('focus-alarm', {
    name: 'Focus Timer Alerts',
    importance: Notifications.AndroidImportance.MAX,
    bypassDnd: true,
  });
}

/**
 * "You left your session" nudge, scheduled when the user leaves the app and cancelled when they return.
 * Uses the bypass-DND channel so PulseLife's own Do Not Disturb does not swallow it.
 */
export async function scheduleAwayNudgeNotification(seconds: number, label = 'Focus'): Promise<string | null> {
  try {
    const ok = await ensureNotificationPermission();
    if (!ok) return null;
    await ensureFocusAlarmChannel();
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Back to your session?',
        body: `Your ${label} session is still running. Tap to return.`,
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, Math.round(seconds)),
        ...(Platform.OS === 'android' ? { channelId: 'focus-alarm' } : {}),
      },
    });
  } catch {
    return null;
  }
}

export async function scheduleFocusEndNotification(seconds: number, title = 'Focus Session Complete'): Promise<string | null> {
  try {
    const ok = await ensureNotificationPermission();
    if (!ok) return null;
    await ensureFocusAlarmChannel();
    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body: 'Your session has finished. Tap to review and log.',
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, Math.round(seconds)),
        ...(Platform.OS === 'android' ? { channelId: 'focus-alarm' } : {}),
      },
    });
  } catch {
    return null;
  }
}

/**
 * Suppresses PulseLife's own daily reminders while a Focus/Study session is active,
 * remembering whether they were enabled so they can be restored afterward.
 */
export async function suppressAppRemindersForFocus(): Promise<void> {
  try {
    const wasEnabled = await getDailyRemindersEnabled();
    if (!wasEnabled) return;
    await SecureStore.setItemAsync(REMINDERS_SUPPRESSED_KEY, '1');
    const existingId = await SecureStore.getItemAsync(DAILY_REMINDER_ID_KEY);
    if (existingId) {
      await cancelScheduledNotification(existingId);
      await SecureStore.deleteItemAsync(DAILY_REMINDER_ID_KEY);
    }
  } catch {
    // ignore
  }
}

export async function restoreAppRemindersAfterFocus(): Promise<void> {
  try {
    const wasSuppressed = await SecureStore.getItemAsync(REMINDERS_SUPPRESSED_KEY);
    if (wasSuppressed !== '1') return;
    await SecureStore.deleteItemAsync(REMINDERS_SUPPRESSED_KEY);
    await toggleDailyReminders(true);
  } catch {
    // ignore
  }
}
