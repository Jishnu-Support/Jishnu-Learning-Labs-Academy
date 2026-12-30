import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { listCalendarEvents } from './calendar.service.js';

export const calendarRouter = Router();

function formatIcsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

calendarRouter.get('/events', authenticate, async (req, res, next) => {
  try {
    const from = typeof req.query.from === 'string' && !Number.isNaN(Date.parse(req.query.from)) ? new Date(req.query.from) : undefined;
    const to = typeof req.query.to === 'string' && !Number.isNaN(Date.parse(req.query.to)) ? new Date(req.query.to) : undefined;
    const events = await listCalendarEvents(req.auth!, { from, to });
    res.json({ data: { events } });
  } catch (error) {
    next(error);
  }
});

calendarRouter.get('/export.ics', authenticate, async (req, res, next) => {
  try {
    const events = await listCalendarEvents(req.auth!);
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Jishnu Learning Labs//Portal Calendar//EN',
      'CALSCALE:GREGORIAN',
    ];
    for (const ev of events) {
      const start = formatIcsDate(ev.startAt);
      const end = ev.endAt ? formatIcsDate(ev.endAt) : formatIcsDate(new Date(new Date(ev.startAt).getTime() + 30 * 60_000).toISOString());
      lines.push(
        'BEGIN:VEVENT',
        `UID:${ev.id}@jishnu.local`,
        `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${escapeIcs(ev.title)}`,
        `DESCRIPTION:${escapeIcs(`${ev.subtitle}${ev.courseTitle ? ` (${ev.courseTitle})` : ''}`)}`,
        ...(ev.venue ? [`LOCATION:${escapeIcs(ev.venue)}`] : []),
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="jll-calendar.ics"');
    res.send(lines.join('\r\n'));
  } catch (error) {
    next(error);
  }
});
