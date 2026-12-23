import { addDays, format, parseISO } from 'date-fns';
import {
  Event,
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { estimateEventSegmentTSS, resolveWorkoutTSS } from './tss.utils';
import { getUnfulfilledEventSegments } from './volume-dedup.utils';

export type FormStatusLabel =
  | 'High Fatigue / Overreaching'
  | 'Productive Training'
  | 'Optimal / Fresh'
  | 'Taper / Race Ready'
  | 'Detraining Risk';

export type AcwrStatusLabel =
  | 'Low Baseline'
  | 'Undertraining'
  | 'Sweet Spot'
  | 'Caution'
  | 'Injury Danger';

export interface PmcDailyPoint {
  date: string;
  actualTss: number;
  plannedTss: number;
  effectiveTss: number;
  ctl: number;
  atl: number;
  tsb: number;
  rampRate: number;
  acwr: number | null;
  acwrStatus: AcwrStatusLabel;
  formStatus: FormStatusLabel;
  isInjuryDanger: boolean;
  dangerReasons: string[];
  isRaceReady: boolean;
  isProjected: boolean;
  events: Event[];
}

export interface PmcInput {
  workouts: Workout[];
  events?: Event[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  sportFilterId?: string | 'All';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  todayStr?: string; // YYYY-MM-DD override for deterministic tests
  includePlannedInPast?: boolean;
}

/**
 * Matches the exact Form Status classification used in dbt silver_daily_metrics.sql.
 */
export function classifyFormStatus(tsb: number): FormStatusLabel {
  if (tsb < -30) return 'High Fatigue / Overreaching';
  if (tsb < -10) return 'Productive Training';
  if (tsb <= 10) return 'Optimal / Fresh';
  if (tsb <= 25) return 'Taper / Race Ready';
  return 'Detraining Risk';
}

/**
 * Tim Gabbett Acute:Chronic Workload Ratio (ACWR = ATL / CTL) injury-risk zones.
 * Guarded when CTL < 10 so new athletes without chronic base don't see inflated ratios.
 */
export function calculateAcwr(atl: number, ctl: number): number | null {
  if (ctl < 10) return null;
  return Number((atl / ctl).toFixed(2));
}

export function classifyAcwrStatus(acwr: number | null): AcwrStatusLabel {
  if (acwr === null) return 'Low Baseline';
  if (acwr < 0.8) return 'Undertraining';
  if (acwr <= 1.3) return 'Sweet Spot';
  if (acwr < 1.5) return 'Caution';
  return 'Injury Danger';
}

export function getAcwrStatusColor(status: AcwrStatusLabel): {
  bg: string;
  text: string;
  hex: string;
} {
  switch (status) {
    case 'Injury Danger':
      return {
        bg: 'bg-red-500/15',
        text: 'text-red-600 dark:text-red-400',
        hex: '#ef4444',
      };
    case 'Caution':
      return {
        bg: 'bg-amber-500/15',
        text: 'text-amber-600 dark:text-amber-400',
        hex: '#f59e0b',
      };
    case 'Sweet Spot':
      return {
        bg: 'bg-emerald-500/15',
        text: 'text-emerald-600 dark:text-emerald-400',
        hex: '#22c55e',
      };
    case 'Undertraining':
    case 'Low Baseline':
    default:
      return {
        bg: 'bg-slate-500/15',
        text: 'text-slate-600 dark:text-slate-400',
        hex: '#64748b',
      };
  }
}

export function getFormStatusColor(status: FormStatusLabel): {
  bg: string;
  text: string;
  hex: string;
} {
  switch (status) {
    case 'High Fatigue / Overreaching':
      return {
        bg: 'bg-red-500/15',
        text: 'text-red-600 dark:text-red-400',
        hex: '#ef4444',
      };
    case 'Productive Training':
      return {
        bg: 'bg-emerald-500/15',
        text: 'text-emerald-600 dark:text-emerald-400',
        hex: '#22c55e',
      };
    case 'Optimal / Fresh':
      return {
        bg: 'bg-sky-500/15',
        text: 'text-sky-600 dark:text-sky-400',
        hex: '#0ea5e9',
      };
    case 'Taper / Race Ready':
      return {
        bg: 'bg-amber-500/15',
        text: 'text-amber-600 dark:text-amber-400',
        hex: '#f59e0b',
      };
    case 'Detraining Risk':
      return {
        bg: 'bg-slate-500/15',
        text: 'text-slate-600 dark:text-slate-400',
        hex: '#64748b',
      };
  }
}

/**
 * Computes a complete O(N + D) Performance Management Chart (PMC) daily time series
 * using TrainingPeaks' EWMA equations:
 *   CTL_t  = CTL_{t-1} + (TSS_t - CTL_{t-1}) * (1 - e^{-1 / ctlTC})
 *   ATL_t  = ATL_{t-1} + (TSS_t - ATL_{t-1}) * (1 - e^{-1 / atlTC})
 *   TSB_t  = CTL_{t-1} - ATL_{t-1}
 *   Ramp_t = CTL_t - CTL_{t-7}
 */
export function calculatePmcSeries({
  workouts,
  events = [],
  sportMap,
  userSettingsMap,
  profile,
  sportFilterId = 'All',
  startDate,
  endDate,
  todayStr = format(new Date(), 'yyyy-MM-dd'),
  includePlannedInPast = false,
}: PmcInput): PmcDailyPoint[] {
  const ctlTC = Math.max(profile?.ctl_time_constant || 42, 1);
  const atlTC = Math.max(profile?.atl_time_constant || 7, 1);
  const initialCtl = profile?.initial_ctl || 0;
  const initialAtl = profile?.initial_atl || 0;

  const ctlAlpha = 1 - Math.exp(-1 / ctlTC);
  const atlAlpha = 1 - Math.exp(-1 / atlTC);

  // 1. Pre-group workouts and events by date in O(N)
  const workoutsByDate = new Map<string, Workout[]>();
  let earliestDataDate = startDate;

  for (const w of workouts) {
    if (sportFilterId !== 'All' && w.sportTypeId !== sportFilterId) continue;
    if (!workoutsByDate.has(w.date)) workoutsByDate.set(w.date, []);
    workoutsByDate.get(w.date)!.push(w);
    if (w.date < earliestDataDate) earliestDataDate = w.date;
  }

  const eventsByDate = new Map<string, Event[]>();
  for (const e of events) {
    if (!eventsByDate.has(e.date)) eventsByDate.set(e.date, []);
    eventsByDate.get(e.date)!.push(e);
  }

  // Warm-up start date: start from pmc_start_date or earliest workout so CTL converges accurately
  let simStart = earliestDataDate;
  if (profile?.pmc_start_date && profile.pmc_start_date > simStart) {
    simStart = profile.pmc_start_date;
  }
  if (simStart > startDate) {
    simStart = startDate;
  }

  // 2. Walk day by day from simStart to endDate in O(D)
  const results: PmcDailyPoint[] = [];
  const ctlHistory: number[] = [];

  let prevCtl = initialCtl;
  let prevAtl = initialAtl;
  let cursor = parseISO(simStart);
  const endObj = parseISO(endDate);

  let guard = 0;
  const MAX_DAYS = 365 * 6; // Safety cap (6 years)

  while (cursor <= endObj && guard < MAX_DAYS) {
    guard++;
    const dateStr = format(cursor, 'yyyy-MM-dd');
    const isFuture = dateStr > todayStr;
    const isToday = dateStr === todayStr;

    const dayWorkouts = workoutsByDate.get(dateStr) || [];
    const dayEvents = eventsByDate.get(dateStr) || [];

    let actualTss = 0;
    let plannedTss = 0;

    for (const w of dayWorkouts) {
      const sportType = sportMap.get(w.sportTypeId);
      const userSettings = userSettingsMap.get(w.sportTypeId);
      const resolved = resolveWorkoutTSS(w, sportType, userSettings, profile);
      plannedTss += resolved.plannedTSS;
      if (resolved.isCompleted && resolved.actualTSS !== undefined) {
        actualTss += resolved.actualTSS;
      }
    }

    // Add unfulfilled event segment TSS (avoids double-counting synced races)
    const unfulfilledSegments = getUnfulfilledEventSegments(
      dayEvents,
      dayWorkouts,
    );
    for (const seg of unfulfilledSegments) {
      if (sportFilterId !== 'All' && seg.sportTypeId !== sportFilterId) {
        continue;
      }
      const sportType = sportMap.get(seg.sportTypeId);
      const userSettings = userSettingsMap.get(seg.sportTypeId);
      plannedTss += estimateEventSegmentTSS(seg, sportType, userSettings);
    }

    // Determine effective daily TSS for PMC curve:
    // - Future days: always planned TSS
    // - Today: actual if logged, else planned (so today's plan projects seamlessly)
    // - Past days: actual TSS (or fallback to planned if includePlannedInPast is enabled)
    let effectiveTss: number;
    if (isFuture) {
      effectiveTss = plannedTss;
    } else if (isToday) {
      effectiveTss = actualTss > 0 ? actualTss : plannedTss;
    } else {
      effectiveTss =
        actualTss > 0 ? actualTss : includePlannedInPast ? plannedTss : 0;
    }

    // TrainingPeaks TSB = yesterday's CTL - yesterday's ATL
    const tsb = prevCtl - prevAtl;
    const ctl = prevCtl + (effectiveTss - prevCtl) * ctlAlpha;
    const atl = prevAtl + (effectiveTss - prevAtl) * atlAlpha;

    const ctlSevenDaysAgo =
      ctlHistory.length >= 7 ? ctlHistory[ctlHistory.length - 7] : initialCtl;
    const rampRate = ctl - ctlSevenDaysAgo;
    ctlHistory.push(ctl);

    if (dateStr >= startDate) {
      const roundedCtl = Number(ctl.toFixed(1));
      const roundedAtl = Number(atl.toFixed(1));
      const roundedTsb = Number(tsb.toFixed(1));
      const roundedRamp = Number(rampRate.toFixed(1));
      const acwr = calculateAcwr(roundedAtl, roundedCtl);
      const acwrStatus = classifyAcwrStatus(acwr);

      const dangerReasons: string[] = [];
      if (roundedTsb < -30) dangerReasons.push('Form (TSB) below -30');
      if (acwr !== null && acwr >= 1.5) dangerReasons.push('ACWR ≥ 1.5');
      if (roundedRamp >= 8) dangerReasons.push('Ramp rate ≥ +8/wk');

      results.push({
        date: dateStr,
        actualTss: Math.round(actualTss),
        plannedTss: Math.round(plannedTss),
        effectiveTss: Math.round(effectiveTss),
        ctl: roundedCtl,
        atl: roundedAtl,
        tsb: roundedTsb,
        rampRate: roundedRamp,
        acwr,
        acwrStatus,
        formStatus: classifyFormStatus(roundedTsb),
        isInjuryDanger: dangerReasons.length > 0,
        dangerReasons,
        isRaceReady: roundedTsb >= 15 && roundedTsb <= 25,
        isProjected: isFuture,
        events: dayEvents,
      });
    }

    prevCtl = ctl;
    prevAtl = atl;
    cursor = addDays(cursor, 1);
  }

  return results;
}
