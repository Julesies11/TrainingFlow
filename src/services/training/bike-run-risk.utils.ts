import {
  addDays,
  differenceInCalendarDays,
  format,
  parseISO,
  startOfWeek,
} from 'date-fns';
import {
  Event,
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { isBikeSport } from './pace-utils';
import {
  AcwrStatusLabel,
  calculateAcwr,
  classifyAcwrStatus,
} from './pmc.utils';
import { isLandRunningSport } from './running-risk.utils';
import { estimateEventSegmentTSS, resolveWorkoutTSS } from './tss.utils';
import { getUnfulfilledEventSegments } from './volume-dedup.utils';

export type CrossSportFlagType =
  | 'high_risk_brick'
  | 'heavy_leg_run'
  | 'dual_sport_spike'
  | 'single_run_spike'
  | 'consecutive_hard_run';

export type CrossSportSeverity = 'caution' | 'danger';

export interface CrossSportAlert {
  id: string;
  date: string;
  type: CrossSportFlagType;
  severity: CrossSportSeverity;
  title: string;
  detail: string;
  advice: string;
  isProjected: boolean;
}

export type MismatchStatus =
  | 'Insufficient Data'
  | 'Balanced'
  | 'Bike-Heavy Caution'
  | 'High Structural Mismatch';

export interface BikeRunDailyPoint {
  date: string;
  bikeTss: number;
  runTss: number;
  lowerLimbTss: number;
  bikeCtl: number;
  runCtl: number;
  lowerLimbCtl: number;
  lowerLimbAtl: number;
  lowerLimbAcwr: number | null;
  mismatchRatio: number | null; // Bike CTL / Run CTL
  isProjected: boolean;
  alerts: CrossSportAlert[];
}

export interface BikeRunWeeklySummary {
  weekStart: string;
  label: string;
  bikeTss: number;
  runTss: number;
  lowerLimbTss: number;
  bikeHours: number;
  runHours: number;
  strengthCount: number;
  peakLowerLimbAcwr: number | null;
  hasHighRiskBrick: boolean;
  hasHeavyLegRun: boolean;
  hasDualSportSpike: boolean;
  isFuture: boolean;
  isRiskWeek: boolean;
  riskReasons: string[];
}

export interface BikeRunRiskAnalysis {
  daily: BikeRunDailyPoint[];
  weekly: BikeRunWeeklySummary[];
  alerts: CrossSportAlert[];
  currentLowerLimbAcwr: number | null;
  currentLowerLimbAcwrStatus: AcwrStatusLabel;
  currentBikeCtl: number;
  currentRunCtl: number;
  currentMismatchRatio: number | null;
  mismatchStatus: MismatchStatus;
  pastAlertCount: number;
  upcomingAlertCount: number;
  firstUpcomingAlert: CrossSportAlert | null;
  avgWeeklyStrength4w: number;
  strengthBufferOk: boolean;
}

export function isStrengthSport(sport?: SportTypeRecord): boolean {
  if (!sport) return false;
  const name = (sport.name || '').toLowerCase();
  return /strength|gym|weight|lift|core|pilates/.test(name);
}

interface DaySportSummary {
  date: string;
  bikeMinutes: number;
  bikeTss: number;
  bikeMaxEffort: number;
  bikeHasHard: boolean;
  bikeTitles: string[];
  runMinutes: number;
  runKm: number;
  runTss: number;
  runMaxEffort: number;
  runHasHard: boolean;
  runTitles: string[];
  strengthCount: number;
}

function createEmptyDay(date: string): DaySportSummary {
  return {
    date,
    bikeMinutes: 0,
    bikeTss: 0,
    bikeMaxEffort: 0,
    bikeHasHard: false,
    bikeTitles: [],
    runMinutes: 0,
    runKm: 0,
    runTss: 0,
    runMaxEffort: 0,
    runHasHard: false,
    runTitles: [],
    strengthCount: 0,
  };
}

export function classifyMismatchStatus(
  bikeCtl: number,
  runCtl: number,
): { ratio: number | null; status: MismatchStatus } {
  if (bikeCtl < 20 && runCtl < 10) {
    return { ratio: null, status: 'Insufficient Data' };
  }
  if (runCtl < 5) {
    return {
      ratio: bikeCtl >= 25 ? Number((bikeCtl / 5).toFixed(1)) : null,
      status: bikeCtl >= 25 ? 'High Structural Mismatch' : 'Insufficient Data',
    };
  }
  const ratio = Number((bikeCtl / runCtl).toFixed(2));
  if (bikeCtl >= 30 && ratio >= 3.0) {
    return { ratio, status: 'High Structural Mismatch' };
  }
  if (bikeCtl >= 25 && ratio >= 2.0) {
    return { ratio, status: 'Bike-Heavy Caution' };
  }
  return { ratio, status: 'Balanced' };
}

/**
 * Full O(N + D) Cycling + Running combined injury risk analysis across past and
 * future planned training sessions.
 */
export function analyzeBikeRunRisk({
  workouts,
  events = [],
  sportMap,
  userSettingsMap,
  profile,
  startDate,
  endDate,
  todayStr = format(new Date(), 'yyyy-MM-dd'),
}: {
  workouts: Workout[];
  events?: Event[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  startDate: string;
  endDate: string;
  todayStr?: string;
}): BikeRunRiskAnalysis {
  const workoutsByDate = new Map<string, Workout[]>();
  const eventsByDate = new Map<string, Event[]>();
  let earliestDate = startDate;

  for (const w of workouts) {
    if (!workoutsByDate.has(w.date)) workoutsByDate.set(w.date, []);
    workoutsByDate.get(w.date)!.push(w);
    if (w.date < earliestDate) earliestDate = w.date;
  }
  for (const e of events) {
    if (!eventsByDate.has(e.date)) eventsByDate.set(e.date, []);
    eventsByDate.get(e.date)!.push(e);
  }

  // 1. Pre-aggregate daily Bike, Run, and Strength loads
  const dayMap = new Map<string, DaySportSummary>();

  const getOrCreateDay = (date: string) => {
    let d = dayMap.get(date);
    if (!d) {
      d = createEmptyDay(date);
      dayMap.set(date, d);
    }
    return d;
  };

  const allDates = new Set<string>([
    ...workoutsByDate.keys(),
    ...eventsByDate.keys(),
  ]);

  for (const dateStr of allDates) {
    const dayWorkouts = workoutsByDate.get(dateStr) || [];
    const dayEvents = eventsByDate.get(dateStr) || [];
    const summary = getOrCreateDay(dateStr);
    const isFuture = dateStr > todayStr;

    for (const w of dayWorkouts) {
      const sport = sportMap.get(w.sportTypeId);
      const settings = userSettingsMap.get(w.sportTypeId);
      const resolved = resolveWorkoutTSS(w, sport, settings, profile);
      const tss = isFuture ? resolved.plannedTSS : resolved.effectiveTSS;
      const mins =
        !isFuture && resolved.isCompleted
          ? w.actualDurationMinutes || w.plannedDurationMinutes || 0
          : w.plannedDurationMinutes || 0;
      const distKm =
        !isFuture && resolved.isCompleted
          ? w.actualDistanceKilometers || w.plannedDistanceKilometers || 0
          : w.plannedDistanceKilometers || 0;

      if (isBikeSport(sport?.paceUnit)) {
        summary.bikeMinutes += mins;
        summary.bikeTss += tss;
        if ((w.effortLevel || 1) > summary.bikeMaxEffort) {
          summary.bikeMaxEffort = w.effortLevel || 1;
        }
        if ((w.effortLevel || 1) >= 3) summary.bikeHasHard = true;
        if (w.title) summary.bikeTitles.push(w.title);
      } else if (isLandRunningSport(sport)) {
        summary.runMinutes += mins;
        summary.runKm += distKm;
        summary.runTss += tss;
        if ((w.effortLevel || 1) > summary.runMaxEffort) {
          summary.runMaxEffort = w.effortLevel || 1;
        }
        if ((w.effortLevel || 1) >= 3) summary.runHasHard = true;
        if (w.title) summary.runTitles.push(w.title);
      } else if (isStrengthSport(sport)) {
        summary.strengthCount += 1;
      }
    }

    // Add unfulfilled event segments (e.g. race day bike + run legs)
    const unfulfilled = getUnfulfilledEventSegments(dayEvents, dayWorkouts);
    for (const seg of unfulfilled) {
      const sport = sportMap.get(seg.sportTypeId);
      const settings = userSettingsMap.get(seg.sportTypeId);
      const tss = estimateEventSegmentTSS(seg, sport, settings);
      const mins = seg.plannedDurationMinutes || 0;
      const distKm = seg.plannedDistanceKilometers || 0;

      if (isBikeSport(sport?.paceUnit)) {
        summary.bikeMinutes += mins;
        summary.bikeTss += tss;
        if (seg.effortLevel >= 3) summary.bikeHasHard = true;
      } else if (isLandRunningSport(sport)) {
        summary.runMinutes += mins;
        summary.runKm += distKm;
        summary.runTss += tss;
        if (seg.effortLevel >= 3) summary.runHasHard = true;
      }
    }
  }

  // 2. Walk day by day from earliestDate to endDate to compute Bike CTL, Run CTL,
  //    Lower-Limb CTL/ATL/ACWR, and detect High-Risk Bricks + 24h Heavy-Leg Runs
  const ctlAlpha =
    1 - Math.exp(-1 / Math.max(profile?.ctl_time_constant || 42, 1));
  const atlAlpha =
    1 - Math.exp(-1 / Math.max(profile?.atl_time_constant || 7, 1));

  let bikeCtl = 0;
  let runCtl = 0;
  let llCtl = 0;
  let llAtl = 0;

  let cursor = parseISO(earliestDate < startDate ? earliestDate : startDate);
  const endObj = parseISO(endDate);
  const daily: BikeRunDailyPoint[] = [];
  const alerts: CrossSportAlert[] = [];

  let guard = 0;
  const MAX_DAYS = 365 * 6;

  while (cursor <= endObj && guard < MAX_DAYS) {
    guard++;
    const dateStr = format(cursor, 'yyyy-MM-dd');
    const prevDateStr = format(addDays(cursor, -1), 'yyyy-MM-dd');
    const isProjected = dateStr > todayStr;

    const todaySum = dayMap.get(dateStr) || createEmptyDay(dateStr);
    const prevSum = dayMap.get(prevDateStr);

    const lowerLimbTss = todaySum.bikeTss + todaySum.runTss;

    bikeCtl = bikeCtl + (todaySum.bikeTss - bikeCtl) * ctlAlpha;
    runCtl = runCtl + (todaySum.runTss - runCtl) * ctlAlpha;
    llCtl = llCtl + (lowerLimbTss - llCtl) * ctlAlpha;
    llAtl = llAtl + (lowerLimbTss - llAtl) * atlAlpha;

    const roundedBikeCtl = Number(bikeCtl.toFixed(1));
    const roundedRunCtl = Number(runCtl.toFixed(1));
    const roundedLlCtl = Number(llCtl.toFixed(1));
    const roundedLlAtl = Number(llAtl.toFixed(1));
    const llAcwr = calculateAcwr(roundedLlAtl, roundedLlCtl);
    const mismatch = classifyMismatchStatus(roundedBikeCtl, roundedRunCtl);

    const dayAlerts: CrossSportAlert[] = [];

    if (dateStr >= startDate) {
      // A. Same-day High-Risk Brick Detection
      const hasBike = todaySum.bikeMinutes > 0 || todaySum.bikeTss > 0;
      const hasRun = todaySum.runMinutes > 0 || todaySum.runKm > 0;
      if (hasBike && hasRun) {
        const heavyBike =
          todaySum.bikeMinutes >= 60 ||
          todaySum.bikeTss >= 70 ||
          todaySum.bikeHasHard;
        const demandingRun =
          todaySum.runHasHard ||
          todaySum.runKm >= 10 ||
          todaySum.runMinutes >= 45;

        if (heavyBike && demandingRun) {
          const isSevere =
            (todaySum.bikeMinutes >= 120 || todaySum.bikeTss >= 110) &&
            (todaySum.runHasHard || todaySum.runKm >= 12);
          dayAlerts.push({
            id: `brick-${dateStr}`,
            date: dateStr,
            type: 'high_risk_brick',
            severity: isSevere ? 'danger' : 'caution',
            title: 'High-Risk Brick Session',
            detail: `${Math.round(todaySum.bikeMinutes)}m bike (${Math.round(todaySum.bikeTss)} TSS) + ${todaySum.runKm > 0 ? `${todaySum.runKm.toFixed(1)}km` : `${Math.round(todaySum.runMinutes)}m`} ${todaySum.runHasHard ? 'hard ' : ''}run`,
            advice:
              'Keep base-phase brick runs ≤20m easy (L1–2) to avoid hip-flexor/calf overload off the bike.',
            isProjected,
          });
        }
      }

      // B. 24-Hour Post-Ride Carryover ("Heavy-Leg Run")
      if (hasRun && !hasBike && prevSum) {
        const prevHeavyRide =
          prevSum.bikeMinutes >= 150 ||
          prevSum.bikeTss >= 140 ||
          (prevSum.bikeHasHard && prevSum.bikeMinutes >= 75);
        const demandingRunToday =
          todaySum.runHasHard ||
          todaySum.runKm >= 15 ||
          todaySum.runMinutes >= 60;

        if (prevHeavyRide && demandingRunToday) {
          dayAlerts.push({
            id: `heavyleg-${dateStr}`,
            date: dateStr,
            type: 'heavy_leg_run',
            severity: todaySum.runHasHard ? 'danger' : 'caution',
            title: '24h Heavy-Leg Run',
            detail: `${todaySum.runKm > 0 ? `${todaySum.runKm.toFixed(1)}km` : `${Math.round(todaySum.runMinutes)}m`} ${todaySum.runHasHard ? 'hard ' : ''}run <24h after ${Math.round(prevSum.bikeMinutes)}m (${Math.round(prevSum.bikeTss)} TSS) ride`,
            advice:
              'Quad/calf eccentric absorption is reduced for 24–48h post-ride; keep this run easy or add a recovery day.',
            isProjected,
          });
        }
      }

      dayAlerts.forEach((a) => alerts.push(a));

      daily.push({
        date: dateStr,
        bikeTss: Math.round(todaySum.bikeTss),
        runTss: Math.round(todaySum.runTss),
        lowerLimbTss: Math.round(lowerLimbTss),
        bikeCtl: roundedBikeCtl,
        runCtl: roundedRunCtl,
        lowerLimbCtl: roundedLlCtl,
        lowerLimbAtl: roundedLlAtl,
        lowerLimbAcwr: llAcwr,
        mismatchRatio: mismatch.ratio,
        isProjected,
        alerts: dayAlerts,
      });
    }

    cursor = addDays(cursor, 1);
  }

  // 3. Build Weekly Combined Load & Dual-Sport Spike Buckets
  const weekBuckets = new Map<string, BikeRunWeeklySummary>();
  let wkCursor = startOfWeek(parseISO(startDate), { weekStartsOn: 1 });
  const currentWeekStart = format(
    startOfWeek(parseISO(todayStr), { weekStartsOn: 1 }),
    'yyyy-MM-dd',
  );

  let wkGuard = 0;
  while (wkCursor <= endObj && wkGuard < 120) {
    wkGuard++;
    const wkKey = format(wkCursor, 'yyyy-MM-dd');
    weekBuckets.set(wkKey, {
      weekStart: wkKey,
      label: format(wkCursor, 'd MMM').toLowerCase(),
      bikeTss: 0,
      runTss: 0,
      lowerLimbTss: 0,
      bikeHours: 0,
      runHours: 0,
      strengthCount: 0,
      peakLowerLimbAcwr: null,
      hasHighRiskBrick: false,
      hasHeavyLegRun: false,
      hasDualSportSpike: false,
      isFuture: wkKey > currentWeekStart,
      isRiskWeek: false,
      riskReasons: [],
    });
    wkCursor = addDays(wkCursor, 7);
  }

  for (const pt of daily) {
    const wkKey = format(
      startOfWeek(parseISO(pt.date), { weekStartsOn: 1 }),
      'yyyy-MM-dd',
    );
    const b = weekBuckets.get(wkKey);
    if (!b) continue;
    const sum = dayMap.get(pt.date);

    b.bikeTss += pt.bikeTss;
    b.runTss += pt.runTss;
    b.lowerLimbTss += pt.lowerLimbTss;
    if (sum) {
      b.bikeHours += sum.bikeMinutes / 60;
      b.runHours += sum.runMinutes / 60;
      b.strengthCount += sum.strengthCount;
    }
    if (
      pt.lowerLimbAcwr !== null &&
      (b.peakLowerLimbAcwr === null || pt.lowerLimbAcwr > b.peakLowerLimbAcwr)
    ) {
      b.peakLowerLimbAcwr = pt.lowerLimbAcwr;
    }
    if (pt.alerts.some((a) => a.type === 'high_risk_brick')) {
      b.hasHighRiskBrick = true;
    }
    if (pt.alerts.some((a) => a.type === 'heavy_leg_run')) {
      b.hasHeavyLegRun = true;
    }
  }

  const rawWeekly = Array.from(weekBuckets.values());
  const weekly: BikeRunWeeklySummary[] = rawWeekly.map((b, idx) => {
    const prev4 = rawWeekly.slice(Math.max(0, idx - 4), idx);
    const avgBike =
      prev4.length >= 2
        ? prev4.reduce((s, w) => s + w.bikeTss, 0) / prev4.length
        : 0;
    const avgRun =
      prev4.length >= 2
        ? prev4.reduce((s, w) => s + w.runTss, 0) / prev4.length
        : 0;

    const hasDualSportSpike =
      avgBike >= 80 &&
      avgRun >= 60 &&
      b.bikeTss >= avgBike * 1.15 &&
      b.runTss >= avgRun * 1.15;

    const reasons: string[] = [];
    if (b.peakLowerLimbAcwr !== null && b.peakLowerLimbAcwr >= 1.5) {
      reasons.push(`Bike+Run ACWR ${b.peakLowerLimbAcwr.toFixed(2)}×`);
    }
    if (b.hasHighRiskBrick) reasons.push('High-risk brick');
    if (b.hasHeavyLegRun) reasons.push('24h heavy-leg run');
    if (hasDualSportSpike) reasons.push('Dual Bike+Run spike (≥+15% both)');

    return {
      ...b,
      bikeHours: Number(b.bikeHours.toFixed(1)),
      runHours: Number(b.runHours.toFixed(1)),
      hasDualSportSpike,
      isRiskWeek: reasons.length > 0,
      riskReasons: reasons,
    };
  });

  // 4. Current "As of Today" Summary KPIs
  const todayPt =
    daily.find((d) => d.date === todayStr) || daily[daily.length - 1];
  const currentBikeCtl = todayPt?.bikeCtl ?? 0;
  const currentRunCtl = todayPt?.runCtl ?? 0;
  const currentLowerLimbAcwr = todayPt?.lowerLimbAcwr ?? null;
  const currentLowerLimbAcwrStatus = classifyAcwrStatus(currentLowerLimbAcwr);
  const currentMismatch = classifyMismatchStatus(currentBikeCtl, currentRunCtl);

  // 4-week rolling Strength buffer around today
  const todayObj = parseISO(todayStr);
  let strengthLast28d = 0;
  let lowerLimbTssLast28d = 0;
  for (const [dStr, sum] of dayMap.entries()) {
    const diff = differenceInCalendarDays(todayObj, parseISO(dStr));
    if (diff >= 0 && diff < 28) {
      strengthLast28d += sum.strengthCount;
      lowerLimbTssLast28d += sum.bikeTss + sum.runTss;
    }
  }
  const avgWeeklyStrength4w = Number((strengthLast28d / 4).toFixed(1));
  const avgWeeklyLowerLimbTss = lowerLimbTssLast28d / 4;
  // Protective buffer: >= 1 strength session/wk when weekly lower-limb load >= 350 TSS
  const strengthBufferOk =
    avgWeeklyLowerLimbTss < 350 || avgWeeklyStrength4w >= 1.0;

  const pastAlertCount = alerts.filter((a) => !a.isProjected).length;
  const upcomingAlertCount = alerts.filter((a) => a.isProjected).length;
  const firstUpcomingAlert = alerts.find((a) => a.isProjected) || null;

  return {
    daily,
    weekly,
    alerts,
    currentLowerLimbAcwr,
    currentLowerLimbAcwrStatus,
    currentBikeCtl,
    currentRunCtl,
    currentMismatchRatio: currentMismatch.ratio,
    mismatchStatus: currentMismatch.status,
    pastAlertCount,
    upcomingAlertCount,
    firstUpcomingAlert,
    avgWeeklyStrength4w,
    strengthBufferOk,
  };
}

/**
 * Lightweight proactive check for WorkoutDialog when creating or editing a
 * single Run or Bike workout. Flags:
 *  - High-Risk Brick (same-day heavy bike + hard/long run)
 *  - 24h Heavy-Leg Run (hard/long run day after heavy ride, or heavy ride day before hard/long run)
 *  - Single-Run Distance Spike (>10% above prior 30-day longest run, BJSM 2025)
 *  - Back-to-Back Hard Run Days (<48h tissue recovery)
 */
export function evaluatePlannedSessionRisks({
  candidate,
  existingWorkouts,
  sportMap,
  userSettingsMap,
  profile,
}: {
  candidate: Partial<Workout>;
  existingWorkouts: Workout[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
}): CrossSportAlert[] {
  if (!candidate.date || !candidate.sportTypeId) return [];

  const sport = sportMap.get(candidate.sportTypeId);
  const isRun = isLandRunningSport(sport);
  const isBike = isBikeSport(sport?.paceUnit);
  if (!isRun && !isBike) return [];

  const alerts: CrossSportAlert[] = [];
  const candDateObj = parseISO(candidate.date);
  const others = existingWorkouts.filter((w) => w.id !== candidate.id);

  const candMins =
    candidate.actualDurationMinutes || candidate.plannedDurationMinutes || 0;
  const candKm =
    candidate.actualDistanceKilometers ||
    candidate.plannedDistanceKilometers ||
    0;
  const candEffort = candidate.effortLevel || 2;
  const candTss = resolveWorkoutTSS(
    candidate,
    sport,
    userSettingsMap.get(candidate.sportTypeId),
    profile,
  ).effectiveTSS;

  if (isRun) {
    const demandingRun = candEffort >= 3 || candKm >= 10 || candMins >= 45;
    const hardOrLongRun = candEffort >= 3 || candKm >= 15 || candMins >= 60;

    // 1. Same-day Bike -> High-Risk Brick check
    const sameDayBikes = others.filter(
      (w) =>
        w.date === candidate.date &&
        isBikeSport(sportMap.get(w.sportTypeId)?.paceUnit),
    );
    if (sameDayBikes.length > 0 && demandingRun) {
      const bikeMins = sameDayBikes.reduce(
        (s, b) =>
          s + (b.actualDurationMinutes || b.plannedDurationMinutes || 0),
        0,
      );
      const bikeTss = sameDayBikes.reduce(
        (s, b) =>
          s +
          resolveWorkoutTSS(
            b,
            sportMap.get(b.sportTypeId),
            userSettingsMap.get(b.sportTypeId),
            profile,
          ).effectiveTSS,
        0,
      );
      const bikeHard = sameDayBikes.some((b) => (b.effortLevel || 1) >= 3);

      if (bikeMins >= 60 || bikeTss >= 70 || bikeHard) {
        alerts.push({
          id: 'plan-brick',
          date: candidate.date,
          type: 'high_risk_brick',
          severity:
            (bikeMins >= 120 || bikeTss >= 110) &&
            (candEffort >= 3 || candKm >= 12)
              ? 'danger'
              : 'caution',
          title: 'High-Risk Brick Detected',
          detail: `Paired with ${Math.round(bikeMins)}m bike (${Math.round(bikeTss)} TSS) on the same day.`,
          advice:
            'Consider keeping brick runs ≤20m easy (L1–2) to protect calves, Achilles, and knees.',
          isProjected: true,
        });
      }
    }

    // 2. Previous-day heavy Bike -> 24h Heavy-Leg Run check
    const prevDateStr = format(addDays(candDateObj, -1), 'yyyy-MM-dd');
    const prevBikes = others.filter(
      (w) =>
        w.date === prevDateStr &&
        isBikeSport(sportMap.get(w.sportTypeId)?.paceUnit),
    );
    if (prevBikes.length > 0 && hardOrLongRun && sameDayBikes.length === 0) {
      const prevBikeMins = prevBikes.reduce(
        (s, b) =>
          s + (b.actualDurationMinutes || b.plannedDurationMinutes || 0),
        0,
      );
      const prevBikeTss = prevBikes.reduce(
        (s, b) =>
          s +
          resolveWorkoutTSS(
            b,
            sportMap.get(b.sportTypeId),
            userSettingsMap.get(b.sportTypeId),
            profile,
          ).effectiveTSS,
        0,
      );
      const prevBikeHard = prevBikes.some((b) => (b.effortLevel || 1) >= 3);
      if (
        prevBikeMins >= 150 ||
        prevBikeTss >= 140 ||
        (prevBikeHard && prevBikeMins >= 75)
      ) {
        alerts.push({
          id: 'plan-heavyleg',
          date: candidate.date,
          type: 'heavy_leg_run',
          severity: candEffort >= 3 ? 'danger' : 'caution',
          title: '24h Heavy-Leg Run Warning',
          detail: `Follows a ${Math.round(prevBikeMins)}m (${Math.round(prevBikeTss)} TSS) ride yesterday.`,
          advice:
            'Running hard/long within 24h of a heavy ride elevates knee & Achilles strain; consider an easy run or recovery day.',
          isProjected: true,
        });
      }
    }

    // 3. Single-Run >10% Spike vs. Prior 30-Day Longest Run (BJSM 2025)
    if (candKm > 0) {
      let max30d = 0;
      for (const w of others) {
        if (!isLandRunningSport(sportMap.get(w.sportTypeId))) continue;
        const diff = differenceInCalendarDays(candDateObj, parseISO(w.date));
        if (diff >= 1 && diff <= 30) {
          const d =
            w.actualDistanceKilometers || w.plannedDistanceKilometers || 0;
          if (d > max30d) max30d = d;
        }
      }
      if (max30d >= 3) {
        const spikePct = Math.round(((candKm - max30d) / max30d) * 100);
        if (spikePct > 10) {
          const safeCap = (max30d * 1.1).toFixed(1);
          alerts.push({
            id: 'plan-run-spike',
            date: candidate.date,
            type: 'single_run_spike',
            severity: spikePct > 30 ? 'danger' : 'caution',
            title: `Single-Run Spike (+${spikePct}%)`,
            detail: `${candKm.toFixed(1)}km exceeds your 30-day safe cap of ${safeCap}km (max ${max30d.toFixed(1)}km).`,
            advice:
              'BJSM 2025 data links >10% single-run spikes to 1.5–2.3× higher overuse injury risk.',
            isProjected: true,
          });
        }
      }
    }

    // 4. Back-to-Back Hard Run Days (<48h tissue recovery)
    if (hardOrLongRun) {
      const adjHardRun = others.find((w) => {
        if (!isLandRunningSport(sportMap.get(w.sportTypeId))) return false;
        const diff = Math.abs(
          differenceInCalendarDays(candDateObj, parseISO(w.date)),
        );
        if (diff !== 1) return false;
        const wKm =
          w.actualDistanceKilometers || w.plannedDistanceKilometers || 0;
        return (w.effortLevel || 1) >= 3 || wKm >= 15;
      });
      if (adjHardRun) {
        alerts.push({
          id: 'plan-b2b-run',
          date: candidate.date,
          type: 'consecutive_hard_run',
          severity: 'caution',
          title: 'Back-to-Back Hard/Long Run',
          detail: `Adjacent to "${adjHardRun.title || 'Hard Run'}" on ${format(parseISO(adjHardRun.date), 'd MMM')}.`,
          advice:
            'Allow ~48h between hard/long runs for tendon collagen and bone matrix remodeling.',
          isProjected: true,
        });
      }
    }
  } else if (isBike) {
    // Planning a heavy Bike session on the same day or day before a demanding Run
    const heavyBike = candMins >= 60 || candTss >= 70 || candEffort >= 3;
    const veryHeavyBike =
      candMins >= 150 || candTss >= 140 || (candEffort >= 3 && candMins >= 75);

    const sameDayDemandingRun = others.find((w) => {
      if (
        w.date !== candidate.date ||
        !isLandRunningSport(sportMap.get(w.sportTypeId))
      ) {
        return false;
      }
      const rKm =
        w.actualDistanceKilometers || w.plannedDistanceKilometers || 0;
      const rMins = w.actualDurationMinutes || w.plannedDurationMinutes || 0;
      return (w.effortLevel || 1) >= 3 || rKm >= 10 || rMins >= 45;
    });

    if (heavyBike && sameDayDemandingRun) {
      alerts.push({
        id: 'plan-bike-brick',
        date: candidate.date,
        type: 'high_risk_brick',
        severity: candMins >= 120 || candTss >= 110 ? 'danger' : 'caution',
        title: 'Creates High-Risk Brick',
        detail: `Same day as "${sameDayDemandingRun.title || 'Run'}".`,
        advice:
          'Keep the paired run easy (≤20m L1–2) or move it to a separate day.',
        isProjected: true,
      });
    }

    const nextDateStr = format(addDays(candDateObj, 1), 'yyyy-MM-dd');
    const nextDayDemandingRun = others.find((w) => {
      if (
        w.date !== nextDateStr ||
        !isLandRunningSport(sportMap.get(w.sportTypeId))
      ) {
        return false;
      }
      const rKm =
        w.actualDistanceKilometers || w.plannedDistanceKilometers || 0;
      const rMins = w.actualDurationMinutes || w.plannedDurationMinutes || 0;
      return (w.effortLevel || 1) >= 3 || rKm >= 15 || rMins >= 60;
    });

    if (veryHeavyBike && nextDayDemandingRun) {
      alerts.push({
        id: 'plan-bike-next-run',
        date: candidate.date,
        type: 'heavy_leg_run',
        severity:
          (nextDayDemandingRun.effortLevel || 1) >= 3 ? 'danger' : 'caution',
        title: 'Heavy Ride Before Key Run',
        detail: `Tomorrow has "${nextDayDemandingRun.title || 'Key Run'}" (${format(parseISO(nextDayDemandingRun.date), 'd MMM')}).`,
        advice:
          'Consider adding a rest/swim day between a big bike and a hard/long run.',
        isProjected: true,
      });
    }
  }

  return alerts;
}
