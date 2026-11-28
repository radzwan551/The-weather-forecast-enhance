/**
 * @module components/RegionalWeatherMap
 * Interactive Google Maps regional weather, hazard, and spatial field explorer.
 * Features zoom-adaptive NWP model switching, viewport grid sampling,
 * 2D precipitation/thermal/wind overlays, a 6-hour forecast timelapse scrubber,
 * lightning/hazard radius rings, and official Google Weather API / NOAA NWS alert polygons.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowLeftRight,
  CloudLightning,
  CloudRain,
  ExternalLink,
  Flame,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Snowflake,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  buildSurroundingStations,
  buildViewportGridStations,
  fetchOfficialAlerts,
  fetchRegionWeather,
  findNearestRegionId,
  getRegionPreset,
  REGION_PRESETS,
  selectRegionalWeatherModel,
} from '../services/regionalWeatherApi';
import {
  HazardKind,
  OfficialWeatherAlert,
  RegionId,
  RegionalStation,
  SavedLocation,
  StationWeatherReading,
  TemperatureUnit,
  WeatherModelInfo,
  WeatherOverlayMode,
} from '../types/weather';
import {
  convertTempNumber,
  formatCardinalDirection,
  formatHourLabel,
  formatTemp,
  formatWindSpeed,
  interpretWeatherCode,
} from '../utils/weatherCodes';
import { FallbackWeatherMap } from './FallbackWeatherMap';
import { WeatherFieldOverlay } from './WeatherFieldOverlay';
import { WeatherGlyph } from './WeatherGlyph';

/** Props for `RegionalWeatherMap`. */
interface RegionalWeatherMapProps {
  activeLocation: SavedLocation;
  locationUpdateSeq: number;
  unit: TemperatureUnit;
  theme: 'light' | 'dark';
  onInspectCityForecast: (loc: SavedLocation) => void;
}

/** Geographic bounds and zoom snapshot emitted after user pan/zoom settles. */
interface ViewportSnapshot {
  zoom: number;
  center: { lat: number; lng: number };
  bounds: { north: number; south: number; east: number; west: number };
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

/** Ordered cycle sequence used by the "Swap Overlay" button. */
const OVERLAY_ORDER: WeatherOverlayMode[] = ['precipitation', 'thermal', 'wind'];

/**
 * Resolves station metrics at a given timelapse offset (`0` = current observation, `1..6` = +1h..+6h).
 */
function getReadingAtFrame(reading: StationWeatherReading, frameIndex: number) {
  const frame = reading.hourlyFrames[frameIndex] ?? reading.hourlyFrames[0];
  if (!frame || frameIndex === 0) {
    return {
      time: frame?.time ?? '',
      temperature: reading.temperature,
      apparentTemperature: reading.apparentTemperature,
      weatherCode: reading.weatherCode,
      isDay: reading.isDay,
      precipitation: reading.precipitationNow,
      rainProb: reading.rainProbNext12h,
      windSpeed: reading.windSpeed,
      windDirection: reading.windDirection,
      windGusts: reading.windGusts,
      cape: reading.cape,
      lightningRisk: reading.lightningRisk,
    };
  }

  const lightningRisk: 'High' | 'Elevated' | 'Low' =
    frame.weatherCode >= 95
      ? 'High'
      : frame.cape >= 500 && frame.rainProb >= 35
        ? 'Elevated'
        : 'Low';

  return {
    time: frame.time,
    temperature: frame.temperature,
    apparentTemperature: frame.apparentTemperature,
    weatherCode: frame.weatherCode,
    isDay: frame.isDay,
    precipitation: frame.precipitation,
    rainProb: frame.rainProb,
    windSpeed: frame.windSpeed,
    windDirection: frame.windDirection,
    windGusts: frame.windGusts,
    cape: frame.cape,
    lightningRisk,
  };
}

/**
 * Maps a Celsius temperature value to contrasting background, text, and border colors for marker pills.
 */
function getTempBadgeColors(tempCelsius: number): { bg: string; text: string; border: string } {
  if (tempCelsius <= 0) return { bg: '#EFF6FF', text: '#1E3A8A', border: '#93C5FD' };
  if (tempCelsius <= 12) return { bg: '#F0F9FF', text: '#0C4A6E', border: '#7DD3FC' };
  if (tempCelsius <= 22) return { bg: '#ECFDF5', text: '#065F46', border: '#6EE7B7' };
  if (tempCelsius <= 30) return { bg: '#FFFBEB', text: '#92400E', border: '#FCD34D' };
  return { bg: '#FEF2F2', text: '#991B1B', border: '#FCA5A5' };
}

/**
 * Selects a Lucide icon element corresponding to a station's meteorological hazard category.
 */
function getHazardIcon(kind: HazardKind, size = 14) {
  switch (kind) {
    case 'lightning':
      return <CloudLightning size={size} className="shrink-0" />;
    case 'heavy-rain':
    case 'rain-watch':
      return <CloudRain size={size} className="shrink-0" />;
    case 'wind':
      return <Wind size={size} className="shrink-0" />;
    case 'heat':
      return <Flame size={size} className="shrink-0" />;
    case 'freeze':
      return <Snowflake size={size} className="shrink-0" />;
    default:
      return <AlertTriangle size={size} className="shrink-0" />;
  }
}

/**
 * Returns Tailwind color utility classes for hazard and alert severity cards.
 */
function getSeverityBadgeStyle(severity: string): string {
  const norm = severity.toLowerCase();
  if (norm === 'severe' || norm === 'extreme') {
    return 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/80';
  }
  if (norm === 'moderate') {
    return 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/80';
  }
  if (norm === 'advisory' || norm === 'minor') {
    return 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/80';
  }
  return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
}

/**
 * Headless map-controller component synchronizing imperative Google Maps camera moves,
 * debounced viewport-idle grid sampling, hazard radius circles, and official alert polygons.
 */
const MapCameraAndHazardOverlays: React.FC<{
  targetCenter: { lat: number; lng: number };
  targetZoom: number;
  cameraNonce: number;
  readings: StationWeatherReading[];
  frameIndex: number;
  showHazards: boolean;
  alerts: OfficialWeatherAlert[];
  onViewportIdle: (snapshot: ViewportSnapshot) => void;
}> = ({
  targetCenter,
  targetZoom,
  cameraNonce,
  readings,
  frameIndex,
  showHazards,
  alerts,
  onViewportIdle,
}) => {
  const map = useMap();
  const ignoreNextIdleRef = useRef<boolean>(false);
  const onViewportIdleRef = useRef(onViewportIdle);
  onViewportIdleRef.current = onViewportIdle;

  // Task 1: Programmatically pan and zoom the map when target city or region preset changes
  useEffect(() => {
    if (!map) return;
    ignoreNextIdleRef.current = true;
    map.panTo(targetCenter);
    map.setZoom(targetZoom);
  }, [map, targetCenter, targetZoom, cameraNonce]);

  // Task 2: Debounce user pan/zoom `idle` events to update zoom-adaptive models and viewport sampling
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    let timer: number | null = null;
    const listener = map.addListener('idle', () => {
      if (ignoreNextIdleRef.current) {
        ignoreNextIdleRef.current = false;
        return;
      }
      const zoom = map.getZoom();
      const center = map.getCenter();
      const bounds = map.getBounds();
      if (zoom === undefined || !center || !bounds) return;

      const ne = bounds.getNorthEast();
      const sw = bounds.getSouthWest();

      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        onViewportIdleRef.current({
          zoom,
          center: { lat: center.lat(), lng: center.lng() },
          bounds: {
            north: ne.lat(),
            south: sw.lat(),
            east: ne.lng(),
            west: sw.lng(),
          },
        });
      }, 420);
    });

    return () => {
      if (timer) window.clearTimeout(timer);
      google.maps.event.removeListener(listener);
    };
  }, [map]);

  // Task 3: Render native Google Maps Circle overlays for active lightning/storm/hazard zones
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps || !showHazards) return;

    const circles: google.maps.Circle[] = [];

    for (const r of readings) {
      const snap = getReadingAtFrame(r, frameIndex);
      const isLightning = snap.lightningRisk !== 'Low';
      const isHeavyPrecip = snap.precipitation >= 3 || snap.rainProb >= 75;
      if (r.highestSeverity === 'none' && !isLightning && !isHeavyPrecip) continue;

      let fillColor = '#0284C7';
      let radiusMeters = 90000;

      if (snap.lightningRisk === 'High' || r.highestSeverity === 'severe') {
        fillColor = '#DC2626';
        radiusMeters = 130000;
      } else if (snap.lightningRisk === 'Elevated' || r.highestSeverity === 'moderate') {
        fillColor = '#D97706';
        radiusMeters = 110000;
      }

      const circle = new google.maps.Circle({
        map,
        center: { lat: r.station.latitude, lng: r.station.longitude },
        radius: radiusMeters,
        strokeColor: fillColor,
        strokeOpacity: 0.75,
        strokeWeight: 1.5,
        fillColor,
        fillOpacity: 0.12,
        clickable: false,
      });
      circles.push(circle);
    }

    return () => {
      for (const c of circles) c.setMap(null);
    };
  }, [map, readings, frameIndex, showHazards]);

  // Task 4: Render official government alert polygons returned by Google Weather API / NWS
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps || !showHazards) return;

    const polygons: google.maps.Polygon[] = [];
    for (const alert of alerts) {
      if (!alert.polygonCoords || alert.polygonCoords.length === 0) continue;
      const isExtreme =
        alert.severity.toUpperCase() === 'EXTREME' ||
        alert.severity.toUpperCase() === 'SEVERE';
      const color = isExtreme ? '#DC2626' : '#D97706';

      const poly = new google.maps.Polygon({
        map,
        paths: alert.polygonCoords,
        strokeColor: color,
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: color,
        fillOpacity: 0.2,
        clickable: false,
      });
      polygons.push(poly);
    }

    return () => {
      for (const p of polygons) p.setMap(null);
    };
  }, [map, alerts, showHazards]);

  return null;
};

/** Props for an individual weather station marker and its bound InfoWindow. */
interface StationMarkerProps {
  reading: StationWeatherReading;
  frameIndex: number;
  unit: TemperatureUnit;
  overlayMode: WeatherOverlayMode;
  isSelected: boolean;
  infoWindowOpen: boolean;
  onSelect: (reading: StationWeatherReading) => void;
  onCloseInfoWindow: () => void;
  onInspectCityForecast: (loc: SavedLocation) => void;
}

/**
 * Renders a Google Maps `AdvancedMarker` telemetry badge colored by active overlay/hazard severity
 * along with an anchored `InfoWindow` popup on click.
 */
const StationMarkerItem: React.FC<StationMarkerProps> = ({
  reading,
  frameIndex,
  unit,
  overlayMode,
  isSelected,
  infoWindowOpen,
  onSelect,
  onCloseInfoWindow,
  onInspectCityForecast,
}) => {
  const [markerInstance, setMarkerInstance] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const markerRef = useCallback(
    (m: google.maps.marker.AdvancedMarkerElement | null) => {
      setMarkerInstance(m);
    },
    []
  );

  const snap = getReadingAtFrame(reading, frameIndex);
  const info = interpretWeatherCode(snap.weatherCode, snap.isDay);
  const tempColors = getTempBadgeColors(snap.temperature);
  const windInfo = formatWindSpeed(snap.windSpeed, unit);
  const isTarget = Boolean(reading.isSearchedTarget);

  const badgeTone = (() => {
    if (isTarget) {
      return { bg: '#1D4ED8', text: '#FFFFFF', border: '#93C5FD' };
    }
    if (overlayMode === 'thermal') {
      return tempColors;
    }
    if (snap.lightningRisk === 'High' || reading.highestSeverity === 'severe') {
      return { bg: '#FEF2F2', text: '#991B1B', border: '#EF4444' };
    }
    if (snap.lightningRisk === 'Elevated' || reading.highestSeverity === 'moderate') {
      return { bg: '#FFFBEB', text: '#92400E', border: '#F59E0B' };
    }
    if (overlayMode === 'precipitation' && snap.rainProb >= 40) {
      return { bg: '#F0F9FF', text: '#075985', border: '#0284C7' };
    }
    if (overlayMode === 'wind' && snap.windSpeed >= 30) {
      return { bg: '#ECFDF5', text: '#065F46', border: '#10B981' };
    }
    return { bg: '#FFFFFF', text: '#0F172A', border: '#CBD5E1' };
  })();

  const metricLabel = (() => {
    if (overlayMode === 'precipitation') {
      return snap.precipitation >= 0.2
        ? `${Math.round(snap.rainProb)}% · ${snap.precipitation.toFixed(1)}mm`
        : `${Math.round(snap.rainProb)}%`;
    }
    if (overlayMode === 'wind') {
      return `${windInfo.value} ${formatCardinalDirection(snap.windDirection)}`;
    }
    return formatTemp(snap.temperature, unit);
  })();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{
          lat: reading.station.latitude,
          lng: reading.station.longitude,
        }}
        title={`${reading.station.name}, ${reading.station.stateCode}`}
        onClick={() => onSelect(reading)}
        zIndex={isTarget ? 70 : isSelected ? 50 : reading.highestSeverity === 'severe' ? 30 : 10}
      >
        <div
          style={{
            backgroundColor: badgeTone.bg,
            color: badgeTone.text,
            borderColor: isSelected && !isTarget ? '#2563EB' : badgeTone.border,
            borderWidth: isSelected || isTarget ? '2px' : '1.5px',
          }}
          className="flex items-center gap-1.5 px-2 py-1 rounded-lg shadow-sm border cursor-pointer transition-transform hover:scale-105 select-none"
        >
          <span className="text-[10px] font-mono font-semibold opacity-80">
            {isTarget ? reading.station.name : reading.station.stateCode}
          </span>
          <span className="text-xs font-mono font-bold tabular-nums">{metricLabel}</span>
          {snap.lightningRisk !== 'Low' && (
            <CloudLightning
              size={12}
              className={isTarget ? 'text-amber-300 shrink-0' : 'text-amber-600 shrink-0'}
            />
          )}
        </div>
      </AdvancedMarker>

      {infoWindowOpen && markerInstance && (
        <InfoWindow
          anchor={markerInstance}
          onCloseClick={onCloseInfoWindow}
          maxWidth={285}
        >
          <div className="p-1 text-slate-900 font-sans">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  {reading.station.name}, {reading.station.stateCode}
                </div>
                <div className="text-xs text-slate-500">
                  {info.label}
                  {frameIndex > 0 && snap.time ? ` · +${frameIndex}h (${formatHourLabel(snap.time)})` : ''}
                </div>
              </div>
              <div className="text-xl font-mono font-bold text-slate-900">
                {formatTemp(snap.temperature, unit, true)}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2 border-t border-slate-200 text-xs">
              <div>
                <span className="text-slate-500 block">
                  {frameIndex === 0 ? '12h Rain' : `+${frameIndex}h Rain`}
                </span>
                <span className="font-mono font-semibold text-slate-900">
                  {Math.round(snap.rainProb)}%
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Wind</span>
                <span className="font-mono font-semibold text-slate-900">
                  {windInfo.value} {formatCardinalDirection(snap.windDirection)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Lightning</span>
                <span className="font-mono font-semibold text-slate-900">
                  {snap.lightningRisk}
                </span>
              </div>
            </div>

            {reading.hazards.length > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-rose-700 font-medium">
                {reading.hazards[0].label}: {reading.hazards[0].detail}
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                onInspectCityForecast({
                  id: reading.station.id,
                  name: reading.station.name,
                  admin1: reading.station.stateCode,
                  country: reading.station.country,
                  latitude: reading.station.latitude,
                  longitude: reading.station.longitude,
                })
              }
              className="mt-3 w-full py-1.5 px-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              Open Full City Forecast
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

/**
 * Displays a non-blocking fallback overlay if the Google Maps JS API fails to authenticate or load.
 */
const MapStatusNotice: React.FC = () => {
  const status = useApiLoadingStatus();
  if (status !== APILoadingStatus.FAILED && status !== APILoadingStatus.AUTH_FAILURE) {
    return null;
  }
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-100/95 dark:bg-slate-900/95 p-6 text-center">
      <AlertTriangle size={28} className="text-amber-600 mb-2" />
      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
        Google Maps failed to initialize
      </p>
      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md">
        Verify your Maps JavaScript API key configuration. Regional station hazard data remains available in the inspector panel.
      </p>
    </div>
  );
};

/**
 * Primary Regional Map workspace tab combining Google Maps, spatial field overlays,
 * 6-hour forecast timelapse controls, official alert attribution, and station hazard inspection.
 */
export const RegionalWeatherMap: React.FC<RegionalWeatherMapProps> = ({
  activeLocation,
  locationUpdateSeq,
  unit,
  theme,
  onInspectCityForecast,
}) => {
  const [regionId, setRegionId] = useState<RegionId>(() =>
    findNearestRegionId(activeLocation.latitude, activeLocation.longitude)
  );
  const [overlayMode, setOverlayMode] = useState<WeatherOverlayMode>('precipitation');
  const [overlayVisible, setOverlayVisible] = useState<boolean>(true);
  const [showHazards, setShowHazards] = useState<boolean>(true);

  // 6-hour timelapse state (0 = Now, 1..6 = +1h..+6h)
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Zoom-adaptive weather model info
  const [currentZoom, setCurrentZoom] = useState<number>(6);
  const [activeModel, setActiveModel] = useState<WeatherModelInfo>(() =>
    selectRegionalWeatherModel(activeLocation.latitude, activeLocation.longitude, 6)
  );

  const [readings, setReadings] = useState<StationWeatherReading[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [infoWindowStationId, setInfoWindowStationId] = useState<string | null>(null);

  const [officialAlerts, setOfficialAlerts] = useState<OfficialWeatherAlert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState<boolean>(false);

  const regionPreset = useMemo(() => getRegionPreset(regionId), [regionId]);
  const [cameraTarget, setCameraTarget] = useState<{
    center: { lat: number; lng: number };
    zoom: number;
    nonce: number;
  }>({
    center: { lat: activeLocation.latitude, lng: activeLocation.longitude },
    zoom: 6,
    nonce: 0,
  });

  const abortRef = useRef<AbortController | null>(null);
  const lastViewportKeyRef = useRef<string>('');

  /**
   * Task: Batch-fetch meteorological readings for `stations` using the chosen NWP `model`,
   * cancelling any in-flight regional query first.
   */
  const loadStations = useCallback(
    async (
      stations: RegionalStation[],
      model: WeatherModelInfo,
      targetStationId?: string,
      selectStationId?: string
    ) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setInfoWindowStationId(null);
      setActiveModel(model);

      try {
        const data = await fetchRegionWeather(stations, {
          targetId: targetStationId,
          modelId: model.id,
          signal: controller.signal,
        });
        setReadings(data);

        if (selectStationId) {
          setSelectedStationId(selectStationId);
        } else {
          setSelectedStationId((prev) => {
            if (prev && data.some((d) => d.station.id === prev)) return prev;
            const sorted = [...data].sort((a, b) => {
              const rank = { severe: 3, moderate: 2, advisory: 1, none: 0 };
              return rank[b.highestSeverity] - rank[a.highestSeverity];
            });
            return sorted[0]?.station.id ?? null;
          });
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError((err as Error).message || 'Unable to load regional weather stations.');
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Task: Sync map camera & surrounding stations whenever searched city, saved pin, or Locate Me updates
  useEffect(() => {
    const nearestId = findNearestRegionId(activeLocation.latitude, activeLocation.longitude);
    setRegionId(nearestId);
    setFrameIndex(0);
    setIsPlaying(false);

    const zoomLevel = 6;
    setCurrentZoom(zoomLevel);
    const model = selectRegionalWeatherModel(
      activeLocation.latitude,
      activeLocation.longitude,
      zoomLevel
    );

    const surrounding = buildSurroundingStations(activeLocation);
    const targetId = surrounding[0].id;
    const presetStations = getRegionPreset(nearestId).stations.filter((ps) => {
      const dLat = Math.abs(ps.latitude - activeLocation.latitude);
      const dLng = Math.abs(ps.longitude - activeLocation.longitude);
      return dLat > 0.6 || dLng > 0.6;
    });

    const combined = [...surrounding, ...presetStations];
    lastViewportKeyRef.current = `${zoomLevel}:${activeLocation.latitude.toFixed(1)},${activeLocation.longitude.toFixed(1)}`;

    setCameraTarget((prev) => ({
      center: { lat: activeLocation.latitude, lng: activeLocation.longitude },
      zoom: zoomLevel,
      nonce: prev.nonce + 1,
    }));

    loadStations(combined, model, targetId, targetId);

    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [activeLocation, locationUpdateSeq, loadStations]);

  // Task: Advance 6-hour timelapse frame index every 950ms while playback is active
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % 7);
    }, 950);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  /**
   * Task: Switch regional NWP model and sample a 3x4 viewport grid when zooming or panning.
   */
  const handleViewportIdle = useCallback(
    (snapshot: ViewportSnapshot) => {
      setCurrentZoom(snapshot.zoom);
      const model = selectRegionalWeatherModel(
        snapshot.center.lat,
        snapshot.center.lng,
        snapshot.zoom
      );

      // Avoid refetching if zoom tier and rounded viewport center haven't meaningfully shifted
      const roundedZoom = Math.round(snapshot.zoom);
      const vpKey = `${roundedZoom}:${model.id}:${snapshot.center.lat.toFixed(1)},${snapshot.center.lng.toFixed(1)}`;
      if (vpKey === lastViewportKeyRef.current) return;
      lastViewportKeyRef.current = vpKey;

      const nearestId = findNearestRegionId(snapshot.center.lat, snapshot.center.lng);
      setRegionId(nearestId);

      // Build viewport grid when zoomed in (zoom >= 5), otherwise use broad preset stations
      const targetStation: RegionalStation = {
        id: `target-${activeLocation.id}`,
        name: activeLocation.name,
        stateCode:
          (activeLocation.admin1 || activeLocation.country || activeLocation.name)
            .replace(/[^A-Za-z]/g, '')
            .slice(0, 3)
            .toUpperCase() || 'LOC',
        country: activeLocation.country,
        latitude: activeLocation.latitude,
        longitude: activeLocation.longitude,
      };

      const vpGrid =
        snapshot.zoom >= 5 ? buildViewportGridStations(snapshot.bounds) : [];

      const presetStations = getRegionPreset(nearestId).stations.filter((ps) => {
        const dLat = Math.abs(ps.latitude - activeLocation.latitude);
        const dLng = Math.abs(ps.longitude - activeLocation.longitude);
        return dLat > 0.35 || dLng > 0.35;
      });

      const merged = [targetStation, ...presetStations, ...vpGrid];
      loadStations(merged, model, targetStation.id);
    },
    [activeLocation, loadStations]
  );

  /** Pans/zooms to a macro-region preset (`us`, `eu`, `asia`, `americas`, `oceania`). */
  const handleSelectRegionPreset = (id: RegionId) => {
    setRegionId(id);
    setFrameIndex(0);
    setIsPlaying(false);
    const preset = getRegionPreset(id);
    setCurrentZoom(preset.zoom);
    const model = selectRegionalWeatherModel(
      preset.center.lat,
      preset.center.lng,
      preset.zoom
    );
    lastViewportKeyRef.current = `${preset.zoom}:${model.id}:${preset.center.lat.toFixed(1)},${preset.center.lng.toFixed(1)}`;

    setCameraTarget((prev) => ({
      center: preset.center,
      zoom: preset.zoom,
      nonce: prev.nonce + 1,
    }));
    loadStations(preset.stations, model);
  };

  /** Cycles the active spatial overlay through Precipitation -> Heat / Thermal -> Wind. */
  const handleSwapOverlay = () => {
    setOverlayVisible(true);
    setOverlayMode((prev) => {
      const idx = OVERLAY_ORDER.indexOf(prev);
      return OVERLAY_ORDER[(idx + 1) % OVERLAY_ORDER.length];
    });
  };

  const selectedReading = useMemo(
    () => readings.find((r) => r.station.id === selectedStationId) ?? readings[0] ?? null,
    [readings, selectedStationId]
  );

  // Task: Fetch official public weather alerts for the currently inspected station
  useEffect(() => {
    if (!selectedReading) {
      setOfficialAlerts([]);
      return;
    }

    const controller = new AbortController();
    setAlertsLoading(true);
    fetchOfficialAlerts(
      selectedReading.station.latitude,
      selectedReading.station.longitude,
      selectedReading.station.country,
      MAPS_API_KEY || undefined,
      controller.signal
    )
      .then((alerts) => setOfficialAlerts(alerts))
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setOfficialAlerts([]);
        }
      })
      .finally(() => setAlertsLoading(false));

    return () => controller.abort();
  }, [selectedReading]);

  // Task: Filter out synthetic interpolation grid nodes so only real named stations appear in UI lists
  const visibleListStations = useMemo(() => {
    const named = readings.filter(
      (r) => !r.station.id.startsWith('grid-') && !r.station.id.startsWith('vp-grid-')
    );
    return named.length > 0 ? named : readings;
  }, [readings]);

  // Task: Derive and rank stations experiencing active hazards or notable rainfall risk
  const activeHazardStations = useMemo(() => {
    const rank = { severe: 3, moderate: 2, advisory: 1, none: 0 };
    return visibleListStations
      .filter((r) => {
        const snap = getReadingAtFrame(r, frameIndex);
        return (
          r.hazards.length > 0 ||
          snap.lightningRisk !== 'Low' ||
          snap.rainProb >= 40
        );
      })
      .sort((a, b) => {
        const diff = rank[b.highestSeverity] - rank[a.highestSeverity];
        if (diff !== 0) return diff;
        return getReadingAtFrame(b, frameIndex).rainProb - getReadingAtFrame(a, frameIndex).rainProb;
      });
  }, [visibleListStations, frameIndex]);

  /** Centers the map on a chosen station and optionally opens its InfoWindow popup. */
  const handleFocusStation = (r: StationWeatherReading, openInfo = false) => {
    setSelectedStationId(r.station.id);
    setInfoWindowStationId(openInfo ? r.station.id : null);
    setCameraTarget((prev) => ({
      center: { lat: r.station.latitude, lng: r.station.longitude },
      zoom: Math.max(regionPreset.zoom + 1, 6),
      nonce: prev.nonce + 1,
    }));
  };

  const overlayOptions: { id: WeatherOverlayMode; label: string; icon: React.ReactNode }[] = [
    { id: 'precipitation', label: 'Precipitation', icon: <CloudRain size={14} /> },
    { id: 'thermal', label: 'Heat / Thermal', icon: <Thermometer size={14} /> },
    { id: 'wind', label: 'Wind', icon: <Wind size={14} /> },
  ];

  const tempStats = useMemo(() => {
    if (visibleListStations.length === 0) return null;
    const snaps = visibleListStations.map((r) => getReadingAtFrame(r, frameIndex));
    const min = Math.min(...snaps.map((s) => convertTempNumber(s.temperature, unit)));
    const max = Math.max(...snaps.map((s) => convertTempNumber(s.temperature, unit)));
    const lightningCount = snaps.filter((s) => s.lightningRisk !== 'Low').length;
    const rainCount = snaps.filter((s) => s.rainProb >= 45).length;
    return {
      min: Math.round(min),
      max: Math.round(max),
      lightningCount,
      rainCount,
    };
  }, [visibleListStations, unit, frameIndex]);

  const timelapseFrames = useMemo(() => {
    const sample = selectedReading?.hourlyFrames ?? readings[0]?.hourlyFrames ?? [];
    return Array.from({ length: 7 }, (_, idx) => {
      const f = sample[idx];
      return {
        index: idx,
        offsetLabel: idx === 0 ? 'Now' : `+${idx}h`,
        clockLabel: f?.time ? formatHourLabel(f.time) : '',
      };
    });
  }, [selectedReading, readings]);

  const nextOverlayLabel = (() => {
    const idx = OVERLAY_ORDER.indexOf(overlayMode);
    const next = OVERLAY_ORDER[(idx + 1) % OVERLAY_ORDER.length];
    return overlayOptions.find((o) => o.id === next)?.label ?? 'Next';
  })();

  const selectedSnap = selectedReading ? getReadingAtFrame(selectedReading, frameIndex) : null;

  return (
    <section aria-label="Regional geographical weather and hazard map" className="space-y-4">
      {/* Region Presets & Overlay Controls */}
      <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3.5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Region / Country Preset Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin pb-0.5">
            {REGION_PRESETS.map((preset) => {
              const active = preset.id === regionId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectRegionPreset(preset.id)}
                  className={`px-3 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* 3-Overlay Segmented Switcher + Swap Button + Hazard Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Map weather overlay"
              className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/80 dark:border-slate-700/60"
            >
              {overlayOptions.map((opt) => {
                const active = overlayVisible && opt.id === overlayMode;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setOverlayMode(opt.id);
                      setOverlayVisible(true);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleSwapOverlay}
              title={`Swap overlay to ${nextOverlayLabel}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeftRight size={14} />
              <span>Swap Overlay</span>
            </button>

            <button
              type="button"
              onClick={() => setOverlayVisible((v) => !v)}
              aria-pressed={overlayVisible}
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                overlayVisible
                  ? 'bg-white dark:bg-[#111826] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Layers size={13} />
              <span>{overlayVisible ? 'Overlay On' : 'Overlay Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHazards((h) => !h)}
              aria-pressed={showHazards}
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showHazards
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : 'bg-white dark:bg-[#111826] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <CloudLightning size={13} />
              <span>Hazards</span>
            </button>

            <button
              type="button"
              onClick={() =>
                loadStations(
                  readings.map((r) => r.station),
                  activeModel,
                  readings.find((r) => r.isSearchedTarget)?.station.id,
                  selectedStationId ?? undefined
                )
              }
              disabled={loading}
              aria-label="Sync stations"
              className="inline-flex items-center justify-center w-9 h-9 bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* Summary Telemetry Strip (Synchronized with Timelapse Hour) */}
      {tempStats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Regional Spread ({frameIndex === 0 ? 'Now' : `+${frameIndex}h`})
            </span>
            <span className="text-base font-mono font-semibold text-slate-900 dark:text-white mt-0.5 block">
              {tempStats.min}° to {tempStats.max}°{unit === 'fahrenheit' ? 'F' : 'C'}
            </span>
          </div>
          <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Rain Stations ({frameIndex === 0 ? 'Now' : `+${frameIndex}h`})
            </span>
            <span className="text-base font-mono font-semibold text-sky-700 dark:text-sky-400 mt-0.5 block">
              {tempStats.rainCount} of {visibleListStations.length}
            </span>
          </div>
          <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Lightning Potential
            </span>
            <span
              className={`text-base font-mono font-semibold mt-0.5 block ${
                tempStats.lightningCount > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {tempStats.lightningCount} {tempStats.lightningCount === 1 ? 'zone' : 'zones'}
            </span>
          </div>
          <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Active Forecast Model
            </span>
            <span className="text-sm font-mono font-semibold text-slate-900 dark:text-white mt-0.5 block truncate">
              {activeModel.label}
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-white dark:bg-[#111826] border border-rose-200 dark:border-rose-900/60 rounded-xl p-4 flex items-center justify-between gap-4 text-sm">
          <span className="text-rose-700 dark:text-rose-400">{error}</span>
          <button
            type="button"
            onClick={() => handleSelectRegionPreset(regionId)}
            className="px-3 py-1.5 text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Map Viewport + Hazard & Station Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] items-stretch gap-6">
        {/* Google Map Canvas + 6h Timelapse Scrubber */}
        <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="relative h-[480px] lg:h-[580px] w-full bg-slate-100 dark:bg-slate-900">
            {MAPS_API_KEY ? (
              <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="US">
                <MapStatusNotice />
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={{ lat: activeLocation.latitude, lng: activeLocation.longitude }}
                  defaultZoom={6}
                  gestureHandling="greedy"
                  colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
                  streetViewControl={false}
                  mapTypeControl={true}
                  fullscreenControl={true}
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  style={{ width: '100%', height: '100%' }}
                >
                  <WeatherFieldOverlay
                    readings={readings}
                    mode={overlayMode}
                    visible={overlayVisible}
                    frameIndex={frameIndex}
                  />
                  <MapCameraAndHazardOverlays
                    targetCenter={cameraTarget.center}
                    targetZoom={cameraTarget.zoom}
                    cameraNonce={cameraTarget.nonce}
                    readings={visibleListStations}
                    frameIndex={frameIndex}
                    showHazards={showHazards}
                    alerts={officialAlerts}
                    onViewportIdle={handleViewportIdle}
                  />
                  {visibleListStations.map((reading) => (
                    <StationMarkerItem
                      key={reading.station.id}
                      reading={reading}
                      frameIndex={frameIndex}
                      unit={unit}
                      overlayMode={overlayMode}
                      isSelected={selectedReading?.station.id === reading.station.id}
                      infoWindowOpen={infoWindowStationId === reading.station.id}
                      onSelect={(r) => {
                        setSelectedStationId(r.station.id);
                        setInfoWindowStationId(r.station.id);
                      }}
                      onCloseInfoWindow={() => setInfoWindowStationId(null)}
                      onInspectCityForecast={onInspectCityForecast}
                    />
                  ))}
                </GoogleMap>
              </APIProvider>
            ) : (
              <FallbackWeatherMap
                targetCenter={cameraTarget.center}
                targetZoom={cameraTarget.zoom}
                cameraNonce={cameraTarget.nonce}
                allReadings={readings}
                visibleStations={visibleListStations}
                frameIndex={frameIndex}
                overlayMode={overlayMode}
                overlayVisible={overlayVisible}
                showHazards={showHazards}
                alerts={officialAlerts}
                unit={unit}
                theme={theme}
                selectedStationId={selectedReading?.station.id ?? null}
                infoWindowStationId={infoWindowStationId}
                onSelectStation={(r) => {
                  setSelectedStationId(r.station.id);
                  setInfoWindowStationId(r.station.id);
                }}
                onCloseInfoWindow={() => setInfoWindowStationId(null)}
                onInspectCityForecast={onInspectCityForecast}
                onViewportIdle={handleViewportIdle}
              />
            )}
          </div>

          {/* 6-Hour Timelapse Controller */}
          <div className="px-4 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                  <span>{isPlaying ? 'Pause' : 'Play 6h Timelapse'}</span>
                </button>

                {frameIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setFrameIndex(0);
                    }}
                    aria-label="Reset timelapse to Now"
                    className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Now</span>
                  </button>
                )}
              </div>

              <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                <span>
                  {overlayMode === 'precipitation'
                    ? 'Precipitation'
                    : overlayMode === 'thermal'
                      ? 'Thermal'
                      : 'Wind'}
                </span>
                <span aria-hidden="true"> · </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {timelapseFrames[frameIndex]?.offsetLabel}
                  {timelapseFrames[frameIndex]?.clockLabel
                    ? ` (${timelapseFrames[frameIndex].clockLabel})`
                    : ''}
                </span>
              </div>
            </div>

            {/* 7-Step Hour Selector Bar */}
            <div
              role="group"
              aria-label="6-hour forecast timelapse steps"
              className="grid grid-cols-7 gap-1"
            >
              {timelapseFrames.map((f) => {
                const active = f.index === frameIndex;
                return (
                  <button
                    key={f.index}
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setFrameIndex(f.index);
                    }}
                    className={`py-1.5 px-1 rounded-md text-center transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="text-[11px] font-mono font-semibold block">
                      {f.offsetLabel}
                    </span>
                    {f.clockLabel && (
                      <span className="text-[10px] font-mono opacity-75 hidden sm:block">
                        {f.clockLabel}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Overlay Scale Legend & Zoom Model Telemetry */}
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            {overlayMode === 'precipitation' && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-slate-900 dark:text-slate-200">
                  Precipitation Field:
                </span>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span>Dry</span>
                  <div className="w-28 h-2 rounded-full bg-gradient-to-r from-sky-300/40 via-blue-600 to-violet-600" />
                  <span>Heavy Storm (mm/h)</span>
                </div>
              </div>
            )}

            {overlayMode === 'thermal' && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-slate-900 dark:text-slate-200">
                  Heat / Thermal Field:
                </span>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span>{unit === 'fahrenheit' ? '15°F' : '-10°C'}</span>
                  <div className="w-32 h-2 rounded-full bg-gradient-to-r from-blue-600 via-emerald-400 via-amber-400 to-red-600" />
                  <span>{unit === 'fahrenheit' ? '104°F+' : '40°C+'}</span>
                </div>
              </div>
            )}

            {overlayMode === 'wind' && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-slate-900 dark:text-slate-200">
                  Wind Flow &amp; Speed:
                </span>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span>Calm</span>
                  <div className="w-28 h-2 rounded-full bg-gradient-to-r from-teal-400 via-amber-500 to-red-600" />
                  <span>Gale ({unit === 'fahrenheit' ? '37+ mph' : '60+ km/h'})</span>
                </div>
              </div>
            )}

            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {activeModel.label} · {activeModel.resolution} · Zoom {Math.round(currentZoom)} ·{' '}
              {readings.length} pts
            </span>
          </div>
        </div>

        {/* Right Panel: Selected Station Telemetry + Regional Hazards List */}
        <div className="flex flex-col gap-5">
          {selectedReading && selectedSnap && (
            <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {selectedReading.station.stateCode} · {selectedReading.station.country}
                    {frameIndex > 0 ? ` · +${frameIndex}h forecast` : ''}
                  </span>
                  <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white mt-0.5">
                    {selectedReading.station.name}
                  </h3>
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    {interpretWeatherCode(selectedSnap.weatherCode, selectedSnap.isDay).label}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <WeatherGlyph
                    kind={
                      interpretWeatherCode(selectedSnap.weatherCode, selectedSnap.isDay).glyph
                    }
                    size={36}
                  />
                  <span className="text-3xl font-mono font-bold text-slate-900 dark:text-white">
                    {formatTemp(selectedSnap.temperature, unit)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">
                    {frameIndex === 0 ? '12h Rain' : `+${frameIndex}h Rain`}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {Math.round(selectedSnap.rainProb)}% ·{' '}
                    {frameIndex === 0
                      ? `${selectedReading.rainSumNext12h.toFixed(1)}mm`
                      : `${selectedSnap.precipitation.toFixed(1)}mm/h`}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Lightning Risk</span>
                  <span
                    className={`font-mono font-semibold mt-0.5 block ${
                      selectedSnap.lightningRisk === 'High'
                        ? 'text-rose-600 dark:text-rose-400'
                        : selectedSnap.lightningRisk === 'Elevated'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {selectedSnap.lightningRisk} ({Math.round(selectedSnap.cape)} J/kg)
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Wind &amp; Gusts</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {formatWindSpeed(selectedSnap.windSpeed, unit).value} /{' '}
                    {formatWindSpeed(selectedSnap.windGusts, unit).value}{' '}
                    {formatWindSpeed(selectedSnap.windGusts, unit).unitLabel}{' '}
                    {formatCardinalDirection(selectedSnap.windDirection)}
                  </span>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Hazards &amp; Official Alerts
                  </span>
                  {alertsLoading && (
                    <span className="text-[11px] font-mono text-slate-400">Checking alerts...</span>
                  )}
                </div>

                {officialAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`p-3 rounded-lg border text-xs space-y-1 ${getSeverityBadgeStyle(
                      alert.severity
                    )}`}
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span>{alert.title}</span>
                      <span className="font-mono text-[10px]">{alert.severity}</span>
                    </div>
                    {alert.description && (
                      <p className="opacity-90 leading-relaxed line-clamp-3">{alert.description}</p>
                    )}
                    <div className="pt-1 text-[11px] opacity-85">
                      Source:{' '}
                      <a
                        href={alert.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline inline-flex items-center gap-1 font-medium"
                      >
                        {alert.sourceName}
                        <ExternalLink size={10} />
                      </a>
                    </div>
                  </div>
                ))}

                {selectedReading.hazards.length > 0 ? (
                  selectedReading.hazards.map((h, i) => (
                    <div
                      key={`${h.kind}-${i}`}
                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${getSeverityBadgeStyle(
                        h.severity
                      )}`}
                    >
                      {getHazardIcon(h.kind, 15)}
                      <div>
                        <span className="font-semibold block">{h.label}</span>
                        <span className="opacity-90">{h.detail}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  officialAlerts.length === 0 &&
                  !alertsLoading && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No active weather hazards or public warnings reported at this station.
                    </p>
                  )
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  onInspectCityForecast({
                    id: selectedReading.station.id,
                    name: selectedReading.station.name,
                    admin1: selectedReading.station.stateCode,
                    country: selectedReading.station.country,
                    latitude: selectedReading.station.latitude,
                    longitude: selectedReading.station.longitude,
                  })
                }
                className="mt-4 w-full py-2.5 px-4 text-xs font-semibold text-white bg-slate-900 dark:bg-white dark:text-slate-900 hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
              >
                Open Full 7-Day Forecast for {selectedReading.station.name}
              </button>
            </div>
          )}

          {/* Regional Stations & Active Hazard Watchlist */}
          <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex-1 flex flex-col min-h-[260px]">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Regional Stations &amp; Advisories
              </h3>
              <span className="text-xs font-mono text-slate-400">
                {visibleListStations.length} stations
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[300px] pr-1">
              {visibleListStations.map((r) => {
                const active = selectedReading?.station.id === r.station.id;
                const snap = getReadingAtFrame(r, frameIndex);
                const primary = r.hazards[0];
                return (
                  <button
                    key={r.station.id}
                    type="button"
                    onClick={() => handleFocusStation(r, true)}
                    className={`w-full py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-400 w-9 shrink-0">
                          {r.station.stateCode}
                        </span>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {r.station.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 ml-11 truncate">
                        {primary
                          ? primary.label
                          : snap.rainProb >= 30
                            ? `${Math.round(snap.rainProb)}% rain chance`
                            : interpretWeatherCode(snap.weatherCode, snap.isDay).shortLabel}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {snap.lightningRisk !== 'Low' && (
                        <CloudLightning size={14} className="text-amber-600 dark:text-amber-400" />
                      )}
                      {snap.rainProb >= 45 && (
                        <span className="text-[11px] font-mono text-sky-600 dark:text-sky-400">
                          {Math.round(snap.rainProb)}%
                        </span>
                      )}
                      <span className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 w-10 text-right">
                        {formatTemp(snap.temperature, unit)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
