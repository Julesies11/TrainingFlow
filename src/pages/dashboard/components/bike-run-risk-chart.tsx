import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { addDays, format, parseISO, subDays } from 'date-fns';
import {
  AlertTriangle,
  Bike,
  Dumbbell,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import {
  Event,
  Note,
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { analyzeBikeRunRisk } from '@/services/training/bike-run-risk.utils';
import { isBikeSport } from '@/services/training/pace-utils';
import { getAcwrStatusColor } from '@/services/training/pmc.utils';
import { isLandRunningSport } from '@/services/training/running-risk.utils';
import { Label } from '@/components/ui/label';
import { Switch, SwitchWrapper } from '@/components/ui/switch';
import type { BikeRunChartMode } from './bike-run-risk-chart-inner';

const BikeRunRiskChartInner = lazy(() => import('./bike-run-risk-chart-inner'));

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

interface BikeRunRiskChartWidgetProps {
  workouts: Workout[];
  events: Event[];
  notes?: Note[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  embedded?: boolean;
}

export const BikeRunRiskChartWidget = memo(function BikeRunRiskChartWidget({
  workouts,
  events,
  notes = [],
  sportMap,
  userSettingsMap,
  profile,
  embedded = false,
}: BikeRunRiskChartWidgetProps) {
  const [mode, setMode] = useState<BikeRunChartMode>('combined');
  const [range, setRange] = useState<RangeKey>('90d');
  const [forecastHorizon, setForecastHorizon] =
    useState<ForecastHorizonKey>('12w');
  const [showNotes, setShowNotes] = useState(true);

  const todayStr = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const hasBothSports = useMemo(() => {
    const vals = Array.from(sportMap.values());
    return (
      vals.some((s) => isBikeSport(s.paceUnit)) &&
      vals.some((s) => isLandRunningSport(s))
    );
  }, [sportMap]);

  const analysis = useMemo(() => {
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
      endDate = latest;
    } else if (forecastHorizon !== 'off') {
      endDate = format(
        addDays(today, FORECAST_DAYS[forecastHorizon]),
        'yyyy-MM-dd',
      );
    }

    return analyzeBikeRunRisk({
      workouts,
      events,
      sportMap,
      userSettingsMap,
      profile,
      startDate,
      endDate,
      todayStr,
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
  ]);

  if (!hasBothSports) {
    return (
      <div className="p-6 text-center text-xs text-muted-foreground">
        Configure both Bike and Run sport types to track combined cycling &amp;
        running injury risk.
      </div>
    );
  }

  const acwrColor = getAcwrStatusColor(analysis.currentLowerLimbAcwrStatus);

  const wrapperClass = embedded
    ? 'w-full'
    : 'bg-card overflow-hidden rounded-2xl border shadow-sm w-full';

  return (
    <div className={wrapperClass}>
      {/* Controls Bar */}
      <div className="border-b bg-muted/20 px-3 py-3 sm:px-5 sm:py-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div>
            {!embedded && (
              <div className="flex items-center gap-2">
                <Bike className="h-4 w-4 text-amber-500 shrink-0" />
                <h3 className="text-sm sm:text-base md:text-lg font-black lowercase tracking-tight">
                  bike + run interaction &amp; injury risk
                </h3>
              </div>
            )}
            <p className="text-[10px] sm:text-[11px] text-muted-foreground">
              Monitors aerobic–musculoskeletal mismatch (Bike vs. Run CTL),
              high-risk bricks, 24h post-ride heavy-leg runs, and lower-limb
              ACWR.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* Mode */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <button
                type="button"
                onClick={() => setMode('combined')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'combined'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                combined load &amp; acwr
              </button>
              <button
                type="button"
                onClick={() => setMode('mismatch')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'mismatch'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                engine vs. chassis (ctl)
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

            {/* Future */}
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

            {/* Notes */}
            <div className="flex items-center gap-2 bg-muted/50 rounded-lg border px-2.5 py-1.5 shadow-inner">
              <Label
                htmlFor="bikerun-notes-toggle"
                className="text-[10px] font-black uppercase tracking-widest text-muted-foreground cursor-pointer whitespace-nowrap"
              >
                notes
              </Label>
              <SwitchWrapper>
                <Switch
                  id="bikerun-notes-toggle"
                  checked={showNotes}
                  onCheckedChange={setShowNotes}
                  size="sm"
                />
              </SwitchWrapper>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip (2x2 mobile / 4-col desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 px-3 sm:px-5 pt-3 sm:pt-4">
        {/* Lower-Limb ACWR */}
        <div className="rounded-xl border bg-muted/20 p-2.5 sm:p-3">
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            <span>bike+run acwr</span>
            <ShieldAlert
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: acwrColor.hex }}
            />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-black tracking-tight">
              {analysis.currentLowerLimbAcwr !== null
                ? `${analysis.currentLowerLimbAcwr.toFixed(2)}×`
                : '—'}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[8px] sm:text-[9px] font-black uppercase ${acwrColor.bg} ${acwrColor.text}`}
            >
              {analysis.currentLowerLimbAcwrStatus}
            </span>
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground">
            Combined lower-limb load
          </div>
        </div>

        {/* Engine vs Chassis Mismatch */}
        <div
          className={`rounded-xl border p-2.5 sm:p-3 ${
            analysis.mismatchStatus === 'High Structural Mismatch'
              ? 'border-red-500/25 bg-red-500/5'
              : analysis.mismatchStatus === 'Bike-Heavy Caution'
                ? 'border-amber-500/25 bg-amber-500/5'
                : 'bg-sky-500/5'
          }`}
        >
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <span>engine / chassis</span>
            <Scale className="h-3.5 w-3.5 shrink-0" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-black tracking-tight">
              {analysis.currentMismatchRatio !== null
                ? `${analysis.currentMismatchRatio.toFixed(1)}×`
                : '—'}
            </span>
            <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground">
              {analysis.mismatchStatus}
            </span>
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground">
            Bike CTL {analysis.currentBikeCtl.toFixed(0)} vs Run CTL{' '}
            {analysis.currentRunCtl.toFixed(0)}
          </div>
        </div>

        {/* Brick & 24h Heavy-Leg Flags */}
        <div
          className={`rounded-xl border p-2.5 sm:p-3 ${
            analysis.upcomingAlertCount > 0 || analysis.pastAlertCount > 0
              ? 'border-red-500/25 bg-red-500/5'
              : 'bg-muted/20'
          }`}
        >
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            <span>brick / heavy-leg</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 shrink-0 ${
                analysis.upcomingAlertCount > 0 || analysis.pastAlertCount > 0
                  ? 'text-red-500'
                  : 'text-muted-foreground'
              }`}
            />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-black tracking-tight">
              {analysis.pastAlertCount}
            </span>
            <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground">
              past
            </span>
            {forecastHorizon !== 'off' && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[8px] sm:text-[9px] font-black uppercase ${
                  analysis.upcomingAlertCount > 0
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {analysis.upcomingAlertCount} planned
              </span>
            )}
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground truncate">
            {analysis.firstUpcomingAlert
              ? `Next: ${format(parseISO(analysis.firstUpcomingAlert.date), 'd MMM')} (${analysis.firstUpcomingAlert.title})`
              : 'No risky bricks / <24h runs'}
          </div>
        </div>

        {/* Strength Buffer */}
        <div
          className={`rounded-xl border p-2.5 sm:p-3 ${
            !analysis.strengthBufferOk
              ? 'border-amber-500/30 bg-amber-500/5'
              : 'bg-emerald-500/5'
          }`}
        >
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            <span>strength buffer</span>
            <Dumbbell className="h-3.5 w-3.5 shrink-0" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-black tracking-tight">
              {analysis.avgWeeklyStrength4w.toFixed(1)}×
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[8px] sm:text-[9px] font-black uppercase ${
                analysis.strengthBufferOk
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {analysis.strengthBufferOk ? 'protected' : 'add strength'}
            </span>
          </div>
          <div className="text-[9px] sm:text-[10px] text-muted-foreground">
            4-wk avg gym/wk for tendons
          </div>
        </div>
      </div>

      {/* Chart + Flagged Alerts Strip */}
      <div className="px-2.5 sm:px-5 pt-3 pb-4">
        <Suspense
          fallback={
            <div className="h-[260px] sm:h-[320px] flex items-center justify-center text-muted-foreground text-xs lowercase">
              loading bike + run monitor...
            </div>
          }
        >
          <BikeRunRiskChartInner
            daily={analysis.daily}
            weekly={analysis.weekly}
            notes={notes}
            showNotes={showNotes}
            todayStr={todayStr}
            mode={mode}
          />
        </Suspense>

        {analysis.alerts.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 px-0.5">
            <span className="text-[9px] font-black uppercase tracking-wider text-red-600 dark:text-red-400 mr-1">
              flagged interactions:
            </span>
            {analysis.alerts.slice(0, 6).map((a) => (
              <span
                key={a.id}
                title={`${a.detail} — ${a.advice}`}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                  a.severity === 'danger'
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                <span>{format(parseISO(a.date), 'd MMM')}</span>
                <span>·</span>
                <span>
                  {a.type === 'high_risk_brick'
                    ? 'High-Risk Brick'
                    : '24h Heavy-Leg Run'}
                </span>
                {a.isProjected && (
                  <span className="uppercase opacity-75">plan</span>
                )}
              </span>
            ))}
            {analysis.alerts.length > 6 && (
              <span className="text-[9px] font-bold text-muted-foreground">
                +{analysis.alerts.length - 6} more
              </span>
            )}
          </div>
        )}

        {/* Compact Legend */}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1.5 border-t pt-2.5 px-0.5 text-[9px] sm:text-[10px] font-semibold text-muted-foreground">
          {mode === 'combined' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                Weekly Bike TSS
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                Weekly Run TSS
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-2 border-red-500" />
                Bike+Run ACWR (Danger ≥ 1.5×)
              </span>
              <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                <span className="h-2 w-2 rounded-full bg-red-600" />
                Red dot = Brick / Heavy-Leg / Dual-Spike Week
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-2 border-amber-500" />
                Bike CTL (Cardio Engine)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-2 border-sky-500" />
                Run CTL (Impact Chassis)
              </span>
              <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                <span className="h-2 w-2 rounded-full bg-red-500" />
                Red dot = High-Risk Brick / 24h Heavy-Leg Run
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
