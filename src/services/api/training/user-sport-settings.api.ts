import { UserSportSettings } from '@/types/training';
import { supabase } from '@/lib/supabase';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapDbRow(r: any): UserSportSettings {
  return {
    id: r.id,
    sportTypeId: r.sport_type_id,
    effort1Hex: r.effort1_hex || undefined,
    effort2Hex: r.effort2_hex || undefined,
    effort3Hex: r.effort3_hex || undefined,
    effort4Hex: r.effort4_hex || undefined,
    effort1Label: r.effort1_label || undefined,
    effort2Label: r.effort2_label || undefined,
    effort3Label: r.effort3_label || undefined,
    effort4Label: r.effort4_label || undefined,
    ftpWatts: r.ftp_watts ?? undefined,
    thresholdPaceSec: r.threshold_pace_sec ?? undefined,
    lthrBpm: r.lthr_bpm ?? undefined,
    effort1IF: r.effort1_if ?? undefined,
    effort2IF: r.effort2_if ?? undefined,
    effort3IF: r.effort3_if ?? undefined,
    effort4IF: r.effort4_if ?? undefined,
  };
}

export const userSportSettingsApi = {
  async getAll(userId: string): Promise<UserSportSettings[]> {
    const { data, error } = await supabase
      .from('tf_user_sport_settings')
      .select(
        `
        id, 
        sport_type_id, 
        effort1_hex, 
        effort2_hex, 
        effort3_hex, 
        effort4_hex, 
        effort1_label, 
        effort2_label, 
        effort3_label, 
        effort4_label,
        ftp_watts,
        threshold_pace_sec,
        lthr_bpm,
        effort1_if,
        effort2_if,
        effort3_if,
        effort4_if
      `,
      )
      .eq('user_id', userId);

    if (error) throw error;
    return (data || []).map(mapDbRow);
  },

  async upsert(
    userId: string,
    sportTypeId: string,
    settings: {
      effort1Hex?: string;
      effort2Hex?: string;
      effort3Hex?: string;
      effort4Hex?: string;
      effort1Label?: string;
      effort2Label?: string;
      effort3Label?: string;
      effort4Label?: string;
      ftpWatts?: number | null;
      thresholdPaceSec?: number | null;
      lthrBpm?: number | null;
      effort1IF?: number | null;
      effort2IF?: number | null;
      effort3IF?: number | null;
      effort4IF?: number | null;
    },
  ): Promise<UserSportSettings> {
    const payload: Record<string, unknown> = {
      user_id: userId,
      sport_type_id: sportTypeId,
      updated_at: new Date().toISOString(),
    };
    if (settings.effort1Hex !== undefined)
      payload.effort1_hex = settings.effort1Hex || null;
    if (settings.effort2Hex !== undefined)
      payload.effort2_hex = settings.effort2Hex || null;
    if (settings.effort3Hex !== undefined)
      payload.effort3_hex = settings.effort3Hex || null;
    if (settings.effort4Hex !== undefined)
      payload.effort4_hex = settings.effort4Hex || null;
    if (settings.effort1Label !== undefined)
      payload.effort1_label = settings.effort1Label || null;
    if (settings.effort2Label !== undefined)
      payload.effort2_label = settings.effort2Label || null;
    if (settings.effort3Label !== undefined)
      payload.effort3_label = settings.effort3Label || null;
    if (settings.effort4Label !== undefined)
      payload.effort4_label = settings.effort4Label || null;
    if (settings.ftpWatts !== undefined)
      payload.ftp_watts = settings.ftpWatts ?? null;
    if (settings.thresholdPaceSec !== undefined)
      payload.threshold_pace_sec = settings.thresholdPaceSec ?? null;
    if (settings.lthrBpm !== undefined)
      payload.lthr_bpm = settings.lthrBpm ?? null;
    if (settings.effort1IF !== undefined)
      payload.effort1_if = settings.effort1IF ?? null;
    if (settings.effort2IF !== undefined)
      payload.effort2_if = settings.effort2IF ?? null;
    if (settings.effort3IF !== undefined)
      payload.effort3_if = settings.effort3IF ?? null;
    if (settings.effort4IF !== undefined)
      payload.effort4_if = settings.effort4IF ?? null;

    const { data, error } = await supabase
      .from('tf_user_sport_settings')
      .upsert(payload, {
        onConflict: 'user_id,sport_type_id',
        ignoreDuplicates: false,
      })
      .select()
      .single();

    if (error) throw error;
    return mapDbRow(data);
  },
};
