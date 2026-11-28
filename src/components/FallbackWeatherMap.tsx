/**
 * @module components/FallbackWeatherMap
 * Interactive Web Mercator slippy-tile fallback map rendered when `VITE_GOOGLE_MAPS_API_KEY`
 * is not configured (such as when running locally on localhost without a `.env` file).
 * Supports drag-panning, wheel/button zooming, zoom-adaptive regional model callbacks,
 * IDW spatial weather overlays, hazard rings, NWS alert polygons, and clickable station cards.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudLightning, Minus, Plus, X } from 'lucide-react';
import {
  OfficialWeatherAlert,
  SavedLocation,
  StationWeatherReading,
  TemperatureUnit,
  WeatherOverlayMode,
} from '../types/weather';
import { buildFieldMetrics, ProjectedFieldPoint, renderWeatherFieldToCanvas } from '../utils/fieldRenderer';
import {
  formatCardinalDirection,
  formatHourLabel,
  formatTemp,
  formatWindSpeed,
  interpretWeatherCode,
} from '../utils/weatherCodes';

/** Viewport snapshot emitted when user panning or zooming settles. */
export interface FallbackViewportSnapshot {
  zoom: number;
  center: { lat: number; lng: number };
  bounds: { north: number; south: number; east: number; west: number };
}

/** Props for `FallbackWeatherMap`. */
interface FallbackWeatherMapProps {
  targetCenter: { lat: number; lng: number };
  targetZoom: number;
  cameraNonce: number;
  allReadings: StationWeatherReading[];
  visibleStations: StationWeatherReading[];
  frameIndex: number;
  overlayMode: WeatherOverlayMode;
  overlayVisible: boolean;
  showHazards: boolean;
  alerts: OfficialWeatherAlert[];
  unit: TemperatureUnit;
  theme: 'light' | 'dark';
  selectedStationId: string | null;
  infoWindowStationId: string | null;
  onSelectStation: (reading: StationWeatherReading) => void;
  onCloseInfoWindow: () => void;
  onInspectCityForecast: (loc: SavedLocation) => void;
  onViewportIdle: (snapshot: FallbackViewportSnapshot) => void;
}

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 11;

/** Clamps latitude inside valid Web Mercator bounds. */
function clampMercatorLat(lat: number): number {
  return Math.max(-82, Math.min(82, lat));
}

/** Wraps longitude into `[-180, 180)`. */
function wrapLng(lng: number): number {
  let v = (((lng + 180) % 360) + 360) % 360 - 180;
  if (v === -180 && lng > 0) v = 180;
  return v;
}

/** Projects geographic `(lat, lng)` to global Web Mercator pixel coordinates at `zoom`. */
function latLngToWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clamped = clampMercatorLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Unprojects global Web Mercator pixel coordinates at `zoom` back to `{ lat, lng }`. */
function worldToLatLng(wx: number, wy: number, zoom: number): { lat: number; lng: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = wrapLng((wx / scale) * 360 - 180);
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = clampMercatorLat((180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
  return { lat, lng };
}

/** Computes pixels-per-meter at a given latitude and zoom level for hazard ring sizing. */
function metersToPixels(meters: number, lat: number, zoom: number): number {
  const earthCircumference = 40075016.686;
  const metersPerPixel =
    (earthCircumference * Math.cos((clampMercatorLat(lat) * Math.PI) / 180)) /
    (TILE_SIZE * Math.pow(2, zoom));
  return Math.max(8, meters / Math.max(1, metersPerPixel));
}

/** Resolves a station's telemetry values at a specific timelapse hour index (`0..6`). */
function getSnapshotAtFrame(reading: StationWeatherReading, frameIndex: number) {
  const frame = reading.hourlyFrames[frameIndex] ?? reading.hourlyFrames[0];
  if (!frame || frameIndex === 0) {
    return {
      time: frame?.time ?? '',
      temperature: reading.temperature,
      weatherCode: reading.weatherCode,
      isDay: reading.isDay,
      precipitation: reading.precipitationNow,
      rainProb: reading.rainProbNext12h,
      windSpeed: reading.windSpeed,
      windDirection: reading.windDirection,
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
    weatherCode: frame.weatherCode,
    isDay: frame.isDay,
    precipitation: frame.precipitation,
    rainProb: frame.rainProb,
    windSpeed: frame.windSpeed,
    windDirection: frame.windDirection,
    lightningRisk,
  };
}

/** Returns thermal badge colors matching the Google Maps marker palette. */
function getTempBadgeColors(tempCelsius: number): { bg: string; text: string; border: string } {
  if (tempCelsius <= 0) return { bg: '#EFF6FF', text: '#1E3A8A', border: '#93C5FD' };
  if (tempCelsius <= 12) return { bg: '#F0F9FF', text: '#0C4A6E', border: '#7DD3FC' };
  if (tempCelsius <= 22) return { bg: '#ECFDF5', text: '#065F46', border: '#6EE7B7' };
  if (tempCelsius <= 30) return { bg: '#FFFBEB', text: '#92400E', border: '#FCD34D' };
  return { bg: '#FEF2F2', text: '#991B1B', border: '#FCA5A5' };
}

/**
 * Interactive local tile + canvas map rendered when no Google Maps API key is configured.
 */
export const FallbackWeatherMap: React.FC<FallbackWeatherMapProps> = ({
  targetCenter,
  targetZoom,
  cameraNonce,
  allReadings,
  visibleStations,
  frameIndex,
  overlayMode,
  overlayVisible,
  showHazards,
  alerts,
  unit,
  theme,
  selectedStationId,
  infoWindowStationId,
  onSelectStation,
  onCloseInfoWindow,
  onInspectCityForecast,
  onViewportIdle,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState<{ width: number; height: number }>({ width: 820, height: 540 });
  const [center, setCenter] = useState<{ lat: number; lng: number }>(targetCenter);
  const [zoom, setZoom] = useState<number>(targetZoom);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
    moved: boolean;
  } | null>(null);

  const ignoreIdleRef = useRef<boolean>(false);
  const idleTimerRef = useRef<number | null>(null);
  const onViewportIdleRef = useRef(onViewportIdle);
  onViewportIdleRef.current = onViewportIdle;

  // Task 1: Track container dimensions via ResizeObserver for accurate projection and canvas sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setSize({
        width: Math.max(300, el.clientWidth),
        height: Math.max(320, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Task 2: Sync local camera when city search, saved pin, or region preset changes
  useEffect(() => {
    ignoreIdleRef.current = true;
    setCenter(targetCenter);
    setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(targetZoom))));
  }, [targetCenter, targetZoom, cameraNonce]);

  // Task 3: Schedule debounced viewport-idle callback after user pan/zoom changes
  const scheduleViewportIdle = useCallback(
    (nextCenter: { lat: number; lng: number }, nextZoom: number) => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        const cWorld = latLngToWorld(nextCenter.lat, nextCenter.lng, nextZoom);
        const halfW = size.width / 2;
        const halfH = size.height / 2;
        const nw = worldToLatLng(cWorld.x - halfW, cWorld.y - halfH, nextZoom);
        const se = worldToLatLng(cWorld.x + halfW, cWorld.y + halfH, nextZoom);
        onViewportIdleRef.current({
          zoom: nextZoom,
          center: nextCenter,
          bounds: {
            north: nw.lat,
            south: se.lat,
            east: se.lng,
            west: nw.lng,
          },
        });
      }, 420);
    },
    [size.width, size.height]
  );

  useEffect(() => {
    if (ignoreIdleRef.current) {
      ignoreIdleRef.current = false;
      return;
    }
    scheduleViewportIdle(center, zoom);
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [center, zoom, scheduleViewportIdle]);

  const worldCenter = useMemo(
    () => latLngToWorld(center.lat, center.lng, zoom),
    [center.lat, center.lng, zoom]
  );
  const worldSpan = TILE_SIZE * Math.pow(2, zoom);

  /** Converts geographic coordinates to pixel position inside the map container, handling wrap-around. */
  const projectToScreen = useCallback(
    (lat: number, lng: number): { x: number; y: number } => {
      const w = latLngToWorld(lat, lng, zoom);
      let dx = w.x - worldCenter.x;
      if (dx > worldSpan / 2) dx -= worldSpan;
      if (dx < -worldSpan / 2) dx += worldSpan;
      return {
        x: size.width / 2 + dx,
        y: size.height / 2 + (w.y - worldCenter.y),
      };
    },
    [zoom, worldCenter.x, worldCenter.y, worldSpan, size.width, size.height]
  );

  // Task 4: Compute visible Web Mercator slippy tile grid covering the viewport
  const tiles = useMemo(() => {
    const intZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
    const numTiles = Math.pow(2, intZoom);
    const leftPx = worldCenter.x - size.width / 2;
    const topPx = worldCenter.y - size.height / 2;
    const rightPx = leftPx + size.width;
    const bottomPx = topPx + size.height;

    const minTx = Math.floor(leftPx / TILE_SIZE);
    const maxTx = Math.floor(rightPx / TILE_SIZE);
    const minTy = Math.max(0, Math.floor(topPx / TILE_SIZE));
    const maxTy = Math.min(numTiles - 1, Math.floor(bottomPx / TILE_SIZE));

    const result: Array<{ key: string; url: string; left: number; top: number }> = [];
    const tileStyle = theme === 'dark' ? 'dark_all' : 'rastertiles/voyager';

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const wrappedTx = ((tx % numTiles) + numTiles) % numTiles;
        const sub = ['a', 'b', 'c', 'd'][Math.abs(tx + ty) % 4];
        result.push({
          key: `${intZoom}-${tx}-${ty}`,
          url: `https://${sub}.basemaps.cartocdn.com/${tileStyle}/${intZoom}/${wrappedTx}/${ty}.png`,
          left: tx * TILE_SIZE - leftPx,
          top: ty * TILE_SIZE - topPx,
        });
      }
    }
    return result;
  }, [zoom, worldCenter.x, worldCenter.y, size.width, size.height, theme]);

  // Task 5: Repaint 2D IDW weather overlay canvas when viewport, readings, mode, or frame changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }

    if (!overlayVisible || allReadings.length === 0) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const projected: ProjectedFieldPoint[] = allReadings.map((r) => {
      const pos = projectToScreen(r.station.latitude, r.station.longitude);
      const frame = r.hourlyFrames[frameIndex] ?? r.hourlyFrames[0];
      const temp = frame ? frame.temperature : r.temperature;
      const rainProb = frame ? frame.rainProb : r.rainProbNext12h;
      const precipVol = frame ? frame.precipitation : r.precipitationNow;
      const windSpd = frame ? frame.windSpeed : r.windSpeed;
      const windDir = frame ? frame.windDirection : r.windDirection;
      const { precipScore, windRad } = buildFieldMetrics(rainProb, precipVol, windDir);

      return {
        x: pos.x,
        y: pos.y,
        temp,
        precipScore,
        windSpeed: windSpd,
        windRad,
      };
    });

    renderWeatherFieldToCanvas({
      canvas,
      offscreen: offscreenRef.current,
      width: size.width,
      height: size.height,
      projected,
      mode: overlayMode,
    });
  }, [allReadings, overlayMode, overlayVisible, frameIndex, size.width, size.height, projectToScreen]);

  // Pointer drag-pan handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, [data-station-popup]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: worldCenter.x,
      startWorldY: worldCenter.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    const nextLatLng = worldToLatLng(drag.startWorldX - dx, drag.startWorldY - dy, zoom);
    setCenter(nextLatLng);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(drag.pointerId)) {
      e.currentTarget.releasePointerCapture(drag.pointerId);
    }
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    setZoom((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z + delta)));
  };

  const infoReading = useMemo(
    () => visibleStations.find((r) => r.station.id === infoWindowStationId) ?? null,
    [visibleStations, infoWindowStationId]
  );

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      className="relative h-full w-full overflow-hidden select-none cursor-grab active:cursor-grabbing bg-slate-200 dark:bg-slate-900"
    >
      {/* Base Slippy Map Tiles */}
      <div className="absolute inset-0 pointer-events-none">
        {tiles.map((t) => (
          <img
            key={t.key}
            src={t.url}
            alt=""
            draggable={false}
            style={{
              position: 'absolute',
              left: `${t.left}px`,
              top: `${t.top}px`,
              width: `${TILE_SIZE}px`,
              height: `${TILE_SIZE}px`,
            }}
          />
        ))}
      </div>

      {/* 2D Spatial Meteorological Canvas Overlay */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 pointer-events-none"
        style={{ width: size.width, height: size.height }}
      />

      {/* Hazard Radius Zones & Official NWS Alert Polygons */}
      {showHazards && (
        <svg
          width={size.width}
          height={size.height}
          className="absolute inset-0 pointer-events-none"
          aria-hidden="true"
        >
          {visibleStations.map((r) => {
            const snap = getSnapshotAtFrame(r, frameIndex);
            const isLightning = snap.lightningRisk !== 'Low';
            const isHeavyPrecip = snap.precipitation >= 3 || snap.rainProb >= 75;
            if (r.highestSeverity === 'none' && !isLightning && !isHeavyPrecip) return null;

            let color = '#0284C7';
            let radiusMeters = 90000;
            if (snap.lightningRisk === 'High' || r.highestSeverity === 'severe') {
              color = '#DC2626';
              radiusMeters = 130000;
            } else if (snap.lightningRisk === 'Elevated' || r.highestSeverity === 'moderate') {
              color = '#D97706';
              radiusMeters = 110000;
            }

            const pos = projectToScreen(r.station.latitude, r.station.longitude);
            const rPx = metersToPixels(radiusMeters, r.station.latitude, zoom);

            return (
              <circle
                key={`hz-${r.station.id}`}
                cx={pos.x}
                cy={pos.y}
                r={rPx}
                fill={color}
                fillOpacity={0.12}
                stroke={color}
                strokeOpacity={0.75}
                strokeWidth={1.5}
              />
            );
          })}

          {alerts.map((alert) => {
            if (!alert.polygonCoords || alert.polygonCoords.length === 0) return null;
            const isExtreme =
              alert.severity.toUpperCase() === 'EXTREME' ||
              alert.severity.toUpperCase() === 'SEVERE';
            const color = isExtreme ? '#DC2626' : '#D97706';
            const d = alert.polygonCoords
              .map((ring) =>
                ring
                  .map((pt, idx) => {
                    const p = projectToScreen(pt.lat, pt.lng);
                    return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ') + ' Z'
              )
              .join(' ');
            return (
              <path
                key={`poly-${alert.id}`}
                d={d}
                fill={color}
                fillOpacity={0.2}
                stroke={color}
                strokeOpacity={0.9}
                strokeWidth={2}
              />
            );
          })}
        </svg>
      )}

      {/* Station Telemetry Badges */}
      {visibleStations.map((reading) => {
        const pos = projectToScreen(reading.station.latitude, reading.station.longitude);
        if (pos.x < -80 || pos.x > size.width + 80 || pos.y < -60 || pos.y > size.height + 60) {
          return null;
        }

        const snap = getSnapshotAtFrame(reading, frameIndex);
        const windInfo = formatWindSpeed(snap.windSpeed, unit);
        const isTarget = Boolean(reading.isSearchedTarget);
        const isSelected = selectedStationId === reading.station.id;

        const badgeTone = (() => {
          if (isTarget) {
            return { bg: '#1D4ED8', text: '#FFFFFF', border: '#93C5FD' };
          }
          if (overlayMode === 'thermal') {
            return getTempBadgeColors(snap.temperature);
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
          <button
            key={reading.station.id}
            type="button"
            onClick={() => onSelectStation(reading)}
            title={`${reading.station.name}, ${reading.station.stateCode}`}
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              transform: 'translate(-50%, -50%)',
              backgroundColor: badgeTone.bg,
              color: badgeTone.text,
              borderColor: isSelected && !isTarget ? '#2563EB' : badgeTone.border,
              borderWidth: isSelected || isTarget ? '2px' : '1.5px',
              zIndex: isTarget ? 30 : isSelected ? 25 : 15,
            }}
            className="absolute flex items-center gap-1.5 px-2 py-1 rounded-lg shadow-sm border cursor-pointer transition-transform hover:scale-105 whitespace-nowrap"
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
          </button>
        );
      })}

      {/* Anchored Station Info Popup */}
      {infoReading && (() => {
        const pos = projectToScreen(infoReading.station.latitude, infoReading.station.longitude);
        const snap = getSnapshotAtFrame(infoReading, frameIndex);
        const info = interpretWeatherCode(snap.weatherCode, snap.isDay);
        const windInfo = formatWindSpeed(snap.windSpeed, unit);
        const clampedX = Math.max(150, Math.min(size.width - 150, pos.x));
        const showBelow = pos.y < 190;

        return (
          <div
            data-station-popup
            style={{
              left: `${clampedX}px`,
              top: showBelow ? `${pos.y + 22}px` : `${pos.y - 22}px`,
              transform: showBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
            }}
            className="absolute z-40 w-[275px] bg-white border border-slate-200 rounded-xl shadow-xl p-3 text-slate-900 font-sans"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  {infoReading.station.name}, {infoReading.station.stateCode}
                </div>
                <div className="text-xs text-slate-500">
                  {info.label}
                  {frameIndex > 0 && snap.time ? ` · +${frameIndex}h (${formatHourLabel(snap.time)})` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="text-lg font-mono font-bold text-slate-900">
                  {formatTemp(snap.temperature, unit, true)}
                </div>
                <button
                  type="button"
                  onClick={onCloseInfoWindow}
                  aria-label="Close station popup"
                  className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 mt-2 pt-2 border-t border-slate-200 text-xs">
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

            {infoReading.hazards.length > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-rose-700 font-medium">
                {infoReading.hazards[0].label}: {infoReading.hazards[0].detail}
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                onInspectCityForecast({
                  id: infoReading.station.id,
                  name: infoReading.station.name,
                  admin1: infoReading.station.stateCode,
                  country: infoReading.station.country,
                  latitude: infoReading.station.latitude,
                  longitude: infoReading.station.longitude,
                })
              }
              className="mt-2.5 w-full py-1.5 px-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              Open Full City Forecast
            </button>
          </div>
        );
      })()}

      {/* Local Map Mode Badge (non-blocking) */}
      <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 shadow-xs backdrop-blur-xs pointer-events-none">
        Local Map Mode · Add <code className="font-mono font-semibold">VITE_GOOGLE_MAPS_API_KEY</code> in{' '}
        <code className="font-mono font-semibold">.env</code> for Google Maps
      </div>

      {/* Zoom Controls */}
      <div className="absolute bottom-7 right-3 z-20 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
          aria-label="Zoom in"
          className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-200 dark:border-slate-700 cursor-pointer"
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
          aria-label="Zoom out"
          className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Minus size={15} />
        </button>
      </div>

      {/* Map Tile Attribution */}
      <div className="absolute bottom-1.5 right-3 z-20 px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 text-[10px] text-slate-500 dark:text-slate-400">
        © OpenStreetMap contributors · © CARTO
      </div>
    </div>
  );
};
