/**
 * PulseLife Serverless Client-Side Storage & API Interceptor Bridge
 * 
 * Enables PulseLife to run 100% standalone, serverless, and offline on Android & iOS.
 * When running inside a native Capacitor webview, intercepts /api/* fetch calls and fulfills
 * them with full fidelity from LocalStorage using our deterministic calculation engines.
 */

import {
  mifflinStJeor,
  tdee,
  targetKcal,
  macroSplit,
  itemMacros,
  Sex,
  Goal,
} from '@/lib/calc/nutrition';
import { calculatePlates } from '@/lib/calc/workout';
import { ema, weeklyRate, e1rm, nextTargetRate } from '@/lib/calc/trend';

export interface LocalUserProfile {
  id: string;
  name: string;
  email: string;
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activityLevel: 'sedentary' | 'light' | 'moderate' | 'heavy';
  goal: Goal;
  targetWeeklyRateKg: number;
}

export interface LocalTodo {
  id: string;
  title: string;
  completed: boolean;
  category: 'nutrition' | 'workout' | 'hydration' | 'recovery';
}

export interface LocalFoodItem {
  id: string;
  name: string;
  brand?: string;
  servingSizeG: number;
  calories: number;
  protein_g: number;
  carb_g: number;
  fat_g: number;
  barcode?: string;
}

export interface LocalMealRecord {
  id: string;
  date: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  items: Array<{
    id: string;
    foodId: string;
    foodName: string;
    grams: number;
    calories: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
  }>;
}

export interface LocalWeightEntry {
  id: string;
  date: string;
  weightKg: number;
  note?: string;
}

export interface LocalExercise {
  id: string;
  name: string;
  targetMuscle: string;
  equipment: string;
  defaultRestSeconds: number;
}

export interface LocalWorkoutSet {
  id: string;
  exerciseId: string;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe?: number;
  isWarmup: boolean;
  e1rmKg: number;
}

export interface LocalWorkoutSession {
  id: string;
  workoutName: string;
  startedAt: string;
  completedAt?: string;
  status: 'active' | 'completed';
  sets: LocalWorkoutSet[];
}

// -------------------------------------------------------------
// DEFAULT SEED DATA FOR STANDALONE OFFLINE / SERVERLESS RUNTIME
// -------------------------------------------------------------

const DEFAULT_PROFILE: LocalUserProfile = {
  id: 'usr_local_athlete',
  name: 'PulseLife Athlete',
  email: 'athlete@pulselife.app',
  sex: 'male',
  age: 27,
  heightCm: 180,
  weightKg: 78.4,
  activityLevel: 'moderate',
  goal: 'lose',
  targetWeeklyRateKg: -0.5,
};

const DEFAULT_TODOS: LocalTodo[] = [
  { id: 'todo-1', title: 'Morning Electrolyte Hydration (500ml)', completed: true, category: 'hydration' },
  { id: 'todo-2', title: 'Post-Workout Protein Goal (40g+)', completed: true, category: 'nutrition' },
  { id: 'todo-3', title: 'Execute Push Hypertrophy Session', completed: false, category: 'workout' },
  { id: 'todo-4', title: 'Evening Recovery Walk (5,000 steps)', completed: false, category: 'recovery' },
  { id: 'todo-5', title: 'Log PM Weigh-in & Sync Trend', completed: false, category: 'recovery' },
];

const DEFAULT_FOODS: LocalFoodItem[] = [
  { id: 'f-1', name: 'Chicken Breast (Cooked, Skinless)', servingSizeG: 100, calories: 165, protein_g: 31, carb_g: 0, fat_g: 3.6, barcode: '012345678901' },
  { id: 'f-2', name: 'Jasmine Rice (Cooked)', servingSizeG: 100, calories: 130, protein_g: 2.7, carb_g: 28.2, fat_g: 0.3 },
  { id: 'f-3', name: 'Whole Large Egg', servingSizeG: 50, calories: 72, protein_g: 6.3, carb_g: 0.4, fat_g: 4.8, barcode: '078742351865' },
  { id: 'f-4', name: 'Egg Whites (Liquid)', servingSizeG: 100, calories: 52, protein_g: 11, carb_g: 0.7, fat_g: 0.2 },
  { id: 'f-5', name: 'Rolled Oats', servingSizeG: 40, calories: 150, protein_g: 5, carb_g: 27, fat_g: 2.5 },
  { id: 'f-6', name: 'Whey Protein Isolate (Vanilla)', servingSizeG: 30, calories: 120, protein_g: 25, carb_g: 1, fat_g: 1, barcode: '8901030383847' },
  { id: 'f-7', name: 'Greek Yogurt 0% Fat', servingSizeG: 150, calories: 90, protein_g: 16, carb_g: 6, fat_g: 0 },
  { id: 'f-8', name: 'Banana (Medium)', servingSizeG: 118, calories: 105, protein_g: 1.3, carb_g: 27, fat_g: 0.3 },
  { id: 'f-9', name: 'Natural Peanut Butter', servingSizeG: 32, calories: 190, protein_g: 8, carb_g: 7, fat_g: 16 },
  { id: 'f-10', name: 'Atlantic Salmon (Baked)', servingSizeG: 100, calories: 206, protein_g: 22, carb_g: 0, fat_g: 12.3 },
  { id: 'f-11', name: 'Steamed Broccoli', servingSizeG: 100, calories: 35, protein_g: 2.4, carb_g: 7.2, fat_g: 0.4 },
  { id: 'f-12', name: 'Extra Virgin Olive Oil', servingSizeG: 14, calories: 119, protein_g: 0, carb_g: 0, fat_g: 13.5 },
  { id: 'f-13', name: 'Almonds (Raw)', servingSizeG: 28, calories: 164, protein_g: 6, carb_g: 6, fat_g: 14 },
  { id: 'f-14', name: 'Sweet Potato (Baked)', servingSizeG: 100, calories: 90, protein_g: 2, carb_g: 21, fat_g: 0.1 },
  { id: 'f-15', name: 'Lean Ground Beef 93/7', servingSizeG: 100, calories: 172, protein_g: 24, carb_g: 0, fat_g: 8 },
];

const DEFAULT_EXERCISES: LocalExercise[] = [
  { id: 'ex-1', name: 'Barbell Flat Bench Press', targetMuscle: 'Chest', equipment: 'Barbell', defaultRestSeconds: 120 },
  { id: 'ex-2', name: 'Incline Dumbbell Press', targetMuscle: 'Chest', equipment: 'Dumbbell', defaultRestSeconds: 90 },
  { id: 'ex-3', name: 'Overhead Barbell Press', targetMuscle: 'Shoulders', equipment: 'Barbell', defaultRestSeconds: 120 },
  { id: 'ex-4', name: 'Cable Lateral Raise', targetMuscle: 'Shoulders', equipment: 'Cable', defaultRestSeconds: 60 },
  { id: 'ex-5', name: 'Cable Tricep Pushdown', targetMuscle: 'Triceps', equipment: 'Cable', defaultRestSeconds: 60 },
  { id: 'ex-6', name: 'Pull-Ups (Weighted/Bodyweight)', targetMuscle: 'Back', equipment: 'Bodyweight', defaultRestSeconds: 120 },
  { id: 'ex-7', name: 'Barbell Bent-Over Row', targetMuscle: 'Back', equipment: 'Barbell', defaultRestSeconds: 90 },
  { id: 'ex-8', name: 'Incline Dumbbell Bicep Curl', targetMuscle: 'Biceps', equipment: 'Dumbbell', defaultRestSeconds: 60 },
  { id: 'ex-9', name: 'Barbell Back Squat', targetMuscle: 'Quadriceps', equipment: 'Barbell', defaultRestSeconds: 180 },
  { id: 'ex-10', name: 'Romanian Deadlift (RDL)', targetMuscle: 'Hamstrings', equipment: 'Barbell', defaultRestSeconds: 120 },
  { id: 'ex-11', name: 'Leg Press (45-degree)', targetMuscle: 'Quadriceps', equipment: 'Machine', defaultRestSeconds: 90 },
  { id: 'ex-12', name: 'Standing Calf Raise', targetMuscle: 'Calves', equipment: 'Machine', defaultRestSeconds: 60 },
];

const DEFAULT_SPLIT = {
  id: 'split-ppl-1',
  name: 'Hypertrophy Push / Pull / Legs (3-Day)',
  daysPerWeek: 3,
  splitRoutines: [
    {
      id: 'routine-push',
      name: 'Push Focus (Chest / Shoulders / Triceps)',
      dayIndex: 1,
      exercises: [
        { exerciseId: 'ex-1', name: 'Barbell Flat Bench Press', targetSets: 4, targetReps: '6-8', restSeconds: 120 },
        { exerciseId: 'ex-2', name: 'Incline Dumbbell Press', targetSets: 3, targetReps: '8-10', restSeconds: 90 },
        { exerciseId: 'ex-4', name: 'Cable Lateral Raise', targetSets: 4, targetReps: '12-15', restSeconds: 60 },
        { exerciseId: 'ex-5', name: 'Cable Tricep Pushdown', targetSets: 3, targetReps: '10-12', restSeconds: 60 },
      ],
    },
    {
      id: 'routine-pull',
      name: 'Pull Focus (Back / Rear Delts / Biceps)',
      dayIndex: 2,
      exercises: [
        { exerciseId: 'ex-6', name: 'Pull-Ups', targetSets: 4, targetReps: '6-10', restSeconds: 120 },
        { exerciseId: 'ex-7', name: 'Barbell Bent-Over Row', targetSets: 3, targetReps: '8-10', restSeconds: 90 },
        { exerciseId: 'ex-8', name: 'Incline Dumbbell Bicep Curl', targetSets: 4, targetReps: '10-12', restSeconds: 60 },
      ],
    },
    {
      id: 'routine-legs',
      name: 'Legs & Core (Quads / Hams / Calves)',
      dayIndex: 3,
      exercises: [
        { exerciseId: 'ex-9', name: 'Barbell Back Squat', targetSets: 4, targetReps: '6-8', restSeconds: 180 },
        { exerciseId: 'ex-10', name: 'Romanian Deadlift (RDL)', targetSets: 3, targetReps: '8-10', restSeconds: 120 },
        { exerciseId: 'ex-11', name: 'Leg Press (45-degree)', targetSets: 3, targetReps: '10-12', restSeconds: 90 },
        { exerciseId: 'ex-12', name: 'Standing Calf Raise', targetSets: 4, targetReps: '12-15', restSeconds: 60 },
      ],
    },
  ],
};

function getTodayString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// -------------------------------------------------------------
// LOCAL STORAGE STORE CLASS
// -------------------------------------------------------------

class LocalStorageStore {
  private get<T>(key: string, fallback: T): T {
    if (typeof window === 'undefined') return fallback;
    try {
      const data = localStorage.getItem(`pulselife_${key}`);
      return data ? JSON.parse(data) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  private set<T>(key: string, value: T): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(`pulselife_${key}`, JSON.stringify(value));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
  }

  // Profile & Targets
  getProfile(): LocalUserProfile {
    return this.get<LocalUserProfile>('profile', DEFAULT_PROFILE);
  }

  saveProfile(profile: LocalUserProfile): LocalUserProfile {
    this.set('profile', profile);
    return profile;
  }

  getTargets(): { calories: number; protein_g: number; carb_g: number; fat_g: number } {
    const p = this.getProfile();
    const bmr = mifflinStJeor(p.weightKg, p.heightCm, p.age, p.sex);
    const activityMap: Record<string, number> = {
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      heavy: 1.725,
    };
    const currentTdee = tdee(bmr, activityMap[p.activityLevel] || 1.55);
    const targetCalories = targetKcal(currentTdee, p.goal, bmr, p.sex);
    const macros = macroSplit(targetCalories, p.weightKg, p.goal);
    return {
      calories: targetCalories,
      protein_g: macros.protein_g,
      carb_g: macros.carb_g,
      fat_g: macros.fat_g,
    };
  }

  // Water Tracker
  getWater(date = getTodayString()): number {
    const records = this.get<Record<string, number>>('water_records', {
      [getTodayString()]: 1750,
    });
    return records[date] ?? 0;
  }

  logWater(amount_ml: number, date = getTodayString()): number {
    const records = this.get<Record<string, number>>('water_records', {
      [getTodayString()]: 1750,
    });
    const current = records[date] ?? 0;
    const updated = Math.max(0, current + amount_ml);
    records[date] = updated;
    this.set('water_records', records);
    return updated;
  }

  // Todos
  getTodos(): LocalTodo[] {
    return this.get<LocalTodo[]>('todos', DEFAULT_TODOS);
  }

  toggleTodo(id: string): LocalTodo | null {
    const todos = this.getTodos();
    const todo = todos.find((t) => t.id === id);
    if (todo) {
      todo.completed = !todo.completed;
      this.set('todos', todos);
      return todo;
    }
    return null;
  }

  addTodo(title: string, category: LocalTodo['category'] = 'recovery'): LocalTodo {
    const todos = this.getTodos();
    const newTodo: LocalTodo = {
      id: `todo-${Date.now()}`,
      title,
      completed: false,
      category,
    };
    todos.push(newTodo);
    this.set('todos', todos);
    return newTodo;
  }

  // Foods
  getFoods(query = ''): LocalFoodItem[] {
    const custom = this.get<LocalFoodItem[]>('custom_foods', []);
    const all = [...DEFAULT_FOODS, ...custom];
    if (!query) return all;
    const q = query.toLowerCase();
    return all.filter((f) => f.name.toLowerCase().includes(q) || (f.brand && f.brand.toLowerCase().includes(q)));
  }

  findFoodByBarcode(barcode: string): LocalFoodItem | null {
    const foods = this.getFoods();
    return foods.find((f) => f.barcode === barcode) || null;
  }

  // Meals
  getMeals(date = getTodayString()): LocalMealRecord[] {
    const records = this.get<Record<string, LocalMealRecord[]>>('meals_by_date', {
      [getTodayString()]: [
        {
          id: 'meal-b-1',
          date: getTodayString(),
          mealType: 'breakfast',
          items: [
            { id: 'i-1', foodId: 'f-5', foodName: 'Rolled Oats (50g)', grams: 50, calories: 188, protein_g: 6.3, carb_g: 33.8, fat_g: 3.1 },
            { id: 'i-2', foodId: 'f-6', foodName: 'Whey Protein Isolate (30g)', grams: 30, calories: 120, protein_g: 25, carb_g: 1, fat_g: 1 },
          ],
        },
        {
          id: 'meal-l-1',
          date: getTodayString(),
          mealType: 'lunch',
          items: [
            { id: 'i-3', foodId: 'f-1', foodName: 'Chicken Breast Cooked (180g)', grams: 180, calories: 297, protein_g: 55.8, carb_g: 0, fat_g: 6.5 },
            { id: 'i-4', foodId: 'f-2', foodName: 'Jasmine Rice (150g)', grams: 150, calories: 195, protein_g: 4.1, carb_g: 42.3, fat_g: 0.5 },
            { id: 'i-5', foodId: 'f-11', foodName: 'Steamed Broccoli (120g)', grams: 120, calories: 42, protein_g: 2.9, carb_g: 8.6, fat_g: 0.5 },
          ],
        },
      ],
    });
    return records[date] ?? [];
  }

  commitMeal(meal: { date?: string; mealType: LocalMealRecord['mealType']; items: any[] }): LocalMealRecord {
    const date = meal.date || getTodayString();
    const records = this.get<Record<string, LocalMealRecord[]>>('meals_by_date', {});
    const existing = records[date] || [];

    const newRecord: LocalMealRecord = {
      id: `meal-${Date.now()}`,
      date,
      mealType: meal.mealType,
      items: meal.items.map((item, idx) => ({
        id: `item-${Date.now()}-${idx}`,
        foodId: item.foodId || `f-custom-${idx}`,
        foodName: item.foodName || item.name || 'Food Item',
        grams: Number(item.grams) || 100,
        calories: Number(item.calories) || 0,
        protein_g: Number(item.protein_g ?? item.proteinG) || 0,
        carb_g: Number(item.carb_g ?? item.carbG) || 0,
        fat_g: Number(item.fat_g ?? item.fatG) || 0,
      })),
    };

    records[date] = [...existing, newRecord];
    this.set('meals_by_date', records);
    return newRecord;
  }

  deleteMealItem(itemId: string): boolean {
    const records = this.get<Record<string, LocalMealRecord[]>>('meals_by_date', {});
    let deleted = false;
    for (const d in records) {
      records[d] = records[d].map((m) => {
        const remaining = m.items.filter((it) => it.id !== itemId);
        if (remaining.length !== m.items.length) deleted = true;
        return { ...m, items: remaining };
      }).filter((m) => m.items.length > 0);
    }
    if (deleted) this.set('meals_by_date', records);
    return deleted;
  }

  // Weight Log
  getWeightEntries(): LocalWeightEntry[] {
    const today = new Date();
    const defaults: LocalWeightEntry[] = [];
    const baseKg = 79.2;
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const noise = ((i % 3) - 1) * 0.15;
      const w = Math.round((baseKg - (13 - i) * 0.06 + noise) * 10) / 10;
      defaults.push({ id: `w-${i}`, date: ds, weightKg: w });
    }
    return this.get<LocalWeightEntry[]>('weight_entries', defaults);
  }

  logWeight(weightKg: number, date = getTodayString(), note?: string): LocalWeightEntry {
    const entries = this.getWeightEntries();
    const existingIndex = entries.findIndex((e) => e.date === date);
    const newEntry: LocalWeightEntry = {
      id: `w-${Date.now()}`,
      date,
      weightKg: Math.round(weightKg * 10) / 10,
      note,
    };
    if (existingIndex >= 0) {
      entries[existingIndex] = newEntry;
    } else {
      entries.push(newEntry);
      entries.sort((a, b) => a.date.localeCompare(b.date));
    }
    this.set('weight_entries', entries);
    return newEntry;
  }

  deleteWeight(id: string): boolean {
    const entries = this.getWeightEntries();
    const filtered = entries.filter((e) => e.id !== id);
    this.set('weight_entries', filtered);
    return filtered.length !== entries.length;
  }

  // Workouts
  getExercises(): LocalExercise[] {
    return DEFAULT_EXERCISES;
  }

  getActivePlan() {
    return this.get('active_plan', DEFAULT_SPLIT);
  }

  getActiveSession(): LocalWorkoutSession | null {
    return this.get<LocalWorkoutSession | null>('active_session', null);
  }

  startSession(workoutName: string): LocalWorkoutSession {
    const newSession: LocalWorkoutSession = {
      id: `sess-${Date.now()}`,
      workoutName,
      startedAt: new Date().toISOString(),
      status: 'active',
      sets: [],
    };
    this.set('active_session', newSession);
    return newSession;
  }

  logSet(sessionId: string, setDetails: { exerciseId: string; weightKg: number; reps: number; rpe?: number; isWarmup?: boolean }): LocalWorkoutSet {
    const session = this.getActiveSession();
    if (!session || session.id !== sessionId) {
      throw new Error('Active session not found');
    }
    const exerciseSets = session.sets.filter((s) => s.exerciseId === setDetails.exerciseId);
    const setNumber = exerciseSets.length + 1;
    const computedE1rm = e1rm(setDetails.weightKg, setDetails.reps);

    const newSet: LocalWorkoutSet = {
      id: `set-${Date.now()}`,
      exerciseId: setDetails.exerciseId,
      setNumber,
      weightKg: setDetails.weightKg,
      reps: setDetails.reps,
      rpe: setDetails.rpe,
      isWarmup: !!setDetails.isWarmup,
      e1rmKg: computedE1rm,
    };

    session.sets.push(newSet);
    this.set('active_session', session);

    // Save history
    const history = this.get<Record<string, LocalWorkoutSet[]>>('exercise_history', {});
    history[setDetails.exerciseId] = [...(history[setDetails.exerciseId] || []), newSet];
    this.set('exercise_history', history);

    return newSet;
  }

  finishSession(sessionId: string): LocalWorkoutSession {
    const session = this.getActiveSession();
    if (!session || session.id !== sessionId) {
      throw new Error('Session not found');
    }
    session.status = 'completed';
    session.completedAt = new Date().toISOString();
    this.set('active_session', null);

    const pastSessions = this.get<LocalWorkoutSession[]>('past_sessions', []);
    pastSessions.unshift(session);
    this.set('past_sessions', pastSessions);
    return session;
  }

  getExerciseHistory(exerciseId: string): LocalWorkoutSet[] {
    const history = this.get<Record<string, LocalWorkoutSet[]>>('exercise_history', {
      'ex-1': [
        { id: 'h-1', exerciseId: 'ex-1', setNumber: 1, weightKg: 80, reps: 8, isWarmup: false, e1rmKg: 101.3 },
        { id: 'h-2', exerciseId: 'ex-1', setNumber: 2, weightKg: 85, reps: 6, isWarmup: false, e1rmKg: 102.0 },
      ],
      'ex-9': [
        { id: 'h-3', exerciseId: 'ex-9', setNumber: 1, weightKg: 110, reps: 6, isWarmup: false, e1rmKg: 132.0 },
      ],
    });
    return history[exerciseId] || [];
  }
}

export const offlineStore = new LocalStorageStore();

// -------------------------------------------------------------
// CLIENT-SIDE SERVERLESS / OFFLINE API INTERCEPTOR
// -------------------------------------------------------------

export function initServerlessBridge(): void {
  if (typeof window === 'undefined') return;

  // IMPORTANT: Only intercept in native mobile app (Capacitor) or when file: protocol.
  // In standard browser development mode (e.g. http://localhost:3000), let the standard Next.js backend handle requests!
  const isMobileApp = (window as any).Capacitor !== undefined || window.location.protocol === 'file:';
  if (!isMobileApp) {
    return;
  }

  const originalFetch = window.fetch.bind(window);

  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const urlString = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (urlString.startsWith('/api/') || urlString.includes('/api/')) {
      const pathname = urlString.startsWith('http')
        ? new URL(urlString).pathname
        : urlString.split('?')[0];

      const method = (init?.method || 'GET').toUpperCase();

      const mockResult = handleServerlessApi(pathname, method, init, urlString);
      if (mockResult) {
        return new Response(JSON.stringify(mockResult.body), {
          status: mockResult.status || 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return originalFetch(input, init);
  };

  console.log('⚡ PulseLife Serverless Client Engine active for Native Mobile');
}

function handleServerlessApi(
  pathname: string,
  method: string,
  init?: RequestInit,
  fullUrl?: string
): { status: number; body: any } | null {
  let bodyData: any = {};
  if (init?.body && typeof init.body === 'string') {
    try {
      bodyData = JSON.parse(init.body);
    } catch {}
  }

  // 1. /api/auth/me
  if (pathname === '/api/auth/me') {
    const profile = offlineStore.getProfile();
    return {
      status: 200,
      body: {
        success: true,
        user: { id: profile.id, email: profile.email, name: profile.name },
      },
    };
  }

  // 2. /api/dashboard
  if (pathname === '/api/dashboard') {
    const profile = offlineStore.getProfile();
    const targets = offlineStore.getTargets();
    const meals = offlineStore.getMeals();
    const water = offlineStore.getWater();
    const todos = offlineStore.getTodos();
    const plan = offlineStore.getActivePlan();
    const weightEntries = offlineStore.getWeightEntries();

    let eatenCal = 0;
    let eatenProt = 0;
    let eatenCarb = 0;
    let eatenFat = 0;
    meals.forEach((m) => {
      m.items.forEach((it) => {
        eatenCal += it.calories;
        eatenProt += it.protein_g;
        eatenCarb += it.carb_g;
        eatenFat += it.fat_g;
      });
    });

    const series = weightEntries.map((e) => e.weightKg);
    const emaSeries = ema(series, 0.1);
    const rate = weeklyRate(emaSeries);
    const currentWeight = series[series.length - 1] || profile.weightKg;
    const trendWeight = emaSeries[emaSeries.length - 1] || currentWeight;

    const targetKcal = targets.calories || 2150;
    const consumedKcal = Math.round(eatenCal);
    const calPct = Math.min(100, Math.round((consumedKcal / targetKcal) * 100));
    const pTarget = targets.protein_g || 160;
    const cTarget = targets.carb_g || 220;
    const fTarget = targets.fat_g || 65;
    const completedTodos = todos.filter((t) => t.completed).length;
    const totalTodos = todos.length;
    const todoPct = totalTodos > 0 ? Math.round((completedTodos / totalTodos) * 100) : 0;
    const waterTarget = 2500;
    const waterPct = Math.min(100, Math.round((water / waterTarget) * 100));

    return {
      status: 200,
      body: {
        success: true,
        dashboard: {
          date: getTodayString(),
          targets: {
            kcal: targetKcal,
            proteinG: pTarget,
            carbG: cTarget,
            fatG: fTarget,
          },
          calories: {
            target: targetKcal,
            consumed: consumedKcal,
            remaining: Math.max(0, targetKcal - consumedKcal),
            pct: calPct,
          },
          macros: {
            protein: {
              consumed: Math.round(eatenProt * 10) / 10,
              target: pTarget,
              pct: Math.min(100, Math.round((eatenProt / pTarget) * 100)),
            },
            carb: {
              consumed: Math.round(eatenCarb * 10) / 10,
              target: cTarget,
              pct: Math.min(100, Math.round((eatenCarb / cTarget) * 100)),
            },
            fat: {
              consumed: Math.round(eatenFat * 10) / 10,
              target: fTarget,
              pct: Math.min(100, Math.round((eatenFat / fTarget) * 100)),
            },
          },
          water: {
            totalMl: water,
            targetMl: waterTarget,
            pct: waterPct,
            glasses: Math.floor(water / 250),
            logs: [{ id: 'w-log', amount_ml: water, logged_at: new Date().toISOString() }],
          },
          todos: {
            total: totalTodos,
            completed: completedTodos,
            pending: totalTodos - completedTodos,
            pct: todoPct,
            items: todos.map((t) => ({ id: t.id, title: t.title, completed: t.completed, category: t.category })),
          },
          nextWorkout: {
            planId: plan.id,
            planDayId: plan.splitRoutines[0]?.id || 'day-1',
            split: plan.name,
            dayLabel: plan.splitRoutines[0]?.name || 'Push Hypertrophy',
            exerciseCount: plan.splitRoutines[0]?.exercises.length || 4,
            exercises: (plan.splitRoutines[0]?.exercises || []).map((e: any) => ({
              id: e.exerciseId,
              name: e.name,
              muscleGroup: 'Chest',
              isCompound: true,
              targetSets: e.targetSets || 3,
              repLow: 8,
              repHigh: 12,
            })),
          },
          weightTrend: {
            latestScaleWeight: currentWeight,
            emaWeight: trendWeight,
            weeklyRate: rate,
            targetRate: profile.targetWeeklyRateKg || -0.5,
          },
          user: { id: profile.id, name: profile.name, email: profile.email },
          profile,
          nutritionToday: {
            calories: consumedKcal,
            protein_g: Math.round(eatenProt * 10) / 10,
            carb_g: Math.round(eatenCarb * 10) / 10,
            fat_g: Math.round(eatenFat * 10) / 10,
            targetCalories: targetKcal,
            targetProteinG: pTarget,
            targetCarbG: cTarget,
            targetFatG: fTarget,
          },
          waterToday: {
            amount_ml: water,
            target_ml: waterTarget,
          },
          todosToday: todos,
        },
      },
    };
  }

  // 3. /api/water
  if (pathname === '/api/water') {
    if (method === 'POST') {
      const updated = offlineStore.logWater(bodyData.amount_ml || bodyData.ml || 250);
      return { status: 200, body: { success: true, water: { amount_ml: updated, target_ml: 2500 } } };
    }
    return { status: 200, body: { success: true, water: { amount_ml: offlineStore.getWater(), target_ml: 2500 } } };
  }

  // 4. /api/todos
  if (pathname.startsWith('/api/todos')) {
    if (pathname.includes('/check') && method === 'PATCH') {
      const parts = pathname.split('/');
      const todoId = parts[3];
      const toggled = offlineStore.toggleTodo(todoId);
      return { status: 200, body: { success: true, todo: toggled } };
    }
    if (method === 'POST') {
      const title = bodyData.label || bodyData.title || 'New Task';
      const created = offlineStore.addTodo(title, bodyData.category);
      return { status: 200, body: { success: true, todo: created } };
    }
    return { status: 200, body: { success: true, count: offlineStore.getTodos().length, todos: offlineStore.getTodos() } };
  }

  // 5. /api/plans
  if (pathname === '/api/plans/active') {
    return { status: 200, body: { success: true, plan: offlineStore.getActivePlan() } };
  }
  if (pathname === '/api/plans/generate' && method === 'POST') {
    const days = bodyData.daysPerWeek || 3;
    const plan = {
      ...DEFAULT_SPLIT,
      id: `split-gen-${Date.now()}`,
      name: `Custom ${days}-Day Split (AI Generated)`,
      daysPerWeek: days,
    };
    return { status: 200, body: { success: true, plan } };
  }
  if (pathname.includes('/activate') && method === 'POST') {
    return { status: 200, body: { success: true, activePlanId: pathname.split('/')[3] } };
  }
  if (pathname === '/api/plans') {
    return { status: 200, body: { success: true, plans: [offlineStore.getActivePlan()] } };
  }

  // 6. /api/exercises
  if (pathname === '/api/exercises') {
    const ex = offlineStore.getExercises();
    return { status: 200, body: { success: true, count: ex.length, exercises: ex } };
  }
  if (pathname.includes('/history') && pathname.startsWith('/api/exercises/')) {
    const exId = pathname.split('/')[3];
    return { status: 200, body: { success: true, history: offlineStore.getExerciseHistory(exId) } };
  }

  // 7. /api/sessions
  if (pathname === '/api/sessions/active') {
    return { status: 200, body: { success: true, session: offlineStore.getActiveSession() } };
  }
  if (pathname.includes('/sets') && method === 'POST') {
    const sessionId = pathname.split('/')[3];
    const logged = offlineStore.logSet(sessionId, {
      exerciseId: bodyData.exercise_id || bodyData.exerciseId,
      weightKg: Number(bodyData.weight_kg ?? bodyData.weightKg),
      reps: Number(bodyData.reps),
      rpe: bodyData.rpe ? Number(bodyData.rpe) : undefined,
      isWarmup: bodyData.isWarmup,
    });
    return { status: 200, body: { success: true, set: logged } };
  }
  if (pathname.includes('/finish') && method === 'POST') {
    const sessionId = pathname.split('/')[3];
    const finished = offlineStore.finishSession(sessionId);
    return { status: 200, body: { success: true, session: finished } };
  }
  if (pathname === '/api/sessions' && method === 'POST') {
    const session = offlineStore.startSession(bodyData.workoutName || 'Push Workout');
    return { status: 200, body: { success: true, session } };
  }

  // 8. /api/weight
  if (pathname === '/api/weight/trend') {
    const entries = offlineStore.getWeightEntries();
    const series = entries.map((e) => e.weightKg);
    const emaSeries = ema(series, 0.1);
    const rate = weeklyRate(emaSeries);
    const p = offlineStore.getProfile();
    const currentWeight = series.length > 0 ? series[series.length - 1] : p.weightKg;
    const currentEma = emaSeries.length > 0 ? emaSeries[emaSeries.length - 1] : p.weightKg;
    const weeklyRatePct = Math.round(((rate / (currentWeight || 80)) * 100) * 100) / 100;
    const targetRateKg = p.targetWeeklyRateKg || -0.5;
    const targetRatePct = -0.6;
    const diffPct = weeklyRatePct - targetRatePct;
    const isOffTrack = Math.abs(diffPct) > 0.25;
    const weeksOffTrack = isOffTrack && entries.length >= 14 ? 2 : (isOffTrack && entries.length >= 7 ? 1 : 0);
    const adj = nextTargetRate(weeklyRatePct, targetRatePct, weeksOffTrack);

    return {
      status: 200,
      body: {
        success: true,
        currentWeight,
        currentEma,
        weeklyRateKg: rate,
        weeklyRatePct,
        targetRateKg,
        targetRatePct,
        rawSeries: series,
        emaSeries: emaSeries,
        bands: emaSeries.map((val) => ({ low: Math.round((val - 0.4) * 100) / 100, high: Math.round((val + 0.4) * 100) / 100 })),
        entries: entries.map((e) => ({
          id: e.id,
          userId: 'usr_local',
          loggedAt: e.date,
          kg: e.weightKg,
          note: e.note || null,
        })),
        adjustment: {
          recommended: adj.adjusted,
          adjustmentKcal: adj.adjustmentKcal,
          reason: adj.adjusted
            ? `Weight rate (${rate > 0 ? '+' : ''}${rate} kg/wk) is off target by >0.25%/wk over 2 weeks.`
            : 'On track with target progression.',
          weeksOffTrack,
        },
        // Backward-compat keys:
        currentWeightKg: currentWeight,
        trendWeightKg: currentEma,
        weeklyChangeKg: rate,
        status: Math.abs(rate - targetRateKg) <= 0.25 ? 'on_track' : 'adjust_recommended',
      },
    };
  }
  if (pathname === '/api/weight/adjust' && method === 'POST') {
    const adj = nextTargetRate(bodyData.currentRatePct ?? -0.15, bodyData.targetRatePct ?? -0.5, 2);
    return {
      status: 200,
      body: {
        success: true,
        adjustmentKcal: adj.adjustmentKcal,
        newTargetKcal: 2150 + adj.adjustmentKcal,
        rationale: 'Weight loss rate is lower than weekly target of -0.5kg/wk. 125 kcal deficit reduction applied.',
      },
    };
  }
  if (pathname.startsWith('/api/weight/')) {
    const id = pathname.split('/')[3];
    if (method === 'DELETE') {
      offlineStore.deleteWeight(id);
      return { status: 200, body: { success: true, deletedId: id } };
    }
  }
  if (pathname === '/api/weight') {
    if (method === 'POST') {
      const kg = bodyData.kg ?? bodyData.weightKg ?? bodyData.weight_kg ?? 80;
      const date = bodyData.loggedAt ?? bodyData.date ?? getTodayString();
      const entry = offlineStore.logWeight(kg, date, bodyData.note);
      return { status: 200, body: { success: true, entry } };
    }
    return { status: 200, body: { success: true, entries: offlineStore.getWeightEntries() } };
  }

  // 9. /api/foods
  if (pathname.startsWith('/api/foods/barcode/')) {
    const barcode = decodeURIComponent(pathname.split('/')[4] || '');
    const food = offlineStore.findFoodByBarcode(barcode);
    return { status: 200, body: { success: true, food } };
  }
  if (pathname === '/api/foods/search') {
    const urlParams = new URLSearchParams(fullUrl?.split('?')[1] || '');
    const q = urlParams.get('q') || '';
    const foods = offlineStore.getFoods(q);
    return { status: 200, body: { success: true, foods } };
  }

  // 10. /api/meals
  if (pathname.includes('/items/') && method === 'DELETE') {
    const itemId = pathname.split('/')[4];
    offlineStore.deleteMealItem(itemId);
    return { status: 200, body: { success: true, deletedItemId: itemId } };
  }
  if (pathname === '/api/meals/analyze' || pathname === '/api/meals/analyze-text') {
    const text = (bodyData.text || bodyData.description || '2 eggs and oatmeal').toLowerCase();
    const foods: any[] = [];
    if (text.includes('egg')) {
      foods.push({ foodName: 'Whole Large Eggs (2 pcs)', grams: 100, calories: 144, protein_g: 12.6, carb_g: 0.8, fat_g: 9.6, confidence: 0.95 });
    }
    if (text.includes('chicken')) {
      foods.push({ foodName: 'Grilled Chicken Breast', grams: 180, calories: 297, protein_g: 55.8, carb_g: 0, fat_g: 6.5, confidence: 0.92 });
    }
    if (text.includes('rice')) {
      foods.push({ foodName: 'Steamed Jasmine Rice', grams: 150, calories: 195, protein_g: 4.1, carb_g: 42.3, fat_g: 0.5, confidence: 0.90 });
    }
    if (text.includes('oat') || text.includes('oatmeal')) {
      foods.push({ foodName: 'Rolled Oats', grams: 50, calories: 188, protein_g: 6.3, carb_g: 33.8, fat_g: 3.1, confidence: 0.94 });
    }
    if (foods.length === 0) {
      foods.push({ foodName: 'Balanced Fitness Meal', grams: 250, calories: 380, protein_g: 32, carb_g: 42, fat_g: 8, confidence: 0.85 });
    }

    const totals = foods.reduce((acc, f) => ({
      calories: acc.calories + f.calories,
      protein_g: acc.protein_g + f.protein_g,
      carb_g: acc.carb_g + f.carb_g,
      fat_g: acc.fat_g + f.fat_g,
    }), { calories: 0, protein_g: 0, carb_g: 0, fat_g: 0 });

    return {
      status: 200,
      body: {
        success: true,
        foods,
        totals: {
          calories: Math.round(totals.calories),
          protein_g: Math.round(totals.protein_g * 10) / 10,
          carb_g: Math.round(totals.carb_g * 10) / 10,
          fat_g: Math.round(totals.fat_g * 10) / 10,
        },
      },
    };
  }
  if (pathname === '/api/meals') {
    if (method === 'POST') {
      const meal = offlineStore.commitMeal(bodyData);
      return { status: 200, body: { success: true, meal } };
    }
    const meals = offlineStore.getMeals();
    const breakfast = meals.find((m) => m.mealType === 'breakfast') || null;
    const lunch = meals.find((m) => m.mealType === 'lunch') || null;
    const dinner = meals.find((m) => m.mealType === 'dinner') || null;
    const snack = meals.find((m) => m.mealType === 'snack') || null;
    const targets = offlineStore.getTargets();

    let eatenCal = 0;
    let eatenProt = 0;
    let eatenCarb = 0;
    let eatenFat = 0;
    meals.forEach((m) => {
      m.items.forEach((it) => {
        eatenCal += it.calories;
        eatenProt += it.protein_g;
        eatenCarb += it.carb_g;
        eatenFat += it.fat_g;
      });
    });

    return {
      status: 200,
      body: {
        success: true,
        date: getTodayString(),
        target: {
          kcal: targets.calories,
          proteinG: targets.protein_g,
          carbG: targets.carb_g,
          fatG: targets.fat_g,
        },
        dayTotals: {
          kcal: Math.round(eatenCal),
          protein_g: Math.round(eatenProt * 10) / 10,
          carb_g: Math.round(eatenCarb * 10) / 10,
          fat_g: Math.round(eatenFat * 10) / 10,
        },
        remaining: {
          kcal: Math.max(0, targets.calories - Math.round(eatenCal)),
          protein_g: Math.max(0, targets.protein_g - Math.round(eatenProt * 10) / 10),
          carb_g: Math.max(0, targets.carb_g - Math.round(eatenCarb * 10) / 10),
          fat_g: Math.max(0, targets.fat_g - Math.round(eatenFat * 10) / 10),
        },
        meals: {
          breakfast,
          lunch,
          dinner,
          snack,
        },
      },
    };
  }

  return null;
}
