import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { awaySeconds, classifyLeaveCause, isCountedInterruption, shouldAutoAbandon } from '@pulselife/domain';
import type { FocusSessionRecord, InterruptionRecord } from '@pulselife/domain';
import { isScreenInteractive } from '../modules/pulselife-interruption/src';
import { cancelScheduledNotification, scheduleAwayNudgeNotification } from './notifications';
import {
  awayOptionsFromSettings,
  beginInterruptionLocal,
  deleteInterruptionLocal,
  endOpenInterruptionLocal,
  pauseFocusSessionLocal,
  resumeFocusSessionLocal,
} from './sqlite-focus';
import type { FocusSettingsRecord } from './sqlite-focus';

let suppressUntilMs = 0;

/**
 * Call right before PulseLife itself sends the user to a system screen (for example the Do Not Disturb access
 * settings). Leaving the app for that is deliberate and must not count as a distraction.
 */
export function suppressAwayDetectionFor(ms: number) {
  suppressUntilMs = Math.max(suppressUntilMs, Date.now() + ms);
}

export interface AwayReturnInfo {
  interruption: InterruptionRecord;
  awayS: number;
  /** true when it counts as a distraction (not excused, past the grace period, not just a locked screen). */
  counted: boolean;
}

export interface UseAwayDetectionArgs {
  session: FocusSessionRecord | null;
  settings: FocusSettingsRecord;
  /** The session record changed because strict mode paused/resumed it. */
  onSessionChanged: (session: FocusSessionRecord | null) => void;
  /** The user came back after a counted absence (show "You were away..." with an Excuse option). */
  onReturn: (info: AwayReturnInfo) => void;
  /** Strict mode: one absence was long enough to abandon the session. */
  onAutoAbandon: (info: AwayReturnInfo) => void;
  /** Called whenever interruption rows were written so the UI can refresh its counters. */
  onChanged?: () => void;
}

/**
 * Detects the user leaving the app (home button, switching apps, a call screen, locking the phone) while a
 * Focus/Study session is running.
 *
 * What it can and cannot know: React Native only reports that the app left the foreground. On Android a native
 * helper tells us whether the screen was still on, which separates "locked the phone" from "left the app", but
 * the app cannot tell the home screen apart from another app without special permissions. The UI says
 * "left the app" for that reason.
 *
 * Handlers read the latest props through refs so the AppState subscription is created exactly once.
 */
export function useAwayDetection(args: UseAwayDetectionArgs) {
  const argsRef = useRef(args);
  argsRef.current = args;
  const openRef = useRef<InterruptionRecord | null>(null);
  const nudgeIdRef = useRef<string | null>(null);

  useEffect(() => {
    const cancelNudge = () => {
      const id = nudgeIdRef.current;
      nudgeIdRef.current = null;
      if (id) cancelScheduledNotification(id);
    };

    const onLeave = () => {
      const { session, settings, onSessionChanged, onChanged } = argsRef.current;
      if (!session || session.status !== 'active') return; // paused sessions are not "away"
      if (settings.awayMode === 'off') return;
      if (Date.now() < suppressUntilMs) return; // a deliberate trip to a system settings screen
      if (openRef.current) return; // already away

      const cause = classifyLeaveCause(isScreenInteractive());
      const counts = cause !== 'screen_off' || settings.awayCountScreenOff;

      let autoPaused = false;
      if (settings.awayMode === 'strict' && counts) {
        const paused = pauseFocusSessionLocal(session.id);
        if (paused) {
          autoPaused = true;
          onSessionChanged(paused);
        }
      }
      openRef.current = beginInterruptionLocal({ sessionId: session.id, cause, autoPaused });
      onChanged?.();

      if (counts) {
        const label = session.kind === 'study' ? 'study' : 'focus';
        scheduleAwayNudgeNotification(settings.awayNudgeS, label).then((id) => {
          // If the user already came back while this was being scheduled, drop it immediately.
          if (openRef.current) nudgeIdRef.current = id;
          else if (id) cancelScheduledNotification(id);
        });
      }
    };

    const onReturnToApp = () => {
      const { settings, onSessionChanged, onReturn, onAutoAbandon, onChanged } = argsRef.current;
      suppressUntilMs = 0;
      const open = openRef.current;
      if (!open) return;
      openRef.current = null;
      cancelNudge();

      const ended = endOpenInterruptionLocal(open.session_id);
      if (!ended) return;
      const now = Date.now();
      const awayS = awaySeconds(ended, now);
      const opts = awayOptionsFromSettings(settings);

      // Too short to matter: do not keep a row for it.
      if (awayS < opts.graceS) {
        deleteInterruptionLocal(ended.id);
        if (ended.auto_paused) {
          onSessionChanged(resumeFocusSessionLocal(ended.session_id));
        }
        onChanged?.();
        return;
      }

      const counted = isCountedInterruption(ended, opts, now);
      const info: AwayReturnInfo = { interruption: ended, awayS, counted };

      if (settings.awayMode === 'strict' && counted && shouldAutoAbandon(awayS, settings.awayAbandonMin)) {
        onChanged?.();
        onAutoAbandon(info);
        return;
      }
      if (ended.auto_paused) {
        onSessionChanged(resumeFocusSessionLocal(ended.session_id));
      }
      onChanged?.();
      if (counted) onReturn(info);
    };

    const sub = AppState.addEventListener('change', (next) => {
      // iOS reports 'inactive' for control center / notification center / app switcher: only 'background' is leaving.
      if (next === 'background') onLeave();
      else if (next === 'active') onReturnToApp();
    });
    return () => {
      sub.remove();
      cancelNudge();
    };
  }, []);
}
