import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const REMINDERS_KEY = 'pulselife_daily_reminders_enabled';
const DAILY_REMINDER_ID_KEY = 'pulselife_daily_reminder_id';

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
