import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { AlertTriangle, CheckCircle2, ShieldAlert, Trophy } from 'lucide-react';
import {
  Event,
  Note,
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import {
  calculatePmcSeries,
  getAcwrStatusColor,
} from '@/services/training/pmc.utils';
import { Label } from '@/components/ui/label';
import { Switch, SwitchWrapper } from '@/components/ui/switch';
import type { ReadinessChartMode } from './form-risk-chart-inner';

const FormRiskChartInner = lazy(() => import('./form-risk-chart-inner'));

type RangeKey = '30d' | '90d' | '180d';
type ForecastHorizonKey = 'off' | '4w' | '12w' | '6m' | 'all';

const RANGE_DAYS: Record<RangeKey, number> = {
  '30d': 30,
  '90d': 90,
  '180d': 180,
};

const FORECAST_DAYS: Record<
  Exclude<ForecastHorizonKey, 'off' | 'all'>,
  number
> = {
  '4w': 28,
  '12w': 84,
  '6m': 180,
};

interface FormRiskChartWidgetProps {
  workouts: Workout[];
  events: Event[];
  notes?: Note[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  embedded?: boolean;
}

export const FormRiskChartWidget = memo(function FormRiskChartWidget({
  workouts,
  events,
  notes = [],
  sportMap,
  userSettingsMap,
  profile,
  embedded = false,
}: FormRiskChartWidgetProps) {
  const [mode, setMode] = useState<ReadinessChartMode>('tsb');
  const [range, setRange] = useState<RangeKey>('90d');
  const [forecastHorizon, setForecastHorizon] =
    useState<ForecastHorizonKey>('12w');
  const [includePlannedInPast, setIncludePlannedInPast] = useState(false);
  const [showNotes, setShowNotes] = useState(true);

  const todayStr = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const seriesData = useMemo(() => {
    const today = new Date();
    const startDate = format(subDays(today, RANGE_DAYS[range]), 'yyyy-MM-dd');
    let endDate = todayStr;

    if (forecastHorizon === 'all') {
      const maxCap = format(addDays(today, 365), 'yyyy-MM-dd');
      const minFuture = format(addDays(today, 28), 'yyyy-MM-dd');
      let latest = minFuture;
      for (const w of workouts) {
        if (w.date > latest && w.date <= maxCap) latest = w.date;
      }
      for (const e of events) {
        if (e.date > latest && e.date <= maxCap) latest = e.date;
      }
      endDate = latest;
    } else if (forecastHorizon !== 'off') {
      endDate = format(
        addDays(today, FORECAST_DAYS[forecastHorizon]),
        'yyyy-MM-dd',
      );
    }

    return calculatePmcSeries({
      workouts,
      events,
      sportMap,
      userSettingsMap,
      profile,
      startDate,
      endDate,
      todayStr,
      includePlannedInPast,
    });
  }, [
    workouts,
    events,
    sportMap,
    userSettingsMap,
    profile,
    range,
    forecastHorizon,
    todayStr,
    includePlannedInPast,
  ]);

  const insights = useMemo(() => {
    const todayPt =
      seriesData.find((p) => p.date === todayStr) ||
      seriesData[seriesData.length - 1];

    const pastDangerDays = seriesData.filter(
      (p) => !p.isProjected && p.isInjuryDanger,
    );
    const futureDangerDays = seriesData.filter(
      (p) => p.isProjected && p.isInjuryDanger,
    );
    const worstPastDay =
      pastDangerDays.length > 0
        ? pastDangerDays.reduce(
            (w, d) => (d.tsb < w.tsb ? d : w),
            pastDangerDays[0],
          )
        : null;
    const firstFutureDanger = futureDangerDays[0] || null;

    const upcomingRaceReadyDays = seriesData.filter(
      (p) => p.date >= todayStr && p.isRaceReady,
    );

    const nextEventPoint = seriesData.find(
      (p) => p.date >= todayStr && p.events.length > 0,
    );

    return {
      todayPt,
      pastDangerCount: pastDangerDays.length,
      futureDangerCount: futureDangerDays.length,
      worstPastDay,
      firstFutureDanger,
      upcomingRaceReadyDays,
      nextEventPoint,
    };
  }, [seriesData, todayStr]);

  const acwrColor = insights.todayPt
    ? getAcwrStatusColor(insights.todayPt.acwrStatus)
    : null;

  return (
    <div
      className={
        embedded
          ? 'w-full'
          : 'bg-card overflow-hidden rounded-2xl border shadow-sm w-full'
      }
    >
      {/* Header */}
      <div className="border-b bg-muted/20 px-3 py-3 sm:px-5 sm:py-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          <div>
            {!embedded && (
              <h3 className="text-sm sm:text-base md:text-lg font-black lowercase tracking-tight">
                form zones &amp; injury risk monitor
              </h3>
            )}
            <p className="text-[10px] sm:text-[11px] text-muted-foreground">
              Tracks Joe Friel / Coggan Form (TSB) taper readiness and Tim
              Gabbett Acute:Chronic Workload Ratio (ACWR) injury thresholds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
            {/* Mode Switcher */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <button
                type="button"
                onClick={() => setMode('tsb')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'tsb'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                form zones (tsb)
              </button>
              <button
                type="button"
                onClick={() => setMode('acwr')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'acwr'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                injury risk (acwr)
              </button>
            </div>

            {/* Range */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm">
              {(['30d', '90d', '180d'] as RangeKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRange(key)}
                  className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                    range === key
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>

            {/* Future Horizon Selector */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <span className="px-1.5 text-[9px] font-black uppercase text-muted-foreground whitespace-nowrap shrink-0">
                future:
              </span>
              {(
                [
                  { key: 'off', label: 'off' },
                  { key: '4w', label: '+4w' },
                  { key: '12w', label: '+12w' },
                  { key: '6m', label: '+6m' },
                  { key: 'all', label: 'all' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setForecastHorizon(opt.key)}
                  className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                    forecastHorizon === opt.key
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Notes & Past Planned */}
            <div className="flex items-center gap-2.5 sm:gap-3 bg-muted/50 rounded-lg border px-2.5 sm:px-3 py-1.5 shadow-inner max-w-full overflow-x-auto [scrollbar-width:none]">
              <div className="flex items-center gap-2 pr-2.5 sm:pr-3 border-r border-muted-foreground/20 shrink-0">
                <Label
                  htmlFor="risk-notes-toggle"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground cursor-pointer whitespace-nowrap"
                >
                  notes
                </Label>
                <SwitchWrapper>
                  <Switch
                    id="risk-notes-toggle"
                    checked={showNotes}
                    onCheckedChange={setShowNotes}
                    size="sm"
                  />
                </SwitchWrapper>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Label
                  htmlFor="risk-past-planned-toggle"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground cursor-pointer whitespace-nowrap"
                >
                  past planned
                </Label>
                <SwitchWrapper>
                  <Switch
                    id="risk-past-planned-toggle"
                    checked={includePlannedInPast}
                    onCheckedChange={setIncludePlannedInPast}
                    size="sm"
                  />
                </SwitchWrapper>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Diagnostic Callout Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 sm:gap-3 px-3 sm:px-5 pt-3 sm:pt-4">
        {/* Current ACWR */}
        <div className="rounded-xl border bg-muted/20 p-3 flex items-start gap-3">
          <ShieldAlert
            className="h-4 w-4 shrink-0 mt-0.5"
            style={{ color: acwrColor?.hex || '#64748b' }}
          />
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              current acwr (atl / ctl)
            </div>
            <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
              <span className="text-lg font-black">
                {insights.todayPt?.acwr !== null &&
                insights.todayPt?.acwr !== undefined
                  ? `${insights.todayPt.acwr.toFixed(2)}×`
                  : '—'}
              </span>
              {acwrColor && insights.todayPt && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${acwrColor.bg} ${acwrColor.text}`}
                >
                  {insights.todayPt.acwrStatus}
                </span>
              )}
            </div>
            <div className="text-[10px] text-muted-foreground">
              Sweet spot 0.8–1.3 · Danger ≥ 1.5
            </div>
          </div>
        </div>

        {/* Danger Zone Flags (Past + Future Planned) */}
        <div
          className={`rounded-xl border p-3 flex items-start gap-3 ${
            insights.futureDangerCount > 0 || insights.pastDangerCount > 0
              ? 'border-red-500/25 bg-red-500/5'
              : 'bg-muted/20'
          }`}
        >
          <AlertTriangle
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              insights.futureDangerCount > 0 || insights.pastDangerCount > 0
                ? 'text-red-500'
                : 'text-muted-foreground'
            }`}
          />
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              overload / danger flags
            </div>
            <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
              <span className="text-lg font-black">
                {insights.pastDangerCount} past
              </span>
              {forecastHorizon !== 'off' && (
                <span
                  className={`text-xs font-black px-1.5 py-0.5 rounded-full ${
                    insights.futureDangerCount > 0
                      ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {insights.futureDangerCount > 0
                    ? `${insights.futureDangerCount} upcoming risk`
                    : '0 upcoming risk'}
                </span>
              )}
            </div>
            <div className="text-[10px] text-muted-foreground truncate">
              {insights.firstFutureDanger
                ? `Next planned risk: ${format(parseISO(insights.firstFutureDanger.date), 'd MMM')} (${insights.firstFutureDanger.dangerReasons[0]})`
                : insights.worstPastDay
                  ? `Past peak: ${format(parseISO(insights.worstPastDay.date), 'd MMM')} (TSB ${insights.worstPastDay.tsb.toFixed(0)})`
                  : 'No days below -30 TSB or ≥ 1.5 ACWR'}
            </div>
          </div>
        </div>

        {/* Race-Ready Taper Window */}
        <div
          className={`rounded-xl border p-3 flex items-start gap-3 ${
            insights.upcomingRaceReadyDays.length > 0
              ? 'border-emerald-500/25 bg-emerald-500/5'
              : 'bg-muted/20'
          }`}
        >
          {insights.nextEventPoint ? (
            <Trophy className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          )}
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              race-ready taper (+15 to +25)
            </div>
            <div className="mt-0.5 text-sm font-black truncate">
              {insights.nextEventPoint
                ? `${insights.nextEventPoint.events[0].title}: TSB ${insights.nextEventPoint.tsb > 0 ? '+' : ''}${insights.nextEventPoint.tsb.toFixed(0)}`
                : insights.upcomingRaceReadyDays.length > 0
                  ? `${format(parseISO(insights.upcomingRaceReadyDays[0].date), 'd MMM')} – ${format(parseISO(insights.upcomingRaceReadyDays[insights.upcomingRaceReadyDays.length - 1].date), 'd MMM')}`
                  : 'No taper window in range'}
            </div>
            <div className="text-[10px] text-muted-foreground">
              {insights.nextEventPoint
                ? `${format(parseISO(insights.nextEventPoint.date), 'd MMM yyyy')} · ${insights.nextEventPoint.formStatus}`
                : 'Target +15 to +25 TSB on A-race day'}
            </div>
          </div>
        </div>
      </div>

      {/* Chart */}
      <div className="px-2.5 sm:px-5 pt-2.5 sm:pt-3 pb-3 sm:pb-4">
        <Suspense
          fallback={
            <div className="h-[255px] sm:h-[300px] flex items-center justify-center text-muted-foreground text-xs lowercase">
              loading readiness zones...
            </div>
          }
        >
          <FormRiskChartInner
            seriesData={seriesData}
            notes={notes}
            showNotes={showNotes}
            todayStr={todayStr}
            mode={mode}
          />
        </Suspense>

        {/* Compact Zone Legend Key */}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1.5 border-t pt-2.5 sm:pt-3 px-0.5 text-[9px] sm:text-[10px] font-semibold text-muted-foreground">
          {mode === 'tsb' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-red-500/40 border border-red-500" />
                &lt; −30 High Injury / Overreaching Risk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-500/30 border border-blue-500" />
                −30 to −10 Optimal Build
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-400/25 border border-sky-400" />
                −10 to +15 Transition / Fresh
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/35 border border-emerald-500" />
                +15 to +25 Race-Ready Taper
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-400/35 border border-slate-400" />
                &gt; +25 Detraining Risk
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-400/35 border border-slate-400" />
                &lt; 0.8 Taper / Undertraining
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/35 border border-emerald-500" />
                0.8–1.3 Sweet Spot (Lowest Injury Risk)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/35 border border-amber-500" />
                1.3–1.5 Caution (Elevated Load)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-red-500/40 border border-red-500" />
                ≥ 1.5 Injury Danger Zone (2–4× Soft-Tissue Risk)
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
