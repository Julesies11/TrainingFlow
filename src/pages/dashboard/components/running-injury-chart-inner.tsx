import { memo, useMemo } from 'react';
import { ApexOptions } from 'apexcharts';
import { format, parseISO } from 'date-fns';
import ApexChart from 'react-apexcharts';
import { Note } from '@/types/training';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  RunningWeeklySummary,
  RunSessionRisk,
} from '@/services/training/running-risk.utils';

export type RunningChartMode = 'sessions' | 'weekly';

interface RunningInjuryChartInnerProps {
  sessions: RunSessionRisk[];
  weekly: RunningWeeklySummary[];
  notes?: Note[];
  showNotes?: boolean;
  mode: RunningChartMode;
}

export const RunningInjuryChartInner = memo(function RunningInjuryChartInner({
  sessions,
  weekly,
  notes = [],
  showNotes = true,
  mode,
}: RunningInjuryChartInnerProps) {
  const isMobile = useIsMobile();

  const { options, series } = useMemo(() => {
    const chartHeight = isMobile ? 260 : 320;
    const notesByDate = new Map<string, Note[]>();
    notes.forEach((n) => {
      if (!notesByDate.has(n.date)) notesByDate.set(n.date, []);
      notesByDate.get(n.date)!.push(n);
    });

    if (mode === 'sessions') {
      // Build unique category labels (disambiguate same-day double runs)
      const labelCounts = new Map<string, number>();
      const categories = sessions.map((s) => {
        const base = format(parseISO(s.date), 'd MMM').toLowerCase();
        const count = (labelCounts.get(base) || 0) + 1;
        labelCounts.set(base, count);
        return count > 1 ? `${base} #${count}` : base;
      });

      const maxKm = Math.max(
        10,
        ...sessions.map((s) => Math.max(s.distanceKm, s.safeCeilingKm)),
      );
      const yMax = Math.ceil((maxKm * 1.18) / 5) * 5;

      // Plain numeric arrays aligned 1-to-1 with categories (avoids ApexCharts v4 mixed {x,y}/primitive bug)
      const runDistances = sessions.map((s) => s.distanceKm);
      const ceilingData = sessions.map((s) =>
        s.safeCeilingKm > 0 ? s.safeCeilingKm : null,
      );
      const spikeMarkers = sessions.map((s) =>
        s.spikeLevel !== 'safe' || s.severity === 'danger'
          ? s.distanceKm
          : null,
      );

      // Flag the worst past and first upcoming spike directly on the chart
      const pointAnnotations: NonNullable<
        NonNullable<ApexOptions['annotations']>['points']
      > = [];

      const worstPast = sessions.reduce<RunSessionRisk | null>((best, s) => {
        if (s.isProjected || s.spikeLevel === 'safe') return best;
        if (!best || (s.spikePct ?? 0) > (best.spikePct ?? 0)) return s;
        return best;
      }, null);

      if (worstPast) {
        const idx = sessions.findIndex((s) => s.id === worstPast.id);
        if (idx >= 0) {
          pointAnnotations.push({
            x: categories[idx],
            y: worstPast.distanceKm,
            marker: { size: 0 },
            label: {
              borderColor: '#ef4444',
              offsetY: -10,
              style: {
                color: '#fff',
                background: '#ef4444',
                fontSize: isMobile ? '8px' : '9px',
                fontWeight: 800,
                padding: { left: 4, right: 4, top: 1.5, bottom: 1.5 },
              },
              text: `+${worstPast.spikePct}% spike`,
            },
          });
        }
      }

      const firstFutureRisk = sessions.find(
        (s) => s.isProjected && s.spikeLevel !== 'safe',
      );
      if (firstFutureRisk) {
        const idx = sessions.findIndex((s) => s.id === firstFutureRisk.id);
        if (idx >= 0) {
          pointAnnotations.push({
            x: categories[idx],
            y: firstFutureRisk.distanceKm,
            marker: { size: 0 },
            label: {
              borderColor: '#dc2626',
              offsetY: -10,
              style: {
                color: '#fff',
                background: '#dc2626',
                fontSize: isMobile ? '8px' : '9px',
                fontWeight: 800,
                padding: { left: 4, right: 4, top: 1.5, bottom: 1.5 },
              },
              text: `Planned +${firstFutureRisk.spikePct}%`,
            },
          });
        }
      }

      const noteAnnotations = showNotes
        ? sessions
            .map((s, idx) => ({
              label: categories[idx],
              dayNotes: notesByDate.get(s.date) || [],
            }))
            .filter(({ dayNotes }) => dayNotes.length > 0)
            .map(({ label, dayNotes }) => {
              const txt = dayNotes[0].content;
              const maxLen = isMobile ? 10 : 14;
              return {
                x: label,
                strokeDashArray: 2,
                borderColor: '#374151',
                borderWidth: 1,
                label: {
                  borderColor: '#374151',
                  position: 'top',
                  orientation: 'horizontal',
                  offsetY: 4,
                  style: {
                    color: '#fff',
                    background: '#374151',
                    fontSize: isMobile ? '8px' : '9px',
                    fontWeight: 700,
                    padding: { left: 4, right: 4, top: 1, bottom: 1 },
                  },
                  text: txt.length > maxLen ? `${txt.slice(0, maxLen)}…` : txt,
                },
              };
            })
        : [];

      const builtSeries: Array<{
        name: string;
        type: 'column' | 'line' | 'scatter';
        data: Array<number | null>;
      }> = [
        {
          name: 'Run Distance',
          type: 'column',
          data: runDistances,
        },
        {
          name: '30d Safe Ceiling (+10%)',
          type: 'line',
          data: ceilingData,
        },
        {
          name: 'Injury Risk Flag',
          type: 'scatter',
          data: spikeMarkers,
        },
      ];

      const chartOptions: ApexOptions = {
        chart: {
          height: chartHeight,
          type: 'line',
          toolbar: { show: false },
          zoom: { enabled: false },
          animations: { enabled: false },
          parentHeightOffset: 0,
        },
        colors: [
          ({ dataPointIndex }: { dataPointIndex: number }) => {
            const s = sessions[dataPointIndex];
            if (!s) return '#0ea5e9';
            if (s.severity === 'danger') return '#ef4444';
            if (s.severity === 'caution') return '#f59e0b';
            return s.isProjected ? '#6366f1' : '#0ea5e9';
          },
          '#16a34a',
          '#dc2626',
        ],
        stroke: {
          curve: ['straight', 'stepline', 'straight'],
          width: [0, 2.5, 0],
          dashArray: [0, 5, 0],
        },
        fill: {
          type: 'solid',
          opacity: [0.9, 1, 1],
        },
        plotOptions: {
          bar: {
            columnWidth: sessions.length > 40 ? '80%' : '58%',
            borderRadius: 3,
          },
        },
        dataLabels: { enabled: false },
        legend: { show: false },
        annotations: {
          xaxis: noteAnnotations,
          points: pointAnnotations,
        },
        xaxis: {
          categories,
          tickAmount: isMobile
            ? 5
            : Math.min(12, Math.max(5, Math.floor(categories.length / 3))),
          axisBorder: { show: false },
          axisTicks: { show: false },
          tooltip: { enabled: false },
          labels: {
            rotate: -40,
            hideOverlappingLabels: true,
            style: {
              colors: '#888',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
          },
        },
        yaxis: {
          min: 0,
          max: yMax,
          tickAmount: isMobile ? 4 : 5,
          title: isMobile
            ? undefined
            : {
                text: 'distance (km)',
                style: { color: '#64748b', fontSize: '10px', fontWeight: 700 },
              },
          labels: {
            style: {
              colors: '#64748b',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
            formatter: (v: number) => `${Math.round(v)}k`,
          },
        },
        grid: {
          borderColor: '#e5e7eb',
          strokeDashArray: 4,
          padding: isMobile
            ? { top: 20, right: 4, bottom: 2, left: 2 }
            : { top: 24, right: 10, bottom: 4, left: 8 },
        },
        markers: {
          size: [0, 0, isMobile ? 5 : 6],
          strokeColors: '#ffffff',
          strokeWidth: 2,
          hover: { size: 7 },
        },
        tooltip: {
          enabled: true,
          shared: true,
          intersect: false,
          custom: ({ dataPointIndex }) => {
            const s = sessions[dataPointIndex];
            if (!s) return '';
            const prettyDate = format(parseISO(s.date), 'EEE, d MMM yyyy');
            const dayNotes = showNotes ? notesByDate.get(s.date) || [] : [];
            const flagsHtml =
              s.riskFlags.length > 0
                ? `<div style="margin-top:6px;padding:4px 6px;border-radius:6px;background:${s.severity === 'danger' ? '#fef2f2' : '#fffbeb'};color:${s.severity === 'danger' ? '#dc2626' : '#b45309'};font-size:10px;font-weight:800;">
                    ${s.riskFlags.map((f) => `⚠ ${f}`).join('<br/>')}
                  </div>`
                : `<div style="margin-top:6px;font-size:10px;font-weight:800;color:#16a34a;">✓ Within safe single-run &amp; load limits</div>`;
            const notesHtml =
              dayNotes.length > 0
                ? `<div style="margin-top:6px;padding-top:5px;border-top:1px solid #eee;font-size:10px;color:#374151;font-weight:600;">${dayNotes
                    .map((n) => `📝 ${n.content}`)
                    .join('<br/>')}</div>`
                : '';

            return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '175px' : '220px'};max-width:${isMobile ? '235px' : '290px'};color:#111;white-space:normal;">
              <div style="font-size:10px;font-weight:800;color:#64748b;margin-bottom:2px;">${prettyDate}${s.isProjected ? ' · <span style="color:#6366f1;">PLANNED</span>' : ''}</div>
              <div style="font-size:12px;font-weight:900;margin-bottom:6px;">${s.title}</div>
              <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
                <span style="color:#64748b;font-weight:600;">Distance</span>
                <span style="font-weight:800;">${s.distanceKm.toFixed(1)} km</span>
                <span style="color:#16a34a;font-weight:700;">30d Safe Cap (+10%)</span>
                <span style="font-weight:800;color:#16a34a;">${s.safeCeilingKm > 0 ? `${s.safeCeilingKm.toFixed(1)} km` : '—'}</span>
                <span style="color:#64748b;font-weight:600;">30d Longest Run</span>
                <span style="font-weight:700;">${s.prior30dMaxKm > 0 ? `${s.prior30dMaxKm.toFixed(1)} km` : '—'}</span>
                <span style="color:#64748b;font-weight:600;">Run ACWR (7d/28d)</span>
                <span style="font-weight:800;color:${s.runAcwr !== null && s.runAcwr >= 1.5 ? '#dc2626' : '#111'};">${s.runAcwr !== null ? `${s.runAcwr.toFixed(2)}×` : '—'}</span>
                <span style="color:#64748b;font-weight:600;">7d Hard Share</span>
                <span style="font-weight:700;">${s.rolling7dHardPct}%</span>
              </div>
              ${flagsHtml}
              ${notesHtml}
            </div>`;
          },
        },
      };

      return { options: chartOptions, series: builtSeries };
    }

    // Mode 2: Weekly Impact Load (Easy vs. Hard 80/20 stacked bars + Run ACWR line)
    const categories = weekly.map((w) => w.label);
    const maxWeeklyKm = Math.max(15, ...weekly.map((w) => w.totalKm));
    const kmMax = Math.ceil((maxWeeklyKm * 1.15) / 10) * 10;
    const maxAcwr = Math.max(1.8, ...weekly.map((w) => w.peakRunAcwr ?? 0));
    const acwrMax = Math.min(3.5, Math.ceil((maxAcwr + 0.2) * 5) / 5);

    const builtSeries = [
      {
        name: 'Easy Run (L1–2)',
        type: 'column' as const,
        data: weekly.map((w) => w.easyKm),
      },
      {
        name: 'Hard Run (L3–4)',
        type: 'column' as const,
        data: weekly.map((w) => w.hardKm),
      },
      {
        name: 'Run ACWR',
        type: 'line' as const,
        data: weekly.map((w) => w.peakRunAcwr),
      },
    ];

    const riskPoints = weekly
      .map((w, idx) => ({ w, label: categories[idx] }))
      .filter(({ w }) => w.isRiskWeek && w.peakRunAcwr !== null)
      .map(({ w, label }) => ({
        x: label,
        y: w.peakRunAcwr!,
        yAxisIndex: 2,
        marker: {
          size: 5,
          fillColor: '#ef4444',
          strokeColor: '#fff',
          strokeWidth: 2,
        },
      }));

    const weeklyOptions: ApexOptions = {
      chart: {
        height: chartHeight,
        type: 'line',
        stacked: false,
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
        parentHeightOffset: 0,
      },
      colors: ['#38bdf8', '#f97316', '#ef4444'],
      stroke: {
        curve: 'smooth',
        width: [0, 0, 2.5],
      },
      plotOptions: {
        bar: {
          columnWidth: '58%',
          borderRadius: 2,
        },
      },
      dataLabels: { enabled: false },
      legend: { show: false },
      annotations: {
        points: riskPoints,
        yaxis: [
          {
            y: 1.5,
            yAxisIndex: 2,
            borderColor: '#ef4444',
            strokeDashArray: 4,
            label: {
              borderColor: '#ef4444',
              position: 'right',
              offsetX: -4,
              style: {
                color: '#b91c1c',
                background: '#fee2e2',
                fontSize: isMobile ? '8px' : '9px',
                fontWeight: 800,
                padding: { left: 4, right: 4, top: 1, bottom: 1 },
              },
              text: isMobile ? 'ACWR ≥ 1.5' : 'Run ACWR Danger ≥ 1.5×',
            },
          },
        ],
      },
      xaxis: {
        categories,
        tickAmount: isMobile ? 5 : 10,
        axisBorder: { show: false },
        axisTicks: { show: false },
        tooltip: { enabled: false },
        labels: {
          rotate: -45,
          hideOverlappingLabels: true,
          style: {
            colors: weekly.map((w) => (w.isRiskWeek ? '#ef4444' : '#888')),
            fontSize: isMobile ? '9px' : '10px',
            fontWeight: 700,
          },
        },
      },
      yaxis: [
        {
          seriesName: 'Easy Run (L1–2)',
          min: 0,
          max: kmMax,
          tickAmount: isMobile ? 4 : 5,
          title: isMobile
            ? undefined
            : {
                text: 'weekly km',
                style: { color: '#64748b', fontSize: '10px', fontWeight: 700 },
              },
          labels: {
            style: {
              colors: '#64748b',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
            formatter: (v: number) => `${Math.round(v)}k`,
          },
        },
        {
          seriesName: 'Easy Run (L1–2)',
          show: false,
          min: 0,
          max: kmMax,
        },
        {
          seriesName: 'Run ACWR',
          opposite: true,
          min: 0,
          max: acwrMax,
          tickAmount: isMobile ? 4 : 5,
          title: isMobile
            ? undefined
            : {
                text: 'run acwr',
                style: { color: '#ef4444', fontSize: '10px', fontWeight: 700 },
              },
          labels: {
            style: {
              colors: '#ef4444',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
            formatter: (v: number) => `${v.toFixed(1)}×`,
          },
        },
      ],
      grid: {
        borderColor: '#e5e7eb',
        strokeDashArray: 4,
        padding: isMobile
          ? { top: 16, right: 2, bottom: 2, left: 2 }
          : { top: 20, right: 10, bottom: 4, left: 8 },
      },
      markers: { size: [0, 0, 0], hover: { size: 5 } },
      tooltip: {
        enabled: true,
        shared: true,
        intersect: false,
        custom: ({ dataPointIndex }) => {
          const w = weekly[dataPointIndex];
          if (!w) return '';
          const riskHtml =
            w.riskReasons.length > 0
              ? `<div style="margin-top:6px;padding:4px 6px;border-radius:6px;background:#fef2f2;color:#dc2626;font-size:10px;font-weight:800;">${w.riskReasons.map((r) => `⚠ ${r}`).join('<br/>')}</div>`
              : `<div style="margin-top:6px;font-size:10px;font-weight:800;color:#16a34a;">✓ Balanced 80/20 &amp; safe weekly load</div>`;

          return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '175px' : '215px'};max-width:${isMobile ? '235px' : '285px'};color:#111;white-space:normal;">
            <div style="font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">Week of ${w.label}${w.isFuture ? ' · <span style="color:#6366f1;">PLANNED</span>' : ''}</div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
              <span style="color:#64748b;font-weight:600;">Total Running</span>
              <span style="font-weight:800;">${w.totalKm.toFixed(1)} km (${w.runCount} runs)</span>
              <span style="color:#0ea5e9;font-weight:700;">Easy (L1–2)</span>
              <span style="font-weight:700;">${w.easyKm.toFixed(1)} km (${100 - w.hardPct}%)</span>
              <span style="color:#f97316;font-weight:700;">Hard (L3–4)</span>
              <span style="font-weight:700;">${w.hardKm.toFixed(1)} km (${w.hardPct}%)</span>
              <span style="color:#64748b;font-weight:600;">Longest Run</span>
              <span style="font-weight:700;">${w.longestRunKm.toFixed(1)} km</span>
              <span style="color:#ef4444;font-weight:700;">Peak Run ACWR</span>
              <span style="font-weight:800;color:${w.peakRunAcwr !== null && w.peakRunAcwr >= 1.5 ? '#dc2626' : '#111'};">${w.peakRunAcwr !== null ? `${w.peakRunAcwr.toFixed(2)}×` : '—'}</span>
            </div>
            ${riskHtml}
          </div>`;
        },
      },
    };

    return { options: weeklyOptions, series: builtSeries };
  }, [sessions, weekly, notes, showNotes, mode, isMobile]);

  if (mode === 'sessions' && sessions.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-xs text-muted-foreground">
        No running sessions found in this window.
      </div>
    );
  }

  return (
    <ApexChart
      options={options}
      series={series}
      type="line"
      height={isMobile ? 260 : 320}
    />
  );
});

export default RunningInjuryChartInner;
