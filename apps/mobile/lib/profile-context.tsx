import React, { createContext, useContext, useState } from 'react';
import { Goal, Sex } from '@pulselife/domain';
import {
  clearLocalProfile,
  clearUserDataLocal,
  getLocalProfile,
  LocalProfile,
  saveLocalProfile,
} from './sqlite';
import { clearFitnessDataLocal, getWeightTrendLocal, logWeightLocal } from './sqlite-fitness';
import { clearFocusDataLocal } from './sqlite-focus';
import { getTodayDateStr } from './date';
import { restoreAppRemindersAfterFocus, toggleDailyReminders } from './notifications';
import { disableFocusDnd } from '../modules/pulselife-interruption/src';

interface ProfileContextValue {
  profile: LocalProfile | null;
  saveProfile: (input: {
    name: string;
    weightKg: number;
    heightCm: number;
    age: number;
    sex: Sex;
    goal: Goal;
    activityFactor: number;
    /** Omit to keep the stored adaptive adjustment. */
    kcalAdjustment?: number;
    kcalAdjustedOn?: string | null;
  }) => LocalProfile;
  resetProfile: () => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<LocalProfile | null>(() => getLocalProfile());

  const saveProfile: ProfileContextValue['saveProfile'] = (input) => {
    const isNew = getLocalProfile() === null;
    const saved = saveLocalProfile(input);
    if (isNew && !getWeightTrendLocal(saved.goal).hasData) {
      // The starting weight from onboarding is the first real weigh-in (replaces the old fake demo data).
      logWeightLocal({ kg: saved.weightKg, loggedAt: getTodayDateStr(), note: 'Starting weight' }, saved.goal, saved.weightKg);
    }
    setProfile(saved);
    return saved;
  };

  const resetProfile = () => {
    // Wipe everything so a new profile never inherits the previous person's meals, weights and workouts.
    clearUserDataLocal();
    clearFitnessDataLocal();
    clearFocusDataLocal();
    clearLocalProfile();
    disableFocusDnd().catch(() => {});
    restoreAppRemindersAfterFocus().catch(() => {});
    toggleDailyReminders(false).catch(() => {});
    setProfile(null);
  };

  return (
    <ProfileContext.Provider value={{ profile, saveProfile, resetProfile }}>
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error('useProfile must be used within ProfileProvider');
  }
  return ctx;
}
