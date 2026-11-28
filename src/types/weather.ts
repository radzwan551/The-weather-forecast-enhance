/**
 * @module types/weather
 * Shared TypeScript domain models for city forecasts, air quality telemetry,
 * regional map stations, hazard evaluations, spatial overlays, and official public alerts.
 */

/** Supported display unit systems for temperature and derived atmospheric metrics. */
export type TemperatureUnit = 'celsius' | 'fahrenheit';

/** Persisted or user-selected city/coordinate target. */
export interface SavedLocation {
  id: string;
  name: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

/** City search match returned by the Open-Meteo geocoding API. */
export interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  country_code?: string;
  admin1?: string;
  timezone?: string;
}

/** Instantaneous observed/modeled surface conditions at a location. */
export interface CurrentConditions {
  time: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  dewPoint: number;
  isDay: boolean;
  precipitation: number;
  weatherCode: number;
  cloudCover: number;
  pressureMsl: number;
  windSpeed: number;
  windDirection: number;
  windGusts: number;
  visibility: number;
  uvIndex: number;
}

/** Single hourly forecast data point for the 24-hour telemetry chart. */
export interface HourlyPoint {
  time: string;
  temperature: number;
  apparentTemperature: number;
  precipProbability: number;
  precipitation: number;
  weatherCode: number;
  windSpeed: number;
  windDirection: number;
  uvIndex: number;
  humidity: number;
  isDay: boolean;
}

/** Aggregated daily forecast metrics for the 7-day extended outlook. */
export interface DailyForecast {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  sunrise: string;
  sunset: string;
  uvIndexMax: number;
  precipitationSum: number;
  precipProbabilityMax: number;
  windSpeedMax: number;
  windGustsMax: number;
}

/** Surface air quality index and pollutant concentration snapshot. */
export interface AirQualityData {
  usAqi: number;
  pm25: number;
  pm10: number;
  ozone: number;
  nitrogenDioxide: number;
}

/** Complete forecast payload assembled for the active city dashboard. */
export interface WeatherBundle {
  location: SavedLocation;
  timezone: string;
  utcOffsetSeconds: number;
  current: CurrentConditions;
  hourly: HourlyPoint[];
  daily: DailyForecast[];
  airQuality: AirQualityData | null;
  fetchedAt: number;
}

/** Preconfigured continental/macro-region viewports for the regional map. */
export type RegionId = 'us' | 'eu' | 'asia' | 'americas' | 'oceania';

/** Geographic weather station or synthetic spatial grid sample node. */
export interface RegionalStation {
  id: string;
  name: string;
  stateCode: string;
  country: string;
  latitude: number;
  longitude: number;
}

/** Regional map viewport preset paired with representative benchmark stations. */
export interface RegionPreset {
  id: RegionId;
  label: string;
  center: { lat: number; lng: number };
  zoom: number;
  stations: RegionalStation[];
}

/** Categorized meteorological hazard classifications evaluated per station. */
export type HazardKind =
  | 'lightning'
  | 'heavy-rain'
  | 'wind'
  | 'heat'
  | 'freeze'
  | 'fog'
  | 'rain-watch';

/** Relative severity tiers used for marker styling and hazard sorting. */
export type HazardSeverity = 'severe' | 'moderate' | 'advisory' | 'none';

/** Evaluated local weather hazard derived from forecast parameters. */
export interface WeatherHazard {
  kind: HazardKind;
  label: string;
  severity: HazardSeverity;
  detail: string;
}

/** Spatial field overlay layer modes available on the regional map. */
export type WeatherOverlayMode = 'precipitation' | 'thermal' | 'wind';

/** Metadata describing the active zoom-adaptive Numerical Weather Prediction model. */
export interface WeatherModelInfo {
  id: string;
  label: string;
  resolution: string;
}

/** Single hourly snapshot (Now through +6h) used during 6-hour timelapse playback. */
export interface StationHourlyFrame {
  time: string;
  temperature: number;
  apparentTemperature: number;
  weatherCode: number;
  isDay: boolean;
  precipitation: number;
  rainProb: number;
  windSpeed: number;
  windDirection: number;
  windGusts: number;
  cape: number;
}

/** Station-level weather reading including hazards and 7-frame timelapse series. */
export interface StationWeatherReading {
  station: RegionalStation;
  temperature: number;
  apparentTemperature: number;
  weatherCode: number;
  isDay: boolean;
  precipitationNow: number;
  rainProbNext12h: number;
  rainSumNext12h: number;
  windSpeed: number;
  windDirection: number;
  windGusts: number;
  cape: number;
  visibility: number;
  lightningRisk: 'High' | 'Elevated' | 'Low';
  hazards: WeatherHazard[];
  highestSeverity: HazardSeverity;
  isSearchedTarget?: boolean;
  hourlyFrames: StationHourlyFrame[];
}

/** Official government/meteorological agency alert and optional polygon boundary. */
export interface OfficialWeatherAlert {
  id: string;
  title: string;
  eventType: string;
  severity: string;
  urgency?: string;
  areaName: string;
  description?: string;
  instruction?: string;
  polygonCoords?: Array<{ lat: number; lng: number }>[];
  sourceName: string;
  sourceUrl: string;
  expiresAt?: string;
}
