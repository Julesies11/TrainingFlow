import { memo, useMemo } from 'react';
import { getEventTypeTheme } from '@/pages/training/_shared/utils/event-theme';
import { ApexOptions } from 'apexcharts';
import { format } from 'date-fns';
import ApexChart from 'react-apexcharts';
import {
  Event,
  Note,
  SportTypeRecord,
  TrainingGoal,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  findActiveGoal,
  getTargetValueForBucket,
} from '@/services/training/goals.utils';
import { isMetersDistance } from '@/services/training/pace-utils';
import {
  calculatePmcSeries,
  PmcDailyPoint,
} from '@/services/training/pmc.utils';
import {
  estimateEventSegmentTSS,
  resolveWorkoutTSS,
} from '@/services/training/tss.utils';
import { getUnfulfilledEventSegments } from '@/services/training/volume-dedup.utils';

export type FatigueOverlayMode = 'none' | 'atl' | 'tsb' | 'acwr';

type ProgressMetric = 'distance' | 'duration' | 'tss';
type ViewType = 'week' | 'month';

interface VolumeChartProps {
  workouts: Workout[];
  events: Event[];
  notes?: Note[];
  goals?: TrainingGoal[];
  sportTypes?: SportTypeRecord[];
  userSettingsMap?: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
  metric: ProgressMetric;
  sportId: string | 'All';
  viewType: ViewType;
  pivotDate: Date;
  fatigueOverlay?: FatigueOverlayMode;
  showEvents?: boolean;
  showNotes?: boolean;
  templateMode?: boolean;
  totalWeeks?: number;
}

export const VolumeChart = memo(function VolumeChart({
  workouts,
  events,
  notes = [],
  goals = [],
  sportTypes = [],
  userSettingsMap,
  profile,
  metric,
  sportId,
  viewType,
  pivotDate,
  fatigueOverlay = 'none',
  showEvents = true,
  showNotes = true,
  templateMode = false,
  totalWeeks,
}: VolumeChartProps) {
  const isMobile = useIsMobile();

  const chartData = useMemo(() => {
    const data = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let unitCount =
      viewType === 'week' ? (isMobile ? 12 : 24) : isMobile ? 8 : 16;

    const start = new Date(pivotDate);
    if (templateMode && viewType === 'week') {
      unitCount = totalWeeks || 4;
      start.setTime(new Date(2024, 0, 1).getTime());
    } else if (viewType === 'week') {
      start.setDate(start.getDate() - Math.floor(unitCount / 2) * 7);
      const day = start.getDay();
      const diff = start.getDate() - (day === 0 ? 6 : day - 1);
      start.setDate(diff);
    } else {
      start.setMonth(start.getMonth() - Math.floor(unitCount / 2));
      start.setDate(1);
    }

    // PHASE 3: Algorithmic Optimization
    const workoutsByDate = new Map<string, Workout[]>();
    workouts.forEach((w) => {
      const dateStr = w.date;
      if (!workoutsByDate.has(dateStr)) workoutsByDate.set(dateStr, []);
      workoutsByDate.get(dateStr)!.push(w);
    });

    const eventsByDate = new Map<string, Event[]>();
    events.forEach((e) => {
      const dateStr = e.date;
      if (!eventsByDate.has(dateStr)) eventsByDate.set(dateStr, []);
      eventsByDate.get(dateStr)!.push(e);
    });

    const notesByDate = new Map<string, Note[]>();
    notes.forEach((n) => {
      const dateStr = n.date;
      if (!notesByDate.has(dateStr)) notesByDate.set(dateStr, []);
      notesByDate.get(dateStr)!.push(n);
    });

    const sportMap = new Map(sportTypes.map((st) => [st.id, st]));
    const selectedSportId = sportId !== 'All' ? sportId : undefined;
    const selectedSportRecord = selectedSportId
      ? sportMap.get(selectedSportId)
      : undefined;

    // Pre-compute daily PMC map when fatigue overlay is enabled (O(N + D))
    const pmcByDate = new Map<string, PmcDailyPoint>();
    if (!templateMode && fatigueOverlay !== 'none') {
      const rangeStartStr = format(start, 'yyyy-MM-dd');
      const rangeEndCursor = new Date(start);
      if (viewType === 'week') {
        rangeEndCursor.setDate(rangeEndCursor.getDate() + unitCount * 7);
      } else {
        rangeEndCursor.setMonth(rangeEndCursor.getMonth() + unitCount);
      }
      const rangeEndStr = format(rangeEndCursor, 'yyyy-MM-dd');
      const pmcSeries = calculatePmcSeries({
        workouts,
        events,
        sportMap,
        userSettingsMap: userSettingsMap || new Map(),
        profile,
        sportFilterId: 'All', // Systemic overall fatigue across all sports
        startDate: rangeStartStr,
        endDate: rangeEndStr,
      });
      pmcSeries.forEach((pt) => pmcByDate.set(pt.date, pt));
    }

    const cursor = new Date(start);
    const rollingVolumes: number[] = [];
    for (let i = 0; i < unitCount; i++) {
      const bucketStart = new Date(cursor);
      const bucketEnd = new Date(cursor);
      if (viewType === 'week') {
        bucketEnd.setDate(bucketEnd.getDate() + 7);
      } else {
        bucketEnd.setMonth(bucketEnd.getMonth() + 1);
      }

      let label = '';
      if (templateMode) {
        // In template mode, we show relative week/month count from a base
        // The user asked for "Week numbers".
        const baseDate = new Date(2024, 0, 1);
        const diffTime = Math.abs(bucketStart.getTime() - baseDate.getTime());
        const diffWeeks = Math.floor(diffTime / (1000 * 60 * 60 * 24 * 7)) + 1;
        label = `Week ${diffWeeks}`;
      } else {
        label =
          viewType === 'week'
            ? `${bucketStart.getDate()} ${bucketStart.toLocaleDateString('en-US', { month: 'short' }).toLowerCase()}`
            : bucketStart
                .toLocaleDateString('en-US', {
                  month: 'short',
                  year: '2-digit',
                })
                .toLowerCase();
      }

      let val = 0;
      const bucketEvents: Event[] = [];
      const bucketNotes: Note[] = [];
      let peakAtl = 0;
      let minTsb: number | null = null;
      let peakAcwr: number | null = null;
      let endCtl = 0;
      let hasPmcData = false;

      const tempDate = new Date(bucketStart);
      while (tempDate < bucketEnd) {
        const dateStr = format(tempDate, 'yyyy-MM-dd');

        const dayWorkouts = workoutsByDate.get(dateStr) || [];
        const dayEvents = eventsByDate.get(dateStr) || [];

        const pmcPt = pmcByDate.get(dateStr);
        if (pmcPt) {
          hasPmcData = true;
          if (pmcPt.atl > peakAtl) peakAtl = pmcPt.atl;
          if (minTsb === null || pmcPt.tsb < minTsb) minTsb = pmcPt.tsb;
          if (
            pmcPt.acwr !== null &&
            (peakAcwr === null || pmcPt.acwr > peakAcwr)
          ) {
            peakAcwr = pmcPt.acwr;
          }
          endCtl = pmcPt.ctl;
        }

        // Accumulate workouts
        dayWorkouts.forEach((w) => {
          // FIX: Compare by ID if a specific sport is selected
          if (selectedSportId && w.sportTypeId !== selectedSportId) return;

          if (metric === 'distance') {
            const distKm = w.plannedDistanceKilometers || 0;
            const sportRec = sportMap.get(w.sportTypeId);
            const dist =
              sportRec && isMetersDistance(sportRec.distanceUnit, sportRec.name)
                ? distKm * 1000
                : distKm;
            val += dist;
          } else if (metric === 'tss') {
            const sportRec = sportMap.get(w.sportTypeId);
            const resolved = resolveWorkoutTSS(
              w,
              sportRec,
              userSettingsMap?.get(w.sportTypeId),
              profile,
            );
            val += resolved.effectiveTSS;
          } else {
            val += w.plannedDurationMinutes || 0;
          }
        });

        // Accumulate events & unfulfilled segments
        dayEvents.forEach((e) => bucketEvents.push(e));

        const unfulfilledSegments = getUnfulfilledEventSegments(
          dayEvents,
          dayWorkouts,
        );
        unfulfilledSegments.forEach((seg) => {
          if (selectedSportId && seg.sportTypeId !== selectedSportId) return;

          if (metric === 'distance') {
            const distKm = seg.plannedDistanceKilometers || 0;
            const sportRec = sportMap.get(seg.sportTypeId);
            const dist =
              sportRec && isMetersDistance(sportRec.distanceUnit, sportRec.name)
                ? distKm * 1000
                : distKm;
            val += dist;
          } else if (metric === 'tss') {
            const sportRec = sportMap.get(seg.sportTypeId);
            val += estimateEventSegmentTSS(
              seg,
              sportRec,
              userSettingsMap?.get(seg.sportTypeId),
            );
          } else {
            val += seg.plannedDurationMinutes || 0;
          }
        });

        // Accumulate notes
        (notesByDate.get(dateStr) || []).forEach((n) => bucketNotes.push(n));

        tempDate.setDate(tempDate.getDate() + 1);
      }

      if (metric === 'duration') {
        val = val / 60;
      }

      const activeGoal = findActiveGoal(
        goals,
        selectedSportId,
        metric,
        bucketStart,
        bucketEnd,
      );
      const targetVal = getTargetValueForBucket(activeGoal, metric);

      let goalLabel = null;
      if (activeGoal) {
        const unit =
          metric === 'distance'
            ? selectedSportRecord?.distanceUnit || 'km'
            : metric === 'tss'
              ? ' TSS'
              : 'h';
        const displayVal =
          metric === 'duration'
            ? (activeGoal.targetValue / 60).toFixed(1)
            : activeGoal.targetValue;
        goalLabel = `Target: ${displayVal}${unit}`;
      }

      const isPast = bucketEnd <= today;
      const isCurrent = today >= bucketStart && today < bucketEnd;

      // Rolling 4-bucket baseline volume spike detection
      const prevWindow = rollingVolumes.slice(-4).filter((v) => v > 0);
      const prevAvg =
        prevWindow.length >= 2
          ? prevWindow.reduce((a, b) => a + b, 0) / prevWindow.length
          : null;
      const volumeSpikePct =
        prevAvg && prevAvg > 0 && val > 0
          ? Math.round(((val - prevAvg) / prevAvg) * 100)
          : null;
      rollingVolumes.push(val);

      const dangerReasons: string[] = [];
      if (peakAcwr !== null && peakAcwr >= 1.5) {
        dangerReasons.push(`ACWR ${peakAcwr.toFixed(2)}×`);
      }
      if (minTsb !== null && minTsb < -30) {
        dangerReasons.push(`Min TSB ${minTsb.toFixed(0)}`);
      }
      if (volumeSpikePct !== null && volumeSpikePct >= 25 && val > 0) {
        dangerReasons.push(`+${volumeSpikePct}% vol jump`);
      }
      const isDangerBucket =
        (peakAcwr !== null && peakAcwr >= 1.5) ||
        (minTsb !== null && minTsb < -30);

      const overlayValue = !hasPmcData
        ? null
        : fatigueOverlay === 'atl'
          ? Number(peakAtl.toFixed(1))
          : fatigueOverlay === 'tsb'
            ? minTsb !== null
              ? Number(minTsb.toFixed(1))
              : null
            : fatigueOverlay === 'acwr'
              ? peakAcwr !== null
                ? Number(peakAcwr.toFixed(2))
                : null
              : null;

      const isFutureBucket = bucketStart > today;

      data.push({
        label,
        past: isPast || isCurrent ? Number(val.toFixed(2)) : null,
        future: !isPast ? Number(val.toFixed(2)) : null,
        isFutureBucket,
        target: targetVal,
        overlayValue,
        peakAtl: Number(peakAtl.toFixed(1)),
        minTsb: minTsb !== null ? Number(minTsb.toFixed(1)) : null,
        peakAcwr: peakAcwr !== null ? Number(peakAcwr.toFixed(2)) : null,
        endCtl: Number(endCtl.toFixed(1)),
        volumeSpikePct,
        isDangerBucket,
        dangerReasons,
        goalTitle: goalLabel,
        isCurrent,
        bucketStart: new Date(bucketStart),
        bucketEnd: new Date(bucketEnd),
        eventInfo: bucketEvents.map((e) => {
          const theme = getEventTypeTheme(
            e.colorTheme || e.eventTypeColorTheme,
            e.icon || e.eventTypeIcon,
          );
          return { title: e.title, hex: theme.hex };
        }),
        noteInfo: bucketNotes.map((n) => ({ content: n.content })),
      });

      if (viewType === 'week') cursor.setDate(cursor.getDate() + 7);
      else cursor.setMonth(cursor.getMonth() + 1);
    }

    return data;
  }, [
    workouts,
    events,
    notes,
    goals,
    sportTypes,
    userSettingsMap,
    profile,
    metric,
    sportId,
    viewType,
    pivotDate,
    fatigueOverlay,
    isMobile,
    templateMode,
    totalWeeks,
  ]);

  const hasOverlay = !templateMode && fatigueOverlay !== 'none';

  const overlayColor =
    fatigueOverlay === 'atl'
      ? '#ec4899'
      : fatigueOverlay === 'tsb'
        ? '#f59e0b'
        : '#ef4444';

  const overlaySeriesName =
    fatigueOverlay === 'atl'
      ? 'Peak Fatigue (ATL)'
      : fatigueOverlay === 'tsb'
        ? 'Min Form (TSB)'
        : 'Peak ACWR';

  const chartOptions: ApexOptions = useMemo(() => {
    const baseSeries = templateMode
      ? [
          {
            name: 'Planned',
            type: 'area',
            data: chartData.map((d) => d.past || d.future || 0),
          },
          {
            name: 'Target',
            type: 'line',
            data: chartData.map((d) => d.target),
          },
        ]
      : [
          {
            name: 'Past',
            type: 'area',
            data: chartData.map((d) => d.past),
          },
          {
            name: 'Future',
            type: 'area',
            data: chartData.map((d) => d.future),
          },
          {
            name: 'Target',
            type: 'line',
            data: chartData.map((d) => d.target),
          },
          ...(hasOverlay
            ? [
                {
                  name: overlaySeriesName,
                  type: 'line',
                  data: chartData.map((d) => d.overlayValue),
                },
              ]
            : []),
        ];

    const goalPoints = chartData.reduce(
      (acc, d, i) => {
        if (
          d.target &&
          d.target > 0 &&
          d.goalTitle &&
          (i === 0 || chartData[i - 1].goalTitle !== d.goalTitle)
        ) {
          acc?.push({
            x: d.label,
            y: d.target,
            marker: { size: 0 },
            label: {
              borderColor: '#ef4444',
              style: {
                color: '#fff',
                background: '#ef4444',
                fontSize: '9px',
                fontWeight: 700,
                padding: { left: 4, right: 4, top: 2, bottom: 2 },
              },
              text: d.goalTitle,
              offsetY: -10,
              textAnchor: 'start',
            },
          });
        }
        return acc;
      },
      [] as NonNullable<NonNullable<ApexOptions['annotations']>['points']>,
    );

    const dangerPoints: NonNullable<
      NonNullable<ApexOptions['annotations']>['points']
    > = hasOverlay
      ? chartData
          .filter((d) => d.isDangerBucket && d.overlayValue !== null)
          .map((d) => ({
            x: d.label,
            y: d.overlayValue!,
            yAxisIndex: 3,
            marker: {
              size: 6,
              fillColor: '#ef4444',
              strokeColor: '#ffffff',
              strokeWidth: 2,
            },
          }))
      : [];

    // Compute clean right Y-axis bounds for the active fatigue overlay
    let overlayMin = 0;
    let overlayMax = 100;
    if (hasOverlay) {
      const vals = chartData
        .map((d) => d.overlayValue)
        .filter((v): v is number => v !== null);
      if (fatigueOverlay === 'atl') {
        const maxVal = Math.max(40, ...vals);
        overlayMin = 0;
        overlayMax = Math.ceil((maxVal * 1.15) / 10) * 10;
      } else if (fatigueOverlay === 'tsb') {
        const minVal = Math.min(-35, ...vals);
        const maxVal = Math.max(25, ...vals);
        overlayMin = Math.floor((minVal - 5) / 10) * 10;
        overlayMax = Math.ceil((maxVal + 5) / 10) * 10;
      } else if (fatigueOverlay === 'acwr') {
        const maxVal = Math.max(1.8, ...vals);
        overlayMin = 0;
        overlayMax = Math.min(3.5, Math.ceil((maxVal + 0.2) * 5) / 5);
      }
    }

    const volumeYAxis: ApexYAxis = {
      seriesName: templateMode ? 'Planned' : 'Past',
      min: 0,
      tickAmount: isMobile ? 4 : 5,
      labels: {
        style: {
          colors: '#888',
          fontSize: isMobile ? '9px' : '10px',
          fontWeight: 700,
        },
        formatter: (value: number) => {
          if (metric === 'duration') return `${Math.round(value)}h`;
          if (metric === 'tss')
            return isMobile
              ? `${Math.round(value)}`
              : `${Math.round(value)} TSS`;
          let unit = 'km';
          if (sportId !== 'All') {
            const sportRec = sportTypes.find((st) => st.id === sportId);
            if (
              sportRec &&
              isMetersDistance(sportRec.distanceUnit, sportRec.name)
            ) {
              unit = 'm';
            }
          }
          return `${Math.round(value)}${unit}`;
        },
      },
    };

    const yaxes: ApexYAxis | ApexYAxis[] = hasOverlay
      ? [
          volumeYAxis,
          { seriesName: 'Past', show: false, min: 0 },
          { seriesName: 'Past', show: false, min: 0 },
          {
            seriesName: overlaySeriesName,
            opposite: true,
            min: overlayMin,
            max: overlayMax,
            tickAmount: isMobile ? 4 : 5,
            title: isMobile
              ? undefined
              : {
                  text: overlaySeriesName.toLowerCase(),
                  style: {
                    color: overlayColor,
                    fontSize: '10px',
                    fontWeight: 700,
                  },
                },
            labels: {
              style: {
                colors: overlayColor,
                fontSize: isMobile ? '9px' : '10px',
                fontWeight: 700,
              },
              formatter: (v: number) =>
                fatigueOverlay === 'acwr'
                  ? `${v.toFixed(1)}×`
                  : fatigueOverlay === 'tsb'
                    ? `${v > 0 ? '+' : ''}${Math.round(v)}`
                    : `${Math.round(v)}`,
            },
          },
        ]
      : volumeYAxis;

    const overlayYAnnotations: NonNullable<
      NonNullable<ApexOptions['annotations']>['yaxis']
    > = !hasOverlay
      ? []
      : fatigueOverlay === 'acwr'
        ? [
            {
              y: 1.5,
              yAxisIndex: 3,
              borderColor: '#ef4444',
              strokeDashArray: 4,
              label: {
                borderColor: '#ef4444',
                position: 'right',
                offsetX: -6,
                style: {
                  color: '#b91c1c',
                  background: '#fee2e2',
                  fontSize: '9px',
                  fontWeight: 800,
                  padding: { left: 4, right: 4, top: 1, bottom: 1 },
                },
                text: 'Danger ≥ 1.5×',
              },
            },
          ]
        : fatigueOverlay === 'tsb'
          ? [
              {
                y: -30,
                yAxisIndex: 3,
                borderColor: '#ef4444',
                strokeDashArray: 4,
                label: {
                  borderColor: '#ef4444',
                  position: 'right',
                  offsetX: -6,
                  style: {
                    color: '#b91c1c',
                    background: '#fee2e2',
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: { left: 4, right: 4, top: 1, bottom: 1 },
                  },
                  text: 'Danger < -30',
                },
              },
            ]
          : [];

    return {
      series: baseSeries,
      annotations: {
        xaxis: [
          ...(showEvents
            ? chartData
                .filter((d) => d.eventInfo && d.eventInfo.length > 0)
                .map((d, index) => {
                  const firstEvent = d.eventInfo[0];
                  return {
                    x: d.label,
                    strokeDashArray: 4,
                    borderColor: firstEvent.hex,
                    borderWidth: 2,
                    label: {
                      borderColor: firstEvent.hex,
                      position: 'top',
                      style: {
                        color: '#fff',
                        background: firstEvent.hex,
                        fontSize: '10px',
                        fontWeight: 700,
                        padding: { left: 4, right: 4, top: 2, bottom: 2 },
                      },
                      text:
                        (isMobile && firstEvent.title.length > 10
                          ? `${firstEvent.title.slice(0, 10)}…`
                          : firstEvent.title) +
                        (d.eventInfo.length > 1 ? ' +' : ''),
                      offsetY: index % 2 === 0 ? -18 : 2,
                      orientation: 'horizontal',
                    },
                  };
                })
            : []),
          ...(showNotes
            ? chartData
                .filter((d) => d.noteInfo && d.noteInfo.length > 0)
                .map((d, index) => {
                  const firstNote = d.noteInfo[0];
                  const noteColor = '#374151'; // Dark grey (gray-700) for notes
                  const maxLen = isMobile ? 10 : 15;
                  return {
                    x: d.label,
                    strokeDashArray: 2,
                    borderColor: noteColor,
                    borderWidth: 1,
                    label: {
                      borderColor: noteColor,
                      position: 'top',
                      style: {
                        color: '#fff',
                        background: noteColor,
                        fontSize: isMobile ? '8px' : '10px',
                        fontWeight: 700,
                        padding: { left: 4, right: 4, top: 2, bottom: 2 },
                      },
                      text:
                        (firstNote.content.length > maxLen
                          ? firstNote.content.substring(0, maxLen) + '...'
                          : firstNote.content) +
                        (d.noteInfo.length > 1 ? ' +' : ''),
                      offsetY:
                        index % 2 === 0
                          ? isMobile
                            ? 48
                            : 70
                          : isMobile
                            ? 68
                            : 95,
                      orientation: 'horizontal',
                    },
                  };
                })
            : []),
        ],
        yaxis: overlayYAnnotations,
        points: [...goalPoints, ...dangerPoints],
      },
      chart: {
        height: isMobile ? 270 : 320,
        type: 'line',
        toolbar: { show: false },
        zoom: { enabled: false },
        selection: {
          enabled: false,
        },
        parentHeightOffset: 0,
      },
      dataLabels: { enabled: false },
      legend: {
        show: false,
      },
      stroke: {
        curve: templateMode
          ? (['smooth', 'stepline'] as const)
          : hasOverlay
            ? (['smooth', 'smooth', 'stepline', 'smooth'] as const)
            : (['smooth', 'smooth', 'stepline'] as const),
        width: templateMode ? [3, 4] : hasOverlay ? [3, 3, 4, 2.5] : [3, 3, 4],
        colors: templateMode
          ? ['#3b82f6', '#ef4444']
          : hasOverlay
            ? ['#3b82f6', '#8b5cf6', '#ef4444', overlayColor]
            : ['#3b82f6', '#8b5cf6', '#ef4444'],
        dashArray: templateMode
          ? [0, 0]
          : hasOverlay
            ? [0, 5, 0, 0]
            : [0, 5, 0],
      },
      fill: {
        type: templateMode
          ? (['gradient', 'solid'] as const)
          : hasOverlay
            ? (['gradient', 'gradient', 'solid', 'solid'] as const)
            : (['gradient', 'gradient', 'solid'] as const),
        gradient: {
          opacityFrom: templateMode
            ? [0.25, 0]
            : hasOverlay
              ? [0.22, 0.1, 0, 1]
              : [0.25, 0.1, 0],
          opacityTo: hasOverlay ? [0, 0, 0, 1] : [0, 0, 0],
        },
      },
      colors: templateMode
        ? ['#3b82f6', '#ef4444']
        : hasOverlay
          ? ['#3b82f6', '#8b5cf6', '#ef4444', overlayColor]
          : ['#3b82f6', '#8b5cf6', '#ef4444'],
      xaxis: {
        categories: chartData.map((d) => d.label),
        axisBorder: { show: false },
        axisTicks: { show: false },
        crosshairs: {
          show: true,
          width: 1,
          position: 'back',
          opacity: 0.9,
          stroke: {
            color: '#6366f1',
            width: 1,
            dashArray: 4,
          },
        },
        tooltip: {
          enabled: false,
        },
        labels: {
          rotate: isMobile ? -60 : -90,
          rotateAlways: true,
          style: {
            colors: chartData.map((d) =>
              d.isDangerBucket ? '#ef4444' : d.isCurrent ? '#3b82f6' : '#888',
            ),
            fontSize: isMobile ? '9px' : '10px',
            fontWeight: 800,
          },
        },
      },
      yaxis: yaxes,
      grid: {
        borderColor: '#e5e7eb',
        strokeDashArray: 5,
        yaxis: { lines: { show: true } },
        xaxis: { lines: { show: false } },
        padding: isMobile
          ? { top: 10, right: 2, bottom: 0, left: 2 }
          : { top: 10, right: 8, bottom: 0, left: 8 },
      },
      tooltip: {
        enabled: true,
        shared: true,
        intersect: false,
        followCursor: false,
        custom: function ({ series, seriesIndex, dataPointIndex }) {
          const value = series[seriesIndex][dataPointIndex];
          if (value === null || value === undefined) return '';

          const dataPoint = chartData[dataPointIndex];
          let unit =
            metric === 'duration' ? 'h' : metric === 'tss' ? ' TSS' : 'km';
          if (metric === 'distance' && sportId !== 'All') {
            const sportRec = sportTypes.find((st) => st.id === sportId);
            if (
              sportRec &&
              isMetersDistance(sportRec.distanceUnit, sportRec.name)
            ) {
              unit = 'm';
            }
          }

          // Calculate total for this data point
          // Use Math.max to avoid double-counting the current point where past and future overlap
          const total = Math.max(dataPoint.past || 0, dataPoint.future || 0);

          // Format date range
          let dateRange = '';
          if (templateMode) {
            dateRange = dataPoint.label;
          } else if (viewType === 'week') {
            const startDate = dataPoint.bucketStart;
            const endDate = new Date(dataPoint.bucketEnd);
            endDate.setDate(endDate.getDate() - 1); // Adjust to last day of week

            const formatDay = (date: Date) => {
              const day = date.getDate();
              const suffix =
                day === 1 || day === 21 || day === 31
                  ? 'st'
                  : day === 2 || day === 22
                    ? 'nd'
                    : day === 3 || day === 23
                      ? 'rd'
                      : 'th';
              return `${date.toLocaleDateString('en-US', { month: 'short' })} ${day}${suffix}`;
            };

            dateRange = `${formatDay(startDate)} - ${formatDay(endDate)}`;
          } else {
            dateRange = dataPoint.bucketStart.toLocaleDateString('en-US', {
              month: 'long',
              year: 'numeric',
            });
          }

          const eventsHtml =
            showEvents && dataPoint.eventInfo?.length > 0
              ? `
            <div style="margin-top: 8px; border-top: 1px solid #eee; pt-2">
              <div style="font-size: 10px; font-weight: 700; color: #888; text-transform: lowercase; margin-bottom: 4px;">events</div>
              ${dataPoint.eventInfo
                .map(
                  (e: { hex: string; title: string }) => `
                <div style="display: flex; align-items: center; gap: 4px; margin-bottom: 2px;">
                  <div style="width: 8px; height: 8px; border-radius: 2px; background: ${e.hex};"></div>
                  <div style="font-size: 11px; font-weight: 600; color: #333;">${e.title}</div>
                </div>
              `,
                )
                .join('')}
            </div>
          `
              : '';

          const notesHtml =
            showNotes && dataPoint.noteInfo?.length > 0
              ? `
            <div style="margin-top: 8px; border-top: 1px solid #eee; pt-2">
              <div style="font-size: 10px; font-weight: 700; color: #888; text-transform: lowercase; margin-bottom: 4px;">notes</div>
              ${dataPoint.noteInfo
                .map(
                  (n: { content: string }) => `
                <div style="display: flex; align-items: flex-start; gap: 4px; margin-bottom: 4px;">
                  <div style="width: 8px; height: 8px; border-radius: 2px; background: #374151; margin-top: 3px; flex-shrink: 0;"></div>
                  <div style="font-size: 11px; font-weight: 500; color: #555; line-height: 1.3;">${n.content}</div>
                </div>
              `,
                )
                .join('')}
            </div>
          `
              : '';

          const spikeBadge =
            dataPoint.volumeSpikePct !== null && dataPoint.volumeSpikePct !== 0
              ? `<span style="margin-left:6px;font-size:10px;font-weight:800;padding:1px 5px;border-radius:4px;background:${dataPoint.volumeSpikePct >= 20 ? '#fee2e2' : '#f1f5f9'};color:${dataPoint.volumeSpikePct >= 20 ? '#dc2626' : '#475569'};">${dataPoint.volumeSpikePct > 0 ? '+' : ''}${dataPoint.volumeSpikePct}% vs 4-wk</span>`
              : '';

          const fatigueHtml = hasOverlay
            ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid #eee;display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
                <span style="color:#ec4899;font-weight:700;">Peak Fatigue (ATL)</span>
                <span style="font-weight:800;color:#ec4899;">${dataPoint.peakAtl.toFixed(1)}</span>
                <span style="color:#0ea5e9;font-weight:700;">Fitness (CTL)</span>
                <span style="font-weight:800;color:#0ea5e9;">${dataPoint.endCtl.toFixed(1)}</span>
                <span style="color:#d97706;font-weight:700;">Min Form (TSB)</span>
                <span style="font-weight:800;color:${dataPoint.minTsb !== null && dataPoint.minTsb < -30 ? '#dc2626' : '#d97706'};">${dataPoint.minTsb !== null ? `${dataPoint.minTsb > 0 ? '+' : ''}${dataPoint.minTsb.toFixed(1)}` : '—'}</span>
                <span style="color:#64748b;font-weight:700;">Peak ACWR</span>
                <span style="font-weight:800;color:${dataPoint.peakAcwr !== null && dataPoint.peakAcwr >= 1.5 ? '#dc2626' : '#16a34a'};">${dataPoint.peakAcwr !== null ? `${dataPoint.peakAcwr.toFixed(2)}×` : '—'}</span>
              </div>
              ${dataPoint.dangerReasons.length > 0 ? `<div style="margin-top:5px;padding:3px 6px;border-radius:6px;background:#fef2f2;color:#dc2626;font-size:10px;font-weight:800;">⚠ ${dataPoint.isFutureBucket ? 'Projected Risk: ' : ''}${dataPoint.dangerReasons.join(' · ')}</div>` : ''}`
            : '';

          const projectedPill = dataPoint.isFutureBucket
            ? '<span style="margin-left:6px;font-size:9px;font-weight:800;color:#7c3aed;background:#ede9fe;padding:1px 5px;border-radius:4px;text-transform:uppercase;">planned</span>'
            : '';

          return `<div class="apexcharts-tooltip-custom" style="padding: ${isMobile ? '8px 10px' : '10px 14px'}; background: white; border: 1px solid #e5e7eb; border-radius: 10px; box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1); min-width: ${isMobile ? '165px' : '205px'}; max-width: ${isMobile ? '230px' : '280px'}; white-space: normal;">
          <div style="font-size: ${isMobile ? '10px' : '11px'}; font-weight: 700; color: #666; text-transform: lowercase; margin-bottom: 4px;">${dateRange}${projectedPill}</div>
          <div style="font-size: ${isMobile ? '12px' : '14px'}; font-weight: 800; color: #111; margin-bottom: 2px;">total: ${metric === 'tss' ? Math.round(total) : total.toFixed(2)}${unit}${spikeBadge}</div>
          ${fatigueHtml}
          ${eventsHtml}
          ${notesHtml}
        </div>`;
        },
      },
      markers: {
        size: hasOverlay ? [0, 0, 0, 0] : [0, 0, 0],
        hover: {
          size: 6,
        },
      },
      states: {
        hover: {
          filter: {
            type: 'none',
          },
        },
        active: {
          filter: {
            type: 'none',
          },
        },
      },
    };
  }, [
    chartData,
    metric,
    viewType,
    showEvents,
    showNotes,
    sportId,
    sportTypes,
    templateMode,
    hasOverlay,
    fatigueOverlay,
    overlayColor,
    overlaySeriesName,
    isMobile,
  ]);

  return (
    <ApexChart
      options={chartOptions}
      series={chartOptions.series}
      height={isMobile ? 270 : 320}
    />
  );
});
