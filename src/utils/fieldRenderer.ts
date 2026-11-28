/**
 * @module utils/fieldRenderer
 * Shared 2D canvas Inverse Distance Weighted (IDW) spatial interpolation renderer
 * for precipitation, thermal/heat, and wind vector overlays across both Google Maps
 * and the local slippy-tile fallback map.
 */
import { WeatherOverlayMode } from '../types/weather';

/** Screen-space projected meteorological sample point used during IDW field evaluation. */
export interface ProjectedFieldPoint {
  x: number;
  y: number;
  temp: number;
  precipScore: number; // 0..100 composite probability & intensity score
  windSpeed: number;
  windRad: number; // direction vector TO which air flows (radians)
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
export function interpolateColorStops(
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
export const THERMAL_STOPS: Array<{ v: number; rgba: [number, number, number, number] }> = [
  { v: -10, rgba: [37, 99, 235, 130] },   // Arctic blue
  { v: 2, rgba: [56, 189, 248, 115] },    // Cold sky
  { v: 13, rgba: [52, 211, 153, 95] },    // Mild emerald
  { v: 22, rgba: [250, 204, 21, 105] },   // Warm gold
  { v: 30, rgba: [249, 115, 22, 125] },   // Hot orange
  { v: 40, rgba: [220, 38, 38, 145] },    // Extreme heat red
];

/** Precipitation intensity color ramp (0–100 composite probability/rainfall score). */
export const PRECIP_STOPS: Array<{ v: number; rgba: [number, number, number, number] }> = [
  { v: 0, rgba: [56, 189, 248, 0] },      // Dry transparent
  { v: 18, rgba: [56, 189, 248, 40] },    // Very light mist
  { v: 42, rgba: [14, 165, 233, 98] },    // Moderate rain
  { v: 68, rgba: [37, 99, 235, 135] },    // Heavy rain
  { v: 88, rgba: [124, 58, 237, 160] },   // Intense storm cell
];

/** Wind velocity color ramp (km/h) from calm teal to gale-force red. */
export const WIND_STOPS: Array<{ v: number; rgba: [number, number, number, number] }> = [
  { v: 0, rgba: [20, 184, 166, 35] },     // Calm
  { v: 20, rgba: [16, 185, 129, 75] },    // Moderate breeze
  { v: 38, rgba: [245, 158, 11, 105] },   // Strong wind
  { v: 60, rgba: [239, 68, 68, 135] },    // Gale force
];

/**
 * Computes a normalized composite precipitation score (`0..100`) and flow vector angle
 * from raw hourly forecast attributes.
 */
export function buildFieldMetrics(
  rainProb: number,
  precipVol: number,
  windDirectionDeg: number
): { precipScore: number; windRad: number } {
  const rainBoost = Math.min(45, precipVol * 14);
  const precipScore = Math.min(100, rainProb * 0.72 + rainBoost);
  const flowDeg = (windDirectionDeg + 180) % 360;
  const windRad = ((flowDeg - 90) * Math.PI) / 180;
  return { precipScore, windRad };
}

/**
 * Rasterizes an IDW-interpolated scalar heatmap and optional directional wind arrows
 * onto a viewport-sized HTML5 2D canvas.
 */
export function renderWeatherFieldToCanvas(params: {
  canvas: HTMLCanvasElement;
  offscreen: HTMLCanvasElement;
  width: number;
  height: number;
  projected: ProjectedFieldPoint[];
  mode: WeatherOverlayMode;
}): void {
  const { canvas, offscreen, width, height, projected, mode } = params;

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);

  if (projected.length === 0 || width <= 0 || height <= 0) return;

  // Task 1: Rasterize downsampled IDW grid onto offscreen ImageData buffer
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
          mode === 'thermal'
            ? p.temp
            : mode === 'precipitation'
              ? p.precipScore
              : p.windSpeed;
        valSum += w * metric;
      }

      const interpolated = weightSum > 0 ? valSum / weightSum : 0;
      const edgeFade = Math.max(0, Math.min(1, 1 - (minDistSq / influenceRadiusSq) * 0.85));

      let rgba: [number, number, number, number];
      if (mode === 'thermal') {
        rgba = interpolateColorStops(interpolated, THERMAL_STOPS);
      } else if (mode === 'precipitation') {
        rgba = interpolateColorStops(interpolated, PRECIP_STOPS);
      } else {
        rgba = interpolateColorStops(interpolated, WIND_STOPS);
      }

      const idx = (gy * gw + gx) * 4;
      data[idx] = rgba[0];
      data[idx + 1] = rgba[1];
      data[idx + 2] = rgba[2];
      data[idx + 3] = Math.round(rgba[3] * edgeFade);
    }
  }

  octx.putImageData(imgData, 0, 0);

  // Task 2: Bilinearly upscale offscreen scalar buffer onto the main overlay canvas
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(offscreen, 0, 0, width, height);
  ctx.restore();

  // Task 3: Overlay interpolated directional wind vectors when Wind mode is active
  if (mode === 'wind') {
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
