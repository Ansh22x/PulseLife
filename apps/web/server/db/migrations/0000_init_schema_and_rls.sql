-- 0000_init_schema_and_rls.sql
-- Production Schema & Row Level Security (RLS) for PulseLife

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  height_cm numeric(5, 2),
  birth_date date,
  sex text,
  activity_factor numeric(3, 2) DEFAULT 1.55,
  goal text DEFAULT 'maintain' CHECK (goal IN ('lose', 'maintain', 'gain')),
  target_rate_pct numeric(4, 2) DEFAULT 0.00,
  unit_system text DEFAULT 'metric',
  timezone text DEFAULT 'UTC',
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view and manage their own profile"
  ON users FOR ALL
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- 2. Targets Table
CREATE TABLE IF NOT EXISTS targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  effective_from date NOT NULL,
  kcal integer NOT NULL,
  protein_g numeric(5, 1) NOT NULL,
  carb_g numeric(5, 1) NOT NULL,
  fat_g numeric(5, 1) NOT NULL,
  bmr numeric(6, 1) NOT NULL,
  tdee numeric(6, 1) NOT NULL,
  computed_by text DEFAULT 'mifflin_st_jeor' NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE targets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view and manage their own targets"
  ON targets FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS targets_user_effective_idx ON targets(user_id, effective_from DESC);

-- 3. Foods Table (Public Search Catalog)
CREATE TABLE IF NOT EXISTS foods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  brand text,
  barcode text UNIQUE,
  per_100g_kcal numeric(6, 2) NOT NULL,
  per_100g_protein numeric(5, 2) NOT NULL,
  per_100g_carb numeric(5, 2) NOT NULL,
  per_100g_fat numeric(5, 2) NOT NULL,
  serving_g numeric(6, 2) DEFAULT 100.0,
  source text DEFAULT 'usda' NOT NULL,
  search_vector tsvector
);

ALTER TABLE foods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read on foods catalog"
  ON foods FOR SELECT
  USING (true);

CREATE INDEX IF NOT EXISTS foods_barcode_idx ON foods(barcode);
CREATE INDEX IF NOT EXISTS foods_search_idx ON foods USING GIN(search_vector);

-- 4. Meal Items Table
CREATE TABLE IF NOT EXISTS meal_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  logged_on date NOT NULL,
  slot text NOT NULL CHECK (slot IN ('breakfast', 'lunch', 'snack', 'dinner')),
  food_id uuid REFERENCES foods(id),
  grams numeric(6, 2) NOT NULL CHECK (grams > 0),
  photo_path text,
  source text DEFAULT 'manual' NOT NULL CHECK (source IN ('vision', 'barcode', 'manual', 'recipe')),
  confidence numeric(3, 2),
  ai_raw jsonb,
  confirmed_at timestamptz,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE meal_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own meal items"
  ON meal_items FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS meal_items_user_date_idx ON meal_items(user_id, logged_on);

-- 5. Weight Entries Table
CREATE TABLE IF NOT EXISTS weight_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  logged_at timestamptz DEFAULT now() NOT NULL,
  kg numeric(5, 2) NOT NULL CHECK (kg > 0),
  note text
);

ALTER TABLE weight_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own weight entries"
  ON weight_entries FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS weight_entries_user_logged_idx ON weight_entries(user_id, logged_at DESC);

-- 6. Exercises Table
CREATE TABLE IF NOT EXISTS exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  muscle_group text NOT NULL,
  equipment text NOT NULL,
  pattern text NOT NULL,
  is_compound boolean DEFAULT false NOT NULL,
  is_custom boolean DEFAULT false NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE exercises ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view system and personal exercises"
  ON exercises FOR SELECT
  USING (user_id IS NULL OR user_id = auth.uid());

CREATE POLICY "Users can insert custom exercises"
  ON exercises FOR INSERT
  WITH CHECK (user_id = auth.uid());

-- 7. Workout Sessions Table
CREATE TABLE IF NOT EXISTS workout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  started_at timestamptz DEFAULT now() NOT NULL,
  ended_at timestamptz,
  plan_day_id uuid,
  notes text
);

ALTER TABLE workout_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own workout sessions"
  ON workout_sessions FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 8. Workout Sets Table
CREATE TABLE IF NOT EXISTS workout_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES workout_sessions(id) ON DELETE CASCADE NOT NULL,
  exercise_id uuid REFERENCES exercises(id) NOT NULL,
  set_index integer NOT NULL,
  weight_kg numeric(6, 2) NOT NULL CHECK (weight_kg > 0),
  reps integer NOT NULL CHECK (reps > 0),
  rpe numeric(3, 1),
  rest_s integer,
  completed_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE workout_sets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage sets within their own sessions"
  ON workout_sets FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM workout_sessions ws
      WHERE ws.id = workout_sets.session_id AND ws.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM workout_sessions ws
      WHERE ws.id = workout_sets.session_id AND ws.user_id = auth.uid()
    )
  );

-- 9. Plans Table
CREATE TABLE IF NOT EXISTS plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  goal text NOT NULL,
  days_per_week integer NOT NULL,
  split text NOT NULL,
  active boolean DEFAULT true NOT NULL,
  generated_by text DEFAULT 'ai_planner' NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own plans"
  ON plans FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 10. Plan Days Table
CREATE TABLE IF NOT EXISTS plan_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid REFERENCES plans(id) ON DELETE CASCADE NOT NULL,
  day_index integer NOT NULL,
  label text NOT NULL
);

ALTER TABLE plan_days ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage days for their plans"
  ON plan_days FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM plans p
      WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM plans p
      WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
    )
  );

-- 11. Plan Exercises Table
CREATE TABLE IF NOT EXISTS plan_exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_day_id uuid REFERENCES plan_days(id) ON DELETE CASCADE NOT NULL,
  exercise_id uuid REFERENCES exercises(id) NOT NULL,
  order_index integer NOT NULL,
  target_sets integer NOT NULL,
  rep_low integer NOT NULL,
  rep_high integer NOT NULL
);

ALTER TABLE plan_exercises ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage exercises for their plan days"
  ON plan_exercises FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM plan_days pd
      JOIN plans p ON p.id = pd.plan_id
      WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM plan_days pd
      JOIN plans p ON p.id = pd.plan_id
      WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
    )
  );

-- 12. Todos Table
CREATE TABLE IF NOT EXISTS todos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  label text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('manual', 'auto')),
  auto_key text,
  recurrence text DEFAULT 'daily' NOT NULL CHECK (recurrence IN ('daily', 'weekly', 'once')),
  active boolean DEFAULT true NOT NULL
);

ALTER TABLE todos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own todos"
  ON todos FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 13. Todo Checks Table
CREATE TABLE IF NOT EXISTS todo_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  todo_id uuid REFERENCES todos(id) ON DELETE CASCADE NOT NULL,
  checked_on date NOT NULL,
  checked_at timestamptz DEFAULT now() NOT NULL,
  suppressed boolean DEFAULT false NOT NULL
);

ALTER TABLE todo_checks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage checks for their todos"
  ON todo_checks FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM todos t
      WHERE t.id = todo_checks.todo_id AND t.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM todos t
      WHERE t.id = todo_checks.todo_id AND t.user_id = auth.uid()
    )
  );

-- 14. Water Entries Table
CREATE TABLE IF NOT EXISTS water_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  logged_on date NOT NULL,
  ml integer NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE water_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own water entries"
  ON water_entries FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 15. AI Corrections Table
CREATE TABLE IF NOT EXISTS ai_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  kind text NOT NULL,
  input jsonb NOT NULL,
  ai_output jsonb NOT NULL,
  final_output jsonb NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE ai_corrections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view and manage their AI corrections"
  ON ai_corrections FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
