import { describe, expect, it } from 'vitest';
import {
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import {
  calculateEffortTSS,
  calculateHrTSS,
  calculatePowerTSS,
  calculateRunTSS,
  calculateSwimTSS,
  formatPaceSeconds,
  parsePaceSeconds,
  resolveWorkoutTSS,
} from '../tss.utils';

const bikeSport: SportTypeRecord = {
  id: 'sport-bike',
  name: 'Bike',
  paceRelevant: true,
  paceUnit: 'km/h',
  distanceUnit: 'km',
};

const runSport: SportTypeRecord = {
  id: 'sport-run',
  name: 'Run',
  paceRelevant: true,
  paceUnit: 'min/km',
  distanceUnit: 'km',
};

const swimSport: SportTypeRecord = {
  id: 'sport-swim',
  name: 'Swim',
  paceRelevant: true,
  paceUnit: 'min/100m',
  distanceUnit: 'm',
};

const baseProfile: UserProfile = {
  id: 'u1',
  theme: 'light',
  role: 'user',
  workout_type_options: {},
  effort_settings: {},
  lthr_bpm: 170,
  resting_hr: 50,
  prefer_garmin_tss: true,
};

describe('TSS Calculation Engine (TrainingPeaks methodology)', () => {
  it('calculates Power TSS = 100 for 60 min at FTP (IF = 1.0)', () => {
    const res = calculatePowerTSS(60, 250, 250);
    expect(res).toEqual({ tss: 100, intensityFactor: 1 });
  });

  it('calculates Power TSS accurately for Endurance ride (IF = 0.75 for 2 hrs)', () => {
    const res = calculatePowerTSS(120, 187.5, 250);
    expect(res?.intensityFactor).toBe(0.75);
    expect(res?.tss).toBe(113); // 0.75^2 * 2 * 100 = 112.5 -> 113
  });

  it('calculates Run rTSS = 100 for 60 min at threshold pace', () => {
    // 4:00/km threshold = 240 sec/km; 15 km in 60 min = 4:00/km
    const res = calculateRunTSS(60, 15, 240);
    expect(res).toEqual({ tss: 100, intensityFactor: 1 });
  });

  it('applies grade adjustment for hilly runs when totalAscent is provided', () => {
    const flat = calculateRunTSS(60, 12, 240, 0);
    const hilly = calculateRunTSS(60, 12, 240, 500);
    expect(hilly!.tss).toBeGreaterThan(flat!.tss);
  });

  it('calculates Swim sTSS using cubed IF (IF^3 * hours * 100)', () => {
    // CSS = 1:40 /100m (100 sec/100m). Swim 3000m (3.0 km) in 60 min = 120 sec/100m -> IF = 100/120 = 0.8333
    // sTSS = 0.8333^3 * 1 * 100 = 57.87 -> 58
    const res = calculateSwimTSS(60, 3.0, 100);
    expect(res?.intensityFactor).toBe(0.83);
    expect(res?.tss).toBe(58);

    const swimResolved = resolveWorkoutTSS(
      {
        sportTypeId: swimSport.id,
        plannedDurationMinutes: 60,
        plannedDistanceKilometers: 3.0,
        actualDurationMinutes: 60,
        actualDistanceKilometers: 3.0,
        effortLevel: 2,
      },
      swimSport,
      { id: 's-swim', sportTypeId: swimSport.id, thresholdPaceSec: 100 },
      baseProfile,
    );
    expect(swimResolved.badge).toBe('sTSS');
    expect(swimResolved.actualTSS).toBe(58);
  });

  it('calculates hrTSS = 100 for 60 min at LTHR', () => {
    const res = calculateHrTSS(60, 170, 170, 50);
    expect(res).toEqual({ tss: 100, intensityFactor: 1 });
  });

  it('calculates Effort estTSS using default and custom effort IF overrides', () => {
    const defRes = calculateEffortTSS(60, 2); // IF 0.73 -> 53 TSS
    expect(defRes.tss).toBe(53);

    const customSettings: UserSportSettings = {
      id: 's1',
      sportTypeId: 'sport-bike',
      effort2IF: 0.8,
    };
    const customRes = calculateEffortTSS(60, 2, customSettings);
    expect(customRes.tss).toBe(64);
  });

  it('follows TrainingPeaks priority cascade: Power > Pace > HR > Effort', () => {
    const bikeSettings: UserSportSettings = {
      id: 's-bike',
      sportTypeId: 'sport-bike',
      ftpWatts: 250,
      lthrBpm: 170,
    };

    const completedRide: Partial<Workout> = {
      sportTypeId: 'sport-bike',
      plannedDurationMinutes: 60,
      actualDurationMinutes: 60,
      normalizedPower: 225, // IF 0.9 -> 81 TSS
      avgHR: 155,
      effortLevel: 2,
    };

    const resolved = resolveWorkoutTSS(
      completedRide,
      bikeSport,
      bikeSettings,
      baseProfile,
    );
    expect(resolved.methodUsed).toBe('power');
    expect(resolved.badge).toBe('TSS');
    expect(resolved.actualTSS).toBe(81);
    expect(resolved.intensityFactor).toBe(0.9);
  });

  it('falls back to Pace (rTSS) then HR (hrTSS) when power is absent', () => {
    const runSettings: UserSportSettings = {
      id: 's-run',
      sportTypeId: 'sport-run',
      thresholdPaceSec: 240,
      lthrBpm: 175,
    };

    const runWithPace: Partial<Workout> = {
      sportTypeId: 'sport-run',
      plannedDurationMinutes: 60,
      actualDurationMinutes: 60,
      actualDistanceKilometers: 15,
      avgHR: 165,
      effortLevel: 3,
    };

    const paceResolved = resolveWorkoutTSS(
      runWithPace,
      runSport,
      runSettings,
      baseProfile,
    );
    expect(paceResolved.methodUsed).toBe('pace');
    expect(paceResolved.badge).toBe('rTSS');
    expect(paceResolved.actualTSS).toBe(100);

    // Without threshold pace, falls back to hrTSS
    const hrResolved = resolveWorkoutTSS(
      runWithPace,
      runSport,
      { id: 's-run', sportTypeId: 'sport-run', lthrBpm: 175 },
      baseProfile,
    );
    expect(hrResolved.methodUsed).toBe('hr');
    expect(hrResolved.badge).toBe('hrTSS');
    expect(hrResolved.actualTSS).toBeGreaterThan(70);
  });

  it('formats and parses threshold pace strings cleanly', () => {
    expect(formatPaceSeconds(255)).toBe('4:15');
    expect(parsePaceSeconds('4:15')).toBe(255);
    expect(parsePaceSeconds('1:40')).toBe(100);
    expect(parsePaceSeconds('invalid')).toBeNull();
  });
});
