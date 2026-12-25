import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, RotateCcw } from 'lucide-react';
import {
  SportTypeRecord,
  TssMethod,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { evaluatePlannedSessionRisks } from '@/services/training/bike-run-risk.utils';
import { formatDateToLocalISO } from '@/services/training/calendar.utils';
import {
  buildSportMap,
  getEffortColor,
} from '@/services/training/effort-colors';
import {
  isWorkoutCompleted,
  resolveWorkoutTSS,
} from '@/services/training/tss.utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { EffortIntensityGrid } from '../../_shared/components/effort-intensity-grid';
import { SportSelector } from '../../_shared/components/sport-selector';
import { WorkoutMetricsFields } from '../../_shared/components/workout-metrics-fields';

interface WorkoutDialogProps {
  workout: Partial<Workout>;
  sportTypes: SportTypeRecord[];
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  existingWorkouts: Workout[];
  onSave: (w: Partial<Workout>) => void;
  onSaveBulk?: (ws: Partial<Workout>[]) => void;
  onDelete?: (id: string, mode: 'single' | 'future') => void;
  onDeletePlan?: (planId: string) => void;
  onSwitchToNote?: () => void;
  onCancel: () => void;
  hideDate?: boolean;
  isTemplateMode?: boolean;
  totalWeeks?: number;
}

const DAYS_OF_WEEK = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
  { value: '7', label: 'Sunday' },
];

export function WorkoutDialog({
  workout: initialWorkout,
  sportTypes,
  userSettingsMap,
  profile,
  existingWorkouts,
  onSave,
  onSaveBulk,
  onDelete,
  onDeletePlan,
  onSwitchToNote,
  onCancel,
  hideDate,
  isTemplateMode = false,
  totalWeeks = 4,
}: WorkoutDialogProps) {
  const isExisting = existingWorkouts.some((w) => w.id === initialWorkout.id);

  const [workout, setWorkout] = useState<Partial<Workout>>(() => {
    const baseDate = initialWorkout.date || formatDateToLocalISO(new Date());

    // For template mode, if week/day are missing, derive them from the date
    let weekNumber = initialWorkout.weekNumber;
    let dayOfWeek = initialWorkout.dayOfWeek;

    if (
      isTemplateMode &&
      (weekNumber === undefined || dayOfWeek === undefined)
    ) {
      const date = new Date(baseDate.replace(/-/g, '/'));
      // This logic should match getCoordinatesFromDate in TemplateBuilderDialog
      // assuming the base year is 2024 and Jan 1 is Monday.
      const dummyBase = new Date(2024, 0, 1);
      const diffDays = Math.floor(
        (date.getTime() - dummyBase.getTime()) / (1000 * 60 * 60 * 24),
      );
      weekNumber = Math.floor(diffDays / 7) + 1;
      dayOfWeek = date.getDay();
      if (dayOfWeek === 0) dayOfWeek = 7;
    }

    return {
      ...initialWorkout,
      id: initialWorkout.id,
      date: baseDate,
      sportTypeId: initialWorkout.sportTypeId || sportTypes[0]?.id || '',
      title: initialWorkout.title || '',
      description: initialWorkout.description || '',
      plannedDurationMinutes: initialWorkout.plannedDurationMinutes ?? 60,
      plannedDistanceKilometers: initialWorkout.plannedDistanceKilometers ?? 0,
      effortLevel: initialWorkout.effortLevel ?? 2,
      isKeyWorkout: initialWorkout.isKeyWorkout ?? false,
      intervals: initialWorkout.intervals || [],
      order: initialWorkout.order || Date.now(),
      recurrenceId: initialWorkout.recurrenceId,
      recurrenceRule: initialWorkout.recurrenceRule,
      tssMethod: initialWorkout.tssMethod || 'auto',
      plannedTSSManual: initialWorkout.plannedTSSManual || false,
      actualTSSManual: initialWorkout.actualTSSManual || false,
      weekNumber: weekNumber || 1,
      dayOfWeek: dayOfWeek || 1,
    };
  });

  const getDateFromCoordinates = (weekNum: number, dayOf: number) => {
    const dummyBase = new Date(2024, 0, 1); // Monday, Jan 1, 2024
    const totalDays = (weekNum - 1) * 7 + (dayOf - 1);
    const targetDate = new Date(
      dummyBase.getTime() + totalDays * 24 * 60 * 60 * 1000,
    );
    return formatDateToLocalISO(targetDate);
  };

  const [isRecurring, setIsRecurring] = useState(!!initialWorkout.recurrenceId);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeletingPlan, setIsDeletingPlan] = useState(false);
  const [isDuplicated, setIsDuplicated] = useState(false);
  const [showExtendSeries, setShowExtendSeries] = useState(false);
  const [extendWeeks, setExtendWeeks] = useState(4);
  const [recurrenceConfig, setRecurrenceConfig] = useState<{
    endType: 'count' | 'date';
    endValue: number | string;
  }>({ endType: 'count', endValue: 6 });

  const selectedSport = useMemo(() => {
    return sportTypes.find((st) => st.id === workout.sportTypeId);
  }, [workout.sportTypeId, sportTypes]);

  const sportMap = useMemo(() => buildSportMap(sportTypes), [sportTypes]);
  const userSettings = userSettingsMap.get(workout.sportTypeId || '');

  const resolvedTss = useMemo(
    () => resolveWorkoutTSS(workout, selectedSport, userSettings, profile),
    [workout, selectedSport, userSettings, profile],
  );
  const completed = useMemo(() => isWorkoutCompleted(workout), [workout]);

  const riskAlerts = useMemo(() => {
    if (isTemplateMode) return [];
    return evaluatePlannedSessionRisks({
      candidate: workout,
      existingWorkouts,
      sportMap,
      userSettingsMap,
      profile,
    });
  }, [
    isTemplateMode,
    workout,
    existingWorkouts,
    sportMap,
    userSettingsMap,
    profile,
  ]);

  // Get recurring series info
  const seriesInfo = useMemo(() => {
    if (!workout.recurrenceId || isDuplicated) return null;

    const seriesWorkouts = existingWorkouts
      .filter((w) => w.recurrenceId === workout.recurrenceId)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (seriesWorkouts.length === 0) return null;

    return {
      totalCount: seriesWorkouts.length,
      startDate: seriesWorkouts[0].date,
      endDate: seriesWorkouts[seriesWorkouts.length - 1].date,
      currentIndex: seriesWorkouts.findIndex((w) => w.id === workout.id) + 1,
    };
  }, [workout.recurrenceId, workout.id, existingWorkouts, isDuplicated]);

  const headerColor = getEffortColor(
    selectedSport,
    workout.effortLevel || 1,
    userSettings,
  );

  const handleDuplicate = () => {
    setWorkout({
      ...workout,
      id: undefined,
      recurrenceId: undefined,
      recurrenceRule: undefined,
      order: Date.now(),
    });
    setIsRecurring(false);
    setIsDuplicated(true);
  };

  const handleExtendSeries = () => {
    if (!workout.recurrenceId || !seriesInfo) return;

    const instances: Partial<Workout>[] = [];
    const lastDate = new Date(seriesInfo.endDate.replace(/-/g, '/'));

    for (let i = 1; i <= extendWeeks; i++) {
      const d = new Date(lastDate);
      d.setDate(d.getDate() + i * 7);
      instances.push({
        ...workout,
        id: undefined,
        date: formatDateToLocalISO(d),
        recurrenceId: workout.recurrenceId,
        recurrenceRule: workout.recurrenceRule,
        order: Date.now() + i,
      });
    }

    onSaveBulk?.(instances);
    setShowExtendSeries(false);
  };

  const handleSave = () => {
    const workoutWithTss: Partial<Workout> = {
      ...workout,
      plannedTSS: workout.plannedTSSManual
        ? workout.plannedTSS
        : resolvedTss.plannedTSS,
      actualTSS: completed
        ? workout.actualTSSManual
          ? workout.actualTSS
          : resolvedTss.actualTSS
        : workout.actualTSS,
      intensityFactor: resolvedTss.intensityFactor,
      tssMethod: workout.tssMethod || resolvedTss.methodUsed,
    };

    if (isRecurring && !workoutWithTss.recurrenceId) {
      if (workoutWithTss.id && isExisting && onDelete) {
        onDelete(workoutWithTss.id, 'single');
      }
      const instances: Partial<Workout>[] = [];
      const recId = `rec-${Date.now()}`;
      const startDate = new Date(workoutWithTss.date!.replace(/-/g, '/'));
      const count =
        recurrenceConfig.endType === 'count'
          ? Number(recurrenceConfig.endValue)
          : 52;
      for (let i = 0; i < count; i++) {
        const d = new Date(startDate);
        d.setDate(d.getDate() + i * 7);
        instances.push({
          ...workoutWithTss,
          id: undefined,
          date: formatDateToLocalISO(d),
          recurrenceId: recId,
          recurrenceRule: {
            frequency: 'weekly',
            endType: recurrenceConfig.endType,
            endValue: recurrenceConfig.endValue,
          },
          order: Date.now() + i,
        });
      }
      onSaveBulk?.(instances);
    } else {
      onSave(workoutWithTss);
    }
  };

  const dialogTitle = isDuplicated
    ? 'duplicate session'
    : isExisting
      ? 'edit session'
      : 'new session';

  return (
    <Dialog open={true} onOpenChange={() => onCancel()}>
      <DialogContent className="max-w-full sm:max-w-2xl w-full h-[100dvh] sm:h-auto sm:max-h-[95vh] flex flex-col p-0 overflow-hidden bg-background top-0 left-0 translate-x-0 translate-y-0 sm:top-[50%] sm:left-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] border-0 sm:border rounded-none sm:rounded-xl">
        {/* Color bar */}
        <div
          className="h-2 shrink-0"
          style={{ backgroundColor: headerColor }}
        />

        <div className="flex flex-col grow overflow-hidden">
          <DialogHeader className="shrink-0 px-6 pt-5 pb-0 mb-0">
            <DialogTitle className="text-2xl font-black tracking-tight lowercase">
              {dialogTitle}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Create, edit, or duplicate a training session on your calendar.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="grow overflow-y-auto scrollable-y px-6 pb-4 pt-0">
            {isDuplicated && (
              <div className="mb-6 rounded-xl border border-primary/30 bg-primary/10 p-4 text-center">
                <p className="text-primary text-xs font-bold lowercase">
                  this is a duplicated session. please select a new{' '}
                  {isTemplateMode ? 'week/day' : 'date'} and save.
                </p>
              </div>
            )}

            {riskAlerts.length > 0 && (
              <div className="mb-5 space-y-2">
                {riskAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                      alert.severity === 'danger'
                        ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-black uppercase tracking-wide text-[10px]">
                        {alert.title} —{' '}
                        <span className="font-semibold normal-case">
                          {alert.detail}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-90 leading-snug">
                        {alert.advice}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
              {/* Left column */}
              <div className="space-y-6">
                {/* Date / Week selection (at the top) */}
                {isTemplateMode ? (
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label
                        htmlFor="weekNumber"
                        className="text-muted-foreground ml-1 text-[10px] font-black uppercase tracking-widest"
                      >
                        week number
                      </Label>
                      <Input
                        id="weekNumber"
                        type="number"
                        min="1"
                        max={totalWeeks}
                        value={workout.weekNumber}
                        className={
                          isDuplicated
                            ? 'border-primary ring-primary/20 ring-2'
                            : ''
                        }
                        onChange={(e) => {
                          const val = parseInt(e.target.value) || 1;
                          const newDate = getDateFromCoordinates(
                            val,
                            workout.dayOfWeek || 1,
                          );
                          setWorkout({
                            ...workout,
                            weekNumber: val,
                            date: newDate,
                          });
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label
                        htmlFor="dayOfWeek"
                        className="text-muted-foreground ml-1 text-[10px] font-black uppercase tracking-widest"
                      >
                        day of week
                      </Label>
                      <Select
                        value={workout.dayOfWeek?.toString()}
                        onValueChange={(val) => {
                          const dayVal = parseInt(val) || 1;
                          const newDate = getDateFromCoordinates(
                            workout.weekNumber || 1,
                            dayVal,
                          );
                          setWorkout({
                            ...workout,
                            dayOfWeek: dayVal,
                            date: newDate,
                          });
                        }}
                      >
                        <SelectTrigger
                          id="dayOfWeek"
                          className={
                            isDuplicated
                              ? 'border-primary ring-primary/20 ring-2'
                              : ''
                          }
                        >
                          <SelectValue placeholder="Select day" />
                        </SelectTrigger>
                        <SelectContent>
                          {DAYS_OF_WEEK.map((day) => (
                            <SelectItem key={day.value} value={day.value}>
                              {day.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ) : (
                  !hideDate && (
                    <div>
                      <Label
                        htmlFor="scheduleDate"
                        className="text-muted-foreground mb-2 ml-1 text-[10px] font-black uppercase tracking-widest"
                      >
                        schedule date
                      </Label>
                      <Input
                        id="scheduleDate"
                        type="date"
                        value={workout.date}
                        className={
                          isDuplicated
                            ? 'border-primary ring-primary/20 ring-2'
                            : ''
                        }
                        onChange={(e) =>
                          setWorkout({ ...workout, date: e.target.value })
                        }
                      />
                    </div>
                  )
                )}

                {/* Recurring Series Info */}
                {seriesInfo && (
                  <div className="bg-primary/10 dark:bg-primary/20 space-y-3 rounded-2xl border border-primary/30 p-4">
                    <div className="flex items-center justify-between">
                      <Label className="text-primary text-[10px] font-black uppercase tracking-widest">
                        recurring series
                      </Label>
                      <span className="text-primary text-xs font-bold">
                        {seriesInfo.currentIndex} of {seriesInfo.totalCount}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-muted-foreground text-[9px] font-bold uppercase">
                          Start
                        </div>
                        <div className="font-semibold">
                          {new Date(seriesInfo.startDate).toLocaleDateString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-[9px] font-bold uppercase">
                          End
                        </div>
                        <div className="font-semibold">
                          {new Date(seriesInfo.endDate).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowExtendSeries(!showExtendSeries)}
                      className="w-full text-[10px] font-bold"
                    >
                      {showExtendSeries ? 'cancel extend' : 'extend series'}
                    </Button>
                    {showExtendSeries && (
                      <div className="space-y-2">
                        <Label className="text-[9px] font-bold uppercase">
                          Add weeks
                        </Label>
                        <div className="flex gap-2">
                          <Input
                            type="number"
                            min="1"
                            max="52"
                            value={extendWeeks}
                            onChange={(e) =>
                              setExtendWeeks(Number(e.target.value))
                            }
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleExtendSeries}
                            className="text-[10px] font-bold"
                          >
                            add
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Sport selector */}
                <div className="bg-muted/50 space-y-4 rounded-2xl border p-5">
                  <SportSelector
                    sportTypes={sportTypes}
                    selectedSportId={workout.sportTypeId || ''}
                    onSelect={(id) =>
                      setWorkout({ ...workout, sportTypeId: id })
                    }
                    onSwitchToNote={onSwitchToNote}
                    label="sport type"
                  />

                  <EffortIntensityGrid
                    selectedSport={selectedSport}
                    userSettings={userSettings}
                    currentLevel={workout.effortLevel || 1}
                    onSelect={(level) =>
                      setWorkout({ ...workout, effortLevel: level })
                    }
                  />
                </div>

                {/* Recurrence */}
                <div className="space-y-4">
                  <div className="bg-primary/5 space-y-3 rounded-2xl border p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-primary text-[10px] font-black uppercase tracking-widest">
                        recurring series
                      </span>
                      <Switch
                        checked={isRecurring}
                        onCheckedChange={setIsRecurring}
                      />
                    </div>
                    {isRecurring && !workout.recurrenceId && (
                      <div className="flex items-center gap-3 border-t pt-3">
                        <span className="text-muted-foreground shrink-0 text-[10px] font-bold uppercase">
                          repeat for
                        </span>
                        <Input
                          type="number"
                          min="1"
                          max="52"
                          value={recurrenceConfig.endValue}
                          onChange={(e) =>
                            setRecurrenceConfig({
                              ...recurrenceConfig,
                              endValue: Number(e.target.value),
                            })
                          }
                          className="w-20"
                        />
                        <span className="text-muted-foreground text-[10px] font-bold uppercase">
                          weeks
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right column */}
              <div className="space-y-6">
                <WorkoutMetricsFields
                  selectedSport={selectedSport}
                  plannedDistanceKilometers={
                    workout.plannedDistanceKilometers || 0
                  }
                  plannedDurationMinutes={workout.plannedDurationMinutes || 0}
                  onDistanceChange={(val) =>
                    setWorkout({ ...workout, plannedDistanceKilometers: val })
                  }
                  onDurationChange={(val) =>
                    setWorkout({ ...workout, plannedDurationMinutes: val })
                  }
                />

                {/* Training Stress Score (TSS) Panel */}
                <div className="rounded-2xl border bg-muted/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-primary" />
                      <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                        training stress (tss)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[9px] font-black uppercase text-primary">
                        {resolvedTss.badge}
                      </span>
                      {resolvedTss.intensityFactor !== undefined &&
                        resolvedTss.intensityFactor > 0 && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[9px] font-bold text-muted-foreground">
                            IF {resolvedTss.intensityFactor.toFixed(2)}
                          </span>
                        )}
                    </div>
                  </div>

                  <div
                    className={`grid gap-3 ${completed ? 'grid-cols-2' : 'grid-cols-1'}`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label
                          htmlFor="planned-tss"
                          className="text-[9px] font-bold uppercase text-muted-foreground"
                        >
                          planned tss
                        </Label>
                        {workout.plannedTSSManual && (
                          <button
                            type="button"
                            onClick={() =>
                              setWorkout({
                                ...workout,
                                plannedTSS: undefined,
                                plannedTSSManual: false,
                              })
                            }
                            className="inline-flex items-center gap-0.5 text-[9px] font-bold text-primary hover:underline"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            auto
                          </button>
                        )}
                      </div>
                      <Input
                        id="planned-tss"
                        type="number"
                        min={0}
                        value={
                          workout.plannedTSSManual
                            ? (workout.plannedTSS ?? '')
                            : resolvedTss.plannedTSS
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setWorkout({
                              ...workout,
                              plannedTSS: undefined,
                              plannedTSSManual: false,
                            });
                          } else {
                            setWorkout({
                              ...workout,
                              plannedTSS: Math.max(0, Number(raw)),
                              plannedTSSManual: true,
                            });
                          }
                        }}
                        className="h-9 text-xs font-bold"
                      />
                    </div>

                    {completed && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <Label
                            htmlFor="actual-tss"
                            className="text-[9px] font-bold uppercase text-emerald-600 dark:text-emerald-400"
                          >
                            actual tss
                          </Label>
                          {workout.actualTSSManual && (
                            <button
                              type="button"
                              onClick={() =>
                                setWorkout({
                                  ...workout,
                                  actualTSSManual: false,
                                  tssMethod: 'auto',
                                })
                              }
                              className="inline-flex items-center gap-0.5 text-[9px] font-bold text-primary hover:underline"
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                              auto
                            </button>
                          )}
                        </div>
                        <Input
                          id="actual-tss"
                          type="number"
                          min={0}
                          value={
                            workout.actualTSSManual
                              ? (workout.actualTSS ?? '')
                              : (resolvedTss.actualTSS ?? 0)
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') {
                              setWorkout({
                                ...workout,
                                actualTSSManual: false,
                                tssMethod: 'auto',
                              });
                            } else {
                              setWorkout({
                                ...workout,
                                actualTSS: Math.max(0, Number(raw)),
                                actualTSSManual: true,
                                tssMethod: 'manual',
                              });
                            }
                          }}
                          className="h-9 text-xs font-bold border-emerald-500/40"
                        />
                      </div>
                    )}
                  </div>

                  {completed && (
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-border/60">
                      <Label
                        htmlFor="tss-method"
                        className="text-[9px] font-bold uppercase text-muted-foreground shrink-0"
                      >
                        calculation method
                      </Label>
                      <Select
                        value={workout.tssMethod || 'auto'}
                        onValueChange={(val) =>
                          setWorkout({
                            ...workout,
                            tssMethod: val as TssMethod,
                            actualTSSManual: val === 'manual',
                          })
                        }
                      >
                        <SelectTrigger
                          id="tss-method"
                          className="h-7 w-44 text-[10px] font-bold"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">
                            Auto (TP Priority)
                          </SelectItem>
                          <SelectItem value="garmin">Garmin Native</SelectItem>
                          <SelectItem value="power">Power (TSS)</SelectItem>
                          <SelectItem value="pace">
                            Pace (rTSS / sTSS)
                          </SelectItem>
                          <SelectItem value="hr">Heart Rate (hrTSS)</SelectItem>
                          <SelectItem value="effort">
                            Effort (estTSS)
                          </SelectItem>
                          <SelectItem value="manual">Manual</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <Label className="text-muted-foreground ml-1 text-[10px] font-black uppercase tracking-widest">
                    details
                  </Label>
                  <Input
                    type="text"
                    placeholder="session title..."
                    value={workout.title}
                    onChange={(e) =>
                      setWorkout({ ...workout, title: e.target.value })
                    }
                  />
                  <Textarea
                    value={workout.description}
                    onChange={(e) =>
                      setWorkout({ ...workout, description: e.target.value })
                    }
                    placeholder="coach notes or workout structure..."
                    rows={5}
                  />
                </div>

                {/* Key workout toggle */}
                <div className="flex items-center justify-between rounded-xl border p-3">
                  <span className="text-[10px] font-black uppercase tracking-widest">
                    key workout
                  </span>
                  <Switch
                    checked={workout.isKeyWorkout}
                    onCheckedChange={(checked) =>
                      setWorkout({ ...workout, isKeyWorkout: checked })
                    }
                  />
                </div>
              </div>
            </div>
          </DialogBody>

          <DialogFooter className="shrink-0 p-6 pt-0 gap-3">
            <Button
              variant="outline"
              onClick={onCancel}
              className="w-full sm:w-auto"
            >
              cancel
            </Button>

            {isExisting && !isDuplicated && (
              <Button
                variant="outline"
                onClick={handleDuplicate}
                className="w-full sm:w-auto"
              >
                duplicate
              </Button>
            )}

            {isExisting &&
              !isDuplicated &&
              workout.appliedPlanId &&
              onDeletePlan && (
                <div className="relative w-full sm:w-auto">
                  <Button
                    variant="outline"
                    onClick={() => setIsDeletingPlan(!isDeletingPlan)}
                    className="w-full sm:w-auto border-amber-200 text-amber-700 hover:bg-amber-50"
                  >
                    {isDeletingPlan ? 'no' : 'unapply plan'}
                  </Button>
                  {isDeletingPlan && (
                    <div className="bg-card absolute bottom-full left-1/2 z-[210] mb-3 w-56 -translate-x-1/2 space-y-2 rounded-2xl border border-amber-200 p-4 shadow-2xl">
                      <p className="text-[10px] font-bold text-center leading-tight">
                        This will delete ALL workouts from this generated plan.
                        Continue?
                      </p>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="w-full"
                        onClick={() => onDeletePlan(workout.appliedPlanId!)}
                      >
                        confirm delete plan
                      </Button>
                    </div>
                  )}
                </div>
              )}

            {isExisting && !isDuplicated && onDelete && (
              <div className="relative w-full sm:w-auto">
                <Button
                  variant="destructive"
                  onClick={() =>
                    workout.recurrenceId
                      ? setIsDeleting(!isDeleting)
                      : onDelete(workout.id!, 'single')
                  }
                  className="w-full sm:w-auto"
                >
                  {isDeleting ? 'no' : 'delete'}
                </Button>
                {isDeleting && workout.recurrenceId && (
                  <div className="bg-card absolute bottom-full left-1/2 z-[210] mb-3 w-48 -translate-x-1/2 space-y-2 rounded-2xl border p-4 shadow-2xl">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full text-destructive"
                      onClick={() => onDelete(workout.id!, 'single')}
                    >
                      only this
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      className="w-full"
                      onClick={() => onDelete(workout.id!, 'future')}
                    >
                      all future
                    </Button>
                  </div>
                )}
              </div>
            )}

            <Button onClick={handleSave} className="w-full sm:flex-1">
              save session
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
