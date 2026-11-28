/**
 * @module services/weatherApi
 * Client service for city geocoding, browser reverse geocoding, and single-location
 * meteorological + air quality forecast retrieval via Open-Meteo and BigDataCloud.
 */
import { AirQualityData, GeocodingResult, SavedLocation, WeatherBundle } from '../types/weather';

const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';
const AQI_BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEOCODING_BASE = 'https://geocoding-api.open-meteo.com/v1/search';

/** Default pinned benchmark cities shown on initial load when no saved preferences exist. */
export const DEFAULT_LOCATIONS: SavedLocation[] = [
  {
    id: '5391959',
    name: 'San Francisco',
    admin1: 'California',
    country: 'United States',
    latitude: 37.7749,
    longitude: -122.4194,
    timezone: 'America/Los_Angeles',
  },
  {
    id: '5128581',
    name: 'New York',
    admin1: 'New York',
    country: 'United States',
    latitude: 40.7128,
    longitude: -74.006,
    timezone: 'America/New_York',
  },
  {
    id: '2643743',
    name: 'London',
    admin1: 'England',
    country: 'United Kingdom',
    latitude: 51.5074,
    longitude: -0.1278,
    timezone: 'Europe/London',
  },
  {
    id: '1850147',
    name: 'Tokyo',
    admin1: 'Tokyo',
    country: 'Japan',
    latitude: 35.6762,
    longitude: 139.6503,
    timezone: 'Asia/Tokyo',
  },
  {
    id: '3413829',
    name: 'Reykjavik',
    admin1: 'Capital Region',
    country: 'Iceland',
    latitude: 64.1466,
    longitude: -21.9426,
    timezone: 'Atlantic/Reykjavik',
  },
];

/**
 * Searches global cities and administrative regions matching a partial query string.
 * @param query - User-entered location query (minimum 2 characters).
 * @param signal - Optional AbortSignal to cancel superseded keystrokes.
 * @returns List of up to 7 geocoded candidate locations.
 */
export async function searchCities(query: string, signal?: AbortSignal): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = `${GEOCODING_BASE}?name=${encodeURIComponent(trimmed)}&count=7&language=en&format=json`;
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error('Failed to search locations');
  }
  const data = await res.json();
  return Array.isArray(data.results) ? data.results : [];
}

/**
 * Resolves GPS latitude/longitude coordinates into a human-readable city/country object.
 * Falls back to formatted coordinates if the reverse geocoding endpoint is unavailable.
 */
export async function reverseGeocodeName(lat: number, lon: number): Promise<SavedLocation> {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const city = data.city || data.locality || data.principalSubdivision;
      const country = data.countryName || '';
      if (city) {
        return {
          id: `geo-${lat.toFixed(3)}-${lon.toFixed(3)}`,
          name: city,
          admin1: data.principalSubdivision && data.principalSubdivision !== city ? data.principalSubdivision : undefined,
          country: country || 'Current Location',
          latitude: lat,
          longitude: lon,
        };
      }
    }
  } catch {
    // Fallback below if reverse geocoder is unreachable
  }

  return {
    id: `geo-${lat.toFixed(3)}-${lon.toFixed(3)}`,
    name: 'Current Location',
    country: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
    latitude: lat,
    longitude: lon,
  };
}

/**
 * Fetches current weather, 24h hourly telemetry, 7-day daily forecast, and US AQI data
 * for a given location in parallel requests.
 * @param location - Target city/coordinate metadata.
 * @param signal - Optional AbortSignal for request cancellation.
 * @returns Normalized `WeatherBundle` ready for dashboard rendering.
 */
export async function fetchWeatherBundle(location: SavedLocation, signal?: AbortSignal): Promise<WeatherBundle> {
  // Task 1: Build Open-Meteo forecast query parameters (current, hourly, 8-day daily)
  const forecastParams = new URLSearchParams({
    latitude: location.latitude.toString(),
    longitude: location.longitude.toString(),
    timezone: 'auto',
    forecast_days: '8',
    current: [
      'temperature_2m',
      'relative_humidity_2m',
      'apparent_temperature',
      'is_day',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'pressure_msl',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
    ].join(','),
    hourly: [
      'temperature_2m',
      'relative_humidity_2m',
      'dew_point_2m',
      'apparent_temperature',
      'precipitation_probability',
      'precipitation',
      'weather_code',
      'visibility',
      'wind_speed_10m',
      'wind_direction_10m',
      'uv_index',
      'is_day',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'sunrise',
      'sunset',
      'uv_index_max',
      'precipitation_sum',
      'precipitation_probability_max',
      'wind_speed_10m_max',
      'wind_gusts_10m_max',
    ].join(','),
  });

  // Task 2: Build Air Quality query parameters (soft-fails gracefully if unavailable)
  const aqiParams = new URLSearchParams({
    latitude: location.latitude.toString(),
    longitude: location.longitude.toString(),
    timezone: 'auto',
    current: ['us_aqi', 'pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide'].join(','),
  });

  // Task 3: Execute forecast and AQI fetches concurrently
  const [forecastRes, aqiRes] = await Promise.all([
    fetch(`${FORECAST_BASE}?${forecastParams.toString()}`, { signal }),
    fetch(`${AQI_BASE}?${aqiParams.toString()}`, { signal }).catch(() => null),
  ]);

  if (!forecastRes.ok) {
    throw new Error(`Weather service unavailable (${forecastRes.status})`);
  }

  const forecast = await forecastRes.json();

  // Task 4: Parse optional Air Quality telemetry
  let airQuality: AirQualityData | null = null;
  if (aqiRes && aqiRes.ok) {
    try {
      const aqiData = await aqiRes.json();
      if (aqiData.current) {
        airQuality = {
          usAqi: Math.round(aqiData.current.us_aqi ?? 0),
          pm25: Number((aqiData.current.pm2_5 ?? 0).toFixed(1)),
          pm10: Number((aqiData.current.pm10 ?? 0).toFixed(1)),
          ozone: Number((aqiData.current.ozone ?? 0).toFixed(1)),
          nitrogenDioxide: Number((aqiData.current.nitrogen_dioxide ?? 0).toFixed(1)),
        };
      }
    } catch {
      airQuality = null;
    }
  }

  // Task 5: Align hourly slice to the current observation hour and slice 25 points (Now + 24h)
  const hourlyTimes: string[] = forecast.hourly?.time ?? [];
  const currentTimeStr: string = forecast.current?.time ?? '';

  const currentHourPrefix = currentTimeStr.slice(0, 13);
  let startIndex = hourlyTimes.findIndex((t) => t.startsWith(currentHourPrefix));
  if (startIndex < 0) startIndex = 0;

  const currentDewPoint = forecast.hourly?.dew_point_2m?.[startIndex] ?? forecast.current.temperature_2m - 4;
  const currentVisibility = forecast.hourly?.visibility?.[startIndex] ?? 24000;
  const currentUv = forecast.hourly?.uv_index?.[startIndex] ?? 0;

  const hourly = hourlyTimes.slice(startIndex, startIndex + 25).map((time, offset) => {
    const idx = startIndex + offset;
    return {
      time,
      temperature: forecast.hourly.temperature_2m[idx],
      apparentTemperature: forecast.hourly.apparent_temperature[idx],
      precipProbability: forecast.hourly.precipitation_probability[idx] ?? 0,
      precipitation: forecast.hourly.precipitation[idx] ?? 0,
      weatherCode: forecast.hourly.weather_code[idx] ?? 0,
      windSpeed: forecast.hourly.wind_speed_10m[idx] ?? 0,
      windDirection: forecast.hourly.wind_direction_10m[idx] ?? 0,
      uvIndex: forecast.hourly.uv_index[idx] ?? 0,
      humidity: forecast.hourly.relative_humidity_2m[idx] ?? 0,
      isDay: Boolean(forecast.hourly.is_day[idx]),
    };
  });

  // Task 6: Normalize the 7-day extended daily forecast array
  const dailyDates: string[] = forecast.daily?.time ?? [];
  const daily = dailyDates.slice(0, 7).map((date, i) => ({
    date,
    weatherCode: forecast.daily.weather_code[i] ?? 0,
    tempMax: forecast.daily.temperature_2m_max[i],
    tempMin: forecast.daily.temperature_2m_min[i],
    sunrise: forecast.daily.sunrise[i],
    sunset: forecast.daily.sunset[i],
    uvIndexMax: forecast.daily.uv_index_max[i] ?? 0,
    precipitationSum: forecast.daily.precipitation_sum[i] ?? 0,
    precipProbabilityMax: forecast.daily.precipitation_probability_max[i] ?? 0,
    windSpeedMax: forecast.daily.wind_speed_10m_max[i] ?? 0,
    windGustsMax: forecast.daily.wind_gusts_10m_max[i] ?? 0,
  }));

  return {
    location,
    timezone: forecast.timezone ?? 'UTC',
    utcOffsetSeconds: forecast.utc_offset_seconds ?? 0,
    current: {
      time: currentTimeStr,
      temperature: forecast.current.temperature_2m,
      apparentTemperature: forecast.current.apparent_temperature,
      humidity: forecast.current.relative_humidity_2m,
      dewPoint: currentDewPoint,
      isDay: Boolean(forecast.current.is_day),
      precipitation: forecast.current.precipitation ?? 0,
      weatherCode: forecast.current.weather_code ?? 0,
      cloudCover: forecast.current.cloud_cover ?? 0,
      pressureMsl: forecast.current.pressure_msl ?? 1013,
      windSpeed: forecast.current.wind_speed_10m ?? 0,
      windDirection: forecast.current.wind_direction_10m ?? 0,
      windGusts: forecast.current.wind_gusts_10m ?? 0,
      visibility: currentVisibility,
      uvIndex: currentUv,
    },
    hourly,
    daily,
    airQuality,
    fetchedAt: Date.now(),
  };
}
