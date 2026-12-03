// bugReporter.js - tells the team about bugs, automatically and from the Help form.
//
//   initBugReporter()     call once at start-up (main.jsx). Catches uncaught errors, unhandled promise
//                         rejections and failed network calls, and keeps a short list of recent activity.
//   reportError(err, x)   send an automatic report by hand (used by ErrorBoundary).
//   submitUserReport(f)   the Help page form. Retries up to 3 times and resolves { ok, reportID, emailRequested }.
//
// Reports go to POST /bug-reports (Backend/bugReports.js), which saves them and emails the team.
// Never put form contents, passwords or tokens in a report: only what is listed in buildReport().

import { API_URL } from './apiUrl.js';

export const MAX_BREADCRUMBS = 15;     // recent actions sent along with an error
export const MAX_AUTO_PER_SESSION = 5; // so one broken page cannot send hundreds of reports
export const ATTEMPTS = 3;             // the use case says retry up to three times
export const TIMEOUT_MS = 5000;        // ... when the report is not confirmed within 5 seconds

const REPORT_URL = API_URL + '/bug-reports';
const breadcrumbs = [];
const alreadySent = new Set();
let autoSent = 0;
let started = false;

export function addBreadcrumb(what) {
    breadcrumbs.push({ at: new Date().toISOString(), what: String(what).slice(0, 120) });
    if (breadcrumbs.length > MAX_BREADCRUMBS) breadcrumbs.shift();
}

export function getBreadcrumbs() { return breadcrumbs.slice(); }

// For tests: forget everything
export function resetBugReporter() {
    breadcrumbs.length = 0;
    alreadySent.clear();
    autoSent = 0;
}

const currentPage = () => (typeof window === 'undefined' ? '' : window.location.pathname + window.location.hash);

export function buildReport(error, extra = {}) {
    const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : (error && error.message) || 'Unknown error');
    return {
        source: 'auto-client',
        errorName: err.name,
        errorMessage: err.message,
        stack: err.stack || '',
        pageURL: currentPage(),
        userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
        context: { recent: getBreadcrumbs(), ...extra }
    };
}

function authHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    try {
        const token = localStorage.getItem('token');
        if (token) headers.Authorization = `Bearer ${token}`;
    } catch { /* storage blocked: send without login */ }
    return headers;
}

// One try, gives up after TIMEOUT_MS
async function postOnce(body, doFetch) {
    const controller = typeof AbortController === 'undefined' ? null : new AbortController();
    const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
    try {
        const res = await doFetch(REPORT_URL, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body), signal: controller && controller.signal });
        let data = null;
        try { data = await res.json(); } catch { /* not JSON */ }
        return { ok: res.ok, status: res.status, data };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function postWithRetry(body, doFetch, attempts = ATTEMPTS, wait = ms => new Promise(r => setTimeout(r, ms))) {
    for (let i = 1; i <= attempts; i++) {
        try {
            const r = await postOnce(body, doFetch);
            if (r.ok) return r;
            if (r.status >= 400 && r.status < 500) return r; // our mistake or rate limit: retrying will not help
        } catch { /* network error or timeout: try again */ }
        if (i < attempts) await wait(300 * i);
    }
    return { ok: false, status: 0, data: null };
}

// ---------- the Help page form ----------
export async function submitUserReport(form, doFetch = (...a) => window.fetch(...a)) {
    const body = {
        category: form.category,
        description: form.description,
        email: form.email,
        pageURL: form.page ? '/' + form.page : currentPage(),
        userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
        context: { openedFrom: currentPage(), clientTime: form.clientTime, recent: getBreadcrumbs() }
    };
    const r = await postWithRetry(body, doFetch);
    if (!r.ok || !r.data || !r.data.reportID) return { ok: false };
    return { ok: true, reportID: r.data.reportID, emailRequested: !!r.data.emailRequested };
}

// ---------- automatic reports ----------
// Returns true when a report was sent, false when skipped (repeat or session limit)
export async function reportError(error, extra = {}, doFetch = (...a) => window.fetch(...a)) {
    const report = buildReport(error, extra);
    const key = report.errorName + '|' + report.errorMessage + '|' + report.pageURL;
    if (alreadySent.has(key) || autoSent >= MAX_AUTO_PER_SESSION) return false;
    alreadySent.add(key);
    autoSent++;
    try {
        await postWithRetry(report, doFetch, 2);
    } catch { /* reporting must never cause another error */ }
    return true;
}

export function initBugReporter() {
    if (started || typeof window === 'undefined') return;
    started = true;

    window.addEventListener('error', (event) => {
        if (!event.error && !event.message) return; // broken image or script tag, not a code error
        reportError(event.error || event.message);
    });

    window.addEventListener('unhandledrejection', (event) => {
        const reason = event.reason;
        reportError(reason instanceof Error ? reason : new Error('Unhandled promise rejection: ' + (reason && reason.message || String(reason))));
    });

    window.addEventListener('popstate', () => addBreadcrumb('went to ' + currentPage()));
    addBreadcrumb('opened ' + currentPage());

    // Watch every fetch: keep a note of each call, and report when the server cannot be reached.
    // (A 500 answer is already recorded by the server itself, so it is only noted here.)
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.includes('/bug-reports')) return realFetch(input, init);
        const method = (init && init.method) || (input && input.method) || 'GET';
        let path = url;
        try { path = new URL(url, window.location.href).pathname; } catch { /* keep raw */ }
        try {
            const res = await realFetch(input, init);
            addBreadcrumb(`${method} ${path} -> ${res.status}`);
            return res;
        } catch (err) {
            addBreadcrumb(`${method} ${path} -> network error`);
            if (!(err && err.name === 'AbortError')) reportError(new Error(`Network error calling ${method} ${path}: ${err && err.message}`));
            throw err;
        }
    };
}
