// Tests the real SQL in loginGuard.js against a real MySQL/MariaDB server.
// It is skipped unless you point it at a TEST database, for example:
//   TEST_DB_HOST=127.0.0.1 TEST_DB_USER=root TEST_DB_PASSWORD=pw TEST_DB_NAME=tc_test npx jest loginGuard.sql
// (use an empty throwaway database: the test creates and clears the login_guard table)
const mysql = require('mysql2');
const createLoginGuard = require('../loginGuard');

const HAS_DB = !!process.env.TEST_DB_HOST;
const d = HAS_DB ? describe : describe.skip;

d('loginGuard against a real database', () => {
    let pool, guard;
    const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
    const IP = '203.0.113.9';

    beforeAll(async () => {
        pool = mysql.createPool({
            host: process.env.TEST_DB_HOST, port: process.env.TEST_DB_PORT || 3306,
            user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD, database: process.env.TEST_DB_NAME,
            connectionLimit: 20
        });
        jest.spyOn(console, 'log').mockImplementation(() => {});
        guard = createLoginGuard({ db: pool });
        await guard.init();
    });
    beforeEach(() => q('DELETE FROM login_guard'));
    afterAll(() => new Promise(r => pool.end(r)));

    const fail = async (user, times, ip = IP) => { let last; for (let i = 0; i < times; i++) last = await guard.recordFailure(user, ip); return last; };

    test('4 failures do not lock, the 5th does, for 1 hour', async () => {
        expect((await fail('alice', 4)).locked).toBe(false);
        const fifth = await guard.recordFailure('alice', IP);
        expect(fifth).toMatchObject({ locked: true, justLocked: true });
        expect(fifth.retryAfterSeconds).toBeGreaterThan(3590);
        expect(fifth.retryAfterSeconds).toBeLessThanOrEqual(3600);
    });

    test('check() reports the lock, and other usernames are not locked', async () => {
        await fail('alice', 5, '198.51.100.1');
        expect((await guard.check('alice', '198.51.100.2')).locked).toBe(true);
        expect((await guard.check('bob', '198.51.100.3')).locked).toBe(false);
    });

    test('same username in other capitals or with spaces shares one counter', async () => {
        await fail('Alice', 3, '198.51.100.4');
        await fail(' ALICE ', 2, '198.51.100.5');
        expect((await guard.check('alice', '198.51.100.6')).locked).toBe(true);
    });

    test('100 guesses sent at the same moment are all counted and the account locks', async () => {
        await Promise.all(Array.from({ length: 100 }, (_, i) => guard.recordFailure('carol', '192.0.2.' + (i % 250))));
        expect((await guard.check('carol', '192.0.2.250')).locked).toBe(true);
        const [row] = await q("SELECT failures FROM login_guard WHERE keyName = 'user:carol'");
        expect(row.failures).toBe(100);
    });

    test('a success clears that username, so it starts counting from zero again', async () => {
        await fail('dave', 4);
        await guard.recordSuccess('dave');
        expect((await fail('dave', 4)).locked).toBe(false);
    });

    test('failures older than an hour are forgotten', async () => {
        await fail('erin', 4);
        await q("UPDATE login_guard SET windowStart = NOW() - INTERVAL 61 MINUTE WHERE keyName = 'user:erin'");
        const next = await guard.recordFailure('erin', IP);
        expect(next.failures).toBe(1);
        expect(next.locked).toBe(false);
    });

    test('the lock ends after an hour and counting starts again at 1', async () => {
        await fail('frank', 5);
        await q("UPDATE login_guard SET lockedUntil = NOW() - INTERVAL 1 SECOND WHERE keyName = 'user:frank'");
        expect((await guard.check('frank', IP)).locked).toBe(false);
        const next = await guard.recordFailure('frank', IP);
        expect(next.failures).toBe(1);
        expect(next.locked).toBe(false);
    });

    test('the lock does not shorten when the earlier failures age out (fixed one hour from the 5th)', async () => {
        await fail('gina', 5);
        await q("UPDATE login_guard SET windowStart = NOW() - INTERVAL 59 MINUTE WHERE keyName = 'user:gina'");
        expect((await guard.check('gina', IP)).locked).toBe(true);
    });

    test('one IP trying 20 wrong passwords across many usernames is locked, even for a new username', async () => {
        for (let i = 0; i < 20; i++) await guard.recordFailure('user' + i, '203.0.113.77');
        expect((await guard.check('someone-new', '203.0.113.77')).locked).toBe(true);
        expect((await guard.check('someone-new', '203.0.113.78')).locked).toBe(false);
    });

    test('a success does not clear the IP counter', async () => {
        for (let i = 0; i < 19; i++) await guard.recordFailure('u' + i, '203.0.113.88');
        await guard.recordSuccess('u1');
        await guard.recordFailure('x', '203.0.113.88');
        expect((await guard.check('y', '203.0.113.88')).locked).toBe(true);
    });
});
