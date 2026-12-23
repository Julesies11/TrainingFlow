import { memo, useMemo } from 'react';
import { getEventTypeTheme } from '@/pages/training/_shared/utils/event-theme';
import { ApexOptions } from 'apexcharts';
import { format, parseISO } from 'date-fns';
import ApexChart from 'react-apexcharts';
import { useIsMobile } from '@/hooks/use-mobile';
import { PmcDailyPoint } from '@/services/training/pmc.utils';

export interface PmcSeriesVisibility {
  ctl: boolean;
  atl: boolean;
  tsb: boolean;
  dailyTss: boolean;
}

interface PmcChartInnerProps {
  seriesData: PmcDailyPoint[];
  todayStr: string;
  visibility: PmcSeriesVisibility;
}

function niceCeil(value: number, step = 10): number {
  return Math.ceil(value / step) * step;
}

function niceFloor(value: number, step = 10): number {
  return Math.floor(value / step) * step;
}

export const PmcChartInner = memo(function PmcChartInner({
  seriesData,
  todayStr,
  visibility,
}: PmcChartInnerProps) {
  const isMobile = useIsMobile();

  const { options, series } = useMemo(() => {
    const categories = seriesData.map((d) =>
      format(parseISO(d.date), 'd MMM').toLowerCase(),
    );
    const todayIdx = seriesData.findIndex((d) => d.date === todayStr);
    const hasProjected = seriesData.some((d) => d.isProjected);

    // Compute clean independent axis bounds so a single race spike never flattens CTL/ATL/TSB
    let maxLoad = 40;
    let minTsb = -20;
    let maxTsb = 20;
    let maxDailyTss = 100;

    for (const pt of seriesData) {
      if (pt.ctl > maxLoad) maxLoad = pt.ctl;
      if (pt.atl > maxLoad) maxLoad = pt.atl;
      if (pt.tsb < minTsb) minTsb = pt.tsb;
      if (pt.tsb > maxTsb) maxTsb = pt.tsb;
      if (pt.effectiveTss > maxDailyTss) maxDailyTss = pt.effectiveTss;
    }

    const loadMax = niceCeil(maxLoad * 1.15, 20);
    const tsbMin = Math.min(-35, niceFloor(minTsb * 1.15, 10));
    const tsbMax = Math.max(30, niceCeil(maxTsb * 1.15, 10));
    // Keep daily TSS bars scaled to lower ~55% of chart height as background load context
    const tssAxisMax = niceCeil(maxDailyTss * 1.6, 50);

    // Build visible series dynamically with matching y-axes, colors, strokes & fills
    const builtSeries: Array<{
      name: string;
      type: 'column' | 'line' | 'area';
      data: Array<number | null>;
    }> = [];
    const colors: string[] = [];
    const strokeWidths: number[] = [];
    const dashArrays: number[] = [];
    const fillTypes: Array<'solid' | 'gradient'> = [];
    const fillOpacities: number[] = [];
    const yaxes: ApexYAxis[] = [];

    let loadAxisSeriesName: string | null = null;
    let tsbAxisIndex = -1;

    // 1. Daily TSS (background bars, hidden independent axis)
    if (visibility.dailyTss) {
      builtSeries.push({
        name: 'Daily TSS',
        type: 'column',
        data: seriesData.map((d) => (d.effectiveTss > 0 ? d.effectiveTss : 0)),
      });
      colors.push('#94a3b8');
      strokeWidths.push(0);
      dashArrays.push(0);
      fillTypes.push('solid');
      fillOpacities.push(0.28);
      yaxes.push({
        seriesName: 'Daily TSS',
        show: false,
        min: 0,
        max: tssAxisMax,
      });
    }

    // 2. Fitness (CTL) — Left Y-Axis
    if (visibility.ctl) {
      const ctlActual = seriesData.map((d, i) =>
        !d.isProjected || i === todayIdx ? d.ctl : null,
      );
      builtSeries.push({
        name: 'Fitness (CTL)',
        type: 'line',
        data: ctlActual,
      });
      colors.push('#0ea5e9');
      strokeWidths.push(3);
      dashArrays.push(0);
      fillTypes.push('solid');
      fillOpacities.push(1);
      loadAxisSeriesName = 'Fitness (CTL)';
      yaxes.push({
        seriesName: 'Fitness (CTL)',
        min: 0,
        max: loadMax,
        tickAmount: isMobile ? 4 : 5,
        title: isMobile
          ? undefined
          : {
              text: 'ctl / atl',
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
      });

      if (hasProjected) {
        const ctlProjected = seriesData.map((d, i) =>
          d.isProjected || i === todayIdx ? d.ctl : null,
        );
        builtSeries.push({
          name: 'Projected CTL',
          type: 'line',
          data: ctlProjected,
        });
        colors.push('#0ea5e9');
        strokeWidths.push(2.5);
        dashArrays.push(5);
        fillTypes.push('solid');
        fillOpacities.push(0.8);
        yaxes.push({
          seriesName: 'Fitness (CTL)',
          show: false,
          min: 0,
          max: loadMax,
        });
      }
    }

    // 3. Fatigue (ATL) — Shares Left Y-Axis with CTL
    if (visibility.atl) {
      const atlActual = seriesData.map((d, i) =>
        !d.isProjected || i === todayIdx ? d.atl : null,
      );
      builtSeries.push({
        name: 'Fatigue (ATL)',
        type: 'line',
        data: atlActual,
      });
      colors.push('#ec4899');
      strokeWidths.push(2.5);
      dashArrays.push(0);
      fillTypes.push('solid');
      fillOpacities.push(1);

      if (!loadAxisSeriesName) {
        loadAxisSeriesName = 'Fatigue (ATL)';
        yaxes.push({
          seriesName: 'Fatigue (ATL)',
          min: 0,
          max: loadMax,
          tickAmount: isMobile ? 4 : 5,
          title: isMobile
            ? undefined
            : {
                text: 'atl',
                style: { color: '#ec4899', fontSize: '10px', fontWeight: 700 },
              },
          labels: {
            style: {
              colors: '#64748b',
              fontSize: isMobile ? '9px' : '10px',
              fontWeight: 700,
            },
            formatter: (v: number) => `${Math.round(v)}`,
          },
        });
      } else {
        yaxes.push({
          seriesName: loadAxisSeriesName,
          show: false,
          min: 0,
          max: loadMax,
        });
      }

      if (hasProjected) {
        const atlProjected = seriesData.map((d, i) =>
          d.isProjected || i === todayIdx ? d.atl : null,
        );
        builtSeries.push({
          name: 'Projected ATL',
          type: 'line',
          data: atlProjected,
        });
        colors.push('#ec4899');
        strokeWidths.push(2);
        dashArrays.push(5);
        fillTypes.push('solid');
        fillOpacities.push(0.8);
        yaxes.push({
          seriesName: loadAxisSeriesName,
          show: false,
          min: 0,
          max: loadMax,
        });
      }
    }

    // 4. Form (TSB) — Independent Right Y-Axis centered around 0
    if (visibility.tsb) {
      tsbAxisIndex = yaxes.length;
      builtSeries.push({
        name: 'Form (TSB)',
        type: 'area',
        data: seriesData.map((d) => d.tsb),
      });
      colors.push('#f59e0b');
      strokeWidths.push(2);
      dashArrays.push(0);
      fillTypes.push('gradient');
      fillOpacities.push(0.2);
      yaxes.push({
        seriesName: 'Form (TSB)',
        opposite: true,
        min: tsbMin,
        max: tsbMax,
        tickAmount: isMobile ? 4 : 5,
        title: isMobile
          ? undefined
          : {
              text: 'form (tsb)',
              style: { color: '#d97706', fontSize: '10px', fontWeight: 700 },
            },
        labels: {
          style: {
            colors: '#d97706',
            fontSize: isMobile ? '9px' : '10px',
            fontWeight: 700,
          },
          formatter: (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}`,
        },
      });
    }

    const eventMaxLen = isMobile ? 11 : 22;
    const eventAnnotations = seriesData
      .map((d, idx) => ({ d, label: categories[idx], idx }))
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
              fontSize: isMobile ? '8px' : '10px',
              fontWeight: 700,
              padding: { left: 4, right: 4, top: 2, bottom: 2 },
            },
            text: `${trimmedTitle}${d.events.length > 1 ? ' +' : ''}`,
          },
        };
      });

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
                offsetY: 4,
                style: {
                  color: '#fff',
                  background: '#22c55e',
                  fontSize: '9px',
                  fontWeight: 800,
                  padding: { left: 6, right: 6, top: 2, bottom: 2 },
                },
                text: 'TODAY',
              },
            },
          ]
        : [];

    const tickAmount = isMobile
      ? 5
      : Math.min(12, Math.max(5, Math.floor(categories.length / 7)));

    const chartHeight = isMobile ? 275 : 360;

    const chartOptions: ApexOptions = {
      chart: {
        height: chartHeight,
        type: 'line',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
        parentHeightOffset: 0,
      },
      colors,
      stroke: {
        curve: 'smooth',
        width: strokeWidths,
        dashArray: dashArrays,
      },
      fill: {
        type: fillTypes,
        opacity: fillOpacities,
        gradient: {
          shadeIntensity: 1,
          opacityFrom: 0.22,
          opacityTo: 0.02,
        },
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
        xaxis: [...todayAnnotation, ...eventAnnotations],
        yaxis:
          tsbAxisIndex >= 0
            ? [
                {
                  y: 0,
                  yAxisIndex: tsbAxisIndex,
                  borderColor: '#94a3b8',
                  strokeDashArray: 3,
                  opacity: 0.5,
                },
                {
                  y: 15,
                  y2: 25,
                  yAxisIndex: tsbAxisIndex,
                  borderColor: '#22c55e',
                  fillColor: '#22c55e',
                  opacity: 0.09,
                  label: {
                    borderColor: '#22c55e',
                    position: 'right',
                    offsetX: -4,
                    style: {
                      color: '#15803d',
                      background: '#dcfce7',
                      fontSize: isMobile ? '8px' : '9px',
                      fontWeight: 800,
                      padding: { left: 4, right: 4, top: 1, bottom: 1 },
                    },
                    text: isMobile
                      ? 'Taper +15..25'
                      : 'Race Ready (+15 to +25)',
                  },
                },
                {
                  y: -30,
                  y2: tsbMin,
                  yAxisIndex: tsbAxisIndex,
                  borderColor: '#ef4444',
                  fillColor: '#ef4444',
                  opacity: 0.08,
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
                    text: isMobile ? 'Danger < -30' : 'Danger Zone (< -30)',
                  },
                },
              ]
            : [],
      },
      xaxis: {
        categories,
        tickAmount,
        axisBorder: { show: false },
        axisTicks: { show: false },
        tooltip: { enabled: false },
        labels: {
          rotate: -35,
          rotateAlways: false,
          hideOverlappingLabels: true,
          style: {
            colors: '#888',
            fontSize: '10px',
            fontWeight: 700,
          },
        },
      },
      yaxis: yaxes.length > 0 ? yaxes : [{ min: 0, max: 100 }],
      grid: {
        borderColor: '#e5e7eb',
        strokeDashArray: 4,
        padding: isMobile
          ? { top: 20, right: 2, bottom: 2, left: 2 }
          : { top: 24, right: 10, bottom: 4, left: 8 },
      },
      markers: {
        size: 0,
        hover: { size: 5 },
      },
      tooltip: {
        enabled: true,
        shared: true,
        intersect: false,
        custom: ({ dataPointIndex }) => {
          const pt = seriesData[dataPointIndex];
          if (!pt) return '';
          const prettyDate = format(parseISO(pt.date), 'EEE, d MMM yyyy');
          const modeBadge = pt.isProjected
            ? '<span style="font-size:9px;font-weight:800;color:#8b5cf6;background:#ede9fe;padding:1px 5px;border-radius:4px;text-transform:uppercase;">projected</span>'
            : '';
          const eventsHtml =
            pt.events.length > 0
              ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid #eee;">
                  ${pt.events
                    .map(
                      (e) =>
                        `<div style="font-size:11px;font-weight:700;color:#111;">🏁 ${e.title}</div>`,
                    )
                    .join('')}
                </div>`
              : '';

          return `<div style="padding:${isMobile ? '8px 10px' : '10px 14px'};background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 10px 15px -3px rgb(0 0 0 / 0.1);min-width:${isMobile ? '170px' : '205px'};max-width:${isMobile ? '230px' : '280px'};color:#111;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
              <span style="font-size:11px;font-weight:800;color:#475569;">${prettyDate}</span>
              ${modeBadge}
            </div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:3px 12px;font-size:11px;">
              <span style="color:#64748b;font-weight:600;">Daily TSS</span>
              <span style="font-weight:800;">${pt.effectiveTss}${pt.plannedTss > 0 && !pt.isProjected && pt.actualTss !== pt.plannedTss ? ` <span style="color:#94a3b8;font-weight:600;">(plan ${pt.plannedTss})</span>` : ''}</span>
              <span style="color:#0ea5e9;font-weight:700;">Fitness (CTL)</span>
              <span style="font-weight:800;color:#0ea5e9;">${pt.ctl.toFixed(1)}</span>
              <span style="color:#ec4899;font-weight:700;">Fatigue (ATL)</span>
              <span style="font-weight:800;color:#ec4899;">${pt.atl.toFixed(1)}</span>
              <span style="color:#d97706;font-weight:700;">Form (TSB)</span>
              <span style="font-weight:800;color:#d97706;">${pt.tsb > 0 ? '+' : ''}${pt.tsb.toFixed(1)}</span>
              <span style="color:#64748b;font-weight:600;">7d Ramp</span>
              <span style="font-weight:700;">${pt.rampRate > 0 ? '+' : ''}${pt.rampRate.toFixed(1)} /wk</span>
              <span style="color:#64748b;font-weight:600;">ACWR (ATL/CTL)</span>
              <span style="font-weight:800;color:${pt.acwr !== null && pt.acwr >= 1.5 ? '#dc2626' : pt.acwr !== null && pt.acwr >= 1.3 ? '#d97706' : '#16a34a'};">${pt.acwr !== null ? `${pt.acwr.toFixed(2)} (${pt.acwrStatus})` : '—'}</span>
            </div>
            <div style="margin-top:6px;font-size:10px;font-weight:700;color:#475569;">Status: ${pt.formStatus}</div>
            ${pt.isInjuryDanger ? `<div style="margin-top:4px;font-size:10px;font-weight:800;color:#dc2626;">⚠ ${pt.dangerReasons.join(' · ')}</div>` : ''}
            ${pt.isRaceReady ? `<div style="margin-top:4px;font-size:10px;font-weight:800;color:#16a34a;">✓ Race-Ready Taper Window (+15 to +25)</div>` : ''}
            ${eventsHtml}
          </div>`;
        },
      },
    };

    return { options: chartOptions, series: builtSeries };
  }, [seriesData, todayStr, visibility, isMobile]);

  if (series.length === 0) {
    return (
      <div className="flex h-[360px] items-center justify-center text-xs text-muted-foreground">
        Select at least one metric in the legend above to display the chart.
      </div>
    );
  }

  return (
    <ApexChart
      options={options}
      series={series}
      type="line"
      height={isMobile ? 275 : 360}
    />
  );
});

export default PmcChartInner;
