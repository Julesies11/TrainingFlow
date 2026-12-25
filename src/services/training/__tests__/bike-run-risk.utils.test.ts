import { describe, expect, it } from 'vitest';
import { SportTypeRecord, UserSportSettings, Workout } from '@/types/training';
import {
  analyzeBikeRunRisk,
  classifyMismatchStatus,
  evaluatePlannedSessionRisks,
} from '../bike-run-risk.utils';

const bikeSport: SportTypeRecord = {
  id: 's-bike',
  name: 'Bike',
  paceRelevant: true,
  paceUnit: 'km/h',
  distanceUnit: 'km',
};

const runSport: SportTypeRecord = {
  id: 's-run',
  name: 'Run',
  paceRelevant: true,
  paceUnit: 'min/km',
  distanceUnit: 'km',
};

const strengthSport: SportTypeRecord = {
  id: 's-gym',
  name: 'Gym',
  paceRelevant: false,
};

const sportMap = new Map<string, SportTypeRecord>([
  ['s-bike', bikeSport],
  ['s-run', runSport],
  ['s-gym', strengthSport],
]);
const settingsMap = new Map<string, UserSportSettings>();

function makeWorkout(overrides: Partial<Workout>): Workout {
  return {
    id: overrides.id || 'w1',
    date: overrides.date || '2026-06-10',
    sportTypeId: overrides.sportTypeId || 's-run',
    title: overrides.title || 'Session',
    description: '',
    plannedDurationMinutes: overrides.plannedDurationMinutes ?? 60,
    plannedDistanceKilometers: overrides.plannedDistanceKilometers ?? 10,
    effortLevel: overrides.effortLevel ?? 2,
    isKeyWorkout: false,
    intervals: [],
    ...overrides,
  };
}

describe('Bike + Run Combined Injury Risk Engine', () => {
  it('flags same-day high-risk bricks (heavy bike + demanding run)', () => {
    const workouts: Workout[] = [
      makeWorkout({
        id: 'b1',
        date: '2026-06-10',
        sportTypeId: 's-bike',
        title: 'Long Aero Ride',
        plannedDurationMinutes: 180,
        plannedDistanceKilometers: 90,
        actualDurationMinutes: 180,
        actualTSS: 165,
        effortLevel: 2,
      }),
      makeWorkout({
        id: 'r1',
        date: '2026-06-10',
        sportTypeId: 's-run',
        title: 'Tempo Brick Run',
        plannedDurationMinutes: 55,
        plannedDistanceKilometers: 12,
        actualDurationMinutes: 55,
        actualDistanceKilometers: 12,
        effortLevel: 3,
      }),
    ];

    const res = analyzeBikeRunRisk({
      workouts,
      sportMap,
      userSettingsMap: settingsMap,
      startDate: '2026-06-01',
      endDate: '2026-06-15',
      todayStr: '2026-06-15',
    });

    expect(res.alerts.some((a) => a.type === 'high_risk_brick')).toBe(true);
    expect(res.alerts[0].severity).toBe('danger');
  });

  it('flags 24h heavy-leg runs scheduled the day after a big ride', () => {
    const workouts: Workout[] = [
      makeWorkout({
        id: 'b1',
        date: '2026-06-10',
        sportTypeId: 's-bike',
        plannedDurationMinutes: 180,
        actualDurationMinutes: 180,
        actualTSS: 170,
        effortLevel: 2,
      }),
      makeWorkout({
        id: 'r1',
        date: '2026-06-11',
        sportTypeId: 's-run',
        title: 'Threshold Intervals',
        plannedDurationMinutes: 60,
        plannedDistanceKilometers: 13,
        actualDurationMinutes: 60,
        actualDistanceKilometers: 13,
        effortLevel: 4,
      }),
    ];

    const res = analyzeBikeRunRisk({
      workouts,
      sportMap,
      userSettingsMap: settingsMap,
      startDate: '2026-06-01',
      endDate: '2026-06-15',
      todayStr: '2026-06-15',
    });

    expect(res.alerts.some((a) => a.type === 'heavy_leg_run')).toBe(true);
    expect(res.alerts[0].severity).toBe('danger');
  });

  it('classifies Engine vs. Chassis mismatch ratio accurately', () => {
    expect(classifyMismatchStatus(60, 15).status).toBe(
      'High Structural Mismatch',
    );
    expect(classifyMismatchStatus(50, 20).status).toBe('Bike-Heavy Caution');
    expect(classifyMismatchStatus(45, 30).status).toBe('Balanced');
    expect(classifyMismatchStatus(10, 5).status).toBe('Insufficient Data');
  });

  it('proactively flags risky planned sessions inside WorkoutDialog evaluator', () => {
    const existing: Workout[] = [
      makeWorkout({
        id: 'b-prev',
        date: '2026-06-19',
        sportTypeId: 's-bike',
        plannedDurationMinutes: 180,
        plannedTSS: 165,
        plannedTSSManual: true,
        effortLevel: 2,
      }),
      makeWorkout({
        id: 'r-base',
        date: '2026-06-10',
        sportTypeId: 's-run',
        plannedDurationMinutes: 50,
        plannedDistanceKilometers: 10,
        effortLevel: 2,
      }),
    ];

    const candidate: Partial<Workout> = {
      date: '2026-06-20',
      sportTypeId: 's-run',
      title: 'Planned Long Tempo',
      plannedDurationMinutes: 85,
      plannedDistanceKilometers: 16, // +60% over 10k 30d max + day after 3h bike!
      effortLevel: 3,
    };

    const alerts = evaluatePlannedSessionRisks({
      candidate,
      existingWorkouts: existing,
      sportMap,
      userSettingsMap: settingsMap,
    });

    const types = alerts.map((a) => a.type);
    expect(types).toContain('heavy_leg_run');
    expect(types).toContain('single_run_spike');
  });
});
