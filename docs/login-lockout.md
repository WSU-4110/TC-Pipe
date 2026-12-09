# FR-17a: Login brute-force protection

**Rule.** 5 wrong passwords for the same username within 1 hour locks that username for 1 hour.
While it is locked, `POST /login` answers `429 Too Many Requests` (with a `Retry-After` header) and the
login page shows "Too many failed login attempts. Please try again in 1 hour." Even the correct password
is refused until the hour is over. A correct login before the 5th mistake clears the count.

- Usernames are compared ignoring capitals and spaces (`Alice` = `alice`).
- A second, looser limit: 20 wrong passwords from one IP address within an hour locks that IP for an hour
  (stops one computer trying many usernames).
- An unknown username gets exactly the same answer, and takes the same time, as a wrong password.
- The counters are stored in the MySQL table `login_guard`, so they survive restarts and work on several servers.
  Each count is one atomic SQL statement, so many guesses at the same moment are all counted.
- When a username gets locked, the team receives an automatic bug-report email (`LoginLockout`).
- `app.set('trust proxy', 1)` makes the IP the visitor's, not Elastic Beanstalk's load balancer.
  Set `TRUST_PROXY=0` when running locally without a proxy.

**Unlock someone by hand** (a real user who forgot their password):
```
DELETE FROM login_guard WHERE keyName = 'user:theirusername';
```

**Tests:** `cd Backend && npm test` (route tests always run). The SQL tests need a throwaway MySQL database:
`TEST_DB_HOST=127.0.0.1 TEST_DB_USER=root TEST_DB_PASSWORD=pw TEST_DB_NAME=tc_test npx jest loginGuard.sql`

**Files:** `Backend/loginGuard.js`, `Backend/index.js` (login route), `Backend/__tests__/loginRoute.test.js`, `Backend/__tests__/loginGuard.sql.test.js`.

## Edge cases covered by tests

- 4 wrong passwords never lock; the 5th does (`loginRoute.test.js`, "4 wrong passwords do NOT lock").
- Attempts after the lock (6th, 7th, ...) stay 429 with `Retry-After: 3600`.
- A very long wrong password (10,000 characters) is a normal 401.
- An empty password is a 400 and does not count as a guess, so it cannot be used to lock someone else out of their account.
