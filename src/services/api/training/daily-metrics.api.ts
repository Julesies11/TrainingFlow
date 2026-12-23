import { DailyMetrics } from '@/types/training';
import { supabase } from '@/lib/supabase';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapDbMetric(r: any): DailyMetrics {
  return {
    id: r.id,
    date: r.date,
    tss: r.tss ?? 0,
    plannedTss: r.planned_tss ?? 0,
    ctl: Number(r.ctl ?? 0),
    atl: Number(r.atl ?? 0),
    tsb: Number(r.tsb ?? 0),
    rampRate: Number(r.ramp_rate ?? 0),
  };
}

export const dailyMetricsApi = {
  async getAll(
    userId: string,
    fromDate?: string,
    toDate?: string,
  ): Promise<DailyMetrics[]> {
    let query = supabase
      .from('tf_daily_metrics')
      .select('id, date, tss, planned_tss, ctl, atl, tsb, ramp_rate')
      .eq('user_id', userId);

    if (fromDate) query = query.gte('date', fromDate);
    if (toDate) query = query.lte('date', toDate);

    const { data, error } = await query.order('date', { ascending: true });
    if (error) throw error;
    return (data || []).map(mapDbMetric);
  },

  /**
   * Triggers the atomic PostgreSQL RPC to recalculate historical CTL/ATL/TSB/Ramp Rate
   * in tf_daily_metrics. Fails gracefully if the migration RPC has not yet been applied.
   */
  async recalculate(userId: string, fromDate?: string): Promise<number> {
    const { data, error } = await supabase.rpc('tf_recalculate_daily_metrics', {
      p_user_id: userId,
      p_from_date: fromDate ?? null,
    });
    if (error) throw error;
    return typeof data === 'number' ? data : 0;
  },

  /**
   * Direct upsert fallback for persisting computed daily metrics rows.
   */
  async upsertBulk(
    userId: string,
    rows: Array<{
      date: string;
      tss: number;
      plannedTss?: number;
      ctl: number;
      atl: number;
      tsb: number;
      rampRate?: number;
    }>,
  ): Promise<void> {
    if (rows.length === 0) return;

    const chunkSize = 200;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize).map((r) => ({
        user_id: userId,
        date: r.date,
        tss: Math.round(r.tss),
        planned_tss: Math.round(r.plannedTss ?? 0),
        ctl: Number(r.ctl.toFixed(2)),
        atl: Number(r.atl.toFixed(2)),
        tsb: Number(r.tsb.toFixed(2)),
        ramp_rate: Number((r.rampRate ?? 0).toFixed(2)),
        updated_at: new Date().toISOString(),
      }));

      const { error } = await supabase
        .from('tf_daily_metrics')
        .upsert(chunk, { onConflict: 'user_id,date' });

      if (error) throw error;
    }
  },
};
