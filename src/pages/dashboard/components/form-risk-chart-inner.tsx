import { memo, useMemo } from 'react';
import { getEventTypeTheme } from '@/pages/training/_shared/utils/event-theme';
import { ApexOptions } from 'apexcharts';
import { format, parseISO } from 'date-fns';
import ApexChart from 'react-apexcharts';
import { Note } from '@/types/training';
import { useIsMobile } from '@/hooks/use-mobile';
import { PmcDailyPoint } from '@/services/training/pmc.utils';

export type ReadinessChartMode = 'tsb' | 'acwr';

interface FormRiskChartInnerProps {
  seriesData: PmcDailyPoint[];
  notes?: Note[];
  showNotes?: boolean;
  todayStr: string;
  mode: ReadinessChartMode;
}

export const FormRiskChartInner = memo(function FormRiskChartInner({
  seriesData,
  notes = [],
  showNotes = true,
  todayStr,
  mode,
}: FormRiskChartInnerProps) {
  const isMobile = useIsMobile();

  const { options, series } = useMemo(() => {
    const categories = seriesData.map((d) =>
      format(parseISO(d.date), 'd MMM').toLowerCase(),
    );
    const todayIdx = seriesData.findIndex((d) => d.date === todayStr);
    const hasProjected = seriesData.some((d) => d.isProjected);

    const tickAmount = isMobile
      ? 5
      : Math.min(12, Math.max(5, Math.floor(categories.length / 7)));

    const todayAnnotation =
      todayIdx >= 0
        ? [
            {
              x: categories[todayIdx],
              strokeDashArray: 3,
              borderColor: '#22c55e',
              borderWidth: 1.5,
              label: {
                borderColor: '#22c55e',
                position: 'top',
                orientation: 'horizontal',
                offsetY: 2,
                style: {
                  color: '#fff',
                  background: '#22c55e',
                  fontSize: '9px',
                  fontWeight: 800,
                  padding: { left: 5, right: 5, top: 2, bottom: 2 },
                },
                text: 'TODAY',
              },
            },
          ]
        : [];

    const eventMaxLen = isMobile ? 10 : 20;
    const eventAnnotations = seriesData
      .map((d, idx) => ({ d, label: categories[idx] }))
      .filter(({ d }) => d.events && d.events.length > 0)
      .map(({ d, label }, eIdx) => {
        const firstEv = d.events[0];
        const theme = getEventTypeTheme(
          firstEv.eventTypeColorTheme,
          firstEv.eventTypeIcon,
        );
        const trimmedTitle =
          firstEv.title.length > eventMaxLen
            ? `${firstEv.title.slice(0, eventMaxLen)}…`
            : firstEv.title;
        return {
          x: label,
          strokeDashArray: 4,
          borderColor: theme.hex,
          borderWidth: 1.5,
          label: {
            borderColor: theme.hex,
            position: 'top',
            orientation: 'horizontal',
            offsetY: eIdx % 2 === 0 ? 4 : 22,
            style: {
              color: '#fff',
              background: theme.hex,
              fontSize: isMobile ? '8px' : '9px',
              fontWeight: 700,
              padding: { left: 4, right: 4, top: 1.5, bottom: 1.5 },
            },
            text: `${trimmedTitle}${d.events.length > 1 ? ' +' : ''}`,
          },
        };
      });

    const notesByDate = new Map<string, Note[]>();
    notes.forEach((n) => {
      if (!notesByDate.has(n.date)) notesByDate.set(n.date, []);
      notesByDate.get(n.date)!.push(n);
    });

    const noteMaxLen = isMobile ? 10 : 16;
    const noteAnnotations = showNotes
      ? seriesData
          .map((d, idx) => ({
            d,
            label: categories[idx],
            dayNotes: notesByDate.get(d.date) || [],
          }))
          .filter(({ dayNotes }) => dayNotes.length > 0)
          .map(({ label, dayNotes }, nIdx) => {
            const first = dayNotes[0].content;
            const snippet =
              first.length > noteMaxLen
                ? `${first.slice(0, noteMaxLen)}…`
                : first;
            return {
              x: label,
              strokeDashArray: 2,
              borderColor: '#374151',
              borderWidth: 1,
              label: {
                borderColor: '#374151',
                position: 'bottom',
                orientation: 'horizontal',
                offsetY: nIdx % 2 === 0 ? -4 : -20,
                style: {
                  color: '#fff',
                  background: '#374151',
                  fontSize: isMobile ? '8px' : '9px',
                  fontWeight: 700,
                  padding: { left: 4, right: 4, top: 1, bottom: 1 },
                },
                text: `${snippet}${dayNotes.length > 1 ? ' +' : ''}`,
              },
            };
          })
      : [];

    const chartHeight = isMobile ? 255 : 300;

    const maxDailyTss = Math.max(
      100,
      ...seriesData.map((d) => d.effectiveTss || 0),
    );
    const tssBgMax = Math.ceil((maxDailyTss * 2.2) / 50) * 50;

    if (mode === 'tsb') {
      const actualData = seriesData.map((d, i) =>
        !d.isProjected || i === todayIdx ? d.tsb : null,
      );
      const projectedData = seriesData.map((d, i) =>
        d.isProjected || i === todayIdx ? d.tsb : null,
      );

      let minVal = -40;
      let maxVal = 35;
      for (const pt of seriesData) {
        if (pt.tsb < minVal) minVal = pt.tsb;
        if (pt.tsb > maxVal) maxVal = pt.tsb;
      }
      const yMin = Math.floor((minVal - 10) / 10) * 10;
      const yMax = Math.ceil((maxVal + 10) / 10) * 10;

      // Flag key inflection points: peak danger day (lowest TSB < -30) and peak race-ready day
      const pointAnnotations: NonNullable<
        NonNullable<ApexOptions['annotations']>['points']
      > = [];

      let worstPastDangerIdx = -1;
      let worstPastTsb = -30;
      let worstFutureDangerIdx = -1;
      let worstFutureTsb = -30;
      seriesData.forEach((d, idx) => {
        if (!d.isProjected && d.tsb < worstPastTsb) {
          worstPastTsb = d.tsb;
          worstPastDangerIdx = idx;
        }
        if (d.isProjected && d.tsb < worstFutureTsb) {
          worstFutureTsb = d.tsb;
          worstFutureDangerIdx = idx;
        }
      });

      if (worstPastDangerIdx >= 0) {
        pointAnnotations.push({
          x: categories[worstPastDangerIdx],
          y: seriesData[worstPastDangerIdx].tsb,
          marker: {
            size: 6,
            fillColor: '#ef4444',
            strokeColor: '#fff',
            strokeWidth: 2,
          },
          label: {
            borderColor: '#ef4444',
            offsetY: 22,
            style: {
              color: '#fff',
              background: '#ef4444',
              fontSize: '9px',
              fontWeight: 800,
              padding: { left: 5, right: 5, top: 2, bottom: 2 },
            },
            text: `Peak Fatigue (${seriesData[worstPastDangerIdx].tsb.toFixed(0)})`,
          },
        });
      }

      if (worstFutureDangerIdx >= 0) {
        pointAnnotations.push({
          x: categories[worstFutureDangerIdx],
          y: seriesData[worstFutureDangerIdx].tsb,
          marker: {
            size: 6,
            fillColor: '#dc2626',
            strokeColor: '#fff',
            strokeWidth: 2,
          },
          label: {
            borderColor: '#dc2626',
            offsetY: 22,
            style: {
              color: '#fff',
              background: '#dc2626',
              fontSize: '9px',
              fontWeight: 800,
              padding: { left: 5, right: 5, top: 2, bottom: 2 },
            },
            text: `Planned Overload (${seriesData[worstFutureDangerIdx].tsb.toFixed(0)})`,
          },
        });
      }

      // Flag first upcoming race-ready taper peak (+15..+25) or event-day TSB
      const raceReadyIdx = seriesData.findIndex(
        (d, idx) => idx >= Math.max(todayIdx, 0) && d.isRaceReady,
      );
      if (raceReadyIdx >= 0) {
        pointAnnotations.push({
          x: categories[raceReadyIdx],
          y: seriesData[raceReadyIdx].tsb,
          marker: {
            size: 6,
            fillColor: '#22c55e',
            strokeColor: '#fff',
            strokeWidth: 2,
          },
          label: {
            borderColor: '#22c55e',
            offsetY: -10,
            style: {
              color: '#fff',
              background: '#16a34a',
              fontSize: '9px',
              fontWeight: 800,
              padding: { left: 5, right: 5, top: 2, bottom: 2 },
            },
            text: `Race Ready (+${seriesData[raceReadyIdx].tsb.toFixed(0)})`,
          },
        });
      }

      const builtSeries: Array<{
        name: string;
        type: 'column' | 'line';
        data: Array<number | null>;
      }> = [
        {
          name: 'Daily TSS',
          type: 'column',
          data: seriesData.map((d) =>
            d.effectiveTss > 0 ? d.effectiveTss : 0,
          ),
        },
        { name: 'Form (TSB)', type: 'line', data: actualData },
      ];
      if (hasProjected) {
        builtSeries.push({
          name: 'Projected Form',
          type: 'line',
          data: projectedData,
        });
      }

      const chartOptions: ApexOptions = {
        chart: {
          height: chartHeight,
          type: 'line',
          toolbar: { show: false },
          zoom: { enabled: false },
          animations: { enabled: false },
          parentHeightOffset: 0,
        },
        colors: hasProjected
          ? ['#94a3b8', '#111827', '#6366f1']
          : ['#94a3b8', '#111827'],
        stroke: {
          curve: 'smooth',
          width: hasProjected ? [0, 3, 2.5] : [0, 3],
          dashArray: hasProjected ? [0, 0, 5] : [0, 0],
        },
        fill: {
          type: 'solid',
          opacity: hasProjected ? [0.28, 1, 0.85] : [0.28, 1],
        },
        plotOptions: {
          bar: {
            columnWidth: categories.length > 120 ? '85%' : '55%',
            borderRadius: 2,
          },
        },
        dataLabels: { enabled: false },
        legend: { show: false },
        annotations: {
          xaxis: [...todayAnnotation, ...eventAnnotations, ...noteAnnotations],
          points: pointAnnotations.map((p) => ({ ...p, yAxisIndex: 1 })),
          yaxis: [
            // Detraining (> +25)
            {
              y: 25,
              y2: yMax,
              yAxisIndex: 1,
              fillColor: '#94a3b8',
              opacity: 0.14,
              borderColor: 'transparent',
              label: isMobile
                ? undefined
                : {
                    position: 'left',
                    offsetX: 6,
                    style: {
                      color: '#475569',
                      background: 'transparent',
                      fontSize: '9px',
                      fontWeight: 800,
                    },
                    text: 'Detraining (> +25)',
                  },
            },
            // Race Ready Taper (+15 to +25) — Joe Friel Sweet Spot
            {
              y: 15,
              y2: 25,
              yAxisIndex: 1,
              fillColor: '#22c55e',
              opacity: 0.2,
              borderColor: '#22c55e',
              strokeDashArray: 2,
              label: {
                position: 'left',
                offsetX: 4,
                style: {
                  color: '#15803d',
                  background: '#dcfce7',
                  fontSize: isMobile ? '8px' : '9px',
                  fontWeight: 800,
                  padding: { left: 4, right: 4, top: 1, bottom: 1 },
                },
                text: isMobile
                  ? 'Taper +15..25'
                  : 'Race Ready Taper (+15 to +25)',
              },
            },
            // Fresh / Transition (-10 to +15)
            {
              y: -10,
              y2: 15,
              yAxisIndex: 1,
              fillColor: '#38bdf8',
              opacity: 0.08,
              borderColor: 'transparent',
            },
            // Zero reference line
            {
              y: 0,
              yAxisIndex: 1,
              borderColor: '#64748b',
              strokeDashArray: 3,
              opacity: 0.6,
            },
            // Productive Training (-30 to -10)
            {
              y: -30,
              y2: -10,
              yAxisIndex: 1,
              fillColor: '#3b82f6',
              opacity: 0.14,
              borderColor: 'transparent',
              label: isMobile
                ? undefined
                : {
                    position: 'left',
                    offsetX: 6,
                    style: {
                      color: '#1d4ed8',
                      background: 'transparent',
                      fontSize: '9px',
                      fontWeight: 800,
                    },
                    text: 'Optimal Training (-10 to -30)',
                  },
            },
            // High Fatigue / Injury Danger Zone (< -30)
            {
              y: yMin,
              y2: -30,
              yAxisIndex: 1,
              fillColor: '#ef4444',
              opacity: 0.18,
              borderColor: '#ef4444',
              strokeDashArray: 2,
              label: {
                position: 'left',
                offsetX: 4,
                style: {
                  color: '#b91c1c',
                  background: '#fee2e2',
                  fontSize: isMobile ? '8px' : '9px',
                  fontWeight: 800,
                  padding: { left: 4, right: 4, top: 1, bottom: 1 },
                },
                text: isMobile
                  ? 'Danger < -30'
                  : 'High Risk / Injury Zone (< -30)',
              },
            },
          ],
        },
        xaxis: {
          categories,
          tickAmount,
          axisBorder: { show: false },
          axisTicks: { show: false },
          tooltip: { enabled: false },
          labels: {
            rotate: -35,
            hideOverlappingLabels: true,
            style: {
              colors: '#888',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
          },
        },
        yaxis: [
          {
            seriesName: 'Daily TSS',
            show: false,
            min: 0,
            max: tssBgMax,
          },
          {
            seriesName: 'Form (TSB)',
            min: yMin,
            max: yMax,
            tickAmount: isMobile ? 5 : 6,
            title: isMobile
              ? undefined
              : {
                  text: 'form (tsb)',
                  style: {
                    color: '#64748b',
                    fontSize: '10px',
                    fontWeight: 700,
                  },
                },
            labels: {
              style: {
                colors: '#64748b',
                fontSize: isMobile ? '9px' : '10px',
                fontWeight: 700,
              },
              formatter: (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}`,
            },
          },
          ...(hasProjected
            ? [
                {
                  seriesName: 'Form (TSB)',
                  show: false,
                  min: yMin,
                  max: yMax,
                },
              ]
            : []),
        ],
        grid: {
          borderColor: '#e5e7eb',
          strokeDashArray: 4,
          padding: isMobile
            ? { top: 18, right: 4, bottom: 2, left: 2 }
            : { top: 22, right: 12, bottom: 4, left: 8 },
        },
        markers: { size: 0, hover: { size: 5 } },
        tooltip: {
          enabled: true,
          shared: true,
          intersect: false,
          custom: ({ dataPointIndex }) => {
            const pt = seriesData[dataPointIndex];
            if (!pt) return '';
            const prettyDate = format(parseISO(pt.date), 'EEE, d MMM yyyy');
            const dayNotes = showNotes ? notesByDate.get(pt.date) || [] : [];
            const notesHtml =
              dayNotes.length > 0
                ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid #eee;font-size:10px;color:#374151;font-weight:600;">${dayNotes
                    .map((n) => `📝 ${n.content}`)
                    .join('<br/>')}</div>`
                : '';
            return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '170px' : '205px'};max-width:${isMobile ? '230px' : '280px'};color:#111;">
              <div style="font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">${prettyDate}${pt.isProjected ? ' · <span style="color:#6366f1;">PROJECTED</span>' : ''}</div>
              <div style="display:grid;grid-template-columns:1fr auto;gap:3px 12px;font-size:11px;">
                <span style="color:#64748b;font-weight:600;">Daily TSS</span>
                <span style="font-weight:800;">${pt.effectiveTss}</span>
                <span style="color:#64748b;font-weight:600;">Form (TSB)</span>
                <span style="font-weight:800;color:${pt.tsb < -30 ? '#dc2626' : pt.isRaceReady ? '#16a34a' : '#111'};">${pt.tsb > 0 ? '+' : ''}${pt.tsb.toFixed(1)}</span>
                <span style="color:#64748b;font-weight:600;">Zone</span>
                <span style="font-weight:700;">${pt.formStatus}</span>
                <span style="color:#64748b;font-weight:600;">CTL / ATL</span>
                <span style="font-weight:700;">${pt.ctl.toFixed(1)} / ${pt.atl.toFixed(1)}</span>
                <span style="color:#64748b;font-weight:600;">ACWR</span>
                <span style="font-weight:700;">${pt.acwr !== null ? pt.acwr.toFixed(2) : '—'}</span>
              </div>
              ${pt.isInjuryDanger ? `<div style="margin-top:6px;font-size:10px;font-weight:800;color:#dc2626;">⚠ ${pt.dangerReasons.join(' · ')}</div>` : ''}
              ${pt.isRaceReady ? `<div style="margin-top:6px;font-size:10px;font-weight:800;color:#16a34a;">✓ Race-Ready Taper Sweet Spot</div>` : ''}
              ${notesHtml}
            </div>`;
          },
        },
      };

      return { options: chartOptions, series: builtSeries };
    }

    // ACWR Mode (Tim Gabbett Acute:Chronic Workload Ratio)
    const actualAcwr = seriesData.map((d, i) =>
      !d.isProjected || i === todayIdx ? d.acwr : null,
    );
    const projectedAcwr = seriesData.map((d, i) =>
      d.isProjected || i === todayIdx ? d.acwr : null,
    );

    let maxAcwr = 2.0;
    for (const pt of seriesData) {
      if (pt.acwr !== null && pt.acwr > maxAcwr) maxAcwr = pt.acwr;
    }
    const yMaxAcwr = Math.min(3.5, Math.ceil((maxAcwr + 0.2) * 5) / 5);

    const acwrPoints: NonNullable<
      NonNullable<ApexOptions['annotations']>['points']
    > = [];
    let peakPastAcwrIdx = -1;
    let peakPastAcwr = 1.5;
    let peakFutureAcwrIdx = -1;
    let peakFutureAcwr = 1.5;
    seriesData.forEach((d, idx) => {
      if (!d.isProjected && d.acwr !== null && d.acwr >= peakPastAcwr) {
        peakPastAcwr = d.acwr;
        peakPastAcwrIdx = idx;
      }
      if (d.isProjected && d.acwr !== null && d.acwr >= peakFutureAcwr) {
        peakFutureAcwr = d.acwr;
        peakFutureAcwrIdx = idx;
      }
    });
    if (peakPastAcwrIdx >= 0 && seriesData[peakPastAcwrIdx].acwr !== null) {
      acwrPoints.push({
        x: categories[peakPastAcwrIdx],
        y: Math.min(yMaxAcwr, seriesData[peakPastAcwrIdx].acwr!),
        marker: {
          size: 6,
          fillColor: '#ef4444',
          strokeColor: '#fff',
          strokeWidth: 2,
        },
        label: {
          borderColor: '#ef4444',
          offsetY: -10,
          style: {
            color: '#fff',
            background: '#ef4444',
            fontSize: '9px',
            fontWeight: 800,
            padding: { left: 5, right: 5, top: 2, bottom: 2 },
          },
          text: `Spike ${seriesData[peakPastAcwrIdx].acwr!.toFixed(2)}×`,
        },
      });
    }
    if (peakFutureAcwrIdx >= 0 && seriesData[peakFutureAcwrIdx].acwr !== null) {
      acwrPoints.push({
        x: categories[peakFutureAcwrIdx],
        y: Math.min(yMaxAcwr, seriesData[peakFutureAcwrIdx].acwr!),
        marker: {
          size: 6,
          fillColor: '#dc2626',
          strokeColor: '#fff',
          strokeWidth: 2,
        },
        label: {
          borderColor: '#dc2626',
          offsetY: -10,
          style: {
            color: '#fff',
            background: '#dc2626',
            fontSize: '9px',
            fontWeight: 800,
            padding: { left: 5, right: 5, top: 2, bottom: 2 },
          },
          text: `Planned Spike ${seriesData[peakFutureAcwrIdx].acwr!.toFixed(2)}×`,
        },
      });
    }

    const builtSeries: Array<{
      name: string;
      type: 'column' | 'line';
      data: Array<number | null>;
    }> = [
      {
        name: 'Daily TSS',
        type: 'column',
        data: seriesData.map((d) => (d.effectiveTss > 0 ? d.effectiveTss : 0)),
      },
      { name: 'ACWR (ATL/CTL)', type: 'line', data: actualAcwr },
    ];
    if (hasProjected) {
      builtSeries.push({
        name: 'Projected ACWR',
        type: 'line',
        data: projectedAcwr,
      });
    }

    const acwrOptions: ApexOptions = {
      chart: {
        height: chartHeight,
        type: 'line',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
        parentHeightOffset: 0,
      },
      colors: hasProjected
        ? ['#94a3b8', '#111827', '#6366f1']
        : ['#94a3b8', '#111827'],
      stroke: {
        curve: 'smooth',
        width: hasProjected ? [0, 3, 2.5] : [0, 3],
        dashArray: hasProjected ? [0, 0, 5] : [0, 0],
      },
      fill: {
        type: 'solid',
        opacity: hasProjected ? [0.28, 1, 0.85] : [0.28, 1],
      },
      plotOptions: {
        bar: {
          columnWidth: categories.length > 120 ? '85%' : '55%',
          borderRadius: 2,
        },
      },
      dataLabels: { enabled: false },
      legend: { show: false },
      annotations: {
        xaxis: [...todayAnnotation, ...eventAnnotations, ...noteAnnotations],
        points: acwrPoints.map((p) => ({ ...p, yAxisIndex: 1 })),
        yaxis: [
          // Injury Danger Zone (>= 1.5)
          {
            y: 1.5,
            y2: yMaxAcwr,
            yAxisIndex: 1,
            fillColor: '#ef4444',
            opacity: 0.18,
            borderColor: '#ef4444',
            strokeDashArray: 2,
            label: {
              position: 'left',
              offsetX: 4,
              style: {
                color: '#b91c1c',
                background: '#fee2e2',
                fontSize: isMobile ? '8px' : '9px',
                fontWeight: 800,
                padding: { left: 4, right: 4, top: 1, bottom: 1 },
              },
              text: isMobile ? 'Danger ≥ 1.5' : 'Injury Danger Zone (≥ 1.5)',
            },
          },
          // Caution (1.3 - 1.5)
          {
            y: 1.3,
            y2: 1.5,
            yAxisIndex: 1,
            fillColor: '#f59e0b',
            opacity: 0.18,
            borderColor: '#f59e0b',
            strokeDashArray: 2,
            label: isMobile
              ? undefined
              : {
                  position: 'left',
                  offsetX: 6,
                  style: {
                    color: '#b45309',
                    background: 'transparent',
                    fontSize: '9px',
                    fontWeight: 800,
                  },
                  text: 'Caution (1.3–1.5)',
                },
          },
          // Sweet Spot (0.8 - 1.3)
          {
            y: 0.8,
            y2: 1.3,
            yAxisIndex: 1,
            fillColor: '#22c55e',
            opacity: 0.16,
            borderColor: '#22c55e',
            strokeDashArray: 2,
            label: {
              position: 'left',
              offsetX: 4,
              style: {
                color: '#15803d',
                background: '#dcfce7',
                fontSize: isMobile ? '8px' : '9px',
                fontWeight: 800,
                padding: { left: 4, right: 4, top: 1, bottom: 1 },
              },
              text: isMobile ? 'Sweet Spot' : 'Sweet Spot (0.8–1.3)',
            },
          },
          // Undertraining / Taper (< 0.8)
          {
            y: 0,
            y2: 0.8,
            yAxisIndex: 1,
            fillColor: '#94a3b8',
            opacity: 0.12,
            borderColor: 'transparent',
            label: isMobile
              ? undefined
              : {
                  position: 'left',
                  offsetX: 6,
                  style: {
                    color: '#475569',
                    background: 'transparent',
                    fontSize: '9px',
                    fontWeight: 800,
                  },
                  text: 'Taper / Undertraining (< 0.8)',
                },
          },
        ],
      },
      xaxis: {
        categories,
        tickAmount,
        axisBorder: { show: false },
        axisTicks: { show: false },
        tooltip: { enabled: false },
        labels: {
          rotate: -35,
          hideOverlappingLabels: true,
          style: {
            colors: '#888',
            fontSize: isMobile ? '9px' : '10px',
            fontWeight: 700,
          },
        },
      },
      yaxis: [
        {
          seriesName: 'Daily TSS',
          show: false,
          min: 0,
          max: tssBgMax,
        },
        {
          seriesName: 'ACWR (ATL/CTL)',
          min: 0,
          max: yMaxAcwr,
          tickAmount: isMobile ? 4 : 5,
          title: isMobile
            ? undefined
            : {
                text: 'acwr (atl / ctl)',
                style: { color: '#64748b', fontSize: '10px', fontWeight: 700 },
              },
          labels: {
            style: {
              colors: '#64748b',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
            formatter: (v: number) => `${v.toFixed(1)}`,
          },
        },
        ...(hasProjected
          ? [
              {
                seriesName: 'ACWR (ATL/CTL)',
                show: false,
                min: 0,
                max: yMaxAcwr,
              },
            ]
          : []),
      ],
      grid: {
        borderColor: '#e5e7eb',
        strokeDashArray: 4,
        padding: isMobile
          ? { top: 18, right: 4, bottom: 2, left: 2 }
          : { top: 22, right: 12, bottom: 4, left: 8 },
      },
      markers: { size: 0, hover: { size: 5 } },
      tooltip: {
        enabled: true,
        shared: true,
        intersect: false,
        custom: ({ dataPointIndex }) => {
          const pt = seriesData[dataPointIndex];
          if (!pt) return '';
          const prettyDate = format(parseISO(pt.date), 'EEE, d MMM yyyy');
          const dayNotes = showNotes ? notesByDate.get(pt.date) || [] : [];
          const notesHtml =
            dayNotes.length > 0
              ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid #eee;font-size:10px;color:#374151;font-weight:600;">${dayNotes
                  .map((n) => `📝 ${n.content}`)
                  .join('<br/>')}</div>`
              : '';
          return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '170px' : '205px'};max-width:${isMobile ? '230px' : '280px'};color:#111;">
            <div style="font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">${prettyDate}${pt.isProjected ? ' · <span style="color:#6366f1;">PROJECTED</span>' : ''}</div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:3px 12px;font-size:11px;">
              <span style="color:#64748b;font-weight:600;">Daily TSS</span>
              <span style="font-weight:800;">${pt.effectiveTss}</span>
              <span style="color:#64748b;font-weight:600;">ACWR (ATL/CTL)</span>
              <span style="font-weight:800;color:${pt.acwr !== null && pt.acwr >= 1.5 ? '#dc2626' : pt.acwr !== null && pt.acwr >= 1.3 ? '#d97706' : '#16a34a'};">${pt.acwr !== null ? pt.acwr.toFixed(2) : '—'}</span>
              <span style="color:#64748b;font-weight:600;">Risk Zone</span>
              <span style="font-weight:700;">${pt.acwrStatus}</span>
              <span style="color:#64748b;font-weight:600;">Fatigue (ATL)</span>
              <span style="font-weight:700;">${pt.atl.toFixed(1)}</span>
              <span style="color:#64748b;font-weight:600;">Fitness (CTL)</span>
              <span style="font-weight:700;">${pt.ctl.toFixed(1)}</span>
            </div>
            ${notesHtml}
          </div>`;
        },
      },
    };

    return { options: acwrOptions, series: builtSeries };
  }, [seriesData, notes, showNotes, todayStr, mode, isMobile]);

  return (
    <ApexChart
      options={options}
      series={series}
      type="line"
      height={isMobile ? 255 : 300}
    />
  );
});

export default FormRiskChartInner;
