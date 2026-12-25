import { memo, useMemo } from 'react';
import { ApexOptions } from 'apexcharts';
import { format, parseISO } from 'date-fns';
import ApexChart from 'react-apexcharts';
import { Note } from '@/types/training';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  BikeRunDailyPoint,
  BikeRunWeeklySummary,
} from '@/services/training/bike-run-risk.utils';

export type BikeRunChartMode = 'combined' | 'mismatch';

interface BikeRunRiskChartInnerProps {
  daily: BikeRunDailyPoint[];
  weekly: BikeRunWeeklySummary[];
  notes?: Note[];
  showNotes?: boolean;
  todayStr: string;
  mode: BikeRunChartMode;
}

export const BikeRunRiskChartInner = memo(function BikeRunRiskChartInner({
  daily,
  weekly,
  notes = [],
  showNotes = true,
  todayStr,
  mode,
}: BikeRunRiskChartInnerProps) {
  const isMobile = useIsMobile();

  const { options, series } = useMemo(() => {
    const chartHeight = isMobile ? 260 : 320;
    const notesByDate = new Map<string, Note[]>();
    notes.forEach((n) => {
      if (!notesByDate.has(n.date)) notesByDate.set(n.date, []);
      notesByDate.get(n.date)!.push(n);
    });

    if (mode === 'combined') {
      const categories = weekly.map((w) => w.label);
      const maxTss = Math.max(
        100,
        ...weekly.map((w) => Math.max(w.bikeTss, w.runTss, w.lowerLimbTss)),
      );
      const tssMax = Math.ceil((maxTss * 1.15) / 50) * 50;

      const maxAcwr = Math.max(
        1.8,
        ...weekly.map((w) => w.peakLowerLimbAcwr ?? 0),
      );
      const acwrMax = Math.min(3.5, Math.ceil((maxAcwr + 0.2) * 5) / 5);

      const bikeTssArr = weekly.map((w) => w.bikeTss);
      const runTssArr = weekly.map((w) => w.runTss);
      const acwrArr = weekly.map((w) => w.peakLowerLimbAcwr);
      const riskDots = weekly.map((w) =>
        w.isRiskWeek
          ? (w.peakLowerLimbAcwr ?? Number((acwrMax * 0.65).toFixed(2)))
          : null,
      );

      const builtSeries: Array<{
        name: string;
        type: 'column' | 'line' | 'scatter';
        data: Array<number | null>;
      }> = [
        { name: 'Bike TSS', type: 'column', data: bikeTssArr },
        { name: 'Run TSS', type: 'column', data: runTssArr },
        { name: 'Bike+Run ACWR', type: 'line', data: acwrArr },
        { name: 'Risk Flag', type: 'scatter', data: riskDots },
      ];

      const chartOptions: ApexOptions = {
        chart: {
          height: chartHeight,
          type: 'line',
          stacked: false,
          toolbar: { show: false },
          zoom: { enabled: false },
          animations: { enabled: false },
          parentHeightOffset: 0,
        },
        colors: ['#f59e0b', '#0ea5e9', '#ef4444', '#dc2626'],
        stroke: {
          curve: ['straight', 'straight', 'smooth', 'straight'],
          width: [0, 0, 2.5, 0],
        },
        fill: {
          type: 'solid',
          opacity: [0.85, 0.9, 1, 1],
        },
        plotOptions: {
          bar: {
            columnWidth: '62%',
            borderRadius: 2,
          },
        },
        dataLabels: { enabled: false },
        legend: { show: false },
        annotations: {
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
                text: isMobile ? 'ACWR ≥ 1.5' : 'Lower-Limb ACWR Danger ≥ 1.5×',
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
            seriesName: 'Bike TSS',
            min: 0,
            max: tssMax,
            tickAmount: isMobile ? 4 : 5,
            title: isMobile
              ? undefined
              : {
                  text: 'weekly tss',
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
              formatter: (v: number) => `${Math.round(v)}`,
            },
          },
          {
            seriesName: 'Bike TSS',
            show: false,
            min: 0,
            max: tssMax,
          },
          {
            seriesName: 'Bike+Run ACWR',
            opposite: true,
            min: 0,
            max: acwrMax,
            tickAmount: isMobile ? 4 : 5,
            title: isMobile
              ? undefined
              : {
                  text: 'lower-limb acwr',
                  style: {
                    color: '#ef4444',
                    fontSize: '10px',
                    fontWeight: 700,
                  },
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
          {
            seriesName: 'Bike+Run ACWR',
            show: false,
            min: 0,
            max: acwrMax,
          },
        ],
        grid: {
          borderColor: '#e5e7eb',
          strokeDashArray: 4,
          padding: isMobile
            ? { top: 16, right: 2, bottom: 2, left: 2 }
            : { top: 20, right: 10, bottom: 4, left: 8 },
        },
        markers: {
          size: [0, 0, 0, isMobile ? 5 : 6],
          strokeColors: '#ffffff',
          strokeWidth: 2,
          hover: { size: 7 },
        },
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
                : `<div style="margin-top:6px;font-size:10px;font-weight:800;color:#16a34a;">✓ Balanced Bike + Run weekly load</div>`;

            return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '175px' : '215px'};max-width:${isMobile ? '235px' : '285px'};color:#111;white-space:normal;">
              <div style="font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">Week of ${w.label}${w.isFuture ? ' · <span style="color:#6366f1;">PLANNED</span>' : ''}</div>
              <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
                <span style="color:#d97706;font-weight:700;">Bike Load</span>
                <span style="font-weight:800;">${w.bikeTss} TSS (${w.bikeHours}h)</span>
                <span style="color:#0ea5e9;font-weight:700;">Run Load</span>
                <span style="font-weight:800;">${w.runTss} TSS (${w.runHours}h)</span>
                <span style="color:#64748b;font-weight:600;">Combined TSS</span>
                <span style="font-weight:800;">${w.lowerLimbTss}</span>
                <span style="color:#ef4444;font-weight:700;">Peak ACWR</span>
                <span style="font-weight:800;color:${w.peakLowerLimbAcwr !== null && w.peakLowerLimbAcwr >= 1.5 ? '#dc2626' : '#111'};">${w.peakLowerLimbAcwr !== null ? `${w.peakLowerLimbAcwr.toFixed(2)}×` : '—'}</span>
                <span style="color:#64748b;font-weight:600;">Strength Sessions</span>
                <span style="font-weight:700;">${w.strengthCount}</span>
              </div>
              ${riskHtml}
            </div>`;
          },
        },
      };

      return { options: chartOptions, series: builtSeries };
    }

    // Mode 2: Engine vs. Chassis (Bike CTL vs. Run CTL + Cross-Sport Alert Dots)
    const categories = daily.map((d) =>
      format(parseISO(d.date), 'd MMM').toLowerCase(),
    );
    const todayIdx = daily.findIndex((d) => d.date === todayStr);
    const hasProjected = daily.some((d) => d.isProjected);

    const maxCtl = Math.max(
      30,
      ...daily.map((d) => Math.max(d.bikeCtl, d.runCtl)),
    );
    const ctlMax = Math.ceil((maxCtl * 1.15) / 10) * 10;

    const bikeActual = daily.map((d, i) =>
      !d.isProjected || i === todayIdx ? d.bikeCtl : null,
    );
    const runActual = daily.map((d, i) =>
      !d.isProjected || i === todayIdx ? d.runCtl : null,
    );
    const alertDots = daily.map((d) =>
      d.alerts.length > 0 ? Math.max(d.bikeCtl, d.runCtl) : null,
    );

    const builtSeries: Array<{
      name: string;
      type: 'line' | 'scatter';
      data: Array<number | null>;
    }> = [
      { name: 'Bike Fitness (CTL)', type: 'line', data: bikeActual },
      { name: 'Run Fitness (CTL)', type: 'line', data: runActual },
      { name: 'Brick / Heavy-Leg Alert', type: 'scatter', data: alertDots },
    ];

    if (hasProjected) {
      builtSeries.push(
        {
          name: 'Projected Bike CTL',
          type: 'line',
          data: daily.map((d, i) =>
            d.isProjected || i === todayIdx ? d.bikeCtl : null,
          ),
        },
        {
          name: 'Projected Run CTL',
          type: 'line',
          data: daily.map((d, i) =>
            d.isProjected || i === todayIdx ? d.runCtl : null,
          ),
        },
      );
    }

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

    const noteAnnotations = showNotes
      ? daily
          .map((d, idx) => ({
            label: categories[idx],
            dayNotes: notesByDate.get(d.date) || [],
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
                position: 'bottom',
                orientation: 'horizontal',
                offsetY: -4,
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

    const mismatchOptions: ApexOptions = {
      chart: {
        height: chartHeight,
        type: 'line',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
        parentHeightOffset: 0,
      },
      colors: hasProjected
        ? ['#f59e0b', '#0ea5e9', '#ef4444', '#f59e0b', '#0ea5e9']
        : ['#f59e0b', '#0ea5e9', '#ef4444'],
      stroke: {
        curve: 'smooth',
        width: hasProjected ? [3, 3, 0, 2.5, 2.5] : [3, 3, 0],
        dashArray: hasProjected ? [0, 0, 0, 5, 5] : [0, 0, 0],
      },
      dataLabels: { enabled: false },
      legend: { show: false },
      annotations: {
        xaxis: [...todayAnnotation, ...noteAnnotations],
      },
      xaxis: {
        categories,
        tickAmount: isMobile
          ? 5
          : Math.min(12, Math.max(5, Math.floor(categories.length / 7))),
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
      yaxis: {
        min: 0,
        max: ctlMax,
        tickAmount: isMobile ? 4 : 5,
        title: isMobile
          ? undefined
          : {
              text: 'sport fitness (ctl)',
              style: { color: '#64748b', fontSize: '10px', fontWeight: 700 },
            },
        labels: {
          style: {
            colors: '#64748b',
            fontSize: isMobile ? '9px' : '10px',
            fontWeight: 700,
          },
          formatter: (v: number) => `${Math.round(v)}`,
        },
      },
      grid: {
        borderColor: '#e5e7eb',
        strokeDashArray: 4,
        padding: isMobile
          ? { top: 18, right: 4, bottom: 2, left: 2 }
          : { top: 22, right: 10, bottom: 4, left: 8 },
      },
      markers: {
        size: hasProjected
          ? [0, 0, isMobile ? 5 : 6, 0, 0]
          : [0, 0, isMobile ? 5 : 6],
        strokeColors: '#ffffff',
        strokeWidth: 2,
        hover: { size: 7 },
      },
      tooltip: {
        enabled: true,
        shared: true,
        intersect: false,
        custom: ({ dataPointIndex }) => {
          const pt = daily[dataPointIndex];
          if (!pt) return '';
          const prettyDate = format(parseISO(pt.date), 'EEE, d MMM yyyy');
          const alertsHtml =
            pt.alerts.length > 0
              ? `<div style="margin-top:6px;padding:4px 6px;border-radius:6px;background:#fef2f2;color:#dc2626;font-size:10px;font-weight:800;">${pt.alerts.map((a) => `⚠ ${a.title}: ${a.detail}`).join('<br/>')}</div>`
              : '';
          return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '175px' : '215px'};max-width:${isMobile ? '235px' : '285px'};color:#111;white-space:normal;">
            <div style="font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">${prettyDate}${pt.isProjected ? ' · <span style="color:#6366f1;">PLANNED</span>' : ''}</div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
              <span style="color:#d97706;font-weight:700;">Bike CTL (Engine)</span>
              <span style="font-weight:800;color:#d97706;">${pt.bikeCtl.toFixed(1)}</span>
              <span style="color:#0ea5e9;font-weight:700;">Run CTL (Chassis)</span>
              <span style="font-weight:800;color:#0ea5e9;">${pt.runCtl.toFixed(1)}</span>
              <span style="color:#64748b;font-weight:600;">Bike / Run Ratio</span>
              <span style="font-weight:800;">${pt.mismatchRatio !== null ? `${pt.mismatchRatio.toFixed(2)}×` : '—'}</span>
              <span style="color:#64748b;font-weight:600;">Bike+Run ACWR</span>
              <span style="font-weight:800;">${pt.lowerLimbAcwr !== null ? `${pt.lowerLimbAcwr.toFixed(2)}×` : '—'}</span>
            </div>
            ${alertsHtml}
          </div>`;
        },
      },
    };

    return { options: mismatchOptions, series: builtSeries };
  }, [daily, weekly, notes, showNotes, todayStr, mode, isMobile]);

  return (
    <ApexChart
      options={options}
      series={series}
      type="line"
      height={isMobile ? 260 : 320}
    />
  );
});

export default BikeRunRiskChartInner;
