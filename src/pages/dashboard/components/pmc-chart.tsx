import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { addDays, format, subDays } from 'date-fns';
import {
  Activity,
  Flame,
  Gauge,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Event,
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import {
  calculatePmcSeries,
  getFormStatusColor,
} from '@/services/training/pmc.utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch, SwitchWrapper } from '@/components/ui/switch';
import type { PmcSeriesVisibility } from './pmc-chart-inner';

const PmcChartInner = lazy(() => import('./pmc-chart-inner'));

type PmcRangeKey = '30d' | '90d' | '180d' | '365d';
type ForecastHorizonKey = 'off' | '4w' | '12w' | '6m' | 'all';

interface PmcChartWidgetProps {
  workouts: Workout[];
  events: Event[];
  sportTypes: SportTypeRecord[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
}

const RANGE_DAYS: Record<PmcRangeKey, number> = {
  '30d': 30,
  '90d': 90,
  '180d': 180,
  '365d': 365,
};

const FORECAST_DAYS: Record<
  Exclude<ForecastHorizonKey, 'off' | 'all'>,
  number
> = {
  '4w': 28,
  '12w': 84,
  '6m': 180,
};

export const PmcChartWidget = memo(function PmcChartWidget({
  workouts,
  events,
  sportTypes,
  sportMap,
  userSettingsMap,
  profile,
}: PmcChartWidgetProps) {
  const [range, setRange] = useState<PmcRangeKey>('90d');
  const [selectedSportId, setSelectedSportId] = useState<string | 'All'>('All');
  const [forecastHorizon, setForecastHorizon] =
    useState<ForecastHorizonKey>('12w');
  const [includePlannedInPast, setIncludePlannedInPast] = useState(false);
  const [visibility, setVisibility] = useState<PmcSeriesVisibility>({
    ctl: true,
    atl: true,
    tsb: true,
    dailyTss: true,
  });

  const toggleSeries = (key: keyof PmcSeriesVisibility) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const todayStr = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const pmcSeries = useMemo(() => {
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
      sportFilterId: selectedSportId,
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
    selectedSportId,
    range,
    forecastHorizon,
    todayStr,
    includePlannedInPast,
  ]);

  const todayMetrics = useMemo(() => {
    return (
      pmcSeries.find((p) => p.date === todayStr) ||
      pmcSeries[pmcSeries.length - 1]
    );
  }, [pmcSeries, todayStr]);

  const formStyle = todayMetrics
    ? getFormStatusColor(todayMetrics.formStatus)
    : null;

  const rampLabel = useMemo(() => {
    if (!todayMetrics) return 'Neutral';
    const r = todayMetrics.rampRate;
    if (r > 8) return 'High Ramp Caution';
    if (r >= 3) return 'Steady Build';
    if (r >= -2) return 'Maintenance';
    return 'Recovery / Taper';
  }, [todayMetrics]);

  return (
    <div className="bg-card overflow-hidden rounded-2xl border shadow-sm w-full">
      {/* Header & Controls */}
      <div className="border-b bg-muted/30 px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2">
            <h3 className="text-sm sm:text-base md:text-lg font-black lowercase tracking-tight">
              performance management chart (pmc)
            </h3>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="h-6 px-2 text-[10px] font-bold lowercase text-muted-foreground hover:text-primary shrink-0"
            >
              <Link
                to="/account/settings"
                className="inline-flex items-center gap-1"
              >
                <SlidersHorizontal className="h-3 w-3" />
                thresholds
              </Link>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
            {/* Range Selector */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              {(['30d', '90d', '180d', '365d'] as PmcRangeKey[]).map((key) => (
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

            {/* Sport Selector */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <button
                type="button"
                onClick={() => setSelectedSportId('All')}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  selectedSportId === 'All'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                all
              </button>
              {sportTypes.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedSportId(st.id)}
                  className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                    selectedSportId === st.id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {st.name.toLowerCase()}
                </button>
              ))}
            </div>

            {/* Forecast Horizon Selector */}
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

            {/* Past-Planned Toggle */}
            <div className="flex items-center gap-2 bg-muted/50 rounded-lg border px-2.5 sm:px-3 py-1.5 shadow-inner">
              <Label
                htmlFor="pmc-past-planned-toggle"
                className="text-[10px] font-black uppercase tracking-widest text-muted-foreground cursor-pointer whitespace-nowrap"
                title="Include planned TSS on past days without completed Garmin/actual logs"
              >
                past planned
              </Label>
              <SwitchWrapper>
                <Switch
                  id="pmc-past-planned-toggle"
                  checked={includePlannedInPast}
                  onCheckedChange={setIncludePlannedInPast}
                  size="sm"
                />
              </SwitchWrapper>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      {todayMetrics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 px-3 sm:px-5 pt-3 sm:pt-4">
          <div className="rounded-xl border bg-sky-500/5 p-2.5 sm:p-3">
            <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-sky-600 dark:text-sky-400">
              <span>fitness (ctl)</span>
              <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-black tracking-tight text-foreground">
              {todayMetrics.ctl.toFixed(1)}
            </div>
            <div className="text-[9px] sm:text-[10px] text-muted-foreground">
              {profile?.ctl_time_constant ?? 42}-day chronic load
            </div>
          </div>

          <div className="rounded-xl border bg-pink-500/5 p-2.5 sm:p-3">
            <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-pink-600 dark:text-pink-400">
              <span>fatigue (atl)</span>
              <Flame className="h-3.5 w-3.5 shrink-0" />
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-black tracking-tight text-foreground">
              {todayMetrics.atl.toFixed(1)}
            </div>
            <div className="text-[9px] sm:text-[10px] text-muted-foreground">
              {profile?.atl_time_constant ?? 7}-day acute load
            </div>
          </div>

          <div className="rounded-xl border bg-amber-500/5 p-2.5 sm:p-3">
            <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-amber-600 dark:text-amber-400">
              <span>form (tsb)</span>
              <Gauge className="h-3.5 w-3.5 shrink-0" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
                {todayMetrics.tsb > 0 ? '+' : ''}
                {todayMetrics.tsb.toFixed(1)}
              </span>
              {formStyle && (
                <span
                  className={`rounded-full px-1.5 sm:px-2 py-0.5 text-[8px] sm:text-[9px] font-black uppercase leading-tight ${formStyle.bg} ${formStyle.text}`}
                >
                  {todayMetrics.formStatus}
                </span>
              )}
            </div>
            <div className="text-[9px] sm:text-[10px] text-muted-foreground">
              yesterday&apos;s ctl − atl
            </div>
          </div>

          <div className="rounded-xl border bg-muted/30 p-2.5 sm:p-3">
            <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-muted-foreground">
              <span>7-day ramp</span>
              <Activity className="h-3.5 w-3.5 text-primary shrink-0" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
              <span
                className={`text-xl sm:text-2xl font-black tracking-tight ${
                  todayMetrics.rampRate > 8
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-foreground'
                }`}
              >
                {todayMetrics.rampRate > 0 ? '+' : ''}
                {todayMetrics.rampRate.toFixed(1)}
              </span>
              <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground">
                ctl/wk
              </span>
            </div>
            <div className="text-[9px] sm:text-[10px] text-muted-foreground">
              {rampLabel}
            </div>
          </div>
        </div>
      )}

      {/* Compact Interactive Horizontal Legend + Chart */}
      <div className="px-2.5 sm:px-5 pt-3 sm:pt-4 pb-4 sm:pb-5">
        <div className="mb-2.5 sm:mb-3 flex flex-wrap items-center gap-1.5 sm:gap-2 px-0.5">
          <button
            type="button"
            onClick={() => toggleSeries('ctl')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-all ${
              visibility.ctl
                ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                : 'border-border bg-muted/40 text-muted-foreground opacity-50'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-sky-500" />
            Fitness (CTL)
          </button>

          <button
            type="button"
            onClick={() => toggleSeries('atl')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-all ${
              visibility.atl
                ? 'border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300'
                : 'border-border bg-muted/40 text-muted-foreground opacity-50'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-pink-500" />
            Fatigue (ATL)
          </button>

          <button
            type="button"
            onClick={() => toggleSeries('tsb')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-all ${
              visibility.tsb
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-border bg-muted/40 text-muted-foreground opacity-50'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Form (TSB)
          </button>

          <button
            type="button"
            onClick={() => toggleSeries('dailyTss')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-all ${
              visibility.dailyTss
                ? 'border-slate-400/40 bg-slate-500/10 text-slate-700 dark:text-slate-300'
                : 'border-border bg-muted/40 text-muted-foreground opacity-50'
            }`}
          >
            <span className="h-2 w-2 rounded-sm bg-slate-400" />
            Daily TSS
          </button>

          {forecastHorizon !== 'off' && (
            <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground">
              <span className="inline-block w-4 border-t-2 border-dashed border-sky-500" />
              dashed = projected planned sessions
            </span>
          )}
        </div>

        <Suspense
          fallback={
            <div className="h-[360px] flex items-center justify-center text-muted-foreground text-xs lowercase">
              loading performance management chart...
            </div>
          }
        >
          <PmcChartInner
            seriesData={pmcSeries}
            todayStr={todayStr}
            visibility={visibility}
          />
        </Suspense>
      </div>
    </div>
  );
});
