// ===== EMAIL A TRANSACTION AS A PDF ===== ///
// Adds TWO routes (login required, same token as /transactions):
//
//   POST /transactions/:fileID/email-pdf   emails the deal as a PDF attachment
//     request  { to: "client@example.com", subject: "...", body: "..." }
//     response { message: "Email sent", fileID, to }
//
//   POST /transactions/:fileID/pdf         returns a PDF (application/pdf) to view or download:
//     the email info (to / subject / message) on top, the full transaction below it.
//     request  { to, subject, body }  (all optional). Needs no SMTP settings.
//
// The server loads the deal (only if it belongs to the logged-in user), turns it into a PDF
// with pdfkit and emails it as an attachment with nodemailer over SMTP.
// Replies go to the agent's own email (from the users table), not to the sending mailbox.
//
// Setup: set these environment variables on Elastic Beanstalk (or in Backend/.env):
//   SMTP_HOST     e.g. smtp.gmail.com
//   SMTP_PORT     587 (STARTTLS) or 465 (SSL). Default 587
//   SMTP_SECURE   "true" for port 465. Default: true only when SMTP_PORT is 465
//   SMTP_USER     the mailbox login (for Gmail: the address)
//   SMTP_PASS     the mailbox password (for Gmail: an App Password, not the normal password)
//   MAIL_FROM     optional sender address. Default: SMTP_USER
// If SMTP_HOST / SMTP_USER / SMTP_PASS are missing the route answers 503 and nothing is sent.
//
// Setup in Backend/index.js (2 lines):
//   const createEmailPdf = require('./emailPdf');
//   app.use('/transactions', createEmailPdf({ db, authenticateToken }).router);

const express = require('express');
const nodemailer = require('nodemailer');
// pdfkit is loaded inside buildTransactionPdf, not here: its font library is an ES module that
// Jest can't parse, and the tests load index.js (which loads this file) without ever building a PDF.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SUBJECT = 200;
const MAX_BODY = 10000;

// simple per-user limit so the route can't be used to send bulk mail
const RATE_LIMIT = 20;                 // emails
const RATE_WINDOW_MS = 60 * 60 * 1000; // per hour

// ======================================================================
//  What goes in the PDF. Same sections and labels as the View panel in
//  frontend/pages/transactions.jsx: keep them in sync.
// ======================================================================
const OPTIONS = {
    side: { buyer: 'Buyer', seller: 'Seller', dual: 'Dual Agency' },
    propertyType: { singleFamily: 'Single Family', condoOrTownhouse: 'Condo/Townhouse', multiFamily: 'Multi-Family',
        commercial: 'Commercial', landOrLot: 'Land/Lot' },
    transactionType: { standardSale: 'Standard Sale', shortSale: 'Short Sale', reoOrBankOwned: 'REO/Bank Owned',
        newConstruction: 'New Construction' },
    stage: { 'pre-contract': 'Pre-Contract', active: 'Active', inspection: 'Inspection', appraisal: 'Appraisal',
        underwriting: 'Underwriting', 'clear-to-close': 'Clear to Close', closed: 'Closed', terminated: 'Terminated' },
    riskLevel: { low: 'Low', medium: 'Medium', high: 'High' },
};

const SECTIONS = [
    { title: 'Basic Info', fields: [
        ['fileID', 'File ID'], ['side', 'Side', 'option'], ['propertyType', 'Property Type', 'option'],
        ['transactionType', 'Transaction Type', 'option'], ['stage', 'Stage', 'option'], ['MLSNumber', 'MLS Number']] },
    { title: 'Parties', fields: [
        ['buyerName', 'Buyer Name'], ['sellerName', 'Seller Name'], ['listingAgent', 'Listing Agent'],
        ['AssignedTo', 'Assigned To']] },
    { title: 'Dates & Deadlines', fields: [
        ['contractDate', 'Contract Date', 'date'], ['closingDate', 'Closing Date', 'date'],
        ['closingTime', 'Closing Time', 'time'], ['EMDdueDate', 'EMD Due Date', 'date'],
        ['inspectionDeadline', 'Inspection Deadline', 'date'], ['appraisalDeadline', 'Appraisal Deadline', 'date'],
        ['financingContingencyDeadline', 'Financing Contingency Deadline', 'date']] },
    { title: 'Location', fields: [
        ['address', 'Property Address'], ['closingLocation', 'Closing Location']] },
    { title: 'Financials', fields: [
        ['purchasePrice', 'Purchase Price', 'money'], ['listingPrice', 'Listing Price', 'money'],
        ['EMDamount', 'EMD Amount', 'money']] },
    { title: 'Title & Lender', fields: [
        ['titleCompanyName', 'Title Company Name'], ['titleCompanyContact', 'Title Company Contact'],
        ['lenderName', 'Lender Name'], ['lenderContact', 'Lender Contact']] },
    { title: 'Risk & Next Steps', fields: [
        ['riskLevel', 'Risk Level', 'option'], ['nextAction', 'Next Action'],
        ['nextActionDue', 'Next Action Due Date', 'date'], ['blocker', 'Blocker']] },
];

const MILESTONES = [
    ['earnestMoneyReceived', 'Earnest Money Received'], ['inspectionComplete', 'Inspection Complete'],
    ['appraisalReceived', 'Appraisal Received'], ['titleClear', 'Title Clear'],
    ['insuranceConfirmed', 'Insurance Confirmed'], ['clearToCloseConfirmed', 'Clear to Close Confirmed'],
];

// ======================================================================
//  Formatting helpers
// ======================================================================
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatValue(name, value, kind) {
    if (value === null || value === undefined || value === '') return '—';
    switch (kind) {
        case 'option':
            return (OPTIONS[name] && OPTIONS[name][value]) || String(value);
        case 'money': {
            const n = Number(value);
            return Number.isFinite(n)
                ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : String(value);
        }
        case 'date': {
            // DATE columns come back as 'YYYY-MM-DD' strings (dateStrings: true)
            const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
            return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : String(value);
        }
        case 'time': {
            const m = /^(\d{2}):(\d{2})/.exec(String(value));
            if (!m) return String(value);
            const h = Number(m[1]);
            return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
        }
        default:
            return String(value);
    }
}

// ======================================================================
//  PDF
// ======================================================================
const COLORS = { ink: '#111827', muted: '#6b7280', rule: '#e5e7eb', accent: '#2563eb', band: '#f3f4f6' };

/**
 * Builds a one-or-more page PDF summary of a transaction row.
 * @param {object} deal - a row from the transactions table
 * @param {object} agent - { firstname, lastname, email, phoneNumber, brokerageORcompany } of the sender
 * @param {object} [email] - optional { to, subject, body }: printed as an "Email" section above the deal
 * @returns {Promise<Buffer>}
 */
function buildTransactionPdf(deal, agent = {}, email = null) {
    const PDFDocument = require('pdfkit');
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'LETTER',
            margin: 50,
            info: { Title: `Transaction ${deal.fileID}`, Author: 'TC Pipeline' },
        });
        const chunks = [];
        doc.on('data', c => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const left = doc.page.margins.left;
        const width = doc.page.width - left - doc.page.margins.right;
        const bottom = () => doc.page.height - doc.page.margins.bottom;
        const ensureSpace = (h) => { if (doc.y + h > bottom()) doc.addPage(); };

        // ---- header ----
        doc.fillColor(COLORS.accent).font('Helvetica-Bold').fontSize(10).text('TC PIPELINE', left, 50);
        doc.fillColor(COLORS.ink).fontSize(20).text('Transaction Summary', left, doc.y + 4);
        doc.fillColor(COLORS.muted).font('Helvetica').fontSize(10)
            .text(`File ${deal.fileID}${deal.address ? '  ·  ' + deal.address : ''}`, { width });
        const agentName = [agent.firstname, agent.lastname].filter(Boolean).join(' ');
        const prepared = [agentName, agent.brokerageORcompany].filter(Boolean).join(', ');
        const today = new Date().toISOString().slice(0, 10);
        doc.text(`${prepared ? 'Prepared by ' + prepared + '  ·  ' : ''}Generated ${formatValue('', today, 'date')}`, { width });
        doc.moveDown(0.6);
        doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(1).strokeColor(COLORS.rule).stroke();
        doc.moveDown(0.8);

        // ---- label / value rows, two columns per row ----
        const colGap = 20;
        const colW = (width - colGap) / 2;
        const sectionTitle = (title) => {
            ensureSpace(50);
            doc.rect(left, doc.y, width, 20).fill(COLORS.band);
            doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(11).text(title, left + 8, doc.y + 5, { width: width - 16 });
            doc.y += 9;
        };
        const fieldHeight = (label, value, w) =>
            doc.font('Helvetica').fontSize(8).heightOfString(label, { width: w }) +
            doc.font('Helvetica').fontSize(10.5).heightOfString(value, { width: w }) + 2;
        const drawField = (x, y, label, value, w) => {
            doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(label.toUpperCase(), x, y, { width: w });
            doc.fillColor(COLORS.ink).font('Helvetica').fontSize(10.5).text(value, x, doc.y + 2, { width: w });
        };

        // ---- email info (preview PDF only) ----
        if (email) {
            sectionTitle('Email');
            const rows = [['To', email.to || '—'], ['Subject', email.subject || '—']];
            for (const [label, value] of rows) {
                const h = fieldHeight(label, value, width) + 10;
                ensureSpace(h);
                const y = doc.y;
                drawField(left, y, label, value, width);
                doc.y = y + h;
                doc.x = left;
            }
            doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('MESSAGE', left, doc.y, { width });
            doc.fillColor(COLORS.ink).font('Helvetica').fontSize(10.5)
                .text(email.body || '—', left, doc.y + 2, { width });
            doc.moveDown(1);
            doc.x = left;
        }

        for (const section of SECTIONS) {
            sectionTitle(section.title);
            const items = section.fields.map(([name, label, kind]) => [label, formatValue(name, deal[name], kind)]);
            for (let i = 0; i < items.length; i += 2) {
                const pair = items.slice(i, i + 2);
                const h = Math.max(...pair.map(([l, v]) => fieldHeight(l, v, colW))) + 10;
                ensureSpace(h);
                const y = doc.y;
                pair.forEach(([l, v], j) => drawField(left + j * (colW + colGap), y, l, v, colW));
                doc.y = y + h;
                doc.x = left;
            }
            doc.moveDown(0.5);
        }

        // ---- milestones ----
        sectionTitle('Milestones');
        for (let i = 0; i < MILESTONES.length; i += 2) {
            ensureSpace(22);
            const y = doc.y;
            MILESTONES.slice(i, i + 2).forEach(([name, label], j) => {
                const x = left + j * (colW + colGap);
                const done = !!Number(deal[name]);
                doc.lineWidth(1).strokeColor(done ? COLORS.accent : COLORS.muted).rect(x, y + 1, 10, 10).stroke();
                if (done) {
                    doc.strokeColor(COLORS.accent).lineWidth(1.6)
                        .moveTo(x + 2, y + 6).lineTo(x + 4.5, y + 9).lineTo(x + 8.5, y + 3).stroke();
                }
                doc.fillColor(COLORS.ink).font('Helvetica').fontSize(10.5).text(label, x + 16, y + 1, { width: colW - 16 });
            });
            doc.y = y + 20;
            doc.x = left;
        }
        doc.moveDown(0.5);

        // ---- notes ----
        if (deal.notes) {
            sectionTitle('Notes');
            doc.fillColor(COLORS.ink).font('Helvetica').fontSize(10.5).text(String(deal.notes), left, doc.y, { width });
        }

        doc.end();
    });
}

// ======================================================================
//  Mail
// ======================================================================
let transporter = null;
function getTransporter() {
    const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;
    if (!transporter) {
        const port = Number(SMTP_PORT) || 587;
        transporter = nodemailer.createTransport({
            host: SMTP_HOST,
            port,
            secure: SMTP_SECURE ? SMTP_SECURE === 'true' : port === 465,
            auth: { user: SMTP_USER, pass: SMTP_PASS },
        });
    }
    return transporter;
}

const oneLine = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const safeFileName = (s) => String(s).replace(/[^A-Za-z0-9_-]+/g, '_');

// ======================================================================
//  Route
// ======================================================================
function createEmailPdf({ db, authenticateToken }) {
    const router = express.Router();
    const sentLog = new Map(); // userID -> [timestamps]

    router.post('/:fileID/email-pdf', authenticateToken, async (req, res) => {
        const userID = req.user && req.user.userID;
        if (!userID) return res.status(403).json({ error: 'Only agent accounts can send transaction emails' });

        const to = oneLine(req.body && req.body.to);
        const subject = oneLine(req.body && req.body.subject);
        const body = String((req.body && req.body.body) || '');

        if (!EMAIL_RE.test(to) || /[,;<>]/.test(to)) {
            return res.status(400).json({ error: 'Enter one valid recipient email address' });
        }
        if (!subject) return res.status(400).json({ error: 'Subject is required' });
        if (subject.length > MAX_SUBJECT) return res.status(400).json({ error: `Subject must be under ${MAX_SUBJECT} characters` });
        if (body.length > MAX_BODY) return res.status(400).json({ error: `Message must be under ${MAX_BODY} characters` });

        const mailer = getTransporter();
        if (!mailer) {
            return res.status(503).json({ error: 'Email sending is not set up on the server yet (SMTP settings missing)' });
        }

        const now = Date.now();
        const recent = (sentLog.get(userID) || []).filter(t => now - t < RATE_WINDOW_MS);
        if (recent.length >= RATE_LIMIT) {
            return res.status(429).json({ error: 'Too many emails sent in the last hour. Please try again later.' });
        }

        try {
            // "AND userID = ?" means you can only send YOUR deals
            const [deals] = await db.promise().query(
                'SELECT * FROM transactions WHERE fileID = ? AND userID = ?', [req.params.fileID, userID]);
            if (!deals.length) return res.status(404).json({ error: 'Deal not found' });
            const deal = deals[0];

            const [users] = await db.promise().query(
                'SELECT firstname, lastname, email, phoneNumber, brokerageORcompany FROM users WHERE privateID = ?', [userID]);
            const agent = users[0] || {};

            const pdf = await buildTransactionPdf(deal, agent);
            const agentName = oneLine([agent.firstname, agent.lastname].filter(Boolean).join(' '));
            const fromAddress = process.env.MAIL_FROM || process.env.SMTP_USER;

            await mailer.sendMail({
                from: { name: agentName ? `${agentName} via TC Pipeline` : 'TC Pipeline', address: fromAddress },
                to,
                replyTo: agent.email || undefined,
                subject,
                text: body || `Attached is the transaction summary for file ${deal.fileID}.`,
                attachments: [{
                    filename: `Transaction-${safeFileName(deal.fileID)}.pdf`,
                    content: pdf,
                    contentType: 'application/pdf',
                }],
            });

            recent.push(now);
            sentLog.set(userID, recent);
            res.json({ message: 'Email sent', fileID: deal.fileID, to });
        } catch (err) {
            console.error('Error emailing transaction PDF:', err);
            res.status(502).json({ error: 'Could not send the email. Please try again later.' });
        }
    });

    // view / download: same PDF plus the email info on top. Nothing is sent.
    router.post('/:fileID/pdf', authenticateToken, async (req, res) => {
        const userID = req.user && req.user.userID;
        if (!userID) return res.status(403).json({ error: 'Only agent accounts can open transaction PDFs' });

        const email = {
            to: oneLine(req.body && req.body.to),
            subject: oneLine(req.body && req.body.subject),
            body: String((req.body && req.body.body) || ''),
        };
        if (email.to.length > 320) return res.status(400).json({ error: 'Recipient is too long' });
        if (email.subject.length > MAX_SUBJECT) return res.status(400).json({ error: `Subject must be under ${MAX_SUBJECT} characters` });
        if (email.body.length > MAX_BODY) return res.status(400).json({ error: `Message must be under ${MAX_BODY} characters` });

        try {
            const [deals] = await db.promise().query(
                'SELECT * FROM transactions WHERE fileID = ? AND userID = ?', [req.params.fileID, userID]);
            if (!deals.length) return res.status(404).json({ error: 'Deal not found' });

            const [users] = await db.promise().query(
                'SELECT firstname, lastname, email, phoneNumber, brokerageORcompany FROM users WHERE privateID = ?', [userID]);

            const pdf = await buildTransactionPdf(deals[0], users[0] || {}, email);
            res.set({
                'Content-Type': 'application/pdf',
                'Content-Disposition': `inline; filename="Transaction-${safeFileName(deals[0].fileID)}.pdf"`,
                'Content-Length': pdf.length,
            });
            res.send(pdf);
        } catch (err) {
            console.error('Error building transaction PDF:', err);
            res.status(500).json({ error: 'Could not build the PDF. Please try again.' });
        }
    });

    return { router };
}

module.exports = createEmailPdf;
module.exports.buildTransactionPdf = buildTransactionPdf;
