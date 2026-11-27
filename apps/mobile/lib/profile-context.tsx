import React, { createContext, useContext, useState } from 'react';
import { Goal, Sex } from '@pulselife/domain';
import {
  clearLocalProfile,
  getLocalProfile,
  LocalProfile,
  saveLocalProfile,
} from './sqlite';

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
  }) => LocalProfile;
  resetProfile: () => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<LocalProfile | null>(() => getLocalProfile());

  const saveProfile = (input: {
    name: string;
    weightKg: number;
    heightCm: number;
    age: number;
    sex: Sex;
    goal: Goal;
    activityFactor: number;
  }) => {
    const saved = saveLocalProfile(input);
    setProfile(saved);
    return saved;
  };

  const resetProfile = () => {
    clearLocalProfile();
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
