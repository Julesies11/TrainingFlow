import Papa from 'papaparse';
import { UserProfile, Workout } from '@/types/training';
import {
  GarminSportMapping,
  SportTypeRecord,
  UserSportSettings,
} from '@/types/training/sports.types';
import { ProcessedImportRow } from './import.utils';
import { resolveWorkoutTSS } from './tss.utils';

/**
 * Parses Garmin HH:MM:SS format to minutes
 */
export function parseGarminTimeToMinutes(timeStr: string): number {
  if (!timeStr || timeStr === '--') return 0;

  // Handle formats like "01:05:01" or "00:37:05" or even "00:02:18.7"
  const parts = timeStr.split(':');
  if (parts.length < 2) return 0;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = parseInt(parts[0], 10) || 0;
    minutes = parseInt(parts[1], 10) || 0;
    seconds = parseFloat(parts[2]) || 0;
  } else if (parts.length === 2) {
    minutes = parseInt(parts[0], 10) || 0;
    seconds = parseFloat(parts[1]) || 0;
  }

  return hours * 60 + minutes + Math.round(seconds / 60);
}

/**
 * Resolves Garmin Activity Type mapping
 */
export function resolveGarminMapping(
  garminType: string,
  mappings: GarminSportMapping[],
  userId: string | undefined,
): GarminSportMapping | undefined {
  if (!garminType.trim()) return undefined;

  // 1. Check user-specific mappings first
  if (userId) {
    const userMatch = mappings.find(
      (m) =>
        m.garminActivityType.toLowerCase() === garminType.toLowerCase() &&
        m.userId === userId,
    );
    if (userMatch) return userMatch;
  }

  // 2. Fallback to system mappings
  return mappings.find(
    (m) =>
      m.garminActivityType.toLowerCase() === garminType.toLowerCase() &&
      m.isSystem,
  );
}

/**
 * Parses Garmin CSV data
 */
export async function parseGarminCSV(
  csvText: string,
  mappings: GarminSportMapping[],
  sportTypes: SportTypeRecord[],
  userId: string | undefined,
  options?: {
    userSettingsMap?: Map<string, UserSportSettings>;
    profile?: UserProfile | null;
  },
): Promise<ProcessedImportRow[]> {
  const result = Papa.parse(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  if (result.errors.length > 0 && result.data.length === 0) {
    throw new Error('Failed to parse Garmin CSV');
  }

  const rawData = result.data as Record<string, string>[];
  const sportMap = new Map(sportTypes.map((st) => [st.id, st]));

  return rawData.map((raw) => {
    const errors: string[] = [];
    let isValid = true;
    let workout: Partial<Workout> | undefined;

    // Map Garmin headers to our internal structure
    const garminType = raw['Activity Type'] || '';
    const rawDate = raw['Date'] || '';
    const rawTime = raw['Time'] || raw['Moving Time'] || '00:00:00';
    const rawDistance = raw['Distance'] || '0';
    const title = raw['Title'] || garminType;

    // 1. Process Date (YYYY-MM-DD HH:MM:SS -> YYYY-MM-DD)
    const date = rawDate.split(' ')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      isValid = false;
      errors.push(`Invalid date format: ${rawDate}`);
    }

    // 2. Process Mapping
    const mapping = resolveGarminMapping(garminType, mappings, userId);
    const sportTypeId = mapping?.sportTypeId;

    if (mapping && sportTypeId === null) {
      isValid = false;
      errors.push(`Ignored: ${garminType}`);
    } else if (!mapping) {
      isValid = false;
      errors.push(`Unmapped activity type: ${garminType}`);
    }

    // 3. Process Duration
    const duration = parseGarminTimeToMinutes(rawTime);

    // 4. Process Distance (Unit-aware normalization)
    const rawDistanceVal = parseFloat(rawDistance.replace(',', '')) || 0;
    let distance = rawDistanceVal;

    if (mapping?.garminDistanceUnit === 'm') {
      distance = rawDistanceVal / 1000;
    }

    // Helper to parse numeric values safely (Garmin uses '--' for empty)
    const parseNum = (val: string | number | undefined | null) => {
      if (!val || val === '--') return undefined;
      const parsed = parseFloat(val.toString().replace(',', ''));
      return isNaN(parsed) ? undefined : parsed;
    };

    // 5. Enrichment Data (HR, Power, TSS, Elevation, etc.)
    const avgHR = parseNum(raw['Avg HR']);
    const maxHR = parseNum(raw['Max HR']);
    const avgPower = parseNum(raw['Avg Power']);
    const maxPower = parseNum(raw['Max Power']);
    const normalizedPower = parseNum(raw['Normalized Power® (NP®)']);
    const actualTSS = parseNum(raw['Training Stress Score®']);
    const totalAscent = parseNum(raw['Total Ascent']);
    const totalDescent = parseNum(raw['Total Descent']);
    const avgCadence =
      parseNum(raw['Avg Bike Cadence']) ||
      parseNum(raw['Avg Run Cadence']) ||
      parseNum(raw['Avg Cadence']);
    const calories = parseNum(raw['Calories']);
    const trainingEffect = parseNum(raw['Aerobic TE']);

    if (isValid) {
      const baseWorkout: Partial<Workout> = {
        date,
        sportTypeId: sportTypeId!,
        title,
        description: `Imported from Garmin. Calories: ${raw['Calories'] || '--'}`,
        plannedDurationMinutes: duration || 1, // Default to 1 if 0
        plannedDistanceKilometers: distance,
        actualDurationMinutes: duration || 1,
        actualDistanceKilometers: distance,
        avgHR,
        maxHR,
        avgPower,
        maxPower,
        normalizedPower,
        actualTSS,
        actual_datetime: rawDate, // Garmin timestamp
        totalAscent,
        totalDescent,
        avgCadence,
        calories,
        trainingEffect,
        effortLevel: 1, // Default to recovery/base
        isKeyWorkout: false,
        intervals: [],
      };

      if (options) {
        const sportType = sportMap.get(sportTypeId!);
        const userSettings = options.userSettingsMap?.get(sportTypeId!);
        const preferGarmin = options.profile?.prefer_garmin_tss ?? true;
        const hasNativeGarminTss = actualTSS !== undefined && actualTSS > 0;
        const resolvedTss = resolveWorkoutTSS(
          baseWorkout,
          sportType,
          userSettings,
          options.profile,
        );

        workout = {
          ...baseWorkout,
          actualTSS:
            hasNativeGarminTss && preferGarmin
              ? actualTSS
              : (resolvedTss.actualTSS ?? actualTSS),
          intensityFactor: resolvedTss.intensityFactor,
          tssMethod:
            hasNativeGarminTss && preferGarmin
              ? 'garmin'
              : resolvedTss.methodUsed,
        };
      } else {
        workout = baseWorkout;
      }
    }

    return {
      row: {
        date,
        sportName: garminType,
        title,
        plannedDurationMinutes: duration,
        plannedDistanceKilometers: distance,
        actual_datetime: rawDate,
      },
      workout,
      errors,
      isValid,
    };
  });
}
