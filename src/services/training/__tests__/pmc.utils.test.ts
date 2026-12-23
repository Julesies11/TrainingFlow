import { describe, expect, it } from 'vitest';
import {
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import {
  calculateAcwr,
  calculatePmcSeries,
  classifyAcwrStatus,
  classifyFormStatus,
} from '../pmc.utils';

const bikeSport: SportTypeRecord = {
  id: 'sport-bike',
  name: 'Bike',
  paceRelevant: true,
  paceUnit: 'km/h',
  distanceUnit: 'km',
};

const sportMap = new Map<string, SportTypeRecord>([['sport-bike', bikeSport]]);
const userSettingsMap = new Map<string, UserSportSettings>();

describe('PMC Calculation Engine (CTL / ATL / TSB / Ramp Rate)', () => {
  it('computes yesterday-based TSB and EWMA CTL/ATL accurately', () => {
    const profile: UserProfile = {
      id: 'u1',
      theme: 'light',
      role: 'user',
      workout_type_options: {},
      effort_settings: {},
      ctl_time_constant: 42,
      atl_time_constant: 7,
      initial_ctl: 50,
      initial_atl: 50,
    };

    const workouts: Workout[] = [
      {
        id: 'w1',
        date: '2026-05-01',
        sportTypeId: 'sport-bike',
        title: 'Hard Ride',
        description: '',
        plannedDurationMinutes: 120,
        plannedDistanceKilometers: 60,
        actualDurationMinutes: 120,
        actualTSS: 150,
        effortLevel: 3,
        isKeyWorkout: true,
        intervals: [],
        tssMethod: 'manual',
        actualTSSManual: true,
      },
    ];

    const series = calculatePmcSeries({
      workouts,
      sportMap,
      userSettingsMap,
      profile,
      startDate: '2026-05-01',
      endDate: '2026-05-02',
      todayStr: '2026-05-02',
    });

    expect(series).toHaveLength(2);
    // Day 1: entering readiness TSB = initialCtl (50) - initialAtl (50) = 0
    expect(series[0].tsb).toBe(0);
    expect(series[0].actualTss).toBe(150);
    expect(series[0].ctl).toBeGreaterThan(50);
    expect(series[0].atl).toBeGreaterThan(series[0].ctl);

    // Day 2: TSB reflects yesterday's big ride (CTL_day1 - ATL_day1 < 0)
    expect(series[1].tsb).toBeLessThan(0);
  });

  it('uses planned TSS for future projected days', () => {
    const workouts: Workout[] = [
      {
        id: 'w-future',
        date: '2026-05-05',
        sportTypeId: 'sport-bike',
        title: 'Planned Ride',
        description: '',
        plannedDurationMinutes: 60,
        plannedDistanceKilometers: 30,
        plannedTSS: 80,
        plannedTSSManual: true,
        effortLevel: 3,
        isKeyWorkout: false,
        intervals: [],
      },
    ];

    const series = calculatePmcSeries({
      workouts,
      sportMap,
      userSettingsMap,
      startDate: '2026-05-04',
      endDate: '2026-05-05',
      todayStr: '2026-05-04',
    });

    expect(series[0].isProjected).toBe(false);
    expect(series[1].isProjected).toBe(true);
    expect(series[1].effectiveTss).toBe(80);
    expect(series[1].ctl).toBeGreaterThan(0);
  });

  it('classifies Form Status zones consistently with silver_daily_metrics', () => {
    expect(classifyFormStatus(-35)).toBe('High Fatigue / Overreaching');
    expect(classifyFormStatus(-20)).toBe('Productive Training');
    expect(classifyFormStatus(0)).toBe('Optimal / Fresh');
    expect(classifyFormStatus(15)).toBe('Taper / Race Ready');
    expect(classifyFormStatus(30)).toBe('Detraining Risk');
  });

  it('computes ACWR injury danger zones and flags race-ready taper days', () => {
    expect(calculateAcwr(75, 50)).toBe(1.5);
    expect(classifyAcwrStatus(1.5)).toBe('Injury Danger');
    expect(classifyAcwrStatus(1.35)).toBe('Caution');
    expect(classifyAcwrStatus(1.1)).toBe('Sweet Spot');
    expect(classifyAcwrStatus(0.65)).toBe('Undertraining');
    expect(calculateAcwr(20, 5)).toBeNull(); // Low chronic base guard
  });
});
