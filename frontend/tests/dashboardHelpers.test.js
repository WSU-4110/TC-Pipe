import { jest } from '@jest/globals';

import {
    relative,
    cmpNullLast,
    analyze,
    compute,
    attentionItems,
    lastMonths
} from '../pages/scripts/dashboardHelpers.js';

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

describe('Additional dashboard edge case tests', () => {
    test('handles a missing closing date', () => {
        const result = analyze({
            fileID: 10,
            address: '100 Main Street'
        });

        expect(result.closeDate).toBeNull();
        expect(result.closeDays).toBeNull();
        expect(result.risk).toBe('Medium');
        expect(result.issues).toContain('No closing date');
    });

    test('handles an invalid closing date', () => {
        const result = analyze({
            address: '200 Main Street',
            closingDate: '2026-02-30'
        });

        expect(result.closeDate).toBeNull();
        expect(result.issues).toContain(
            'Closing date looks invalid ("2026-02-30")'
        );
    });

    test('recognizes completed milestones', () => {
        const result = analyze({
            closingDate: '2026-12-20',
            earnestMoneyReceived: true,
            inspectionComplete: 1,
            appraisalReceived: '1',
            titleClear: 'true',
            insuranceConfirmed: true,
            clearToCloseConfirmed: true
        });

        expect(result.doneCount).toBe(6);
        expect(result.openMilestones).toEqual([]);
        expect(result.risk).toBe('Low');
    });

    test('respects a manual risk override', () => {
        const result = analyze({
            closingDate: '2026-12-03',
            riskLevel: ' low '
        });

        expect(result.risk).toBe('Low');
        expect(result.riskManual).toBe(true);
    });

    test('ignores an invalid manual risk level', () => {
        const result = analyze({
            closingDate: '2026-12-03',
            riskLevel: 'Unknown'
        });

        expect(result.risk).toBe('High');
        expect(result.riskManual).toBe(false);
    });

    test('excludes completed deadlines from overdue items', () => {
        const result = analyze({
            closingDate: '2026-12-20',
            EMDdueDate: '2026-11-25',
            earnestMoneyReceived: true
        });

        expect(result.deadlines).toHaveLength(1);
        expect(result.deadlines[0].done).toBe(true);
        expect(result.overdue).toHaveLength(0);
    });

    test('detects an incomplete overdue deadline', () => {
        const result = analyze({
            closingDate: '2026-12-20',
            inspectionDeadline: '2026-11-28',
            inspectionComplete: false
        });

        expect(result.overdue).toHaveLength(1);
        expect(result.overdue[0].type).toBe('Inspection');
        expect(result.overdue[0].days).toBe(-3);
        expect(result.risk).toBe('Medium');
    });

    test('uses listing price when purchase price is missing', () => {
        const result = analyze({
            purchasePrice: '',
            listingPrice: '$350,000'
        });

        expect(result.price).toBe(350000);
    });

    test('handles invalid monetary values', () => {
        const result = analyze({
            purchasePrice: 'invalid',
            listingPrice: null
        });

        expect(result.price).toBe(0);
    });

    test('normalizes transaction stages', () => {
        const result = compute([
            { fileID: 1, stage: ' ACTIVE ' },
            { fileID: 2, stage: ' CLOSED ' },
            { fileID: 3, stage: ' TERMINATED ' }
        ]);

        expect(result.deals).toHaveLength(1);
        expect(result.closedDeals).toHaveLength(1);
        expect(result.deals[0].stage).toBe('active');
        expect(result.closedDeals[0].stage).toBe('closed');
    });

    test('sorts overdue closings by urgency', () => {
        const first = analyze({
            fileID: 1,
            closingDate: '2026-11-29'
        });

        const second = analyze({
            fileID: 2,
            closingDate: '2026-11-20'
        });

        const result = attentionItems([first, second]);

        expect(result).toHaveLength(2);
        expect(result[0].deal.id).toBe('2');
        expect(result[1].deal.id).toBe('1');
    });

    test('generates months across calendar years', () => {
        jest.setSystemTime(new Date(2027, 0, 15, 12));

        const result = lastMonths(3);

        expect(result).toHaveLength(3);
        expect(result[0]).toMatchObject({ y: 2026, m: 10 });
        expect(result[1]).toMatchObject({ y: 2026, m: 11 });
        expect(result[2]).toMatchObject({ y: 2027, m: 0 });
    });
});