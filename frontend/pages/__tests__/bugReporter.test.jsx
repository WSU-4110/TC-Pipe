// Tests for pages/scripts/bugReporter.js and pages/components/ErrorBoundary.jsx
import { render, screen } from '@testing-library/react';
import {
    addBreadcrumb, getBreadcrumbs, buildReport, submitUserReport, reportError, resetBugReporter,
    MAX_BREADCRUMBS, MAX_AUTO_PER_SESSION,
} from '../scripts/bugReporter.js';
import ErrorBoundary from '../components/ErrorBoundary.jsx';

jest.mock('../scripts/apiUrl.js', () => ({ API_URL: 'http://api.test' }));

const reply = (status, data) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(data) });

beforeEach(() => {
    resetBugReporter();
    localStorage.clear();
});

describe('breadcrumbs', () => {
    test('keeps only the most recent actions', () => {
        for (let i = 0; i < MAX_BREADCRUMBS + 5; i++) addBreadcrumb('step ' + i);
        const crumbs = getBreadcrumbs();
        expect(crumbs).toHaveLength(MAX_BREADCRUMBS);
        expect(crumbs[crumbs.length - 1].what).toBe('step ' + (MAX_BREADCRUMBS + 4));
    });
});

describe('buildReport', () => {
    test('contains the error, page, browser and recent activity but no tokens', () => {
        localStorage.setItem('token', 'eyJsecret.token.value');
        addBreadcrumb('GET /transactions -> 200');
        const r = buildReport(new TypeError('x is undefined'));
        expect(r).toMatchObject({ source: 'auto-client', errorName: 'TypeError', errorMessage: 'x is undefined' });
        expect(r.context.recent[0].what).toBe('GET /transactions -> 200');
        expect(JSON.stringify(r)).not.toContain('eyJsecret');
    });
    test('accepts a plain string', () => {
        expect(buildReport('just text').errorMessage).toBe('just text');
    });
});

describe('submitUserReport', () => {
    const form = { category: 'save', page: 'settings', description: 'Does nothing', email: 'a@b.co', clientTime: 'now' };

    test('posts to /bug-reports with the login token and returns the reference', async () => {
        localStorage.setItem('token', 'abc');
        const doFetch = jest.fn(() => reply(201, { reportID: 'BR-20261130-ABCD1234', emailRequested: true }));
        const res = await submitUserReport(form, doFetch);
        expect(res).toEqual({ ok: true, reportID: 'BR-20261130-ABCD1234', emailRequested: true });
        const [url, opts] = doFetch.mock.calls[0];
        expect(url).toBe('http://api.test/bug-reports');
        expect(opts.headers.Authorization).toBe('Bearer abc');
        expect(JSON.parse(opts.body)).toMatchObject({ category: 'save', description: 'Does nothing', pageURL: '/settings' });
    });

    test('retries up to 3 times when the server cannot be reached, then gives up', async () => {
        jest.useFakeTimers();
        try {
            const doFetch = jest.fn(() => Promise.reject(new Error('offline')));
            const p = submitUserReport(form, doFetch);
            await jest.runAllTimersAsync();
            expect(await p).toEqual({ ok: false });
            expect(doFetch).toHaveBeenCalledTimes(3);
        } finally { jest.useRealTimers(); }
    });

    test('succeeds when the second attempt works', async () => {
        jest.useFakeTimers();
        try {
            const doFetch = jest.fn()
                .mockImplementationOnce(() => reply(503, {}))
                .mockImplementationOnce(() => reply(201, { reportID: 'BR-1', emailRequested: false }));
            const p = submitUserReport(form, doFetch);
            await jest.runAllTimersAsync();
            expect((await p).ok).toBe(true);
            expect(doFetch).toHaveBeenCalledTimes(2);
        } finally { jest.useRealTimers(); }
    });

    test('does not retry when the server says the report itself is wrong (400)', async () => {
        const doFetch = jest.fn(() => reply(400, { error: 'Please fill in all required fields' }));
        expect(await submitUserReport(form, doFetch)).toEqual({ ok: false });
        expect(doFetch).toHaveBeenCalledTimes(1);
    });
});

describe('reportError', () => {
    test('sends an automatic report once, and ignores the same error again', async () => {
        const doFetch = jest.fn(() => reply(201, { reportID: 'BR-1' }));
        expect(await reportError(new Error('boom'), {}, doFetch)).toBe(true);
        expect(await reportError(new Error('boom'), {}, doFetch)).toBe(false);
        expect(doFetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse(doFetch.mock.calls[0][1].body).source).toBe('auto-client');
    });

    test('stops after the per-session limit', async () => {
        const doFetch = jest.fn(() => reply(201, { reportID: 'BR-1' }));
        for (let i = 0; i < MAX_AUTO_PER_SESSION + 3; i++) await reportError(new Error('different ' + i), {}, doFetch);
        expect(doFetch).toHaveBeenCalledTimes(MAX_AUTO_PER_SESSION);
    });

    test('never throws even when the report cannot be sent', async () => {
        jest.useFakeTimers();
        try {
            const p = reportError(new Error('x'), {}, () => Promise.reject(new Error('offline')));
            await jest.runAllTimersAsync();
            await expect(p).resolves.toBe(true);
        } finally { jest.useRealTimers(); }
    });
});

describe('ErrorBoundary', () => {
    function Bomb() { throw new Error('render crash'); }

    test('shows a friendly message instead of a blank page', () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        window.fetch = jest.fn(() => reply(201, { reportID: 'BR-1' }));
        render(<ErrorBoundary><Bomb /></ErrorBoundary>);
        expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
        spy.mockRestore();
    });

    test('sends an automatic report about the crash', async () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const f = jest.fn(() => reply(201, { reportID: 'BR-1' }));
        window.fetch = f;
        render(<ErrorBoundary><Bomb /></ErrorBoundary>);
        await Promise.resolve();
        expect(f).toHaveBeenCalled();
        expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ source: 'auto-client', errorMessage: 'render crash' });
        spy.mockRestore();
    });

    test('renders children normally when nothing is wrong', () => {
        render(<ErrorBoundary><p>all good</p></ErrorBoundary>);
        expect(screen.getByText('all good')).toBeInTheDocument();
    });
});
