import { fmtDate } from '../../lib/clock';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { compass, conditions, uvLabel, wallClock } from '../../lib/weather';
import { useSettings } from '../../settings';
import { CREDIT, DayRows, Hours, useForecast } from './Weather';
import './weather.css';

/* The full forecast, from the weather tile: right now, the next 24 hours, the week, and the details. */

export function WeatherPage() {
  const { data: settings } = useSettings();
  const place = settings?.weatherLocation ?? null;
  const { data, isError, dataUpdatedAt, refetch } = useForecast(settings);
  const wind = settings?.windUnit === 'kmh' ? 'km/h' : 'mph';

  // Coming back to the app is the moment you'd want it fresh.
  useEffect(() => {
    const fresh = () => {
      if (document.visibilityState === 'visible') void refetch();
    };
    document.addEventListener('visibilitychange', fresh);
    window.addEventListener('focus', fresh);
    return () => {
      document.removeEventListener('visibilitychange', fresh);
      window.removeEventListener('focus', fresh);
    };
  }, [refetch]);

  const gear = (
    <Link to="/settings/weather" className="btn ghost icon" aria-label="Weather settings" title="Weather settings">
      <Icon name="settings" size={18} />
    </Link>
  );

  if (!settings) return <div className="page narrow" />;

  if (!place) {
    return (
      <div className="page narrow">
        <PageHeader title="Weather" actions={gear} />
        <section className="section panel">
          <Link to="/settings/weather" className="wx-empty">
            <Icon name="cloudSun" size={20} />
            <span>Add your town to see its forecast here.</span>
            <Icon name="chevron" size={14} className="faint" />
          </Link>
        </section>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page narrow">
        <PageHeader title="Weather" actions={gear} />
        <p className="muted" aria-busy={!isError}>
          {isError ? 'The weather is hiding right now. Try again in a bit.' : `Checking the sky over ${place.name}…`}
        </p>
      </div>
    );
  }

  const c = conditions(data.code, data.day);
  const vis = data.visibility == null ? null : wind === 'mph' ? `${Math.round(data.visibility / 1609)} mi` : `${Math.round(data.visibility / 1000)} km`;
  const facts: { label: string; value: string; note?: string }[] = [
    { label: 'Sunrise', value: data.sunrise ? wallClock(data.sunrise, { minutes: true }) : '–' },
    { label: 'Sunset', value: data.sunset ? wallClock(data.sunset, { minutes: true }) : '–' },
    { label: 'Wind', value: `${Math.round(data.wind)} ${wind}`, note: `From the ${compass(data.windDir)}` },
    { label: 'Humidity', value: `${Math.round(data.humidity)}%` },
    { label: 'UV index', value: String(Math.round(data.uv)), note: uvLabel(data.uv) },
    {
      label: 'Rain today',
      value: data.precipUnit === 'in' ? `${data.precip.toFixed(2)} in` : `${data.precip.toFixed(1)} mm`,
    },
    { label: 'Feels like', value: `${Math.round(data.feels)}°` },
    ...(vis ? [{ label: 'Visibility', value: vis }] : []),
  ];

  return (
    <div className="page narrow wxp">
      <PageHeader title="Weather" actions={gear} />

      <section className="wxp-now" aria-label={`${c.label}, ${Math.round(data.temp)} degrees in ${place.name}`}>
        <Icon name={c.icon} size={44} className="wx-icon" />
        <div className="wxp-temp">{Math.round(data.temp)}°</div>
        <div className="wxp-what">
          <div className="wxp-label">{c.label}</div>
          <div className="wxp-place">{place.name}</div>
          <div className="wxp-hl">
            H {Math.round(data.high)}° · L {Math.round(data.low)}° · Feels like {Math.round(data.feels)}°
          </div>
        </div>
      </section>

      <section className="section panel">
        <h2 className="h2">Next 24 hours</h2>
        <Hours hours={data.hours} className="wxp-hours" />
      </section>

      <section className="section panel">
        <h2 className="h2">This week</h2>
        <DayRows days={data.days} label="The next seven days" />
      </section>

      <section className="section panel">
        <h2 className="h2">Details</h2>
        <dl className="wxp-facts">
          {facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
              {f.note && <dd className="wxp-note">{f.note}</dd>}
            </div>
          ))}
        </dl>
      </section>

      <p className="wxp-foot small faint">
        {dataUpdatedAt ? `Updated ${fmtDate(new Date(dataUpdatedAt), { full: true })} · ` : ''}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          {CREDIT}
        </a>
      </p>
    </div>
  );
}
