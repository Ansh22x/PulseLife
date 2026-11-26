import {
  pgTable,
  uuid,
  numeric,
  date,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  customType,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Custom type for Postgres tsvector
const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  height_cm: numeric('height_cm', { precision: 6, scale: 2 }).notNull(),
  birth_date: date('birth_date').notNull(),
  sex: text('sex', { enum: ['male', 'female'] }).notNull(),
  activity_factor: numeric('activity_factor', { precision: 4, scale: 2 }).notNull(),
  goal: text('goal', { enum: ['lose', 'maintain', 'gain'] }).notNull(),
  target_rate_pct: numeric('target_rate_pct', { precision: 4, scale: 2 }),
  unit_system: text('unit_system', { enum: ['metric', 'imperial'] }).default('metric').notNull(),
  timezone: text('timezone').default('UTC').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const targets = pgTable('targets', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  effective_from: date('effective_from').notNull(),
  kcal: integer('kcal').notNull(),
  protein_g: numeric('protein_g', { precision: 6, scale: 2 }).notNull(),
  carb_g: numeric('carb_g', { precision: 6, scale: 2 }).notNull(),
  fat_g: numeric('fat_g', { precision: 6, scale: 2 }).notNull(),
  bmr: numeric('bmr', { precision: 6, scale: 2 }).notNull(),
  tdee: numeric('tdee', { precision: 6, scale: 2 }).notNull(),
  computed_by: text('computed_by').default('mifflin_st_jeor').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const foods = pgTable('foods', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  brand: text('brand'),
  barcode: text('barcode').unique(),
  per_100g_kcal: numeric('per_100g_kcal', { precision: 6, scale: 2 }).notNull(),
  per_100g_protein: numeric('per_100g_protein', { precision: 6, scale: 2 }).notNull(),
  per_100g_carb: numeric('per_100g_carb', { precision: 6, scale: 2 }).notNull(),
  per_100g_fat: numeric('per_100g_fat', { precision: 6, scale: 2 }).notNull(),
  serving_g: numeric('serving_g', { precision: 6, scale: 2 }),
  source: text('source').default('usda').notNull(),
  search_vector: tsvector('search_vector'),
}, (table) => ({
  searchVectorIndex: index('foods_search_vector_idx').using('gin', table.search_vector),
  barcodeIndex: index('foods_barcode_idx').on(table.barcode),
}));

export const meal_items = pgTable('meal_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  logged_on: date('logged_on').notNull(),
  slot: text('slot', { enum: ['breakfast', 'lunch', 'snack', 'dinner'] }).notNull(),
  food_id: uuid('food_id').references(() => foods.id).notNull(),
  grams: numeric('grams', { precision: 6, scale: 2 }).notNull(),
  photo_path: text('photo_path'),
  source: text('source', { enum: ['vision', 'barcode', 'manual', 'recipe'] }).notNull(),
  confidence: numeric('confidence', { precision: 4, scale: 2 }),
  ai_raw: jsonb('ai_raw'),
  confirmed_at: timestamp('confirmed_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  userDateIndex: index('meal_items_user_date_idx').on(table.user_id, table.logged_on),
}));

export const weight_entries = pgTable('weight_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  logged_at: timestamp('logged_at', { withTimezone: true }).defaultNow().notNull(),
  kg: numeric('kg', { precision: 5, scale: 2 }).notNull(),
  note: text('note'),
}, (table) => ({
  userLoggedAtIndex: index('weight_entries_user_logged_idx').on(table.user_id, sql`${table.logged_at} desc`),
}));

export const exercises = pgTable('exercises', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  muscle_group: text('muscle_group').notNull(),
  equipment: text('equipment').notNull(),
  pattern: text('pattern').notNull(),
  is_compound: boolean('is_compound').default(false).notNull(),
  is_custom: boolean('is_custom').default(false).notNull(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
});

export const plans = pgTable('plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  goal: text('goal').notNull(),
  days_per_week: integer('days_per_week').notNull(),
  split: text('split').notNull(),
  active: boolean('active').default(true).notNull(),
  generated_by: text('generated_by').default('ai_planner').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const plan_days = pgTable('plan_days', {
  id: uuid('id').defaultRandom().primaryKey(),
  plan_id: uuid('plan_id').references(() => plans.id, { onDelete: 'cascade' }).notNull(),
  day_index: integer('day_index').notNull(),
  label: text('label').notNull(),
});

export const plan_exercises = pgTable('plan_exercises', {
  id: uuid('id').defaultRandom().primaryKey(),
  plan_day_id: uuid('plan_day_id').references(() => plan_days.id, { onDelete: 'cascade' }).notNull(),
  exercise_id: uuid('exercise_id').references(() => exercises.id).notNull(),
  order_index: integer('order_index').notNull(),
  target_sets: integer('target_sets').notNull(),
  rep_low: integer('rep_low').notNull(),
  rep_high: integer('rep_high').notNull(),
});

export const workout_sessions = pgTable('workout_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  started_at: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  ended_at: timestamp('ended_at', { withTimezone: true }),
  plan_day_id: uuid('plan_day_id').references(() => plan_days.id),
  notes: text('notes'),
});

export const workout_sets = pgTable('workout_sets', {
  id: uuid('id').defaultRandom().primaryKey(),
  session_id: uuid('session_id').references(() => workout_sessions.id, { onDelete: 'cascade' }).notNull(),
  exercise_id: uuid('exercise_id').references(() => exercises.id).notNull(),
  set_index: integer('set_index').notNull(),
  weight_kg: numeric('weight_kg', { precision: 6, scale: 2 }).notNull(),
  reps: integer('reps').notNull(),
  rpe: numeric('rpe', { precision: 3, scale: 1 }),
  rest_s: integer('rest_s'),
  completed_at: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const todos = pgTable('todos', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  label: text('label').notNull(),
  kind: text('kind', { enum: ['manual', 'auto'] }).notNull(),
  auto_key: text('auto_key'),
  recurrence: text('recurrence', { enum: ['daily', 'weekly', 'once'] }).default('daily').notNull(),
  active: boolean('active').default(true).notNull(),
});

export const todo_checks = pgTable('todo_checks', {
  id: uuid('id').defaultRandom().primaryKey(),
  todo_id: uuid('todo_id').references(() => todos.id, { onDelete: 'cascade' }).notNull(),
  checked_on: date('checked_on').notNull(),
  checked_at: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
  suppressed: boolean('suppressed').default(false).notNull(),
});

export const water_entries = pgTable('water_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  logged_on: date('logged_on').notNull(),
  ml: integer('ml').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ai_corrections = pgTable('ai_corrections', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  kind: text('kind').notNull(),
  input: jsonb('input').notNull(),
  ai_output: jsonb('ai_output').notNull(),
  final_output: jsonb('final_output').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
