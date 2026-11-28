/**
 * @module utils/weatherCodes
 * WMO weather code interpretation, unit formatting (°C/°F, wind speed, visibility),
 * UV/AQI health index evaluation, coordinate/date formatting, and daily atmospheric guidance generation.
 */
import { CurrentConditions, DailyForecast, HourlyPoint, TemperatureUnit } from '../types/weather';

/** Visual icon key mapped from WMO meteorological weather codes. */
export type WeatherGlyphKind =
  | 'clear-day'
  | 'clear-night'
  | 'partly-cloudy-day'
  | 'partly-cloudy-night'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'heavy-rain'
  | 'snow'
  | 'thunderstorm';

/** Human-readable condition descriptions and associated glyph identifier. */
export interface WeatherCodeInfo {
  label: string;
  shortLabel: string;
  glyph: WeatherGlyphKind;
}

/**
 * Translates a numeric WMO weather interpretation code into readable condition text and glyph key.
 * @param code - WMO weather interpretation code (0–99).
 * @param isDay - Whether it is currently daytime at the target station.
 * @returns Descriptive labels and matching icon glyph type.
 */
export function interpretWeatherCode(code: number, isDay = true): WeatherCodeInfo {
  switch (code) {
    case 0:
      return {
        label: isDay ? 'Clear Sky' : 'Clear Night',
        shortLabel: 'Clear',
        glyph: isDay ? 'clear-day' : 'clear-night',
      };
    case 1:
      return {
        label: isDay ? 'Mostly Clear' : 'Mostly Clear',
        shortLabel: 'Mostly Clear',
        glyph: isDay ? 'partly-cloudy-day' : 'partly-cloudy-night',
      };
    case 2:
      return {
        label: 'Partly Cloudy',
        shortLabel: 'Partly Cloudy',
        glyph: isDay ? 'partly-cloudy-day' : 'partly-cloudy-night',
      };
    case 3:
      return {
        label: 'Overcast',
        shortLabel: 'Overcast',
        glyph: 'cloudy',
      };
    case 45:
    case 48:
      return {
        label: code === 48 ? 'Freezing Fog' : 'Fog',
        shortLabel: 'Fog',
        glyph: 'fog',
      };
    case 51:
    case 53:
    case 55:
      return {
        label: code === 55 ? 'Dense Drizzle' : 'Light Drizzle',
        shortLabel: 'Drizzle',
        glyph: 'drizzle',
      };
    case 56:
    case 57:
      return {
        label: 'Freezing Drizzle',
        shortLabel: 'Frz. Drizzle',
        glyph: 'drizzle',
      };
    case 61:
    case 63:
      return {
        label: code === 61 ? 'Light Rain' : 'Moderate Rain',
        shortLabel: 'Rain',
        glyph: 'rain',
      };
    case 65:
      return {
        label: 'Heavy Rain',
        shortLabel: 'Heavy Rain',
        glyph: 'heavy-rain',
      };
    case 66:
    case 67:
      return {
        label: 'Freezing Rain',
        shortLabel: 'Frz. Rain',
        glyph: 'heavy-rain',
      };
    case 71:
    case 73:
    case 75:
    case 77:
      return {
        label: code === 75 ? 'Heavy Snow' : 'Snow Showers',
        shortLabel: 'Snow',
        glyph: 'snow',
      };
    case 80:
    case 81:
    case 82:
      return {
        label: code === 82 ? 'Violent Showers' : 'Rain Showers',
        shortLabel: 'Showers',
        glyph: code === 82 ? 'heavy-rain' : 'rain',
      };
    case 85:
    case 86:
      return {
        label: 'Snow Squalls',
        shortLabel: 'Snow',
        glyph: 'snow',
      };
    case 95:
    case 96:
    case 99:
      return {
        label: code >= 96 ? 'Thunderstorm & Hail' : 'Thunderstorm',
        shortLabel: 'Storm',
        glyph: 'thunderstorm',
      };
    default:
      return {
        label: 'Cloudy',
        shortLabel: 'Cloudy',
        glyph: 'cloudy',
      };
  }
}

/**
 * Formats a Celsius temperature into a rounded string in the selected unit.
 * @param celsiusValue - Raw temperature in °C.
 * @param unit - Target display unit (`celsius` or `fahrenheit`).
 * @param includeUnit - Whether to append `C` or `F` after the degree symbol.
 */
export function formatTemp(celsiusValue: number, unit: TemperatureUnit, includeUnit = false): string {
  const val = unit === 'fahrenheit' ? (celsiusValue * 9) / 5 + 32 : celsiusValue;
  const rounded = Math.round(val);
  return includeUnit ? `${rounded}°${unit === 'fahrenheit' ? 'F' : 'C'}` : `${rounded}°`;
}

/**
 * Converts a numeric Celsius reading to the requested unit without rounding.
 */
export function convertTempNumber(celsiusValue: number, unit: TemperatureUnit): number {
  return unit === 'fahrenheit' ? (celsiusValue * 9) / 5 + 32 : celsiusValue;
}

/**
 * Formats wind speed from km/h into metric (`km/h`) or imperial (`mph`) units.
 */
export function formatWindSpeed(kmh: number, unit: TemperatureUnit): { value: string; unitLabel: string } {
  if (unit === 'fahrenheit') {
    return { value: Math.round(kmh * 0.621371).toString(), unitLabel: 'mph' };
  }
  return { value: Math.round(kmh).toString(), unitLabel: 'km/h' };
}

/**
 * Formats horizontal visibility from meters into `km` or `mi` based on the active unit mode.
 */
export function formatVisibility(meters: number, unit: TemperatureUnit): { value: string; unitLabel: string } {
  if (unit === 'fahrenheit') {
    const miles = meters / 1609.344;
    return { value: miles >= 10 ? Math.round(miles).toString() : miles.toFixed(1), unitLabel: 'mi' };
  }
  const km = meters / 1000;
  return { value: km >= 10 ? Math.round(km).toString() : km.toFixed(1), unitLabel: 'km' };
}

/**
 * Converts a meteorological wind azimuth (0°–360°) into a 16-point compass cardinal label.
 */
export function formatCardinalDirection(degrees: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}

/**
 * Evaluates a numeric UV index into risk tier, UI tone, and protective guidance.
 */
export function evaluateUvIndex(uv: number): { label: string; tone: 'good' | 'moderate' | 'high' | 'severe'; advice: string } {
  if (uv < 3) {
    return { label: 'Low', tone: 'good', advice: 'Minimal sun protection required.' };
  }
  if (uv < 6) {
    return { label: 'Moderate', tone: 'moderate', advice: 'Wear SPF 30+ and sunglasses midday.' };
  }
  if (uv < 8) {
    return { label: 'High', tone: 'high', advice: 'Seek shade between 11:00 and 15:00.' };
  }
  if (uv < 11) {
    return { label: 'Very High', tone: 'severe', advice: 'Avoid prolonged direct sun exposure.' };
  }
  return { label: 'Extreme', tone: 'severe', advice: 'Full sun protection essential outdoors.' };
}

/**
 * Maps a US EPA AQI score to category label, visual severity tone, and health summary.
 */
export function evaluateAqi(aqi: number): { label: string; tone: 'good' | 'moderate' | 'high' | 'severe'; summary: string } {
  if (aqi <= 50) {
    return { label: 'Good', tone: 'good', summary: 'Air quality is clean with minimal health risk.' };
  }
  if (aqi <= 100) {
    return { label: 'Moderate', tone: 'moderate', summary: 'Acceptable air quality for most activities.' };
  }
  if (aqi <= 150) {
    return { label: 'Sensitive Groups', tone: 'high', summary: 'Sensitive individuals should limit prolonged outdoor exertion.' };
  }
  if (aqi <= 200) {
    return { label: 'Unhealthy', tone: 'severe', summary: 'Consider reducing strenuous outdoor activity.' };
  }
  return { label: 'Very Unhealthy', tone: 'severe', summary: 'Avoid outdoor exertion; keep windows closed.' };
}

/**
 * Formats decimal latitude and longitude into human-readable hemisphere coordinates.
 */
export function formatCoordinates(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}° ${latDir}, ${Math.abs(lon).toFixed(2)}° ${lonDir}`;
}

/**
 * Extracts `HH:MM` from an Open-Meteo local ISO timestamp string.
 */
export function formatHourLabel(isoString: string): string {
  const timePart = isoString.split('T')[1] || '00:00';
  return timePart.slice(0, 5);
}

/**
 * Formats a `YYYY-MM-DD` date string as `Today`, `Tomorrow`, or a short UTC weekday name.
 */
export function formatDayName(dateStr: string, index: number): string {
  if (index === 0) return 'Today';
  if (index === 1) return 'Tomorrow';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

/**
 * Formats a `YYYY-MM-DD` date string into a compact month/day label (e.g., `Nov 27`).
 */
export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * Synthesizes a concise 2-sentence atmospheric briefing summarizing precipitation timing,
 * wind gusts, UV peaks, or diurnal temperature range for the next 24 hours.
 */
export function buildDailyGuidance(
  current: CurrentConditions,
  today: DailyForecast | undefined,
  next24h: HourlyPoint[],
  unit: TemperatureUnit
): string {
  const parts: string[] = [];

  // Task 1: Identify first significant precipitation window in the next 24 hours
  const rainyHours = next24h.filter((h) => h.precipProbability >= 45 || h.precipitation >= 0.4);
  if (rainyHours.length > 0) {
    const firstRain = formatHourLabel(rainyHours[0].time);
    const peakProb = Math.max(...rainyHours.map((h) => h.precipProbability));
    parts.push(`Precipitation likely around ${firstRain} (${peakProb}% peak chance).`);
  } else {
    parts.push('Dry conditions expected across the next 24 hours.');
  }

  // Task 2: Highlight the dominant secondary atmospheric driver (gusts, UV, or thermal swing)
  if (current.windGusts >= 40) {
    const gust = formatWindSpeed(current.windGusts, unit);
    parts.push(`Gusty winds reaching ${gust.value} ${gust.unitLabel}.`);
  } else if (today && today.uvIndexMax >= 6) {
    parts.push(`Peak UV reaches ${Math.round(today.uvIndexMax)} (${evaluateUvIndex(today.uvIndexMax).label}) around midday.`);
  } else if (today) {
    const swing = Math.round(
      convertTempNumber(today.tempMax, unit) - convertTempNumber(today.tempMin, unit)
    );
    if (swing >= 10) {
      parts.push(`Notable ${swing}° diurnal temperature swing between afternoon high and overnight low.`);
    } else {
      parts.push(`Steady thermal profile with ${Math.round(current.humidity)}% relative humidity.`);
    }
  }

  return parts.join(' ');
}
