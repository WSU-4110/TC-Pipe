// Tests for Backend/bugReports.js using a fake in-memory database and a fake mailer (no MySQL or SMTP needed)
const express = require('express');
const jwt = require('jsonwebtoken');
const createBugReports = require('../bugReports');
const { scrub, fingerprint, normalize, newReportID } = createBugReports;

const ENV = { JWT_SECRET: 'test-secret', BUG_ADMIN_KEY: 'admin-key-123', BUG_REPORT_TO: 'team@example.com' };

function fakeDb() {
    const rows = [];
    const db = {
        rows,
        failInsert: false,
        query(sql, params, cb) {
            if (typeof params === 'function') { cb = params; params = []; }
            setImmediate(() => {
                if (/^\s*CREATE TABLE/i.test(sql)) return cb(null, {});
                if (/^\s*SELECT reportID FROM bug_reports WHERE fingerprint/i.test(sql)) {
                    const hit = rows.filter(r => r.fingerprint === params[0] && r.source !== 'user').pop();
                    return cb(null, hit ? [{ reportID: hit.reportID }] : []);
                }
                if (/^\s*UPDATE bug_reports SET occurrences/i.test(sql)) {
                    rows.find(r => r.reportID === params[0]).occurrences++;
                    return cb(null, {});
                }
                if (/^\s*INSERT INTO bug_reports/i.test(sql)) {
                    if (db.failInsert) return cb(new Error('db down'));
                    const [reportID, source, userID, category, description, email, pageURL, userAgent, errorName, errorMessage, stack, context, fp] = params;
                    rows.push({ reportID, source, userID, category, description, email, pageURL, userAgent, errorName, errorMessage, stack, context, fingerprint: fp, occurrences: 1 });
                    return cb(null, { insertId: rows.length });
                }
                if (/^\s*SELECT .* FROM bug_reports/i.test(sql)) return cb(null, rows.slice().reverse());
                cb(new Error('unexpected sql: ' + sql));
            });
        }
    };
    return db;
}

async function startServer({ mailer, db = fakeDb(), withRoutes } = {}) {
    const sent = [];
    const theMailer = mailer === undefined ? { send: async m => { sent.push(m); } } : mailer;
    const bugs = createBugReports({ db, mailer: theMailer, env: ENV });
    const app = express();
    app.use(express.json());
    app.use(bugs.serverErrorMiddleware);
    app.use('/bug-reports', bugs.router);
    app.get('/boom', () => { throw new Error('boom happened'); });
    app.get('/fails', (req, res) => res.status(500).json({ error: 'Internal server error (x)' }));
    app.get('/ok', (req, res) => res.json({ ok: true }));
    if (withRoutes) withRoutes(app);
    app.use(bugs.errorHandler);
    const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    return { base, db, sent, server, bugs, close: () => new Promise(r => server.close(r)) };
}
const post = (base, body, headers = {}) =>
    fetch(base + '/bug-reports', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const settle = () => new Promise(r => setTimeout(r, 30));

describe('helpers', () => {
    test('scrub removes JWTs, Bearer tokens and passwords', () => {
        const jwtLike = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySUQiOjF9.abc_DEF-123';
        const out = scrub(`Authorization: Bearer ${jwtLike} and password=hunter2 and {"token":"xyz"} ${jwtLike}`);
        expect(out).not.toMatch(/eyJ|hunter2|xyz/);
        expect(out).toContain('[removed]');
    });
    test('newReportID looks like BR-YYYYMMDD-XXXXXXXX', () => {
        expect(newReportID(new Date(2026, 10, 30))).toMatch(/^BR-20261130-[0-9A-F]{8}$/);
    });
    test('fingerprint ignores numbers so the same bug on different ids matches', () => {
        const a = { source: 'auto-server', errorMessage: 'PUT /transactions/:fileID answered 500', pageURL: '/transactions/12' };
        const b = { ...a, pageURL: '/transactions/98' };
        expect(fingerprint(a)).toBe(fingerprint(b));
        expect(fingerprint(a)).not.toBe(fingerprint({ ...a, errorMessage: 'other' }));
    });
    test('normalize enforces the same rules as the Help form', () => {
        expect(normalize({ category: 'save', description: '' }, 'user').error).toMatch(/required/);
        expect(normalize({ category: 'bad', description: 'x' }, 'user').error).toMatch(/required/);
        expect(normalize({ category: 'save', description: 'x', email: 'nope' }, 'user').error).toMatch(/valid email/);
        expect(normalize({ category: 'save', description: 'x', email: '' }, 'user').report).toBeTruthy();
        expect(normalize({ errorMessage: '' }, 'auto-client').error).toBeTruthy();
    });
    test('normalize limits the size of every field', () => {
        const r = normalize({ category: 'other', description: 'a'.repeat(5000) }, 'user').report;
        expect(r.description).toHaveLength(2000);
    });
});

describe('POST /bug-reports (user report)', () => {
    let s; beforeEach(async () => { s = await startServer(); }); afterEach(() => s.close());

    test('saves the report, returns a reference and emails team and user', async () => {
        const res = await post(s.base, { category: 'save', description: 'Save does nothing', email: 'me@example.com', pageURL: '/settings', userAgent: 'Jest' });
        const data = await res.json();
        expect(res.status).toBe(201);
        expect(data.reportID).toMatch(/^BR-\d{8}-[0-9A-F]{8}$/);
        expect(data.emailRequested).toBe(true);
        expect(s.db.rows).toHaveLength(1);
        expect(s.db.rows[0]).toMatchObject({ source: 'user', category: 'save', userID: null, pageURL: '/settings' });
        await settle();
        expect(s.sent.map(m => m.to).sort()).toEqual(['me@example.com', 'team@example.com']);
        expect(s.sent.find(m => m.to === 'team@example.com').text).toContain('Save does nothing');
    });

    test('attaches the user ID when a valid login token is sent', async () => {
        const token = jwt.sign({ userID: 42 }, ENV.JWT_SECRET);
        await post(s.base, { category: 'data', description: 'Wrong dates' }, { Authorization: `Bearer ${token}` });
        expect(s.db.rows[0].userID).toBe(42);
    });

    test('a bad or expired token does not block the report', async () => {
        const res = await post(s.base, { category: 'data', description: 'x' }, { Authorization: 'Bearer garbage' });
        expect(res.status).toBe(201);
        expect(s.db.rows[0].userID).toBeNull();
    });

    test('rejects missing fields and bad email with 400 and saves nothing', async () => {
        expect((await post(s.base, { category: 'save' })).status).toBe(400);
        const bad = await post(s.base, { category: 'save', description: 'x', email: 'bad' });
        expect(bad.status).toBe(400);
        expect((await bad.json()).error).toMatch(/valid email/);
        expect(s.db.rows).toHaveLength(0);
    });

    test('a user cannot pass source auto-server to fake a server error', async () => {
        await post(s.base, { source: 'auto-server', category: 'save', description: 'x' });
        expect(s.db.rows[0].source).toBe('user');
    });

    test('secrets in the text are removed before saving', async () => {
        await post(s.base, { category: 'login', description: 'my password=hunter2 failed' });
        expect(s.db.rows[0].description).not.toContain('hunter2');
    });

    test('too many reports from one address get 429', async () => {
        let last;
        for (let i = 0; i < 21; i++) last = await post(s.base, { category: 'other', description: 'spam ' + i });
        expect(last.status).toBe(429);
    });

    test('a database failure returns 500 without crashing', async () => {
        s.db.failInsert = true;
        const res = await post(s.base, { category: 'other', description: 'x' });
        expect(res.status).toBe(500);
    });
});

describe('automatic reports', () => {
    let s; beforeEach(async () => { s = await startServer(); }); afterEach(() => s.close());
    const auto = (extra = {}) => ({ source: 'auto-client', errorName: 'TypeError', errorMessage: "Cannot read properties of undefined (reading 'map')",
        stack: 'TypeError: x\n    at Dashboard (dashboard.jsx:55:12)', pageURL: '/dashboard', userAgent: 'Jest', context: [{ t: 1, what: 'GET /transactions 200' }], ...extra });

    test('browser error is saved as auto-client with context and emailed to the team only', async () => {
        const res = await post(s.base, auto());
        expect(res.status).toBe(201);
        expect(s.db.rows[0]).toMatchObject({ source: 'auto-client', errorName: 'TypeError', pageURL: '/dashboard' });
        expect(s.db.rows[0].context).toContain('GET /transactions 200');
        await settle();
        expect(s.sent).toHaveLength(1);
        expect(s.sent[0].to).toBe('team@example.com');
        expect(s.sent[0].subject).toMatch(/Automatic error BR-/);
    });

    test('the same error again only raises the counter (one row, one email)', async () => {
        const first = await (await post(s.base, auto())).json();
        const second = await (await post(s.base, auto())).json();
        expect(second.reportID).toBe(first.reportID);
        expect(s.db.rows).toHaveLength(1);
        expect(s.db.rows[0].occurrences).toBe(2);
        await settle();
        expect(s.sent).toHaveLength(1);
    });

    test('a different error is a separate report', async () => {
        await post(s.base, auto());
        await post(s.base, auto({ errorMessage: 'Something else broke' }));
        expect(s.db.rows).toHaveLength(2);
    });

    test('auto report without an error message is rejected', async () => {
        const res = await post(s.base, auto({ errorMessage: '' }));
        expect(res.status).toBe(400);
    });
});

describe('server errors', () => {
    let s; beforeEach(async () => { s = await startServer(); }); afterEach(() => s.close());

    test('a route that answers 500 creates an auto-server report with the route name and user', async () => {
        const token = jwt.sign({ userID: 7 }, ENV.JWT_SECRET);
        const res = await fetch(s.base + '/fails', { headers: { Authorization: `Bearer ${token}` } });
        expect(res.status).toBe(500);
        await settle();
        expect(s.db.rows).toHaveLength(1);
        expect(s.db.rows[0]).toMatchObject({ source: 'auto-server', userID: 7, pageURL: '/fails' });
        expect(s.db.rows[0].errorMessage).toBe('GET /fails answered 500');
    });

    test('an uncaught exception is turned into a 500 and the report includes the error text', async () => {
        const res = await fetch(s.base + '/boom');
        expect(res.status).toBe(500);
        await settle();
        expect(s.db.rows[0].errorMessage).toContain('boom happened');
        expect(s.db.rows[0].stack).toContain('Error: boom happened');
    });

    test('successful and 4xx answers are not reported', async () => {
        await fetch(s.base + '/ok');
        await fetch(s.base + '/missing');
        await settle();
        expect(s.db.rows).toHaveLength(0);
    });

    test('a failing /bug-reports save does not create a report about itself', async () => {
        s.db.failInsert = true;
        await post(s.base, { category: 'other', description: 'x' });
        await settle();
        expect(s.db.rows).toHaveLength(0);
    });
});

describe('GET /bug-reports', () => {
    let s; beforeEach(async () => { s = await startServer(); }); afterEach(() => s.close());

    test('needs the admin key', async () => {
        expect((await fetch(s.base + '/bug-reports')).status).toBe(403);
        expect((await fetch(s.base + '/bug-reports', { headers: { 'x-admin-key': 'wrong-key-1234' } })).status).toBe(403);
    });

    test('lists reports with the right key', async () => {
        await post(s.base, { category: 'other', description: 'hello' });
        const res = await fetch(s.base + '/bug-reports', { headers: { 'x-admin-key': ENV.BUG_ADMIN_KEY } });
        expect(res.status).toBe(200);
        expect((await res.json()).reports).toHaveLength(1);
    });
});

describe('without email settings', () => {
    test('reports are still saved and emailRequested is false', async () => {
        const s = await startServer({ mailer: null });
        const res = await post(s.base, { category: 'other', description: 'x', email: 'a@b.co' });
        expect(res.status).toBe(201);
        expect((await res.json()).emailRequested).toBe(false);
        await s.close();
    });
    test('an email failure does not fail the request', async () => {
        const s = await startServer({ mailer: { send: async () => { throw new Error('smtp down'); } } });
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const res = await post(s.base, { category: 'other', description: 'x', email: 'a@b.co' });
        expect(res.status).toBe(201);
        await settle();
        spy.mockRestore();
        await s.close();
    });
});
