-- TrainingFlow TSS & Performance Management Chart (PMC) Migration
-- Date: 2026-12-23
-- Description: Adds physiological threshold settings, workout TSS/IF/method columns,
--              TSS goal metric support, daily metrics enrichment, and an atomic
--              PostgreSQL RPC for recalculating CTL/ATL/TSB/Ramp Rate.

-- ============================================================================
-- 1. PER-SPORT ATHLETE THRESHOLDS (tf_user_sport_settings)
-- ============================================================================
ALTER TABLE public.tf_user_sport_settings
  ADD COLUMN IF NOT EXISTS ftp_watts integer,
  ADD COLUMN IF NOT EXISTS threshold_pace_sec double precision,
  ADD COLUMN IF NOT EXISTS lthr_bpm integer,
  ADD COLUMN IF NOT EXISTS effort1_if double precision,
  ADD COLUMN IF NOT EXISTS effort2_if double precision,
  ADD COLUMN IF NOT EXISTS effort3_if double precision,
  ADD COLUMN IF NOT EXISTS effort4_if double precision;

-- ============================================================================
-- 2. GLOBAL ATHLETE PHYSIOLOGY & PMC SETTINGS (tf_profiles)
-- ============================================================================
ALTER TABLE public.tf_profiles
  ADD COLUMN IF NOT EXISTS max_hr integer,
  ADD COLUMN IF NOT EXISTS resting_hr integer,
  ADD COLUMN IF NOT EXISTS lthr_bpm integer,
  ADD COLUMN IF NOT EXISTS ctl_time_constant integer NOT NULL DEFAULT 42,
  ADD COLUMN IF NOT EXISTS atl_time_constant integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS initial_ctl double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS initial_atl double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pmc_start_date date,
  ADD COLUMN IF NOT EXISTS prefer_garmin_tss boolean NOT NULL DEFAULT true;

-- ============================================================================
-- 3. WORKOUTS, TEMPLATES, LIBRARY & EVENT SEGMENTS TSS COLUMNS
-- ============================================================================
ALTER TABLE public.tf_workouts
  ADD COLUMN IF NOT EXISTS planned_tss integer,
  ADD COLUMN IF NOT EXISTS intensity_factor double precision,
  ADD COLUMN IF NOT EXISTS tss_method text NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS planned_tss_manual boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS actual_tss_manual boolean NOT NULL DEFAULT false;

ALTER TABLE public.tf_workouts
  DROP CONSTRAINT IF EXISTS tf_workouts_tss_method_check;

ALTER TABLE public.tf_workouts
  ADD CONSTRAINT tf_workouts_tss_method_check
  CHECK (tss_method IN ('auto', 'manual', 'garmin', 'power', 'pace', 'hr', 'effort'));

ALTER TABLE public.tf_library_workouts
  ADD COLUMN IF NOT EXISTS planned_tss integer;

ALTER TABLE public.tf_plan_template_workouts
  ADD COLUMN IF NOT EXISTS planned_tss integer;

ALTER TABLE public.tf_event_segments
  ADD COLUMN IF NOT EXISTS planned_tss integer;

-- ============================================================================
-- 4. TRAINING GOALS: ALLOW 'tss' METRIC
-- ============================================================================
ALTER TABLE public.tf_training_goals
  DROP CONSTRAINT IF EXISTS tf_training_goals_metric_check;

ALTER TABLE public.tf_training_goals
  ADD CONSTRAINT tf_training_goals_metric_check
  CHECK (metric IN ('duration', 'distance', 'tss'));

-- ============================================================================
-- 5. DAILY METRICS ENRICHMENT (tf_daily_metrics)
-- ============================================================================
ALTER TABLE public.tf_daily_metrics
  ADD COLUMN IF NOT EXISTS planned_tss integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ramp_rate double precision DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone DEFAULT now();

-- ============================================================================
-- 6. ATOMIC PMC RECALCULATION RPC (TrainingPeaks EWMA Model)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tf_recalculate_daily_metrics(
  p_user_id uuid,
  p_from_date date DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctl_tc integer := 42;
  v_atl_tc integer := 7;
  v_init_ctl double precision := 0;
  v_init_atl double precision := 0;
  v_pmc_start date;
  v_start_date date;
  v_end_date date;
  v_ctl_alpha double precision;
  v_atl_alpha double precision;
  v_curr_date date;
  v_prev_ctl double precision;
  v_prev_atl double precision;
  v_ctl double precision;
  v_atl double precision;
  v_tsb double precision;
  v_daily_actual integer;
  v_daily_planned integer;
  v_ramp double precision;
  v_ctl_history double precision[] := ARRAY[]::double precision[];
  v_idx integer := 0;
  v_rows_upserted integer := 0;
BEGIN
  -- Enforce user isolation
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Unauthorized: cannot recalculate daily metrics for another user';
  END IF;

  -- Load athlete PMC settings
  SELECT
    GREATEST(COALESCE(ctl_time_constant, 42), 1),
    GREATEST(COALESCE(atl_time_constant, 7), 1),
    COALESCE(initial_ctl, 0),
    COALESCE(initial_atl, 0),
    pmc_start_date
  INTO v_ctl_tc, v_atl_tc, v_init_ctl, v_init_atl, v_pmc_start
  FROM public.tf_profiles
  WHERE id = p_user_id;

  -- Determine date range
  SELECT MIN(date), GREATEST(MAX(date), CURRENT_DATE)
  INTO v_start_date, v_end_date
  FROM public.tf_workouts
  WHERE user_id = p_user_id;

  IF v_pmc_start IS NOT NULL AND (v_start_date IS NULL OR v_pmc_start < v_start_date) THEN
    v_start_date := v_pmc_start;
  END IF;

  IF v_start_date IS NULL THEN
    RETURN 0;
  END IF;

  -- Respect p_from_date only by seeding from the day prior if available
  IF p_from_date IS NOT NULL AND p_from_date > v_start_date THEN
    SELECT ctl, atl
    INTO v_prev_ctl, v_prev_atl
    FROM public.tf_daily_metrics
    WHERE user_id = p_user_id AND date = (p_from_date - INTERVAL '1 day')::date;

    IF FOUND THEN
      v_start_date := p_from_date;
    ELSE
      v_prev_ctl := v_init_ctl;
      v_prev_atl := v_init_atl;
    END IF;
  ELSE
    v_prev_ctl := v_init_ctl;
    v_prev_atl := v_init_atl;
  END IF;

  v_ctl_alpha := 1.0 - EXP(-1.0 / v_ctl_tc::double precision);
  v_atl_alpha := 1.0 - EXP(-1.0 / v_atl_tc::double precision);

  -- Cap end date at CURRENT_DATE so persisted tf_daily_metrics reflects historical actuals
  v_end_date := LEAST(COALESCE(v_end_date, CURRENT_DATE), CURRENT_DATE);
  v_curr_date := v_start_date;

  WHILE v_curr_date <= v_end_date LOOP
    SELECT
      COALESCE(SUM(COALESCE(actual_tss, 0)), 0),
      COALESCE(SUM(COALESCE(planned_tss, 0)), 0)
    INTO v_daily_actual, v_daily_planned
    FROM public.tf_workouts
    WHERE user_id = p_user_id AND date = v_curr_date;

    -- TrainingPeaks: TSB today = yesterday's CTL - yesterday's ATL
    v_tsb := v_prev_ctl - v_prev_atl;
    v_ctl := v_prev_ctl + (v_daily_actual - v_prev_ctl) * v_ctl_alpha;
    v_atl := v_prev_atl + (v_daily_actual - v_prev_atl) * v_atl_alpha;

    v_idx := v_idx + 1;
    v_ctl_history := array_append(v_ctl_history, v_ctl);

    IF v_idx > 7 THEN
      v_ramp := v_ctl - v_ctl_history[v_idx - 7];
    ELSE
      v_ramp := v_ctl - v_init_ctl;
    END IF;

    INSERT INTO public.tf_daily_metrics (
      user_id, date, tss, planned_tss, ctl, atl, tsb, ramp_rate, updated_at
    )
    VALUES (
      p_user_id,
      v_curr_date,
      v_daily_actual,
      v_daily_planned,
      ROUND(v_ctl::numeric, 2)::double precision,
      ROUND(v_atl::numeric, 2)::double precision,
      ROUND(v_tsb::numeric, 2)::double precision,
      ROUND(v_ramp::numeric, 2)::double precision,
      now()
    )
    ON CONFLICT (user_id, date) DO UPDATE SET
      tss = EXCLUDED.tss,
      planned_tss = EXCLUDED.planned_tss,
      ctl = EXCLUDED.ctl,
      atl = EXCLUDED.atl,
      tsb = EXCLUDED.tsb,
      ramp_rate = EXCLUDED.ramp_rate,
      updated_at = now();

    v_prev_ctl := v_ctl;
    v_prev_atl := v_atl;
    v_curr_date := v_curr_date + INTERVAL '1 day';
    v_rows_upserted := v_rows_upserted + 1;
  END LOOP;

  RETURN v_rows_upserted;
END;
$$;

GRANT EXECUTE ON FUNCTION public.tf_recalculate_daily_metrics(uuid, date) TO authenticated;
