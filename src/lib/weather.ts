import type { IconName } from '../components/Icon';

/**
 * Weather from Open-Meteo (open-meteo.com): free for non-commercial use, no key, and the data
 * asks for a credit link wherever it's shown (Settings → Weather has it).
 */

export type Place = { name: string; lat: number; lon: number };
export type Weather = { temp: number; high: number; low: number; code: number; day: boolean };

export async function fetchWeather(place: Place, unit: 'F' | 'C'): Promise<Weather> {
  const q = new URLSearchParams({
    latitude: place.lat.toFixed(4),
    longitude: place.lon.toFixed(4),
    current: 'temperature_2m,weather_code,is_day',
    daily: 'temperature_2m_max,temperature_2m_min',
    temperature_unit: unit === 'C' ? 'celsius' : 'fahrenheit',
    timezone: 'auto',
    forecast_days: '1',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!res.ok) throw new Error(`Weather unavailable (${res.status})`);
  const j = await res.json();
  return {
    temp: j.current.temperature_2m,
    code: j.current.weather_code,
    day: j.current.is_day === 1,
    high: j.daily.temperature_2m_max[0],
    low: j.daily.temperature_2m_min[0],
  };
}

/** Everything the Today weather module and the Weather page show, from one request. Times are the place's local wall time. */
export type Forecast = Weather & {
  feels: number;
  wind: number;
  /** Where the wind blows from, in degrees (0 is north). */
  windDir: number;
  humidity: number;
  /** In metres, when the forecast has it. */
  visibility: number | null;
  sunrise: string;
  sunset: string;
  uv: number;
  /** Today's total, in inches or millimetres to match the temperature unit. */
  precip: number;
  precipUnit: 'in' | 'mm';
  /** The next 24 hours from now, on the hour. */
  hours: { time: string; temp: number; code: number; day: boolean; rain: number }[];
  /** Today and the six days after. */
  days: { date: string; high: number; low: number; code: number; rain: number }[];
};

export async function fetchForecast(place: Place, unit: 'F' | 'C', wind: 'mph' | 'kmh' = 'mph'): Promise<Forecast> {
  const q = new URLSearchParams({
    latitude: place.lat.toFixed(4),
    longitude: place.lon.toFixed(4),
    current: 'temperature_2m,weather_code,is_day,apparent_temperature,wind_speed_10m,wind_direction_10m,relative_humidity_2m',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day,visibility',
    daily: 'temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,sunrise,sunset,uv_index_max,precipitation_sum',
    temperature_unit: unit === 'C' ? 'celsius' : 'fahrenheit',
    wind_speed_unit: wind === 'kmh' ? 'kmh' : 'mph',
    precipitation_unit: unit === 'C' ? 'mm' : 'inch',
    timezone: 'auto',
    forecast_days: '7',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!res.ok) throw new Error(`Weather unavailable (${res.status})`);
  const j = await res.json();
  // The current time at the place, as its own wall-clock hour ("2026-12-06T09:00"), to start the hourly strip.
  const nowHour = String(j.current.time).slice(0, 13);
  const h = j.hourly;
  const start = Math.max(0, (h.time as string[]).findIndex((t) => t.slice(0, 13) >= nowHour));
  const hours = (h.time as string[]).slice(start, start + 24).map((time, i) => ({
    time,
    temp: h.temperature_2m[start + i],
    code: h.weather_code[start + i],
    day: h.is_day[start + i] === 1,
    rain: h.precipitation_probability?.[start + i] ?? 0,
  }));
  const d = j.daily;
  const days = (d.time as string[]).map((date, i) => ({
    date,
    high: d.temperature_2m_max[i],
    low: d.temperature_2m_min[i],
    code: d.weather_code[i],
    rain: d.precipitation_probability_max?.[i] ?? 0,
  }));
  return {
    temp: j.current.temperature_2m,
    code: j.current.weather_code,
    day: j.current.is_day === 1,
    feels: j.current.apparent_temperature,
    wind: j.current.wind_speed_10m,
    windDir: j.current.wind_direction_10m ?? 0,
    humidity: j.current.relative_humidity_2m ?? 0,
    visibility: h.visibility?.[start] ?? null,
    uv: d.uv_index_max?.[0] ?? 0,
    precip: d.precipitation_sum?.[0] ?? 0,
    precipUnit: unit === 'C' ? 'mm' : 'in',
    high: days[0]?.high ?? j.current.temperature_2m,
    low: days[0]?.low ?? j.current.temperature_2m,
    sunrise: d.sunrise?.[0] ?? '',
    sunset: d.sunset?.[0] ?? '',
    hours,
    days,
  };
}

/** Wind direction in degrees as a compass point ("NW"). */
export function compass(deg: number) {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return points[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** UV index as words, the way forecasts say it. */
export function uvLabel(uv: number) {
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}

/** A place's wall-clock time ("2026-12-06T15:00") as the device would write it ("3 PM", or "3:30 PM"). */
export function wallClock(iso: string, { minutes = false } = {}) {
  const [hh, mm] = iso.slice(11, 16).split(':').map(Number);
  const d = new Date(2000, 0, 1, hh, mm);
  return d.toLocaleTimeString([], minutes || mm ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' });
}

/** Towns and postal codes ("North Kingstown" or "02852"). */
export async function searchPlaces(text: string): Promise<(Place & { detail: string })[]> {
  const q = new URLSearchParams({ name: text.trim(), count: '6', language: 'en', format: 'json' });
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`);
  if (!res.ok) return [];
  const j = (await res.json()) as {
    results?: { name: string; latitude: number; longitude: number; admin1?: string; country_code?: string; country?: string }[];
  };
  return (j.results ?? []).map((r) => {
    const region = r.admin1 && r.admin1 !== r.name ? r.admin1 : '';
    return {
      name: region ? `${r.name}, ${region}` : r.name,
      lat: r.latitude,
      lon: r.longitude,
      detail: r.country_code === 'US' ? '' : (r.country ?? ''),
    };
  });
}

/** Rain of any kind right now: drizzle, rain, showers, or a thunderstorm (WMO codes). */
export const isRaining = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

/** WMO weather codes → an icon and a word or two. */
export function conditions(code: number, day: boolean): { icon: IconName; label: string } {
  if (code <= 1) return { icon: day ? 'today' : 'moon', label: code === 0 ? 'Clear' : 'Mostly clear' };
  if (code === 2) return { icon: day ? 'cloudSun' : 'cloudMoon', label: 'Partly cloudy' };
  if (code === 3) return { icon: 'cloud', label: 'Cloudy' };
  if (code === 45 || code === 48) return { icon: 'cloudFog', label: 'Fog' };
  if (code >= 51 && code <= 57) return { icon: 'cloudDrizzle', label: 'Drizzle' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { icon: 'cloudRain', label: code >= 80 ? 'Showers' : 'Rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: 'cloudSnow', label: 'Snow' };
  if (code >= 95) return { icon: 'cloudLightning', label: 'Thunderstorms' };
  return { icon: 'cloud', label: 'Cloudy' };
}
