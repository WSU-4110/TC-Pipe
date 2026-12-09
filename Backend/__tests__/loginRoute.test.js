// Tests POST /login with the real index.js, a fake database and a simple in-memory loginGuard.
// (The SQL inside loginGuard is tested separately against a real MySQL in loginGuard.sql.test.js.)
const bcrypt = require('bcrypt');

const state = { reports: [], failures: {}, locked: {}, resets: [], twoFactorEnabled: false };

jest.mock('mysql2', () => {
    const pass = require('bcrypt').hashSync('Correct#Pass1', 4);
    const users = [{ privateID: 7, username: 'alice', password: pass }];
    const pool = {
        query(sql, params, cb) {
            if (typeof params === 'function') { cb = params; params = []; }
            setImmediate(() => {
                if (/INSERT INTO bug_reports/.test(sql)) { global.__reports.push(params); return cb(null, {}); }
                cb(null, []);
            });
        },
        promise() {
            return {
                query: async (sql, params) => {
                    if (/FROM user_two_factor/.test(sql)) {
                        return [state.twoFactorEnabled ? [{ enabled: 1, authVersion: 1 }] : []];
                    }
                    return [users.filter(u => u.username.toLowerCase() === String(params[0]).toLowerCase())];
                }
            };
        }
    };
    return { createPool: () => pool };
});

// Same interface as loginGuard.js, same rule (5 failures = locked for 3600 s), but in memory
jest.mock('../loginGuard.js', () => {
    const real = jest.requireActual('../loginGuard.js');
    const factory = () => ({
        init: async () => {},
        check: async (u) => { const k = real.userKey(u); return state.locked[k] ? { locked: true, retryAfterSeconds: 3600 } : { locked: false, retryAfterSeconds: 0 }; },
        recordFailure: async (u) => {
            const k = real.userKey(u);
            state.failures[k] = (state.failures[k] || 0) + 1;
            if (state.failures[k] >= 5) state.locked[k] = true;
            return { locked: !!state.locked[k], justLocked: state.failures[k] === 5, failures: state.failures[k], retryAfterSeconds: 3600 };
        },
        recordSuccess: async (u) => { const k = real.userKey(u); delete state.failures[k]; state.resets.push(k); }
    });
    Object.assign(factory, real);
    return factory;
});

let server, base;
beforeAll(async () => {
    global.__reports = state.reports;
    process.env.PORT = '0';
    process.env.JWT_SECRET = 'test-secret';
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    ({ server } = require('../index.js'));
    await new Promise(r => (server.listening ? r() : server.once('listening', r)));
    base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise(r => server.close(r)));
beforeEach(() => {
    state.failures = {};
    state.locked = {};
    state.resets = [];
    state.reports.length = 0;
    state.twoFactorEnabled = false;
});

const login = (username, password) => fetch(base + '/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password })
});

describe('POST /login with brute-force protection', () => {
    test('correct password gives a token', async () => {
        const res = await login('alice', 'Correct#Pass1');
        expect(res.status).toBe(200);
        expect((await res.json()).token).toBeTruthy();
    });

    test('an enabled second factor returns a short-lived challenge instead of an access token', async () => {
        state.twoFactorEnabled = true;
        const res = await login('alice', 'Correct#Pass1');
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(body.requiresTwoFactor).toBe(true);
        expect(body.challengeToken).toBeTruthy();
        expect(body.token).toBeUndefined();

        const protectedResponse = await fetch(base + '/settings', {
            headers: { Authorization: `Bearer ${body.challengeToken}` },
        });
        expect(protectedResponse.status).toBe(403);
    });

    test('wrong password gives 401 Invalid credentials', async () => {
        const res = await login('alice', 'nope');
        expect(res.status).toBe(401);
        expect((await res.json()).error).toBe('Invalid credentials');
    });

    test('an unknown username gets exactly the same answer as a wrong password', async () => {
        const a = await login('alice', 'nope');
        const b = await login('nobody', 'nope');
        expect(b.status).toBe(a.status);
        expect(await b.json()).toEqual(await a.json());
    });

    test('the 5th wrong password locks the username with 429 and an hour wait', async () => {
        for (let i = 0; i < 4; i++) expect((await login('alice', 'bad' + i)).status).toBe(401);
        const fifth = await login('alice', 'bad4');
        expect(fifth.status).toBe(429);
        expect(fifth.headers.get('retry-after')).toBe('3600');
        const body = await fifth.json();
        expect(body.error).toContain('try again in 1 hour');
        expect(body.retryAfterSeconds).toBe(3600);
    });

    test('while locked even the CORRECT password is refused', async () => {
        for (let i = 0; i < 5; i++) await login('alice', 'bad' + i);
        const res = await login('alice', 'Correct#Pass1');
        expect(res.status).toBe(429);
        expect((await res.json()).token).toBeUndefined();
    });

    test('the lock is per username: a different user is not affected', async () => {
        for (let i = 0; i < 5; i++) await login('alice', 'bad' + i);
        expect((await login('bob', 'whatever')).status).toBe(401);
    });

    test('upper/lower case and spaces count as the same username', async () => {
        for (let i = 0; i < 3; i++) await login('Alice', 'bad');
        for (let i = 0; i < 2; i++) await login('  ALICE ', 'bad');
        expect((await login('alice', 'Correct#Pass1')).status).toBe(429);
    });

    test('a successful login clears the earlier failures', async () => {
        for (let i = 0; i < 4; i++) await login('alice', 'bad');
        expect((await login('alice', 'Correct#Pass1')).status).toBe(200);
        await new Promise(r => setTimeout(r, 20));
        expect(state.resets).toContain('user:alice');
        for (let i = 0; i < 4; i++) expect((await login('alice', 'bad')).status).toBe(401);
    });

    // Boundary and unfriendly-input tests added in the boundary-tests PR
    test('4 wrong passwords do NOT lock: the correct password still works on the 5th try', async () => {
        for (let i = 0; i < 4; i++) expect((await login('alice', 'bad' + i)).status).toBe(401);
        expect(state.locked['user:alice']).toBeUndefined();
        expect((await login('alice', 'Correct#Pass1')).status).toBe(200);
    });

    test('a 6th attempt on a locked username stays 429 and is not a second lock event', async () => {
        for (let i = 0; i < 5; i++) await login('alice', 'bad' + i);
        const sixth = await login('alice', 'bad5');
        expect(sixth.status).toBe(429);
        expect(sixth.headers.get('retry-after')).toBe('3600');
    });

    test('a very long wrong password is a normal 401, not a crash', async () => {
        const res = await login('alice', 'x'.repeat(10000));
        expect(res.status).toBe(401);
    });

    test('an empty-string password is a 400 and is not counted as a guess', async () => {
        for (let i = 0; i < 6; i++) expect((await login('alice', '')).status).toBe(400);
        expect((await login('alice', 'Correct#Pass1')).status).toBe(200);
    });

    test('locking an account sends one automatic report to the team', async () => {
        for (let i = 0; i < 7; i++) await login('alice', 'bad' + i);
        await new Promise(r => setTimeout(r, 50));
        expect(state.reports).toHaveLength(1);
        const row = state.reports[0].join(' ');
        expect(row).toContain('LoginLockout');
        expect(row).toContain('username "alice"');
    });

    test('missing username or password is a 400, not counted as a guess', async () => {
        const res = await fetch(base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alice' }) });
        expect(res.status).toBe(400);
        expect(state.failures).toEqual({});
    });
});
