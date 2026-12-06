import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { type Forecast, conditions, fetchForecast, wallClock } from '../../lib/weather';
import type { ModuleSize, Settings } from '../../settings';
import './weather.css';

/* Today's weather module. 1x is one short line, 2x adds the next hours, 4x adds the week ahead and the details. */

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

export function WeatherModule({ settings, size }: { settings: Settings; size: ModuleSize }) {
  const place = settings.weatherLocation;
  const { data, isError } = useForecast(settings);
  const nav = useNavigate();

  if (!place) {
    return (
      <section className="section panel wx wx-1x">
        <Link to="/settings/weather" className="wx-empty">
          <Icon name="cloudSun" size={20} />
          <span>Add your town to see the weather here.</span>
          <Icon name="chevron" size={14} className="faint" />
        </Link>
      </section>
    );
  }
  if (!data) {
    return (
      <section className={`section panel wx wx-${size}`} aria-busy={!isError}>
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
      {size !== '1x' && (
        <Link to="/settings/weather" className="panel-act wx-gear" aria-label="Weather settings" title="Weather settings">
          <Icon name="settings" size={15} />
        </Link>
      )}
    </div>
  );

  // At 1x the whole strip opens Weather settings; bigger sizes have a gear for that.
  if (size === '1x') {
    return (
      <section className="section panel wx wx-1x">
        <button type="button" className="wx-tap" onClick={() => nav('/settings/weather')} aria-label={`${c.label}, ${Math.round(data.temp)} degrees in ${place.name}. Weather settings`} title={CREDIT}>
          {now}
        </button>
      </section>
    );
  }

  return (
    <section className={`section panel wx wx-${size}`} title={CREDIT}>
      {now}
      <Hours hours={data.hours.slice(0, 8)} />
      {size === '4x' && <Week data={data} unit={settings.windUnit === 'kmh' ? 'km/h' : 'mph'} />}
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

/** Five days ahead, then sunrise, sunset, wind, and feels like. */
function Week({ data, unit }: { data: Forecast; unit: string }) {
  return (
    <>
      <DayRows days={data.days.slice(0, 5)} label="Next five days" />
      <dl className="wx-facts">
        <div>
          <dt>Sunrise</dt>
          <dd>{data.sunrise ? wallClock(data.sunrise, { minutes: true }) : '–'}</dd>
        </div>
        <div>
          <dt>Sunset</dt>
          <dd>{data.sunset ? wallClock(data.sunset, { minutes: true }) : '–'}</dd>
        </div>
        <div>
          <dt>Wind</dt>
          <dd>
            {Math.round(data.wind)} {unit}
          </dd>
        </div>
        <div>
          <dt>Feels like</dt>
          <dd>{Math.round(data.feels)}°</dd>
        </div>
      </dl>
      <a className="wx-credit" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        {CREDIT}
      </a>
    </>
  );
}
