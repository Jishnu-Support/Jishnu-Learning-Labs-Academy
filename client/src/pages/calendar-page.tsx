import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, apiBlob, ApiError, downloadBlob } from '../lib/api';
import { roleHomeRoute } from '../lib/auth-routes';

export type CalendarEvent = {
  id: string;
  kind: 'SESSION' | 'ASSESSMENT' | 'ASSIGNMENT' | 'INTERVIEW' | 'PAYMENT';
  title: string;
  subtitle: string;
  startAt: string;
  endAt: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  deliveryMode?: string | null;
  venue?: string | null;
  link: string;
};

const kindLabels: Record<CalendarEvent['kind'], string> = {
  SESSION: 'Session',
  ASSESSMENT: 'Assessment',
  ASSIGNMENT: 'Assignment',
  INTERVIEW: 'Interview',
  PAYMENT: 'Fee Due',
};

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function CalendarPage() {
  const { user } = useAuth();
  const role = user?.role ?? 'STUDENT';
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()));
  const [kindFilter, setKindFilter] = useState<'ALL' | CalendarEvent['kind']>('ALL');

  const query = useQuery({
    queryKey: ['portal-calendar-events', role, cursor.getFullYear(), cursor.getMonth()],
    queryFn: () => {
      const from = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      from.setDate(from.getDate() - 7);
      const to = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 7);
      return api<{ events: CalendarEvent[] }>(
        `/calendar/events?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
      );
    },
  });

  const events = useMemo(() => {
    const raw = query.data?.events ?? [];
    return kindFilter === 'ALL' ? raw : raw.filter((e) => e.kind === kindFilter);
  }, [query.data, kindFilter]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const key = dayKey(new Date(ev.startAt));
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [events]);

  const calendarCells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ date: Date; key: string; inMonth: boolean }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      const d = new Date(year, month, i - firstWeekday + 1);
      cells.push({ date: d, key: dayKey(d), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({ date: d, key: dayKey(d), inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const d = new Date(year, month, daysInMonth + (cells.length - firstWeekday - daysInMonth) + 1);
      cells.push({ date: d, key: dayKey(d), inMonth: false });
    }
    return cells;
  }, [cursor]);

  const selectedEvents = eventsByDay.get(selectedDay) ?? [];
  const todayKey = dayKey(new Date());
  const monthLabel = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content">
        <PageHeader
          title="Calendar & Schedule"
          backTo={roleHomeRoute(role)}
          breadcrumbs={['Workspace', 'Calendar']}
        />

        <div className="card calendar-toolbar">
          <div className="calendar-month-nav">
            <Button
              variant="secondary"
              aria-label="Previous month"
              onClick={() => setCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <h2>{monthLabel}</h2>
            <Button
              variant="secondary"
              aria-label="Next month"
              onClick={() => setCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const now = new Date();
                setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                setSelectedDay(dayKey(now));
              }}
            >
              Today
            </Button>
          </div>
          <div className="row-actions">
            <label className="field">
              <span>Filter</span>
              <select
                className="input"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'ALL' | CalendarEvent['kind'])}
              >
                <option value="ALL">All events</option>
                <option value="SESSION">Sessions</option>
                <option value="ASSESSMENT">Assessments</option>
                <option value="ASSIGNMENT">Assignments</option>
                <option value="INTERVIEW">Mock Interviews</option>
                {role === 'STUDENT' && <option value="PAYMENT">Fee Due Dates</option>}
              </select>
            </label>
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                const blob = await apiBlob('/calendar/export.ics');
                downloadBlob(blob, 'jll-calendar.ics');
              }}
            >
              Export .ics
            </Button>
          </div>
        </div>

        {query.error && (
          <p className="notice notice-error" role="alert">
            {query.error instanceof ApiError ? query.error.message : 'Could not load calendar events.'}
          </p>
        )}

        <div className="calendar-layout">
          <div className="card calendar-grid-card">
            <div className="calendar-weekdays" aria-hidden="true">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="calendar-grid">
              {calendarCells.map((cell) => {
                const dayEvents = eventsByDay.get(cell.key) ?? [];
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDay(cell.key)}
                    className={`calendar-cell${cell.inMonth ? '' : ' muted-cell'}${cell.key === selectedDay ? ' selected' : ''}${cell.key === todayKey ? ' today' : ''}`}
                  >
                    <span className="calendar-day-num">{cell.date.getDate()}</span>
                    <div className="calendar-cell-dots">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <span key={ev.id} className={`calendar-pill kind-${ev.kind.toLowerCase()}`}>
                          {ev.title}
                        </span>
                      ))}
                      {dayEvents.length > 3 && <small>+{dayEvents.length - 3} more</small>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <aside className="card calendar-agenda-card">
            <h3>
              <CalendarIcon size={16} aria-hidden="true" />{' '}
              {new Date(`${selectedDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
            </h3>
            {selectedEvents.length === 0 ? (
              <p className="muted">No scheduled events on this day.</p>
            ) : (
              <ul className="calendar-agenda-list">
                {selectedEvents.map((ev) => (
                  <li key={ev.id} className="calendar-agenda-item">
                    <span className={`status-pill kind-${ev.kind.toLowerCase()}`}>{kindLabels[ev.kind]}</span>
                    <strong>{ev.title}</strong>
                    <p className="muted">
                      {new Date(ev.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {ev.subtitle}
                    </p>
                    {ev.courseCode && <small className="muted">{ev.courseCode} · {ev.courseTitle}</small>}
                    <div>
                      <Link className="text-link" to={ev.link}>Open →</Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </section>
    </div>
  );
}
