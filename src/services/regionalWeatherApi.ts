/**
 * @module services/regionalWeatherApi
 * Regional meteorological aggregation service.
 * Provides macro-region station presets, zoom-adaptive NWP model selection,
 * spatial grid generation (surrounding sectors + viewport sampling), hazard classification,
 * batched Open-Meteo multi-point queries with 6-hour timelapse frames, and official
 * Google Weather API / NOAA NWS alert lookups.
 */
import {
  HazardSeverity,
  OfficialWeatherAlert,
  RegionId,
  RegionPreset,
  RegionalStation,
  SavedLocation,
  StationHourlyFrame,
  StationWeatherReading,
  WeatherHazard,
  WeatherModelInfo,
} from '../types/weather';

const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';

/** Macro-region camera presets paired with representative meteorological anchor stations. */
export const REGION_PRESETS: RegionPreset[] = [
  {
    id: 'us',
    label: 'United States',
    center: { lat: 39.2, lng: -96.5 },
    zoom: 4,
    stations: [
      { id: 'us-wa', name: 'Seattle', stateCode: 'WA', country: 'United States', latitude: 47.6062, longitude: -122.3321 },
      { id: 'us-ca-sf', name: 'San Francisco', stateCode: 'CA', country: 'United States', latitude: 37.7749, longitude: -122.4194 },
      { id: 'us-ca-la', name: 'Los Angeles', stateCode: 'CA', country: 'United States', latitude: 34.0522, longitude: -118.2437 },
      { id: 'us-az', name: 'Phoenix', stateCode: 'AZ', country: 'United States', latitude: 33.4484, longitude: -112.074 },
      { id: 'us-co', name: 'Denver', stateCode: 'CO', country: 'United States', latitude: 39.7392, longitude: -104.9903 },
      { id: 'us-mn', name: 'Minneapolis', stateCode: 'MN', country: 'United States', latitude: 44.9778, longitude: -93.265 },
      { id: 'us-il', name: 'Chicago', stateCode: 'IL', country: 'United States', latitude: 41.8781, longitude: -87.6298 },
      { id: 'us-tx-dal', name: 'Dallas', stateCode: 'TX', country: 'United States', latitude: 32.7767, longitude: -96.797 },
      { id: 'us-tx-hou', name: 'Houston', stateCode: 'TX', country: 'United States', latitude: 29.7604, longitude: -95.3698 },
      { id: 'us-la', name: 'New Orleans', stateCode: 'LA', country: 'United States', latitude: 29.9511, longitude: -90.0715 },
      { id: 'us-ga', name: 'Atlanta', stateCode: 'GA', country: 'United States', latitude: 33.749, longitude: -84.388 },
      { id: 'us-fl', name: 'Miami', stateCode: 'FL', country: 'United States', latitude: 25.7617, longitude: -80.1918 },
      { id: 'us-dc', name: 'Washington', stateCode: 'DC', country: 'United States', latitude: 38.9072, longitude: -77.0369 },
      { id: 'us-ny', name: 'New York', stateCode: 'NY', country: 'United States', latitude: 40.7128, longitude: -74.006 },
      { id: 'us-ma', name: 'Boston', stateCode: 'MA', country: 'United States', latitude: 42.3601, longitude: -71.0589 },
    ],
  },
  {
    id: 'eu',
    label: 'Europe',
    center: { lat: 48.8, lng: 10.5 },
    zoom: 4,
    stations: [
      { id: 'eu-uk', name: 'London', stateCode: 'ENG', country: 'United Kingdom', latitude: 51.5074, longitude: -0.1278 },
      { id: 'eu-ie', name: 'Dublin', stateCode: 'DUB', country: 'Ireland', latitude: 53.3498, longitude: -6.2603 },
      { id: 'eu-pt', name: 'Lisbon', stateCode: 'LIS', country: 'Portugal', latitude: 38.7223, longitude: -9.1393 },
      { id: 'eu-es', name: 'Madrid', stateCode: 'MD', country: 'Spain', latitude: 40.4168, longitude: -3.7038 },
      { id: 'eu-fr', name: 'Paris', stateCode: 'IDF', country: 'France', latitude: 48.8566, longitude: 2.3522 },
      { id: 'eu-nl', name: 'Amsterdam', stateCode: 'NH', country: 'Netherlands', latitude: 52.3676, longitude: 4.9041 },
      { id: 'eu-de', name: 'Berlin', stateCode: 'BE', country: 'Germany', latitude: 52.52, longitude: 13.405 },
      { id: 'eu-ch', name: 'Zurich', stateCode: 'ZH', country: 'Switzerland', latitude: 47.3769, longitude: 8.5417 },
      { id: 'eu-it', name: 'Rome', stateCode: 'RM', country: 'Italy', latitude: 41.9028, longitude: 12.4964 },
      { id: 'eu-at', name: 'Vienna', stateCode: 'W', country: 'Austria', latitude: 48.2082, longitude: 16.3738 },
      { id: 'eu-no', name: 'Oslo', stateCode: 'OS', country: 'Norway', latitude: 59.9139, longitude: 10.7522 },
      { id: 'eu-se', name: 'Stockholm', stateCode: 'AB', country: 'Sweden', latitude: 59.3293, longitude: 18.0686 },
      { id: 'eu-pl', name: 'Warsaw', stateCode: 'MZ', country: 'Poland', latitude: 52.2297, longitude: 21.0122 },
      { id: 'eu-gr', name: 'Athens', stateCode: 'AT', country: 'Greece', latitude: 37.9838, longitude: 23.7275 },
    ],
  },
  {
    id: 'asia',
    label: 'Asia-Pacific',
    center: { lat: 21.0, lng: 112.0 },
    zoom: 4,
    stations: [
      { id: 'as-jp-tok', name: 'Tokyo', stateCode: 'TYO', country: 'Japan', latitude: 35.6762, longitude: 139.6503 },
      { id: 'as-jp-spk', name: 'Sapporo', stateCode: 'HKD', country: 'Japan', latitude: 43.0618, longitude: 141.3545 },
      { id: 'as-kr', name: 'Seoul', stateCode: 'SEL', country: 'South Korea', latitude: 37.5665, longitude: 126.978 },
      { id: 'as-tw', name: 'Taipei', stateCode: 'TPE', country: 'Taiwan', latitude: 25.033, longitude: 121.5654 },
      { id: 'as-ph', name: 'Manila', stateCode: 'MNL', country: 'Philippines', latitude: 14.5995, longitude: 120.9842 },
      { id: 'as-th', name: 'Bangkok', stateCode: 'BKK', country: 'Thailand', latitude: 13.7563, longitude: 100.5018 },
      { id: 'as-my', name: 'Kuala Lumpur', stateCode: 'KUL', country: 'Malaysia', latitude: 3.139, longitude: 101.6869 },
      { id: 'as-sg', name: 'Singapore', stateCode: 'SG', country: 'Singapore', latitude: 1.3521, longitude: 103.8198 },
      { id: 'as-id', name: 'Jakarta', stateCode: 'JKT', country: 'Indonesia', latitude: -6.2088, longitude: 106.8456 },
      { id: 'as-in-del', name: 'New Delhi', stateCode: 'DL', country: 'India', latitude: 28.6139, longitude: 77.209 },
      { id: 'as-in-bom', name: 'Mumbai', stateCode: 'MH', country: 'India', latitude: 19.076, longitude: 72.8777 },
    ],
  },
  {
    id: 'americas',
    label: 'Canada & Latin America',
    center: { lat: 14.0, lng: -76.0 },
    zoom: 3,
    stations: [
      { id: 'am-bc', name: 'Vancouver', stateCode: 'BC', country: 'Canada', latitude: 49.2827, longitude: -123.1207 },
      { id: 'am-ab', name: 'Calgary', stateCode: 'AB', country: 'Canada', latitude: 51.0447, longitude: -114.0719 },
      { id: 'am-on', name: 'Toronto', stateCode: 'ON', country: 'Canada', latitude: 43.6532, longitude: -79.3832 },
      { id: 'am-qc', name: 'Montreal', stateCode: 'QC', country: 'Canada', latitude: 45.5017, longitude: -73.5673 },
      { id: 'am-mx', name: 'Mexico City', stateCode: 'CDMX', country: 'Mexico', latitude: 19.4326, longitude: -99.1332 },
      { id: 'am-cun', name: 'Cancun', stateCode: 'QROO', country: 'Mexico', latitude: 21.1619, longitude: -86.8515 },
      { id: 'am-co', name: 'Bogota', stateCode: 'DC', country: 'Colombia', latitude: 4.711, longitude: -74.0721 },
      { id: 'am-pe', name: 'Lima', stateCode: 'LIM', country: 'Peru', latitude: -12.0464, longitude: -77.0428 },
      { id: 'am-br-sp', name: 'Sao Paulo', stateCode: 'SP', country: 'Brazil', latitude: -23.5505, longitude: -46.6333 },
      { id: 'am-cl', name: 'Santiago', stateCode: 'RM', country: 'Chile', latitude: -33.4489, longitude: -70.6693 },
      { id: 'am-ar', name: 'Buenos Aires', stateCode: 'BA', country: 'Argentina', latitude: -34.6037, longitude: -58.3816 },
    ],
  },
  {
    id: 'oceania',
    label: 'Australia & NZ',
    center: { lat: -29.0, lng: 142.0 },
    zoom: 4,
    stations: [
      { id: 'oc-wa', name: 'Perth', stateCode: 'WA', country: 'Australia', latitude: -31.9505, longitude: 115.8605 },
      { id: 'oc-nt', name: 'Darwin', stateCode: 'NT', country: 'Australia', latitude: -12.4634, longitude: 130.8456 },
      { id: 'oc-sa', name: 'Adelaide', stateCode: 'SA', country: 'Australia', latitude: -34.9285, longitude: 138.6007 },
      { id: 'oc-vic', name: 'Melbourne', stateCode: 'VIC', country: 'Australia', latitude: -37.8136, longitude: 144.9631 },
      { id: 'oc-tas', name: 'Hobart', stateCode: 'TAS', country: 'Australia', latitude: -42.8821, longitude: 147.3272 },
      { id: 'oc-nsw', name: 'Sydney', stateCode: 'NSW', country: 'Australia', latitude: -33.8688, longitude: 151.2093 },
      { id: 'oc-qld', name: 'Brisbane', stateCode: 'QLD', country: 'Australia', latitude: -27.4705, longitude: 153.026 },
      { id: 'oc-nz', name: 'Auckland', stateCode: 'AKL', country: 'New Zealand', latitude: -36.8485, longitude: 174.7633 },
    ],
  },
];

/**
 * Looks up a regional viewport preset by ID, defaulting to `'us'` if unmatched.
 */
export function getRegionPreset(id: RegionId): RegionPreset {
  return REGION_PRESETS.find((r) => r.id === id) ?? REGION_PRESETS[0];
}

/**
 * Finds the macro-region preset whose stations lie closest to a target coordinate pair.
 */
export function findNearestRegionId(lat: number, lng: number): RegionId {
  let bestId: RegionId = 'us';
  let bestDist = Infinity;

  for (const preset of REGION_PRESETS) {
    for (const s of preset.stations) {
      const dLat = s.latitude - lat;
      const dLng = s.longitude - lng;
      const dist = dLat * dLat + dLng * dLng;
      if (dist < bestDist) {
        bestDist = dist;
        bestId = preset.id;
      }
    }
  }
  return bestId;
}

/**
 * Selects an optimal regional NWP forecast model based on map zoom level and geography.
 * Uses seamless regional model chains (e.g., NOAA HRRR/GFS, DWD ICON-D2/EU, JMA MSM, CMC HRDPS)
 * when zoomed in for finer local precipitation/wind resolution, and global blend when zoomed out.
 */
export function selectRegionalWeatherModel(
  lat: number,
  lng: number,
  zoom: number
): WeatherModelInfo {
  if (zoom < 5.5) {
    return {
      id: 'best_match',
      label: 'Global Multi-Model Blend',
      resolution: 'Synoptic',
    };
  }

  // Continental US (NOAA HRRR 3km + GFS seamless)
  if (lat >= 23 && lat <= 50 && lng >= -128 && lng <= -65) {
    return {
      id: 'gfs_seamless',
      label: 'NOAA HRRR / GFS Seamless',
      resolution: '3 km local',
    };
  }

  // Canada (CMC HRDPS 2.5km seamless)
  if (lat > 43 && lat <= 70 && lng >= -140 && lng <= -52) {
    return {
      id: 'gem_seamless',
      label: 'CMC HRDPS / GEM Seamless',
      resolution: '2.5 km local',
    };
  }

  // Europe (DWD ICON-D2 2.2km / ICON-EU 7km seamless)
  if (lat >= 35 && lat <= 68 && lng >= -12 && lng <= 32) {
    return {
      id: 'icon_seamless',
      label: 'DWD ICON-D2 / EU Seamless',
      resolution: '2–7 km local',
    };
  }

  // Japan (JMA MSM 5km seamless)
  if (lat >= 24 && lat <= 46 && lng >= 122 && lng <= 150) {
    return {
      id: 'jma_seamless',
      label: 'JMA MSM Seamless',
      resolution: '5 km local',
    };
  }

  return {
    id: 'best_match',
    label: 'Regional High-Res Blend',
    resolution: 'Adaptive',
  };
}

/** Clamps latitude inside valid Mercator bounds `[-80, 80]` to avoid polar distortion. */
function clampLat(lat: number): number {
  return Math.max(-80, Math.min(80, lat));
}

/** Normalizes longitude into the standard `[-180, 180]` degree range. */
function wrapLng(lng: number): number {
  let v = lng;
  while (v > 180) v -= 360;
  while (v < -180) v += 360;
  return v;
}

/**
 * Generates the searched target station plus an 8-point radial meteorological ring around it
 * so local spatial field overlays render smoothly around any searched city.
 */
export function buildSurroundingStations(loc: SavedLocation): RegionalStation[] {
  const shortCode =
    (loc.admin1 || loc.country || loc.name)
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'LOC';

  const targetStation: RegionalStation = {
    id: `target-${loc.id}`,
    name: loc.name,
    stateCode: shortCode,
    country: loc.country,
    latitude: loc.latitude,
    longitude: loc.longitude,
  };

  const offsets = [
    { id: 'n', label: 'North Sector', dLat: 2.2, dLng: 0 },
    { id: 'ne', label: 'NE Sector', dLat: 1.7, dLng: 2.1 },
    { id: 'e', label: 'East Sector', dLat: 0, dLng: 2.5 },
    { id: 'se', label: 'SE Sector', dLat: -1.7, dLng: 2.1 },
    { id: 's', label: 'South Sector', dLat: -2.2, dLng: 0 },
    { id: 'sw', label: 'SW Sector', dLat: -1.7, dLng: -2.1 },
    { id: 'w', label: 'West Sector', dLat: 0, dLng: -2.5 },
    { id: 'nw', label: 'NW Sector', dLat: 1.7, dLng: -2.1 },
  ];

  const ringStations: RegionalStation[] = offsets.map((o) => ({
    id: `grid-${loc.id}-${o.id}`,
    name: `${loc.name} (${o.label})`,
    stateCode: o.id.toUpperCase(),
    country: loc.country,
    latitude: clampLat(loc.latitude + o.dLat),
    longitude: wrapLng(loc.longitude + o.dLng),
  }));

  return [targetStation, ...ringStations];
}

/**
 * Generates a fine 3x4 spatial meteorological grid inside the visible map bounds
 * when zoomed in so precipitation, thermal, and wind overlays adapt to local terrain.
 */
export function buildViewportGridStations(bounds: {
  north: number;
  south: number;
  east: number;
  west: number;
}): RegionalStation[] {
  const latSpan = bounds.north - bounds.south;
  // Handle antimeridian cleanly
  let lngSpan = bounds.east - bounds.west;
  if (lngSpan < 0) lngSpan += 360;

  if (latSpan <= 0 || lngSpan <= 0 || latSpan > 65 || lngSpan > 110) {
    return [];
  }

  const rows = 3;
  const cols = 4;
  const stations: RegionalStation[] = [];

  for (let r = 0; r < rows; r++) {
    const latFrac = 0.16 + (r / (rows - 1)) * 0.68;
    const lat = clampLat(bounds.south + latFrac * latSpan);
    for (let c = 0; c < cols; c++) {
      const lngFrac = 0.14 + (c / (cols - 1)) * 0.72;
      const lng = wrapLng(bounds.west + lngFrac * lngSpan);
      stations.push({
        id: `vp-grid-${r}-${c}`,
        name: `Grid (${lat.toFixed(1)}°, ${lng.toFixed(1)}°)`,
        stateCode: `${r + 1}${String.fromCharCode(65 + c)}`,
        country: 'Viewport Sample',
        latitude: lat,
        longitude: lng,
      });
    }
  }

  return stations;
}

const SEVERITY_RANK: Record<HazardSeverity, number> = {
  severe: 3,
  moderate: 2,
  advisory: 1,
  none: 0,
};

/**
 * Evaluates surface observations and convective instability (CAPE) to classify
 * active hazards (lightning, heavy rain, high wind, extreme heat, freeze, fog)
 * and compute overall station severity.
 */
export function evaluateStationHazards(params: {
  temperature: number;
  apparentTemperature: number;
  weatherCode: number;
  precipitationNow: number;
  rainProbNext12h: number;
  rainSumNext12h: number;
  windGusts: number;
  cape: number;
  visibility: number;
}): {
  hazards: WeatherHazard[];
  lightningRisk: 'High' | 'Elevated' | 'Low';
  highestSeverity: HazardSeverity;
} {
  const hazards: WeatherHazard[] = [];
  let lightningRisk: 'High' | 'Elevated' | 'Low' = 'Low';

  // Task 1: Assess thunderstorm / convective CAPE lightning risk
  if (params.weatherCode >= 95) {
    lightningRisk = 'High';
    hazards.push({
      kind: 'lightning',
      label: params.weatherCode >= 96 ? 'Severe Storm & Hail' : 'Thunderstorm & Lightning',
      severity: 'severe',
      detail: `Active thunderstorm conditions with ${Math.round(params.cape)} J/kg CAPE instability.`,
    });
  } else if (params.cape >= 1000 && params.rainProbNext12h >= 35) {
    lightningRisk = 'Elevated';
    hazards.push({
      kind: 'lightning',
      label: 'Lightning Potential',
      severity: 'moderate',
      detail: `Convective energy at ${Math.round(params.cape)} J/kg with ${Math.round(params.rainProbNext12h)}% storm chance.`,
    });
  } else if (params.cape >= 500 && params.rainProbNext12h >= 40) {
    lightningRisk = 'Elevated';
  }

  // Task 2: Check short-term heavy rainfall or rain watch conditions
  if (
    params.precipitationNow >= 4 ||
    params.rainSumNext12h >= 15 ||
    params.weatherCode === 65 ||
    params.weatherCode === 82
  ) {
    hazards.push({
      kind: 'heavy-rain',
      label: 'Heavy Rain Risk',
      severity:
        params.rainSumNext12h >= 25 || params.precipitationNow >= 7 ? 'severe' : 'moderate',
      detail: `${params.rainSumNext12h.toFixed(1)} mm rainfall forecast over next 12h.`,
    });
  } else if (params.rainProbNext12h >= 50) {
    hazards.push({
      kind: 'rain-watch',
      label: 'Rain Forecast',
      severity: 'advisory',
      detail: `${Math.round(params.rainProbNext12h)}% rain probability (${params.rainSumNext12h.toFixed(1)} mm / 12h).`,
    });
  }

  // Task 3: Flag damaging wind gusts (>= 55 km/h)
  if (params.windGusts >= 55) {
    hazards.push({
      kind: 'wind',
      label: params.windGusts >= 75 ? 'Damaging Wind Gusts' : 'High Wind Advisory',
      severity: params.windGusts >= 75 ? 'severe' : 'moderate',
      detail: `Peak wind gusts reaching ${Math.round(params.windGusts)} km/h.`,
    });
  }

  // Task 4: Flag extreme apparent heat
  if (params.apparentTemperature >= 38) {
    hazards.push({
      kind: 'heat',
      label: 'Extreme Heat',
      severity: params.apparentTemperature >= 42 ? 'severe' : 'moderate',
      detail: `Heat index feels like ${Math.round(params.apparentTemperature)}°C.`,
    });
  }

  // Task 5: Flag freezing precipitation, snow, or icy surface advisories
  const isFreezingPrecip = [56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(params.weatherCode);
  if (isFreezingPrecip || (params.temperature <= 0 && params.rainProbNext12h >= 40)) {
    hazards.push({
      kind: 'freeze',
      label: isFreezingPrecip ? 'Winter / Ice Hazard' : 'Sub-Freezing Advisory',
      severity: [66, 67, 75, 86].includes(params.weatherCode) ? 'severe' : 'moderate',
      detail: `Surface temperature ${Math.round(params.temperature)}°C with wintry precipitation risk.`,
    });
  }

  // Task 6: Flag dense fog or severely reduced visibility (< 1 km)
  if (params.weatherCode === 45 || params.weatherCode === 48 || params.visibility < 1000) {
    hazards.push({
      kind: 'fog',
      label: 'Low Visibility / Fog',
      severity: params.visibility < 500 ? 'moderate' : 'advisory',
      detail: `Visibility reduced to ${(params.visibility / 1000).toFixed(1)} km.`,
    });
  }

  // Task 7: Derive overall highest severity tier across detected hazards
  let highestSeverity: HazardSeverity = 'none';
  for (const h of hazards) {
    if (SEVERITY_RANK[h.severity] > SEVERITY_RANK[highestSeverity]) {
      highestSeverity = h.severity;
    }
  }

  return { hazards, lightningRisk, highestSeverity };
}

/**
 * Executes a single batched Open-Meteo multi-coordinate request for a list of stations/grid nodes,
 * building current snapshots, 12-hour hazard summaries, and 7 hourly timelapse frames (`Now` to `+6h`).
 * @param stations - Coordinates to sample.
 * @param options - Optional target station highlighter, NWP `modelId`, and AbortSignal.
 */
export async function fetchRegionWeather(
  stations: RegionalStation[],
  options?: {
    targetId?: string;
    modelId?: string;
    signal?: AbortSignal;
  }
): Promise<StationWeatherReading[]> {
  if (stations.length === 0) return [];

  // Task 1: Serialize comma-separated coordinates for Open-Meteo batch lookup
  const lats = stations.map((s) => s.latitude.toFixed(4)).join(',');
  const lons = stations.map((s) => s.longitude.toFixed(4)).join(',');

  const params = new URLSearchParams({
    latitude: lats,
    longitude: lons,
    timezone: 'auto',
    forecast_days: '2',
    current: [
      'temperature_2m',
      'apparent_temperature',
      'is_day',
      'precipitation',
      'weather_code',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
    ].join(','),
    hourly: [
      'temperature_2m',
      'apparent_temperature',
      'weather_code',
      'is_day',
      'precipitation_probability',
      'precipitation',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
      'cape',
      'visibility',
    ].join(','),
  });

  if (options?.modelId && options.modelId !== 'best_match') {
    params.set('models', options.modelId);
  }

  const res = await fetch(`${FORECAST_BASE}?${params.toString()}`, {
    signal: options?.signal,
  });
  if (!res.ok) {
    throw new Error(`Regional weather lookup failed (${res.status})`);
  }

  const raw = await res.json();
  const entries = Array.isArray(raw) ? raw : [raw];

  // Task 2: Normalize each station response, construct 6h timelapse frames, and evaluate hazards
  return stations.map((station, i) => {
    const item = entries[i] ?? entries[0];
    const curr = item.current ?? {};
    const hourly = item.hourly ?? {};
    const hourlyTimes: string[] = hourly.time ?? [];
    const currTime: string = curr.time ?? '';
    const prefix = currTime.slice(0, 13);
    let startIdx = hourlyTimes.findIndex((t) => t.startsWith(prefix));
    if (startIdx < 0) startIdx = 0;

    const next12Probs: number[] = (hourly.precipitation_probability ?? []).slice(startIdx, startIdx + 12);
    const next12Precip: number[] = (hourly.precipitation ?? []).slice(startIdx, startIdx + 12);
    const next12Cape: number[] = (hourly.cape ?? []).slice(startIdx, startIdx + 12);

    const rainProbNext12h =
      next12Probs.length > 0 ? Math.max(...next12Probs.map((n) => n ?? 0)) : 0;
    const rainSumNext12h = next12Precip.reduce((acc, v) => acc + (v ?? 0), 0);
    const maxCape = next12Cape.length > 0 ? Math.max(...next12Cape.map((n) => n ?? 0)) : 0;
    const visibility = hourly.visibility?.[startIdx] ?? 24000;

    const temperature = curr.temperature_2m ?? hourly.temperature_2m?.[startIdx] ?? 0;
    const apparentTemperature =
      curr.apparent_temperature ?? hourly.apparent_temperature?.[startIdx] ?? temperature;
    const weatherCode = curr.weather_code ?? hourly.weather_code?.[startIdx] ?? 0;
    const precipitationNow = curr.precipitation ?? hourly.precipitation?.[startIdx] ?? 0;
    const windSpeed = curr.wind_speed_10m ?? hourly.wind_speed_10m?.[startIdx] ?? 0;
    const windDirection = curr.wind_direction_10m ?? hourly.wind_direction_10m?.[startIdx] ?? 0;
    const windGusts = curr.wind_gusts_10m ?? hourly.wind_gusts_10m?.[startIdx] ?? windSpeed;

    // Build 7 hourly frames (Now + 1h .. +6h) for 6-hour timelapse playback
    const hourlyFrames: StationHourlyFrame[] = [];
    for (let h = 0; h <= 6; h++) {
      const idx = Math.min(hourlyTimes.length - 1, startIdx + h);
      if (idx < 0) break;
      hourlyFrames.push({
        time: hourlyTimes[idx] ?? currTime,
        temperature:
          h === 0 ? temperature : (hourly.temperature_2m?.[idx] ?? temperature),
        apparentTemperature:
          h === 0
            ? apparentTemperature
            : (hourly.apparent_temperature?.[idx] ?? apparentTemperature),
        weatherCode: h === 0 ? weatherCode : (hourly.weather_code?.[idx] ?? weatherCode),
        isDay:
          h === 0
            ? Boolean(curr.is_day ?? 1)
            : Boolean(hourly.is_day?.[idx] ?? curr.is_day ?? 1),
        precipitation:
          h === 0 ? precipitationNow : (hourly.precipitation?.[idx] ?? 0),
        rainProb: hourly.precipitation_probability?.[idx] ?? 0,
        windSpeed: h === 0 ? windSpeed : (hourly.wind_speed_10m?.[idx] ?? windSpeed),
        windDirection:
          h === 0 ? windDirection : (hourly.wind_direction_10m?.[idx] ?? windDirection),
        windGusts: h === 0 ? windGusts : (hourly.wind_gusts_10m?.[idx] ?? windGusts),
        cape: hourly.cape?.[idx] ?? 0,
      });
    }

    const { hazards, lightningRisk, highestSeverity } = evaluateStationHazards({
      temperature,
      apparentTemperature,
      weatherCode,
      precipitationNow,
      rainProbNext12h,
      rainSumNext12h,
      windGusts,
      cape: maxCape,
      visibility,
    });

    return {
      station,
      temperature,
      apparentTemperature,
      weatherCode,
      isDay: Boolean(curr.is_day ?? 1),
      precipitationNow,
      rainProbNext12h,
      rainSumNext12h,
      windSpeed,
      windDirection,
      windGusts,
      cape: maxCape,
      visibility,
      lightningRisk,
      hazards,
      highestSeverity,
      isSearchedTarget: options?.targetId ? station.id === options.targetId : false,
      hourlyFrames,
    };
  });
}

/**
 * Parses GeoJSON `Polygon` or `MultiPolygon` alert geometry into Google Maps `{ lat, lng }` ring arrays.
 */
function parseGeoJsonPolygon(polygonRaw: unknown): Array<{ lat: number; lng: number }>[] | undefined {
  try {
    const geo = typeof polygonRaw === 'string' ? JSON.parse(polygonRaw) : polygonRaw;
    if (!geo || typeof geo !== 'object') return undefined;
    if (geo.type === 'Polygon' && Array.isArray(geo.coordinates)) {
      return geo.coordinates.map((ring: number[][]) =>
        ring.map(([lng, lat]) => ({ lat, lng }))
      );
    }
    if (geo.type === 'MultiPolygon' && Array.isArray(geo.coordinates)) {
      const rings: Array<{ lat: number; lng: number }>[] = [];
      for (const poly of geo.coordinates) {
        if (Array.isArray(poly) && Array.isArray(poly[0])) {
          rings.push(poly[0].map(([lng, lat]: number[]) => ({ lat, lng })));
        }
      }
      return rings;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Retrieves official public meteorological warnings at a station coordinate.
 * Queries Google Weather API `publicAlerts:lookup` first (emitting `gmp-quota-exceeded` on 429),
 * and falls back to NOAA/NWS active alerts for United States coordinates.
 */
export async function fetchOfficialAlerts(
  lat: number,
  lng: number,
  country: string,
  apiKey: string | undefined,
  signal?: AbortSignal
): Promise<OfficialWeatherAlert[]> {
  // Task 1: Primary lookup via Google Maps Platform Weather API
  if (apiKey) {
    try {
      const url = new URL('https://weather.googleapis.com/v1/publicAlerts:lookup');
      url.searchParams.append('key', apiKey);
      url.searchParams.append('location.latitude', lat.toString());
      url.searchParams.append('location.longitude', lng.toString());
      url.searchParams.append('languageCode', 'en');

      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        signal,
      });

      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      } else if (res.ok) {
        const data = await res.json();
        if (data?.error?.status === 'RESOURCE_EXHAUSTED') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        } else if (Array.isArray(data.weatherAlerts)) {
          return data.weatherAlerts.map((alert: Record<string, unknown>, idx: number) => {
            const titleObj = alert.alertTitle as { text?: string } | undefined;
            const ds = alert.dataSource as { name?: string; authorityUri?: string } | undefined;
            const instructions = Array.isArray(alert.instruction)
              ? (alert.instruction as string[]).join(' ')
              : undefined;
            return {
              id: String(alert.alertId ?? `gmp-alert-${idx}`),
              title: titleObj?.text || String(alert.eventType ?? 'Weather Alert'),
              eventType: String(alert.eventType ?? 'ADVISORY'),
              severity: String(alert.severity ?? 'MODERATE'),
              urgency: alert.urgency ? String(alert.urgency) : undefined,
              areaName: String(alert.areaName ?? 'Local region'),
              description: alert.description ? String(alert.description) : undefined,
              instruction: instructions,
              polygonCoords: parseGeoJsonPolygon(alert.polygon),
              sourceName: ds?.name || 'Official Meteorological Agency',
              sourceUrl: ds?.authorityUri || 'https://www.weather.gov/',
              expiresAt: alert.expirationTime ? String(alert.expirationTime) : undefined,
            };
          });
        } else {
          return [];
        }
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
    }
  }

  // Task 2: Fallback lookup via NOAA National Weather Service for US stations
  if (country === 'United States') {
    try {
      const nwsRes = await fetch(
        `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`,
        {
          headers: { Accept: 'application/geo+json' },
          signal,
        }
      );
      if (nwsRes.ok) {
        const geo = await nwsRes.json();
        const features = Array.isArray(geo.features) ? geo.features : [];
        return features.slice(0, 5).map(
          (
            f: { id?: string; properties?: Record<string, unknown>; geometry?: unknown },
            idx: number
          ) => {
            const p = f.properties ?? {};
            return {
              id: String(f.id ?? `nws-${idx}`),
              title: String(p.event ?? 'Weather Advisory'),
              eventType: String(p.event ?? 'ADVISORY'),
              severity: String(p.severity ?? 'Moderate').toUpperCase(),
              urgency: p.urgency ? String(p.urgency).toUpperCase() : undefined,
              areaName: String(p.areaDesc ?? 'Affected area'),
              description: p.headline ? String(p.headline) : undefined,
              instruction: p.instruction ? String(p.instruction) : undefined,
              polygonCoords: parseGeoJsonPolygon(f.geometry),
              sourceName: 'National Weather Service (NOAA)',
              sourceUrl: 'https://www.weather.gov/',
              expiresAt: p.expires ? String(p.expires) : undefined,
            };
          }
        );
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
    }
  }

  return [];
}
