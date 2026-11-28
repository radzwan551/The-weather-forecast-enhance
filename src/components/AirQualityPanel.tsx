/**
 * @module components/AirQualityPanel
 * Renders the US Air Quality Index (AQI) summary card, calibrated gauge bar,
 * and concentration breakdown for PM2.5, PM10, Ozone (O₃), and NO₂.
 */
import React from 'react';
import { AirQualityData } from '../types/weather';
import { evaluateAqi } from '../utils/weatherCodes';

/** Props for the `AirQualityPanel` component. */
interface AirQualityPanelProps {
  airQuality: AirQualityData | null;
}

/**
 * Displays surface air quality telemetry or a graceful fallback notice if unavailable.
 */
export const AirQualityPanel: React.FC<AirQualityPanelProps> = ({ airQuality }) => {
  if (!airQuality) {
    return (
      <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Air Quality & Particulates
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
          Air quality telemetry is temporarily unavailable for this station.
        </p>
      </div>
    );
  }

  // Task 1: Evaluate US AQI tier and map score onto a clamped 0–200+ gauge percentage
  const evalInfo = evaluateAqi(airQuality.usAqi);
  const aqiPct = Math.min(100, Math.max(4, (airQuality.usAqi / 200) * 100));

  const toneClass =
    evalInfo.tone === 'good'
      ? 'text-emerald-700 dark:text-emerald-400'
      : evalInfo.tone === 'moderate'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-rose-700 dark:text-rose-400';

  // Task 2: Configure per-pollutant reference ceilings for progress meters
  const pollutants = [
    { label: 'PM2.5', value: airQuality.pm25, unit: 'μg/m³', max: 75 },
    { label: 'PM10', value: airQuality.pm10, unit: 'μg/m³', max: 150 },
    { label: 'Ozone (O₃)', value: airQuality.ozone, unit: 'μg/m³', max: 180 },
    { label: 'NO₂', value: airQuality.nitrogenDioxide, unit: 'μg/m³', max: 120 },
  ];

  return (
    <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Air Quality & Particulates
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{evalInfo.summary}</p>
        </div>
        <div className="text-right shrink-0">
          <div className="flex items-baseline justify-end gap-1.5">
            <span className="text-2xl font-mono font-bold text-slate-900 dark:text-slate-100">
              {airQuality.usAqi}
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">US AQI</span>
          </div>
          <span className={`text-xs font-medium ${toneClass}`}>{evalInfo.label}</span>
        </div>
      </div>

      {/* Calibrated AQI Scale */}
      <div className="mt-4">
        <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-600">
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-950 border-2 border-slate-900 dark:border-white shadow-xs"
            style={{ left: `${aqiPct}%` }}
            aria-hidden="true"
          />
        </div>
        <div className="flex justify-between text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-1.5">
          <span>0 Good</span>
          <span>100 Moderate</span>
          <span>200+ Unhealthy</span>
        </div>
      </div>

      {/* Pollutant Breakdown */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-3.5 mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
        {pollutants.map((item) => {
          const pct = Math.min(100, Math.max(4, (item.value / item.max) * 100));
          return (
            <div key={item.label}>
              <div className="flex items-baseline justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-400">{item.label}</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {item.value}{' '}
                  <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                    {item.unit}
                  </span>
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-slate-700 dark:bg-slate-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
