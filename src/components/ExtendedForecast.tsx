/**
 * @module components/ExtendedForecast
 * Displays a 7-day daily weather outlook with relative temperature range bars
 * and expandable per-day telemetry drawers (precipitation volume, wind gusts, UV peak, solar times).
 */
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { DailyForecast, TemperatureUnit } from '../types/weather';
import {
  convertTempNumber,
  evaluateUvIndex,
  formatDayName,
  formatHourLabel,
  formatShortDate,
  formatTemp,
  formatWindSpeed,
  interpretWeatherCode,
} from '../utils/weatherCodes';
import { WeatherGlyph } from './WeatherGlyph';

/** Props for the `ExtendedForecast` component. */
interface ExtendedForecastProps {
  daily: DailyForecast[];
  unit: TemperatureUnit;
}

/**
 * Renders an accordion list of 7-day forecasts scaled against the weekly temperature span.
 */
export const ExtendedForecast: React.FC<ExtendedForecastProps> = ({ daily, unit }) => {
  const [expandedDate, setExpandedDate] = useState<string | null>(daily[0]?.date ?? null);

  if (daily.length === 0) return null;

  // Task 1: Compute weekly temperature bounds to position each day's range bar proportionally
  const weekMin = Math.min(...daily.map((d) => convertTempNumber(d.tempMin, unit)));
  const weekMax = Math.max(...daily.map((d) => convertTempNumber(d.tempMax, unit)));
  const weekSpan = Math.max(1, weekMax - weekMin);

  return (
    <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            7-Day Extended Outlook
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Select any day to inspect UV peak, wind gusts, and precipitation volume
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          {formatTemp(Math.min(...daily.map((d) => d.tempMin)), unit)} –{' '}
          {formatTemp(Math.max(...daily.map((d) => d.tempMax)), unit)} range
        </span>
      </div>

      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {daily.map((day, idx) => {
          // Task 2: Normalize daily min/max offsets and format secondary telemetry metrics
          const info = interpretWeatherCode(day.weatherCode, true);
          const dayMin = convertTempNumber(day.tempMin, unit);
          const dayMax = convertTempNumber(day.tempMax, unit);
          const leftPct = ((dayMin - weekMin) / weekSpan) * 100;
          const widthPct = Math.max(6, ((dayMax - dayMin) / weekSpan) * 100);
          const isOpen = expandedDate === day.date;
          const maxWind = formatWindSpeed(day.windSpeedMax, unit);
          const maxGust = formatWindSpeed(day.windGustsMax, unit);
          const uvInfo = evaluateUvIndex(day.uvIndexMax);

          return (
            <div key={day.date} className="py-1">
              <button
                type="button"
                onClick={() => setExpandedDate(isOpen ? null : day.date)}
                aria-expanded={isOpen}
                className="w-full grid grid-cols-[105px_1fr_56px_minmax(100px,180px)_24px] sm:grid-cols-[130px_1fr_64px_minmax(130px,220px)_28px] items-center gap-3 py-3 px-2 -mx-2 rounded-lg text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <div className="min-w-0">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100 block truncate">
                    {formatDayName(day.date, idx)}
                  </span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 block">
                    {formatShortDate(day.date)}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 min-w-0">
                  <WeatherGlyph kind={info.glyph} size={24} />
                  <span className="text-sm text-slate-700 dark:text-slate-300 truncate">
                    {info.shortLabel}
                  </span>
                </div>

                <div className="text-right text-xs font-mono text-sky-600 dark:text-sky-400">
                  {day.precipProbabilityMax >= 10 ? `${Math.round(day.precipProbabilityMax)}%` : '—'}
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 w-8 text-right">
                    {formatTemp(day.tempMin, unit)}
                  </span>
                  <div className="relative flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-sky-500 via-blue-500 to-amber-500"
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                    />
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 w-8">
                    {formatTemp(day.tempMax, unit)}
                  </span>
                </div>

                <ChevronDown
                  size={16}
                  className={`text-slate-400 transition-transform duration-150 justify-self-end ${
                    isOpen ? 'rotate-180 text-slate-700 dark:text-slate-200' : ''
                  }`}
                />
              </button>

              {isOpen && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 px-2 py-3.5 mb-2 bg-slate-50/80 dark:bg-slate-900/60 rounded-lg text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Precipitation</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                      {day.precipitationSum.toFixed(1)} mm · {Math.round(day.precipProbabilityMax)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Wind & Gusts</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                      {maxWind.value} / {maxGust.value} {maxWind.unitLabel}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Peak UV Index</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                      {day.uvIndexMax.toFixed(1)} ({uvInfo.label})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Sunrise / Sunset</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                      {formatHourLabel(day.sunrise)} · {formatHourLabel(day.sunset)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
