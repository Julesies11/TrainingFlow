import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { addDays, format, parseISO, subDays } from 'date-fns';
import {
  AlertTriangle,
  Footprints,
  Gauge,
  Repeat,
  ShieldCheck,
} from 'lucide-react';
import { Event, Note, SportTypeRecord, Workout } from '@/types/training';
import {
  analyzeRunningInjuryRisk,
  isLandRunningSport,
} from '@/services/training/running-risk.utils';
import { Label } from '@/components/ui/label';
import { Switch, SwitchWrapper } from '@/components/ui/switch';
import type { RunningChartMode } from './running-injury-chart-inner';

const RunningInjuryChartInner = lazy(
  () => import('./running-injury-chart-inner'),
);

type RangeKey = '30d' | '90d' | '180d';
type ForecastHorizonKey = 'off' | '4w' | '12w' | 'all';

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
};

interface RunningInjuryChartWidgetProps {
  workouts: Workout[];
  events: Event[];
  notes?: Note[];
  sportMap: Map<string, SportTypeRecord>;
  embedded?: boolean;
}

export const RunningInjuryChartWidget = memo(function RunningInjuryChartWidget({
  workouts,
  events,
  notes = [],
  sportMap,
  embedded = false,
}: RunningInjuryChartWidgetProps) {
  const [mode, setMode] = useState<RunningChartMode>('sessions');
  const [range, setRange] = useState<RangeKey>('90d');
  const [forecastHorizon, setForecastHorizon] =
    useState<ForecastHorizonKey>('12w');
  const [showNotes, setShowNotes] = useState(true);

  const todayStr = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const hasRunSport = useMemo(
    () => Array.from(sportMap.values()).some((st) => isLandRunningSport(st)),
    [sportMap],
  );

  const analysis = useMemo(() => {
    const today = new Date();
    const startDate = format(subDays(today, RANGE_DAYS[range]), 'yyyy-MM-dd');
    let endDate = todayStr;

    if (forecastHorizon === 'all') {
      const maxCap = format(addDays(today, 365), 'yyyy-MM-dd');
      const minFuture = format(addDays(today, 28), 'yyyy-MM-dd');
      let latest = minFuture;
      for (const w of workouts) {
        if (
          isLandRunningSport(sportMap.get(w.sportTypeId)) &&
          w.date > latest &&
          w.date <= maxCap
        ) {
          latest = w.date;
        }
      }
      endDate = latest;
    } else if (forecastHorizon !== 'off') {
      endDate = format(
        addDays(today, FORECAST_DAYS[forecastHorizon]),
        'yyyy-MM-dd',
      );
    }

    return analyzeRunningInjuryRisk({
      workouts,
      events,
      sportMap,
      startDate,
      endDate,
      todayStr,
    });
  }, [workouts, events, sportMap, range, forecastHorizon, todayStr]);

  if (!hasRunSport) {
    if (!embedded) return null;
    return (
      <div className="p-6 text-center text-xs text-muted-foreground">
        Configure a land-running sport type (min/km) to track running-specific
        injury risk.
      </div>
    );
  }

  const is8020Ok = analysis.current7dHardPct <= 25;

  return (
    <div
      className={
        embedded
          ? 'w-full'
          : 'bg-card overflow-hidden rounded-2xl border shadow-sm w-full'
      }
    >
      {/* Header & Controls */}
      <div className="border-b bg-muted/20 px-3 py-3 sm:px-5 sm:py-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          <div>
            {!embedded && (
              <div className="flex items-center gap-2">
                <Footprints className="h-4 w-4 text-primary shrink-0" />
                <h3 className="text-sm sm:text-base md:text-lg font-black lowercase tracking-tight">
                  running injury risk monitor
                </h3>
              </div>
            )}
            <p className="text-[10px] sm:text-[11px] text-muted-foreground">
              Flags single-run distance spikes (&gt;10% above 30-day max, BJSM
              2025), 80/20 intensity overload, back-to-back hard days, and run
              ACWR.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
            {/* View Mode */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <button
                type="button"
                onClick={() => setMode('sessions')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'sessions'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                single-run spikes
              </button>
              <button
                type="button"
                onClick={() => setMode('weekly')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'weekly'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                weekly 80/20 &amp; acwr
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

            {/* Future Horizon */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <span className="px-1.5 text-[9px] font-black uppercase text-muted-foreground whitespace-nowrap shrink-0">
                future:
              </span>
              {(
                [
                  { key: 'off', label: 'off' },
                  { key: '4w', label: '+4w' },
                  { key: '12w', label: '+12w' },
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

            {/* Notes Toggle */}
            <div className="flex items-center gap-2 bg-muted/50 rounded-lg border px-2.5 sm:px-3 py-1.5 shadow-inner">
              <Label
                htmlFor="run-notes-toggle"
                className="text-[10px] font-black uppercase tracking-widest text-muted-foreground cursor-pointer whitespace-nowrap"
              >
                notes
              </Label>
              <SwitchWrapper>
                <Switch
                  id="run-notes-toggle"
                  checked={showNotes}
                  onCheckedChange={setShowNotes}
                  size="sm"
                />
              </SwitchWrapper>
            </div>
          </div>
        </div>
      </div>

      {/* Actionable Runner KPI Strip (2x2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 px-3 sm:px-5 pt-3 sm:pt-4">
        {/* Safe Next Long Run Cap */}
        <div className="rounded-xl border bg-emerald-500/5 p-2.5 sm:p-3">
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            <span>safe long-run cap</span>
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-black tracking-tight">
            {analysis.currentSafeCeilingKm > 0
              ? `${analysis.currentSafeCeilingKm.toFixed(1)} km`
              : '—'}
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground">
            +10% of 30d max ({analysis.current30dMaxKm.toFixed(1)} km)
          </div>
        </div>

        {/* Single-Run Spike Flags */}
        <div
          className={`rounded-xl border p-2.5 sm:p-3 ${
            analysis.upcomingSpikeCount > 0 || analysis.pastSpikeCount > 0
              ? 'border-red-500/25 bg-red-500/5'
              : 'bg-muted/20'
          }`}
        >
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            <span>single-run spikes</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 shrink-0 ${
                analysis.upcomingSpikeCount > 0 || analysis.pastSpikeCount > 0
                  ? 'text-red-500'
                  : 'text-muted-foreground'
              }`}
            />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-black tracking-tight">
              {analysis.pastSpikeCount}
            </span>
            <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground">
              past
            </span>
            {forecastHorizon !== 'off' && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[8px] sm:text-[9px] font-black uppercase ${
                  analysis.upcomingSpikeCount > 0
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {analysis.upcomingSpikeCount} planned
              </span>
            )}
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground truncate">
            {analysis.firstUpcomingRiskSession
              ? `Next risk: ${format(parseISO(analysis.firstUpcomingRiskSession.date), 'd MMM')} (${analysis.firstUpcomingRiskSession.distanceKm}k)`
              : 'No upcoming spikes flagged'}
          </div>
        </div>

        {/* 7-Day 80/20 Intensity Split */}
        <div
          className={`rounded-xl border p-2.5 sm:p-3 ${
            !is8020Ok ? 'border-amber-500/30 bg-amber-500/5' : 'bg-sky-500/5'
          }`}
        >
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-sky-600 dark:text-sky-400">
            <span>7d 80/20 split</span>
            <Gauge className="h-3.5 w-3.5 shrink-0" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-black tracking-tight">
              {100 - analysis.current7dHardPct}/{analysis.current7dHardPct}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[8px] sm:text-[9px] font-black uppercase ${
                is8020Ok
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {is8020Ok ? 'balanced' : 'high intensity'}
            </span>
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground">
            {analysis.current7dKm.toFixed(1)} km last 7d · target ≤20% hard
          </div>
        </div>

        {/* Run ACWR & Back-to-Back Hard Days */}
        <div className="rounded-xl border bg-muted/20 p-2.5 sm:p-3">
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            <span>run acwr &amp; b2b</span>
            <Repeat className="h-3.5 w-3.5 text-primary shrink-0" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span
              className={`text-xl sm:text-2xl font-black tracking-tight ${
                analysis.currentRunAcwr !== null &&
                analysis.currentRunAcwr >= 1.5
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-foreground'
              }`}
            >
              {analysis.currentRunAcwr !== null
                ? `${analysis.currentRunAcwr.toFixed(2)}×`
                : '—'}
            </span>
            <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground">
              {analysis.consecutiveHardCount} b2b hard
            </span>
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground">
            7d/28d run km · avoid &lt;48h hard days
          </div>
        </div>
      </div>

      {/* Chart + Compact Legend */}
      <div className="px-2.5 sm:px-5 pt-3 pb-4">
        <Suspense
          fallback={
            <div className="h-[260px] sm:h-[320px] flex items-center justify-center text-muted-foreground text-xs lowercase">
              loading running injury risk chart...
            </div>
          }
        >
          <RunningInjuryChartInner
            sessions={analysis.sessions}
            weekly={analysis.weekly}
            notes={notes}
            showNotes={showNotes}
            mode={mode}
          />
        </Suspense>

        {/* Flagged Runs Quick Breakdown (mobile-friendly chips) */}
        {mode === 'sessions' &&
          (() => {
            const flagged = analysis.sessions.filter(
              (s) => s.spikeLevel !== 'safe' || s.severity === 'danger',
            );
            if (flagged.length === 0) return null;
            return (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 px-0.5">
                <span className="text-[9px] font-black uppercase tracking-wider text-red-600 dark:text-red-400 mr-1">
                  flagged runs:
                </span>
                {flagged.slice(0, 6).map((s) => (
                  <span
                    key={s.id}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      s.severity === 'danger'
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <span>{format(parseISO(s.date), 'd MMM')}</span>
                    <span>·</span>
                    <span>{s.distanceKm.toFixed(1)}k</span>
                    {s.spikePct !== null && s.spikePct > 10 && (
                      <span className="font-black">(+{s.spikePct}%)</span>
                    )}
                    {s.isProjected && (
                      <span className="uppercase opacity-75">plan</span>
                    )}
                  </span>
                ))}
                {flagged.length > 6 && (
                  <span className="text-[9px] font-bold text-muted-foreground">
                    +{flagged.length - 6} more
                  </span>
                )}
              </div>
            );
          })()}

        <div className="mt-2 flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1.5 border-t pt-2.5 px-0.5 text-[9px] sm:text-[10px] font-semibold text-muted-foreground">
          {mode === 'sessions' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                Safe Run (≤ +10% of 30d max)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
                Planned Safe Run
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                Caution (+10–30% Spike / 1.64× Risk)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-red-500" />
                High Risk (&gt;30% Spike / ACWR ≥ 1.5)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-2 border-dashed border-emerald-600" />
                30-Day Safe Ceiling (+10%)
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
                Easy Run (L1–2, target ~80%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-orange-500" />
                Hard Run (L3–4, target ≤20%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-2 border-red-500" />
                Run Distance ACWR (Danger ≥ 1.5×)
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
