/**
 * @module components/WeatherFieldOverlay
 * Custom Google Maps `OverlayView` rendering inverse-distance-weighted (IDW) spatial
 * weather heatmaps and wind flow vectors on an HTML5 2D `<canvas>` synchronized with
 * map pan/zoom and the 6-hour timelapse scrubber.
 */
import React, { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import { StationWeatherReading, WeatherOverlayMode } from '../types/weather';

/** Props for the `WeatherFieldOverlay` component. */
interface WeatherFieldOverlayProps {
  readings: StationWeatherReading[];
  mode: WeatherOverlayMode;
  visible: boolean;
  frameIndex: number; // 0 = Now, 1..6 = +1h..+6h timelapse
}

/** Screen-space projected meteorological sample point used during IDW field evaluation. */
interface ProjectedPoint {
  x: number;
  y: number;
  temp: number;
  precipScore: number; // 0..100 effective intensity
  windSpeed: number;
  windRad: number; // direction vector TO which air flows
}

/** Linearly interpolates between scalar `a` and `b` at factor `t` in `[0, 1]`. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Samples a piecewise-linear RGBA color ramp at scalar value `val`.
 * @param val - Interpolated meteorological field value.
 * @param stops - Ordered array of `{ v, rgba }` color stops.
 */
function interpolateStops(
  val: number,
  stops: Array<{ v: number; rgba: [number, number, number, number] }>
): [number, number, number, number] {
  if (val <= stops[0].v) return stops[0].rgba;
  const last = stops[stops.length - 1];
  if (val >= last.v) return last.rgba;

  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (val >= s0.v && val <= s1.v) {
      const t = (val - s0.v) / Math.max(0.0001, s1.v - s0.v);
      return [
        Math.round(lerp(s0.rgba[0], s1.rgba[0], t)),
        Math.round(lerp(s0.rgba[1], s1.rgba[1], t)),
        Math.round(lerp(s0.rgba[2], s1.rgba[2], t)),
        Math.round(lerp(s0.rgba[3], s1.rgba[3], t)),
      ];
    }
  }
  return last.rgba;
}

/** Thermal field color ramp (°C) from arctic blue to extreme heat red. */
const THERMAL_STOPS: Array<{ v: number; rgba: [number, number, number, number] }> = [
  { v: -10, rgba: [37, 99, 235, 130] },   // Arctic blue
  { v: 2, rgba: [56, 189, 248, 115] },    // Cold sky
  { v: 13, rgba: [52, 211, 153, 95] },    // Mild emerald
  { v: 22, rgba: [250, 204, 21, 105] },   // Warm gold
  { v: 30, rgba: [249, 115, 22, 125] },   // Hot orange
  { v: 40, rgba: [220, 38, 38, 145] },    // Extreme heat red
];

/** Precipitation intensity color ramp (0–100 composite probability/rainfall score). */
const PRECIP_STOPS: Array<{ v: number; rgba: [number, number, number, number] }> = [
  { v: 0, rgba: [56, 189, 248, 0] },      // Dry transparent
  { v: 18, rgba: [56, 189, 248, 40] },    // Very light mist
  { v: 42, rgba: [14, 165, 233, 98] },    // Moderate rain
  { v: 68, rgba: [37, 99, 235, 135] },    // Heavy rain
  { v: 88, rgba: [124, 58, 237, 160] },   // Intense storm cell
];

/** Wind velocity color ramp (km/h) from calm teal to gale-force red. */
const WIND_STOPS: Array<{ v: number; rgba: [number, number, number, number] }> = [
  { v: 0, rgba: [20, 184, 166, 35] },     // Calm
  { v: 20, rgba: [16, 185, 129, 75] },    // Moderate breeze
  { v: 38, rgba: [245, 158, 11, 105] },   // Strong wind
  { v: 60, rgba: [239, 68, 68, 135] },    // Gale force
];

/**
 * Attaches an imperatively managed Google Maps `OverlayView` canvas layer that renders
 * continuous precipitation, heat/thermal, or wind vector fields over the map viewport.
 */
export const WeatherFieldOverlay: React.FC<WeatherFieldOverlayProps> = ({
  readings,
  mode,
  visible,
  frameIndex,
}) => {
  const map = useMap();
  const latestDataRef = useRef({ readings, mode, visible, frameIndex });
  latestDataRef.current = { readings, mode, visible, frameIndex };

  const overlayRef = useRef<google.maps.OverlayView | null>(null);

  // Task 1: Mount custom `google.maps.OverlayView` onto the map's overlayLayer pane
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    /** Canvas-backed Google Maps overlay for spatial meteorological field interpolation. */
    class MeteorologicalCanvasOverlay extends google.maps.OverlayView {
      private canvas: HTMLCanvasElement | null = null;
      private offscreen: HTMLCanvasElement | null = null;

      /** Creates primary and offscreen canvases when attached to the map pane. */
      onAdd() {
        const canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.pointerEvents = 'none';
        this.canvas = canvas;
        this.offscreen = document.createElement('canvas');
        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(canvas);
      }

      /** Detaches canvas DOM elements and clears references on unmount. */
      onRemove() {
        if (this.canvas && this.canvas.parentNode) {
          this.canvas.parentNode.removeChild(this.canvas);
        }
        this.canvas = null;
        this.offscreen = null;
      }

      /** Projects stations into screen pixels, rasterizes the IDW scalar field, and draws wind vectors. */
      draw() {
        const canvas = this.canvas;
        const offscreen = this.offscreen;
        const projection = this.getProjection();
        if (!canvas || !offscreen || !projection) return;

        const {
          readings: curReadings,
          mode: curMode,
          visible: isVisible,
          frameIndex: curFrame,
        } = latestDataRef.current;

        const mapDiv = map?.getDiv();
        const width = mapDiv?.clientWidth || 800;
        const height = mapDiv?.clientHeight || 540;

        if (!isVisible || curReadings.length === 0) {
          canvas.width = 1;
          canvas.height = 1;
          return;
        }

        const bounds = map?.getBounds();
        if (!bounds) return;

        // Subtask A: Align canvas bounding box with the visible Google Maps div-pixel viewport
        const ne = projection.fromLatLngToDivPixel(bounds.getNorthEast());
        const sw = projection.fromLatLngToDivPixel(bounds.getSouthWest());
        if (!ne || !sw) return;

        const left = sw.x;
        const top = ne.y;

        canvas.style.left = `${left}px`;
        canvas.style.top = `${top}px`;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;

        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, width, height);

        // Subtask B: Project station coordinates and extract active timelapse frame values
        const projected: ProjectedPoint[] = [];
        for (const r of curReadings) {
          const px = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(r.station.latitude, r.station.longitude)
          );
          if (!px) continue;
          const x = px.x - left;
          const y = px.y - top;

          const frame = r.hourlyFrames[curFrame] ?? r.hourlyFrames[0];
          const temp = frame ? frame.temperature : r.temperature;
          const rainProb = frame ? frame.rainProb : r.rainProbNext12h;
          const precipVol = frame ? frame.precipitation : r.precipitationNow;
          const windSpd = frame ? frame.windSpeed : r.windSpeed;
          const windDir = frame ? frame.windDirection : r.windDirection;

          // Combine hourly rain probability and hourly mm/h intensity into 0..100 score
          const rainBoost = Math.min(45, precipVol * 14);
          const precipScore = Math.min(100, rainProb * 0.72 + rainBoost);

          // Convert meteorological "from" azimuth into vector "to" direction in radians
          const flowDeg = (windDir + 180) % 360;
          const windRad = ((flowDeg - 90) * Math.PI) / 180;

          projected.push({
            x,
            y,
            temp,
            precipScore,
            windSpeed: windSpd,
            windRad,
          });
        }

        if (projected.length === 0) return;

        // Subtask C: Rasterize downsampled IDW grid onto offscreen ImageData buffer
        const step = 12;
        const gw = Math.max(8, Math.ceil(width / step));
        const gh = Math.max(8, Math.ceil(height / step));
        offscreen.width = gw;
        offscreen.height = gh;
        const octx = offscreen.getContext('2d');
        if (!octx) return;

        const imgData = octx.createImageData(gw, gh);
        const data = imgData.data;

        const influenceRadiusSq = Math.pow(Math.max(width, height) * 0.68, 2);

        for (let gy = 0; gy < gh; gy++) {
          const py = gy * step + step * 0.5;
          for (let gx = 0; gx < gw; gx++) {
            const px = gx * step + step * 0.5;

            let weightSum = 0;
            let valSum = 0;
            let minDistSq = Infinity;

            for (let i = 0; i < projected.length; i++) {
              const p = projected[i];
              const dx = px - p.x;
              const dy = py - p.y;
              const distSq = dx * dx + dy * dy + 220;
              if (distSq < minDistSq) minDistSq = distSq;

              const w = 1 / Math.pow(distSq, 1.35);
              weightSum += w;
              const metric =
                curMode === 'thermal'
                  ? p.temp
                  : curMode === 'precipitation'
                    ? p.precipScore
                    : p.windSpeed;
              valSum += w * metric;
            }

            const interpolated = weightSum > 0 ? valSum / weightSum : 0;
            const edgeFade = Math.max(
              0,
              Math.min(1, 1 - (minDistSq / influenceRadiusSq) * 0.85)
            );

            let rgba: [number, number, number, number];
            if (curMode === 'thermal') {
              rgba = interpolateStops(interpolated, THERMAL_STOPS);
            } else if (curMode === 'precipitation') {
              rgba = interpolateStops(interpolated, PRECIP_STOPS);
            } else {
              rgba = interpolateStops(interpolated, WIND_STOPS);
            }

            const idx = (gy * gw + gx) * 4;
            data[idx] = rgba[0];
            data[idx + 1] = rgba[1];
            data[idx + 2] = rgba[2];
            data[idx + 3] = Math.round(rgba[3] * edgeFade);
          }
        }

        octx.putImageData(imgData, 0, 0);

        // Subtask D: Bilinearly upscale smooth color field onto the visible map canvas
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(offscreen, 0, 0, width, height);
        ctx.restore();

        // Subtask E: Draw interpolated directional wind flow arrows when Wind mode is active
        if (curMode === 'wind') {
          const spacing = 56;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          for (let y = spacing * 0.6; y < height - 20; y += spacing) {
            for (let x = spacing * 0.6; x < width - 20; x += spacing) {
              let wSum = 0;
              let uSum = 0;
              let vSum = 0;
              let spdSum = 0;
              let minDSq = Infinity;

              for (let i = 0; i < projected.length; i++) {
                const p = projected[i];
                const dx = x - p.x;
                const dy = y - p.y;
                const dSq = dx * dx + dy * dy + 250;
                if (dSq < minDSq) minDSq = dSq;
                const w = 1 / Math.pow(dSq, 1.35);
                wSum += w;
                uSum += w * Math.cos(p.windRad);
                vSum += w * Math.sin(p.windRad);
                spdSum += w * p.windSpeed;
              }

              if (minDSq > influenceRadiusSq * 0.72 || wSum === 0) continue;

              const avgSpeed = spdSum / wSum;
              const angle = Math.atan2(vSum / wSum, uSum / wSum);
              const len = Math.max(12, Math.min(26, 10 + avgSpeed * 0.35));

              const x1 = x - Math.cos(angle) * (len * 0.5);
              const y1 = y - Math.sin(angle) * (len * 0.5);
              const x2 = x + Math.cos(angle) * (len * 0.5);
              const y2 = y + Math.sin(angle) * (len * 0.5);

              ctx.strokeStyle =
                avgSpeed >= 40
                  ? 'rgba(185, 28, 28, 0.85)'
                  : avgSpeed >= 22
                    ? 'rgba(15, 23, 42, 0.78)'
                    : 'rgba(15, 118, 110, 0.78)';
              ctx.lineWidth = avgSpeed >= 35 ? 2.1 : 1.6;

              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              const headLen = 5.5;
              ctx.lineTo(
                x2 - headLen * Math.cos(angle - Math.PI / 6),
                y2 - headLen * Math.sin(angle - Math.PI / 6)
              );
              ctx.moveTo(x2, y2);
              ctx.lineTo(
                x2 - headLen * Math.cos(angle + Math.PI / 6),
                y2 - headLen * Math.sin(angle + Math.PI / 6)
              );
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }
    }

    const overlay = new MeteorologicalCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    const boundsListener = map.addListener('bounds_changed', () => {
      overlay.draw();
    });

    return () => {
      google.maps.event.removeListener(boundsListener);
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map]);

  // Task 2: Trigger canvas repaint whenever station data, overlay mode, visibility, or timelapse hour updates
  useEffect(() => {
    overlayRef.current?.draw();
  }, [readings, mode, visible, frameIndex]);

  return null;
};
