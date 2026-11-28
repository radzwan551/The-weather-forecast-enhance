/**
 * @module components/WeatherFieldOverlay
 * Custom Google Maps `OverlayView` rendering inverse-distance-weighted (IDW) spatial
 * weather heatmaps and wind flow vectors on an HTML5 2D `<canvas>` synchronized with
 * map pan/zoom and the 6-hour timelapse scrubber.
 */
import React, { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import { StationWeatherReading, WeatherOverlayMode } from '../types/weather';
import {
  buildFieldMetrics,
  ProjectedFieldPoint,
  renderWeatherFieldToCanvas,
} from '../utils/fieldRenderer';

/** Props for the `WeatherFieldOverlay` component. */
interface WeatherFieldOverlayProps {
  readings: StationWeatherReading[];
  mode: WeatherOverlayMode;
  visible: boolean;
  frameIndex: number; // 0 = Now, 1..6 = +1h..+6h timelapse
}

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

        // Subtask B: Project station coordinates and extract active timelapse frame values
        const projected: ProjectedFieldPoint[] = [];
        for (const r of curReadings) {
          const px = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(r.station.latitude, r.station.longitude)
          );
          if (!px) continue;

          const frame = r.hourlyFrames[curFrame] ?? r.hourlyFrames[0];
          const temp = frame ? frame.temperature : r.temperature;
          const rainProb = frame ? frame.rainProb : r.rainProbNext12h;
          const precipVol = frame ? frame.precipitation : r.precipitationNow;
          const windSpd = frame ? frame.windSpeed : r.windSpeed;
          const windDir = frame ? frame.windDirection : r.windDirection;
          const { precipScore, windRad } = buildFieldMetrics(rainProb, precipVol, windDir);

          projected.push({
            x: px.x - left,
            y: px.y - top,
            temp,
            precipScore,
            windSpeed: windSpd,
            windRad,
          });
        }

        // Subtask C: Rasterize IDW scalar field and wind vectors via shared canvas renderer
        renderWeatherFieldToCanvas({
          canvas,
          offscreen,
          width,
          height,
          projected,
          mode: curMode,
        });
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
