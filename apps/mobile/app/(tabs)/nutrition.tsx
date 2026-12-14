import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import SegmentedControl from '@react-native-segmented-control/segmented-control';
import Slider from '@react-native-community/slider';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

const NativeSegmentedControl = SegmentedControl as unknown as React.ComponentType<{
  values: string[];
  selectedIndex: number;
  onChange: (event: { nativeEvent: { selectedSegmentIndex: number } }) => void;
}>;
import { colors, radii } from '@pulselife/ui-tokens';
import { itemMacros } from '@pulselife/domain';
import { computeTargets, parseDecimal } from '../../lib/targets';
import { useTodayRollover } from '../../lib/useTodayRollover';
import { formatReadableDate, getTodayDateStr, shiftDateStr } from '../../lib/date';
import { useProfile } from '../../lib/profile-context';
import {
  addMealItemLocal,
  analyzeMealTextOffline,
  deleteCustomFoodLocal,
  deleteMealItemLocal,
  getDayMealsLocal,
  LocalDayMeals,
  LocalFood,
  LocalMealItem,
  lookupBarcodeLocal,
  MealSlot,
  OfflineSnapCandidate,
  saveCustomFoodLocal,
  searchFoodsLocal,
  updateMealItemGramsLocal,
} from '../../lib/sqlite';
import {
  copyMealsBetweenDatesLocal,
  deleteUserMealLocal,
  DishV2Item,
  FoodServingMeasure,
  FoodV2Item,
  getFoodServingsLocal,
  initFoodLibraryAsset,
  listDishesV2Local,
  listFavoriteFoodsV2Local,
  listRecentFoodsV2Local,
  listUserMealsLocal,
  recordRecentFoodLocal,
  saveFoodOverrideLocal,
  saveUserMealLocal,
  searchFoodsV2Local,
  toggleFavoriteFoodLocal,
  UserMealRecord,
} from '../../lib/sqlite-food-v2';

const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
const SLOT_LABELS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];
const SUB_TABS = ['Food Diary', 'Search & Barcode', 'Meal Snap'];
const QUICK_CATEGORIES = ['All', 'Dal', 'Rice', 'Roti/Bread', 'Paneer', 'Chicken', 'Egg', 'Fish & Seafood', 'Veg Sabzi', 'Snacks'];

export default function NutritionScreen() {
  const { profile } = useProfile();
  const [subTabIndex, setSubTabIndex] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateStr());
  useTodayRollover(selectedDate, setSelectedDate);
  const [slotIndex, setSlotIndex] = useState(1); // default Lunch
  const activeSlot: MealSlot = SLOTS[slotIndex] ?? 'lunch';

  const [dayMeals, setDayMeals] = useState<LocalDayMeals>(() => getDayMealsLocal(selectedDate));

  // Refresh meals whenever date changes or tab focuses
  useFocusEffect(
    useCallback(() => {
      setDayMeals(getDayMealsLocal(selectedDate));
    }, [selectedDate])
  );

  // Target calculations from local profile
  const targets = useMemo(() => {
    return computeTargets(
      {
        weightKg: profile?.weightKg ?? 78,
        heightCm: profile?.heightCm ?? 175,
        age: profile?.age ?? 26,
        sex: profile?.sex ?? 'male',
        goal: profile?.goal ?? 'lose',
        activityFactor: profile?.activityFactor ?? 1.55,
      },
      profile?.kcalAdjustment ?? 0
    ).macros;
  }, [profile]);

  // ── Add Meal Modal State (M3) ──
  const [addModalOpen, setAddModalOpen] = useState(false);
  // Bumped whenever a custom food, favorite, override, or meal is saved/deleted.
  const [foodsVersion, setFoodsVersion] = useState(0);
  // Barcode of an unknown product the user is adding by hand; attached to the custom food on save.
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null);
  const [addModeIndex, setAddModeIndex] = useState(0); // 0=Search, 1=Custom
  const [libraryTabIndex, setLibraryTabIndex] = useState(0); // 0=Search, 1=Recent, 2=Favorites, 3=My Meals, 4=Dishes
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modalQuery, setModalQuery] = useState('');
  const [modalSelectedFood, setModalSelectedFood] = useState<FoodV2Item | null>(null);
  const [modalGramsStr, setModalGramsStr] = useState('140');
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideKcalStr, setOverrideKcalStr] = useState('');
  const [overrideProtStr, setOverrideProtStr] = useState('');
  const [overrideCarbStr, setOverrideCarbStr] = useState('');
  const [overrideFatStr, setOverrideFatStr] = useState('');

  useEffect(() => {
    initFoodLibraryAsset().then((ok) => {
      if (ok) setFoodsVersion((v) => v + 1);
    });
  }, []);
  const [customName, setCustomName] = useState('');
  const [customGramsStr, setCustomGramsStr] = useState('100');
  const [customKcalStr, setCustomKcalStr] = useState('165');
  const [customProtStr, setCustomProtStr] = useState('31');
  const [customCarbStr, setCustomCarbStr] = useState('0');
  const [customFatStr, setCustomFatStr] = useState('3.6');

  // ── M2 Search & Barcode State ──
  const [m2Query, setM2Query] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeResult, setBarcodeResult] = useState<LocalFood | null>(null);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scannedLock, setScannedLock] = useState(false);

  // ── M4 AI Meal Snap State ──
  const [snapText, setSnapText] = useState('');
  const [snapPhotoUri, setSnapPhotoUri] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<OfflineSnapCandidate[]>([]);

  const modalSearchResults = useMemo(
    () => searchFoodsV2Local(modalQuery, 40, categoryFilter),
    [modalQuery, categoryFilter, foodsVersion]
  );
  const m2SearchResults = useMemo(() => searchFoodsV2Local(m2Query, 40), [m2Query, foodsVersion]);
  const recentFoods = useMemo(() => listRecentFoodsV2Local(25), [foodsVersion]);
  const favoriteFoods = useMemo(() => listFavoriteFoodsV2Local(), [foodsVersion]);
  const userMeals = useMemo(() => listUserMealsLocal(), [foodsVersion]);
  const dishItems = useMemo(() => listDishesV2Local(modalQuery, 40), [modalQuery, foodsVersion]);
  const selectedServings: FoodServingMeasure[] = useMemo(
    () => (modalSelectedFood ? getFoodServingsLocal(modalSelectedFood.id) : []),
    [modalSelectedFood]
  );

  const modalPreview = useMemo(() => {
    const g = Math.max(1, parseDecimal(modalGramsStr) || 100);
    if (addModeIndex === 0) {
      return modalSelectedFood ? itemMacros(g, modalSelectedFood) : { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 };
    }
    return itemMacros(Math.max(1, parseDecimal(customGramsStr) || 100), {
      per_100g_kcal: parseDecimal(customKcalStr) || 0,
      per_100g_protein: parseDecimal(customProtStr) || 0,
      per_100g_carb: parseDecimal(customCarbStr) || 0,
      per_100g_fat: parseDecimal(customFatStr) || 0,
    });
  }, [addModeIndex, modalSelectedFood, modalGramsStr, customGramsStr, customKcalStr, customProtStr, customCarbStr, customFatStr]);

  const handleUpdateGrams = (id: string, nextGrams: number) => {
    Haptics.selectionAsync().catch(() => {});
    setDayMeals(updateMealItemGramsLocal(id, nextGrams, selectedDate));
  };

  const handleDeleteItem = (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setDayMeals(deleteMealItemLocal(id, selectedDate));
  };

  const handleAddMealConfirm = () => {
    if (addModeIndex === 0) {
      if (!modalSelectedFood) {
        Alert.alert('Select a food', 'Choose a food from the list first.');
        return;
      }
      const g = Math.max(1, parseDecimal(modalGramsStr) || 100);
      recordRecentFoodLocal(modalSelectedFood.id);
      setFoodsVersion((v) => v + 1);
      setDayMeals(
        addMealItemLocal({
          dateStr: selectedDate,
          slot: activeSlot,
          foodId: modalSelectedFood.id,
          name: modalSelectedFood.name,
          grams: g,
          per_100g_kcal: modalSelectedFood.per_100g_kcal,
          per_100g_protein: modalSelectedFood.per_100g_protein,
          per_100g_carb: modalSelectedFood.per_100g_carb,
          per_100g_fat: modalSelectedFood.per_100g_fat,
        })
      );
    } else {
      if (!customName.trim()) {
        Alert.alert('Name required', 'Enter a custom food name.');
        return;
      }
      const grams = parseDecimal(customGramsStr);
      const kcal = parseDecimal(customKcalStr);
      const prot = parseDecimal(customProtStr);
      const carb = parseDecimal(customCarbStr);
      const fat = parseDecimal(customFatStr);
      if (![grams, kcal, prot, carb, fat].every((n) => Number.isFinite(n) && n >= 0) || grams <= 0) {
        Alert.alert('Check the numbers', 'Grams must be above 0 and nutrition values cannot be negative.');
        return;
      }
      if (kcal <= 0 && prot + carb + fat <= 0) {
        Alert.alert('Nutrition needed', 'Enter calories and/or macros per 100 g.');
        return;
      }
      // Save as a reusable food (searchable and scannable offline), then log it.
      const food = saveCustomFoodLocal({
        name: customName,
        barcode: pendingBarcode,
        per_100g_kcal: kcal,
        per_100g_protein: prot,
        per_100g_carb: carb,
        per_100g_fat: fat,
        serving_g: grams,
      });
      setFoodsVersion((v) => v + 1);
      setPendingBarcode(null);
      setDayMeals(
        addMealItemLocal({
          dateStr: selectedDate,
          slot: activeSlot,
          foodId: food.id,
          name: food.name,
          grams,
          per_100g_kcal: kcal,
          per_100g_protein: prot,
          per_100g_carb: carb,
          per_100g_fat: fat,
        })
      );
      setCustomName('');
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setAddModalOpen(false);
  };

  const handleQuickAddFood = (food: LocalFood | FoodV2Item) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    recordRecentFoodLocal(food.id);
    setFoodsVersion((v) => v + 1);
    setDayMeals(
      addMealItemLocal({
        dateStr: selectedDate,
        slot: activeSlot,
        foodId: food.id,
        name: food.name,
        grams: food.serving_g || 100,
        per_100g_kcal: food.per_100g_kcal,
        per_100g_protein: food.per_100g_protein,
        per_100g_carb: food.per_100g_carb,
        per_100g_fat: food.per_100g_fat,
      })
    );
    Alert.alert('Logged', `Added ${food.name} (${food.serving_g || 100}g) to ${SLOT_LABELS[slotIndex]}.`);
  };

  const handleLogDish = (dish: DishV2Item) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setDayMeals(
      addMealItemLocal({
        dateStr: selectedDate,
        slot: activeSlot,
        foodId: dish.id,
        name: `${dish.name} (est.)`,
        grams: dish.serving_g || dish.total_grams,
        per_100g_kcal: dish.per_100g_kcal,
        per_100g_protein: dish.per_100g_protein,
        per_100g_carb: dish.per_100g_carb,
        per_100g_fat: dish.per_100g_fat,
      })
    );
    setAddModalOpen(false);
  };

  const handleLogUserMeal = (meal: UserMealRecord) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    let updated = dayMeals;
    for (const ing of meal.ingredients) {
      updated = addMealItemLocal({
        dateStr: selectedDate,
        slot: activeSlot,
        foodId: ing.food_id,
        name: ing.food_name,
        grams: ing.grams,
        per_100g_kcal: ing.per_100g_kcal,
        per_100g_protein: ing.per_100g_protein,
        per_100g_carb: ing.per_100g_carb,
        per_100g_fat: ing.per_100g_fat,
      });
    }
    setDayMeals(updated);
    setAddModalOpen(false);
  };

  const handleCopyYesterday = () => {
    const yesterday = shiftDateStr(selectedDate, -1);
    const copied = copyMealsBetweenDatesLocal(yesterday, selectedDate);
    if (copied === 0) {
      Alert.alert('Nothing to copy', 'No meals were logged yesterday.');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setDayMeals(getDayMealsLocal(selectedDate));
    Alert.alert('Copied', `Copied ${copied} item(s) from ${formatReadableDate(yesterday)}.`);
  };

  const handleSaveSlotAsMeal = () => {
    if (activeSlotData.items.length === 0) {
      Alert.alert('Empty Slot', `Log at least one food in ${SLOT_LABELS[slotIndex]} first.`);
      return;
    }
    const mealName = `${SLOT_LABELS[slotIndex]} (${activeSlotData.items[0].name.split(',')[0]})`;
    saveUserMealLocal({
      name: mealName,
      items: activeSlotData.items.map((it) => ({
        food_id: it.food_id,
        name: it.name,
        grams: it.grams,
        per_100g_kcal: it.per_100g_kcal,
        per_100g_protein: it.per_100g_protein,
        per_100g_carb: it.per_100g_carb,
        per_100g_fat: it.per_100g_fat,
      })),
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setFoodsVersion((v) => v + 1);
    Alert.alert('Saved to My Meals', `"${mealName}" is now reusable in Add Meal → My Meals.`);
  };

  const handleBarcodeLookup = (codeOverride?: string) => {
    Haptics.selectionAsync().catch(() => {});
    const target = codeOverride ?? barcodeInput;
    const found = lookupBarcodeLocal(target);
    if (found) {
      setBarcodeResult(found);
      setBarcodeError(null);
    } else {
      setBarcodeResult(null);
      setBarcodeError(`No food found for barcode "${target.trim()}".`);
    }
  };

  const handleOpenScanner = async () => {
    if (!cameraPermission?.granted) {
      const res = await requestCameraPermission();
      if (!res.granted) {
        Alert.alert('Camera Permission Needed', 'Allow camera access to scan food barcodes.');
        return;
      }
    }
    setScannedLock(false);
    setTorchOn(false);
    setScannerOpen(true);
  };

  const handleBarcodeScanned = (result: { data: string }) => {
    if (scannedLock) return;
    setScannedLock(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setBarcodeInput(result.data);
    setScannerOpen(false);
    handleBarcodeLookup(result.data);
  };

  const handlePickSnapPhoto = async (useCamera: boolean) => {
    try {
      const perm = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Allow camera or photo library access to snap a meal.');
        return;
      }
      const picked = useCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });

      if (picked.canceled || !picked.assets?.[0]?.uri) return;

      const manipulated = await ImageManipulator.manipulateAsync(
        picked.assets[0].uri,
        [{ resize: { width: 1024 } }],
        { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG }
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setSnapPhotoUri(manipulated.uri);
      // The app is fully offline and has no vision model, so a photo cannot be analysed here.
      // Keep it as a visual reference and ask the user to describe the meal.
      setCandidates([]);
      Alert.alert(
        'Describe your meal',
        "Photo recognition isn't available offline. Your photo is shown for reference. Type what's on the plate (e.g. \"150g rice, 200g chicken\") and tap Analyze."
      );
    } catch {
      Alert.alert('Photo Error', 'Could not capture or process that image.');
    }
  };

  const handleAnalyzeSnap = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (!snapText.trim()) {
      Alert.alert('Describe your meal', 'Type what you ate, e.g. "150g rice, 200g chicken breast".');
      return;
    }
    const { candidates: found, unmatched } = analyzeMealTextOffline(snapText);
    setCandidates(found);
    if (unmatched.length > 0) {
      Alert.alert(
        found.length > 0 ? 'Some items not found' : 'No matches found',
        `Couldn't find: ${unmatched.join(', ')}.\nUse Search or the Custom Food builder to log ${unmatched.length > 1 ? 'them' : 'it'}.`
      );
    }
  };

  const unconfirmedCount = candidates.filter((c) => c.confidence < 0.7 && !c.confirmed).length;

  const handleCommitSnap = () => {
    if (candidates.length === 0 || unconfirmedCount > 0) return;
    let updated = dayMeals;
    for (const c of candidates) {
      updated = addMealItemLocal({
        dateStr: selectedDate,
        slot: activeSlot,
        foodId: c.food.id,
        name: c.food.name,
        grams: c.grams,
        per_100g_kcal: c.food.per_100g_kcal,
        per_100g_protein: c.food.per_100g_protein,
        per_100g_carb: c.food.per_100g_carb,
        per_100g_fat: c.food.per_100g_fat,
      });
    }
    setDayMeals(updated);
    setCandidates([]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setSubTabIndex(0);
  };

  const activeSlotData = dayMeals.slots[activeSlot];

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
      {/* Top Sub-Navigation Segmented Control */}
      <View style={styles.topSegmentWrap}>
        <NativeSegmentedControl
          values={SUB_TABS}
          selectedIndex={subTabIndex}
          onChange={(e) => {
            Haptics.selectionAsync().catch(() => {});
            setSubTabIndex(e.nativeEvent.selectedSegmentIndex);
          }}
        />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Date Switcher */}
        <View style={styles.dateCard}>
          <Pressable
            onPress={() => setSelectedDate((d) => shiftDateStr(d, -1))}
            style={styles.dateIconBtn}
          >
            <Ionicons name="chevron-back" size={18} color={colors.slate.secondary} />
          </Pressable>
          <View style={styles.datePill}>
            <Ionicons name="calendar-outline" size={14} color={colors.brand.indigo} />
            <Text style={styles.dateText}>{formatReadableDate(selectedDate)}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Pressable
              onPress={() => setSelectedDate((d) => shiftDateStr(d, 1))}
              style={styles.dateIconBtn}
            >
              <Ionicons name="chevron-forward" size={18} color={colors.slate.secondary} />
            </Pressable>
            <Pressable
              onPress={() => setSelectedDate(getTodayDateStr())}
              style={styles.todayBtn}
            >
              <Text style={styles.todayBtnText}>Today</Text>
            </Pressable>
          </View>
        </View>

        {/* ── SUB-TAB 0: FOOD DIARY (M3) ── */}
        {subTabIndex === 0 && (
          <>
            {/* Daily Totals Card */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.kicker}>DAILY NUTRITION</Text>
                  <Text style={styles.bigKcal}>
                    {dayMeals.dayTotals.kcal}{' '}
                    <Text style={styles.kcalTarget}>/ {targets.kcal} kcal</Text>
                  </Text>
                </View>
                <Pressable
                  onPress={() => setAddModalOpen(true)}
                  style={styles.primaryPill}
                >
                  <Ionicons name="add" size={15} color={colors.surface} />
                  <Text style={styles.primaryPillText}>Add Meal</Text>
                </Pressable>
              </View>
              <View style={styles.macroTotalsRow}>
                <Text style={styles.macroPill}>P: {dayMeals.dayTotals.protein_g} / {targets.protein_g}g</Text>
                <Text style={styles.macroPill}>C: {dayMeals.dayTotals.carb_g} / {targets.carb_g}g</Text>
                <Text style={styles.macroPill}>F: {dayMeals.dayTotals.fat_g} / {targets.fat_g}g</Text>
              </View>
            </View>

            {/* Slot Segmented Control */}
            <NativeSegmentedControl
              values={SLOT_LABELS}
              selectedIndex={slotIndex}
              onChange={(e) => {
                Haptics.selectionAsync().catch(() => {});
                setSlotIndex(e.nativeEvent.selectedSegmentIndex);
              }}
            />

            {/* Active Slot Items (Swipeable Delete + Steppers) */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>
                  {SLOT_LABELS[slotIndex]} ({activeSlotData.totals.kcal} kcal)
                </Text>
                <View style={styles.rowGap}>
                  <Pressable onPress={handleCopyYesterday} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>Copy Yday</Text>
                  </Pressable>
                  <Pressable onPress={handleSaveSlotAsMeal} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>Save Meal</Text>
                  </Pressable>
                  <Pressable onPress={() => setAddModalOpen(true)} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>+ Add</Text>
                  </Pressable>
                </View>
              </View>

              {activeSlotData.items.length === 0 ? (
                <Text style={styles.emptyText}>
                  No foods logged in {SLOT_LABELS[slotIndex]}. Tap "+ Add" or swipe to manage items.
                </Text>
              ) : (
                <View style={{ gap: 8 }}>
                  {activeSlotData.items.map((item) => (
                    <SwipeableMealRow
                      key={item.id}
                      item={item}
                      onDecrement={() => handleUpdateGrams(item.id, item.grams - 10)}
                      onIncrement={() => handleUpdateGrams(item.id, item.grams + 10)}
                      onDelete={() => handleDeleteItem(item.id)}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        )}

        {/* ── SUB-TAB 1: FOOD SEARCH & BARCODE (M2) ── */}
        {subTabIndex === 1 && (
          <>
            <View style={styles.card}>
              <Text style={styles.kicker}>BARCODE LOOKUP & CAMERA SCAN</Text>
              <Text style={styles.subHint}>
                Scan a product barcode with your camera or test sample codes: 011110000001, 011110000003.
              </Text>
              <View style={styles.rowGap}>
                <TextInput
                  value={barcodeInput}
                  onChangeText={setBarcodeInput}
                  keyboardType="number-pad"
                  placeholder="Enter barcode..."
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable onPress={() => handleBarcodeLookup()} style={styles.primaryPill}>
                  <Text style={styles.primaryPillText}>Lookup</Text>
                </Pressable>
                <Pressable onPress={handleOpenScanner} style={styles.scanPill}>
                  <Ionicons name="barcode-outline" size={16} color={colors.surface} />
                  <Text style={styles.primaryPillText}>Scan</Text>
                </Pressable>
              </View>
              {barcodeResult && (
                <View style={styles.resultBox}>
                  <Text style={styles.resultTitle}>{barcodeResult.name}</Text>
                  <Text style={styles.resultMeta}>
                    {barcodeResult.per_100g_kcal} kcal / 100g · {barcodeResult.per_100g_protein}p /{' '}
                    {barcodeResult.per_100g_carb}c / {barcodeResult.per_100g_fat}f
                  </Text>
                  <Pressable onPress={() => handleQuickAddFood(barcodeResult)} style={styles.smallAddBtn}>
                    <Text style={styles.smallAddBtnText}>Add to {SLOT_LABELS[slotIndex]}</Text>
                  </Pressable>
                </View>
              )}
              {barcodeError && (
                <View style={{ gap: 8 }}>
                  <Text style={styles.errorText}>{barcodeError}</Text>
                  {barcodeInput.replace(/\D/g, '').length > 0 && (
                    <Pressable
                      onPress={() => {
                        setPendingBarcode(barcodeInput.replace(/\D/g, ''));
                        setAddModeIndex(1);
                        setAddModalOpen(true);
                      }}
                      style={styles.smallAddBtn}
                    >
                      <Text style={styles.smallAddBtnText}>Add this product manually</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.kicker}>FOOD DATABASE · WORKS OFFLINE</Text>
              <Text style={styles.subHint}>Hold one of your own foods to delete it. Add new ones with “Add Meal” → Custom.</Text>
              <TextInput
                value={m2Query}
                onChangeText={setM2Query}
                placeholder="Search foods (e.g. chicken, oats, egg)..."
                clearButtonMode="while-editing"
                style={styles.input}
              />
              <View style={{ gap: 8 }}>
                {m2SearchResults.map((f) => (
                  <Pressable
                    key={f.id}
                    onPress={() => handleQuickAddFood(f)}
                    onLongPress={
                      f.source === 'custom'
                        ? () =>
                            Alert.alert('Delete food?', `Remove "${f.name}" from your foods? Past diary entries are kept.`, [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Delete',
                                style: 'destructive',
                                onPress: () => {
                                  deleteCustomFoodLocal(f.id);
                                  setFoodsVersion((v) => v + 1);
                                },
                              },
                            ])
                        : undefined
                    }
                    style={styles.foodRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.foodName}>{f.name}</Text>
                      <Text style={styles.foodMeta}>
                        {f.brand} · {f.per_100g_kcal} kcal / 100g · {f.per_100g_protein}g P
                      </Text>
                    </View>
                    <Ionicons name="add-circle" size={24} color={colors.brand.indigo} />
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        )}

        {/* ── SUB-TAB 2: MEAL SNAP (text-matched, offline) (M4) ── */}
        {subTabIndex === 2 && (
          <View style={styles.card}>
            <Text style={styles.kicker}>MEAL SNAP · 0.7 CONFIDENCE GATE</Text>
            <Text style={styles.subHint}>
              Describe your meal and PulseLife matches it to the local food database (photos are kept for reference only; there is no photo recognition offline). Items without a gram weight need your confirmation.
            </Text>
            <View style={styles.rowGap}>
              <Pressable onPress={() => handlePickSnapPhoto(true)} style={[styles.scanPill, { flex: 1, justifyContent: 'center', paddingVertical: 10 }]}>
                <Ionicons name="camera-outline" size={16} color={colors.surface} />
                <Text style={styles.primaryPillText}>Take Photo</Text>
              </Pressable>
              <Pressable onPress={() => handlePickSnapPhoto(false)} style={[styles.secondaryPill, { flex: 1, alignItems: 'center', paddingVertical: 10, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}>
                <Ionicons name="images-outline" size={16} color={colors.slate.primary} />
                <Text style={styles.secondaryPillText}>Pick Photo</Text>
              </Pressable>
            </View>
            {snapPhotoUri && (
              <View style={styles.snapPreviewWrap}>
                <Image source={{ uri: snapPhotoUri }} style={styles.snapPreviewImg} resizeMode="cover" />
                <Pressable onPress={() => setSnapPhotoUri(null)} style={styles.snapClearBtn}>
                  <Ionicons name="close-circle" size={22} color={colors.surface} />
                </Pressable>
              </View>
            )}
            <TextInput
              value={snapText}
              onChangeText={setSnapText}
              placeholder="e.g. 200g chicken breast, jasmine rice"
              style={styles.input}
            />
            <Pressable onPress={handleAnalyzeSnap} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Analyze Meal Items</Text>
            </Pressable>

            {candidates.length > 0 && (
              <View style={{ gap: 12, marginTop: 8 }}>
                {candidates.map((c) => {
                  const macros = itemMacros(c.grams, c.food);
                  const needsConfirm = c.confidence < 0.7 && !c.confirmed;
                  return (
                    <View
                      key={c.id}
                      style={[styles.candidateCard, needsConfirm && styles.candidateWarn]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={styles.foodName}>{c.food.name}</Text>
                        <Text style={styles.confBadge}>
                          conf {c.confidence.toFixed(2)}
                        </Text>
                      </View>
                      <Text style={styles.foodMeta}>
                        {c.grams}g → {macros.kcal} kcal · {macros.protein_g}p / {macros.carb_g}c / {macros.fat_g}f
                      </Text>
                      <Slider
                        minimumValue={20}
                        maximumValue={400}
                        step={10}
                        value={c.grams}
                        minimumTrackTintColor={colors.brand.indigo}
                        onValueChange={(val) => {
                          Haptics.selectionAsync().catch(() => {});
                          setCandidates((prev) =>
                            prev.map((p) => (p.id === c.id ? { ...p, grams: val } : p))
                          );
                        }}
                      />
                      {c.confidence < 0.7 && (
                        <View style={styles.rowBetween}>
                          <Text style={styles.warnText}>Confirm low-confidence portion</Text>
                          <Switch
                            value={c.confirmed}
                            onValueChange={(v) => {
                              Haptics.selectionAsync().catch(() => {});
                              setCandidates((prev) =>
                                prev.map((p) => (p.id === c.id ? { ...p, confirmed: v } : p))
                              );
                            }}
                          />
                        </View>
                      )}
                    </View>
                  );
                })}

                <Pressable
                  onPress={handleCommitSnap}
                  disabled={unconfirmedCount > 0}
                  style={[styles.primaryBtn, unconfirmedCount > 0 && { opacity: 0.45 }]}
                >
                  <Text style={styles.primaryBtnText}>
                    {unconfirmedCount > 0
                      ? `Confirm ${unconfirmedCount} Low-Confidence Item(s)`
                      : `Commit ${candidates.length} Item(s) to ${SLOT_LABELS[slotIndex]}`}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Add Meal Modal (pageSheet) */}
      <Modal
        visible={addModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setAddModalOpen(false);
          setPendingBarcode(null);
        }}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add to {SLOT_LABELS[slotIndex]}</Text>
            <Pressable
              onPress={() => {
                setAddModalOpen(false);
                setPendingBarcode(null);
              }}
            >
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>

          <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
            <NativeSegmentedControl
              values={['Search Foods', 'Custom Food']}
              selectedIndex={addModeIndex}
              onChange={(e) => setAddModeIndex(e.nativeEvent.selectedSegmentIndex)}
            />
          </View>

          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            {addModeIndex === 0 ? (
              <>
                <NativeSegmentedControl
                  values={['Search', 'Recent', 'Favs', 'My Meals', 'Dishes']}
                  selectedIndex={libraryTabIndex}
                  onChange={(e) => setLibraryTabIndex(e.nativeEvent.selectedSegmentIndex)}
                />

                {(libraryTabIndex === 0 || libraryTabIndex === 4) && (
                  <TextInput
                    value={modalQuery}
                    onChangeText={setModalQuery}
                    placeholder={
                      libraryTabIndex === 4
                        ? 'Search 200+ dishes (e.g. Dal, Chicken Biryani)...'
                        : 'Search foods, Hindi aliases (roti, dal, dahi)...'
                    }
                    style={styles.input}
                  />
                )}

                {libraryTabIndex === 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {QUICK_CATEGORIES.map((cat) => (
                      <Pressable
                        key={cat}
                        onPress={() => setCategoryFilter(cat)}
                        style={[
                          styles.secondaryPill,
                          categoryFilter === cat && { backgroundColor: colors.brand.indigo },
                        ]}
                      >
                        <Text
                          style={[
                            styles.secondaryPillText,
                            categoryFilter === cat && { color: colors.surface },
                          ]}
                        >
                          {cat}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}

                {libraryTabIndex === 3 && (
                  <View style={{ maxHeight: 260 }}>
                    <ScrollView nestedScrollEnabled>
                      {userMeals.length === 0 ? (
                        <Text style={styles.emptyText}>No saved meals yet. Tap "Save Meal" on any diary slot.</Text>
                      ) : (
                        userMeals.map((m) => (
                          <View key={m.id} style={styles.foodRow}>
                            <Pressable onPress={() => handleLogUserMeal(m)} style={{ flex: 1 }}>
                              <Text style={styles.foodName}>{m.name}</Text>
                              <Text style={styles.foodMeta}>
                                {Math.round((m.per_100g_kcal * m.total_grams) / 100)} kcal · {m.ingredients.length} ingredients (tap to log)
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => {
                                deleteUserMealLocal(m.id);
                                setFoodsVersion((v) => v + 1);
                              }}
                              style={{ padding: 4 }}
                            >
                              <Ionicons name="trash-outline" size={18} color={colors.accent.coral} />
                            </Pressable>
                          </View>
                        ))
                      )}
                    </ScrollView>
                  </View>
                )}

                {libraryTabIndex === 4 && (
                  <View style={{ maxHeight: 260 }}>
                    <ScrollView nestedScrollEnabled>
                      {dishItems.map((d) => (
                        <Pressable key={d.id} onPress={() => handleLogDish(d)} style={styles.foodRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.foodName}>
                              {d.name} · ESTIMATE
                            </Text>
                            <Text style={styles.foodMeta}>
                              {Math.round((d.per_100g_kcal * d.serving_g) / 100)} kcal / {d.serving_g}g · {d.ingredients.map((i) => `${i.grams}g ${i.food_name.split(',')[0]}`).join(', ')}
                            </Text>
                          </View>
                          <Ionicons name="add-circle" size={22} color={colors.brand.indigo} />
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {(libraryTabIndex === 0 || libraryTabIndex === 1 || libraryTabIndex === 2) && (
                  <>
                    <View style={{ maxHeight: 200 }}>
                      <ScrollView nestedScrollEnabled>
                        {(libraryTabIndex === 0
                          ? modalSearchResults
                          : libraryTabIndex === 1
                            ? recentFoods
                            : favoriteFoods
                        ).map((f) => (
                          <View
                            key={f.id}
                            style={[
                              styles.foodRow,
                              modalSelectedFood?.id === f.id && styles.foodRowSelected,
                            ]}
                          >
                            <Pressable
                              onPress={() => {
                                setModalSelectedFood(f);
                                setModalGramsStr(String(f.serving_g || 100));
                              }}
                              style={{ flex: 1 }}
                            >
                              <Text style={styles.foodName}>{f.name}</Text>
                              <Text style={styles.foodMeta}>
                                {f.per_100g_kcal} kcal/100g · {f.per_100g_protein}g P{f.has_override ? ' · edited' : ''}
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => {
                                toggleFavoriteFoodLocal(f.id);
                                setFoodsVersion((v) => v + 1);
                              }}
                              style={{ padding: 6 }}
                            >
                              <Ionicons
                                name={f.is_favorite ? 'star' : 'star-outline'}
                                size={18}
                                color={f.is_favorite ? '#F59E0B' : colors.slate.secondary}
                              />
                            </Pressable>
                            <Pressable onPress={() => handleQuickAddFood(f)} style={{ padding: 4 }}>
                              <Ionicons name="add-circle" size={22} color={colors.brand.indigo} />
                            </Pressable>
                          </View>
                        ))}
                      </ScrollView>
                    </View>

                    {modalSelectedFood && (
                      <View style={{ gap: 6 }}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.label}>Measure / Portion (grams)</Text>
                          <Pressable
                            onPress={() => {
                              setOverrideKcalStr(String(modalSelectedFood.per_100g_kcal));
                              setOverrideProtStr(String(modalSelectedFood.per_100g_protein));
                              setOverrideCarbStr(String(modalSelectedFood.per_100g_carb));
                              setOverrideFatStr(String(modalSelectedFood.per_100g_fat));
                              setOverrideModalOpen(true);
                            }}
                          >
                            <Text style={[styles.subHint, { color: colors.brand.indigo, fontWeight: '800' }]}>
                              Edit Macros
                            </Text>
                          </Pressable>
                        </View>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                          {selectedServings.map((srv) => (
                            <Pressable
                              key={srv.id}
                              onPress={() => setModalGramsStr(String(srv.grams))}
                              style={styles.secondaryPill}
                            >
                              <Text style={styles.secondaryPillText}>
                                {srv.label} ({srv.grams}g)
                              </Text>
                            </Pressable>
                          ))}
                          {[100, 150, 200].map((g) => (
                            <Pressable
                              key={g}
                              onPress={() => setModalGramsStr(String(g))}
                              style={styles.secondaryPill}
                            >
                              <Text style={styles.secondaryPillText}>{g}g</Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      </View>
                    )}

                    <TextInput
                      value={modalGramsStr}
                      onChangeText={setModalGramsStr}
                      keyboardType="decimal-pad"
                      style={styles.input}
                    />
                  </>
                )}
              </>
            ) : (
              <>
                <Text style={styles.label}>Food Name</Text>
                <TextInput
                  value={customName}
                  onChangeText={setCustomName}
                  placeholder="e.g. Homemade Protein Shake"
                  style={styles.input}
                />
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Grams</Text>
                    <TextInput value={customGramsStr} onChangeText={setCustomGramsStr} keyboardType="decimal-pad" style={styles.input} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>kcal / 100g</Text>
                    <TextInput value={customKcalStr} onChangeText={setCustomKcalStr} keyboardType="decimal-pad" style={styles.input} />
                  </View>
                </View>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Protein / 100g</Text>
                    <TextInput value={customProtStr} onChangeText={setCustomProtStr} keyboardType="decimal-pad" style={styles.input} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Carb / 100g</Text>
                    <TextInput value={customCarbStr} onChangeText={setCustomCarbStr} keyboardType="decimal-pad" style={styles.input} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Fat / 100g</Text>
                    <TextInput value={customFatStr} onChangeText={setCustomFatStr} keyboardType="decimal-pad" style={styles.input} />
                  </View>
                </View>
              </>
            )}

            <View style={styles.previewBox}>
              <Text style={styles.previewText}>
                Calculated Yield: {modalPreview.kcal} kcal · P {modalPreview.protein_g}g · C {modalPreview.carb_g}g · F {modalPreview.fat_g}g
              </Text>
            </View>

            <Pressable onPress={handleAddMealConfirm} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Confirm & Log Meal</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Local Macro Override Modal */}
      <Modal
        visible={overrideModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOverrideModalOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Override Macros (per 100g)</Text>
            <Pressable onPress={() => setOverrideModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <View style={{ padding: 16, gap: 12 }}>
            <Text style={styles.subHint}>{modalSelectedFood?.name}</Text>
            <Text style={styles.label}>kcal / 100g</Text>
            <TextInput value={overrideKcalStr} onChangeText={setOverrideKcalStr} keyboardType="decimal-pad" style={styles.input} />
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Protein</Text>
                <TextInput value={overrideProtStr} onChangeText={setOverrideProtStr} keyboardType="decimal-pad" style={styles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Carb</Text>
                <TextInput value={overrideCarbStr} onChangeText={setOverrideCarbStr} keyboardType="decimal-pad" style={styles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Fat</Text>
                <TextInput value={overrideFatStr} onChangeText={setOverrideFatStr} keyboardType="decimal-pad" style={styles.input} />
              </View>
            </View>
            <Pressable
              onPress={() => {
                if (!modalSelectedFood) return;
                const kcal = parseDecimal(overrideKcalStr);
                const protein = parseDecimal(overrideProtStr);
                const carb = parseDecimal(overrideCarbStr);
                const fat = parseDecimal(overrideFatStr);
                if (![kcal, protein, carb, fat].every((n) => Number.isFinite(n) && n >= 0)) {
                  Alert.alert('Invalid numbers', 'All macro values must be >= 0.');
                  return;
                }
                saveFoodOverrideLocal(modalSelectedFood.id, { kcal, protein, carb, fat });
                setModalSelectedFood({
                  ...modalSelectedFood,
                  per_100g_kcal: kcal,
                  per_100g_protein: protein,
                  per_100g_carb: carb,
                  per_100g_fat: fat,
                  has_override: true,
                });
                setFoodsVersion((v) => v + 1);
                setOverrideModalOpen(false);
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Save Local Override</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Barcode Camera Scanner Modal */}
      <Modal
        visible={scannerOpen}
        animationType="slide"
        onRequestClose={() => setScannerOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            enableTorch={torchOn}
            barcodeScannerSettings={{
              barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'],
            }}
            onBarcodeScanned={handleBarcodeScanned}
          />
          <SafeAreaView style={styles.scannerOverlay} pointerEvents="box-none">
            <View style={styles.scannerTopBar}>
              <Pressable onPress={() => setTorchOn((t) => !t)} style={styles.scannerBtn}>
                <Ionicons name={torchOn ? 'flash' : 'flash-outline'} size={20} color="#fff" />
                <Text style={styles.scannerBtnText}>{torchOn ? 'Torch On' : 'Torch'}</Text>
              </Pressable>
              <Pressable onPress={() => setScannerOpen(false)} style={styles.scannerBtn}>
                <Ionicons name="close" size={20} color="#fff" />
                <Text style={styles.scannerBtnText}>Close</Text>
              </Pressable>
            </View>
            <View style={styles.scannerFrame} />
            <Text style={styles.scannerHint}>Point camera at a food barcode</Text>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function SwipeableMealRow({
  item,
  onDecrement,
  onIncrement,
  onDelete,
}: {
  item: LocalMealItem;
  onDecrement: () => void;
  onIncrement: () => void;
  onDelete: () => void;
}) {
  return (
    <Swipeable
      renderRightActions={() => (
        <Pressable onPress={onDelete} style={styles.deleteAction}>
          <Ionicons name="trash" size={18} color={colors.surface} />
          <Text style={styles.deleteActionText}>Delete</Text>
        </Pressable>
      )}
    >
      <View style={styles.mealRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.foodName}>{item.name}</Text>
          <Text style={styles.foodMeta}>
            {item.grams}g · {item.kcal} kcal · {item.protein_g}p / {item.carb_g}c / {item.fat_g}f
          </Text>
        </View>
        <View style={styles.stepperRow}>
          <Pressable onPress={onDecrement} style={styles.stepBtn}>
            <Text style={styles.stepBtnText}>-10g</Text>
          </Pressable>
          <Pressable onPress={onIncrement} style={styles.stepBtn}>
            <Text style={styles.stepBtnText}>+10g</Text>
          </Pressable>
        </View>
      </View>
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  topSegmentWrap: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6, backgroundColor: colors.canvas },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 32 },
  dateCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateText: { fontSize: 13, fontWeight: '800', color: colors.slate.primary },
  todayBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.macro.caloriesBg },
  todayBtnText: { fontSize: 11, fontWeight: '800', color: colors.brand.indigo },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowGap: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  kicker: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo, letterSpacing: 0.6 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: colors.slate.primary },
  bigKcal: { fontSize: 22, fontWeight: '800', color: colors.slate.primary },
  kcalTarget: { fontSize: 13, fontWeight: '700', color: colors.slate.secondary },
  macroTotalsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  macroPill: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.slate.primary,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  primaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.brand.indigo,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  primaryPillText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  scanPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.slate.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  snapPreviewWrap: { position: 'relative', borderRadius: 14, overflow: 'hidden', height: 180 },
  snapPreviewImg: { width: '100%', height: '100%' },
  snapClearBtn: { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(15,23,42,0.65)', borderRadius: 16, padding: 2 },
  scannerOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
  },
  scannerTopBar: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  scannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
  },
  scannerBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  scannerFrame: {
    width: 260,
    height: 150,
    borderWidth: 2,
    borderColor: '#38BDF8',
    borderRadius: 16,
    backgroundColor: 'transparent',
  },
  scannerHint: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    marginBottom: 24,
  },
  secondaryPill: { backgroundColor: colors.surfaceSubtle, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  secondaryPillText: { color: colors.slate.primary, fontSize: 12, fontWeight: '700' },
  emptyText: { fontSize: 12, color: colors.slate.secondary, fontStyle: 'italic' },
  mealRow: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deleteAction: {
    backgroundColor: colors.accent.coral,
    justifyContent: 'center',
    alignItems: 'center',
    width: 76,
    borderRadius: 14,
    marginLeft: 8,
  },
  deleteActionText: { color: colors.surface, fontSize: 11, fontWeight: '800', marginTop: 2 },
  stepperRow: { flexDirection: 'row', gap: 6 },
  stepBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stepBtnText: { fontSize: 11, fontWeight: '800', color: colors.slate.primary },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    fontWeight: '600',
    color: colors.slate.primary,
  },
  label: { fontSize: 12, fontWeight: '700', color: colors.slate.secondary },
  subHint: { fontSize: 11, color: colors.slate.secondary },
  foodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    marginBottom: 6,
  },
  foodRowSelected: { borderWidth: 1.5, borderColor: colors.brand.indigo, backgroundColor: colors.macro.caloriesBg },
  foodName: { fontSize: 13, fontWeight: '700', color: colors.slate.primary },
  foodMeta: { fontSize: 11, fontWeight: '600', color: colors.slate.secondary, marginTop: 2 },
  resultBox: { backgroundColor: colors.accent.mint, borderRadius: 14, padding: 12, gap: 6 },
  resultTitle: { fontSize: 14, fontWeight: '800', color: colors.slate.primary },
  resultMeta: { fontSize: 12, fontWeight: '600', color: colors.slate.primary },
  smallAddBtn: { backgroundColor: colors.brand.indigo, paddingVertical: 8, borderRadius: 10, alignItems: 'center', marginTop: 4 },
  smallAddBtnText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  errorText: { fontSize: 12, fontWeight: '700', color: colors.accent.coral },
  primaryBtn: { backgroundColor: colors.brand.indigo, borderRadius: radii.button, paddingVertical: 13, alignItems: 'center' },
  primaryBtnText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
  candidateCard: { backgroundColor: colors.surfaceSubtle, borderRadius: 14, padding: 12, gap: 6 },
  candidateWarn: { borderWidth: 1.5, borderColor: colors.macro.protein, backgroundColor: colors.accent.yellow },
  confBadge: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo },
  warnText: { fontSize: 11, fontWeight: '700', color: colors.macro.protein },
  modalContainer: { flex: 1, backgroundColor: colors.surface },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.slate.primary },
  previewBox: { backgroundColor: colors.macro.caloriesBg, borderRadius: 12, padding: 12 },
  previewText: { fontSize: 12, fontWeight: '800', color: colors.brand.indigo },
});
