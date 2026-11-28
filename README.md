# Cirrus Weather

GitHub Repository: https://github.com/radzwan551/The-weather-forecast-enhance

Live app: https://the-weather-forecast-enhance.vercel.app/

Cirrus Weather is a meteorological dashboard and interactive regional map web application built with React, TypeScript, Tailwind CSS, Open-Meteo, and the Google Maps Platform.

## Synopsis

Cirrus combines city-level atmospheric telemetry with a live spatial hazard map:

- **City Forecast Dashboard**: Displays current conditions, feels-like temperature, an atmospheric daily briefing, key surface metrics (wind & gusts, humidity & dew point, UV index & visibility, sea-level pressure & US AQI), an interactive 24-hour SVG telemetry curve (`Temperature`, `Precipitation`, `Wind`, `UV Index`), a solar daylight Bezier arc, an air quality breakdown (`PM2.5`, `PM10`, `O₃`, `NO₂`), and a 7-day expandable forecast.
- **Regional Weather & Hazard Map**: Built with `@vis.gl/react-google-maps`, featuring macro-region presets (United States, Europe, Asia-Pacific, Canada & Latin America, Australia & NZ) and automatic synchronization with city search, pinned cities, and browser geolocation.
- **Spatial Field Overlays**: Renders canvas-based Inverse Distance Weighted (IDW) overlays on top of Google Maps for **Precipitation**, **Heat / Thermal**, and **Wind** (including directional flow arrows), with a 3-way selector and a **Swap Overlay** cycle button.
- **Zoom-Adaptive Weather Models**: Dynamically switches between global multi-model blends when zoomed out and regional high-resolution NWP models (`NOAA HRRR/GFS`, `DWD ICON-D2/EU`, `CMC HRDPS`, `JMA MSM`) plus 3×4 viewport grid sampling when zooming in.
- **6-Hour Forecast Timelapse**: Steps or animates (`Now` through `+6h`) across spatial overlays, station badges, hazard zones, and summary metrics.
- **Severe Weather & Official Alerts**: Evaluates lightning/CAPE risk, heavy rain, wind gusts, extreme heat, freeze, and fog per station while fetching official government alerts and polygon boundaries via the Google Weather API (`publicAlerts:lookup`) with NOAA/NWS fallback for US locations.
- **Personalization**: Supports `°C` / `°F` unit toggling, Light / Dark theme switching, and persistent saved cities in `localStorage`.

## Project Structure

```text
src/
├── main.tsx                        # App entry point & Maps quota/auth error listeners
├── App.tsx                         # Root dashboard state, search, geolocation, and workspace tabs
├── types/
│   └── weather.ts                  # TypeScript interfaces for forecast, map, hazard, and alert data
├── utils/
│   ├── weatherCodes.ts             # WMO code interpreter, unit converters, UV/AQI evaluators, briefing generator
│   └── fieldRenderer.ts            # Shared IDW spatial field rasterizer & wind vector arrow renderer
├── services/
│   ├── weatherApi.ts               # Open-Meteo forecast/AQI/geocoding & BigDataCloud reverse geocoding
│   └── regionalWeatherApi.ts       # Multi-point batch weather, NWP model routing, hazard scoring, public alerts
└── components/
    ├── WeatherGlyph.tsx            # Custom SVG weather condition icons
    ├── HourlyChart.tsx             # Interactive 24-hour SVG curve & synchronized hourly strip
    ├── DaylightArc.tsx             # Quadratic Bezier sunrise/noon/sunset solar progression widget
    ├── ExtendedForecast.tsx        # 7-day temperature range bars & expandable daily details
    ├── AirQualityPanel.tsx         # US AQI gauge & particulate pollutant breakdown
    ├── WeatherFieldOverlay.tsx     # Google Maps OverlayView HTML5 2D canvas field & wind vector renderer
    ├── FallbackWeatherMap.tsx      # Interactive OSM/CARTO fallback map used when no Google Maps key is set
    └── RegionalWeatherMap.tsx      # Interactive Regional Map, overlays, 6h timelapse, hazards & alert inspector
```

## External Data Sources & APIs

- **Open-Meteo** (`api.open-meteo.com`, `air-quality-api.open-meteo.com`, `geocoding-api.open-meteo.com`): Global forecasts, zoom-adaptive regional models, air quality, and city search.
- **Google Maps Platform** (`@vis.gl/react-google-maps` & `weather.googleapis.com`): Interactive base map, `AdvancedMarker` / `InfoWindow` / `Polygon` / `Circle` overlays, and official public weather alerts when `VITE_GOOGLE_MAPS_API_KEY` is configured.
- **OpenStreetMap / CARTO** (`basemaps.cartocdn.com`): Automatic interactive slippy-tile fallback base map when running locally without a Google Maps API key.
- **NOAA National Weather Service** (`api.weather.gov`): Active alert polygons for US coordinates.
- **BigDataCloud** (`api.bigdatacloud.net`): Client-side reverse geocoding for browser geolocation.

## Setup & Scripts

1. *(Optional for localhost)* The Regional Map automatically renders an interactive OpenStreetMap/CARTO fallback map when `VITE_GOOGLE_MAPS_API_KEY` is unset. To use Google Maps on `localhost`, copy `.env.example` to `.env`, set `VITE_GOOGLE_MAPS_API_KEY`, and ensure `http://localhost:3000/*` is allowed in your Google Cloud API key HTTP referrer restrictions.
2. Install dependencies and start development:

```bash
npm install
npm run dev      # Starts Vite dev server
npm run lint     # Runs TypeScript typechecking (tsc --noEmit)
npm run build    # Produces production bundle in dist/
```
