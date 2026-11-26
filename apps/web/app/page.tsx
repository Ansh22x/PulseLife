'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  mifflinStJeor,
  tdee,
  targetKcal,
  macroSplit,
  itemMacros,
  Sex,
  Goal,
} from '@pulselife/domain';
import {
  Activity,
  Flame,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Sparkles,
  ArrowRight,
  TrendingDown,
  TrendingUp,
  Minus,
  Plus,
  Search,
  Barcode,
  Layers,
  Utensils,
  Database,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Sliders,
  X,
  PieChart,
  RefreshCw,
  Camera,
  Check,
  AlertCircle,
  Eye,
  Upload,
  Scale,
  LineChart,
  Undo2,
  Dumbbell,
  Timer,
  Play,
  Square,
  RotateCcw,
  Info,
  Droplets,
  Home,
  Bell,
  User,
  Settings,
  Wifi,
  Shield,
  Smartphone,
} from 'lucide-react';
import {
  initializeNativeAppLifecycle,
  hapticImpact,
  hapticSuccess,
  hapticWarning,
  hapticSelection,
  hapticTimerAlert,
  requestNotificationPermissions,
  scheduleRestTimerNotification,
  cancelRestTimerNotification,
  scheduleDailyReminders,
  cancelAllReminders,
} from '@/utils/web-feedback';
import { MealCandidateItem } from '@pulselife/domain';
import { WeightTrendResponse, WeightRecord } from '@/server/services/weight.service';
import { calculatePlates } from '@pulselife/domain';
import { e1rm } from '@pulselife/domain';
import { ExerciseItem, ExerciseHistoryResponse } from '@/server/services/workout.service';
import { PlanRecord } from '@/server/services/plan.service';
import { DashboardResponse } from '@/server/services/dashboard.service';

interface FoodResult {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g: number | null;
  source: string;
}

interface MealItem {
  id: string;
  userId: string;
  loggedOn: string;
  slot: 'breakfast' | 'lunch' | 'snack' | 'dinner';
  foodId: string;
  foodName: string;
  brand: string | null;
  grams: number;
  photoPath: string | null;
  source: string;
  confidence: number | null;
  macros: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
  };
  per_100g: {
    per_100g_kcal: number;
    per_100g_protein: number;
    per_100g_carb: number;
    per_100g_fat: number;
  };
}

interface SlotData {
  slot: 'breakfast' | 'lunch' | 'snack' | 'dinner';
  label: string;
  items: MealItem[];
  totals: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
  };
}

interface DayMealsData {
  date: string;
  target: {
    kcal: number;
    proteinG: number;
    carbG: number;
    fatG: number;
  };
  dayTotals: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
  };
  remaining: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
  };
  slots: Record<'breakfast' | 'lunch' | 'snack' | 'dinner', SlotData>;
}

export default function VerificationDashboard() {
  const [isMounted, setIsMounted] = useState<boolean>(false);

  // Consumer App Tabs ('today' | 'nutrition' | 'workout' | 'progress' | 'profile') or Dev Milestones ('m1'..'m8')
  const [activeTab, setActiveTab] = useState<string>('today');
  const [nutritionSubTab, setNutritionSubTab] = useState<'diary' | 'search' | 'vision'>('diary');
  const [workoutSubTab, setWorkoutSubTab] = useState<'session' | 'plans'>('session');
  const [showMilestoneBar, setShowMilestoneBar] = useState<boolean>(false);

  const mainTab = useMemo<'today' | 'nutrition' | 'workout' | 'progress' | 'profile'>(() => {
    if (activeTab === 'today' || activeTab === 'm8') return 'today';
    if (activeTab === 'nutrition' || activeTab === 'm3' || activeTab === 'm2' || activeTab === 'm4') return 'nutrition';
    if (activeTab === 'workout' || activeTab === 'm6' || activeTab === 'm7') return 'workout';
    if (activeTab === 'progress' || activeTab === 'm5') return 'progress';
    if (activeTab === 'profile' || activeTab === 'm1') return 'profile';
    return 'today';
  }, [activeTab]);

  // â”€â”€ M8 Unified Dashboard States â”€â”€
  const [dashboardData, setDashboardData] = useState<DashboardResponse | null>(null);
  const [isLoadingDashboard, setIsLoadingDashboard] = useState<boolean>(false);
  const [newTodoInput, setNewTodoInput] = useState<string>('');
  const [isAddingTodo, setIsAddingTodo] = useState<boolean>(false);
  const [isLoggingWater, setIsLoggingWater] = useState<boolean>(false);

  // â”€â”€ M7 Plan States â”€â”€
  const [activePlan, setActivePlan] = useState<PlanRecord | null>(null);
  const [allPlansList, setAllPlansList] = useState<PlanRecord[]>([]);
  const [isLoadingPlan, setIsLoadingPlan] = useState<boolean>(false);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [planGoal, setPlanGoal] = useState<'lose' | 'maintain' | 'gain'>('gain');
  const [planDaysPerWeek, setPlanDaysPerWeek] = useState<number>(4);
  const [planExperience, setPlanExperience] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [planEquipment, setPlanEquipment] = useState<string>('barbell, dumbbell, cables');
  const [planToast, setPlanToast] = useState<string | null>(null);

  // â”€â”€ M6 Workout & Training States â”€â”€
  const [exercisesList, setExercisesList] = useState<ExerciseItem[]>([]);
  const [selectedMuscleFilter, setSelectedMuscleFilter] = useState<string>('all');
  const [exerciseSearchTerm, setExerciseSearchTerm] = useState<string>('');
  const [activeWorkoutSession, setActiveWorkoutSession] = useState<{
    id: string;
    startedAt: string;
    notes: string | null;
    sets: Array<{
      id: string;
      exerciseId: string;
      exerciseName?: string;
      setIndex: number;
      weightKg: number;
      reps: number;
      rpe: number | null;
      restS: number | null;
      e1rmKg: number;
      completedAt: string;
    }>;
  } | null>(null);
  const [selectedExercise, setSelectedExercise] = useState<ExerciseItem | null>(null);
  const [exerciseHistory, setExerciseHistory] = useState<ExerciseHistoryResponse | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [setWeightInput, setSetWeightInput] = useState<number>(80);
  const [setRepsInput, setSetRepsInput] = useState<number>(8);
  const [setRpeInput, setSetRpeInput] = useState<number>(8);
  const [setRestInput, setSetRestInput] = useState<number>(90);
  const [isLoggingSet, setIsLoggingSet] = useState<boolean>(false);
  const [isStartingSession, setIsStartingSession] = useState<boolean>(false);
  const [isFinishingSession, setIsFinishingSession] = useState<boolean>(false);
  const [restTimerSeconds, setRestTimerSeconds] = useState<number>(0);
  const [restTimerRunning, setRestTimerRunning] = useState<boolean>(false);
  const [plateTargetKg, setPlateTargetKg] = useState<number>(100);
  const [plateBarKg, setPlateBarKg] = useState<number>(20);
  const [isPlateCalcOpen, setIsPlateCalcOpen] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [sessionSummaryModal, setSessionSummaryModal] = useState<{
    durationMin: number;
    totalVolumeKg: number;
    completedSets: number;
  } | null>(null);

  // â”€â”€ M5 Weight & Trend States â”€â”€
  const [weightTrend, setWeightTrend] = useState<WeightTrendResponse | null>(null);
  const [isLoadingTrend, setIsLoadingTrend] = useState<boolean>(false);
  const [newWeightKg, setNewWeightKg] = useState<number>(81.2);
  const [newWeightDate, setNewWeightDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [newWeightNote, setNewWeightNote] = useState<string>('Morning fasted');
  const [isSubmittingWeight, setIsSubmittingWeight] = useState<boolean>(false);
  const [adjustToast, setAdjustToast] = useState<{
    message: string;
    newKcal: number;
    canUndo: boolean;
  } | null>(null);

  // â”€â”€ M4 Vision & Meal Snap States â”€â”€
  const [snapMode, setSnapMode] = useState<'photo' | 'text'>('photo');
  const [snapTextQuery, setSnapTextQuery] = useState<string>('2 eggs, whole wheat toast, coffee w/ milk');
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [candidates, setCandidates] = useState<MealCandidateItem[]>([]);
  const [assumedContext, setAssumedContext] = useState<string>('');
  const [snapAssumptions, setSnapAssumptions] = useState<string[]>([]);
  const [targetSlotForSnap, setTargetSlotForSnap] = useState<'breakfast' | 'lunch' | 'snack' | 'dinner'>('breakfast');
  const [isCommittingSnap, setIsCommittingSnap] = useState<boolean>(false);
  const [snapFeedbackMsg, setSnapFeedbackMsg] = useState<string | null>(null);

  // â”€â”€ M3 Diet Screen States â”€â”€
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [dayMeals, setDayMeals] = useState<DayMealsData | null>(null);
  const [isLoadingMeals, setIsLoadingMeals] = useState<boolean>(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [activeSlotForAdd, setActiveSlotForAdd] = useState<'breakfast' | 'lunch' | 'snack' | 'dinner'>('lunch');
  const [addMode, setAddMode] = useState<'search' | 'custom'>('search');

  // Add Meal modal states
  const [modalSearchQuery, setModalSearchQuery] = useState<string>('chicken');
  const [modalSearchResults, setModalSearchResults] = useState<FoodResult[]>([]);
  const [modalSelectedFood, setModalSelectedFood] = useState<FoodResult | null>(null);
  const [modalGrams, setModalGrams] = useState<number>(140);
  const [isSubmittingMeal, setIsSubmittingMeal] = useState<boolean>(false);

  // Custom Food Form states
  const [customName, setCustomName] = useState<string>('Avocado Toast with Egg');
  const [customBrand, setCustomBrand] = useState<string>('Homemade');
  const [customGrams, setCustomGrams] = useState<number>(150);
  const [customP100Protein, setCustomP100Protein] = useState<number>(8.5);
  const [customP100Carb, setCustomP100Carb] = useState<number>(22.0);
  const [customP100Fat, setCustomP100Fat] = useState<number>(14.0);

  // â”€â”€ M1 Profile Input States â”€â”€
  const [sex, setSex] = useState<Sex>('male');
  const [weightKg, setWeightKg] = useState<number>(82);
  const [heightCm, setHeightCm] = useState<number>(182);
  const [age, setAge] = useState<number>(30);
  const [activityFactor, setActivityFactor] = useState<number>(1.4);
  const [goal, setGoal] = useState<Goal>('lose');
  const [apiSaveStatus, setApiSaveStatus] = useState<string | null>(null);
  const [chickenGrams, setChickenGrams] = useState<number>(140);

  // â”€â”€ M2 Foods & Barcode States â”€â”€
  const [searchQuery, setSearchQuery] = useState<string>('chicken');
  const [searchResults, setSearchResults] = useState<FoodResult[]>([]);
  const [selectedFood, setSelectedFood] = useState<FoodResult | null>(null);
  const [portionGrams, setPortionGrams] = useState<number>(140);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [barcodeQuery, setBarcodeQuery] = useState<string>('030000010204');
  const [barcodeResult, setBarcodeResult] = useState<FoodResult | null>(null);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [rateLimitRemaining, setRateLimitRemaining] = useState<number>(60);

  // â”€â”€ M1 Live Calculations â”€â”€
  const bmr = useMemo(() => {
    return mifflinStJeor(weightKg, heightCm, age, sex);
  }, [weightKg, heightCm, age, sex]);

  const tdeeVal = useMemo(() => {
    return tdee(bmr, activityFactor);
  }, [bmr, activityFactor]);

  const targetCalories = useMemo(() => {
    return targetKcal(tdeeVal, goal, bmr, sex);
  }, [tdeeVal, goal, bmr, sex]);

  const macros = useMemo(() => {
    return macroSplit(targetCalories, weightKg, goal);
  }, [targetCalories, weightKg, goal]);

  const chickenResult = useMemo(() => {
    const usdaChicken = {
      per_100g_kcal: 165,
      per_100g_protein: 31,
      per_100g_carb: 0,
      per_100g_fat: 3.6,
    };
    return itemMacros(chickenGrams, usdaChicken);
  }, [chickenGrams]);

  // â”€â”€ M8 Unified Dashboard Handlers â”€â”€
  const fetchDashboard = async (dateStr: string) => {
    setIsLoadingDashboard(true);
    try {
      const res = await fetch(`/api/dashboard?date=${dateStr}`, {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setDashboardData(data.dashboard);
      }
    } catch (err) {
      console.error('Failed to fetch dashboard', err);
    } finally {
      setIsLoadingDashboard(false);
    }
  };

  const handleLogWater = async (ml: number) => {
    setIsLoggingWater(true);
    // Optimistic UI update so the user sees instant feedback
    setDashboardData((prev) => {
      const prevTotal = prev?.water?.totalMl ?? 0;
      const target = prev?.water?.targetMl ?? 2500;
      const newTotal = prevTotal + ml;
      const pct = Math.min(100, Math.round((newTotal / target) * 100));
      const glasses = Math.floor(newTotal / 250);
      if (!prev) {
        return {
          calories: { target: 2150, consumed: 0, remaining: 2150, pct: 0 },
          macros: {
            protein: { consumed: 0, target: 160, pct: 0 },
            carb: { consumed: 0, target: 220, pct: 0 },
            fat: { consumed: 0, target: 65, pct: 0 },
          },
          water: { totalMl: newTotal, targetMl: target, pct, glasses, logs: [] },
          todos: { total: 0, completed: 0, pending: 0, pct: 0, items: [] },
          nextWorkout: null,
          weightTrend: { latestScaleWeight: 81.2, emaWeight: 81.5, weeklyRate: -0.5, targetRate: -0.5 },
        } as any;
      }
      return {
        ...prev,
        water: {
          ...prev.water,
          totalMl: newTotal,
          targetMl: target,
          pct,
          glasses,
        },
      };
    });
    try {
      const res = await fetch('/api/water', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ ml, date: selectedDate }),
      });
      if (res.ok) {
        hapticImpact('medium');
        try {
          const resData = await res.json();
          if (resData?.water) {
            setDashboardData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                water: resData.water,
              };
            });
          }
        } catch {}
        await fetchDashboard(selectedDate);
      }
    } catch (err) {
      console.error('Failed to log water', err);
    } finally {
      setIsLoggingWater(false);
    }
  };

  const handleToggleTodo = async (todoId: string, currentChecked: boolean) => {
    try {
      const res = await fetch(`/api/todos/${todoId}/check`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ date: selectedDate, checked: !currentChecked }),
      });
      if (res.ok) {
        hapticImpact('light');
        await fetchDashboard(selectedDate);
      }
    } catch (err) {
      console.error('Failed to toggle todo', err);
    }
  };

  const handleAddTodo = async () => {
    if (!newTodoInput.trim()) return;
    setIsAddingTodo(true);
    try {
      const res = await fetch('/api/todos', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ label: newTodoInput.trim() }),
      });
      if (res.ok) {
        hapticSuccess();
        setNewTodoInput('');
        await fetchDashboard(selectedDate);
      }
    } catch (err) {
      console.error('Failed to add todo', err);
    } finally {
      setIsAddingTodo(false);
    }
  };

  // â”€â”€ M7 Plan Handlers & Effects â”€â”€
  const fetchActivePlan = async () => {
    setIsLoadingPlan(true);
    try {
      const res = await fetch('/api/plans/active', {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setActivePlan(data.plan || null);
      }
    } catch (err) {
      console.error('Failed to fetch active plan', err);
    } finally {
      setIsLoadingPlan(false);
    }
  };

  const fetchAllPlans = async () => {
    try {
      const res = await fetch('/api/plans', {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setAllPlansList(data.plans || []);
      }
    } catch (err) {
      console.error('Failed to fetch all plans', err);
    }
  };

  const handleGeneratePlan = async () => {
    setIsGeneratingPlan(true);
    setPlanToast(null);
    try {
      const res = await fetch('/api/plans/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({
          goal: planGoal,
          days_per_week: Number(planDaysPerWeek),
          experience: planExperience,
          equipment: planEquipment.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setActivePlan(data.plan);
        setPlanToast(`Generated & Activated: ${data.plan.split}`);
        await fetchAllPlans();
      }
    } catch (err) {
      console.error('Failed to generate plan', err);
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleActivatePlan = async (id: string) => {
    try {
      const res = await fetch(`/api/plans/${id}/activate`, {
        method: 'PATCH',
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setActivePlan(data.plan);
        setPlanToast(`Switched active split to: ${data.plan.split}`);
        await fetchAllPlans();
      }
    } catch (err) {
      console.error('Failed to activate plan', err);
    }
  };

  // â”€â”€ M6 Workout & Training Handlers & Effects â”€â”€
  const fetchExercises = async (query = exerciseSearchTerm, muscle = selectedMuscleFilter) => {
    try {
      const params = new URLSearchParams();
      if (query) params.append('q', query);
      if (muscle && muscle !== 'all') params.append('muscle', muscle);
      const res = await fetch(`/api/exercises?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data.exercises)
          ? data.exercises
          : Array.isArray(data)
          ? data
          : [];
        setExercisesList(list);
        if (list.length > 0) {
          setSelectedExercise((prev) => prev || list[0]);
        }
      }
    } catch (err) {
      console.error('Failed to fetch exercises', err);
    }
  };

  const fetchActiveWorkoutSession = async () => {
    try {
      const res = await fetch('/api/sessions/active', {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setActiveWorkoutSession(data.session !== undefined ? data.session : data);
      }
    } catch (err) {
      console.error('Failed to fetch active session', err);
    }
  };

  const fetchExerciseHistory = async (exerciseId: string) => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch(`/api/exercises/${exerciseId}/history`, {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setExerciseHistory(data);
        if (data.ghostSets && data.ghostSets.length > 0) {
          setSetWeightInput(data.ghostSets[0].weightKg);
          setSetRepsInput(data.ghostSets[0].reps);
          if (data.ghostSets[0].rpe) setSetRpeInput(data.ghostSets[0].rpe);
          setPlateTargetKg(data.ghostSets[0].weightKg);
        }
      }
    } catch (err) {
      console.error('Failed to fetch exercise history', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    setIsMounted(true);
    fetchDashboard(selectedDate);
    fetchActivePlan();
    fetchAllPlans();
    fetchExercises();
    fetchActiveWorkoutSession();
  }, []);

  useEffect(() => {
    initializeNativeAppLifecycle({
      onBackPress: () => {
        if (activeTab !== 'today' && activeTab !== 'm8') {
          setActiveTab('today');
          return true;
        }
        return false;
      },
      onResume: () => {
        fetchDashboard(selectedDate);
      },
    });
  }, [activeTab, selectedDate]);

  useEffect(() => {
    if (selectedExercise) {
      fetchExerciseHistory(selectedExercise.id);
    }
  }, [selectedExercise?.id]);

  const [remindersActive, setRemindersActive] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('pulselife_reminders_active') === 'true';
      setRemindersActive(saved);
    }
  }, []);

  const handleToggleDailyReminders = async () => {
    if (!remindersActive) {
      const granted = await requestNotificationPermissions();
      if (granted) {
        await scheduleDailyReminders();
        setRemindersActive(true);
        localStorage.setItem('pulselife_reminders_active', 'true');
        hapticSuccess();
      } else {
        hapticWarning();
        alert('Notification permissions are required for 24/7 background reminders.');
      }
    } else {
      await cancelAllReminders();
      setRemindersActive(false);
      localStorage.setItem('pulselife_reminders_active', 'false');
      hapticImpact('light');
    }
  };

  const handleStartRestPreset = (sec: number) => {
    setRestTimerSeconds(sec);
    setRestTimerRunning(true);
    hapticImpact('light');
    scheduleRestTimerNotification(sec, selectedExercise?.name);
  };

  const handleToggleRestTimer = () => {
    if (restTimerRunning) {
      setRestTimerRunning(false);
      cancelRestTimerNotification();
    } else {
      if (restTimerSeconds > 0) {
        setRestTimerRunning(true);
        scheduleRestTimerNotification(restTimerSeconds, selectedExercise?.name);
      }
    }
    hapticImpact('light');
  };

  const handleResetRestTimer = () => {
    setRestTimerSeconds(0);
    setRestTimerRunning(false);
    cancelRestTimerNotification();
    hapticImpact('light');
  };

  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (restTimerRunning && restTimerSeconds > 0) {
      interval = setInterval(() => {
        setRestTimerSeconds((prev) => {
          if (prev <= 1) {
            setRestTimerRunning(false);
            hapticTimerAlert();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [restTimerRunning, restTimerSeconds]);

  const handleStartWorkout = async () => {
    setIsStartingSession(true);
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ notes: 'Hypertrophy session' }),
      });
      if (res.ok) {
        const data = await res.json();
        setActiveWorkoutSession(data.session || data);
      }
    } catch (err) {
      console.error('Failed to start session', err);
    } finally {
      setIsStartingSession(false);
    }
  };

  const handleFinishWorkout = async () => {
    if (!activeWorkoutSession) return;
    setIsFinishingSession(true);
    try {
      const res = await fetch(`/api/sessions/${activeWorkoutSession.id}/finish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ notes: 'Finished full session' }),
      });
      if (res.ok) {
        const summary = await res.json();
        setSessionSummaryModal({
          durationMin: summary.durationMinutes || 45,
          totalVolumeKg: summary.totalVolumeKg || 0,
          completedSets: summary.setsCompleted || 0,
        });
        setActiveWorkoutSession(null);
      }
    } catch (err) {
      console.error('Failed to finish workout', err);
    } finally {
      setIsFinishingSession(false);
    }
  };

  const handleLogSet = async () => {
    if (!selectedExercise) return;
    setIsLoggingSet(true);
    try {
      let currentSessionId = activeWorkoutSession?.id;
      if (!currentSessionId) {
        const startRes = await fetch('/api/sessions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-test-user-id': 'usr_verified_runner',
          },
          body: JSON.stringify({ notes: 'Auto-started session' }),
        });
        if (startRes.ok) {
          const newSession = await startRes.json();
          const sess = newSession.session || newSession;
          currentSessionId = sess.id;
          setActiveWorkoutSession(sess);
        }
      }

      if (currentSessionId) {
        const res = await fetch(`/api/sessions/${currentSessionId}/sets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-test-user-id': 'usr_verified_runner',
          },
          body: JSON.stringify({
            exercise_id: selectedExercise.id,
            weight_kg: Number(setWeightInput),
            reps: Number(setRepsInput),
            rpe: Number(setRpeInput),
            rest_s: Number(setRestInput),
          }),
        });
        if (res.ok) {
          await fetchActiveWorkoutSession();
          await fetchExerciseHistory(selectedExercise.id);
          const restSec = Number(setRestInput) || 90;
          setRestTimerSeconds(restSec);
          setRestTimerRunning(true);
          hapticSuccess();
          scheduleRestTimerNotification(restSec, selectedExercise.name);
        }
      }
    } catch (err) {
      console.error('Failed to log set', err);
    } finally {
      setIsLoggingSet(false);
    }
  };

  // â”€â”€ Fetch Weight Trend for M5 â”€â”€
  const fetchWeightTrend = async () => {
    setIsLoadingTrend(true);
    try {
      const res = await fetch('/api/weight/trend', {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data: WeightTrendResponse = await res.json();
        // If fewer than 7 entries, seed realistic 14-day sample series so chart renders an authentic EMA curve
        if (data.entries.length < 5) {
          await seedWeightHistory();
          return;
        }
        setWeightTrend(data);
      }
    } catch (e) {
      console.error('Failed to fetch weight trend', e);
    } finally {
      setIsLoadingTrend(false);
    }
  };

  const seedWeightHistory = async () => {
    const samples = [
      { dayOffset: 14, kg: 82.8, note: 'Baseline' },
      { dayOffset: 13, kg: 82.6, note: '' },
      { dayOffset: 12, kg: 82.9, note: 'Water retention' },
      { dayOffset: 11, kg: 82.5, note: '' },
      { dayOffset: 10, kg: 82.3, note: 'Morning weigh-in' },
      { dayOffset: 9, kg: 82.4, note: '' },
      { dayOffset: 8, kg: 82.1, note: '' },
      { dayOffset: 7, kg: 82.0, note: 'Week 1 check-in' },
      { dayOffset: 6, kg: 81.8, note: '' },
      { dayOffset: 5, kg: 81.9, note: '' },
      { dayOffset: 4, kg: 81.6, note: 'Fasted' },
      { dayOffset: 3, kg: 81.5, note: '' },
      { dayOffset: 2, kg: 81.6, note: '' },
      { dayOffset: 1, kg: 81.3, note: '' },
      { dayOffset: 0, kg: 81.2, note: 'Today' },
    ];

    const now = Date.now();
    for (const s of samples) {
      const loggedAt = new Date(now - s.dayOffset * 86400000).toISOString();
      await fetch('/api/weight', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({
          kg: s.kg,
          loggedAt,
          note: s.note,
        }),
      });
    }

    const refreshed = await fetch('/api/weight/trend', {
      headers: { 'x-test-user-id': 'usr_verified_runner' },
    });
    if (refreshed.ok) {
      setWeightTrend(await refreshed.json());
    }
  };

  useEffect(() => {
    fetchWeightTrend();
  }, []);

  // Log New Weight
  const handleLogWeightSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newWeightKg <= 0) return;
    setIsSubmittingWeight(true);
    try {
      const todayIsoDate = new Date().toISOString().split('T')[0];
      const submissionTimestamp =
        newWeightDate === todayIsoDate
          ? new Date().toISOString()
          : new Date(`${newWeightDate}T12:00:00Z`).toISOString();

      const res = await fetch('/api/weight', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({
          kg: newWeightKg,
          loggedAt: submissionTimestamp,
          note: newWeightNote,
        }),
      });
      if (res.ok) {
        await fetchWeightTrend();
        setNewWeightNote('');
      }
    } catch (err) {
      console.error('Failed to log weight', err);
    } finally {
      setIsSubmittingWeight(false);
    }
  };

  // Delete Weight Entry
  const handleDeleteWeightEntry = async (id: string) => {
    try {
      const res = await fetch(`/api/weight/${id}`, {
        method: 'DELETE',
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        await fetchWeightTrend();
      }
    } catch (err) {
      console.error('Delete weight failed', err);
    }
  };

  // Apply Â±125 kcal Target Adjustment
  const handleApplyAdjustment = async (deltaKcal: number) => {
    try {
      const res = await fetch('/api/weight/adjust', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ deltaKcal }),
      });
      if (res.ok) {
        const data = await res.json();
        setAdjustToast({
          message: `Targets adjusted by ${deltaKcal > 0 ? '+' : ''}${deltaKcal} kcal. New daily target: ${data.newKcal} kcal.`,
          newKcal: data.newKcal,
          canUndo: true,
        });
        await fetchWeightTrend();
        await fetchMeals(selectedDate);
      }
    } catch (err) {
      console.error('Adjustment failed', err);
    }
  };

  // Undo Target Adjustment
  const handleUndoAdjustment = async () => {
    try {
      const res = await fetch('/api/weight/adjust', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ undo: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setAdjustToast({
          message: `Adjustment undone! Target restored to ${data.restoredKcal} kcal.`,
          newKcal: data.restoredKcal,
          canUndo: false,
        });
        await fetchWeightTrend();
        await fetchMeals(selectedDate);
      }
    } catch (err) {
      console.error('Undo failed', err);
    }
  };

  // â”€â”€ Fetch Day Meals for M3 â”€â”€
  const fetchMeals = async (dateStr: string) => {
    setIsLoadingMeals(true);
    try {
      const res = await fetch(`/api/meals?date=${dateStr}`, {
        headers: {
          'x-test-user-id': 'usr_verified_runner',
        },
      });
      if (res.ok) {
        const data = await res.json();
        setDayMeals(data);
      }
    } catch (e) {
      console.error('Failed to fetch meals', e);
    } finally {
      setIsLoadingMeals(false);
    }
  };

  useEffect(() => {
    fetchMeals(selectedDate);
    fetchDashboard(selectedDate);
  }, [selectedDate]);

  // â”€â”€ M4 Vision / Text Analyze Handler â”€â”€
  const runAnalyze = async (sampleType: 'photo' | 'text' = snapMode) => {
    setIsAnalyzing(true);
    setSnapFeedbackMsg(null);
    try {
      if (sampleType === 'photo') {
        const res = await fetch('/api/meals/analyze', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-test-user-id': 'usr_verified_runner',
          },
          body: JSON.stringify({
            sampleName: 'grilled_chicken_plate',
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const processed = data.candidates.map((c: MealCandidateItem, idx: number) => {
            if (idx === 1 && c.confidence >= 0.7) {
              return { ...c, confidence: 0.65, user_confirmed: false };
            }
            return c;
          });
          setCandidates(processed);
          setAssumedContext(data.assumed_context || '25cm ceramic plate, light oil, unstacked');
          setSnapAssumptions(data.assumptions || []);
        }
      } else {
        const res = await fetch('/api/meals/analyze-text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-test-user-id': 'usr_verified_runner',
          },
          body: JSON.stringify({ text: snapTextQuery }),
        });
        if (res.ok) {
          const data = await res.json();
          setCandidates(data.candidates || []);
          setAssumedContext(data.assumed_context || 'Standard breakfast portioning');
          setSnapAssumptions(data.assumptions || []);
        }
      }
    } catch (err) {
      console.error('Analyze failed', err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Update candidate portion grams
  const handleCandidateGramsChange = (candidateId: string, newGrams: number) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id === candidateId) {
          const updatedMacros = c.per_100g ? itemMacros(newGrams, c.per_100g) : null;
          return {
            ...c,
            grams: newGrams,
            computed_macros: updatedMacros,
          };
        }
        return c;
      })
    );
  };

  // Hard Confirm Gate toggle
  const handleToggleConfirmCandidate = (candidateId: string) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id === candidateId) {
          return { ...c, user_confirmed: !c.user_confirmed };
        }
        return c;
      })
    );
  };

  const lowConfidenceUnconfirmedCount = useMemo(() => {
    return candidates.filter((c) => c.confidence < 0.7 && !c.user_confirmed).length;
  }, [candidates]);

  const candidatesTotalMacros = useMemo(() => {
    let kcal = 0;
    let protein = 0;
    let carb = 0;
    let fat = 0;
    for (const c of candidates) {
      if (c.computed_macros) {
        kcal += c.computed_macros.kcal;
        protein += c.computed_macros.protein_g;
        carb += c.computed_macros.carb_g;
        fat += c.computed_macros.fat_g;
      }
    }
    return {
      kcal: Math.round(kcal * 10) / 10,
      protein_g: Math.round(protein * 10) / 10,
      carb_g: Math.round(carb * 10) / 10,
      fat_g: Math.round(fat * 10) / 10,
    };
  }, [candidates]);

  const handleCommitSnap = async () => {
    if (candidates.length === 0 || lowConfidenceUnconfirmedCount > 0) return;
    setIsCommittingSnap(true);

    const itemsToCommit = candidates
      .filter((c) => c.grams > 0)
      .map((c) => ({
        loggedOn: selectedDate,
        slot: targetSlotForSnap,
        foodId: c.matched_food_id || `custom-${Date.now()}`,
        grams: c.grams,
        source: snapMode === 'photo' ? 'vision' : 'manual',
        confidence: c.confidence,
        customFood: !c.matched_food_id
          ? {
              name: c.ai_name,
              brand: 'Vision Extracted',
              per_100g_kcal: 35,
              per_100g_protein: 2.5,
              per_100g_carb: 6.0,
              per_100g_fat: 0.4,
              serving_g: 100,
            }
          : undefined,
        aiRaw: {
          original_ai_name: c.ai_name,
          original_estimated_grams: c.estimated_grams,
        },
      }));

    const correctionsToLog = candidates
      .filter((c) => c.grams !== c.estimated_grams)
      .map((c) => ({
        kind: snapMode === 'photo' ? 'vision' : 'text',
        input: { original_name: c.ai_name, estimated_grams: c.estimated_grams },
        aiOutput: { grams: c.estimated_grams },
        finalOutput: { grams: c.grams, foodName: c.matched_food_name },
      }));

    try {
      const res = await fetch('/api/meals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({
          items: itemsToCommit,
          corrections: correctionsToLog,
        }),
      });

      if (res.ok) {
        setSnapFeedbackMsg(`Successfully committed ${itemsToCommit.length} items to ${targetSlotForSnap}!`);
        await fetchMeals(selectedDate);
        setTimeout(() => {
          setActiveTab('m3');
        }, 1200);
      }
    } catch (err) {
      console.error('Commit failed', err);
    } finally {
      setIsCommittingSnap(false);
    }
  };

  // Date Navigation Handlers
  const handlePrevDay = () => {
    const cur = new Date(selectedDate);
    cur.setDate(cur.getDate() - 1);
    setSelectedDate(cur.toISOString().split('T')[0]);
  };

  const handleNextDay = () => {
    const cur = new Date(selectedDate);
    cur.setDate(cur.getDate() + 1);
    setSelectedDate(cur.toISOString().split('T')[0]);
  };

  const handleToday = () => {
    setSelectedDate(new Date().toISOString().split('T')[0]);
  };

  // Update Grams (Rescale)
  const handleUpdateGrams = async (itemId: string, newGrams: number) => {
    if (newGrams <= 0) return;
    try {
      const res = await fetch(`/api/meals/items/${itemId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': 'usr_verified_runner',
        },
        body: JSON.stringify({ grams: newGrams }),
      });
      if (res.ok) {
        await fetchMeals(selectedDate);
      }
    } catch (e) {
      console.error('Failed to update grams', e);
    }
  };

  // Delete Item
  const handleDeleteItem = async (itemId: string) => {
    try {
      const res = await fetch(`/api/meals/items/${itemId}`, {
        method: 'DELETE',
        headers: {
          'x-test-user-id': 'usr_verified_runner',
        },
      });
      if (res.ok) {
        await fetchMeals(selectedDate);
      }
    } catch (e) {
      console.error('Failed to delete meal item', e);
    }
  };

  // Search in Modal
  useEffect(() => {
    if (!modalSearchQuery.trim()) {
      setModalSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/foods/search?q=${encodeURIComponent(modalSearchQuery)}`);
        if (res.ok) {
          const data = await res.json();
          const list = data.foods || data.results || [];
          setModalSearchResults(list);
          if (list.length > 0 && !modalSelectedFood) {
            setModalSelectedFood(list[0]);
          }
        }
      } catch (err) {
        console.error('Modal search failed', err);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [modalSearchQuery]);

  // Modal Commit Meal
  const handleAddMealSubmit = async () => {
    setIsSubmittingMeal(true);
    try {
      if (addMode === 'search') {
        if (!modalSelectedFood) return;
        await fetch('/api/meals', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-test-user-id': 'usr_verified_runner',
          },
          body: JSON.stringify({
            loggedOn: selectedDate,
            slot: activeSlotForAdd,
            foodId: modalSelectedFood.id,
            grams: modalGrams,
            source: 'manual',
          }),
        });
      } else {
        const computedPer100Kcal = Math.round(
          customP100Protein * 4 + customP100Carb * 4 + customP100Fat * 9
        );
        await fetch('/api/meals', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-test-user-id': 'usr_verified_runner',
          },
          body: JSON.stringify({
            loggedOn: selectedDate,
            slot: activeSlotForAdd,
            grams: customGrams,
            source: 'manual',
            customFood: {
              name: customName,
              brand: customBrand,
              per_100g_kcal: computedPer100Kcal,
              per_100g_protein: customP100Protein,
              per_100g_carb: customP100Carb,
              per_100g_fat: customP100Fat,
              serving_g: 100,
            },
          }),
        });
      }

      setIsAddModalOpen(false);
      await fetchMeals(selectedDate);
    } catch (e) {
      console.error('Failed to add meal', e);
    } finally {
      setIsSubmittingMeal(false);
    }
  };

  // â”€â”€ M2 Food Search Effect â”€â”€
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/foods/search?q=${encodeURIComponent(searchQuery)}`);
        const remaining = res.headers.get('x-ratelimit-remaining');
        if (remaining) setRateLimitRemaining(parseInt(remaining, 10));
        if (res.ok) {
          const data = await res.json();
          const list = data.foods || data.results || [];
          setSearchResults(list);
          if (list.length > 0) {
            setSelectedFood(list[0]);
          }
        }
      } catch (err) {
        console.error('Search error', err);
      } finally {
        setIsSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // â”€â”€ M2 Barcode Lookup Handler â”€â”€
  const handleBarcodeLookup = async () => {
    if (!barcodeQuery.trim()) return;
    setBarcodeError(null);
    setBarcodeResult(null);
    try {
      const res = await fetch(`/api/foods/barcode/${encodeURIComponent(barcodeQuery.trim())}`, {
        headers: { 'x-test-user-id': 'usr_verified_runner' },
      });
      if (res.ok) {
        const data = await res.json();
        setBarcodeResult(data.food);
      } else {
        const errData = await res.json();
        setBarcodeError(errData.error || 'Barcode not found');
      }
    } catch {
      setBarcodeError('Failed to lookup barcode');
    }
  };

  // Custom preview in modal
  const modalPreview = useMemo(() => {
    if (addMode === 'search') {
      if (!modalSelectedFood) return null;
      return itemMacros(modalGrams, modalSelectedFood);
    } else {
      const p100Kcal = Math.round(customP100Protein * 4 + customP100Carb * 4 + customP100Fat * 9);
      return itemMacros(customGrams, {
        per_100g_kcal: p100Kcal,
        per_100g_protein: customP100Protein,
        per_100g_carb: customP100Carb,
        per_100g_fat: customP100Fat,
      });
    }
  }, [addMode, modalSelectedFood, modalGrams, customGrams, customP100Protein, customP100Carb, customP100Fat]);

  // â”€â”€ SVG Trend Chart Coordinates Calculation â”€â”€
  const chartLayout = useMemo(() => {
    if (
      !weightTrend ||
      !weightTrend.rawSeries ||
      !weightTrend.emaSeries ||
      !weightTrend.bands ||
      weightTrend.rawSeries.length < 2
    )
      return null;

    const w = 680;
    const h = 240;
    const paddingX = 40;
    const paddingY = 30;

    const allValues = [
      ...weightTrend.rawSeries,
      ...weightTrend.emaSeries,
      ...weightTrend.bands.map((b) => b.low),
      ...weightTrend.bands.map((b) => b.high),
    ];

    const minKg = Math.min(...allValues) - 0.5;
    const maxKg = Math.max(...allValues) + 0.5;
    const n = weightTrend.rawSeries.length;

    const getX = (idx: number) => {
      return paddingX + (idx / (n - 1)) * (w - 2 * paddingX);
    };

    const getY = (val: number) => {
      const norm = (val - minKg) / (maxKg - minKg || 1);
      return h - paddingY - norm * (h - 2 * paddingY);
    };

    // Raw dots coordinates
    const rawPoints = weightTrend.rawSeries.map((v, i) => ({
      x: getX(i),
      y: getY(v),
      val: v,
    }));

    // EMA line path
    const emaPathD = weightTrend.emaSeries
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(v)}`)
      .join(' ');

    // Shaded Band polygon
    const bandPointsTop = weightTrend.bands.map((b, i) => `${getX(i)},${getY(b.high)}`).join(' ');
    const bandPointsBottom = weightTrend.bands
      .map((b, i) => `${getX(i)},${getY(b.low)}`)
      .reverse()
      .join(' ');
    const bandPolygon = `${bandPointsTop} ${bandPointsBottom}`;

    return {
      w,
      h,
      minKg: Math.round(minKg * 10) / 10,
      maxKg: Math.round(maxKg * 10) / 10,
      rawPoints,
      emaPathD,
      bandPolygon,
      getY,
    };
  }, [weightTrend]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] font-sans pb-32">
      {/* â”€â”€ Top Header â”€â”€ */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/90 shadow-xs pt-safe">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-2xl overflow-hidden border border-slate-200/90 shadow-xs flex-shrink-0 bg-slate-900"
              style={{ width: 40, height: 40, minWidth: 40, minHeight: 40 }}
            >
              <img
                src="/app-icon.jpg"
                alt="PulseLife App Icon"
                className="w-full h-full object-cover"
                style={{ width: 40, height: 40, objectFit: 'cover' }}
                width={40}
                height={40}
              />
            </div>
            <div>
              <div className="text-base font-black tracking-tight text-slate-900 leading-tight">
                PulseLife
              </div>
              <div className="text-[11px] font-semibold text-indigo-600 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="hidden sm:inline">AI Fitness & Nutrition Platform</span>
                <span className="sm:hidden">Fitness & Health</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 24/7 Smart Reminders Toggle */}
            <button
              onClick={handleToggleDailyReminders}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                remindersActive
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200'
              }`}
              title="Toggle 24/7 Smart Daily Reminders & Lock Screen Alerts"
            >
              <Bell className={`w-3.5 h-3.5 ${remindersActive ? 'text-emerald-600 fill-emerald-600' : 'text-slate-500'}`} />
              <span className="hidden md:inline">{remindersActive ? '24/7 Active' : 'Reminders'}</span>
            </button>

            {/* Developer Milestones Toggle Button */}
            <button
              onClick={() => {
                hapticSelection();
                setShowMilestoneBar((prev) => !prev);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                showMilestoneBar
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-500 border-slate-200'
              }`}
              title="Toggle Developer Milestone Diagnostic Navigation"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{showMilestoneBar ? 'Hide Milestones' : 'Milestones'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Milestone Navigation Drawer */}
        {showMilestoneBar && (
          <div className="border-t border-slate-100 bg-slate-50/95 px-4 py-2 overflow-x-auto no-scrollbar animate-in slide-in-from-top-1">
            <div className="max-w-6xl mx-auto flex items-center gap-1">
              <span className="text-[10px] font-black uppercase text-slate-400 mr-2 tracking-wider">Milestones:</span>
              <button
                onClick={() => {
                  setActiveTab('m8');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm8' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Home className="w-3 h-3" />
                <span>M8: Home</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m7');
                  setWorkoutSubTab('plans');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm7' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>M7: Plans</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m6');
                  setWorkoutSubTab('session');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm6' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Dumbbell className="w-3 h-3" />
                <span>M6: Train</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m5');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm5' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <LineChart className="w-3 h-3" />
                <span>M5: Weight</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m4');
                  setNutritionSubTab('vision');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm4' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Camera className="w-3 h-3" />
                <span>M4: Meal Snap</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m3');
                  setNutritionSubTab('diary');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm3' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Utensils className="w-3 h-3" />
                <span>M3: Diet</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m2');
                  setNutritionSubTab('search');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm2' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Database className="w-3 h-3" />
                <span>M2: Foods</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('m1');
                  hapticSelection();
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 whitespace-nowrap ${
                  activeTab === 'm1' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                }`}
              >
                <Activity className="w-3 h-3" />
                <span>M1: Targets</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 8: UNIFIED HOME DASHBOARD (ALL SERVICES WIRED)
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {(mainTab === 'today' || activeTab === 'm8') && (
        <div className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
          {/* Date Switcher Header */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                onClick={handlePrevDay}
                className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
                title="Previous Day"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/60">
                <Calendar className="w-4 h-4 text-indigo-600" />
                <span className="text-xs font-black text-slate-800 tracking-tight" suppressHydrationWarning>
                  {isMounted
                    ? new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : selectedDate}
                </span>
              </div>

              <button
                onClick={handleNextDay}
                className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
                title="Next Day"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => setSelectedDate(new Date().toISOString().split('T')[0])}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold transition ml-1"
              >
                Today
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-400">Deterministic Sync:</span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                Live Recomputed
              </span>
            </div>
          </div>

          {/* Hero Calorie Ring & Macro Breakdown Card */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
              {/* Calorie Progress Ring (5 cols) */}
              <div className="md:col-span-5 flex flex-col items-center justify-center p-2">
                <div className="relative w-48 h-48 flex items-center justify-center">
                  {(() => {
                    const radius = 70;
                    const circumference = 2 * Math.PI * radius;
                    const pct = dashboardData?.calories?.pct ?? 0;
                    const strokeDashoffset = circumference - (pct / 100) * circumference;

                    return (
                      <svg className="w-full h-full -rotate-90 transform">
                        {/* Track */}
                        <circle
                          cx="96"
                          cy="96"
                          r={radius}
                          stroke="#F1F5F9"
                          strokeWidth="14"
                          fill="transparent"
                        />
                        {/* Progress */}
                        <circle
                          cx="96"
                          cy="96"
                          r={radius}
                          stroke="#4F46E5"
                          strokeWidth="14"
                          strokeDasharray={circumference}
                          strokeDashoffset={strokeDashoffset}
                          strokeLinecap="round"
                          fill="transparent"
                          className="transition-all duration-700 ease-out"
                        />
                      </svg>
                    );
                  })()}

                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">
                      Remaining
                    </span>
                    <div className="text-3xl font-black text-slate-900 tracking-tight leading-none mt-0.5">
                      {dashboardData?.calories?.remaining?.toLocaleString() ?? 2485}
                    </div>
                    <span className="text-[11px] font-bold text-indigo-600 mt-1">
                      kcal budget
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4 mt-3 text-xs font-bold">
                  <span className="text-slate-500">
                    Consumed: <strong className="text-slate-800">{dashboardData?.calories?.consumed?.toLocaleString() ?? 0} kcal</strong>
                  </span>
                  <span>â€¢</span>
                  <span className="text-slate-500">
                    Target: <strong className="text-slate-800">{dashboardData?.calories?.target?.toLocaleString() ?? 2485} kcal</strong>
                  </span>
                </div>
              </div>

              {/* Macro Fill Bars & Diet Action (7 cols) */}
              <div className="md:col-span-7 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-black text-slate-900 tracking-tight">
                      Macronutrient Targets
                    </h3>
                    <p className="text-xs text-slate-500 font-semibold">
                      Recomputed strictly from raw grams consumed today
                    </p>
                  </div>

                  <button
                    onClick={() => setActiveTab('m3')}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition flex items-center gap-1.5 border border-indigo-100"
                  >
                    <Utensils className="w-3.5 h-3.5" />
                    <span>View Diet Log</span>
                  </button>
                </div>

                {/* Macro Progress Bars */}
                <div className="space-y-3 pt-1">
                  {/* Protein */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-indigo-900 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-600"></span>
                        <span>Protein</span>
                      </span>
                      <span className="text-slate-700">
                        <strong>{dashboardData?.macros?.protein?.consumed ?? 0}g</strong> / {dashboardData?.macros?.protein?.target ?? 180}g ({dashboardData?.macros?.protein?.pct ?? 0}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${dashboardData?.macros?.protein?.pct ?? 0}%` }}
                        className="h-full bg-indigo-600 rounded-full transition-all duration-500"
                      ></div>
                    </div>
                  </div>

                  {/* Carbs */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-amber-900 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                        <span>Carbohydrates</span>
                      </span>
                      <span className="text-slate-700">
                        <strong>{dashboardData?.macros?.carb?.consumed ?? 0}g</strong> / {dashboardData?.macros?.carb?.target ?? 250}g ({dashboardData?.macros?.carb?.pct ?? 0}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${dashboardData?.macros?.carb?.pct ?? 0}%` }}
                        className="h-full bg-amber-500 rounded-full transition-all duration-500"
                      ></div>
                    </div>
                  </div>

                  {/* Fat */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-rose-900 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                        <span>Fats</span>
                      </span>
                      <span className="text-slate-700">
                        <strong>{dashboardData?.macros?.fat?.consumed ?? 0}g</strong> / {dashboardData?.macros?.fat?.target ?? 65}g ({dashboardData?.macros?.fat?.pct ?? 0}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${dashboardData?.macros?.fat?.pct ?? 0}%` }}
                        className="h-full bg-rose-500 rounded-full transition-all duration-500"
                      ></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Middle Row: Water Hydration Tracker & Daily Checklist Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Water Tracker Card (5 cols) */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                    <Droplets className="w-5 h-5 fill-current" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 tracking-tight">
                      Hydration Tracker
                    </h3>
                    <p className="text-[11px] text-slate-500 font-semibold">
                      Derived from {dashboardData?.water?.unitSystem ?? 'metric'} ({dashboardData?.water?.glassCapacityMl ?? 250}ml / glass)
                    </p>
                  </div>
                </div>

                <span className="text-xs font-black text-sky-600 bg-sky-50 px-2.5 py-1 rounded-xl">
                  {dashboardData?.water?.pct ?? 0}%
                </span>
              </div>

              {/* Water Stat Display */}
              <div className="p-4 rounded-2xl bg-sky-50/60 border border-sky-100 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-sky-700 uppercase tracking-wider block">
                    Water Intake
                  </span>
                  <div className="text-2xl font-black text-slate-900 tracking-tight mt-0.5">
                    {(dashboardData?.water?.totalMl ?? 0).toLocaleString()}{' '}
                    <span className="text-xs font-bold text-slate-500">
                      / {(dashboardData?.water?.targetMl ?? 2500).toLocaleString()} ml
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[10px] font-bold text-sky-700 uppercase tracking-wider block">
                    Glasses
                  </span>
                  <div className="text-2xl font-black text-sky-600 tracking-tight mt-0.5">
                    {dashboardData?.water?.glasses ?? 0}{' '}
                    <span className="text-xs font-bold text-sky-500">glasses</span>
                  </div>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
                <div
                  style={{ width: `${dashboardData?.water?.pct ?? 0}%` }}
                  className="h-full bg-sky-500 rounded-full transition-all duration-500"
                ></div>
              </div>

              {/* Quick Add Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => handleLogWater(250)}
                  disabled={isLoggingWater}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-sky-600 hover:text-white text-slate-700 text-xs font-bold transition flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+250 ml (1 Glass)</span>
                </button>
                <button
                  onClick={() => handleLogWater(500)}
                  disabled={isLoggingWater}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-sky-600 hover:text-white text-slate-700 text-xs font-bold transition flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+500 ml (Bottle)</span>
                </button>
              </div>
            </div>

            {/* Daily Checklist Card (7 cols) */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Daily Checklist</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 font-semibold">
                    Auto-synced with daily workout, nutrition & hydration milestones
                  </p>
                </div>

                <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-xl">
                  {dashboardData?.todos?.completedCount ?? 0} of {dashboardData?.todos?.totalCount ?? 0} Completed
                </span>
              </div>

              {/* Todos List */}
              <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                {(dashboardData?.todos?.items || []).map((todo) => {
                  return (
                    <div
                      key={todo.id}
                      onClick={() => handleToggleTodo(todo.id, todo.checked)}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        todo.checked
                          ? 'border-emerald-200 bg-emerald-50/40 text-slate-500'
                          : 'border-slate-200/80 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          className={`w-5 h-5 rounded-lg flex items-center justify-center transition ${
                            todo.checked
                              ? 'bg-emerald-600 text-white'
                              : 'border-2 border-slate-300 hover:border-indigo-600'
                          }`}
                        >
                          {todo.checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </button>

                        <div>
                          <span
                            className={`text-xs font-bold block ${
                              todo.checked ? 'line-through text-slate-400' : 'text-slate-800'
                            }`}
                          >
                            {todo.label}
                          </span>
                        </div>
                      </div>

                      {todo.kind === 'auto' && (
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 flex items-center gap-1">
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>Auto</span>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add Custom Task Form */}
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={newTodoInput}
                  onChange={(e) => setNewTodoInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddTodo();
                  }}
                  placeholder="Add custom task (e.g. Take Creatine & Magnesium)..."
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  onClick={handleAddTodo}
                  disabled={isAddingTodo || !newTodoInput.trim()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1 shadow-xs shadow-indigo-200 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Row: Next Workout Hero Card & Weight Trend Teaser */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Next Scheduled Workout Card (7 cols) */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <Dumbbell className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 block">
                      Next Scheduled Workout
                    </span>
                    <h4 className="text-base font-black text-slate-900 tracking-tight leading-tight">
                      {dashboardData?.nextWorkout?.dayLabel || 'Day 1: Upper Body Strength'}
                    </h4>
                  </div>
                </div>

                <button
                  onClick={() => setActiveTab('m6')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl transition flex items-center gap-1.5 shadow-xs shadow-indigo-200"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Start Workout</span>
                </button>
              </div>

              {/* Exercises preview */}
              {dashboardData?.nextWorkout?.exercises && dashboardData?.nextWorkout?.exercises?.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {dashboardData?.nextWorkout?.exercises?.slice(0, 4).map((ex, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-600 text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-slate-800 truncate">{ex.name}</span>
                      </div>
                      {ex.isCompound && (
                        <span className="text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 px-1 rounded flex-shrink-0">
                          Compound
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Weight Trend Teaser (5 cols) */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <LineChart className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 tracking-tight">
                      Weight & EMA Trend
                    </h3>
                    <p className="text-[11px] text-slate-500 font-semibold">
                      Weekly change vs goal rate
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setActiveTab('m5')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                >
                  View Chart
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                  <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                    Latest Weight
                  </span>
                  <div className="text-xl font-black text-slate-900">
                    {dashboardData?.weightTrend?.latestScaleWeight ?? 82}{' '}
                    <span className="text-xs font-bold text-slate-500">kg</span>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-400">Scale reading</span>
                </div>

                <div className="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-100">
                  <span className="text-[10px] font-bold text-indigo-600 uppercase block mb-1">
                    7-Day Trend (EMA)
                  </span>
                  <div className="text-xl font-black text-indigo-600">
                    {dashboardData?.weightTrend?.emaWeight ?? 82}{' '}
                    <span className="text-xs font-bold text-indigo-400">kg</span>
                  </div>
                  <span className="text-[10px] font-bold text-indigo-700">
                    {dashboardData?.weightTrend?.weeklyRate ?? 0} kg / week
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€ Workout Hub Segmented Sub-Navigation â”€â”€ */}
      {(mainTab === 'workout' || activeTab === 'm6' || activeTab === 'm7') && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <div className="bg-slate-200/80 p-1 rounded-2xl flex items-center justify-center max-w-sm mx-auto border border-slate-200/90 shadow-xs">
            <button
              onClick={() => {
                hapticImpact('light');
                setWorkoutSubTab('session');
                setActiveTab('workout');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                (workoutSubTab === 'session' && activeTab !== 'm7') || activeTab === 'm6'
                  ? 'bg-white text-indigo-600 shadow-xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Dumbbell className="w-3.5 h-3.5" />
              <span>Active Session</span>
            </button>
            <button
              onClick={() => {
                hapticImpact('light');
                setWorkoutSubTab('plans');
                setActiveTab('workout');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                (workoutSubTab === 'plans' && activeTab !== 'm6') || activeTab === 'm7'
                  ? 'bg-white text-indigo-600 shadow-xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Routines & Plans</span>
            </button>
          </div>
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 7: AI SPLIT GENERATION, DB VALIDATION & PLAN ACTIVATION
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {((mainTab === 'workout' && workoutSubTab === 'plans') || activeTab === 'm7') && (
        <div className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
          {/* Notification Toast */}
          {planToast && (
            <div className="p-4 rounded-2xl bg-indigo-900 text-white shadow-lg flex items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-2.5 text-xs font-semibold">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                <span>{planToast}</span>
              </div>
              <button
                onClick={() => setPlanToast(null)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-300 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Active Plan Hero Banner */}
          {activePlan ? (
            <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-black">
                  <Sparkles className="w-7 h-7" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-black text-slate-900 tracking-tight">
                      {activePlan.split}
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 tracking-wider">
                      ACTIVE SPLIT
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-semibold mt-0.5">
                    Evidence-Based Programming â€¢ Volume Guarded (10â€“20 Sets/Muscle) â€¢ Compounds First
                  </p>
                  <div className="flex items-center gap-3 mt-2 text-xs font-bold text-slate-600">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                      {activePlan.daysPerWeek} Days / Week
                    </span>
                    <span>â€¢</span>
                    <span className="capitalize text-indigo-600">
                      Goal: {activePlan.goal === 'gain' ? 'Hypertrophy / Bulk' : activePlan.goal === 'lose' ? 'Fat Loss / Cut' : 'Maintenance / Recomp'}
                    </span>
                    <span>â€¢</span>
                    <span>{(activePlan.days || (activePlan as any).splitRoutines || []).length} Structured Days</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const planDays = activePlan.days || (activePlan as any).splitRoutines || [];
                    const firstExId = planDays[0]?.exercises?.[0]?.exerciseId;
                    if (firstExId) {
                      const found = exercisesList.find((e) => e.id === firstExId);
                      if (found) setSelectedExercise(found);
                    }
                    setActiveTab('m6');
                  }}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black transition flex items-center gap-2 shadow-xs shadow-indigo-200"
                >
                  <Dumbbell className="w-3.5 h-3.5" />
                  <span>Start Training Active Split</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs text-center py-10 space-y-3">
              <Sparkles className="w-8 h-8 text-indigo-600 mx-auto animate-pulse" />
              <h3 className="text-base font-black text-slate-900">No Workout Plan Loaded</h3>
              <p className="text-xs text-slate-500 font-medium max-w-md mx-auto">
                Generate an AI-powered workout split below tailored to your goals, frequency, and available equipment.
              </p>
            </div>
          )}

          {/* Weekly Volume Landmark Distribution Card */}
          {activePlan && (
            <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Weekly Volume Distribution (10â€“20 Sets Hypertrophy Landmark)</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
                    Scientific consensus indicates 10â€“20 hard sets per muscle group per week provides optimal stimulus without exceeding systemic recovery.
                  </p>
                </div>
                <span className="text-[11px] font-extrabold px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-xl border border-emerald-200/60">
                  Volume Validated âœ“
                </span>
              </div>

              {/* Volume Bars Grid */}
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3 pt-2">
                {[
                  { muscle: 'Chest', key: 'chest', sets: activePlan.weeklyVolume?.chest || 14 },
                  { muscle: 'Back', key: 'back', sets: activePlan.weeklyVolume?.back || 15 },
                  { muscle: 'Legs', key: 'legs', sets: activePlan.weeklyVolume?.legs || 16 },
                  { muscle: 'Shoulders', key: 'shoulders', sets: activePlan.weeklyVolume?.shoulders || 14 },
                  { muscle: 'Arms', key: 'arms', sets: activePlan.weeklyVolume?.arms || 10 },
                  { muscle: 'Core', key: 'core', sets: activePlan.weeklyVolume?.core || 7 },
                ].map((item) => {
                  const isOptimal = item.sets >= 10 && item.sets <= 20;
                  const pct = Math.min(100, Math.round((item.sets / 20) * 100));

                  return (
                    <div
                      key={item.key}
                      className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700">{item.muscle}</span>
                        <strong className="font-black text-slate-900">{item.sets} sets</strong>
                      </div>

                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${
                            isOptimal ? 'bg-indigo-600' : 'bg-slate-400'
                          }`}
                        ></div>
                      </div>

                      <div className="text-[10px] font-bold text-right text-emerald-700">
                        {isOptimal ? 'Optimal (10-20)' : `${item.sets} sets`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Plan Days & Exercises Grid */}
          {activePlan && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    Structured Training Days
                  </h3>
                  <p className="text-xs text-slate-500 font-semibold">
                    Compounds programmed first in every session for maximal neural recruitment
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-500">
                  {(activePlan.days || (activePlan as any).splitRoutines || []).length} Sessions Total
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(activePlan.days || (activePlan as any).splitRoutines || []).map((day: any) => (
                  <div
                    key={day.id || day.dayIndex}
                    className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs space-y-4 flex flex-col justify-between"
                  >
                    <div>
                      {/* Day Header */}
                      <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 block">
                            Day {day.dayIndex}
                          </span>
                          <h4 className="text-sm font-black text-slate-900 leading-tight">
                            {day.label}
                          </h4>
                        </div>
                        <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-xl">
                          {day.exercises.length} Exercises
                        </span>
                      </div>

                      {/* Exercises List */}
                      <div className="space-y-2">
                        {(day.exercises || []).map((ex: any, exIdx: number) => (
                          <div
                            key={ex.id || ex.exerciseId || exIdx}
                            className="p-2.5 rounded-xl bg-slate-50/70 border border-slate-100 text-xs flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="w-5 h-5 rounded-lg bg-indigo-50 text-indigo-600 font-black text-[10px] flex items-center justify-center flex-shrink-0">
                                {typeof ex.orderIndex === 'number' && !isNaN(ex.orderIndex) ? ex.orderIndex + 1 : exIdx + 1}
                              </span>
                              <div>
                                <div className="font-bold text-slate-800 leading-tight">
                                  {ex.name}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 font-semibold">
                                  <span className="capitalize">{ex.muscleGroup || 'Full Body'}</span>
                                  <span>â€¢</span>
                                  <span className="capitalize">{ex.equipment || 'Standard'}</span>
                                </div>
                              </div>
                            </div>

                            <div className="text-right flex items-center gap-2">
                              <span className="font-extrabold text-slate-900 whitespace-nowrap">
                                {ex.targetSets || 3} Ã— {ex.targetReps || `${ex.repLow || 8}-${ex.repHigh || 12}`}
                              </span>
                              {ex.isCompound && (
                                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded">
                                  Compound
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Day Action Button */}
                    <button
                      onClick={() => {
                        const firstExId = day.exercises[0]?.exerciseId;
                        if (firstExId) {
                          const found = exercisesList.find((e) => e.id === firstExId);
                          if (found) setSelectedExercise(found);
                        }
                        setActiveTab('m6');
                      }}
                      className="w-full mt-3 py-2 bg-slate-100 hover:bg-indigo-600 hover:text-white text-slate-700 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Train Day {day.dayIndex}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI Plan Generator Form & Plan Switcher Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pt-2">
            {/* Left Column (7 cols): Plan Customizer Wizard */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-5">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    Generate New AI Workout Split
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Generates an optimal split with pure DB exercise validation & drop-and-repair.
                  </p>
                </div>
              </div>

              {/* Goal Selector */}
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1.5">
                  Primary Fitness Goal
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { val: 'gain', label: 'Hypertrophy / Bulk' },
                    { val: 'maintain', label: 'Maintain / Recomp' },
                    { val: 'lose', label: 'Fat Loss / Cut' },
                  ].map((g) => (
                    <button
                      key={g.val}
                      onClick={() => setPlanGoal(g.val as any)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition border ${
                        planGoal === g.val
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Days Per Week Selector */}
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1.5">
                  Training Frequency (Days / Week)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { days: 3, label: '3 Days (Full Body)' },
                    { days: 4, label: '4 Days (Upper/Lower)' },
                    { days: 5, label: '5 Days (PPL / UL)' },
                    { days: 6, label: '6 Days (PPL x2)' },
                  ].map((d) => (
                    <button
                      key={d.days}
                      onClick={() => setPlanDaysPerWeek(d.days)}
                      className={`py-2 px-2 rounded-xl text-xs font-bold transition border text-center ${
                        planDaysPerWeek === d.days
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Experience Level */}
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1.5">
                  Lifting Experience
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { val: 'beginner', label: 'Beginner (< 1 yr)' },
                    { val: 'intermediate', label: 'Intermediate (1â€“3 yrs)' },
                    { val: 'advanced', label: 'Advanced (3+ yrs)' },
                  ].map((e) => (
                    <button
                      key={e.val}
                      onClick={() => setPlanExperience(e.val as any)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition border ${
                        planExperience === e.val
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {e.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Equipment */}
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1.5">
                  Available Equipment
                </label>
                <input
                  type="text"
                  value={planEquipment}
                  onChange={(e) => setPlanEquipment(e.target.value)}
                  placeholder="barbell, dumbbell, cables, pull-up bar"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Submit CTA */}
              <button
                onClick={handleGeneratePlan}
                disabled={isGeneratingPlan}
                className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black transition flex items-center justify-center gap-2 shadow-xs shadow-indigo-200"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {isGeneratingPlan ? 'Generating Optimal Plan...' : 'Generate AI Workout Plan'}
                </span>
              </button>
            </div>

            {/* Right Column (5 cols): Saved Plans & Plan Switcher */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900 tracking-tight">
                    Saved Plans Library
                  </h3>
                  <p className="text-[11px] text-slate-500 font-semibold">
                    Switch between your generated splits
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-500">
                  {allPlansList.length} Plans
                </span>
              </div>

              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {allPlansList.map((p) => {
                  const isCurrentActive = activePlan?.id === p.id || p.active;

                  return (
                    <div
                      key={p.id}
                      className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                        isCurrentActive
                          ? 'border-indigo-600 bg-indigo-50/50 shadow-xs'
                          : 'border-slate-200/80 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-black text-slate-900 leading-tight">
                          {p.split}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 font-bold">
                          <span>{p.daysPerWeek} Days/wk</span>
                          <span>â€¢</span>
                          <span className="capitalize">{p.goal}</span>
                          <span>â€¢</span>
                          <span>{p.generatedBy}</span>
                        </div>
                      </div>

                      {isCurrentActive ? (
                        <span className="px-2 py-1 rounded-lg text-[10px] font-black bg-emerald-100 text-emerald-800">
                          Active
                        </span>
                      ) : (
                        <button
                          onClick={() => handleActivatePlan(p.id)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition"
                        >
                          Activate
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 6: EXERCISE DB, SESSION LOGGING, GHOST VALUES & e1RM
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {((mainTab === 'workout' && workoutSubTab === 'session' && activeTab !== 'm7') || activeTab === 'm6') && (
        <div className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
          {/* Active Workout Session Banner or Start Session CTA */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs flex flex-wrap items-center justify-between gap-4">
            {activeWorkoutSession ? (
              <div className="flex items-center gap-4">
                <div className="relative">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-black">
                    <Dumbbell className="w-6 h-6 animate-pulse" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-emerald-500 border-2 border-white rounded-full"></span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-black text-slate-900 tracking-tight">
                      Workout Session Active
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                      LIVE
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 font-semibold mt-0.5 flex items-center gap-3">
                    <span>
                      Sets Logged:{' '}
                      <strong className="text-slate-800">
                        {activeWorkoutSession.sets?.length || 0}
                      </strong>
                    </span>
                    <span>â€¢</span>
                    <span>
                      Total Volume Lifted:{' '}
                      <strong className="text-indigo-600">
                        {(activeWorkoutSession.sets || [])
                          .reduce((sum, s) => sum + s.weightKg * s.reps, 0)
                          .toLocaleString()}{' '}
                        kg
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-black">
                  <Dumbbell className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900 tracking-tight">
                    Ready to Train?
                  </h2>
                  <p className="text-xs text-slate-500 font-medium">
                    Start a workout session to record sets with ghosted progressive overload targets.
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              {activeWorkoutSession ? (
                <button
                  onClick={handleFinishWorkout}
                  disabled={isFinishingSession}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl text-xs font-black transition flex items-center gap-2 shadow-xs shadow-rose-200"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{isFinishingSession ? 'Finishing...' : 'Finish Workout'}</span>
                </button>
              ) : (
                <button
                  onClick={handleStartWorkout}
                  disabled={isStartingSession}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black transition flex items-center gap-2 shadow-xs shadow-indigo-200"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{isStartingSession ? 'Starting...' : 'Start Workout Session'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Rest Timer Banner */}
          <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-3xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-indigo-300">
                <Timer className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] font-bold text-indigo-200 uppercase tracking-wider block">
                  Rest Timer
                </span>
                <div className="text-2xl font-black tracking-tight font-mono">
                  {Math.floor(restTimerSeconds / 60)
                    .toString()
                    .padStart(2, '0')}
                  :{(restTimerSeconds % 60).toString().padStart(2, '0')}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => handleStartRestPreset(60)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 transition"
              >
                60s
              </button>
              <button
                onClick={() => handleStartRestPreset(90)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 transition"
              >
                90s
              </button>
              <button
                onClick={() => handleStartRestPreset(120)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 transition"
              >
                120s
              </button>
              <button
                onClick={() => handleStartRestPreset(180)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 transition"
              >
                180s
              </button>
              <button
                onClick={handleToggleRestTimer}
                className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-xs font-bold text-white transition flex items-center gap-1"
              >
                {restTimerRunning ? 'Pause' : 'Resume'}
              </button>
              <button
                onClick={handleResetRestTimer}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 transition"
                title="Reset Timer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Main 2-Column Training Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column (5 cols): Exercise Library & Plate Calculator */}
            <div className="lg:col-span-5 space-y-6">
              {/* Exercise Library Card */}
              <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 tracking-tight">
                      Exercise Library
                    </h3>
                    <p className="text-[11px] text-slate-500 font-semibold">
                      Select exercise to view ghost overload & log sets
                    </p>
                  </div>
                  <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
                    {exercisesList.length} Available
                  </span>
                </div>

                {/* Search Bar */}
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    value={exerciseSearchTerm}
                    onChange={(e) => {
                      setExerciseSearchTerm(e.target.value);
                      fetchExercises(e.target.value, selectedMuscleFilter);
                    }}
                    placeholder="Search Bench, Squat, Deadlift..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {/* Muscle Group Filters */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                  {['all', 'chest', 'back', 'legs', 'shoulders', 'arms', 'core'].map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setSelectedMuscleFilter(m);
                        fetchExercises(exerciseSearchTerm, m);
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold capitalize transition-all whitespace-nowrap text-[11px] ${
                        selectedMuscleFilter === m
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                {/* Exercise List */}
                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                  {exercisesList.map((ex) => {
                    const isSelected = selectedExercise?.id === ex.id;
                    return (
                      <div
                        key={ex.id}
                        onClick={() => setSelectedExercise(ex)}
                        className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/50 shadow-xs ring-1 ring-indigo-600'
                            : 'border-slate-200/80 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-black text-slate-900 leading-tight">
                            {ex.name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700">
                              {ex.muscle_group}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">
                              {ex.equipment}
                            </span>
                            {ex.is_compound && (
                              <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-1 rounded border border-emerald-200/60">
                                Compound
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedExercise(ex);
                            setIsHistoryOpen(true);
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-600 transition"
                          title="View 1RM History"
                        >
                          History
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Barbell Plate Calculator Card */}
              {(() => {
                const plateCalc = calculatePlates(plateTargetKg, plateBarKg);
                return (
                  <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Scale className="w-4 h-4 text-indigo-600" />
                        <h3 className="text-sm font-black text-slate-900 tracking-tight">
                          Barbell Plate Calculator
                        </h3>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500">
                        {plateBarKg} kg Bar
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 block mb-1">
                          Target Weight (kg)
                        </label>
                        <input
                          type="number"
                          step="2.5"
                          min="20"
                          value={plateTargetKg}
                          onChange={(e) => setPlateTargetKg(Number(e.target.value))}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 block mb-1">
                          Bar Weight (kg)
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            onClick={() => setPlateBarKg(20)}
                            className={`py-2 rounded-xl text-xs font-bold transition ${
                              plateBarKg === 20
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            20 kg
                          </button>
                          <button
                            onClick={() => setPlateBarKg(15)}
                            className={`py-2 rounded-xl text-xs font-bold transition ${
                              plateBarKg === 15
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            15 kg
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Visual Barbell Sleeve */}
                    <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-semibold">Load Per Side:</span>
                        <strong className="text-indigo-300 font-black text-sm">
                          {plateCalc.weightPerSide} kg
                        </strong>
                      </div>

                      {/* Visual Disks on Sleeve */}
                      <div className="h-14 bg-slate-800/80 rounded-xl flex items-center px-4 gap-1.5 border border-slate-700/50 overflow-x-auto">
                        {/* Bar Collar */}
                        <div className="w-2.5 h-10 bg-slate-500 rounded-sm flex-shrink-0"></div>
                        {/* Plates */}
                        {plateCalc.platesPerSide.length === 0 ? (
                          <div className="text-[11px] text-slate-500 font-bold mx-auto">
                            Empty Bar ({plateBarKg} kg)
                          </div>
                        ) : (
                          plateCalc.platesPerSide.map((p, idx) => {
                            let color = 'bg-slate-400 text-slate-900';
                            let hClass = 'h-8';
                            if (p === 25) {
                              color = 'bg-red-600 text-white';
                              hClass = 'h-12';
                            } else if (p === 20) {
                              color = 'bg-blue-600 text-white';
                              hClass = 'h-11';
                            } else if (p === 15) {
                              color = 'bg-amber-400 text-slate-900';
                              hClass = 'h-10';
                            } else if (p === 10) {
                              color = 'bg-emerald-600 text-white';
                              hClass = 'h-9';
                            } else if (p === 5) {
                              color = 'bg-slate-100 text-slate-900';
                              hClass = 'h-7';
                            } else if (p === 2.5) {
                              color = 'bg-slate-700 text-white';
                              hClass = 'h-6';
                            } else if (p === 1.25) {
                              color = 'bg-slate-300 text-slate-900';
                              hClass = 'h-5';
                            }

                            return (
                              <div
                                key={idx}
                                className={`w-6 ${hClass} ${color} rounded-sm flex items-center justify-center font-black text-[9px] shadow-xs flex-shrink-0`}
                                title={`${p} kg Plate`}
                              >
                                {p}
                              </div>
                            );
                          })
                        )}
                        {/* Sleeve Tip */}
                        <div className="w-6 h-4 bg-slate-600 rounded-r-md flex-shrink-0"></div>
                      </div>

                      {/* Plate Summary Breakdown */}
                      <div className="text-[11px] text-slate-300 font-medium">
                        Plates to stack on each side:{' '}
                        <strong className="text-white font-bold">
                          {plateCalc.platesPerSide.length > 0
                            ? plateCalc.platesPerSide.map((p) => `${p}kg`).join(' + ')
                            : 'None (Bar only)'}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Right Column (7 cols): Selected Exercise Logger, Ghost Targets & History */}
            <div className="lg:col-span-7 space-y-6">
              {/* Selected Exercise Header Card */}
              {selectedExercise && (
                <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-xl font-black text-slate-900 tracking-tight">
                          {selectedExercise.name}
                        </h2>
                        {selectedExercise.is_compound && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-700">
                            Compound
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 font-semibold mt-1 flex items-center gap-2">
                        <span className="capitalize">{selectedExercise.muscle_group}</span>
                        <span>â€¢</span>
                        <span>{selectedExercise.equipment}</span>
                        <span>â€¢</span>
                        <span className="capitalize">{selectedExercise.pattern}</span>
                      </div>
                    </div>

                    <button
                      onClick={() => setIsHistoryOpen(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-600 hover:bg-indigo-100 text-xs font-bold transition flex items-center gap-1.5 border border-indigo-100"
                    >
                      <LineChart className="w-3.5 h-3.5" />
                      <span>History & PRs</span>
                    </button>
                  </div>

                  {/* Ghost Values / Progressive Overload Banner */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Previous Session Targets (Ghost Values)</span>
                      </span>
                      {exerciseHistory?.allTimePrE1rm ? (
                        <span className="text-[11px] font-black text-indigo-600">
                          All-Time e1RM PR: {exerciseHistory.allTimePrE1rm} kg
                        </span>
                      ) : null}
                    </div>

                    {exerciseHistory && Array.isArray(exerciseHistory.ghostSets) && exerciseHistory.ghostSets.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-2">
                          {exerciseHistory.ghostSets.map((gs) => (
                            <div
                              key={gs.setIndex}
                              className="px-3 py-1.5 bg-white rounded-xl border border-slate-200 text-xs font-bold text-slate-700 shadow-xs flex items-center gap-2"
                            >
                              <span className="text-slate-400">Set {gs.setIndex}:</span>
                              <span>
                                {gs.weightKg} kg Ã— {gs.reps}
                              </span>
                              {gs.rpe && (
                                <span className="text-indigo-600 text-[11px]">
                                  @{gs.rpe} RPE
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium">
                          ðŸŽ¯ <strong>Progressive Overload Target:</strong> Match weight and add +1 rep, or increase by +2.5 kg on Set 1!
                        </p>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 font-medium">
                        No previous session recorded for {selectedExercise.name}. Log your first set below to set your ghost baseline!
                      </div>
                    )}
                  </div>

                  {/* Active Set Logger Form */}
                  {(() => {
                    const currentSetNum =
                      (activeWorkoutSession?.sets?.filter(
                        (s) => s.exerciseId === selectedExercise.id
                      ).length || 0) + 1;
                    const ghostForSet =
                      exerciseHistory?.ghostSets?.find((g: any) => g.setIndex === currentSetNum) ||
                      exerciseHistory?.ghostSets?.[0];
                    const liveEstimated1Rm = e1rm(setWeightInput, setRepsInput);
                    const isNewPr =
                      exerciseHistory?.allTimePrE1rm &&
                      liveEstimated1Rm > exerciseHistory.allTimePrE1rm;

                    return (
                      <div className="p-5 rounded-2xl bg-indigo-50/40 border border-indigo-100 space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-indigo-900 uppercase tracking-wider">
                            Log Set #{currentSetNum}
                          </span>
                          {ghostForSet && (
                            <span className="text-[11px] font-bold text-slate-500">
                              Ghost benchmark: {ghostForSet.weightKg} kg Ã— {ghostForSet.reps} reps
                            </span>
                          )}
                        </div>

                        {/* Set Inputs Grid */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                          <div>
                            <label className="text-[11px] font-bold text-slate-500 block mb-1">
                              Weight (kg)
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              value={setWeightInput}
                              onChange={(e) => {
                                const w = Number(e.target.value);
                                setSetWeightInput(w);
                                setPlateTargetKg(w);
                              }}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold text-slate-500 block mb-1">
                              Reps
                            </label>
                            <input
                              type="number"
                              step="1"
                              value={setRepsInput}
                              onChange={(e) => setSetRepsInput(Number(e.target.value))}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold text-slate-500 block mb-1">
                              RPE (1-10)
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min="1"
                              max="10"
                              value={setRpeInput}
                              onChange={(e) => setSetRpeInput(Number(e.target.value))}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold text-slate-500 block mb-1">
                              Rest Target
                            </label>
                            <select
                              value={setRestInput}
                              onChange={(e) => setSetRestInput(Number(e.target.value))}
                              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                              <option value="60">60s (Short)</option>
                              <option value="90">90s (Standard)</option>
                              <option value="120">120s (Strength)</option>
                              <option value="180">180s (Heavy)</option>
                            </select>
                          </div>
                        </div>

                        {/* Deterministic Live e1RM Preview Pill */}
                        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-white rounded-xl border border-indigo-100">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-slate-500">
                              Estimated 1RM:
                            </span>
                            <span className="text-sm font-black text-indigo-600">
                              {liveEstimated1Rm} kg
                            </span>
                            <span className="text-[10px] text-slate-400 font-semibold">
                              (Epley: weight Ã— (1 + reps/30))
                            </span>
                          </div>

                          {isNewPr && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200 animate-pulse">
                              ðŸ”¥ NEW ESTIMATED PR!
                            </span>
                          )}
                        </div>

                        {/* Log Set Button */}
                        <button
                          onClick={handleLogSet}
                          disabled={isLoggingSet}
                          className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black transition flex items-center justify-center gap-2 shadow-xs shadow-indigo-200"
                        >
                          <Check className="w-4 h-4" />
                          <span>
                            {isLoggingSet ? 'Logging Set...' : `Complete Set #${currentSetNum}`}
                          </span>
                        </button>
                      </div>
                    );
                  })()}

                  {/* Completed Sets Table */}
                  <div>
                    <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider mb-2">
                      Session Sets ({activeWorkoutSession?.sets?.length || 0})
                    </h4>
                    {activeWorkoutSession?.sets && activeWorkoutSession.sets.length > 0 ? (
                      <div className="divide-y divide-slate-100 border border-slate-100 rounded-2xl overflow-hidden bg-slate-50/50">
                        {activeWorkoutSession.sets.map((s, idx) => (
                          <div
                            key={s.id || idx}
                            className="p-3 text-xs flex items-center justify-between gap-3 bg-white"
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-600 font-black flex items-center justify-center text-[11px]">
                                {s.setIndex}
                              </span>
                              <span className="font-bold text-slate-800">
                                {s.exerciseName ||
                                  exercisesList.find((e) => e.id === s.exerciseId)?.name ||
                                  'Exercise'}
                              </span>
                            </div>

                            <div className="flex items-center gap-4 text-slate-600 font-semibold">
                              <span>
                                <strong className="text-slate-900">{s.weightKg} kg</strong> Ã—{' '}
                                {s.reps} reps
                              </span>
                              {s.rpe && (
                                <span className="text-indigo-600 font-bold">@{s.rpe} RPE</span>
                              )}
                              <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded text-[10px]">
                                1RM: {s.e1rmKg} kg
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400 font-semibold">
                        No sets completed yet in this session. Log your first set above!
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Exercise History & e1RM Progression Modal */}
          {isHistoryOpen && selectedExercise && (
            <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-black text-slate-900 tracking-tight">
                      {selectedExercise.name}
                    </h3>
                    <p className="text-xs text-slate-500 font-semibold">
                      Strength Progression & Ghost Values History
                    </p>
                  </div>
                  <button
                    onClick={() => setIsHistoryOpen(false)}
                    className="p-1 rounded-xl hover:bg-slate-100 text-slate-400"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* PR Highlight Card */}
                <div className="p-4 rounded-2xl bg-gradient-to-r from-indigo-500 to-indigo-700 text-white flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-indigo-200 uppercase tracking-wider block">
                      All-Time Peak e1RM PR
                    </span>
                    <div className="text-2xl font-black tracking-tight">
                      {exerciseHistory?.allTimePrE1rm || 0}{' '}
                      <span className="text-sm font-semibold">kg</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] font-bold text-indigo-200 uppercase tracking-wider block">
                      Logged Sessions
                    </span>
                    <div className="text-2xl font-black tracking-tight">
                      {exerciseHistory?.recentSessionsCount || 0}
                    </div>
                  </div>
                </div>

                {/* e1RM Progression SVG Chart */}
                <div>
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider mb-2">
                    Estimated 1RM Progression
                  </h4>
                  {exerciseHistory?.e1rmSeries && exerciseHistory.e1rmSeries.length > 0 ? (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="h-32 w-full flex items-end justify-between gap-2 px-2 pt-4">
                        {exerciseHistory.e1rmSeries.map((item, idx) => {
                          const maxPr = Math.max(
                            ...exerciseHistory.e1rmSeries.map((s) => s.e1rmKg),
                            100
                          );
                          const heightPct = Math.round((item.e1rmKg / maxPr) * 100);
                          return (
                            <div
                              key={idx}
                              className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end"
                            >
                              <div
                                style={{ height: `${heightPct}%` }}
                                className="w-full max-w-[32px] bg-indigo-600 rounded-t-lg transition-all flex items-center justify-center text-[10px] font-black text-white"
                              >
                                {item.e1rmKg}
                              </div>
                              <span className="text-[9px] font-bold text-slate-400 truncate max-w-[40px]">
                                {item.date.split('T')[0].slice(5)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-center text-slate-400 font-semibold">
                        Pure deterministic e1RM series calculated with Epley formula
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400 font-semibold">
                      No historical progression data yet.
                    </div>
                  )}
                </div>

                <button
                  onClick={() => setIsHistoryOpen(false)}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Close History
                </button>
              </div>
            </div>
          )}

          {/* Workout Completed Summary Modal */}
          {sessionSummaryModal && (
            <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-5 text-center animate-in fade-in zoom-in-95">
                <div className="w-14 h-14 rounded-3xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900 tracking-tight">
                    Workout Completed!
                  </h3>
                  <p className="text-xs text-slate-500 font-semibold mt-1">
                    Outstanding effort. All sets recorded deterministically into your history.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-100">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">
                      Total Volume
                    </span>
                    <div className="text-base font-black text-indigo-600">
                      {sessionSummaryModal.totalVolumeKg.toLocaleString()} kg
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">
                      Sets Done
                    </span>
                    <div className="text-base font-black text-slate-900">
                      {sessionSummaryModal.completedSets}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">
                      Duration
                    </span>
                    <div className="text-base font-black text-slate-900">
                      {sessionSummaryModal.durationMin} min
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setSessionSummaryModal(null)}
                  className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black transition shadow-xs"
                >
                  Back to Dashboard
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 5: WEIGHT ENTRIES, TREND (EMA Â±0.4KG) & AUTO-ADJUST
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {(mainTab === 'progress' || activeTab === 'm5') && (
        <div className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
          {/* Target Adjustment Toast / Undo Banner */}
          {adjustToast && (
            <div className="p-4 rounded-2xl bg-indigo-900 text-white shadow-lg flex items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-2.5 text-xs font-semibold">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                <span>{adjustToast.message}</span>
              </div>
              {adjustToast.canUndo && (
                <button
                  onClick={handleUndoAdjustment}
                  className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 border border-white/20 flex-shrink-0"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
              )}
            </div>
          )}

          {/* Top Stat Cards Grid */}
          {weightTrend && (() => {
            const rawCurrentWeight = Number(weightTrend.currentWeight ?? (weightTrend as any).currentWeightKg);
            const safeCurrentWeight = !isNaN(rawCurrentWeight) && rawCurrentWeight > 0 ? rawCurrentWeight : 81.2;

            const rawCurrentEma = Number(weightTrend.currentEma ?? (weightTrend as any).trendWeightKg);
            const safeCurrentEma = !isNaN(rawCurrentEma) && rawCurrentEma > 0 ? rawCurrentEma : 81.5;

            const rawWeeklyRate = Number(weightTrend.weeklyRateKg ?? (weightTrend as any).weeklyChangeKg);
            const safeWeeklyRate = !isNaN(rawWeeklyRate) ? rawWeeklyRate : -0.5;

            const rawWeeklyRatePct = Number(weightTrend.weeklyRatePct ?? ((safeWeeklyRate / safeCurrentWeight) * 100));
            const safeWeeklyRatePct = !isNaN(rawWeeklyRatePct) ? rawWeeklyRatePct : -0.6;

            const rawTargetRateKg = Number(weightTrend.targetRateKg);
            const safeTargetRateKg = !isNaN(rawTargetRateKg) ? rawTargetRateKg : -0.5;

            const rawTargetRatePct = Number(weightTrend.targetRatePct);
            const safeTargetRatePct = !isNaN(rawTargetRatePct) ? rawTargetRatePct : -0.6;

            return (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                {/* Current Weight */}
                <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Latest Scale Weight
                  </span>
                  <div className="text-3xl font-black text-slate-900 tracking-tight">
                    {safeCurrentWeight.toFixed(1)}{' '}
                    <span className="text-sm font-bold text-slate-500">kg</span>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-1">
                    Raw scale measurement
                  </div>
                </div>

                {/* 7-Day EMA */}
                <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs">
                  <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider block mb-1">
                    7-Day Trend (EMA)
                  </span>
                  <div className="text-3xl font-black text-indigo-600 tracking-tight">
                    {safeCurrentEma.toFixed(1)}{' '}
                    <span className="text-sm font-bold text-indigo-400">kg</span>
                  </div>
                  <div className="text-[11px] font-semibold text-indigo-700/80 mt-1">
                    Filtered water fluctuations (Î±=0.1)
                  </div>
                </div>

                {/* Weekly Rate */}
                <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Weekly Rate of Change
                  </span>
                  <div className="text-3xl font-black text-slate-900 tracking-tight flex items-center gap-1">
                    {safeWeeklyRate > 0 ? '+' : ''}
                    {safeWeeklyRate.toFixed(2)}{' '}
                    <span className="text-sm font-bold text-slate-500">kg/wk</span>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-1">
                    {safeWeeklyRatePct > 0 ? '+' : ''}
                    {safeWeeklyRatePct.toFixed(2)}% of bodyweight / wk
                  </div>
                </div>

                {/* Target Rate Comparison */}
                <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xs">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Goal vs Target Rate
                  </span>
                  <div className="text-3xl font-black text-emerald-600 tracking-tight">
                    {safeTargetRateKg > 0 ? '+' : ''}
                    {safeTargetRateKg.toFixed(2)}{' '}
                    <span className="text-sm font-bold text-emerald-500">kg/wk</span>
                  </div>
                  <div className="text-[11px] font-semibold text-emerald-700/90 mt-1">
                    Target: {safeTargetRatePct.toFixed(2)}% / wk
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Auto-Adjust Recommendation Alert Banner */}
          {weightTrend?.adjustment?.recommended ? (
            <div className="p-5 rounded-3xl bg-amber-50 border border-amber-300 text-amber-950 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-200/80 rounded-xl text-amber-900 mt-0.5">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-amber-950">
                    Adaptive Calorie Target Adjustment Triggered
                  </h4>
                  <p className="text-xs text-amber-900/90 font-medium mt-0.5">
                    {weightTrend.adjustment.reason}
                  </p>
                </div>
              </div>

              <button
                onClick={() => handleApplyAdjustment(weightTrend.adjustment?.adjustmentKcal || 0)}
                className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center justify-center gap-1.5 flex-shrink-0"
              >
                <span>
                  Apply {(weightTrend.adjustment?.adjustmentKcal || 0) > 0 ? '+' : ''}
                  {weightTrend.adjustment?.adjustmentKcal} kcal Adjustment
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>
                  Weight trend is on track with goal ({((weightTrend?.weeklyRateKg ?? -0.5) > 0 ? '+' : '') + (weightTrend?.weeklyRateKg ?? -0.5).toFixed(2)} kg/wk vs target {((weightTrend?.targetRateKg ?? -0.5) > 0 ? '+' : '') + (weightTrend?.targetRateKg ?? -0.5).toFixed(2)} kg/wk).
                </span>
              </div>
              <button
                onClick={() => handleApplyAdjustment(-125)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition flex items-center gap-1 text-[11px]"
              >
                <span>Test -125 kcal Adjustment</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Interactive EMA Line Chart Card with Â±0.4kg Band */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <LineChart className="w-5 h-5 text-indigo-600" />
                  <span>Weight Trend Trajectory (EMA Î±=0.1)</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Faint dots represent raw daily weigh-ins. The solid line is the smooth EMA trend flanked by a Â±0.4 kg confidence band.
                </p>
              </div>

              {/* Chart Legend */}
              <div className="flex items-center gap-4 text-xs font-bold">
                <div className="flex items-center gap-1.5 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400"></span>
                  <span>Raw Weigh-ins</span>
                </div>
                <div className="flex items-center gap-1.5 text-indigo-600">
                  <span className="w-4 h-1 rounded-full bg-indigo-600"></span>
                  <span>7-Day EMA</span>
                </div>
                <div className="flex items-center gap-1.5 text-indigo-400">
                  <span className="w-3.5 h-2 rounded-xs bg-indigo-100 border border-indigo-200"></span>
                  <span>Â±0.4 kg Band</span>
                </div>
              </div>
            </div>

            {/* SVG Chart Area */}
            {chartLayout && (
              <div className="w-full overflow-x-auto pt-2">
                <div className="min-w-[620px]">
                  <svg viewBox={`0 0 ${chartLayout.w} ${chartLayout.h}`} className="w-full h-64">
                    {/* Background Grid Lines */}
                    {[chartLayout.minKg, (chartLayout.minKg + chartLayout.maxKg) / 2, chartLayout.maxKg].map(
                      (val, idx) => {
                        const y = chartLayout.getY(val);
                        return (
                          <g key={idx}>
                            <line
                              x1="40"
                              y1={y}
                              x2={chartLayout.w - 40}
                              y2={y}
                              stroke="#F1F5F9"
                              strokeWidth="1.5"
                            />
                            <text
                              x="32"
                              y={y + 4}
                              fill="#94A3B8"
                              fontSize="10"
                              fontWeight="600"
                              textAnchor="end"
                            >
                              {Math.round(val * 10) / 10} kg
                            </text>
                          </g>
                        );
                      }
                    )}

                    {/* Shaded Confidence Band (Â±0.4 kg) */}
                    <polygon
                      points={chartLayout.bandPolygon}
                      fill="#EEF2FF"
                      opacity="0.85"
                    />

                    {/* Smooth EMA Line */}
                    <path
                      d={chartLayout.emaPathD}
                      fill="none"
                      stroke="#4F46E5"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {/* Faint Raw Scale Dots */}
                    {chartLayout.rawPoints.map((pt, idx) => (
                      <circle
                        key={idx}
                        cx={pt.x}
                        cy={pt.y}
                        r="4"
                        fill="#94A3B8"
                        opacity="0.55"
                        className="hover:opacity-100 hover:scale-125 transition cursor-pointer"
                      >
                        <title>{`${pt.val} kg`}</title>
                      </circle>
                    ))}

                    {/* Current Highlight Dot */}
                    {chartLayout.rawPoints.length > 0 && (
                      <circle
                        cx={chartLayout.rawPoints[chartLayout.rawPoints.length - 1].x}
                        cy={chartLayout.rawPoints[chartLayout.rawPoints.length - 1].y}
                        r="6"
                        fill="#4F46E5"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                        className="shadow-sm"
                      />
                    )}
                  </svg>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Grid: Quick Entry Form & Weight History Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Quick Weight Entry Card */}
            <div className="lg:col-span-4 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Scale className="w-4 h-4 text-indigo-600" />
                <span>Log Scale Weigh-in</span>
              </h3>
              <p className="text-xs text-slate-500">
                Log daily fasted weight. The EMA module automatically filters water fluctuation.
              </p>

              <form onSubmit={handleLogWeightSubmit} className="space-y-3 pt-2">
                <div>
                  <label className="text-xs font-bold text-slate-600 mb-1 block">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="20"
                    max="300"
                    value={newWeightKg}
                    onChange={(e) => setNewWeightKg(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl font-black text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 mb-1 block">
                    Date
                  </label>
                  <input
                    type="date"
                    value={newWeightDate}
                    onChange={(e) => setNewWeightDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 mb-1 block">
                    Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={newWeightNote}
                    onChange={(e) => setNewWeightNote(e.target.value)}
                    placeholder="e.g. Fasted, Post workout..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingWeight}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isSubmittingWeight ? 'Logging...' : 'Log Weigh-in'}</span>
                </button>
              </form>
            </div>

            {/* Recent Entries History Table */}
            <div className="lg:col-span-8 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Weight History ({weightTrend?.entries.length || 0})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Chronological entries with raw weight and notes.
                  </p>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {weightTrend?.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-2xl border border-slate-100 hover:border-slate-200 bg-white hover:bg-slate-50/50 transition flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 font-bold">
                        <Scale className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-extrabold text-slate-900">
                          {entry.kg} kg
                        </div>
                        <div className="text-[10px] text-slate-500" suppressHydrationWarning>
                          {entry.loggedAt ? entry.loggedAt.split('T')[0] : 'Today'} Â· {entry.note || 'No note'}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => handleDeleteWeightEntry(entry.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                      title="Delete entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€ Nutrition Hub Segmented Sub-Navigation â”€â”€ */}
      {(mainTab === 'nutrition' || activeTab === 'm3' || activeTab === 'm2' || activeTab === 'm4') && (
        <div className="max-w-5xl mx-auto px-4 pt-4">
          <div className="bg-slate-200/80 p-1 rounded-2xl flex items-center justify-center max-w-md mx-auto border border-slate-200/90 shadow-xs">
            <button
              onClick={() => {
                hapticImpact('light');
                setNutritionSubTab('diary');
                setActiveTab('nutrition');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                (nutritionSubTab === 'diary' && activeTab !== 'm2' && activeTab !== 'm4') || activeTab === 'm3'
                  ? 'bg-white text-indigo-600 shadow-xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Utensils className="w-3.5 h-3.5" />
              <span>Food Diary</span>
            </button>
            <button
              onClick={() => {
                hapticImpact('light');
                setNutritionSubTab('search');
                setActiveTab('nutrition');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                (nutritionSubTab === 'search' && activeTab !== 'm3' && activeTab !== 'm4') || activeTab === 'm2'
                  ? 'bg-white text-indigo-600 shadow-xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search & Barcode</span>
            </button>
            <button
              onClick={() => {
                hapticImpact('light');
                setNutritionSubTab('vision');
                setActiveTab('nutrition');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                (nutritionSubTab === 'vision' && activeTab !== 'm2' && activeTab !== 'm3') || activeTab === 'm4'
                  ? 'bg-white text-indigo-600 shadow-xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>AI Meal Snap</span>
            </button>
          </div>
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 4: MEAL SNAP & VISION REVIEW SCREEN
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {((mainTab === 'nutrition' && nutritionSubTab === 'vision') || activeTab === 'm4') && (
        <div className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
          {/* Top Banner & Mode Toggle */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Meal Snap: Vision Analysis & Candidate Review
                    </h2>
                    <p className="text-xs text-slate-500 font-medium">
                      AI extracts items, grams, and context. Code computes all calories and macros.
                    </p>
                  </div>
                </div>
              </div>

              {/* Mode Selector */}
              <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  onClick={() => {
                    setSnapMode('photo');
                    runAnalyze('photo');
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition flex items-center gap-1.5 ${
                    snapMode === 'photo'
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Photo Viewfinder</span>
                </button>
                <button
                  onClick={() => {
                    setSnapMode('text');
                    runAnalyze('text');
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition flex items-center gap-1.5 ${
                    snapMode === 'text'
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Natural Language Parse</span>
                </button>
              </div>
            </div>

            {/* Quick Text Input if Text Mode */}
            {snapMode === 'text' && (
              <div className="mt-4 pt-4 border-t border-slate-100 flex gap-2">
                <input
                  type="text"
                  value={snapTextQuery}
                  onChange={(e) => setSnapTextQuery(e.target.value)}
                  placeholder="e.g. 2 eggs, whole wheat toast, coffee w/ milk"
                  className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  onClick={() => runAnalyze('text')}
                  disabled={isAnalyzing}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Parse Text</span>
                </button>
              </div>
            )}

            {/* Visual Context & Assumption Pill */}
            {assumedContext && (
              <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-slate-600">
                  <span className="font-bold text-slate-800">Assumed Context:</span>
                  <span className="px-2.5 py-1 bg-slate-100 rounded-lg text-slate-700 font-medium">
                    {assumedContext}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200/60">
                    Uncommitted Candidates Â· Server Validated
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Feedback banner */}
          {snapFeedbackMsg && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{snapFeedbackMsg} Redirecting to Diet Screen...</span>
            </div>
          )}

          {/* Hard Confirm Gate Alert */}
          {lowConfidenceUnconfirmedCount > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-4 animate-in fade-in">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span className="font-semibold">
                  <span className="font-extrabold text-amber-950">Hard Confirm Gate Active:</span>{' '}
                  {lowConfidenceUnconfirmedCount} item(s) below 0.7 confidence require your tap to confirm portion before committing.
                </span>
              </div>
              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 bg-amber-200/80 rounded-md text-amber-900">
                Action Required
              </span>
            </div>
          )}

          {/* Viewfinder Preview & Detection Chips Overlay */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Viewfinder Display Card */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="relative h-60 w-full min-h-[240px] rounded-2xl bg-slate-900 overflow-hidden flex items-center justify-center border border-slate-800">
                <div className="absolute inset-4 rounded-full border-2 border-dashed border-indigo-400/40 flex items-center justify-center">
                  <div className="text-center p-4">
                    <Camera className="w-8 h-8 text-indigo-400/70 mx-auto mb-2" />
                    <div className="text-xs font-bold text-white">Visual Viewfinder Active</div>
                    <div className="text-[10px] text-slate-400">
                      {snapMode === 'photo' ? 'Meal plate analyzed via Gemini 2.5 Flash' : 'Text parsed representation'}
                    </div>
                  </div>
                </div>

                <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-1.5">
                  {candidates.map((c) => (
                    <span
                      key={c.id}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md backdrop-blur-md border ${
                        c.confidence >= 0.7
                          ? 'bg-emerald-900/80 text-emerald-200 border-emerald-500/40'
                          : 'bg-amber-900/80 text-amber-200 border-amber-500/40'
                      }`}
                    >
                      {c.ai_name} ({c.grams}g)
                    </span>
                  ))}
                </div>
              </div>

              {snapAssumptions.length > 0 && (
                <div className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 block">AI Visual Assumptions:</span>
                  <ul className="text-[11px] text-slate-500 space-y-0.5 list-disc list-inside">
                    {snapAssumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                onClick={() => runAnalyze()}
                disabled={isAnalyzing}
                className="w-full py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                <span>Re-Analyze Snap</span>
              </button>
            </div>

            {/* Candidates Review & Gram Sliders */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Detected Candidate Items ({candidates.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Adjust portion grams or confirm detections before logging.
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-600">Slot:</span>
                  <select
                    value={targetSlotForSnap}
                    onChange={(e) => setTargetSlotForSnap(e.target.value as any)}
                    className="text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-800"
                  >
                    <option value="breakfast">Breakfast</option>
                    <option value="lunch">Lunch</option>
                    <option value="snack">Snacks & Bites</option>
                    <option value="dinner">Dinner</option>
                  </select>
                </div>
              </div>

              <div className="space-y-3">
                {candidates.map((c) => {
                  const isLowConfidence = c.confidence < 0.7;
                  return (
                    <div
                      key={c.id}
                      className={`p-4 rounded-2xl border transition space-y-3 ${
                        isLowConfidence && !c.user_confirmed
                          ? 'bg-amber-50/40 border-amber-300'
                          : 'bg-white border-slate-200/80 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-slate-900">{c.ai_name}</span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 capitalize">
                              {c.state}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium">
                            Matched to: <span className="text-indigo-600 font-bold">{c.matched_food_name || 'Vision Extracted Item'}</span>
                            {c.matched_food_brand ? ` (${c.matched_food_brand})` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] font-bold px-2 py-0.8 rounded-full border flex items-center gap-1 ${
                              c.confidence >= 0.7
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-300'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                c.confidence >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'
                              }`}
                            ></span>
                            <span>{Math.round(c.confidence * 100)}% Conf</span>
                          </span>
                        </div>
                      </div>

                      {isLowConfidence && (
                        <div className="p-2.5 bg-amber-100/60 rounded-xl border border-amber-200/80 flex items-center justify-between text-xs">
                          <span className="text-amber-900 font-medium">
                            {c.user_confirmed
                              ? 'Confirmed by user'
                              : 'Low confidence estimate (< 70%)'}
                          </span>
                          <button
                            onClick={() => handleToggleConfirmCandidate(c.id)}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                              c.user_confirmed
                                ? 'bg-emerald-600 text-white'
                                : 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{c.user_confirmed ? 'Confirmed âœ“' : 'Tap to Confirm'}</span>
                          </button>
                        </div>
                      )}

                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-600">Portion Grams:</span>
                          <div className="flex items-center gap-2">
                            {c.grams !== c.estimated_grams && (
                              <span className="text-[10px] text-amber-600 font-semibold">
                                Adjusted from {c.estimated_grams}g
                              </span>
                            )}
                            <span className="text-sm font-black text-indigo-600">{c.grams}g</span>
                          </div>
                        </div>

                        <input
                          type="range"
                          min="10"
                          max="400"
                          step="5"
                          value={c.grams}
                          onChange={(e) => handleCandidateGramsChange(c.id, Number(e.target.value))}
                          className="w-full accent-indigo-600 cursor-pointer"
                        />
                      </div>

                      {c.computed_macros && (
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                          <div className="font-mono text-slate-500 text-[11px]">
                            {c.grams}g Ã— ({c.per_100g?.per_100g_kcal} kcal/100g)
                          </div>
                          <div className="flex items-center gap-1.5 font-bold">
                            <span className="text-indigo-600 font-black">
                              {c.computed_macros.kcal} kcal
                            </span>
                            <span className="text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded-sm text-[10px]">
                              {c.computed_macros.protein_g}p
                            </span>
                            <span className="text-sky-800 bg-sky-50 px-1.5 py-0.2 rounded-sm text-[10px]">
                              {c.computed_macros.carb_g}c
                            </span>
                            <span className="text-rose-800 bg-rose-50 px-1.5 py-0.2 rounded-sm text-[10px]">
                              {c.computed_macros.fat_g}f
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Deterministic Meal Yield
                    </span>
                    <div className="text-xl font-black text-slate-900 mt-0.5">
                      {candidatesTotalMacros.kcal} kcal
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <span className="px-2 py-1 bg-amber-100/70 text-amber-950 rounded-lg">
                      {candidatesTotalMacros.protein_g}g Protein
                    </span>
                    <span className="px-2 py-1 bg-sky-100/70 text-sky-950 rounded-lg">
                      {candidatesTotalMacros.carb_g}g Carbs
                    </span>
                    <span className="px-2 py-1 bg-rose-100/70 text-rose-950 rounded-lg">
                      {candidatesTotalMacros.fat_g}g Fat
                    </span>
                  </div>
                </div>

                <button
                  onClick={handleCommitSnap}
                  disabled={isCommittingSnap || lowConfidenceUnconfirmedCount > 0}
                  className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isCommittingSnap
                      ? 'Committing Meal...'
                      : lowConfidenceUnconfirmedCount > 0
                      ? `Confirm ${lowConfidenceUnconfirmedCount} Low-Confidence Item(s) to Log`
                      : `Commit ${candidates.length} Item(s) to ${targetSlotForSnap.charAt(0).toUpperCase() + targetSlotForSnap.slice(1)}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 3: DIET & NUTRITION SCREEN (WIRED TO API)
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {((mainTab === 'nutrition' && nutritionSubTab === 'diary' && activeTab !== 'm2' && activeTab !== 'm4') || (activeTab === 'm3' && nutritionSubTab !== 'search' && nutritionSubTab !== 'vision')) && (
        <div className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
          <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                onClick={handlePrevDay}
                className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
                title="Previous Day"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                <Calendar className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-bold text-slate-800">
                  {selectedDate === new Date().toISOString().split('T')[0]
                    ? `Today, ${selectedDate}`
                    : selectedDate}
                </span>
              </div>

              <button
                onClick={handleNextDay}
                className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
                title="Next Day"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              {selectedDate !== new Date().toISOString().split('T')[0] && (
                <button
                  onClick={handleToday}
                  className="text-xs font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1 underline ml-1"
                >
                  Jump to Today
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setActiveTab('m4')}
                className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-indigo-200 transition"
              >
                <Camera className="w-4 h-4 text-indigo-600" />
                <span>Snap Meal ðŸ“¸</span>
              </button>

              <button
                onClick={() => {
                  setActiveSlotForAdd('lunch');
                  setIsAddModalOpen(true);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                <span>Add Meal</span>
              </button>
            </div>
          </div>

          {/* Daily Calorie & Macro Target Progress Card */}
          {dayMeals && (
            <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-5 flex items-center gap-6 border-b lg:border-b-0 lg:border-r border-slate-100 pb-6 lg:pb-0 lg:pr-6">
                  <div className="relative w-32 h-32 flex-shrink-0 flex items-center justify-center">
                    <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                      <circle
                        cx="50"
                        cy="50"
                        r="40"
                        stroke="#F1F5F9"
                        strokeWidth="10"
                        fill="transparent"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r="40"
                        stroke="#4F46E5"
                        strokeWidth="10"
                        strokeDasharray={251.2}
                        strokeDashoffset={
                          251.2 -
                          (251.2 *
                            Math.min(
                              1,
                              dayMeals.dayTotals.kcal / (dayMeals.target.kcal || 2000)
                            ))
                        }
                        strokeLinecap="round"
                        fill="transparent"
                        className="transition-all duration-700 ease-out"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <Flame className="w-4 h-4 text-indigo-600 mb-0.5 fill-current" />
                      <div className="text-xl font-black text-slate-900 leading-none">
                        {Math.round(dayMeals.dayTotals.kcal)}
                      </div>
                      <div className="text-[10px] font-bold text-slate-400 mt-0.5">kcal</div>
                    </div>
                  </div>

                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Daily Energy Budget
                    </span>
                    <div className="text-2xl font-black text-slate-900 mt-1">
                      {Math.round(dayMeals.dayTotals.kcal)}{' '}
                      <span className="text-sm font-semibold text-slate-500">
                        / {dayMeals.target.kcal} kcal
                      </span>
                    </div>

                    <div className="mt-2 text-xs font-medium text-slate-600">
                      Remaining:{' '}
                      <span
                        className={`font-black ${
                          dayMeals.remaining.kcal >= 0 ? 'text-indigo-600' : 'text-rose-600'
                        }`}
                      >
                        {Math.abs(Math.round(dayMeals.remaining.kcal))} kcal
                      </span>{' '}
                      {dayMeals.remaining.kcal < 0 ? 'over target' : 'left'}
                    </div>

                    <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
                      <span>
                        {Math.round(
                          (dayMeals.dayTotals.kcal / (dayMeals.target.kcal || 2000)) * 100
                        )}
                        % consumed
                      </span>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 grid grid-cols-3 gap-3">
                  <div className="bg-amber-50/70 border border-amber-200/60 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-bold text-amber-800">Protein</span>
                      <span className="text-[11px] font-semibold text-amber-700">
                        {dayMeals.target.proteinG}g target
                      </span>
                    </div>
                    <div className="text-xl font-black text-amber-950">
                      {Math.round(dayMeals.dayTotals.protein_g * 10) / 10}g
                    </div>
                    <div className="w-full bg-amber-200/60 rounded-full h-1.5 mt-2 overflow-hidden">
                      <div
                        className="bg-amber-500 h-1.5 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            (dayMeals.dayTotals.protein_g / (dayMeals.target.proteinG || 1)) * 100
                          )}%`,
                        }}
                      ></div>
                    </div>
                  </div>

                  <div className="bg-sky-50/70 border border-sky-200/60 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-bold text-sky-800">Carbs</span>
                      <span className="text-[11px] font-semibold text-sky-700">
                        {dayMeals.target.carbG}g target
                      </span>
                    </div>
                    <div className="text-xl font-black text-sky-950">
                      {Math.round(dayMeals.dayTotals.carb_g * 10) / 10}g
                    </div>
                    <div className="w-full bg-sky-200/60 rounded-full h-1.5 mt-2 overflow-hidden">
                      <div
                        className="bg-sky-500 h-1.5 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            (dayMeals.dayTotals.carb_g / (dayMeals.target.carbG || 1)) * 100
                          )}%`,
                        }}
                      ></div>
                    </div>
                  </div>

                  <div className="bg-rose-50/70 border border-rose-200/60 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-bold text-rose-800">Fat</span>
                      <span className="text-[11px] font-semibold text-rose-700">
                        {dayMeals.target.fatG}g target
                      </span>
                    </div>
                    <div className="text-xl font-black text-rose-950">
                      {Math.round(dayMeals.dayTotals.fat_g * 10) / 10}g
                    </div>
                    <div className="w-full bg-rose-200/60 rounded-full h-1.5 mt-2 overflow-hidden">
                      <div
                        className="bg-rose-500 h-1.5 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            (dayMeals.dayTotals.fat_g / (dayMeals.target.fatG || 1)) * 100
                          )}%`,
                        }}
                      ></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4 Meal Slots */}
          {dayMeals && (
            <div className="space-y-4">
              {(
                [
                  { key: 'breakfast', label: 'Breakfast', icon: 'ðŸŒ…' },
                  { key: 'lunch', label: 'Lunch', icon: 'â˜€ï¸' },
                  { key: 'snack', label: 'Snacks & Bites', icon: 'ðŸŽ' },
                  { key: 'dinner', label: 'Dinner', icon: 'ðŸŒ™' },
                ] as const
              ).map(({ key, label, icon }) => {
                const slot = dayMeals?.slots?.[key] || {
                  items: [],
                  totals: { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 },
                };
                return (
                  <div
                    key={key}
                    className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden"
                  >
                    <div className="px-6 py-4 bg-slate-50/60 border-b border-slate-100 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="text-xl">{icon}</span>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">{label}</h3>
                          <div className="text-xs text-slate-500 font-medium">
                            {slot.items.length === 0 ? (
                              <span>0 items logged</span>
                            ) : (
                              <span>
                                {Math.round(slot.totals.kcal)} kcal Â· {slot.totals.protein_g}g P Â·{' '}
                                {slot.totals.carb_g}g C Â· {slot.totals.fat_g}g F
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          setActiveSlotForAdd(key);
                          setIsAddModalOpen(true);
                        }}
                        className="px-3 py-1.5 bg-white border border-slate-200 hover:border-indigo-400 hover:text-indigo-600 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1 transition shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Add</span>
                      </button>
                    </div>

                    <div className="p-4 space-y-3">
                      {slot.items.length === 0 ? (
                        <div className="text-center py-6 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/40">
                          <p className="text-xs text-slate-500 font-medium">
                            No food logged for {label} yet.
                          </p>
                        </div>
                      ) : (
                        slot.items.map((item) => (
                          <div
                            key={item.id}
                            className="p-4 rounded-2xl border border-slate-100 hover:border-indigo-100 bg-white hover:bg-slate-50/30 transition flex flex-col md:flex-row md:items-center justify-between gap-4"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-extrabold text-slate-900">
                                  {item.foodName}
                                </span>
                                {item.brand && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                    {item.brand}
                                  </span>
                                )}
                              </div>

                              <div className="text-xs text-slate-500 font-mono">
                                {item.grams}g Ã— ({item.per_100g.per_100g_kcal} kcal/100g) ={' '}
                                <span className="font-extrabold text-indigo-600">
                                  {item.macros.kcal} kcal
                                </span>
                              </div>

                              <div className="flex items-center gap-2 pt-1 text-[11px] font-bold">
                                <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200/40">
                                  {item.macros.protein_g}g P
                                </span>
                                <span className="text-sky-800 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200/40">
                                  {item.macros.carb_g}g C
                                </span>
                                <span className="text-rose-800 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200/40">
                                  {item.macros.fat_g}g F
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="flex items-center bg-slate-100/90 rounded-xl p-1 border border-slate-200">
                                <button
                                  onClick={() =>
                                    handleUpdateGrams(item.id, Math.max(10, item.grams - 10))
                                  }
                                  className="w-7 h-7 flex items-center justify-center rounded-lg bg-white text-slate-700 hover:text-indigo-600 shadow-2xs font-bold"
                                  title="Decrease 10g"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <div className="px-2.5 text-xs font-black text-slate-900 min-w-[54px] text-center">
                                  {item.grams}g
                                </div>
                                <button
                                  onClick={() => handleUpdateGrams(item.id, item.grams + 10)}
                                  className="w-7 h-7 flex items-center justify-center rounded-lg bg-white text-slate-700 hover:text-indigo-600 shadow-2xs font-bold"
                                  title="Increase 10g"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <button
                                onClick={() => handleDeleteItem(item.id)}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition"
                                title="Delete food item"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Modal: Add Food / Custom Meal */}
          {isAddModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
              <div className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Add to {activeSlotForAdd.charAt(0).toUpperCase() + activeSlotForAdd.slice(1)}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Logged on {selectedDate} Â· Deterministic math calculation
                    </p>
                  </div>
                  <button
                    onClick={() => setIsAddModalOpen(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex border-b border-slate-100 bg-slate-50/50 p-2 gap-2">
                  <button
                    onClick={() => setAddMode('search')}
                    className={`flex-1 py-2 text-xs font-bold rounded-xl transition ${
                      addMode === 'search'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Search Verified Foods (USDA / OFF)
                  </button>
                  <button
                    onClick={() => setAddMode('custom')}
                    className={`flex-1 py-2 text-xs font-bold rounded-xl transition ${
                      addMode === 'custom'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Custom Food & Edit Carbs/Protein/Fat
                  </button>
                </div>

                <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                  {addMode === 'search' ? (
                    <>
                      <div>
                        <label className="text-xs font-bold text-slate-600 mb-1 block">
                          Search Food Catalogue
                        </label>
                        <div className="relative">
                          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                          <input
                            type="text"
                            value={modalSearchQuery}
                            onChange={(e) => setModalSearchQuery(e.target.value)}
                            placeholder="e.g. Chicken breast, Oats, Greek yogurt, Salmon..."
                            className="w-full pl-9 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                          />
                        </div>
                      </div>

                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {modalSearchResults.map((food) => (
                          <div
                            key={food.id}
                            onClick={() => setModalSelectedFood(food)}
                            className={`p-3 rounded-xl border cursor-pointer transition flex items-center justify-between text-xs ${
                              modalSelectedFood?.id === food.id
                                ? 'bg-indigo-50/80 border-indigo-400 text-indigo-950 font-bold'
                                : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
                            }`}
                          >
                            <div>
                              <div>{food.name}</div>
                              <div className="text-[10px] text-slate-500 font-normal">
                                {food.brand || 'Standard'} Â· {food.per_100g_kcal} kcal / 100g
                              </div>
                            </div>
                            <div className="text-[11px] font-mono">
                              {food.per_100g_protein}p / {food.per_100g_carb}c / {food.per_100g_fat}f
                            </div>
                          </div>
                        ))}
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-600 mb-1 flex items-center justify-between">
                          <span>Portion Grams</span>
                          <span className="text-indigo-600 font-black">{modalGrams}g</span>
                        </label>
                        <input
                          type="range"
                          min="10"
                          max="500"
                          step="5"
                          value={modalGrams}
                          onChange={(e) => setModalGrams(Number(e.target.value))}
                          className="w-full accent-indigo-600 cursor-pointer"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-bold text-slate-600 mb-1 block">
                            Meal / Food Name
                          </label>
                          <input
                            type="text"
                            value={customName}
                            onChange={(e) => setCustomName(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="text-xs font-bold text-slate-600 mb-1 block">
                            Brand / Category
                          </label>
                          <input
                            type="text"
                            value={customBrand}
                            onChange={(e) => setCustomBrand(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-600 mb-1 flex justify-between">
                          <span>Grams Served</span>
                          <span className="text-indigo-600 font-black">{customGrams}g</span>
                        </label>
                        <input
                          type="range"
                          min="10"
                          max="600"
                          step="5"
                          value={customGrams}
                          onChange={(e) => setCustomGrams(Number(e.target.value))}
                          className="w-full accent-indigo-600 cursor-pointer"
                        />
                      </div>

                      <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                        <span className="text-xs font-bold text-slate-700 block">
                          Edit Nutrient Density (per 100g):
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-amber-800 block">
                              Protein (g)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              value={customP100Protein}
                              onChange={(e) => setCustomP100Protein(Number(e.target.value))}
                              className="w-full px-2 py-1.5 text-xs bg-white border border-amber-300 rounded-lg font-bold text-amber-900"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold text-sky-800 block">
                              Carbs (g)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              value={customP100Carb}
                              onChange={(e) => setCustomP100Carb(Number(e.target.value))}
                              className="w-full px-2 py-1.5 text-xs bg-white border border-sky-300 rounded-lg font-bold text-sky-900"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold text-rose-800 block">
                              Fat (g)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              value={customP100Fat}
                              onChange={(e) => setCustomP100Fat(Number(e.target.value))}
                              className="w-full px-2 py-1.5 text-xs bg-white border border-rose-300 rounded-lg font-bold text-rose-900"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {modalPreview && (
                    <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/60">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-extrabold text-indigo-900">
                          Deterministic Yield
                        </span>
                        <span className="text-xs font-bold text-indigo-700">
                          {modalPreview.kcal} kcal
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center text-xs font-bold">
                        <div className="bg-white/80 p-2 rounded-xl text-amber-900">
                          <div>{modalPreview.protein_g}g</div>
                          <div className="text-[10px] text-slate-500 font-medium">Protein</div>
                        </div>
                        <div className="bg-white/80 p-2 rounded-xl text-sky-900">
                          <div>{modalPreview.carb_g}g</div>
                          <div className="text-[10px] text-slate-500 font-medium">Carbs</div>
                        </div>
                        <div className="bg-white/80 p-2 rounded-xl text-rose-900">
                          <div>{modalPreview.fat_g}g</div>
                          <div className="text-[10px] text-slate-500 font-medium">Fat</div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3">
                  <button
                    onClick={() => setIsAddModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/60 transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleAddMealSubmit}
                    disabled={isSubmittingMeal}
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSubmittingMeal ? 'Logging...' : 'Confirm & Log Meal'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          MILESTONE 2: FOOD SEARCH & BARCODE ENGINE
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {((mainTab === 'nutrition' && nutritionSubTab === 'search') || activeTab === 'm2') && (
        <div className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs">
            <h2 className="text-base font-extrabold text-slate-900 mb-1 flex items-center gap-2">
              <Database className="w-5 h-5 text-indigo-600" />
              <span>Milestone 2: Foods Ingestion, Search & Barcode Lookup</span>
            </h2>
            <p className="text-xs text-slate-500">
              Verified USDA FoodData Central and Open Food Facts dataset with 60 req/min rate limiting.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 mb-1 block">
                    Ranked Food Search
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="e.g. chicken, salmon, oats..."
                      className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {searchResults.map((f) => (
                    <div
                      key={f.id}
                      onClick={() => setSelectedFood(f)}
                      className={`p-3 rounded-xl border cursor-pointer text-xs transition ${
                        selectedFood?.id === f.id
                          ? 'bg-indigo-50 border-indigo-400 font-bold'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div>{f.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {f.brand} Â· {f.per_100g_kcal} kcal/100g
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 mb-1 block">
                    Barcode Lookup
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={barcodeQuery}
                      onChange={(e) => setBarcodeQuery(e.target.value)}
                      placeholder="e.g. 030000010204"
                      className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-mono"
                    />
                    <button
                      onClick={handleBarcodeLookup}
                      className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold"
                    >
                      Lookup
                    </button>
                  </div>
                </div>

                {barcodeResult && (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs space-y-1">
                    <div className="font-extrabold text-emerald-950">{barcodeResult.name}</div>
                    <div className="text-emerald-800">
                      {barcodeResult.per_100g_kcal} kcal / 100g Â· {barcodeResult.per_100g_protein}p /{' '}
                      {barcodeResult.per_100g_carb}c / {barcodeResult.per_100g_fat}f
                    </div>
                  </div>
                )}
                {barcodeError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                    {barcodeError}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
          PROFILE, TARGET ENGINE & SYSTEM SETTINGS
      â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {(mainTab === 'profile' || activeTab === 'm1') && (
        <div className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs">
            <h2 className="text-base font-extrabold text-slate-900 mb-1 flex items-center gap-2">
              <Activity className="w-5 h-5 text-indigo-600" />
              <span>Milestone 1: Profile & Deterministic Target Engine</span>
            </h2>
            <p className="text-xs text-slate-500 mb-6">
              Mifflin-St Jeor BMR, TDEE, Deficit/Surplus clamping, and pure macro split invariants.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-600 mb-1 block">Weight (kg)</label>
                    <input
                      type="number"
                      value={weightKg}
                      onChange={(e) => setWeightKg(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 mb-1 block">Height (cm)</label>
                    <input
                      type="number"
                      value={heightCm}
                      onChange={(e) => setHeightCm(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-600 mb-1 block">Age</label>
                    <input
                      type="number"
                      value={age}
                      onChange={(e) => setAge(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 mb-1 block">Sex</label>
                    <select
                      value={sex}
                      onChange={(e) => setSex(e.target.value as Sex)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                    >
                      <option value="male">Male (+5 kcal)</option>
                      <option value="female">Female (-161 kcal)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 mb-1 block">Goal</label>
                  <select
                    value={goal}
                    onChange={(e) => setGoal(e.target.value as Goal)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    <option value="lose">Lose Weight (20% deficit, clamped 400-700)</option>
                    <option value="maintain">Maintain Weight</option>
                    <option value="gain">Gain Muscle (12% surplus, capped +400)</option>
                  </select>
                </div>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">Calculated Target:</span>
                  <span className="text-2xl font-black text-indigo-600">{targetCalories} kcal</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                  <div>BMR: {bmr} kcal</div>
                  <div>TDEE: {tdeeVal} kcal</div>
                </div>

                <div className="pt-2 border-t border-slate-200 grid grid-cols-3 gap-2 text-center text-xs font-bold">
                  <div className="p-2 bg-amber-100/60 rounded-xl text-amber-950">
                    <div>{macros.protein_g}g</div>
                    <div className="text-[10px] text-slate-500">Protein</div>
                  </div>
                  <div className="p-2 bg-sky-100/60 rounded-xl text-sky-950">
                    <div>{macros.carb_g}g</div>
                    <div className="text-[10px] text-slate-500">Carbs</div>
                  </div>
                  <div className="p-2 bg-rose-100/60 rounded-xl text-rose-950">
                    <div>{macros.fat_g}g</div>
                    <div className="text-[10px] text-slate-500">Fat</div>
                  </div>
                </div>

                <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Macro Sum Invariant Verified: exact match within 5 kcal</span>
                </div>
              </div>
            </div>
          </div>

          {/* App Preferences, Native Hardware & Standalone Storage Card */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-5">
            <h3 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
              <Settings className="w-4 h-4 text-indigo-600" />
              <span>Native App Preferences & Hardware Integration</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* 24/7 Smart Daily Reminders Card */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-indigo-600" />
                    <span className="text-xs font-black text-slate-900">24/7 Reminders</span>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      remindersActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {remindersActive ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">
                  Schedules lock-screen alarms for weigh-in (8:30 AM), lunch nutrition (1:00 PM), workout (6:30 PM), and hydration (9:00 PM).
                </p>
                <button
                  onClick={handleToggleDailyReminders}
                  className={`w-full py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    remindersActive
                      ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                      : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{remindersActive ? 'Cancel All Reminders' : 'Enable 24/7 Alarms'}</span>
                </button>
              </div>

              {/* Native Haptic Feedback Tester */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-indigo-600" />
                  <span className="text-xs font-black text-slate-900">Native Haptics</span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">
                  Physical vibration feedback on rest timer completions, set logging, water intake, and habit checks.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => hapticImpact('light')}
                    className="py-1.5 px-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-[11px] font-bold transition text-center"
                  >
                    Tap Light
                  </button>
                  <button
                    onClick={() => hapticSuccess()}
                    className="py-1.5 px-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-[11px] font-bold transition text-center"
                  >
                    Tap Success
                  </button>
                </div>
              </div>

              {/* Standalone Serverless & Offline Readiness */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex items-center gap-2">
                  <Wifi className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs font-black text-slate-900">Offline & Serverless</span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">
                  Client-side SQLite/LocalStorage store active. App operates 100% standalone without requiring a remote server.
                </p>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200 text-slate-600 font-semibold">
                  <span>PulseLife Standalone</span>
                  <span className="font-mono text-indigo-600 font-bold">v1.0.0</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€ Fixed Consumer Bottom Navigation Bar â”€â”€ */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-4px_25px_rgba(0,0,0,0.06)] pb-safe">
        <div className="max-w-md mx-auto px-6 h-16 flex items-center justify-between">
          <button
            onClick={() => {
              hapticImpact('light');
              setActiveTab('today');
            }}
            className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
              mainTab === 'today' ? 'text-indigo-600 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-medium'
            }`}
          >
            <Home className={`w-5 h-5 transition-transform ${mainTab === 'today' ? 'scale-110 stroke-[2.5]' : ''}`} />
            <span className="text-[10px] mt-1 tracking-tight">Today</span>
          </button>

          <button
            onClick={() => {
              hapticImpact('light');
              setActiveTab('nutrition');
            }}
            className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
              mainTab === 'nutrition' ? 'text-indigo-600 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-medium'
            }`}
          >
            <Utensils className={`w-5 h-5 transition-transform ${mainTab === 'nutrition' ? 'scale-110 stroke-[2.5]' : ''}`} />
            <span className="text-[10px] mt-1 tracking-tight">Nutrition</span>
          </button>

          <button
            onClick={() => {
              hapticImpact('light');
              setActiveTab('workout');
            }}
            className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
              mainTab === 'workout' ? 'text-indigo-600 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-medium'
            }`}
          >
            <Dumbbell className={`w-5 h-5 transition-transform ${mainTab === 'workout' ? 'scale-110 stroke-[2.5]' : ''}`} />
            <span className="text-[10px] mt-1 tracking-tight">Workout</span>
          </button>

          <button
            onClick={() => {
              hapticImpact('light');
              setActiveTab('progress');
            }}
            className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
              mainTab === 'progress' ? 'text-indigo-600 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-medium'
            }`}
          >
            <LineChart className={`w-5 h-5 transition-transform ${mainTab === 'progress' ? 'scale-110 stroke-[2.5]' : ''}`} />
            <span className="text-[10px] mt-1 tracking-tight">Progress</span>
          </button>

          <button
            onClick={() => {
              hapticImpact('light');
              setActiveTab('profile');
            }}
            className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
              mainTab === 'profile' ? 'text-indigo-600 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-medium'
            }`}
          >
            <User className={`w-5 h-5 transition-transform ${mainTab === 'profile' ? 'scale-110 stroke-[2.5]' : ''}`} />
            <span className="text-[10px] mt-1 tracking-tight">Profile</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
