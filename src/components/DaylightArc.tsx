/**
 * @module components/DaylightArc
 * Renders a quadratic Bezier solar trajectory widget displaying sunrise, solar noon,
 * sunset, remaining daylight duration, and live sun position along the arc.
 */
import React from 'react';
import { formatHourLabel } from '../utils/weatherCodes';

/** Props for the `DaylightArc` component. */
interface DaylightArcProps {
  sunriseIso: string;
  sunsetIso: string;
  currentTimeIso: string;
}

/**
 * Parses an ISO-8601 local timestamp into elapsed minutes since local midnight.
 */
function parseMinutesOfDay(iso: string): number {
  const timePart = iso.split('T')[1] || '12:00';
  const [hh, mm] = timePart.split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

/**
 * Visualizes local solar progression between sunrise and sunset on a quadratic Bezier arc.
 */
export const DaylightArc: React.FC<DaylightArcProps> = ({
  sunriseIso,
  sunsetIso,
  currentTimeIso,
}) => {
  // Task 1: Compute daylight span and normalized progress [0, 1] along the solar window
  const sunriseMin = parseMinutesOfDay(sunriseIso);
  const sunsetMin = parseMinutesOfDay(sunsetIso);
  const currentMin = parseMinutesOfDay(currentTimeIso);

  const daylightSpan = Math.max(1, sunsetMin - sunriseMin);
  const daylightHrs = Math.floor(daylightSpan / 60);
  const daylightMins = daylightSpan % 60;

  const rawProgress = (currentMin - sunriseMin) / daylightSpan;
  const clampedProgress = Math.max(0, Math.min(1, rawProgress));
  const isDaytime = currentMin >= sunriseMin && currentMin <= sunsetMin;

  // Task 2: Evaluate quadratic Bezier coordinates for the active sun marker
  const p0 = { x: 24, y: 98 };
  const p1 = { x: 160, y: -14 };
  const p2 = { x: 296, y: 98 };

  const t = clampedProgress;
  const sunX = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
  const sunY = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;

  // Task 3: Derive solar noon timestamp and remaining daylight counter
  const solarNoonMin = Math.round((sunriseMin + sunsetMin) / 2);
  const noonHr = String(Math.floor(solarNoonMin / 60)).padStart(2, '0');
  const noonMn = String(solarNoonMin % 60).padStart(2, '0');

  const remainingMin = Math.max(0, sunsetMin - currentMin);
  const remH = Math.floor(remainingMin / 60);
  const remM = remainingMin % 60;

  return (
    <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Solar Daylight Arc
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isDaytime
              ? `${remH}h ${remM}m of daylight remaining`
              : currentMin < sunriseMin
                ? 'Before local sunrise'
                : 'After local sunset'}
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          {daylightHrs}h {daylightMins}m span
        </span>
      </div>

      <div className="my-2">
        <svg viewBox="0 0 320 120" className="w-full h-auto" aria-hidden="true">
          <defs>
            <linearGradient id="solar-arc-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizon baseline */}
          <line
            x1="12"
            y1="98"
            x2="308"
            y2="98"
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="1.5"
          />

          {/* Subtle shaded solar dome */}
          <path
            d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y} Z`}
            fill="url(#solar-arc-fill)"
          />

          {/* Dashed trajectory */}
          <path
            d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`}
            fill="none"
            className="stroke-amber-400/70 dark:stroke-amber-500/50"
            strokeWidth="2"
            strokeDasharray="4 4"
          />

          {/* Sunrise & Sunset anchor markers */}
          <circle cx={p0.x} cy={p0.y} r="3.5" className="fill-amber-500" />
          <circle cx={p2.x} cy={p2.y} r="3.5" className="fill-slate-400 dark:fill-slate-500" />

          {/* Active sun position along arc when daytime */}
          {isDaytime && (
            <g>
              <line
                x1={sunX}
                y1={sunY}
                x2={sunX}
                y2="98"
                stroke="#F59E0B"
                strokeWidth="1"
                strokeDasharray="2 2"
                strokeOpacity="0.6"
              />
              <circle
                cx={sunX}
                cy={sunY}
                r="7"
                fill="#F59E0B"
                className="stroke-white dark:stroke-[#111826]"
                strokeWidth="2.5"
              />
            </g>
          )}
        </svg>
      </div>

      <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
        <div>
          <span className="text-slate-500 dark:text-slate-400 block">Sunrise</span>
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
            {formatHourLabel(sunriseIso)}
          </span>
        </div>
        <div className="text-center">
          <span className="text-slate-500 dark:text-slate-400 block">Solar Noon</span>
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
            {noonHr}:{noonMn}
          </span>
        </div>
        <div className="text-right">
          <span className="text-slate-500 dark:text-slate-400 block">Sunset</span>
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
            {formatHourLabel(sunsetIso)}
          </span>
        </div>
      </div>
    </div>
  );
};
