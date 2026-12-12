import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { getTodayDateStr } from './date';

/**
 * If the user is looking at "today" and the clock passes midnight while the app stays open
 * (foreground or resumed from background), move the selected date to the new day.
 * If they deliberately browsed to another date, leave it alone.
 */
export function useTodayRollover(selectedDate: string, setSelectedDate: (d: string) => void) {
  const lastToday = useRef(getTodayDateStr());
  const selectedRef = useRef(selectedDate);
  selectedRef.current = selectedDate;

  useEffect(() => {
    const check = () => {
      const today = getTodayDateStr();
      if (today === lastToday.current) return;
      const wasViewingOldToday = selectedRef.current === lastToday.current;
      lastToday.current = today;
      if (wasViewingOldToday) setSelectedDate(today);
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    const timer = setInterval(check, 60 * 1000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [setSelectedDate]);
}
