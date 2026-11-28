/**
 * @module components/HourlyChart
 * Interactive 24-hour atmospheric telemetry SVG chart with metric mode tabs
 * (Temperature, Precipitation, Wind, UV Index), pointer crosshair scrubbing,
 * and a synchronized hourly strip below.
 */
import React, { useMemo, useState } from 'react';
import { HourlyPoint, TemperatureUnit } from '../types/weather';
import {
  convertTempNumber,
  formatHourLabel,
  formatTemp,
  formatWindSpeed,
  interpretWeatherCode,
} from '../utils/weatherCodes';
import { WeatherGlyph } from './WeatherGlyph';

/** Selectable atmospheric series displayed in the 24-hour curve. */
export type HourlyMetricMode = 'temperature' | 'precipitation' | 'wind' | 'uv';

/** Props for the `HourlyChart` component. */
interface HourlyChartProps {
  hourly: HourlyPoint[];
  unit: TemperatureUnit;
  mode: HourlyMetricMode;
  onModeChange: (mode: HourlyMetricMode) => void;
}

const CHART_WIDTH = 680;
const CHART_HEIGHT = 196;
const PAD_LEFT = 36;
const PAD_RIGHT = 16;
const PAD_TOP = 20;
const PAD_BOTTOM = 30;

/**
 * Renders an interactive 24-hour SVG area/line chart paired with a scrollable hourly strip.
 */
export const HourlyChart: React.FC<HourlyChartProps> = ({
  hourly,
  unit,
  mode,
  onModeChange,
}) => {
  const points = hourly.slice(0, 24);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  // Task 1: Project the active weather metric across the next 24 hourly timestamps
  const values = useMemo(() => {
    return points.map((p) => {
      switch (mode) {
        case 'temperature':
          return convertTempNumber(p.temperature, unit);
        case 'precipitation':
          return p.precipProbability;
        case 'wind':
          return unit === 'fahrenheit' ? p.windSpeed * 0.621371 : p.windSpeed;
        case 'uv':
          return p.uvIndex;
      }
    });
  }, [points, mode, unit]);

  // Task 2: Compute padded Y-axis domain bounds tailored to the selected metric
  const { minVal, maxVal } = useMemo(() => {
    if (values.length === 0) return { minVal: 0, maxVal: 10 };
    if (mode === 'precipitation') return { minVal: 0, maxVal: 100 };
    if (mode === 'uv') return { minVal: 0, maxVal: Math.max(8, Math.ceil(Math.max(...values) + 1)) };
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const span = Math.max(4, rawMax - rawMin);
    return {
      minVal: Math.floor(rawMin - span * 0.15),
      maxVal: Math.ceil(rawMax + span * 0.15),
    };
  }, [values, mode]);

  const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  // Task 3: Map series values into SVG pixel coordinates
  const coords = useMemo(() => {
    const denom = Math.max(1, values.length - 1);
    const range = Math.max(1, maxVal - minVal);
    return values.map((v, i) => {
      const x = PAD_LEFT + (i / denom) * plotW;
      const y = PAD_TOP + (1 - (v - minVal) / range) * plotH;
      return { x, y, v };
    });
  }, [values, minVal, maxVal, plotW, plotH]);

  // Task 4: Build SVG polyline and gradient-fill polygon path commands
  const linePath = useMemo(() => {
    if (coords.length === 0) return '';
    return coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
  }, [coords]);

  const areaPath = useMemo(() => {
    if (coords.length === 0) return '';
    const baseY = PAD_TOP + plotH;
    return `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;
  }, [linePath, coords, plotH]);

  const safeIndex = Math.min(activeIndex, Math.max(0, points.length - 1));
  const activePoint = points[safeIndex];
  const activeCoord = coords[safeIndex];

  const accentColor =
    mode === 'precipitation'
      ? '#0EA5E9'
      : mode === 'wind'
        ? '#14B8A6'
        : mode === 'uv'
          ? '#F59E0B'
          : '#2563EB';

  /** Formats the inspected hourly point value for the header readout. */
  const formatMetricValue = (pt: HourlyPoint): string => {
    switch (mode) {
      case 'temperature':
        return formatTemp(pt.temperature, unit, true);
      case 'precipitation':
        return `${Math.round(pt.precipProbability)}%`;
      case 'wind': {
        const w = formatWindSpeed(pt.windSpeed, unit);
        return `${w.value} ${w.unitLabel}`;
      }
      case 'uv':
        return `UV ${pt.uvIndex.toFixed(1)}`;
    }
  };

  /** Formats numeric gridline labels along the chart's left Y-axis. */
  const formatYAxisTick = (val: number): string => {
    const rounded = Math.round(val);
    if (mode === 'temperature') return `${rounded}°`;
    if (mode === 'precipitation') return `${rounded}%`;
    return `${rounded}`;
  };

  const midVal = (minVal + maxVal) / 2;

  /** Maps horizontal pointer position over the SVG canvas to the nearest hourly index. */
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * CHART_WIDTH;
    const clamped = Math.max(PAD_LEFT, Math.min(CHART_WIDTH - PAD_RIGHT, relX));
    const ratio = (clamped - PAD_LEFT) / plotW;
    const idx = Math.round(ratio * (points.length - 1));
    setActiveIndex(Math.max(0, Math.min(points.length - 1, idx)));
  };

  const tabs: { id: HourlyMetricMode; label: string }[] = [
    { id: 'temperature', label: 'Temperature' },
    { id: 'precipitation', label: 'Precipitation' },
    { id: 'wind', label: 'Wind' },
    { id: 'uv', label: 'UV Index' },
  ];

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/80 dark:border-slate-700/60">
          {tabs.map((tab) => {
            const active = tab.id === mode;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onModeChange(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activePoint && (
          <div className="flex items-center gap-2.5 text-xs font-mono text-slate-600 dark:text-slate-300">
            <span className="text-slate-400 dark:text-slate-500">
              {safeIndex === 0 ? 'Now' : formatHourLabel(activePoint.time)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {formatMetricValue(activePoint)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400 font-sans">
              {interpretWeatherCode(activePoint.weatherCode, activePoint.isDay).shortLabel}
            </span>
          </div>
        )}
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="w-full h-auto select-none cursor-crosshair overflow-visible"
          onPointerMove={handlePointerMove}
          role="img"
          aria-label="24-hour weather forecast telemetry curve"
        >
          <defs>
            <linearGradient id={`area-${mode}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal reference gridlines */}
          {[
            { y: PAD_TOP, val: maxVal },
            { y: PAD_TOP + plotH / 2, val: midVal },
            { y: PAD_TOP + plotH, val: minVal },
          ].map((row, idx) => (
            <g key={idx}>
              <line
                x1={PAD_LEFT}
                y1={row.y}
                x2={CHART_WIDTH - PAD_RIGHT}
                y2={row.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray={idx === 2 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text
                x={PAD_LEFT - 8}
                y={row.y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {formatYAxisTick(row.val)}
              </text>
            </g>
          ))}

          {/* X-axis timestamps every 4 hours */}
          {coords.map((c, idx) => {
            if (idx % 4 !== 0 && idx !== coords.length - 1) return null;
            const pt = points[idx];
            return (
              <text
                key={pt.time}
                x={c.x}
                y={CHART_HEIGHT - 8}
                textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {idx === 0 ? 'Now' : formatHourLabel(pt.time)}
              </text>
            );
          })}

          {/* Area & Line */}
          {areaPath && <path d={areaPath} fill={`url(#area-${mode})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={accentColor}
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Crosshair & Active Point */}
          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                y1={PAD_TOP}
                x2={activeCoord.x}
                y2={PAD_TOP + plotH}
                stroke={accentColor}
                strokeWidth="1"
                strokeDasharray="3 3"
                strokeOpacity="0.65"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="5"
                fill={accentColor}
                className="stroke-white dark:stroke-slate-900"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Synchronized 24-hour strip */}
      <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-thin">
        <div className="flex items-stretch gap-1 min-w-max pb-1">
          {points.map((pt, idx) => {
            const isSelected = idx === safeIndex;
            const info = interpretWeatherCode(pt.weatherCode, pt.isDay);
            return (
              <button
                key={pt.time}
                type="button"
                onClick={() => setActiveIndex(idx)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex flex-col items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg min-w-[58px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-slate-900 dark:text-slate-100 ring-1 ring-blue-500/30'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/60 text-slate-600 dark:text-slate-400'
                }`}
              >
                <span className="text-[11px] font-mono">
                  {idx === 0 ? 'Now' : formatHourLabel(pt.time)}
                </span>
                <WeatherGlyph kind={info.glyph} size={22} />
                <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {formatTemp(pt.temperature, unit)}
                </span>
                <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400 h-3.5">
                  {pt.precipProbability >= 15 ? `${Math.round(pt.precipProbability)}%` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
