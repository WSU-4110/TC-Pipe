# Installation and running TC Pipe

Tested on Node 20 (the version GitHub Actions uses). You need access to the team's MySQL database; ask a team member for the connection details. Never commit them.

## 1. Clone

```
git clone https://github.com/WSU-4110/TC-Pipe.git
cd TC-Pipe
```

## 2. Build the frontend

```
cd frontend
npm ci
npm run build
cd ..
```

Vite writes the finished site to `Backend/frontend/dist`, which the backend serves.

## 3. Install the backend

```
cd Backend
npm ci
```

## 4. Set the environment (names only, values come from the team)

| Variable | What it is |
|---|---|
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL connection |
| `JWT_SECRET` | secret that signs login tokens |
| `PORT` | port to listen on, for example `3000` |
| `TRUST_PROXY` | set to `0` when running locally without a load balancer |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | optional: lets bug reports be emailed |
| `FIRST_ADMIN_USERNAME`, `FIRST_ADMIN_PASSWORD` | optional: creates the first admin |

On macOS or Linux, for example: `export PORT=3000 TRUST_PROXY=0` and the same for the others, in the terminal you start the server from. Do not put them in a file that is committed (`.env` is git-ignored).

## 5. Start

```
npm start
```

The terminal prints `Server is running on port 3000`. Open http://localhost:3000. The tables are created automatically on first start.

## 6. Run the tests

One command in each folder:

```
cd Backend && npm test
cd ../frontend && npm test
```

Expected: Backend 51 passed, 10 skipped (the SQL tests need a throwaway database); frontend 101 passed. GitHub Actions runs the same two commands on every push and pull request.
