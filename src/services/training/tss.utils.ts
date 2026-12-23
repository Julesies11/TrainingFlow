import {
  EventSegment,
  Interval,
  SportTypeRecord,
  TssMethod,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { isBikeSport, isRunSport, isSwimSport } from './pace-utils';

/**
 * Default Intensity Factor (IF) mapping for TrainingFlow's 4-level Effort Scale.
 * Anchored to TrainingPeaks conventions (1 hr at IF 1.0 = 100 TSS):
 *   Level 1 (Recovery/Easy)   -> IF 0.62 (~38 TSS/hr)
 *   Level 2 (Endurance/Base)  -> IF 0.73 (~53 TSS/hr)
 *   Level 3 (Tempo/SweetSpot) -> IF 0.86 (~74 TSS/hr)
 *   Level 4 (Threshold/VO2)   -> IF 0.97 (~94 TSS/hr)
 */
export const DEFAULT_EFFORT_IF: Record<number, number> = {
  1: 0.62,
  2: 0.73,
  3: 0.86,
  4: 0.97,
};

export type TssBadgeLabel =
  | 'TSS'
  | 'rTSS'
  | 'sTSS'
  | 'hrTSS'
  | 'estTSS'
  | 'Garmin';

export interface TssCalcResult {
  tss: number;
  intensityFactor: number;
}

export interface ResolvedWorkoutTSS {
  plannedTSS: number;
  actualTSS?: number;
  effectiveTSS: number;
  intensityFactor?: number;
  methodUsed: TssMethod;
  badge: TssBadgeLabel;
  isCompleted: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Resolves the Intensity Factor for a given effort level (1-4),
 * checking per-sport user overrides first.
 */
export function getEffortIF(
  effortLevel: number,
  userSettings?: UserSportSettings,
): number {
  const level = clamp(Math.round(effortLevel || 2), 1, 4);
  if (userSettings) {
    const custom: Record<number, number | undefined> = {
      1: userSettings.effort1IF,
      2: userSettings.effort2IF,
      3: userSettings.effort3IF,
      4: userSettings.effort4IF,
    };
    const val = custom[level];
    if (val !== undefined && val > 0) return val;
  }
  return DEFAULT_EFFORT_IF[level];
}

/**
 * Returns TSS per hour implied by an Intensity Factor (IF^2 * 100).
 */
export function tssPerHourFromIF(intensityFactor: number): number {
  if (!intensityFactor || intensityFactor <= 0) return 0;
  return Math.round(intensityFactor * intensityFactor * 100);
}

/**
 * Power-based TSS (Cycling / Running Power):
 *   IF  = NP / FTP
 *   TSS = (seconds * NP * IF) / (FTP * 3600) * 100 = IF^2 * hours * 100
 */
export function calculatePowerTSS(
  durationMinutes: number,
  powerWatts: number,
  ftpWatts: number,
): TssCalcResult | null {
  if (durationMinutes <= 0 || powerWatts <= 0 || ftpWatts <= 0) return null;
  const intensityFactor = clamp(powerWatts / ftpWatts, 0.1, 1.5);
  const hours = durationMinutes / 60;
  const tss = Math.round(intensityFactor * intensityFactor * hours * 100);
  return { tss, intensityFactor: round2(intensityFactor) };
}

/**
 * Run Pace TSS (rTSS):
 *   Estimates Normalized Graded Pace (NGP) using flat-equivalent ascent adjustment
 *   when totalAscent (m) is available (1m climb ≈ +8m flat effort), then applies:
 *   IF_run = thresholdPaceSecPerKm / actualEffectivePaceSecPerKm
 *   rTSS   = IF_run^2 * hours * 100
 */
export function calculateRunTSS(
  durationMinutes: number,
  distanceKm: number,
  thresholdPaceSecPerKm: number,
  totalAscentMeters?: number,
): TssCalcResult | null {
  if (durationMinutes <= 0 || distanceKm <= 0 || thresholdPaceSecPerKm <= 0) {
    return null;
  }
  const effectiveDistKm =
    totalAscentMeters && totalAscentMeters > 0
      ? distanceKm + (totalAscentMeters * 8) / 1000
      : distanceKm;
  const actualPaceSecPerKm = (durationMinutes * 60) / effectiveDistKm;
  if (actualPaceSecPerKm <= 0) return null;

  const intensityFactor = clamp(
    thresholdPaceSecPerKm / actualPaceSecPerKm,
    0.1,
    1.5,
  );
  const hours = durationMinutes / 60;
  const tss = Math.round(intensityFactor * intensityFactor * hours * 100);
  return { tss, intensityFactor: round2(intensityFactor) };
}

/**
 * Swim Pace TSS (sTSS):
 *   TrainingPeaks uses a CUBED intensity factor (IF^3) to account for water drag
 *   scaling nonlinearly with velocity (P ∝ v^3):
 *   IF_swim = cssSecPer100m / actualSecPer100m
 *   sTSS    = IF_swim^3 * hours * 100
 */
export function calculateSwimTSS(
  durationMinutes: number,
  distanceKm: number,
  cssSecPer100m: number,
): TssCalcResult | null {
  if (durationMinutes <= 0 || distanceKm <= 0 || cssSecPer100m <= 0) {
    return null;
  }
  const distanceMeters = distanceKm * 1000;
  const actualSecPer100m = (durationMinutes * 60) / (distanceMeters / 100);
  if (actualSecPer100m <= 0) return null;

  const intensityFactor = clamp(cssSecPer100m / actualSecPer100m, 0.1, 1.5);
  const hours = durationMinutes / 60;
  const tss = Math.round(Math.pow(intensityFactor, 3) * hours * 100);
  return { tss, intensityFactor: round2(intensityFactor) };
}

/**
 * Heart Rate TSS (hrTSS):
 *   Calibrated so 60 min at LTHR = 100 TSS (IF = 1.0).
 *   Uses Heart Rate Reserve ratio when restingHr is known, otherwise %LTHR.
 */
export function calculateHrTSS(
  durationMinutes: number,
  avgHR: number,
  lthrBpm: number,
  restingHr?: number,
): TssCalcResult | null {
  if (durationMinutes <= 0 || avgHR <= 0 || lthrBpm <= 0) return null;

  let hrRatio: number;
  if (restingHr && restingHr > 25 && restingHr < lthrBpm && avgHR > restingHr) {
    hrRatio = (avgHR - restingHr) / (lthrBpm - restingHr);
  } else {
    hrRatio = avgHR / lthrBpm;
  }

  const intensityFactor = clamp(
    Math.pow(Math.max(hrRatio, 0.1), 1.15),
    0.2,
    1.25,
  );
  const hours = durationMinutes / 60;
  const tss = Math.round(intensityFactor * intensityFactor * hours * 100);
  return { tss, intensityFactor: round2(intensityFactor) };
}

/**
 * Effort / RPE-based TSS estimation (estTSS) using TrainingFlow's 1-4 Effort Scale.
 */
export function calculateEffortTSS(
  durationMinutes: number,
  effortLevel: number,
  userSettings?: UserSportSettings,
): TssCalcResult {
  if (durationMinutes <= 0) return { tss: 0, intensityFactor: 0 };
  const intensityFactor = getEffortIF(effortLevel, userSettings);
  const hours = durationMinutes / 60;
  const tss = Math.round(intensityFactor * intensityFactor * hours * 100);
  return { tss, intensityFactor: round2(intensityFactor) };
}

/**
 * Sums structured interval TSS if the workout defines intervals with durations and targets.
 */
export function calculateIntervalTSS(
  intervals: Interval[] | undefined,
  sportType?: SportTypeRecord,
  userSettings?: UserSportSettings,
  profile?: UserProfile | null,
): TssCalcResult | null {
  if (!intervals || intervals.length === 0) return null;

  let totalTss = 0;
  let totalSec = 0;
  let validCount = 0;
  const isSwim = isSwimSport(sportType?.paceUnit);
  const lthr = userSettings?.lthrBpm || profile?.lthr_bpm;

  for (const iv of intervals) {
    const reps = Math.max(iv.reps || 1, 1);
    const durSec = (iv.durationSeconds || 0) * reps;
    if (durSec <= 0) continue;

    const midTarget = (iv.targetValueLow + iv.targetValueHigh) / 2;
    if (!midTarget || midTarget <= 0) continue;

    let ivIf: number | null = null;
    if (iv.targetType === 'Power' && userSettings?.ftpWatts) {
      ivIf = midTarget / userSettings.ftpWatts;
    } else if (iv.targetType === 'Pace' && userSettings?.thresholdPaceSec) {
      ivIf = userSettings.thresholdPaceSec / midTarget;
    } else if (iv.targetType === 'HR' && lthr) {
      ivIf = Math.pow(midTarget / lthr, 1.15);
    } else if (iv.targetType === 'RPE') {
      // Map RPE 1-10 roughly to IF 0.50-1.05
      ivIf = clamp(0.45 + midTarget * 0.06, 0.5, 1.1);
    }

    if (ivIf !== null) {
      const clampedIf = clamp(ivIf, 0.1, 1.5);
      const hrs = durSec / 3600;
      const exp = isSwim ? 3 : 2;
      totalTss += Math.pow(clampedIf, exp) * hrs * 100;
      totalSec += durSec;
      validCount++;
    }
  }

  if (validCount === 0 || totalSec <= 0) return null;
  const totalHrs = totalSec / 3600;
  const avgIf = Math.sqrt(totalTss / (totalHrs * 100));
  return {
    tss: Math.round(totalTss),
    intensityFactor: round2(avgIf),
  };
}

/**
 * Determines whether a workout has recorded actual/completed session data.
 */
export function isWorkoutCompleted(workout: Partial<Workout>): boolean {
  return Boolean(
    workout.actual_datetime ||
    (workout.actualDurationMinutes && workout.actualDurationMinutes > 0) ||
    (workout.actualDistanceKilometers &&
      workout.actualDistanceKilometers > 0) ||
    (workout.actualTSS && workout.actualTSS > 0),
  );
}

/**
 * Resolves Planned TSS for a workout (manual -> intervals -> planned pace -> effort estimate).
 */
export function resolvePlannedTSS(
  workout: Partial<Workout>,
  sportType?: SportTypeRecord,
  userSettings?: UserSportSettings,
  profile?: UserProfile | null,
): {
  tss: number;
  intensityFactor: number;
  method: TssMethod;
  badge: TssBadgeLabel;
} {
  // 1. Respect explicit manual override
  if (
    workout.plannedTSSManual &&
    workout.plannedTSS !== undefined &&
    workout.plannedTSS !== null &&
    workout.plannedTSS >= 0
  ) {
    const hrs = (workout.plannedDurationMinutes || 0) / 60;
    const derivedIf =
      hrs > 0 ? round2(Math.sqrt(workout.plannedTSS / (hrs * 100))) : 0;
    return {
      tss: Math.round(workout.plannedTSS),
      intensityFactor: derivedIf,
      method: 'manual',
      badge: 'TSS',
    };
  }

  // 2. Structured intervals
  const ivRes = calculateIntervalTSS(
    workout.intervals,
    sportType,
    userSettings,
    profile,
  );
  if (ivRes) {
    return {
      ...ivRes,
      method: 'effort',
      badge: isSwimSport(sportType?.paceUnit)
        ? 'sTSS'
        : isRunSport(sportType?.paceUnit)
          ? 'rTSS'
          : 'TSS',
    };
  }

  // 3. Planned pace against athlete threshold (Run/Swim) if distance & threshold exist
  const dur = workout.plannedDurationMinutes || 0;
  const dist = workout.plannedDistanceKilometers || 0;
  if (dur > 0 && dist > 0 && userSettings?.thresholdPaceSec) {
    if (isRunSport(sportType?.paceUnit)) {
      const r = calculateRunTSS(dur, dist, userSettings.thresholdPaceSec);
      if (r) return { ...r, method: 'pace', badge: 'rTSS' };
    }
    if (isSwimSport(sportType?.paceUnit)) {
      const s = calculateSwimTSS(dur, dist, userSettings.thresholdPaceSec);
      if (s) return { ...s, method: 'pace', badge: 'sTSS' };
    }
  }

  // 4. Effort level × duration fallback
  const est = calculateEffortTSS(dur, workout.effortLevel || 2, userSettings);
  return { ...est, method: 'effort', badge: 'estTSS' };
}

/**
 * Resolves Actual & Planned TSS following TrainingPeaks' priority cascade:
 *   Manual -> Garmin Native (if preferred) -> Power (TSS) -> Pace (rTSS/sTSS) -> HR (hrTSS) -> Effort (estTSS)
 */
export function resolveWorkoutTSS(
  workout: Partial<Workout>,
  sportType?: SportTypeRecord,
  userSettings?: UserSportSettings,
  profile?: UserProfile | null,
): ResolvedWorkoutTSS {
  const planned = resolvePlannedTSS(workout, sportType, userSettings, profile);
  const completed = isWorkoutCompleted(workout);

  if (!completed) {
    return {
      plannedTSS: planned.tss,
      actualTSS: undefined,
      effectiveTSS: planned.tss,
      intensityFactor: planned.intensityFactor,
      methodUsed: planned.method,
      badge: planned.badge,
      isCompleted: false,
    };
  }

  const dur =
    workout.actualDurationMinutes || workout.plannedDurationMinutes || 0;
  const dist =
    workout.actualDistanceKilometers ?? workout.plannedDistanceKilometers ?? 0;
  const power = workout.normalizedPower || workout.avgPower || 0;
  const ftp = userSettings?.ftpWatts || 0;
  const thresholdPace = userSettings?.thresholdPaceSec || 0;
  const lthr = userSettings?.lthrBpm || profile?.lthr_bpm || 0;
  const restingHr = profile?.resting_hr;
  const preferGarmin = profile?.prefer_garmin_tss ?? true;
  const requestedMethod: TssMethod = workout.tssMethod || 'auto';

  const deriveIf = (tssVal: number) => {
    const hrs = dur / 60;
    return hrs > 0 ? round2(Math.sqrt(tssVal / (hrs * 100))) : undefined;
  };

  // Explicit manual actual override
  if (
    (workout.actualTSSManual || requestedMethod === 'manual') &&
    workout.actualTSS !== undefined &&
    workout.actualTSS !== null
  ) {
    return {
      plannedTSS: planned.tss,
      actualTSS: Math.round(workout.actualTSS),
      effectiveTSS: Math.round(workout.actualTSS),
      intensityFactor: workout.intensityFactor ?? deriveIf(workout.actualTSS),
      methodUsed: 'manual',
      badge: 'TSS',
      isCompleted: true,
    };
  }

  // Helper runners for specific methods
  const tryGarmin = (): ResolvedWorkoutTSS | null => {
    if (workout.actualTSS && workout.actualTSS > 0) {
      return {
        plannedTSS: planned.tss,
        actualTSS: Math.round(workout.actualTSS),
        effectiveTSS: Math.round(workout.actualTSS),
        intensityFactor: workout.intensityFactor ?? deriveIf(workout.actualTSS),
        methodUsed: 'garmin',
        badge: 'Garmin',
        isCompleted: true,
      };
    }
    return null;
  };

  const tryPower = (): ResolvedWorkoutTSS | null => {
    const res = calculatePowerTSS(dur, power, ftp);
    if (!res) return null;
    return {
      plannedTSS: planned.tss,
      actualTSS: res.tss,
      effectiveTSS: res.tss,
      intensityFactor: res.intensityFactor,
      methodUsed: 'power',
      badge: 'TSS',
      isCompleted: true,
    };
  };

  const tryPace = (): ResolvedWorkoutTSS | null => {
    if (isRunSport(sportType?.paceUnit)) {
      const res = calculateRunTSS(
        dur,
        dist,
        thresholdPace,
        workout.totalAscent,
      );
      if (res) {
        return {
          plannedTSS: planned.tss,
          actualTSS: res.tss,
          effectiveTSS: res.tss,
          intensityFactor: res.intensityFactor,
          methodUsed: 'pace',
          badge: 'rTSS',
          isCompleted: true,
        };
      }
    }
    if (isSwimSport(sportType?.paceUnit)) {
      const res = calculateSwimTSS(dur, dist, thresholdPace);
      if (res) {
        return {
          plannedTSS: planned.tss,
          actualTSS: res.tss,
          effectiveTSS: res.tss,
          intensityFactor: res.intensityFactor,
          methodUsed: 'pace',
          badge: 'sTSS',
          isCompleted: true,
        };
      }
    }
    return null;
  };

  const tryHr = (): ResolvedWorkoutTSS | null => {
    const res = calculateHrTSS(dur, workout.avgHR || 0, lthr, restingHr);
    if (!res) return null;
    return {
      plannedTSS: planned.tss,
      actualTSS: res.tss,
      effectiveTSS: res.tss,
      intensityFactor: res.intensityFactor,
      methodUsed: 'hr',
      badge: 'hrTSS',
      isCompleted: true,
    };
  };

  const tryEffort = (): ResolvedWorkoutTSS => {
    const res = calculateEffortTSS(dur, workout.effortLevel || 2, userSettings);
    return {
      plannedTSS: planned.tss,
      actualTSS: res.tss,
      effectiveTSS: res.tss,
      intensityFactor: res.intensityFactor,
      methodUsed: 'effort',
      badge: 'estTSS',
      isCompleted: true,
    };
  };

  // Honor explicit method selection (with graceful fallback to auto)
  if (requestedMethod === 'garmin') {
    const g = tryGarmin();
    if (g) return g;
  } else if (requestedMethod === 'power') {
    const p = tryPower();
    if (p) return p;
  } else if (requestedMethod === 'pace') {
    const pa = tryPace();
    if (pa) return pa;
  } else if (requestedMethod === 'hr') {
    const h = tryHr();
    if (h) return h;
  } else if (requestedMethod === 'effort') {
    return tryEffort();
  }

  // TrainingPeaks Auto Priority Cascade
  if (
    preferGarmin &&
    workout.actual_datetime &&
    workout.actualTSS &&
    workout.actualTSS > 0
  ) {
    const g = tryGarmin();
    if (g) return g;
  }

  const powerRes = tryPower();
  if (powerRes) return powerRes;

  const paceRes = tryPace();
  if (paceRes) return paceRes;

  const hrRes = tryHr();
  if (hrRes) return hrRes;

  // If Garmin provided a TSS even when preferGarmin was false, use it before falling back to effort
  const garminFallback = tryGarmin();
  if (garminFallback) return garminFallback;

  return tryEffort();
}

/**
 * Estimates TSS for a planned Event Segment (e.g. Swim/Bike/Run race leg).
 */
export function estimateEventSegmentTSS(
  segment: EventSegment,
  sportType?: SportTypeRecord,
  userSettings?: UserSportSettings,
): number {
  if (
    segment.plannedTSS !== undefined &&
    segment.plannedTSS !== null &&
    segment.plannedTSS > 0
  ) {
    return Math.round(segment.plannedTSS);
  }
  const dur = segment.plannedDurationMinutes || 0;
  const dist = segment.plannedDistanceKilometers || 0;
  if (dur <= 0) return 0;

  if (dist > 0 && userSettings?.thresholdPaceSec) {
    if (isRunSport(sportType?.paceUnit)) {
      const r = calculateRunTSS(dur, dist, userSettings.thresholdPaceSec);
      if (r) return r.tss;
    }
    if (isSwimSport(sportType?.paceUnit)) {
      const s = calculateSwimTSS(dur, dist, userSettings.thresholdPaceSec);
      if (s) return s.tss;
    }
  }

  return calculateEffortTSS(dur, segment.effortLevel || 4, userSettings).tss;
}

/**
 * Formats seconds into mm:ss (e.g. 255 -> "4:15") for threshold pace inputs.
 */
export function formatPaceSeconds(sec?: number | null): string {
  if (!sec || sec <= 0 || isNaN(sec)) return '';
  const totalSec = Math.round(sec);
  const mins = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  return `${mins}:${remSec.toString().padStart(2, '0')}`;
}

/**
 * Parses a "mm:ss" string (or plain seconds) into total seconds.
 */
export function parsePaceSeconds(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.includes(':')) {
    const [mStr, sStr] = trimmed.split(':');
    const mins = parseInt(mStr, 10);
    const secs = parseInt(sStr, 10);
    if (isNaN(mins) || isNaN(secs) || mins < 0 || secs < 0 || secs >= 60) {
      return null;
    }
    const total = mins * 60 + secs;
    return total > 0 ? total : null;
  }

  const numeric = parseFloat(trimmed);
  return !isNaN(numeric) && numeric > 0 ? numeric : null;
}

/**
 * Returns which threshold type applies to a sport based on its paceUnit.
 */
export function getSportThresholdKind(
  sportType?: SportTypeRecord,
): 'power' | 'run_pace' | 'swim_pace' | 'hr_only' {
  if (isBikeSport(sportType?.paceUnit)) return 'power';
  if (isRunSport(sportType?.paceUnit)) return 'run_pace';
  if (isSwimSport(sportType?.paceUnit)) return 'swim_pace';
  return 'hr_only';
}
