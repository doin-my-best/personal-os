import { useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { type TodayData, parseDate, today, useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { NoteEditor } from '../components/OutlineEditor';
import { Schedule, UpNext } from '../components/Schedule';
import { conditions, fetchWeather } from '../lib/weather';
import { type Settings, type TodayModule, sizeOf, todayLayout, useSettings } from '../settings';
import { useIsMobile, useMedia } from '../ui';
import { CatchUpLine } from '../features/catchup';
import { RecapLine } from '../features/recap';
import { TodayWidget } from '../features/widgets/Widgets';
import { HabitsPanel } from '../features/habits/HabitsPanel';
import { WeatherModule } from '../features/weather/Weather';

export function TodayPage() {
  const d = today();
  const { data } = useApi<TodayData>('/api/today', ['today', d]);
  const { data: settings } = useSettings();
  const mobile = useIsMobile();
  const wide = useMedia('(min-width: 1024px)');
  const [showDone, setShowDone] = useState(false);
  const date = parseDate(d);
  const layout = todayLayout(settings?.todayModules);
  const shown = layout
    .filter((m) => m.on)
    .map((m) => m.id);
  // On a wide screen the schedule has its own column; otherwise it takes its place in the order.
  const side = wide && shown.includes('schedule');
  const main = side ? shown.filter((id) => id !== 'schedule') : shown;

  const render = (id: TodayModule) => {
    if (id === 'weather') return settings ? <WeatherModule settings={settings} size={sizeOf(layout, 'weather')} /> : null;
    if (!data) return null;
    switch (id) {
      case 'schedule':
        return mobile ? <UpNext meetings={data.meetings} date={d} /> : <Schedule meetings={data.meetings} date={d} />;
      case 'tasks':
        return (
          <section className="section panel">
            <h2 className="h2">
              Today <span className="count">{data.items.length}</span>
            </h2>
            <ItemList items={data.items} showDate={false} reorderable requireArea />
            {!data.items.length && <p className="empty">Nothing on today. Enjoy the room to breathe, or add something below.</p>}
            <AddTask defaults={{ dueDate: d }} placeholder="Add to today" requireArea />
          </section>
        );
      case 'waiting':
        return data.waiting.length ? (
          <section className="section panel">
            <h2 className="h2">
              Waiting <span className="count">{data.waiting.length}</span>
            </h2>
            <ItemList items={data.waiting} reorderable />
          </section>
        ) : null;
      case 'done':
        return data.done.length ? (
          <section className="section panel">
            <button className="h2" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone}>
              Done today <span className="count">{data.done.length}</span>
              <Icon name="chevron" size={14} className={showDone ? 'rot' : ''} />
            </button>
            {showDone && <ItemList items={data.done} showDate={false} />}
          </section>
        ) : null;
      case 'daily':
        return <DailyNote key={d} body={data.daily.body} date={d} />;
      case 'habits':
        return <HabitsPanel habits={data.habits} date={d} />;
      default:
        return <TodayWidget id={id} data={data} />;
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow={
          <>
            {date.toLocaleDateString(undefined, { weekday: 'long' })}
            {settings && <WeatherNow settings={settings} />}
          </>
        }
        title={date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
        aside={
          /* catch-up line mounts here */
          <>
            <CatchUpLine />
            <RecapLine />
          </>
        }
      />

      <div className={`today-grid${side ? '' : ' solo'}`}>
        <div className="today-main">
          {main.map((id) => (
            <Fragment key={id}>{render(id)}</Fragment>
          ))}
        </div>
        {side && <aside className="today-side">{render('schedule')}</aside>}
      </div>
    </div>
  );
}

/** Conditions icon, current temperature, and today's high and low. Hidden until a location is set. */
function WeatherNow({ settings }: { settings: Settings }) {
  const place = settings.weatherLocation;
  const unit = settings.weatherUnit ?? 'F';
  const { data } = useQuery({
    queryKey: ['weather', place?.lat, place?.lon, unit],
    queryFn: () => fetchWeather(place!, unit),
    enabled: !!place,
    staleTime: 15 * 60_000,
    refetchInterval: 30 * 60_000,
    retry: 1,
  });
  if (!place || !data) return null;
  const c = conditions(data.code, data.day);
  return (
    <span className="weather" title={`${c.label} in ${place.name}. Weather by Open-Meteo.com`}>
      <Icon name={c.icon} size={15} />
      <span className="weather-now">{Math.round(data.temp)}°</span>
      <span className="weather-hl">
        H {Math.round(data.high)}° · L {Math.round(data.low)}°
      </span>
    </span>
  );
}

/** Today's daily note, edited right here. */
function DailyNote({ body, date }: { body: string; date: string }) {
  const act = useAct();
  return (
    <section className="section panel">
      <h2 className="h2 panel-head" style={{ marginBottom: 10 }}>
        Daily note
        <span className="grow" />
        <Link to={`/daily/${date}`} className="panel-act" aria-label="Open daily note full screen" title="Open full screen">
          <Icon name="expand" size={15} />
        </Link>
      </h2>
      <NoteEditor
        value={body}
        onSave={(b) => act({ path: `/api/daily/${date}`, method: 'PUT', body: { body: b } })}
        foldKey={`daily:${date}`}
        placeholder="Write about the day"
        minHeight={110}
      />
    </section>
  );
}


