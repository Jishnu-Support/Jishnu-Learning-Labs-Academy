import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Calendar } from 'lucide-react';
import { api } from '../lib/api';
import type { CalendarEvent } from '../pages/calendar-page';

export function UpcomingScheduleCard({ calendarHref }: { calendarHref: string }) {
  const query = useQuery({
    queryKey: ['upcoming-schedule-7d'],
    queryFn: () => {
      const from = new Date();
      const to = new Date(Date.now() + 7 * 86_400_000);
      return api<{ events: CalendarEvent[] }>(
        `/calendar/events?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
      );
    },
  });

  const events = (query.data?.events ?? []).slice(0, 4);

  return (
    <section className="card upcoming-schedule-card" aria-label="Upcoming 7-day schedule">
      <div className="upcoming-schedule-header">
        <div>
          <p className="eyebrow">NEXT 7 DAYS</p>
          <h2><Calendar size={18} aria-hidden="true" /> Upcoming Schedule</h2>
        </div>
        <Link className="text-link" to={calendarHref}>Full calendar →</Link>
      </div>
      {query.isLoading ? (
        <p className="muted">Loading schedule…</p>
      ) : events.length === 0 ? (
        <p className="muted">No classes, exams, or deadlines in the next 7 days.</p>
      ) : (
        <ul className="upcoming-schedule-list">
          {events.map((ev) => (
            <li key={ev.id}>
              <div>
                <strong>{ev.title}</strong>
                <span className="muted">
                  {new Date(ev.startAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {ev.subtitle}
                </span>
              </div>
              <Link className="button button-secondary" to={ev.link}>Open</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
