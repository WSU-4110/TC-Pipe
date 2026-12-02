import { jest } from '@jest/globals';

import {
    relative,
    cmpNullLast,
    analyze,
    compute,
    attentionItems,
    lastMonths
} from '../Pages/scripts/dashboardHelpers.js';

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 1, 12));
});

afterEach(() => {
    jest.useRealTimers();
});

test('relative returns correct deadline descriptions', () => {
    expect(relative(0)).toBe('Today');
    expect(relative(1)).toBe('Tomorrow');
    expect(relative(-1)).toBe('Yesterday');
    expect(relative(5)).toBe('In 5 days');
    expect(relative(-3)).toBe('3 days ago');
    expect(relative(null)).toBe('—');
});

test('cmpNullLast sorts numbers and null values', () => {
    expect(cmpNullLast(2, 5)).toBe(-3);
    expect(cmpNullLast(5, 2)).toBe(3);
    expect(cmpNullLast(null, 5)).toBe(1);
    expect(cmpNullLast(5, null)).toBe(-1);
    expect(cmpNullLast(null, null)).toBe(0);
});

test('analyze calculates transaction risk correctly', () => {
    const result = analyze({
        fileID: 1,
        address: '123 Main Street',
        closingDate: '2026-12-03',
        purchasePrice: '$250,000'
    });

    expect(result.id).toBe('1');
    expect(result.risk).toBe('High');
    expect(result.closeDays).toBe(2);
    expect(result.price).toBe(250000);
    expect(result.openMilestones.length).toBe(6);
    expect(analyze({}).risk).toBe('Medium');
});

test('compute separates active and closed deals', () => {
    const result = compute([
        { fileID: 1, stage: 'active' },
        { fileID: 2, stage: 'closed' },
        { fileID: 3, stage: 'terminated' }
    ]);

    expect(result.deals.length).toBe(1);
    expect(result.closedDeals.length).toBe(1);
    expect(result.deals[0].id).toBe('1');
    expect(result.closedDeals[0].id).toBe('2');
    expect(compute([]).deals).toEqual([]);
});

test('attentionItems prioritizes urgent deals', () => {
    const deal = analyze({
        fileID: 1,
        closingDate: '2026-11-29',
        EMDdueDate: '2026-11-26',
        blocker: 'Missing documents'
    });

    const result = attentionItems([deal]);

    expect(result.length).toBe(3);
    expect(result[0].tag).toBe('Overdue');
    expect(result[1].tag).toBe('Past due');
    expect(result[2].tag).toBe('Blocked');
    expect(attentionItems([])).toEqual([]);
});

test('lastMonths generates months in correct order', () => {
    const result = lastMonths(3);

    expect(result.length).toBe(3);
    expect(result[0].m).toBe(9);
    expect(result[1].m).toBe(10);
    expect(result[2].m).toBe(11);
    expect(result[2].y).toBe(2026);
    expect(lastMonths(0)).toEqual([]);
});