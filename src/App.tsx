/**
 * @module App
 * Root Cirrus Weather dashboard orchestrating saved cities, global city search,
 * browser geolocation, unit/theme persistence, the 7-day forecast workspace,
 * and the synchronized Google Maps Regional Map view.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Compass,
  LocateFixed,
  Map as MapIcon,
  Moon,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { AirQualityPanel } from './components/AirQualityPanel';
import { DaylightArc } from './components/DaylightArc';
import { ExtendedForecast } from './components/ExtendedForecast';
import { HourlyChart, HourlyMetricMode } from './components/HourlyChart';
import { RegionalWeatherMap } from './components/RegionalWeatherMap';
import { WeatherGlyph } from './components/WeatherGlyph';
import {
  DEFAULT_LOCATIONS,
  fetchWeatherBundle,
  reverseGeocodeName,
  searchCities,
} from './services/weatherApi';
import {
  GeocodingResult,
  SavedLocation,
  TemperatureUnit,
  WeatherBundle,
} from './types/weather';
import {
  buildDailyGuidance,
  evaluateAqi,
  evaluateUvIndex,
  formatCardinalDirection,
  formatCoordinates,
  formatHourLabel,
  formatTemp,
  formatVisibility,
  formatWindSpeed,
  interpretWeatherCode,
} from './utils/weatherCodes';

const STORAGE_LOCATIONS_KEY = 'cirrus.savedLocations.v1';
const STORAGE_ACTIVE_KEY = 'cirrus.activeLocationId.v1';
const STORAGE_UNIT_KEY = 'cirrus.unit.v1';
const STORAGE_THEME_KEY = 'cirrus.theme.v1';

/**
 * Loads pinned locations from `localStorage`, falling back to `DEFAULT_LOCATIONS`.
 */
function readInitialSavedLocations(): SavedLocation[] {
  try {
    const raw = localStorage.getItem(STORAGE_LOCATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Ignore storage parse errors
  }
  return DEFAULT_LOCATIONS;
}

/**
 * Loads the persisted temperature unit preference (`celsius` or `fahrenheit`).
 */
function readInitialUnit(): TemperatureUnit {
  try {
    const stored = localStorage.getItem(STORAGE_UNIT_KEY);
    if (stored === 'fahrenheit' || stored === 'celsius') return stored;
  } catch {
    // Ignore
  }
  return 'celsius';
}

/**
 * Loads the persisted UI color theme (`light` or `dark`).
 */
function readInitialTheme(): 'light' | 'dark' {
  try {
    const stored = localStorage.getItem(STORAGE_THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // Ignore
  }
  return 'light';
}

/**
 * Root application component managing workspace routing (`forecast` vs `map`),
 * location telemetry fetching, city autocomplete search, and persistent preferences.
 */
export default function App() {
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>(readInitialSavedLocations);
  const [activeLocation, setActiveLocation] = useState<SavedLocation>(() => {
    const list = readInitialSavedLocations();
    try {
      const savedId = localStorage.getItem(STORAGE_ACTIVE_KEY);
      const found = list.find((l) => l.id === savedId);
      if (found) return found;
    } catch {
      // Ignore
    }
    return list[0];
  });

  const [activeTab, setActiveTab] = useState<'forecast' | 'map'>('forecast');
  const [locationUpdateSeq, setLocationUpdateSeq] = useState<number>(0);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);
  const [unit, setUnit] = useState<TemperatureUnit>(readInitialUnit);
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme);
  const [hourlyMode, setHourlyMode] = useState<HourlyMetricMode>('temperature');

  const [weather, setWeather] = useState<WeatherBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<GeocodingResult[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Task: Apply `.dark` class to `<html>` and persist theme preference
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  // Task: Listen for Google Maps Platform quota/auth events emitted by main.tsx or regionalWeatherApi
  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Task: Persist temperature unit, saved cities, and active city to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_UNIT_KEY, unit);
    } catch {
      // Ignore
    }
  }, [unit]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOCATIONS_KEY, JSON.stringify(savedLocations));
    } catch {
      // Ignore
    }
  }, [savedLocations]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ACTIVE_KEY, activeLocation.id);
    } catch {
      // Ignore
    }
  }, [activeLocation]);

  /**
   * Task: Fetch forecast and air quality telemetry for `loc`, returning an abort cleanup callback.
   */
  const loadWeather = useCallback(async (loc: SavedLocation) => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    try {
      const bundle = await fetchWeatherBundle(loc, controller.signal);
      setWeather(bundle);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError((err as Error).message || 'Unable to load weather forecast.');
      }
    } finally {
      setLoading(false);
    }

    return () => controller.abort();
  }, []);

  // Task: Reload forecast bundle whenever the active city changes
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    loadWeather(activeLocation).then((abortFn) => {
      cleanup = abortFn;
    });
    return () => {
      if (cleanup) cleanup();
    };
  }, [activeLocation, loadWeather]);

  // Task: Debounce city autocomplete search queries (260ms) with AbortController cancellation
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchCities(trimmed, controller.signal);
        setSearchResults(results);
        setSearchOpen(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchResults([]);
        }
      } finally {
        setSearching(false);
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Task: Dismiss search dropdown on outside pointer click or Escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  /**
   * Commits a searched city selection, increments `locationUpdateSeq` to pan/sync the map,
   * and closes the search dropdown.
   */
  const handleSelectSearchResult = (res: GeocodingResult) => {
    const nextLoc: SavedLocation = {
      id: String(res.id),
      name: res.name,
      admin1: res.admin1,
      country: res.country,
      latitude: res.latitude,
      longitude: res.longitude,
      timezone: res.timezone,
    };
    setActiveLocation(nextLoc);
    setLocationUpdateSeq((s) => s + 1);
    setSearchQuery('');
    setSearchResults([]);
    setSearchOpen(false);
    setGeoNotice(null);
  };

  /** Switches to the Forecast tab and smoothly scrolls to a target section anchor. */
  const navigateToForecastSection = (sectionId: string) => {
    setActiveTab('forecast');
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }, 40);
  };

  /** Transitions from a regional map station popup back to that city's full 7-day forecast. */
  const handleInspectCityFromMap = (loc: SavedLocation) => {
    setActiveLocation(loc);
    setActiveTab('forecast');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /**
   * Requests browser geolocation coordinates, reverse-geocodes the nearest city name,
   * updates the active location (and map), and saves it to the pinned cities list.
   */
  const handleLocateMe = () => {
    if (!('geolocation' in navigator)) {
      setGeoNotice('Geolocation is not supported in this browser. Search any city below.');
      return;
    }

    setLocating(true);
    setGeoNotice(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const loc = await reverseGeocodeName(
            pos.coords.latitude,
            pos.coords.longitude
          );
          setActiveLocation(loc);
          setLocationUpdateSeq((s) => s + 1);
          setSavedLocations((prev) => {
            const exists = prev.some((p) => p.id === loc.id);
            return exists ? prev : [loc, ...prev].slice(0, 8);
          });
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoNotice('Location permission was declined. Use the city search bar to choose any location.');
        } else {
          setGeoNotice('Could not determine your GPS coordinates. Please search by city name.');
        }
      },
      { enableHighAccuracy: false, timeout: 9000 }
    );
  };

  const isSaved = useMemo(
    () => savedLocations.some((l) => l.id === activeLocation.id),
    [savedLocations, activeLocation.id]
  );

  /** Pins or unpins the active city in `savedLocations` (retaining at least one entry). */
  const toggleSaveLocation = () => {
    setSavedLocations((prev) => {
      if (prev.some((l) => l.id === activeLocation.id)) {
        if (prev.length === 1) return prev; // Keep at least one location pinned
        return prev.filter((l) => l.id !== activeLocation.id);
      }
      return [activeLocation, ...prev].slice(0, 8);
    });
  };

  const today = weather?.daily[0];
  const currentInfo = weather
    ? interpretWeatherCode(weather.current.weatherCode, weather.current.isDay)
    : null;
  const windDisplay = weather
    ? formatWindSpeed(weather.current.windSpeed, unit)
    : null;
  const gustDisplay = weather
    ? formatWindSpeed(weather.current.windGusts, unit)
    : null;
  const visibilityDisplay = weather
    ? formatVisibility(weather.current.visibility, unit)
    : null;
  const uvEval = weather ? evaluateUvIndex(weather.current.uvIndex) : null;
  const aqiEval = weather?.airQuality ? evaluateAqi(weather.airQuality.usAqi) : null;
  const dailyGuidance = weather
    ? buildDailyGuidance(weather.current, today, weather.hourly.slice(0, 24), unit)
    : '';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100 transition-colors duration-150">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => navigateToForecastSection('overview')}
            className="text-xl font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cirrus
          </button>

          {/* Zone 2: 4 concise single-line text links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400"
          >
            <button
              type="button"
              onClick={() => navigateToForecastSection('overview')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'forecast' ? 'text-slate-900 dark:text-white' : ''
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => navigateToForecastSection('hourly')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Hourly
            </button>
            <button
              type="button"
              onClick={() => navigateToForecastSection('extended')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Extended
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('map')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'map'
                  ? 'text-blue-600 dark:text-blue-400 underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              Regional Map
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={locating}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <LocateFixed size={15} className={locating ? 'animate-spin' : ''} />
              <span>{locating ? 'Locating...' : 'Locate Me'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Workspace Toolbar: Mode Tabs, Search, Saved Cities, Units & Theme */}
        <section
          aria-label="Location and display controls"
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
            {/* Primary View Tab Switcher */}
            <div
              role="tablist"
              aria-label="Weather workspace view"
              className="inline-flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg shrink-0 self-start sm:self-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'forecast'}
                onClick={() => setActiveTab('forecast')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'forecast'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Forecast
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'map'}
                onClick={() => setActiveTab('map')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'map'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <MapIcon size={13} />
                <span>Regional Map</span>
              </button>
            </div>

            {/* City Search */}
            <div ref={searchContainerRef} className="relative w-full sm:w-72 shrink-0">
              <div className="relative flex items-center">
                <Search
                  size={16}
                  className="absolute left-3.5 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (e.target.value.trim().length >= 2) {
                      setSearchOpen(true);
                    }
                  }}
                  onFocus={() => {
                    if (searchResults.length > 0) setSearchOpen(true);
                  }}
                  placeholder="Search city or region..."
                  aria-label="Search city or region"
                  className="w-full h-10 pl-10 pr-9 text-sm bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                      setSearchOpen(false);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Autocomplete Dropdown */}
              {searchOpen && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg z-40 overflow-hidden">
                  {searching ? (
                    <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      Searching global stations...
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No matching cities found for &ldquo;{searchQuery}&rdquo;.
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-72 overflow-y-auto">
                      {searchResults.map((res) => (
                        <li key={res.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectSearchResult(res)}
                            className="w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 block truncate">
                                {res.name}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400 block truncate">
                                {[res.admin1, res.country].filter(Boolean).join(', ')}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0">
                              {res.latitude.toFixed(1)}°, {res.longitude.toFixed(1)}°
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Saved City Switcher */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin py-0.5">
              {savedLocations.map((loc) => {
                const isActive = loc.id === activeLocation.id;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => {
                      setActiveLocation(loc);
                      setLocationUpdateSeq((s) => s + 1);
                      setGeoNotice(null);
                    }}
                    className={`px-3 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                      isActive
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {loc.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Controls: Save Pin, Refresh, Unit Switch, Theme Switch */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={toggleSaveLocation}
              aria-pressed={isSaved}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bookmark
                size={14}
                className={isSaved ? 'fill-blue-600 text-blue-600 dark:fill-blue-400 dark:text-blue-400' : ''}
              />
              <span>{isSaved ? 'Pinned' : 'Pin City'}</span>
            </button>

            <button
              type="button"
              onClick={() => loadWeather(activeLocation)}
              disabled={loading}
              aria-label="Refresh forecast"
              className="inline-flex items-center justify-center w-10 h-10 bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>

            {/* Unit Segmented Toggle */}
            <div
              role="group"
              aria-label="Temperature unit"
              className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setUnit('celsius')}
                className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                  unit === 'celsius'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                °C
              </button>
              <button
                type="button"
                onClick={() => setUnit('fahrenheit')}
                className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                  unit === 'fahrenheit'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                °F
              </button>
            </div>

            {/* Theme Segmented Toggle */}
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          </div>
        </section>

        {/* Geolocation notice if denied/unavailable */}
        {geoNotice && (
          <div className="flex items-center justify-between gap-4 px-4 py-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg text-xs text-amber-900 dark:text-amber-200">
            <span>{geoNotice}</span>
            <button
              type="button"
              onClick={() => setGeoNotice(null)}
              className="text-amber-700 dark:text-amber-300 hover:underline font-medium shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Regional Geographical Weather & Hazards Map Tab */}
        {activeTab === 'map' ? (
          <RegionalWeatherMap
            activeLocation={activeLocation}
            locationUpdateSeq={locationUpdateSeq}
            unit={unit}
            theme={theme}
            onInspectCityForecast={handleInspectCityFromMap}
          />
        ) : (
          <>
            {/* Error State */}
            {error && !loading && (
              <div className="bg-white dark:bg-[#111826] border border-rose-200 dark:border-rose-900/70 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-rose-700 dark:text-rose-400">
                    Unable to retrieve weather telemetry
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => loadWeather(activeLocation)}
                  className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 dark:bg-white dark:text-slate-900 rounded-lg hover:opacity-90 transition-opacity shrink-0 cursor-pointer"
                >
                  Retry Forecast
                </button>
              </div>
            )}

            {/* Loading Skeleton */}
            {loading && !weather && (
              <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading weather data">
                <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_1.35fr] gap-6">
                  <div className="h-[340px] bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6" />
                  <div className="h-[340px] bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6" />
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-28 bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl"
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Populated Weather Dashboard */}
            {weather && currentInfo && (
          <>
            {/* Hero Current Conditions + 24h Interactive Chart */}
            <section
              id="overview"
              className="grid grid-cols-1 lg:grid-cols-[1.05fr_1.35fr] items-stretch gap-6"
            >
              {/* Left: Current Weather Focal Anchor */}
              <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-7 flex flex-col justify-between">
                <div>
                  {/* Clean Unboxed Metadata */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {[activeLocation.admin1, activeLocation.country].filter(Boolean).join(', ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {formatCoordinates(activeLocation.latitude, activeLocation.longitude)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      Local {formatHourLabel(weather.current.time)}
                    </span>
                  </div>

                  <h1 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-slate-900 dark:text-white mt-2 text-balance">
                    {activeLocation.name}
                  </h1>

                  {/* Primary Temperature & Glyph */}
                  <div className="flex items-center justify-between gap-6 my-6">
                    <div className="flex items-baseline gap-4">
                      <span className="text-6xl sm:text-7xl font-mono font-semibold tracking-tight text-slate-900 dark:text-white">
                        {formatTemp(weather.current.temperature, unit)}
                      </span>
                      <div>
                        <span className="text-lg font-medium text-slate-900 dark:text-slate-100 block">
                          {currentInfo.label}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                          <span>Feels {formatTemp(weather.current.apparentTemperature, unit)}</span>
                          {today && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>H {formatTemp(today.tempMax, unit)}</span>
                              <span aria-hidden="true">·</span>
                              <span>L {formatTemp(today.tempMin, unit)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <WeatherGlyph kind={currentInfo.glyph} size={72} />
                    </div>
                  </div>
                </div>

                {/* Practical Atmospheric Brief */}
                <div className="pt-5 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-1">
                    Atmospheric Brief
                  </span>
                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {dailyGuidance}
                  </p>
                </div>
              </div>

              {/* Right: Interactive 24-Hour Telemetry Curve */}
              <div
                id="hourly"
                className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between"
              >
                <HourlyChart
                  hourly={weather.hourly}
                  unit={unit}
                  mode={hourlyMode}
                  onModeChange={setHourlyMode}
                />
              </div>
            </section>

            {/* Full-Width 4-Column Key Telemetry Strip */}
            <section
              aria-label="Current atmospheric metrics"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              {/* 1. Wind & Gusts */}
              <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Wind &amp; Gusts
                  </span>
                  <Compass
                    size={16}
                    className="text-slate-400 dark:text-slate-500"
                    style={{
                      transform: `rotate(${weather.current.windDirection}deg)`,
                    }}
                  />
                </div>
                <div className="mt-3">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-white">
                      {windDisplay?.value}
                    </span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {windDisplay?.unitLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                    {formatCardinalDirection(weather.current.windDirection)} ({Math.round(weather.current.windDirection)}°)
                    <span aria-hidden="true"> · </span>
                    Gusts {gustDisplay?.value} {gustDisplay?.unitLabel}
                  </p>
                </div>
              </div>

              {/* 2. Humidity & Dew Point */}
              <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Humidity &amp; Precipitation
                </span>
                <div className="mt-3">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-white">
                      {Math.round(weather.current.humidity)}
                    </span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">%</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                    Dew point {formatTemp(weather.current.dewPoint, unit)}
                    <span aria-hidden="true"> · </span>
                    Rain {weather.current.precipitation.toFixed(1)} mm
                  </p>
                </div>
              </div>

              {/* 3. UV Index & Visibility */}
              <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  UV Index &amp; Visibility
                </span>
                <div className="mt-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-white">
                      {weather.current.uvIndex.toFixed(1)}
                    </span>
                    {uvEval && (
                      <span
                        className={`text-xs font-medium ${
                          uvEval.tone === 'good'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : uvEval.tone === 'moderate'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {uvEval.label}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                    Visibility {visibilityDisplay?.value} {visibilityDisplay?.unitLabel}
                    <span aria-hidden="true"> · </span>
                    Cloud {Math.round(weather.current.cloudCover)}%
                  </p>
                </div>
              </div>

              {/* 4. Pressure & Air Quality */}
              <div className="bg-white dark:bg-[#111826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Pressure &amp; Air Quality
                </span>
                <div className="mt-3">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-white">
                      {Math.round(weather.current.pressureMsl)}
                    </span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">hPa</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                    {weather.airQuality && aqiEval
                      ? `US AQI ${weather.airQuality.usAqi} (${aqiEval.label})`
                      : 'Surface sea-level pressure'}
                  </p>
                </div>
              </div>
            </section>

            {/* Extended Forecast + Solar Daylight & Air Quality */}
            <section className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] items-start gap-6">
              <div id="extended">
                <ExtendedForecast daily={weather.daily} unit={unit} />
              </div>

              <div id="air-sun" className="space-y-6">
                {today && (
                  <DaylightArc
                    sunriseIso={today.sunrise}
                    sunsetIso={today.sunset}
                    currentTimeIso={weather.current.time}
                  />
                )}
                <AirQualityPanel airQuality={weather.airQuality} />
              </div>
            </section>
          </>
        )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17] mt-8">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Cirrus Weather · Global meteorological and air quality data via Open-Meteo
          </span>
          {weather && (
            <span className="font-mono">
              Timezone: {weather.timezone} · Updated{' '}
              {new Date(weather.fetchedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
