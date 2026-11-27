import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import SegmentedControl from '@react-native-segmented-control/segmented-control';
import Slider from '@react-native-community/slider';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

const NativeSegmentedControl = SegmentedControl as unknown as React.ComponentType<{
  values: string[];
  selectedIndex: number;
  onChange: (event: { nativeEvent: { selectedSegmentIndex: number } }) => void;
}>;
import { colors, radii } from '@pulselife/ui-tokens';
import { itemMacros, macroSplit, mifflinStJeor, targetKcal, tdee } from '@pulselife/domain';
import { formatReadableDate, getTodayDateStr, shiftDateStr } from '../../lib/date';
import { useProfile } from '../../lib/profile-context';
import {
  addMealItemLocal,
  analyzeMealTextOffline,
  deleteMealItemLocal,
  getDayMealsLocal,
  LocalDayMeals,
  LocalFood,
  LocalMealItem,
  lookupBarcodeLocal,
  MealSlot,
  OfflineSnapCandidate,
  searchFoodsLocal,
  updateMealItemGramsLocal,
} from '../../lib/sqlite';

const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
const SLOT_LABELS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];
const SUB_TABS = ['Food Diary', 'Search & Barcode', 'AI Meal Snap'];

export default function NutritionScreen() {
  const { profile } = useProfile();
  const [subTabIndex, setSubTabIndex] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateStr());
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
    const w = profile?.weightKg ?? 78;
    const h = profile?.heightCm ?? 175;
    const a = profile?.age ?? 26;
    const s = profile?.sex ?? 'male';
    const g = profile?.goal ?? 'lose';
    const act = profile?.activityFactor ?? 1.55;
    const bmr = mifflinStJeor(w, h, a, s);
    const td = tdee(bmr, act);
    const kcal = targetKcal(td, g, bmr, s);
    const macros = macroSplit(kcal, w, g);
    return macros;
  }, [profile]);

  // ── Add Meal Modal State (M3) ──
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModeIndex, setAddModeIndex] = useState(0); // 0=Search, 1=Custom
  const [modalQuery, setModalQuery] = useState('');
  const [modalSelectedFood, setModalSelectedFood] = useState<LocalFood | null>(() => searchFoodsLocal('')[0] ?? null);
  const [modalGramsStr, setModalGramsStr] = useState('140');
  const [customName, setCustomName] = useState('');
  const [customGramsStr, setCustomGramsStr] = useState('100');
  const [customKcalStr, setCustomKcalStr] = useState('165');
  const [customProtStr, setCustomProtStr] = useState('31');
  const [customCarbStr, setCustomCarbStr] = useState('0');
  const [customFatStr, setCustomFatStr] = useState('3.6');

  // ── M2 Search & Barcode State ──
  const [m2Query, setM2Query] = useState('chicken');
  const [barcodeInput, setBarcodeInput] = useState('011110000001');
  const [barcodeResult, setBarcodeResult] = useState<LocalFood | null>(null);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);

  // ── M4 AI Meal Snap State ──
  const [snapText, setSnapText] = useState('200g chicken breast, jasmine rice');
  const [candidates, setCandidates] = useState<OfflineSnapCandidate[]>([]);

  const modalSearchResults = useMemo(() => searchFoodsLocal(modalQuery), [modalQuery]);
  const m2SearchResults = useMemo(() => searchFoodsLocal(m2Query), [m2Query]);

  const modalPreview = useMemo(() => {
    const g = Math.max(1, Number(modalGramsStr) || 100);
    if (addModeIndex === 0 && modalSelectedFood) {
      return itemMacros(g, modalSelectedFood);
    }
    return itemMacros(Math.max(1, Number(customGramsStr) || 100), {
      per_100g_kcal: Number(customKcalStr) || 0,
      per_100g_protein: Number(customProtStr) || 0,
      per_100g_carb: Number(customCarbStr) || 0,
      per_100g_fat: Number(customFatStr) || 0,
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
      const g = Math.max(1, Number(modalGramsStr) || 100);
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
      setDayMeals(
        addMealItemLocal({
          dateStr: selectedDate,
          slot: activeSlot,
          name: customName.trim(),
          grams: Math.max(1, Number(customGramsStr) || 100),
          per_100g_kcal: Number(customKcalStr) || 0,
          per_100g_protein: Number(customProtStr) || 0,
          per_100g_carb: Number(customCarbStr) || 0,
          per_100g_fat: Number(customFatStr) || 0,
        })
      );
      setCustomName('');
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setAddModalOpen(false);
  };

  const handleQuickAddFood = (food: LocalFood) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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

  const handleBarcodeLookup = () => {
    Haptics.selectionAsync().catch(() => {});
    const found = lookupBarcodeLocal(barcodeInput);
    if (found) {
      setBarcodeResult(found);
      setBarcodeError(null);
    } else {
      setBarcodeResult(null);
      setBarcodeError(`No food found for barcode "${barcodeInput.trim()}".`);
    }
  };

  const handleAnalyzeSnap = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const res = analyzeMealTextOffline(snapText);
    setCandidates(res);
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
    <SafeAreaView style={styles.safeArea}>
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
                <Pressable onPress={() => setAddModalOpen(true)} style={styles.secondaryPill}>
                  <Text style={styles.secondaryPillText}>+ Add</Text>
                </Pressable>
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
              <Text style={styles.kicker}>BARCODE LOOKUP (MANUAL)</Text>
              <Text style={styles.subHint}>
                Sample barcodes: 011110000001 (Chicken), 011110000003 (Salmon). Live camera scan arrives in Phase 4.
              </Text>
              <View style={styles.rowGap}>
                <TextInput
                  value={barcodeInput}
                  onChangeText={setBarcodeInput}
                  keyboardType="number-pad"
                  placeholder="Enter barcode..."
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable onPress={handleBarcodeLookup} style={styles.primaryPill}>
                  <Text style={styles.primaryPillText}>Lookup</Text>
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
              {barcodeError && <Text style={styles.errorText}>{barcodeError}</Text>}
            </View>

            <View style={styles.card}>
              <Text style={styles.kicker}>USDA & OFF FOOD DATABASE</Text>
              <TextInput
                value={m2Query}
                onChangeText={setM2Query}
                placeholder="Search foods (e.g. chicken, oats, egg)..."
                clearButtonMode="while-editing"
                style={styles.input}
              />
              <View style={{ gap: 8 }}>
                {m2SearchResults.map((f) => (
                  <Pressable key={f.id} onPress={() => handleQuickAddFood(f)} style={styles.foodRow}>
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

        {/* ── SUB-TAB 2: AI MEAL SNAP TEXT & SLIDERS (M4) ── */}
        {subTabIndex === 2 && (
          <View style={styles.card}>
            <Text style={styles.kicker}>MEAL SNAP PARSER & 0.7 CONFIDENCE GATE</Text>
            <Text style={styles.subHint}>
              Describe your meal. Items without explicit gram weights trigger the &lt;0.7 confidence gate.
            </Text>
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
        onRequestClose={() => setAddModalOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add to {SLOT_LABELS[slotIndex]}</Text>
            <Pressable onPress={() => setAddModalOpen(false)}>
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
                <TextInput
                  value={modalQuery}
                  onChangeText={setModalQuery}
                  placeholder="Search foods..."
                  style={styles.input}
                />
                <View style={{ maxHeight: 200 }}>
                  <ScrollView nestedScrollEnabled>
                    {modalSearchResults.slice(0, 10).map((f) => (
                      <Pressable
                        key={f.id}
                        onPress={() => setModalSelectedFood(f)}
                        style={[
                          styles.foodRow,
                          modalSelectedFood?.id === f.id && styles.foodRowSelected,
                        ]}
                      >
                        <Text style={styles.foodName}>{f.name}</Text>
                        <Text style={styles.foodMeta}>{f.per_100g_kcal} kcal/100g</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
                <Text style={styles.label}>Portion (grams)</Text>
                <TextInput
                  value={modalGramsStr}
                  onChangeText={setModalGramsStr}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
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
