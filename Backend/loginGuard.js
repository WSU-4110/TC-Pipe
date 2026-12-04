// loginGuard.js - brute-force protection for POST /login.
//
// Rule: 5 wrong passwords for the same username within 1 hour locks that username for 1 hour.
// While it is locked even the correct password is refused. A separate, looser limit
// (20 wrong passwords from one IP address per hour) stops one machine from trying many usernames.
//
// The counters live in the MySQL table login_guard (not in memory), so the limit still holds when
// the app runs on several servers or restarts. Every count is changed by ONE atomic SQL statement,
// so 100 guesses sent at the same moment are still counted as 100.
//
// To unlock someone by hand:  DELETE FROM login_guard WHERE keyName = 'user:theirusername';

const MAX_USER_FAILURES = 5;
const MAX_IP_FAILURES = 20;
const WINDOW_MINUTES = 60; // failures older than this are forgotten
const LOCK_MINUTES = 60;   // how long a lock lasts

// "Mazino " and "mazino" are the same account to a human, so they share one counter
const normalizeName = (username) => String(username).trim().toLowerCase().slice(0, 200);
const userKey = (username) => 'user:' + normalizeName(username);
const ipKey = (ip) => 'ip:' + String(ip || 'unknown').slice(0, 60);

function createLoginGuard({ db }) {
    const query = (sql, params = []) => new Promise((resolve, reject) =>
        db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));

    function init() {
        return query(`CREATE TABLE IF NOT EXISTS login_guard (
            keyName VARCHAR(270) NOT NULL PRIMARY KEY,
            failures INT NOT NULL DEFAULT 0,
            windowStart DATETIME NOT NULL,
            lockedUntil DATETIME NULL
        )`).then(
            () => console.log('login_guard table created or already exists.'),
            err => console.error('Error creating login_guard table:', err)
        );
    }

    // Is this username (or IP) locked right now? -> { locked, retryAfterSeconds }
    async function check(username, ip) {
        const rows = await query(
            `SELECT MAX(TIMESTAMPDIFF(SECOND, NOW(), lockedUntil)) AS secondsLeft
             FROM login_guard WHERE keyName IN (?, ?) AND lockedUntil > NOW()`,
            [userKey(username), ipKey(ip)]);
        const secondsLeft = rows && rows[0] && rows[0].secondsLeft;
        return secondsLeft > 0 ? { locked: true, retryAfterSeconds: Number(secondsLeft) } : { locked: false, retryAfterSeconds: 0 };
    }

    // One atomic statement per key. MySQL runs the SET parts left to right, so:
    //  1. failures: start again at 1 if the old window or old lock is over, otherwise add 1
    //  2. windowStart: restart the window in the same cases (still sees the OLD windowStart/lockedUntil)
    //  3. lockedUntil: lock for LOCK_MINUTES once failures reaches the limit (sees the NEW failures)
    const bump = (key, limit) => query(
        `INSERT INTO login_guard (keyName, failures, windowStart, lockedUntil)
         VALUES (?, 1, NOW(), IF(1 >= ?, NOW() + INTERVAL ${LOCK_MINUTES} MINUTE, NULL))
         ON DUPLICATE KEY UPDATE
           failures = IF(windowStart < NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE OR (lockedUntil IS NOT NULL AND lockedUntil <= NOW()), 1, failures + 1),
           windowStart = IF(windowStart < NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE OR (lockedUntil IS NOT NULL AND lockedUntil <= NOW()), NOW(), windowStart),
           lockedUntil = IF(failures >= ?, NOW() + INTERVAL ${LOCK_MINUTES} MINUTE, NULL)`,
        [key, limit, limit]);

    // A wrong password happened. -> { locked, justLocked, retryAfterSeconds }
    async function recordFailure(username, ip) {
        const uKey = userKey(username);
        await bump(uKey, MAX_USER_FAILURES);
        await bump(ipKey(ip), MAX_IP_FAILURES);
        const rows = await query('SELECT failures FROM login_guard WHERE keyName = ?', [uKey]);
        const failures = rows && rows[0] ? Number(rows[0].failures) : 0;
        const state = await check(username, ip);
        return { ...state, justLocked: failures === MAX_USER_FAILURES, failures };
    }

    // Correct password: forget this username's failures (the IP counter is left alone on purpose,
    // otherwise an attacker with one real account could reset it between guesses)
    function recordSuccess(username) {
        return query('DELETE FROM login_guard WHERE keyName = ?', [userKey(username)]);
    }

    return { init, check, recordFailure, recordSuccess };
}

// "Try again in 1 hour" / "in 37 minutes" / "in 1 minute"
function waitText(seconds) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    if (minutes >= 60) return minutes === 60 ? '1 hour' : `${Math.ceil(minutes / 60)} hours`;
    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

module.exports = createLoginGuard;
module.exports.waitText = waitText;
module.exports.userKey = userKey;
module.exports.MAX_USER_FAILURES = MAX_USER_FAILURES;
module.exports.MAX_IP_FAILURES = MAX_IP_FAILURES;
module.exports.LOCK_MINUTES = LOCK_MINUTES;
