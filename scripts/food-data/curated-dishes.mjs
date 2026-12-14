import { INDIAN_DISHES } from './indian-dishes.mjs';

/**
 * Explicit, ingredient-referenced curated dishes for Food Library v2.
 * Every ingredient MUST reference an exact USDA fdcId (or ind_* ID from indian-foods.mjs).
 * Every dish has >= 3 ingredients, a stated cooked_yield_g, and a plausibility range.
 */
const BASE_DISHES = [
  {
    id: 'dish_spiced_chickpea_curry_rice',
    name: 'Spiced Chickpea Curry & Basmati Rice',
    pack_id: 'south_asian',
    category: 'legume_rice',
    aliases: 'chole chawal chickpea curry rice',
    cooked_yield_g: 400,
    plausibility: { minKcal: 360, maxKcal: 620 },
    ingredients: [
      { fdcId: '173757', grams: 160 }, // Chickpeas, cooked, boiled, without salt
      { fdcId: '168930', grams: 180 }, // Rice, white, medium-grain, cooked
      { fdcId: '170457', grams: 60 },  // Tomatoes, red, ripe, raw
      { fdcId: '170000', grams: 30 },  // Onions, raw
      { fdcId: '171314', grams: 5, allowDenyList: true }, // Clarified butter (ghee)
    ],
  },
  {
    id: 'dish_curd_rice_bowl',
    name: 'Curd Rice Bowl',
    pack_id: 'south_asian',
    category: 'rice_bowl',
    aliases: 'dahi chawal curd rice',
    cooked_yield_g: 340,
    plausibility: { minKcal: 260, maxKcal: 460 },
    ingredients: [
      { fdcId: '168930', grams: 180 }, // Rice, white, cooked
      { fdcId: '171284', grams: 120 }, // Yogurt, plain, whole milk
      { fdcId: '168409', grams: 50 },  // Cucumber, with peel, raw
      { fdcId: '171314', grams: 4, allowDenyList: true }, // Clarified butter (ghee)
    ],
  },
  {
    id: 'dish_palak_paneer',
    name: 'Paneer & Spinach (Palak Paneer)',
    pack_id: 'south_asian',
    category: 'paneer_gravy',
    aliases: 'palak paneer spinach cheese',
    cooked_yield_g: 270,
    plausibility: { minKcal: 260, maxKcal: 460 },
    ingredients: [
      { fdcId: '172223', grams: 100 }, // Cheese, fresh, queso fresco (closest SR Legacy fresh curd cheese)
      { fdcId: '168463', grams: 140 }, // Spinach, cooked, boiled, drained
      { fdcId: '170000', grams: 40 },  // Onions, raw
      { fdcId: '170457', grams: 40 },  // Tomatoes, red, ripe, raw
      { fdcId: '171314', grams: 6, allowDenyList: true }, // Ghee
    ],
  },
  {
    id: 'dish_egg_bhurji_roti',
    name: 'Egg Bhurji & Roti',
    pack_id: 'south_asian',
    category: 'egg_meal',
    aliases: 'anda bhurji egg scramble roti',
    cooked_yield_g: 250,
    plausibility: { minKcal: 280, maxKcal: 480 },
    ingredients: [
      { fdcId: '171287', grams: 100 }, // Egg, whole, raw (~2 eggs)
      { fdcId: '174081', grams: 70 },  // Whole wheat flatbread/tortilla (2 rotis)
      { fdcId: '170000', grams: 40 },  // Onions, raw
      { fdcId: '170457', grams: 40 },  // Tomatoes, raw
      { fdcId: '171314', grams: 5, allowDenyList: true }, // Ghee
    ],
  },
  {
    id: 'dish_dal_roti_plate',
    name: 'Dal & Roti Plate',
    pack_id: 'south_asian',
    category: 'dal_roti',
    aliases: 'dal roti chapati lentils',
    cooked_yield_g: 260,
    plausibility: { minKcal: 300, maxKcal: 500 },
    ingredients: [
      { fdcId: '172421', grams: 180 }, // Lentils, mature seeds, cooked
      { fdcId: '174081', grams: 70 },  // Whole wheat flatbread (2 rotis)
      { fdcId: '170000', grams: 25 },  // Onions, raw
      { fdcId: '171314', grams: 5, allowDenyList: true }, // Ghee
    ],
  },
  {
    id: 'dish_chicken_rice_bowl',
    name: 'Chicken & Rice Bowl',
    pack_id: 'us_western',
    category: 'protein_bowl',
    aliases: 'chicken breast rice broccoli',
    cooked_yield_g: 410,
    plausibility: { minKcal: 380, maxKcal: 620 },
    ingredients: [
      { fdcId: '171477', grams: 150 }, // Chicken breast, cooked, roasted
      { fdcId: '168930', grams: 180 }, // Rice, white, cooked
      { fdcId: '169967', grams: 80 },  // Broccoli, cooked
    ],
  },
  {
    id: 'dish_oatmeal_banana_pb',
    name: 'Oatmeal with Banana & Peanut Butter',
    pack_id: 'us_western',
    category: 'breakfast',
    aliases: 'oats porridge banana peanut butter',
    cooked_yield_g: 320,
    plausibility: { minKcal: 340, maxKcal: 540 },
    ingredients: [
      { fdcId: '173904', grams: 60 }, // Oats, dry
      { fdcId: '173944', grams: 100 }, // Banana, raw
      { fdcId: '172470', grams: 20 }, // Peanut butter, smooth
    ],
  },
  {
    id: 'dish_eggs_ww_toast',
    name: 'Scrambled Eggs & Whole Wheat Toast',
    pack_id: 'us_western',
    category: 'breakfast',
    aliases: 'eggs toast breakfast',
    cooked_yield_g: 185,
    plausibility: { minKcal: 300, maxKcal: 480 },
    ingredients: [
      { fdcId: '171287', grams: 120 }, // Eggs, whole
      { fdcId: '172688', grams: 60 },  // Whole-wheat bread
      { fdcId: '173430', grams: 8 },   // Butter, without salt
    ],
  },
  {
    id: 'dish_turkey_cheese_sandwich',
    name: 'Turkey & Cheese Sandwich',
    pack_id: 'us_western',
    category: 'sandwich',
    aliases: 'turkey cheddar sandwich',
    cooked_yield_g: 220,
    plausibility: { minKcal: 320, maxKcal: 520 },
    ingredients: [
      { fdcId: '171481', grams: 100 }, // Turkey, roasted
      { fdcId: '172688', grams: 70 },  // Whole-wheat bread
      { fdcId: '170899', grams: 30 },  // Cheddar cheese
      { fdcId: '170457', grams: 30 },  // Tomato
    ],
  },
  {
    id: 'dish_greek_yogurt_parfait',
    name: 'Greek Yogurt Berry Parfait',
    pack_id: 'us_western',
    category: 'snack',
    aliases: 'yogurt berries almonds',
    cooked_yield_g: 245,
    plausibility: { minKcal: 180, maxKcal: 340 },
    ingredients: [
      { fdcId: '170894', grams: 170 }, // Greek yogurt, nonfat
      { fdcId: '171711', grams: 60 },  // Blueberries, raw
      { fdcId: '170567', grams: 15 },  // Almonds
    ],
  },
  {
    id: 'dish_salmon_sweet_potato',
    name: 'Salmon, Sweet Potato & Asparagus',
    pack_id: 'us_western',
    category: 'protein_bowl',
    aliases: 'salmon sweet potato asparagus',
    cooked_yield_g: 400,
    plausibility: { minKcal: 380, maxKcal: 580 },
    ingredients: [
      { fdcId: '175168', grams: 160 }, // Salmon, Atlantic, cooked
      { fdcId: '168483', grams: 150 }, // Sweet potato, baked
      { fdcId: '168390', grams: 90 },  // Asparagus, cooked
    ],
  },
  {
    id: 'dish_tofu_broccoli_rice',
    name: 'Tofu & Broccoli Stir-Fry with Rice',
    pack_id: 'east_asian',
    category: 'protein_bowl',
    aliases: 'tofu broccoli rice stir fry',
    cooked_yield_g: 440,
    plausibility: { minKcal: 300, maxKcal: 480 },
    ingredients: [
      { fdcId: '172448', grams: 160 }, // Tofu, firm
      { fdcId: '169967', grams: 120 }, // Broccoli, cooked
      { fdcId: '168930', grams: 160 }, // Rice, white, cooked
    ],
  },
  {
    id: 'dish_salmon_rice_bowl',
    name: 'Salmon & Scallion Rice Bowl',
    pack_id: 'east_asian',
    category: 'protein_bowl',
    aliases: 'salmon rice scallion bowl',
    cooked_yield_g: 380,
    plausibility: { minKcal: 420, maxKcal: 650 },
    ingredients: [
      { fdcId: '175168', grams: 150 }, // Salmon, cooked
      { fdcId: '168930', grams: 180 }, // Rice, white, cooked
      { fdcId: '170005', grams: 20 },  // Scallions, raw
      { fdcId: '170150', grams: 5 },   // Sesame seeds
    ],
  },
  {
    id: 'dish_edamame_soba_bowl',
    name: 'Edamame & Soba Noodle Bowl',
    pack_id: 'east_asian',
    category: 'noodle_bowl',
    aliases: 'edamame soba noodles sesame',
    cooked_yield_g: 270,
    plausibility: { minKcal: 260, maxKcal: 420 },
    ingredients: [
      { fdcId: '168411', grams: 100 }, // Edamame, prepared
      { fdcId: '168907', grams: 160 }, // Soba noodles, cooked
      { fdcId: '170150', grams: 8 },   // Sesame seeds
    ],
  },
  {
    id: 'dish_duck_bokchoy_rice',
    name: 'Duck & Bok Choy Rice Plate',
    pack_id: 'east_asian',
    category: 'protein_bowl',
    aliases: 'duck bok choy rice',
    cooked_yield_g: 440,
    plausibility: { minKcal: 400, maxKcal: 620 },
    ingredients: [
      { fdcId: '172411', grams: 140 }, // Duck, roasted
      { fdcId: '170391', grams: 150 }, // Bok choy, cooked
      { fdcId: '168930', grams: 150 }, // Rice, white, cooked
    ],
  },
  {
    id: 'dish_greek_feta_salad',
    name: 'Greek Feta & Cucumber Salad',
    pack_id: 'mediterranean',
    category: 'salad',
    aliases: 'greek feta salad cucumber tomato',
    cooked_yield_g: 330,
    plausibility: { minKcal: 200, maxKcal: 380 },
    ingredients: [
      { fdcId: '170457', grams: 150 }, // Tomatoes, raw
      { fdcId: '168409', grams: 120 }, // Cucumber, raw
      { fdcId: '173420', grams: 50 },  // Feta cheese
      { fdcId: '171413', grams: 10, allowDenyList: true }, // Olive oil
    ],
  },
  {
    id: 'dish_lamb_couscous',
    name: 'Grilled Lamb & Couscous',
    pack_id: 'mediterranean',
    category: 'protein_bowl',
    aliases: 'lamb couscous zucchini',
    cooked_yield_g: 400,
    plausibility: { minKcal: 380, maxKcal: 620 },
    ingredients: [
      { fdcId: '172487', grams: 140 }, // Lamb leg, lean, roasted
      { fdcId: '169700', grams: 160 }, // Couscous, cooked
      { fdcId: '169292', grams: 100 }, // Zucchini, cooked
    ],
  },
  {
    id: 'dish_sardines_pita',
    name: 'Sardines on Pita with Tomato',
    pack_id: 'mediterranean',
    category: 'sandwich',
    aliases: 'sardines pita tomato',
    cooked_yield_g: 255,
    plausibility: { minKcal: 320, maxKcal: 520 },
    ingredients: [
      { fdcId: '175139', grams: 110, allowDenyList: true }, // Sardines, canned in oil
      { fdcId: '174915', grams: 65 },  // Pita bread
      { fdcId: '170457', grams: 80 },  // Tomatoes, raw
    ],
  },
  {
    id: 'dish_hummus_pita_plate',
    name: 'Hummus, Pita & Cucumber Plate',
    pack_id: 'middle_eastern',
    category: 'snack',
    aliases: 'hummus pita cucumber',
    cooked_yield_g: 280,
    plausibility: { minKcal: 360, maxKcal: 560 },
    ingredients: [
      { fdcId: '174289', grams: 110 }, // Hummus
      { fdcId: '174915', grams: 70 },  // Pita bread
      { fdcId: '168409', grams: 100 }, // Cucumber, raw
    ],
  },
  {
    id: 'dish_lamb_bulgur_pilaf',
    name: 'Lamb & Bulgur Pilaf',
    pack_id: 'middle_eastern',
    category: 'protein_bowl',
    aliases: 'lamb bulgur parsley',
    cooked_yield_g: 320,
    plausibility: { minKcal: 320, maxKcal: 520 },
    ingredients: [
      { fdcId: '172487', grams: 140 }, // Lamb leg, lean, roasted
      { fdcId: '170287', grams: 160 }, // Bulgur, cooked
      { fdcId: '170416', grams: 20 },  // Parsley, fresh
    ],
  },
  {
    id: 'dish_dates_walnuts_yogurt',
    name: 'Dates, Walnuts & Yogurt Snack',
    pack_id: 'middle_eastern',
    category: 'snack',
    aliases: 'dates walnuts yogurt',
    cooked_yield_g: 215,
    plausibility: { minKcal: 280, maxKcal: 460 },
    ingredients: [
      { fdcId: '171726', grams: 50 },  // Dates
      { fdcId: '170187', grams: 25 },  // Walnuts
      { fdcId: '171284', grams: 140 }, // Yogurt, plain
    ],
  },
  {
    id: 'dish_black_bean_rice_bowl',
    name: 'Black Bean & Rice Bowl',
    pack_id: 'latin_american',
    category: 'legume_rice',
    aliases: 'black beans rice avocado',
    cooked_yield_g: 400,
    plausibility: { minKcal: 420, maxKcal: 650 },
    ingredients: [
      { fdcId: '173735', grams: 160 }, // Black beans, cooked
      { fdcId: '168930', grams: 180 }, // Rice, white, cooked
      { fdcId: '171705', grams: 60 },  // Avocado, raw
    ],
  },
  {
    id: 'dish_chicken_fajita_wrap',
    name: 'Chicken Fajita Tortilla Wrap',
    pack_id: 'latin_american',
    category: 'sandwich',
    aliases: 'chicken fajita tortilla pepper',
    cooked_yield_g: 300,
    plausibility: { minKcal: 360, maxKcal: 560 },
    ingredients: [
      { fdcId: '171477', grams: 140 }, // Chicken breast, cooked
      { fdcId: '174081', grams: 70 },  // Whole wheat tortilla
      { fdcId: '170427', grams: 60 },  // Sweet green pepper
      { fdcId: '170000', grams: 30 },  // Onions, raw
    ],
  },
  {
    id: 'dish_beef_plantain_plate',
    name: 'Beef, Plantain & Tomato Plate',
    pack_id: 'latin_american',
    category: 'protein_bowl',
    aliases: 'beef plantain tomato',
    cooked_yield_g: 340,
    plausibility: { minKcal: 380, maxKcal: 600 },
    ingredients: [
      { fdcId: '171794', grams: 140 }, // Beef, ground 90% lean, cooked
      { fdcId: '169131', grams: 130 }, // Plantains, yellow, baked
      { fdcId: '170457', grams: 70 },  // Tomatoes, raw
    ],
  },
];

export const CURATED_DISHES = [...BASE_DISHES, ...INDIAN_DISHES];
