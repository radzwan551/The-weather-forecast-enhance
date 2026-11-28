export type TemperatureUnit = 'celsius' | 'fahrenheit';

export interface SavedLocation {
  id: string;
  name: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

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

export interface AirQualityData {
  usAqi: number;
  pm25: number;
  pm10: number;
  ozone: number;
  nitrogenDioxide: number;
}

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

export type RegionId = 'us' | 'eu' | 'asia' | 'americas' | 'oceania';

export interface RegionalStation {
  id: string;
  name: string;
  stateCode: string;
  country: string;
  latitude: number;
  longitude: number;
}

export interface RegionPreset {
  id: RegionId;
  label: string;
  center: { lat: number; lng: number };
  zoom: number;
  stations: RegionalStation[];
}

export type HazardKind =
  | 'lightning'
  | 'heavy-rain'
  | 'wind'
  | 'heat'
  | 'freeze'
  | 'fog'
  | 'rain-watch';

export type HazardSeverity = 'severe' | 'moderate' | 'advisory' | 'none';

export interface WeatherHazard {
  kind: HazardKind;
  label: string;
  severity: HazardSeverity;
  detail: string;
}

export type WeatherOverlayMode = 'precipitation' | 'thermal' | 'wind';

export interface WeatherModelInfo {
  id: string;
  label: string;
  resolution: string;
}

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
