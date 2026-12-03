// bugReports.js - bug reports sent by users (Help page) and bugs found automatically.
//
// Plugged into index.js with a few lines (see the bottom of index.js):
//   const bugReports = createBugReports({ db });
//   app.use(bugReports.serverErrorMiddleware);   // records every 5xx answer as an automatic report
//   bugReports.init();                            // creates the bug_reports table
//   app.use('/bug-reports', bugReports.router);   // POST = send a report, GET = list (admin key)
//   app.use(bugReports.errorHandler);             // last: turns an uncaught error into a 500 + a report
//
// Every report is saved in MySQL and the team is emailed. Repeats of the same automatic error
// within 10 minutes only raise a counter, so one broken page cannot flood the inbox.
// Secrets (login tokens, passwords) are removed before anything is saved or emailed.
//
// .env settings (all optional; with no SMTP settings reports are still saved, just not emailed):
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS   the mail account used to send
//   BUG_REPORT_FROM   "TC Pipe Alerts <you@gmail.com>" (defaults to SMTP_USER)
//   BUG_REPORT_TO     comma separated team emails that get every new bug
//   BUG_ADMIN_KEY     secret for GET /bug-reports (header x-admin-key)

const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const SOURCES = ['user', 'auto-client', 'auto-server'];
const CATEGORIES = ['display', 'data', 'save', 'email', 'settings', 'login', 'other']; // same keys as the Help form
const LIMITS = { description: 2000, message: 500, stack: 4000, page: 300, agent: 300, context: 4000 };
const DUPLICATE_WINDOW_MINUTES = 10;
const RATE_PER_MINUTE = 20;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const clip = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

// Remove things that must never be stored or emailed: JWTs, Bearer tokens, password=... text
function scrub(text) {
    return String(text == null ? '' : text)
        .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token removed]')
        .replace(/Bearer\s+[\w.~+/=-]+/gi, 'Bearer [removed]')
        .replace(/("?(?:password|passwd|secret|token)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,&}]+)/gi, '$1[removed]');
}

function newReportID(now = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return 'BR-' + now.getFullYear() + p(now.getMonth() + 1) + p(now.getDate()) + '-' +
        crypto.randomBytes(4).toString('hex').toUpperCase();
}

// Same bug => same fingerprint (message + first stack line + page path, no numbers/ids)
function fingerprint(r) {
    const firstStackLine = (r.stack || '').split('\n').find(l => l.trim() && !/^\w*Error/.test(l.trim())) || '';
    const parts = [r.source, r.errorName, r.errorMessage, firstStackLine, r.pageURL].map(s => String(s || '').replace(/\d+/g, '#'));
    return crypto.createHash('sha1').update(parts.join('|')).digest('hex');
}

// Turns whatever the browser/server sent into a clean report, or returns { error }
function normalize(body, source) {
    const b = body && typeof body === 'object' ? body : {};
    const r = {
        source,
        category: CATEGORIES.includes(b.category) ? b.category : 'other',
        description: scrub(clip(b.description, LIMITS.description)).trim(),
        email: clip(b.email, 255).trim(),
        pageURL: scrub(clip(b.pageURL || b.page, LIMITS.page)),
        userAgent: clip(b.userAgent, LIMITS.agent),
        errorName: scrub(clip(b.errorName, 100)),
        errorMessage: scrub(clip(b.errorMessage, LIMITS.message)),
        stack: scrub(clip(b.stack, LIMITS.stack)),
        context: ''
    };
    if (b.context !== undefined) {
        try { r.context = scrub(clip(JSON.stringify(b.context), LIMITS.context)); } catch { r.context = ''; }
    }
    if (source === 'user') {
        if (!CATEGORIES.includes(b.category) || !r.description) return { error: 'Please fill in all required fields' };
        if (r.email && !EMAIL_RE.test(r.email)) return { error: 'Please enter a valid email address or leave the field blank' };
    } else if (!r.errorMessage) {
        return { error: 'errorMessage is required' };
    }
    return { report: r };
}

function createMailer(env = process.env) {
    if (!env.SMTP_HOST || !env.BUG_REPORT_TO) return null;
    let transporter;
    try {
        const nodemailer = require('nodemailer');
        transporter = nodemailer.createTransport({
            host: env.SMTP_HOST,
            port: Number(env.SMTP_PORT) || 587,
            secure: Number(env.SMTP_PORT) === 465,
            auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
        });
    } catch (err) {
        console.error('bugReports: nodemailer is not installed, emails are off:', err.message);
        return null;
    }
    const from = env.BUG_REPORT_FROM || env.SMTP_USER;
    return { send: ({ to, subject, text }) => transporter.sendMail({ from, to, subject, text }) };
}

function createBugReports({ db, mailer, env = process.env, now = () => new Date() }) {
    const theMailer = mailer === undefined ? createMailer(env) : mailer;
    const hits = new Map(); // ip -> timestamps, for the rate limit

    const query = (sql, params = []) => new Promise((resolve, reject) =>
        db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));

    function init() {
        return query(`CREATE TABLE IF NOT EXISTS bug_reports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            reportID VARCHAR(20) NOT NULL UNIQUE,
            source VARCHAR(20) NOT NULL,
            userID INT NULL,
            category VARCHAR(20),
            description TEXT,
            email VARCHAR(255),
            pageURL VARCHAR(300),
            userAgent VARCHAR(300),
            errorName VARCHAR(100),
            errorMessage VARCHAR(500),
            stack TEXT,
            context TEXT,
            fingerprint CHAR(40),
            occurrences INT NOT NULL DEFAULT 1,
            status VARCHAR(20) NOT NULL DEFAULT 'new',
            createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            lastSeenAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_fingerprint (fingerprint, createdAt)
        )`).then(
            () => console.log('bug_reports table created or already exists.'),
            err => console.error('Error creating bug_reports table:', err)
        );
    }

    // userID from the login token if there is a valid one, else null (reports work when logged out too)
    function userFromRequest(req) {
        const header = req.headers && req.headers.authorization;
        const token = header && header.split(' ')[1];
        if (!token || !env.JWT_SECRET) return null;
        try { return jwt.verify(token, env.JWT_SECRET).userID || null; } catch { return null; }
    }

    function emailTeam(r, reportID) {
        if (!theMailer) return Promise.resolve();
        const lines = [
            `Report ${reportID} (${r.source})`,
            `Time: ${now().toISOString()}`,
            `User ID: ${r.userID == null ? 'not logged in' : r.userID}`,
            `Page: ${r.pageURL || 'unknown'}`,
            `Browser: ${r.userAgent || 'unknown'}`,
            r.category && r.source === 'user' ? `Category: ${r.category}` : null,
            r.description ? `\nWhat the user said:\n${r.description}` : null,
            r.errorMessage ? `\nError: ${r.errorName ? r.errorName + ': ' : ''}${r.errorMessage}` : null,
            r.stack ? `\nStack:\n${r.stack}` : null,
            r.context ? `\nRecent activity:\n${r.context}` : null,
            r.email ? `\nUser's email: ${r.email}` : null
        ].filter(x => x !== null);
        const subject = `[TC Pipe] ${r.source === 'user' ? 'Bug report' : 'Automatic error'} ${reportID}: ` +
            (r.errorMessage || r.description).replace(/\s+/g, ' ').slice(0, 80);
        return theMailer.send({ to: env.BUG_REPORT_TO, subject, text: lines.join('\n') });
    }

    function emailUser(r, reportID) {
        if (!theMailer || r.source !== 'user' || !r.email) return Promise.resolve();
        return theMailer.send({
            to: r.email,
            subject: `TC Pipe: we received your bug report ${reportID}`,
            text: `Thanks for letting us know.\n\nYour reference number is ${reportID}. Please keep it if you contact us again.\n\nTC Pipe team`
        });
    }

    // Saves a report. Resolves { reportID, duplicate }. Email problems never fail the save.
    async function record(r) {
        r.fingerprint = fingerprint(r);
        if (r.source !== 'user') {
            const same = await query(
                `SELECT reportID FROM bug_reports WHERE fingerprint = ? AND source <> 'user'
                 AND createdAt > (NOW() - INTERVAL ${DUPLICATE_WINDOW_MINUTES} MINUTE) ORDER BY id DESC LIMIT 1`,
                [r.fingerprint]);
            if (same && same.length) {
                await query('UPDATE bug_reports SET occurrences = occurrences + 1, lastSeenAt = NOW() WHERE reportID = ?', [same[0].reportID]);
                return { reportID: same[0].reportID, duplicate: true };
            }
        }
        const reportID = newReportID(now());
        await query(
            `INSERT INTO bug_reports (reportID, source, userID, category, description, email, pageURL, userAgent,
                errorName, errorMessage, stack, context, fingerprint) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [reportID, r.source, r.userID == null ? null : r.userID, r.category, r.description, r.email, r.pageURL,
             r.userAgent, r.errorName, r.errorMessage, r.stack, r.context, r.fingerprint]);
        Promise.allSettled([emailTeam(r, reportID), emailUser(r, reportID)]).then(results =>
            results.forEach(x => x.status === 'rejected' && console.error('bugReports: email failed:', x.reason && x.reason.message)));
        return { reportID, duplicate: false };
    }

    function rateLimited(req) {
        const ip = req.ip || 'unknown';
        const cutoff = Date.now() - 60000;
        const recent = (hits.get(ip) || []).filter(t => t > cutoff);
        recent.push(Date.now());
        hits.set(ip, recent);
        return recent.length > RATE_PER_MINUTE;
    }

    const router = express.Router();

    // POST /bug-reports   { category, description, email, pageURL, userAgent }                 -> user report
    //                     { source: 'auto-client', errorName, errorMessage, stack, context ... } -> automatic report
    router.post('/', async (req, res) => {
        if (rateLimited(req)) return res.status(429).json({ error: 'Too many reports, please wait a minute' });
        const source = SOURCES.includes(req.body && req.body.source) && req.body.source === 'auto-client' ? 'auto-client' : 'user';
        const { report, error } = normalize(req.body, source);
        if (error) return res.status(400).json({ error });
        report.userID = userFromRequest(req);
        try {
            const saved = await record(report);
            res.status(201).json({ reportID: saved.reportID, emailRequested: !!(theMailer && report.email && source === 'user') });
        } catch (err) {
            console.error('Error saving bug report:', err);
            res.status(500).json({ error: 'Could not save the report' });
        }
    });

    // GET /bug-reports?status=new   for the team; needs the x-admin-key header
    router.get('/', async (req, res) => {
        const key = req.headers['x-admin-key'];
        const good = env.BUG_ADMIN_KEY && typeof key === 'string' &&
            key.length === env.BUG_ADMIN_KEY.length &&
            crypto.timingSafeEqual(Buffer.from(key), Buffer.from(env.BUG_ADMIN_KEY));
        if (!good) return res.status(403).json({ error: 'Admin key required' });
        try {
            const rows = await query(
                'SELECT reportID, source, userID, category, description, pageURL, errorMessage, occurrences, status, createdAt FROM bug_reports ' +
                (req.query.status ? 'WHERE status = ? ' : '') + 'ORDER BY id DESC LIMIT 100',
                req.query.status ? [String(req.query.status)] : []);
            res.json({ reports: rows });
        } catch (err) {
            console.error('Error listing bug reports:', err);
            res.status(500).json({ error: 'Could not load reports' });
        }
    });

    // Records an automatic report whenever any route answers with a 5xx status
    function serverErrorMiddleware(req, res, next) {
        res.on('finish', () => {
            if (res.statusCode < 500 || req.originalUrl.startsWith('/bug-reports')) return;
            const err = res.locals && res.locals.error;
            const route = req.route ? (req.baseUrl || '') + req.route.path : req.originalUrl.split('?')[0];
            const { report } = normalize({
                errorName: err && err.name,
                errorMessage: `${req.method} ${route} answered ${res.statusCode}` + (err && err.message ? `: ${err.message}` : ''),
                stack: err && err.stack,
                pageURL: route,
                userAgent: req.headers['user-agent']
            }, 'auto-server');
            if (!report) return;
            report.userID = userFromRequest(req);
            record(report).catch(e => console.error('bugReports: could not record server error:', e.message));
        });
        next();
    }

    // Express 5 error handler: keeps the error for the report and answers with a normal 500
    function errorHandler(err, req, res, next) {
        console.error('Unhandled error:', err);
        res.locals.error = err;
        if (res.headersSent) return next(err);
        res.status(500).json({ error: 'Internal server error' });
    }

    return { router, init, record, serverErrorMiddleware, errorHandler };
}

module.exports = createBugReports;
module.exports.scrub = scrub;
module.exports.fingerprint = fingerprint;
module.exports.normalize = normalize;
module.exports.newReportID = newReportID;
