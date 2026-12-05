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
