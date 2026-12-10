// Pure helpers that turn deals and deadlines into react-big-calendar events.
// Kept out of CalendarView.jsx so they can be unit tested without loading the calendar library.

// "2026-12-09" -> a Date at noon, local time.
// A date-only string is read as UTC midnight, which is the previous evening in US time zones
// and would put the event on the wrong day. Noon is far enough from midnight to be safe.
// Returns null when the value is missing or cannot be parsed.
export function toLocalNoon(value) {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    const date = new Date(String(value) + 'T12:00:00');
    return Number.isNaN(date.getTime()) ? null : date;
}

// Builds one all-day event per deadline, plus one "Closing" event per deal that has a closeDate.
// Closing dates are properties of the deal, not entries in the deadlines list, so they are added here.
export function deadlinesToEvents(deadlines = [], deals = []) {
    const events = [];

    deadlines.forEach(d => {
        const date = toLocalNoon(d.date);
        if (!date) return;
        events.push({
            title: `${d.type}: ${d.deal.address || d.deal.id}`,
            start: date,
            end: date,
            allDay: true,
            type: d.type,
            deal: d.deal,
            done: d.done,
        });
    });

    deals.forEach(deal => {
        const date = toLocalNoon(deal.closeDate);
        if (!date) return;
        events.push({
            title: `Closing: ${deal.address || deal.id}`,
            start: date,
            end: date,
            allDay: true,
            type: 'Closing',
            deal,
            done: false,
        });
    });

    return events;
}