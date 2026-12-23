import {
  addDays,
  differenceInCalendarDays,
  format,
  parseISO,
  startOfWeek,
} from 'date-fns';
import { Event, SportTypeRecord, Workout } from '@/types/training';
import { isRunSport } from './pace-utils';
import { getUnfulfilledEventSegments } from './volume-dedup.utils';

export type SingleRunSpikeLevel =
  | 'safe'
  | 'small_spike' // >10% to 30% over 30d max (BJSM 2025: +64% injury risk, HRR 1.64)
  | 'moderate_spike' // >30% to 100% over 30d max (HRR 1.52)
  | 'large_spike'; // >100% over 30d max (HRR 2.28 / +128% risk)

export type RunningRiskSeverity = 'safe' | 'caution' | 'danger';

export interface RunSessionRisk {
  id: string;
  date: string;
  title: string;
  distanceKm: number;
  durationMinutes: number;
  effortLevel: number;
  isHard: boolean;
  isProjected: boolean;
  prior30dMaxKm: number;
  safeCeilingKm: number; // 1.10 * prior30dMaxKm
  spikePct: number | null; // % above prior 30d max (only if prior30dMaxKm >= 3)
  spikeLevel: SingleRunSpikeLevel;
  isConsecutiveHard: boolean;
  rolling7dKm: number;
  rolling28dWeeklyAvgKm: number;
  runAcwr: number | null;
  rolling7dHardPct: number;
  severity: RunningRiskSeverity;
  riskFlags: string[];
}

export interface RunningWeeklySummary {
  weekStart: string; // YYYY-MM-DD (Monday)
  label: string;
  easyKm: number;
  hardKm: number;
  totalKm: number;
  hardPct: number;
  runCount: number;
  longestRunKm: number;
  peakRunAcwr: number | null;
  hasSingleRunSpike: boolean;
  hasConsecutiveHard: boolean;
  isFuture: boolean;
  isRiskWeek: boolean;
  riskReasons: string[];
}

export interface RunningRiskAnalysis {
  sessions: RunSessionRisk[];
  weekly: RunningWeeklySummary[];
  current30dMaxKm: number;
  currentSafeCeilingKm: number;
  currentRunAcwr: number | null;
  current7dKm: number;
  current7dHardPct: number;
  pastSpikeCount: number;
  upcomingSpikeCount: number;
  consecutiveHardCount: number;
  firstUpcomingRiskSession: RunSessionRisk | null;
}

/**
 * Identifies land-based running sport types (excludes water running / aqua jogging
 * which carry negligible ground-reaction impact load).
 */
export function isLandRunningSport(sport?: SportTypeRecord): boolean {
  if (!sport) return false;
  const nameLower = (sport.name || '').toLowerCase();
  if (/water|aqua|pool/.test(nameLower)) return false;
  return (
    isRunSport(sport.paceUnit) || /\brun\b|running|jog|trail/.test(nameLower)
  );
}

interface NormalizedRun {
  id: string;
  date: string;
  title: string;
  distanceKm: number;
  durationMinutes: number;
  effortLevel: number;
  isProjected: boolean;
}

/**
 * Computes peer-reviewed running-specific injury risk metrics across historical
 * and future planned runs:
 *  1. Single-run distance spike vs. prior 30-day longest run (Frandsen/Nielsen et al., BJSM 2025)
 *  2. 80/20 high-intensity running share (Seiler / Fitzgerald)
 *  3. Consecutive hard/long run days (< 48h collagen/bone recovery)
 *  4. Running distance ACWR (7-day acute km / 28-day chronic weekly km)
 */
export function analyzeRunningInjuryRisk({
  workouts,
  events = [],
  sportMap,
  startDate,
  endDate,
  todayStr = format(new Date(), 'yyyy-MM-dd'),
}: {
  workouts: Workout[];
  events?: Event[];
  sportMap: Map<string, SportTypeRecord>;
  startDate: string;
  endDate: string;
  todayStr?: string;
}): RunningRiskAnalysis {
  // 1. Collect all land-running sessions (workouts + unfulfilled event run segments)
  const workoutsByDate = new Map<string, Workout[]>();
  for (const w of workouts) {
    if (!workoutsByDate.has(w.date)) workoutsByDate.set(w.date, []);
    workoutsByDate.get(w.date)!.push(w);
  }

  const allRuns: NormalizedRun[] = [];

  for (const w of workouts) {
    const sport = sportMap.get(w.sportTypeId);
    if (!isLandRunningSport(sport)) continue;

    const isFuture = w.date > todayStr;
    const isCompleted =
      !isFuture &&
      Boolean(
        w.actual_datetime ||
        (w.actualDistanceKilometers && w.actualDistanceKilometers > 0) ||
        (w.actualDurationMinutes && w.actualDurationMinutes > 0),
      );

    // For past runs, prefer actuals; if no actuals logged, use planned distance so
    // non-Garmin runners still get accurate mechanical load tracking.
    const distKm = isCompleted
      ? (w.actualDistanceKilometers ?? w.plannedDistanceKilometers ?? 0)
      : (w.plannedDistanceKilometers ?? 0);
    const durMin = isCompleted
      ? (w.actualDurationMinutes ?? w.plannedDurationMinutes ?? 0)
      : (w.plannedDurationMinutes ?? 0);

    if (distKm <= 0 && durMin <= 0) continue;

    allRuns.push({
      id: w.id,
      date: w.date,
      title: w.title || sport?.name || 'Run',
      distanceKm: Number(distKm.toFixed(2)),
      durationMinutes: durMin,
      effortLevel: w.effortLevel || 2,
      isProjected: isFuture,
    });
  }

  // Include unfulfilled running segments from events (e.g., race day marathon/10k)
  for (const ev of events) {
    const dayWorkouts = workoutsByDate.get(ev.date) || [];
    const unfulfilled = getUnfulfilledEventSegments([ev], dayWorkouts);
    for (const seg of unfulfilled) {
      const sport = sportMap.get(seg.sportTypeId);
      if (!isLandRunningSport(sport)) continue;
      const distKm = seg.plannedDistanceKilometers || 0;
      const durMin = seg.plannedDurationMinutes || 0;
      if (distKm <= 0 && durMin <= 0) continue;
      allRuns.push({
        id: `ev-${ev.id}-${seg.id}`,
        date: ev.date,
        title: `${ev.title} (Run)`,
        distanceKm: Number(distKm.toFixed(2)),
        durationMinutes: durMin,
        effortLevel: seg.effortLevel || 4,
        isProjected: ev.date > todayStr,
      });
    }
  }

  // Sort chronologically
  allRuns.sort((a, b) => a.date.localeCompare(b.date));

  // 2. Evaluate each session against its rolling 30-day & 28-day history
  const evaluatedAll: RunSessionRisk[] = [];
  let lastHardDate: string | null = null;

  for (let i = 0; i < allRuns.length; i++) {
    const run = allRuns[i];
    const runDateObj = parseISO(run.date);

    let prior30dMaxKm = 0;
    let rolling7dKm = run.distanceKm;
    let rolling28dKm = run.distanceKm;
    let rolling7dTotalDur = run.durationMinutes;
    let rolling7dHardDur = run.effortLevel >= 3 ? run.durationMinutes : 0;

    // Look back over prior runs within 30 days
    for (let j = i - 1; j >= 0; j--) {
      const prev = allRuns[j];
      const diff = differenceInCalendarDays(runDateObj, parseISO(prev.date));
      if (diff > 30) break;

      // Prior 30-day longest single run (strictly before today's session, diff >= 1)
      if (diff >= 1 && prev.distanceKm > prior30dMaxKm) {
        prior30dMaxKm = prev.distanceKm;
      }

      if (diff < 7) {
        rolling7dKm += prev.distanceKm;
        rolling7dTotalDur += prev.durationMinutes;
        if (prev.effortLevel >= 3) {
          rolling7dHardDur += prev.durationMinutes;
        }
      }
      if (diff < 28) {
        rolling28dKm += prev.distanceKm;
      }
    }

    const safeCeilingKm = Number((prior30dMaxKm * 1.1).toFixed(1));
    let spikePct: number | null = null;
    let spikeLevel: SingleRunSpikeLevel = 'safe';

    if (prior30dMaxKm >= 3 && run.distanceKm > 0) {
      spikePct = Math.round(
        ((run.distanceKm - prior30dMaxKm) / prior30dMaxKm) * 100,
      );
      if (spikePct > 100) spikeLevel = 'large_spike';
      else if (spikePct > 30) spikeLevel = 'moderate_spike';
      else if (spikePct > 10) spikeLevel = 'small_spike';
    }

    // Hard or mechanically demanding long run (>= L3 effort OR >= 15 km OR >= 90% of 30d max when >= 10 km)
    const isHardOrLong =
      run.effortLevel >= 3 ||
      run.distanceKm >= 15 ||
      (prior30dMaxKm >= 10 && run.distanceKm >= prior30dMaxKm * 0.9);

    const isConsecutiveHard =
      isHardOrLong &&
      lastHardDate !== null &&
      differenceInCalendarDays(runDateObj, parseISO(lastHardDate)) === 1;

    if (isHardOrLong) {
      lastHardDate = run.date;
    }

    const rolling28dWeeklyAvgKm = Number((rolling28dKm / 4).toFixed(1));
    const runAcwr =
      rolling28dWeeklyAvgKm >= 5
        ? Number((rolling7dKm / rolling28dWeeklyAvgKm).toFixed(2))
        : null;

    const rolling7dHardPct =
      rolling7dTotalDur > 0
        ? Math.round((rolling7dHardDur / rolling7dTotalDur) * 100)
        : 0;

    const riskFlags: string[] = [];
    if (spikeLevel === 'large_spike') {
      riskFlags.push(`+${spikePct}% vs 30d max (2.28× injury risk)`);
    } else if (spikeLevel === 'moderate_spike') {
      riskFlags.push(`+${spikePct}% vs 30d max (1.52× injury risk)`);
    } else if (spikeLevel === 'small_spike') {
      riskFlags.push(`+${spikePct}% vs 30d max (1.64× injury risk)`);
    }

    if (isConsecutiveHard) {
      riskFlags.push('Back-to-back hard/long run (<48h recovery)');
    }
    if (runAcwr !== null && runAcwr >= 1.5) {
      riskFlags.push(`Run ACWR ${runAcwr.toFixed(2)}× (≥1.5 danger)`);
    }
    if (rolling7dHardPct > 30 && rolling7dTotalDur >= 60) {
      riskFlags.push(`${rolling7dHardPct}% hard running (exceeds 80/20)`);
    }

    let severity: RunningRiskSeverity = 'safe';
    if (
      spikeLevel === 'large_spike' ||
      spikeLevel === 'moderate_spike' ||
      (runAcwr !== null && runAcwr >= 1.5) ||
      (spikeLevel === 'small_spike' && isConsecutiveHard)
    ) {
      severity = 'danger';
    } else if (
      spikeLevel === 'small_spike' ||
      isConsecutiveHard ||
      (runAcwr !== null && runAcwr >= 1.3) ||
      (rolling7dHardPct > 25 && rolling7dTotalDur >= 60)
    ) {
      severity = 'caution';
    }

    evaluatedAll.push({
      id: run.id,
      date: run.date,
      title: run.title,
      distanceKm: run.distanceKm,
      durationMinutes: run.durationMinutes,
      effortLevel: run.effortLevel,
      isHard: run.effortLevel >= 3,
      isProjected: run.isProjected,
      prior30dMaxKm: Number(prior30dMaxKm.toFixed(1)),
      safeCeilingKm,
      spikePct,
      spikeLevel,
      isConsecutiveHard,
      rolling7dKm: Number(rolling7dKm.toFixed(1)),
      rolling28dWeeklyAvgKm,
      runAcwr,
      rolling7dHardPct,
      severity,
      riskFlags,
    });
  }

  // Filter sessions to display window
  const sessions = evaluatedAll.filter(
    (s) => s.date >= startDate && s.date <= endDate,
  );

  // 3. Build Weekly Running Impact & 80/20 Summary Buckets
  const weekBuckets = new Map<string, RunningWeeklySummary>();
  let weekCursor = startOfWeek(parseISO(startDate), { weekStartsOn: 1 });
  const endObj = parseISO(endDate);
  const currentWeekStart = format(
    startOfWeek(parseISO(todayStr), { weekStartsOn: 1 }),
    'yyyy-MM-dd',
  );

  let guard = 0;
  while (weekCursor <= endObj && guard < 120) {
    guard++;
    const wkKey = format(weekCursor, 'yyyy-MM-dd');
    weekBuckets.set(wkKey, {
      weekStart: wkKey,
      label: format(weekCursor, 'd MMM').toLowerCase(),
      easyKm: 0,
      hardKm: 0,
      totalKm: 0,
      hardPct: 0,
      runCount: 0,
      longestRunKm: 0,
      peakRunAcwr: null,
      hasSingleRunSpike: false,
      hasConsecutiveHard: false,
      isFuture: wkKey > currentWeekStart,
      isRiskWeek: false,
      riskReasons: [],
    });
    weekCursor = addDays(weekCursor, 7);
  }

  for (const s of sessions) {
    const wkKey = format(
      startOfWeek(parseISO(s.date), { weekStartsOn: 1 }),
      'yyyy-MM-dd',
    );
    const bucket = weekBuckets.get(wkKey);
    if (!bucket) continue;

    if (s.isHard) bucket.hardKm += s.distanceKm;
    else bucket.easyKm += s.distanceKm;
    bucket.totalKm += s.distanceKm;
    bucket.runCount += 1;
    if (s.distanceKm > bucket.longestRunKm) bucket.longestRunKm = s.distanceKm;
    if (
      s.runAcwr !== null &&
      (bucket.peakRunAcwr === null || s.runAcwr > bucket.peakRunAcwr)
    ) {
      bucket.peakRunAcwr = s.runAcwr;
    }
    if (s.spikeLevel !== 'safe') bucket.hasSingleRunSpike = true;
    if (s.isConsecutiveHard) bucket.hasConsecutiveHard = true;
  }

  const weekly = Array.from(weekBuckets.values()).map((b) => {
    const total = Number(b.totalKm.toFixed(1));
    const easy = Number(b.easyKm.toFixed(1));
    const hard = Number(b.hardKm.toFixed(1));
    const hardPct = total > 0 ? Math.round((hard / total) * 100) : 0;

    const reasons: string[] = [];
    if (b.hasSingleRunSpike) reasons.push('Single-run >10% spike');
    if (b.peakRunAcwr !== null && b.peakRunAcwr >= 1.5) {
      reasons.push(`Run ACWR ${b.peakRunAcwr.toFixed(2)}×`);
    }
    if (hardPct > 25 && total >= 10) {
      reasons.push(`${hardPct}% hard (80/20 exceeded)`);
    }
    if (b.hasConsecutiveHard) reasons.push('Back-to-back hard days');

    return {
      ...b,
      easyKm: easy,
      hardKm: hard,
      totalKm: total,
      hardPct,
      longestRunKm: Number(b.longestRunKm.toFixed(1)),
      isRiskWeek: reasons.length > 0,
      riskReasons: reasons,
    };
  });

  // 4. Current "As of Today" Actionable Runner Status
  const todayObj = parseISO(todayStr);
  let current30dMaxKm = 0;
  let current7dKm = 0;
  let current28dKm = 0;
  let current7dDur = 0;
  let current7dHardDur = 0;

  for (const r of allRuns) {
    if (r.date > todayStr) break;
    const diff = differenceInCalendarDays(todayObj, parseISO(r.date));
    if (diff >= 0 && diff <= 30 && r.distanceKm > current30dMaxKm) {
      current30dMaxKm = r.distanceKm;
    }
    if (diff >= 0 && diff < 7) {
      current7dKm += r.distanceKm;
      current7dDur += r.durationMinutes;
      if (r.effortLevel >= 3) current7dHardDur += r.durationMinutes;
    }
    if (diff >= 0 && diff < 28) {
      current28dKm += r.distanceKm;
    }
  }

  const current28dWeeklyAvg = current28dKm / 4;
  const currentRunAcwr =
    current28dWeeklyAvg >= 5
      ? Number((current7dKm / current28dWeeklyAvg).toFixed(2))
      : null;
  const current7dHardPct =
    current7dDur > 0 ? Math.round((current7dHardDur / current7dDur) * 100) : 0;

  const pastSpikeCount = sessions.filter(
    (s) => !s.isProjected && s.spikeLevel !== 'safe',
  ).length;
  const upcomingSpikeCount = sessions.filter(
    (s) => s.isProjected && s.spikeLevel !== 'safe',
  ).length;
  const consecutiveHardCount = sessions.filter(
    (s) => s.isConsecutiveHard,
  ).length;
  const firstUpcomingRiskSession =
    sessions.find((s) => s.isProjected && s.severity !== 'safe') || null;

  return {
    sessions,
    weekly,
    current30dMaxKm: Number(current30dMaxKm.toFixed(1)),
    currentSafeCeilingKm: Number((current30dMaxKm * 1.1).toFixed(1)),
    currentRunAcwr,
    current7dKm: Number(current7dKm.toFixed(1)),
    current7dHardPct,
    pastSpikeCount,
    upcomingSpikeCount,
    consecutiveHardCount,
    firstUpcomingRiskSession,
  };
}
