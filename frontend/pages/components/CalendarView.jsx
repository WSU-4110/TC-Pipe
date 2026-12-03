import { useState, useMemo } from 'react';
import { Calendar, dateFnsLocalizer } from 'react-big-calendar';
import { format, parse, startOfWeek, getDay } from 'date-fns';
import { enUS } from 'date-fns/locale';

// react-big-calendar ships with its own CSS for layout/positioning.
// We import it here, then override the colors in calendar.css to match our dark theme.
import 'react-big-calendar/lib/css/react-big-calendar.css';

// ─── LOCALIZER SETUP ───────────────────────────────────────────────────────
// react-big-calendar doesn't know how to format or parse dates on its own.
// It needs a "localizer" — an adapter that connects it to a date library.
// dateFnsLocalizer() wraps four date-fns functions into the shape RBC expects:
//   format    — turns a Date into a display string ("Jan 15")
//   parse     — turns a string back into a Date (used internally)
//   startOfWeek — which day a week begins on (0 = Sunday, 1 = Monday)
//   getDay    — returns the day of the week index (0–6) for a given Date
const locales = { 'en-US': enUS };

const localizer = dateFnsLocalizer({
    format,
    parse,
    startOfWeek: (date) => startOfWeek(date, { weekStartsOn: 0 }),
    getDay,
    locales,
});

// ─── COLOR MAP ─────────────────────────────────────────────────────────────
// Each deadline type gets a distinct color. We use these same values in both
// the event styling and the legend so they always stay in sync.
const TYPE_COLORS = {
    'Closing':     '#22c55e', // green  — the finish line
    'EMD':         '#f59e0b', // amber  — money movement, pay attention
    'Inspection':  '#3b82f6', // blue   — inspection period
    'Appraisal':   '#a855f7', // purple — appraisal deadline
    'Financing':   '#6366f1', // indigo — financing contingency
    'Next Action': '#f97316', // orange — your personal to-do
};

// ─── DATA TRANSFORM ────────────────────────────────────────────────────────
// react-big-calendar expects events shaped like:
//   { title: string, start: Date, end: Date, allDay?: boolean }
//
// Our `deadlines` array (computed by dashboardHelpers.compute()) looks like:
//   { date: Date|string, type: string, days: number, done: boolean, deal: {...} }
//
// So we map one shape to the other. A few things to note:
//   - We pass start === end because deadlines are single-day, not ranged events
//   - allDay: true means RBC shows them in the all-day strip, not on the time grid
//   - The 'T12:00:00' trick: if `date` is a bare string like '2024-01-15', calling
//     new Date('2024-01-15') gives midnight UTC — which in US Eastern time is
//     the previous day. Appending noon local time avoids that off-by-one shift.
function deadlinesToEvents(deadlines, deals) {
    const events = deadlines.map(d => {
        const date = d.date instanceof Date
            ? d.date
            : new Date(String(d.date) + 'T12:00:00');
        return {
            title: `${d.type}: ${d.deal.address || d.deal.id}`,
            start: date,
            end: date,
            allDay: true,
            type: d.type,
            deal: d.deal,
            done: d.done,
        };
    });

    // Add closing dates from deals (these aren't in the deadlines array)
    deals.forEach(deal => {
        if (deal.closeDate) {
            const date = deal.closeDate instanceof Date
                ? deal.closeDate
                : new Date(String(deal.closeDate) + 'T12:00:00');
            events.push({
                title: `Closing: ${deal.address || deal.id}`,
                start: date,
                end: date,
                allDay: true,
                type: 'Closing',
                deal,
                done: false,
            });
        }
    });

    return events;
}

// ─── COMPONENT ─────────────────────────────────────────────────────────────
export default function CalendarView({ deals, deadlines }) {
    // `view` controls which layout RBC is in: 'month' | 'week' | 'day'
    // `date` is the "currently visible" date — RBC uses it to know which
    //  month/week/day to render. When the user clicks Next/Prev, onNavigate fires
    //  and we update this state, which re-renders with the new date in view.
    const [view, setView] = useState('month');
    const [date, setDate] = useState(new Date());

    // useMemo: only re-run deadlinesToEvents() when the deadlines array changes,
    // not on every view/date state change. Without this, every click would
    // redundantly re-transform the entire dataset.
    const events = useMemo(() => deadlinesToEvents(deadlines, deals), [deadlines, deals]);

    // eventPropGetter: RBC calls this once per visible event to get extra styling.
    // We return a { style } object. This is how we color each event differently
    // based on its type, without having to fork the RBC source.
    const eventStyleGetter = (event) => {
        const color = TYPE_COLORS[event.type] || '#7a95b2';
        return {
            style: {
                backgroundColor: color + '22',      // 22 = ~13% opacity in hex
                borderLeft: `3px solid ${color}`,
                borderTop: 'none',
                borderRight: 'none',
                borderBottom: 'none',
                color: '#e2eaf4',
                borderRadius: '3px',
                fontSize: '11px',
                padding: '2px 5px',
                // Visually dim deadlines whose milestone is already checked off
                opacity: event.done ? 0.4 : 1,
            }
        };
    };

    return (
        <section className="panel" aria-labelledby="calTitle">
            {/* Header row: title on the left, color legend on the right */}
            <div className="cal-panel-head">
                <div>
                    <h2 id="calTitle">Calendar</h2>
                    <p className="sub">All deadlines and closings from your active deals.</p>
                </div>
                <div className="cal-legend">
                    {Object.entries(TYPE_COLORS).map(([type, color]) => (
                        <span key={type} className="cal-legend-item">
                            <span className="cal-dot" style={{ background: color }} />
                            {type}
                        </span>
                    ))}
                </div>
            </div>

            <div className="calendar-wrap">
                {/*
                  The <Calendar> component is the whole thing.
                  Key props:
                    localizer   — the date-fns adapter we set up above
                    events      — our transformed deadlines array
                    view/onView — controlled state for which view is active
                    date/onNavigate — controlled state for which date is in view
                    views       — which tabs to show in the toolbar
                    eventPropGetter — our custom color function
                    popup       — when month cells have too many events, show
                                  a "+N more" link that opens a small popup
                                  instead of silently hiding events
                */}
                <Calendar
                    localizer={localizer}
                    events={events}
                    view={view}
                    date={date}
                    onView={setView}
                    onNavigate={setDate}
                    views={['month', 'week', 'day']}
                    eventPropGetter={eventStyleGetter}
                    style={{ height: 600 }}
                    popup
                />
            </div>
        </section>
    );
}