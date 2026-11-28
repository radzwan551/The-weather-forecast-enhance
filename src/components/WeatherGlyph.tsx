/**
 * @module components/WeatherGlyph
 * Custom vector SVG meteorological glyph renderer for daytime, nighttime,
 * precipitation, fog, snow, and thunderstorm conditions.
 */
import React from 'react';
import { WeatherGlyphKind } from '../utils/weatherCodes';

/** Props accepted by `WeatherGlyph`. */
interface WeatherGlyphProps {
  /** Normalized glyph category from `interpretWeatherCode`. */
  kind: WeatherGlyphKind;
  /** Width and height of the SVG icon in pixels. */
  size?: number;
  /** Optional extra Tailwind utility classes. */
  className?: string;
}

/**
 * Renders a crisp, theme-aware vector weather icon corresponding to `kind`.
 */
export const WeatherGlyph: React.FC<WeatherGlyphProps> = ({
  kind,
  size = 24,
  className = '',
}) => {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className: `shrink-0 ${className}`,
    'aria-hidden': true as const,
  };

  switch (kind) {
    case 'clear-day':
      return (
        <svg {...common}>
          <circle cx="24" cy="24" r="9.5" fill="#F59E0B" />
          <g stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round">
            <line x1="24" y1="5" x2="24" y2="9.5" />
            <line x1="24" y1="38.5" x2="24" y2="43" />
            <line x1="5" y1="24" x2="9.5" y2="24" />
            <line x1="38.5" y1="24" x2="43" y2="24" />
            <line x1="10.6" y1="10.6" x2="13.8" y2="13.8" />
            <line x1="34.2" y1="34.2" x2="37.4" y2="37.4" />
            <line x1="37.4" y1="10.6" x2="34.2" y2="13.8" />
            <line x1="13.8" y1="34.2" x2="10.6" y2="37.4" />
          </g>
        </svg>
      );

    case 'clear-night':
      return (
        <svg {...common}>
          <path
            d="M32.5 29.8A12.5 12.5 0 0 1 18.2 15.5a12.5 12.5 0 0 1 2.1-6.9A13 13 0 1 0 39.4 27.7a12.4 12.4 0 0 1-6.9 2.1Z"
            fill="#6366F1"
            fillOpacity="0.2"
            stroke="#6366F1"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="35" cy="13" r="1.5" fill="#818CF8" />
          <circle cx="39" cy="18" r="1" fill="#818CF8" />
        </svg>
      );

    case 'partly-cloudy-day':
      return (
        <svg {...common}>
          <circle cx="18" cy="18" r="7" fill="#F59E0B" />
          <g stroke="#F59E0B" strokeWidth="2.2" strokeLinecap="round">
            <line x1="18" y1="6" x2="18" y2="8.5" />
            <line x1="6" y1="18" x2="8.5" y2="18" />
            <line x1="9.5" y1="9.5" x2="11.3" y2="11.3" />
            <line x1="26.5" y1="9.5" x2="24.7" y2="11.3" />
          </g>
          <path
            d="M16 36h18.5a7.5 7.5 0 0 0 .8-14.95A9.5 9.5 0 0 0 16.9 19a7.5 7.5 0 0 0-.9 17Z"
            className="fill-slate-200 dark:fill-slate-600 stroke-slate-400 dark:stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'partly-cloudy-night':
      return (
        <svg {...common}>
          <path
            d="M21 12.5a7.5 7.5 0 0 0 7.2 9.4A7.5 7.5 0 0 1 17 25a7.5 7.5 0 0 1 4-12.5Z"
            fill="#6366F1"
            fillOpacity="0.25"
            stroke="#818CF8"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M15 36h19.5a7.5 7.5 0 0 0 .8-14.95A9.5 9.5 0 0 0 16.9 19a7.5 7.5 0 0 0-1.9 17Z"
            className="fill-slate-200 dark:fill-slate-600 stroke-slate-400 dark:stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'cloudy':
      return (
        <svg {...common}>
          <path
            d="M14 34h21a8 8 0 0 0 .9-15.95A10.5 10.5 0 0 0 15.6 15.5a8.5 8.5 0 0 0-1.6 18.5Z"
            className="fill-slate-200 dark:fill-slate-700 stroke-slate-400 dark:stroke-slate-400"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'fog':
      return (
        <svg {...common}>
          <path
            d="M13 24h22a6.5 6.5 0 0 0 .6-12.97A8.5 8.5 0 0 0 19 9.5a6.5 6.5 0 0 0-6 14.5Z"
            className="fill-slate-200 dark:fill-slate-700 stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <g className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="2.2" strokeLinecap="round">
            <line x1="10" y1="30" x2="38" y2="30" />
            <line x1="13" y1="35" x2="35" y2="35" />
            <line x1="17" y1="40" x2="31" y2="40" />
          </g>
        </svg>
      );

    case 'drizzle':
      return (
        <svg {...common}>
          <path
            d="M13.5 29h21a7.5 7.5 0 0 0 .8-14.95A9.5 9.5 0 0 0 16.9 12a7.5 7.5 0 0 0-3.4 17Z"
            className="fill-slate-200 dark:fill-slate-700 stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <g stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round">
            <line x1="17" y1="34" x2="15.5" y2="38" />
            <line x1="24" y1="34" x2="22.5" y2="38" />
            <line x1="31" y1="34" x2="29.5" y2="38" />
          </g>
        </svg>
      );

    case 'rain':
    case 'heavy-rain':
      return (
        <svg {...common}>
          <path
            d="M13.5 28h21a7.5 7.5 0 0 0 .8-14.95A9.5 9.5 0 0 0 16.9 11a7.5 7.5 0 0 0-3.4 17Z"
            className="fill-slate-300 dark:fill-slate-700 stroke-slate-500 dark:stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <g stroke="#2563EB" strokeWidth="2.4" strokeLinecap="round">
            <line x1="16" y1="32.5" x2="13.5" y2="40" />
            <line x1="23.5" y1="32.5" x2="21" y2="40" />
            <line x1="31" y1="32.5" x2="28.5" y2="40" />
            {kind === 'heavy-rain' && (
              <>
                <line x1="19.8" y1="35" x2="17.8" y2="41.5" />
                <line x1="27.2" y1="35" x2="25.2" y2="41.5" />
              </>
            )}
          </g>
        </svg>
      );

    case 'snow':
      return (
        <svg {...common}>
          <path
            d="M13.5 28h21a7.5 7.5 0 0 0 .8-14.95A9.5 9.5 0 0 0 16.9 11a7.5 7.5 0 0 0-3.4 17Z"
            className="fill-slate-200 dark:fill-slate-700 stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <g fill="#38BDF8">
            <circle cx="17" cy="34.5" r="2" />
            <circle cx="24" cy="37.5" r="2" />
            <circle cx="31" cy="34.5" r="2" />
            <circle cx="20.5" cy="41.5" r="1.6" />
            <circle cx="28" cy="41.5" r="1.6" />
          </g>
        </svg>
      );

    case 'thunderstorm':
      return (
        <svg {...common}>
          <path
            d="M13.5 27h21a7.5 7.5 0 0 0 .8-14.95A9.5 9.5 0 0 0 16.9 10a7.5 7.5 0 0 0-3.4 17Z"
            className="fill-slate-300 dark:fill-slate-700 stroke-slate-500 dark:stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M25 27l-5 8h5.5L22 43l9-10h-5.5L28 27h-3Z"
            fill="#F59E0B"
            stroke="#D97706"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};
