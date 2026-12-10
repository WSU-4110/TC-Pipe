import { toLocalNoon, deadlinesToEvents } from '../src/assets/calendarEvents.js';

describe('toLocalNoon', () => {
    test('puts a date-only string on the same calendar day at noon', () => {
        const d = toLocalNoon('2026-12-09');
        expect(d.getFullYear()).toBe(2026);
        expect(d.getMonth()).toBe(11);
        expect(d.getDate()).toBe(9);
        expect(d.getHours()).toBe(12);
    });

    test('does not shift the first of a month back into the previous month', () => {
        const d = toLocalNoon('2026-01-01');
        expect(d.getMonth()).toBe(0);
        expect(d.getDate()).toBe(1);
    });

    test('returns a Date it is given unchanged', () => {
        const original = new Date(2026, 5, 15, 9, 30);
        expect(toLocalNoon(original)).toBe(original);
    });

    test('returns null for missing values', () => {
        expect(toLocalNoon(null)).toBeNull();
        expect(toLocalNoon(undefined)).toBeNull();
        expect(toLocalNoon('')).toBeNull();
    });

    test('returns null for text that is not a date', () => {
        expect(toLocalNoon('not a date')).toBeNull();
    });

    test('returns null for an invalid Date object', () => {
        expect(toLocalNoon(new Date('nope'))).toBeNull();
    });
});

describe('deadlinesToEvents', () => {
    const deal = { id: 7, address: '123 Main St', closeDate: '2026-12-30' };

    test('returns an empty list when there is nothing to show', () => {
        expect(deadlinesToEvents([], [])).toEqual([]);
        expect(deadlinesToEvents()).toEqual([]);
    });

    test('turns a deadline into an all-day event on one day', () => {
        const events = deadlinesToEvents(
            [{ type: 'Inspection', date: '2026-12-12', deal, done: false }],
            []
        );
        expect(events).toHaveLength(1);
        expect(events[0].title).toBe('Inspection: 123 Main St');
        expect(events[0].allDay).toBe(true);
        expect(events[0].start).toBe(events[0].end);
        expect(events[0].type).toBe('Inspection');
        expect(events[0].deal).toBe(deal);
        expect(events[0].done).toBe(false);
    });

    test('keeps the done flag so finished deadlines can be dimmed', () => {
        const events = deadlinesToEvents(
            [{ type: 'EMD', date: '2026-12-10', deal, done: true }],
            []
        );
        expect(events[0].done).toBe(true);
    });

    test('falls back to the deal id when the deal has no address', () => {
        const noAddress = { id: 42, closeDate: null };
        const events = deadlinesToEvents(
            [{ type: 'Appraisal', date: '2026-12-15', deal: noAddress, done: false }],
            []
        );
        expect(events[0].title).toBe('Appraisal: 42');
    });

    test('skips a deadline whose date cannot be read', () => {
        const events = deadlinesToEvents(
            [
                { type: 'Financing', date: 'garbage', deal, done: false },
                { type: 'Financing', date: null, deal, done: false },
            ],
            []
        );
        expect(events).toEqual([]);
    });

    test('adds a Closing event for each deal that has a close date', () => {
        const events = deadlinesToEvents([], [deal]);
        expect(events).toHaveLength(1);
        expect(events[0].title).toBe('Closing: 123 Main St');
        expect(events[0].type).toBe('Closing');
        expect(events[0].done).toBe(false);
        expect(events[0].start.getDate()).toBe(30);
    });

    test('does not add a Closing event for a deal without a close date', () => {
        const events = deadlinesToEvents([], [{ id: 1, address: 'No Date Ln', closeDate: null }]);
        expect(events).toEqual([]);
    });

    test('lists deadlines first, then closings', () => {
        const events = deadlinesToEvents(
            [{ type: 'EMD', date: '2026-12-10', deal, done: false }],
            [deal]
        );
        expect(events.map(e => e.type)).toEqual(['EMD', 'Closing']);
    });
});