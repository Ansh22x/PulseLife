/**
 * Native Local Notifications Service for PulseLife
 * 
 * Provides:
 * 1. Lock screen Rest Timer countdown & expiration alert (runs even when phone is locked)
 * 2. 24/7 Daily Fitness & Nutrition Reminders (Morning weigh-in, Midday fuel, Evening hydration)
 */

import { LocalNotifications } from '@capacitor/local-notifications';

const REST_TIMER_NOTIFICATION_ID = 9001;

export async function requestNotificationPermissions(): Promise<boolean> {
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status.display === 'granted') {
      return true;
    }
    const request = await LocalNotifications.requestPermissions();
    return request.display === 'granted';
  } catch (e) {
    console.warn('Native notifications not available in current environment:', e);
    return false;
  }
}

/**
 * Schedule a lock-screen notification when the workout rest timer completes
 */
export async function scheduleRestTimerNotification(seconds: number, exerciseName?: string): Promise<void> {
  try {
    // Cancel any previous rest timer alert
    await cancelRestTimerNotification();

    if (seconds <= 0) return;

    const targetDate = new Date(Date.now() + seconds * 1000);
    const exercise = exerciseName ? `for ${exerciseName}` : 'ready';

    await LocalNotifications.schedule({
      notifications: [
        {
          id: REST_TIMER_NOTIFICATION_ID,
          title: '🔥 Rest Time Finished!',
          body: `Time to lift! Next set ${exercise}. Keep the intensity high.`,
          schedule: { at: targetDate, allowWhileIdle: true },
          sound: 'beep.wav',
          extra: { type: 'rest_timer' },
        },
      ],
    });
  } catch (e) {
    console.warn('Could not schedule native rest timer notification:', e);
  }
}

/**
 * Cancel the active rest timer notification
 */
export async function cancelRestTimerNotification(): Promise<void> {
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: REST_TIMER_NOTIFICATION_ID }],
    });
  } catch (e) {
    // Ignore cancellation errors
  }
}

/**
 * Schedule 24/7 Recurring Daily Smart Reminders
 */
export async function scheduleDailyReminders(): Promise<void> {
  try {
    const granted = await requestNotificationPermissions();
    if (!granted) return;

    // Clear existing reminder set (IDs 101-104)
    await LocalNotifications.cancel({
      notifications: [{ id: 101 }, { id: 102 }, { id: 103 }, { id: 104 }],
    });

    const now = new Date();

    const reminders = [
      {
        id: 101,
        title: '⚖️ Morning Weigh-in & Hydration',
        body: 'Step on the scale and drink 500ml of water to start your day strong.',
        hour: 8,
        minute: 30,
      },
      {
        id: 102,
        title: '🥗 Midday Nutrition Check',
        body: 'Check your protein intake! Log your lunch to stay on track for your goal.',
        hour: 13,
        minute: 0,
      },
      {
        id: 103,
        title: '🏋️‍♂️ Time to Train',
        body: "Today's workout session is primed. Open PulseLife to begin your sets.",
        hour: 18,
        minute: 30,
      },
      {
        id: 104,
        title: '💧 Daily Water Goal Reminder',
        body: 'Reach your 2,500ml hydration target before winding down for recovery.',
        hour: 21,
        minute: 0,
      },
    ];

    const notificationsToSchedule = reminders.map((r) => {
      const scheduleTime = new Date();
      scheduleTime.setHours(r.hour, r.minute, 0, 0);
      if (scheduleTime <= now) {
        scheduleTime.setDate(scheduleTime.getDate() + 1);
      }

      return {
        id: r.id,
        title: r.title,
        body: r.body,
        schedule: {
          at: scheduleTime,
          every: 'day' as const,
          allowWhileIdle: true,
        },
      };
    });

    await LocalNotifications.schedule({ notifications: notificationsToSchedule });
    console.log('✅ 24/7 Daily Smart Reminders scheduled successfully');
  } catch (e) {
    console.warn('Failed to schedule daily reminders:', e);
  }
}

/**
 * Cancel all scheduled reminders
 */
export async function cancelAllReminders(): Promise<void> {
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications });
    }
  } catch (e) {
    console.warn('Failed to cancel reminders:', e);
  }
}
