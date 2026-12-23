import { IntensitySettings, WorkoutTypeOptions } from './sports.types';

export interface UserProfile {
  id: string;
  updated_at?: string;
  theme: 'light' | 'dark';
  role: 'admin' | 'user' | 'developer';
  avatar_url?: string;
  workout_type_options: WorkoutTypeOptions;
  effort_settings: IntensitySettings;
  max_hr?: number;
  resting_hr?: number;
  lthr_bpm?: number;
  ctl_time_constant?: number;
  atl_time_constant?: number;
  initial_ctl?: number;
  initial_atl?: number;
  pmc_start_date?: string;
  prefer_garmin_tss?: boolean;
}

export interface DailyMetrics {
  id?: string;
  date: string;
  duration?: number;
  distance?: number;
  tss: number;
  plannedTss?: number;
  ctl: number;
  atl: number;
  tsb: number;
  rampRate?: number;
}
