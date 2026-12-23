import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  Activity,
  ArrowRight,
  HeartPulse,
  RefreshCw,
  Save,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useSupabaseUserId } from '@/hooks/use-supabase-user';
import {
  useCreateWorkoutsBulk,
  useProfile,
  useRecalculateDailyMetrics,
  useSportTypes,
  useUpdateProfile,
  useUserSportSettings,
  useWorkouts,
} from '@/hooks/use-training-data';
import { dailyMetricsApi } from '@/services/api/training';
import {
  buildSportMap,
  buildUserSettingsMap,
} from '@/services/training/effort-colors';
import { calculatePmcSeries } from '@/services/training/pmc.utils';
import { resolveWorkoutTSS } from '@/services/training/tss.utils';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch, SwitchWrapper } from '@/components/ui/switch';

export function SettingsPage() {
  const userId = useSupabaseUserId();
  const { data: profile, isLoading: loadingProfile } = useProfile();
  const { data: sportTypes = [] } = useSportTypes();
  const { data: userSettings = [] } = useUserSportSettings();
  const { data: workouts = [] } = useWorkouts();
  const updateProfile = useUpdateProfile();
  const bulkUpdateWorkouts = useCreateWorkoutsBulk();
  const recalculateDailyMetrics = useRecalculateDailyMetrics();

  const [maxHr, setMaxHr] = useState('');
  const [restingHr, setRestingHr] = useState('');
  const [lthrBpm, setLthrBpm] = useState('');
  const [ctlTC, setCtlTC] = useState('42');
  const [atlTC, setAtlTC] = useState('7');
  const [initialCtl, setInitialCtl] = useState('0');
  const [initialAtl, setInitialAtl] = useState('0');
  const [pmcStartDate, setPmcStartDate] = useState('');
  const [preferGarminTss, setPreferGarminTss] = useState(true);
  const [isRecalculating, setIsRecalculating] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setMaxHr(profile.max_hr ? String(profile.max_hr) : '');
    setRestingHr(profile.resting_hr ? String(profile.resting_hr) : '');
    setLthrBpm(profile.lthr_bpm ? String(profile.lthr_bpm) : '');
    setCtlTC(String(profile.ctl_time_constant ?? 42));
    setAtlTC(String(profile.atl_time_constant ?? 7));
    setInitialCtl(String(profile.initial_ctl ?? 0));
    setInitialAtl(String(profile.initial_atl ?? 0));
    setPmcStartDate(profile.pmc_start_date || '');
    setPreferGarminTss(profile.prefer_garmin_tss ?? true);
  }, [profile]);

  const sportMap = useMemo(() => buildSportMap(sportTypes), [sportTypes]);
  const userSettingsMap = useMemo(
    () => buildUserSettingsMap(userSettings),
    [userSettings],
  );

  const handleSave = () => {
    const toInt = (v: string) => {
      const n = parseInt(v, 10);
      return !isNaN(n) && n > 0 ? n : undefined;
    };
    const toFloat = (v: string) => {
      const n = parseFloat(v);
      return !isNaN(n) && n >= 0 ? n : 0;
    };

    updateProfile.mutate(
      {
        max_hr: toInt(maxHr),
        resting_hr: toInt(restingHr),
        lthr_bpm: toInt(lthrBpm),
        ctl_time_constant: Math.max(parseInt(ctlTC, 10) || 42, 7),
        atl_time_constant: Math.max(parseInt(atlTC, 10) || 1, 1),
        initial_ctl: toFloat(initialCtl),
        initial_atl: toFloat(initialAtl),
        pmc_start_date: pmcStartDate || undefined,
        prefer_garmin_tss: preferGarminTss,
      },
      {
        onSuccess: () => {
          toast.success('Training load & physiology settings saved');
          recalculateDailyMetrics.mutate(undefined, {
            onError: () => {
              // Silent if RPC not yet deployed
            },
          });
        },
        onError: () => {
          toast.error('Failed to save settings');
        },
      },
    );
  };

  const handleRecalculateHistorical = async () => {
    if (!userId) return;
    setIsRecalculating(true);
    try {
      const updatedWorkouts = workouts
        .filter((w) => !w.actualTSSManual || !w.plannedTSSManual)
        .map((w) => {
          const st = sportMap.get(w.sportTypeId);
          const us = userSettingsMap.get(w.sportTypeId);
          const resolved = resolveWorkoutTSS(w, st, us, profile);
          return {
            ...w,
            plannedTSS: w.plannedTSSManual ? w.plannedTSS : resolved.plannedTSS,
            actualTSS: w.actualTSSManual
              ? w.actualTSS
              : resolved.isCompleted
                ? resolved.actualTSS
                : w.actualTSS,
            intensityFactor: resolved.intensityFactor,
            tssMethod:
              w.actualTSSManual || w.tssMethod === 'manual'
                ? w.tssMethod
                : resolved.methodUsed,
          };
        });

      if (updatedWorkouts.length > 0) {
        await bulkUpdateWorkouts.mutateAsync(updatedWorkouts);
      }

      // Persist daily metrics via RPC, with client-side upsert fallback
      try {
        await dailyMetricsApi.recalculate(userId);
      } catch {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const earliest =
          updatedWorkouts.length > 0
            ? updatedWorkouts.reduce(
                (min, w) => (w.date < min ? w.date : min),
                todayStr,
              )
            : todayStr;
        const series = calculatePmcSeries({
          workouts: updatedWorkouts.length > 0 ? updatedWorkouts : workouts,
          sportMap,
          userSettingsMap,
          profile,
          startDate: earliest,
          endDate: todayStr,
          todayStr,
        });
        await dailyMetricsApi.upsertBulk(
          userId,
          series.map((p) => ({
            date: p.date,
            tss: p.actualTss,
            plannedTss: p.plannedTss,
            ctl: p.ctl,
            atl: p.atl,
            tsb: p.tsb,
            rampRate: p.rampRate,
          })),
        );
      }

      toast.success(
        `Recalculated TSS across ${updatedWorkouts.length} sessions and refreshed PMC metrics`,
      );
    } catch (err) {
      console.error('Failed to recalculate historical TSS:', err);
      toast.error('Failed to recalculate historical TSS');
    } finally {
      setIsRecalculating(false);
    }
  };

  if (loadingProfile) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="text-muted-foreground text-sm">Loading settings...</div>
      </div>
    );
  }

  return (
    <div className="container-fixed">
      <div className="flex flex-col gap-6 py-5 px-4 max-w-4xl">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl lg:text-3xl font-black lowercase tracking-tight">
              training zones &amp; load settings
            </h1>
            <p className="text-muted-foreground text-xs sm:text-sm">
              Configure physiological baselines and TrainingPeaks-style PMC
              (CTL / ATL / TSB) calibration.
            </p>
          </div>
          <Button
            onClick={handleSave}
            disabled={updateProfile.isPending}
            className="gap-2 text-xs font-black lowercase self-start sm:self-auto"
          >
            <Save className="h-4 w-4" />
            {updateProfile.isPending ? 'saving...' : 'save settings'}
          </Button>
        </header>

        {/* Quick Link to Sport-Specific Thresholds */}
        <Card className="border-primary/25 bg-primary/5">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Activity className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-black lowercase">
                  per-sport thresholds (ftp, threshold pace, css)
                </div>
                <p className="text-xs text-muted-foreground">
                  Set Cycling FTP (watts), Run Threshold Pace (min/km), Swim CSS
                  (min/100m), and effort-level Intensity Factors per sport.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              asChild
              className="gap-1.5 text-xs font-bold lowercase shrink-0"
            >
              <Link to="/account/sport-types">
                configure sports
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        {/* Heart Rate Baselines */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-black lowercase flex items-center gap-2">
              <HeartPulse className="h-4 w-4 text-rose-500" />
              global heart rate baselines
            </CardTitle>
            <CardDescription className="text-xs">
              Used for hrTSS calculations when power or threshold pace data is
              unavailable, or when no sport-specific LTHR is set.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label
                htmlFor="lthr-bpm"
                className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
              >
                Lactate Threshold HR (LTHR)
              </Label>
              <Input
                id="lthr-bpm"
                type="number"
                min={100}
                max={220}
                placeholder="e.g. 170"
                value={lthrBpm}
                onChange={(e) => setLthrBpm(e.target.value)}
              />
              <p className="text-[10px] text-muted-foreground">
                60 min at LTHR = 100 hrTSS
              </p>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="resting-hr"
                className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
              >
                Resting HR (bpm)
              </Label>
              <Input
                id="resting-hr"
                type="number"
                min={30}
                max={110}
                placeholder="e.g. 50"
                value={restingHr}
                onChange={(e) => setRestingHr(e.target.value)}
              />
              <p className="text-[10px] text-muted-foreground">
                Improves HR Reserve accuracy
              </p>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="max-hr"
                className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
              >
                Max HR (bpm)
              </Label>
              <Input
                id="max-hr"
                type="number"
                min={130}
                max={230}
                placeholder="e.g. 192"
                value={maxHr}
                onChange={(e) => setMaxHr(e.target.value)}
              />
              <p className="text-[10px] text-muted-foreground">
                Reference ceiling for HR zones
              </p>
            </div>
          </CardContent>
        </Card>

        {/* PMC Calibration */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-black lowercase flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              performance management chart (pmc) calibration
            </CardTitle>
            <CardDescription className="text-xs">
              Standard TrainingPeaks constants are 42 days for Fitness (CTL) and
              7 days for Fatigue (ATL). Seed your initial CTL/ATL if migrating
              existing history.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <Label
                  htmlFor="ctl-tc"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
                >
                  CTL Constant (days)
                </Label>
                <Input
                  id="ctl-tc"
                  type="number"
                  min={7}
                  max={90}
                  value={ctlTC}
                  onChange={(e) => setCtlTC(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="atl-tc"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
                >
                  ATL Constant (days)
                </Label>
                <Input
                  id="atl-tc"
                  type="number"
                  min={2}
                  max={21}
                  value={atlTC}
                  onChange={(e) => setAtlTC(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="initial-ctl"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
                >
                  Initial Fitness (CTL)
                </Label>
                <Input
                  id="initial-ctl"
                  type="number"
                  min={0}
                  max={250}
                  step="0.5"
                  value={initialCtl}
                  onChange={(e) => setInitialCtl(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="initial-atl"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
                >
                  Initial Fatigue (ATL)
                </Label>
                <Input
                  id="initial-atl"
                  type="number"
                  min={0}
                  max={250}
                  step="0.5"
                  value={initialAtl}
                  onChange={(e) => setInitialAtl(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t">
              <div className="space-y-1.5">
                <Label
                  htmlFor="pmc-start"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
                >
                  PMC Start Date (Optional)
                </Label>
                <Input
                  id="pmc-start"
                  type="date"
                  value={pmcStartDate}
                  onChange={(e) => setPmcStartDate(e.target.value)}
                />
                <p className="text-[10px] text-muted-foreground">
                  Date when Initial CTL/ATL applies. Leave blank to start from
                  earliest workout.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-xl border bg-muted/30 p-4">
                <div className="pr-4">
                  <Label
                    htmlFor="prefer-garmin-tss"
                    className="text-xs font-black lowercase cursor-pointer"
                  >
                    prefer garmin native tss
                  </Label>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Use Garmin&apos;s exported Training Stress Score® when
                    present; otherwise compute from your TrainingFlow thresholds
                    (Power &gt; Pace &gt; HR &gt; Effort).
                  </p>
                </div>
                <SwitchWrapper>
                  <Switch
                    id="prefer-garmin-tss"
                    checked={preferGarminTss}
                    onCheckedChange={setPreferGarminTss}
                  />
                </SwitchWrapper>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Historical Recalculation */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-black lowercase flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-primary" />
              recalculate historical tss &amp; pmc
            </CardTitle>
            <CardDescription className="text-xs">
              Updated your FTP, Threshold Pace, CSS, or LTHR? Re-run TSS
              calculations across all auto-calculated workouts (manual overrides
              are preserved) and sync daily PMC metrics.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground">
              Total workouts in history:{' '}
              <span className="font-bold text-foreground">
                {workouts.length}
              </span>
            </div>
            <Button
              variant="outline"
              onClick={handleRecalculateHistorical}
              disabled={isRecalculating}
              className="gap-2 text-xs font-black lowercase"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRecalculating ? 'animate-spin' : ''}`}
              />
              {isRecalculating
                ? 'recalculating...'
                : 'recalculate historical tss'}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
