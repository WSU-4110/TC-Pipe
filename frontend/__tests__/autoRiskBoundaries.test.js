// Boundary tests for autoRisk(): the thresholds are "7 days or fewer with 2+ open milestones" (High)
// and "14 days or fewer with 1+ open milestone" (Medium). Each test sits exactly on or just past an edge.
import { autoRisk, daysToClose } from '../src/assets/transactionUtils.js';

const DAY = 24 * 60 * 60 * 1000;
const MILESTONES = [
    'earnestMoneyReceived', 'inspectionComplete', 'appraisalReceived',
    'titleClear', 'insuranceConfirmed', 'clearToCloseConfirmed'
];

// A deal closing `days` days from the fixed "now", with `open` milestones still not done.
function deal(days, open) {
    const d = { closingDate: new Date(Date.now() + days * DAY).toISOString() };
    MILESTONES.forEach((m, i) => { d[m] = i >= open; });
    return d;
}

describe('autoRisk boundaries', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    });
    afterEach(() => jest.useRealTimers());

    test('exactly 7 days and 2 open milestones is High', () => {
        expect(autoRisk(deal(7, 2))).toBe('High');
    });

    test('8 days and 2 open milestones drops to Medium', () => {
        expect(autoRisk(deal(8, 2))).toBe('Medium');
    });

    test('7 days but only 1 open milestone is Medium, not High', () => {
        expect(autoRisk(deal(7, 1))).toBe('Medium');
    });

    test('exactly 14 days and 1 open milestone is Medium', () => {
        expect(autoRisk(deal(14, 1))).toBe('Medium');
    });

    test('15 days and 1 open milestone is Low', () => {
        expect(autoRisk(deal(15, 1))).toBe('Low');
    });

    test('14 days with every milestone done is Low', () => {
        expect(autoRisk(deal(14, 0))).toBe('Low');
    });

    test('a closing date in the past with 2 open milestones is still High', () => {
        expect(autoRisk(deal(-3, 2))).toBe('High');
    });

    test('no closing date is never High or Medium, even with every milestone open', () => {
        expect(autoRisk({ ...deal(7, 6), closingDate: undefined })).toBe('Low');
        expect(autoRisk({ ...deal(7, 6), closingDate: '' })).toBe('Low');
    });
});

describe('daysToClose boundaries', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    });
    afterEach(() => jest.useRealTimers());

    test('exactly 24 hours away is 1 day; one millisecond more rounds up to 2', () => {
        expect(daysToClose(new Date(Date.now() + DAY).toISOString())).toBe(1);
        expect(daysToClose(new Date(Date.now() + DAY + 1).toISOString())).toBe(2);
    });

    test('right now is 0 days', () => {
        expect(daysToClose(new Date(Date.now()).toISOString())).toBe(0);
    });
});
