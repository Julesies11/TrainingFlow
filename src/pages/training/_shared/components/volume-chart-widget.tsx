import { memo, Suspense, useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Event,
  Note,
  SportTypeRecord,
  TrainingGoal,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { Label } from '@/components/ui/label';
import { Switch, SwitchWrapper } from '@/components/ui/switch';
import { VolumeChart, type FatigueOverlayMode } from './volume-chart';

type ProgressMetric = 'distance' | 'duration' | 'tss';
type ViewType = 'week' | 'month';

interface VolumeChartWidgetProps {
  workouts: Workout[];
  events: Event[];
  notes?: Note[];
  goals?: TrainingGoal[];
  sportTypes: SportTypeRecord[];
  userSettingsMap?: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  initialPivotDate?: Date;
  title?: string;
  templateMode?: boolean;
  totalWeeks?: number;
}

export const VolumeChartWidget = memo(function VolumeChartWidget({
  workouts,
  events,
  notes = [],
  goals = [],
  sportTypes,
  userSettingsMap,
  profile,
  initialPivotDate,
  title = 'volume summary',
  templateMode = false,
  totalWeeks,
}: VolumeChartWidgetProps) {
  const [metric, setMetric] = useState<ProgressMetric>('duration');
  const [selectedSportId, setSelectedSportId] = useState<string | 'All'>('All');
  const [viewType, setViewType] = useState<ViewType>('week');
  const [fatigueOverlay, setFatigueOverlay] = useState<FatigueOverlayMode>(
    templateMode ? 'none' : 'atl',
  );
  const [showEvents, setShowEvents] = useState(true);
  const [showNotes, setShowNotes] = useState(true);
  const [pivotDate, setPivotDate] = useState(initialPivotDate || new Date());

  const handleShift = useCallback(
    (direction: 'prev' | 'next') => {
      const newPivot = new Date(pivotDate);
      if (viewType === 'week') {
        newPivot.setDate(newPivot.getDate() + (direction === 'next' ? 7 : -7));
      } else {
        newPivot.setMonth(
          newPivot.getMonth() + (direction === 'next' ? 1 : -1),
        );
      }
      setPivotDate(newPivot);
    },
    [pivotDate, viewType],
  );

  return (
    <div className="bg-card overflow-hidden rounded-2xl border shadow-sm w-full">
      <div className="border-b bg-muted/30 px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
          <h3 className="text-sm sm:text-base md:text-lg font-black lowercase tracking-tight">
            {title}
          </h3>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            {/* Metric Toggle */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
              <button
                type="button"
                onClick={() => setMetric('duration')}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  metric === 'duration'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                duration
              </button>
              <button
                type="button"
                onClick={() => setMetric('distance')}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  metric === 'distance'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                distance
              </button>
              <button
                type="button"
                onClick={() => setMetric('tss')}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  metric === 'tss'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                tss
              </button>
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
                  type="button"
                  key={st.id}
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

            {/* View Type Toggle */}
            <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm">
              <button
                type="button"
                onClick={() => setViewType('week')}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  viewType === 'week'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                week
              </button>
              <button
                type="button"
                onClick={() => setViewType('month')}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                  viewType === 'month'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                month
              </button>
            </div>

            {/* Fatigue / Injury Risk Overlay (non-template mode) */}
            {!templateMode && (
              <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
                <span className="px-1.5 text-[9px] font-black uppercase text-muted-foreground whitespace-nowrap shrink-0">
                  overlay:
                </span>
                {(
                  [
                    { key: 'none', label: 'off' },
                    { key: 'atl', label: 'fatigue' },
                    { key: 'tsb', label: 'form' },
                    { key: 'acwr', label: 'risk' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFatigueOverlay(opt.key)}
                    className={`px-2 py-1 text-[10px] font-black uppercase rounded transition-colors whitespace-nowrap shrink-0 ${
                      fatigueOverlay === opt.key
                        ? opt.key === 'acwr'
                          ? 'bg-red-500 text-white'
                          : opt.key === 'atl'
                            ? 'bg-pink-500 text-white'
                            : opt.key === 'tsb'
                              ? 'bg-amber-500 text-white'
                              : 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Date Shifting */}
            <div className="flex items-center gap-1 mr-auto md:mr-0">
              <button
                type="button"
                onClick={() => handleShift('prev')}
                className="p-1.5 rounded-lg hover:bg-muted border border-transparent hover:border-border transition-all"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {!templateMode && (
                <button
                  type="button"
                  onClick={() => setPivotDate(new Date())}
                  className="px-2 py-1 text-[10px] font-black uppercase rounded-lg border bg-background text-muted-foreground hover:text-foreground transition-colors"
                >
                  today
                </button>
              )}
              <button
                type="button"
                onClick={() => handleShift('next')}
                className="p-1.5 rounded-lg hover:bg-muted border border-transparent hover:border-border transition-all"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Visibility Toggles */}
            <div className="flex items-center gap-2 ml-auto">
              <div className="flex items-center gap-3 bg-muted/50 rounded-lg border px-3 py-1.5 shadow-inner">
                <div
                  className={`flex items-center gap-2 ${
                    !templateMode
                      ? 'pr-3 border-r border-muted-foreground/20'
                      : ''
                  }`}
                >
                  <Label
                    htmlFor="notes-toggle"
                    className="text-[10px] font-black uppercase tracking-widest text-gray-600 cursor-pointer"
                  >
                    notes
                  </Label>
                  <SwitchWrapper>
                    <Switch
                      id="notes-toggle"
                      checked={showNotes}
                      onCheckedChange={setShowNotes}
                      size="sm"
                    />
                  </SwitchWrapper>
                </div>

                {!templateMode && (
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor="events-toggle"
                      className="text-[10px] font-black uppercase tracking-widest text-primary cursor-pointer"
                    >
                      events
                    </Label>
                    <SwitchWrapper>
                      <Switch
                        id="events-toggle"
                        checked={showEvents}
                        onCheckedChange={setShowEvents}
                        size="sm"
                      />
                    </SwitchWrapper>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="px-2.5 py-3 sm:p-5">
        {!templateMode && fatigueOverlay !== 'none' && (
          <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[9px] sm:text-[10px] font-bold text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-blue-500" />
              Volume ({metric})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-0.5 w-4 rounded"
                style={{
                  backgroundColor:
                    fatigueOverlay === 'atl'
                      ? '#ec4899'
                      : fatigueOverlay === 'tsb'
                        ? '#f59e0b'
                        : '#ef4444',
                }}
              />
              {fatigueOverlay === 'atl'
                ? 'Peak Fatigue (ATL — right axis)'
                : fatigueOverlay === 'tsb'
                  ? 'Min Form (TSB — right axis)'
                  : 'Peak Injury Risk (ACWR — right axis, danger ≥ 1.5×)'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              Red dot = Injury-Risk Week (ACWR ≥ 1.5 or TSB &lt; −30)
            </span>
          </div>
        )}
        <Suspense
          fallback={
            <div className="h-[300px] flex items-center justify-center text-muted-foreground text-xs lowercase">
              loading chart...
            </div>
          }
        >
          <VolumeChart
            workouts={workouts}
            events={events}
            notes={notes}
            goals={goals}
            sportTypes={sportTypes}
            userSettingsMap={userSettingsMap}
            profile={profile}
            metric={metric}
            sportId={selectedSportId}
            viewType={viewType}
            pivotDate={pivotDate}
            fatigueOverlay={templateMode ? 'none' : fatigueOverlay}
            showEvents={showEvents}
            showNotes={showNotes}
            templateMode={templateMode}
            totalWeeks={totalWeeks}
          />
        </Suspense>
      </div>
    </div>
  );
});
