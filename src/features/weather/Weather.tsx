import { useQuery } from '@tanstack/react-query';
import { useContext, useEffect, useRef } from 'react';
import { scheduleRefresh } from '../../api';
import { markFirst } from '../collection/useUnlocked';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { type Forecast, conditions, fetchForecast, isRaining, wallClock } from '../../lib/weather';
import type { ModuleSize, Settings } from '../../settings';
import { HalfTile } from '../widgets/Widgets';
import './weather.css';

/* Today's weather module. 1x is one short line, 2x adds the next hours. Tapping it opens the full Weather page. */

export const CREDIT = 'Weather by Open-Meteo.com';

export function useForecast(settings: Settings | undefined) {
  const place = settings?.weatherLocation ?? null;
  const unit = settings?.weatherUnit ?? 'F';
  const wind = settings?.windUnit ?? 'mph';
  return useQuery({
    queryKey: ['forecast', place?.lat, place?.lon, unit, wind],
    queryFn: () => fetchForecast(place!, unit, wind),
    enabled: !!place,
    staleTime: 15 * 60_000,
    refetchInterval: 30 * 60_000,
    retry: 1,
  });
}

/**
 * The Rainy day figure unlocks the first time the app is open while it's raining where you are. It rides on the
 * same forecast the Weather module already loads, so it costs nothing extra, and only needs your town set.
 */
export function RainWatch({ settings }: { settings: Settings | undefined }) {
  const { data } = useForecast(settings);
  const sent = useRef(false);
  const raining = !!data && isRaining(data.code);
  useEffect(() => {
    if (!raining || sent.current) return;
    sent.current = true;
    void markFirst('rainyDay').then(() => scheduleRefresh());
  }, [raining]);
  return null;
}

export function WeatherModule({ settings, size }: { settings: Settings; size: ModuleSize }) {
  const place = settings.weatherLocation;
  const { data, isError } = useForecast(settings);
  const nav = useNavigate();
  const half = useContext(HalfTile);
  // The same title as every Today tile; it opens the Weather page (or its settings before there's a town).
  const title = (
    <h2 className="h2">
      <Link to={place ? '/weather' : '/settings/weather'} className="widget-title-link" onClick={(e) => e.stopPropagation()}>
        Weather <Icon name="chevron" size={12} className="faint" />
      </Link>
    </h2>
  );

  if (!place) {
    return (
      <section className="section panel wx wx-1x">
        {title}
        <Link to="/settings/weather" className="wx-empty">
          <Icon name="cloudSun" size={20} />
          <span>{half ? 'Add your town' : 'Add your town to see the weather here.'}</span>
          <Icon name="chevron" size={14} className="faint" />
        </Link>
      </section>
    );
  }
  if (!data) {
    return (
      <section className={`section panel wx wx-${size}`} aria-busy={!isError}>
        {title}
        <div className="wx-now wx-loading">
          <span className="small faint">{isError ? 'The weather is hiding right now. Try again in a bit.' : `Checking the sky over ${place.name}…`}</span>
        </div>
      </section>
    );
  }

  const c = conditions(data.code, data.day);
  const now = (
    <div className="wx-now">
      <Icon name={c.icon} size={size === '1x' ? 22 : 26} className="wx-icon" />
      <span className="wx-temp">{Math.round(data.temp)}°</span>
      <span className="wx-what">
        <span className="wx-label">{c.label}</span>
        <span className="wx-place">{place.name}</span>
      </span>
      <span className="wx-hl">
        <span>H {Math.round(data.high)}°</span>
        <span>L {Math.round(data.low)}°</span>
      </span>
    </div>
  );

  // Either size opens the full Weather page. At 2x the hours strip still scrolls sideways; a tap opens the page.
  const label = `${c.label}, ${Math.round(data.temp)} degrees in ${place.name}. Open weather`;
  if (size === '1x') {
    return (
      <section className="section panel wx wx-1x">
        {title}
        <button type="button" className="wx-tap" onClick={() => nav('/weather')} aria-label={label} title={CREDIT}>
          {now}
        </button>
      </section>
    );
  }

  return (
    <section
      className="section panel wx wx-2x wx-open"
      title={CREDIT}
      role="link"
      tabIndex={0}
      aria-label={label}
      onClick={() => nav('/weather')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          nav('/weather');
        }
      }}
    >
      {title}
      {now}
      <Hours hours={data.hours.slice(0, 8)} />
    </section>
  );
}

/** The hours ahead: eight on Today, a full day on the Weather page. */
export function Hours({ hours, className = '' }: { hours: Forecast['hours']; className?: string }) {
  return (
    <ol className={`wx-hours ${className}`} aria-label="Next hours">
      {hours.map((h, i) => {
        const c = conditions(h.code, h.day);
        return (
          <li key={h.time}>
            <span className="wx-h-time">{i === 0 ? 'Now' : wallClock(h.time)}</span>
            <Icon name={c.icon} size={18} />
            <span className="wx-h-temp">{Math.round(h.temp)}°</span>
            <span className="wx-rain">{h.rain >= 20 ? `${Math.round(h.rain)}%` : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Days ahead with a low-to-high bar on a shared scale. */
export function DayRows({ days, label }: { days: Forecast['days']; label: string }) {
  const lo = Math.min(...days.map((d) => d.low));
  const hi = Math.max(...days.map((d) => d.high));
  const span = Math.max(1, hi - lo);
  return (
    <ol className="wx-days" aria-label={label}>
      {days.map((d, i) => {
        const c = conditions(d.code, true);
        const name = i === 0 ? 'Today' : new Date(`${d.date}T12:00`).toLocaleDateString(undefined, { weekday: 'short' });
        return (
          <li key={d.date}>
            <span className="wx-d-name">{name}</span>
            <span className="wx-d-icon">
              <Icon name={c.icon} size={17} />
              <span className="wx-rain">{d.rain >= 20 ? `${Math.round(d.rain)}%` : ''}</span>
            </span>
            <span className="wx-d-lo">{Math.round(d.low)}°</span>
            <span className="wx-bar" aria-hidden="true">
              <span style={{ left: `${((d.low - lo) / span) * 100}%`, right: `${((hi - d.high) / span) * 100}%` }} />
            </span>
            <span className="wx-d-hi">{Math.round(d.high)}°</span>
          </li>
        );
      })}
    </ol>
  );
}
