import { describe, expect, it } from 'vitest';
import { SportTypeRecord, Workout } from '@/types/training';
import {
  analyzeRunningInjuryRisk,
  isLandRunningSport,
} from '../running-risk.utils';

const runSport: SportTypeRecord = {
  id: 'sport-run',
  name: 'Run',
  paceRelevant: true,
  paceUnit: 'min/km',
  distanceUnit: 'km',
};

const waterRunSport: SportTypeRecord = {
  id: 'sport-water-run',
  name: 'Water Running',
  paceRelevant: false,
};

const bikeSport: SportTypeRecord = {
  id: 'sport-bike',
  name: 'Bike',
  paceRelevant: true,
  paceUnit: 'km/h',
  distanceUnit: 'km',
};

const sportMap = new Map<string, SportTypeRecord>([
  ['sport-run', runSport],
  ['sport-water-run', waterRunSport],
  ['sport-bike', bikeSport],
]);

function makeRun(
  id: string,
  date: string,
  km: number,
  effortLevel = 2,
  dur = km * 6,
): Workout {
  return {
    id,
    date,
    sportTypeId: 'sport-run',
    title: `Run ${km}k`,
    description: '',
    plannedDurationMinutes: dur,
    plannedDistanceKilometers: km,
    actualDurationMinutes: dur,
    actualDistanceKilometers: km,
    effortLevel,
    isKeyWorkout: false,
    intervals: [],
  };
}

describe('Running Injury Risk Engine (BJSM 2025 + 80/20 + ACWR)', () => {
  it('excludes water running and cycling from land-running impact analysis', () => {
    expect(isLandRunningSport(runSport)).toBe(true);
    expect(isLandRunningSport(waterRunSport)).toBe(false);
    expect(isLandRunningSport(bikeSport)).toBe(false);
  });

  it('flags single-run distance spikes above +10% of the 30-day longest run (BJSM 2025)', () => {
    const workouts: Workout[] = [
      makeRun('r1', '2026-05-01', 10),
      makeRun('r2', '2026-05-05', 10.5), // +5% -> safe
      makeRun('r3', '2026-05-10', 13), // +24% over 10.5 -> small_spike (1.64x risk)
      makeRun('r4', '2026-05-17', 22), // +69% over 13 -> moderate_spike (danger)
    ];

    const analysis = analyzeRunningInjuryRisk({
      workouts,
      sportMap,
      startDate: '2026-05-01',
      endDate: '2026-05-20',
      todayStr: '2026-05-20',
    });

    expect(analysis.sessions[1].spikeLevel).toBe('safe');
    expect(analysis.sessions[2].spikeLevel).toBe('small_spike');
    expect(analysis.sessions[3].spikeLevel).toBe('moderate_spike');
    expect(analysis.sessions[3].severity).toBe('danger');
    expect(analysis.current30dMaxKm).toBe(22);
    expect(analysis.currentSafeCeilingKm).toBe(24.2);
  });

  it('flags back-to-back hard running days (<48h tissue recovery)', () => {
    const workouts: Workout[] = [
      makeRun('r1', '2026-05-10', 10, 4), // Threshold
      makeRun('r2', '2026-05-11', 10, 3), // Tempo next day -> consecutive hard
    ];

    const analysis = analyzeRunningInjuryRisk({
      workouts,
      sportMap,
      startDate: '2026-05-01',
      endDate: '2026-05-15',
      todayStr: '2026-05-15',
    });

    expect(analysis.sessions[1].isConsecutiveHard).toBe(true);
    expect(analysis.consecutiveHardCount).toBe(1);
  });

  it('detects upcoming planned long-run spikes beyond today', () => {
    const workouts: Workout[] = [
      makeRun('r1', '2026-05-01', 12, 2),
      {
        id: 'r-future',
        date: '2026-05-15',
        sportTypeId: 'sport-run',
        title: 'Planned Long Run',
        description: '',
        plannedDurationMinutes: 120,
        plannedDistanceKilometers: 20, // +67% over 12km 30d max
        effortLevel: 2,
        isKeyWorkout: true,
        intervals: [],
      },
    ];

    const analysis = analyzeRunningInjuryRisk({
      workouts,
      sportMap,
      startDate: '2026-05-01',
      endDate: '2026-05-20',
      todayStr: '2026-05-05',
    });

    expect(analysis.upcomingSpikeCount).toBe(1);
    expect(analysis.firstUpcomingRiskSession?.id).toBe('r-future');
    expect(analysis.firstUpcomingRiskSession?.isProjected).toBe(true);
  });
});
