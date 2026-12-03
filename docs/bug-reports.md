# Automatic bug reports

**What happens.** A report is saved in the MySQL table `bug_reports` and emailed to the team when:
1. a user submits the Report a Bug form on the Help page (`source = user`);
2. any page crashes, throws an uncaught error, or cannot reach the server (`source = auto-client`);
3. any backend route answers with a 5xx status or throws (`source = auto-server`).

Each report holds the page, browser, time, user ID (if logged in), the error text and the last 15 actions
(for example `GET /transactions -> 200`). Tokens and passwords are removed. The same automatic error within
10 minutes only raises the `occurrences` counter, so there is one email, not hundreds. A browser sends at most 5 automatic reports per visit.

**Setup** (add to `Backend/server.env` / your `.env`; without SMTP reports are still saved, just not emailed):
```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=youraccount@gmail.com
SMTP_PASS=<Gmail app password>
BUG_REPORT_FROM=TC Pipe Alerts <youraccount@gmail.com>
BUG_REPORT_TO=you@example.com,teammate@example.com
BUG_ADMIN_KEY=<long random text>
```
Install once in `Backend/`: `npm i nodemailer@6`.

**See the reports without email:** `curl -H "x-admin-key: <BUG_ADMIN_KEY>" http://localhost:3001/bug-reports`

**Files:** `Backend/bugReports.js`, `frontend/pages/scripts/bugReporter.js`, `frontend/pages/scripts/apiUrl.js`,
`frontend/pages/components/ErrorBoundary.jsx`; changed: `Backend/index.js`, `frontend/main.jsx`, `frontend/pages/help.jsx`.
**Tests:** `cd Backend && npm test` (25), `cd frontend && npm test` (13).
