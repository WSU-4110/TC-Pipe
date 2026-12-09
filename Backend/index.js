
const path = require('path');
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2');
const dotenv = require('dotenv');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { nanoid, customAlphabet } = require('nanoid');
const createAssistant = require('./assistant');
const createBugReports = require('./bugReports');
const createLoginGuard = require('./loginGuard');
const { waitText } = createLoginGuard;
const createEmailPdf = require('./emailPdf');
dotenv.config();

const app = express();
// Behind the Elastic Beanstalk load balancer, so req.ip is the visitor's address, not the balancer's.
// Set TRUST_PROXY=0 when running locally without a proxy.
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.use(cors());
app.use(express.json());

// file attributes
const generateFileIDKey = customAlphabet('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 6);
const API_PORT = process.env.DB_PORT;
const PORT = process.env.PORT;
const HOST = process.env.DB_HOST;
const USER = process.env.DB_USER;
const PASSWORD = process.env.DB_PASSWORD;
const DATABASE = process.env.DB_NAME || process.env.DB_DATABASE;


// ===== CONFIGURATION ===== ///
const db = mysql.createPool({
    host: HOST,
    port: API_PORT,
    user: USER,
    password: PASSWORD,
    database: DATABASE,
    dateStrings: true // return DATE columns as 'YYYY-MM-DD' strings instead of JS Dates (avoids timezone shifts)
});

const createDatabaseIfNotExists = () => {
    db.query(`CREATE TABLE IF NOT EXISTS users (
        privateID INT AUTO_INCREMENT PRIMARY KEY,
        publicID VARCHAR(255) NOT NULL UNIQUE DEFAULT '${nanoid()}',
        email VARCHAR(255) NOT NULL UNIQUE,
        username VARCHAR(255) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        firstname VARCHAR(255) NOT NULL,
        lastname VARCHAR(255) NOT NULL,
        linkedIN VARCHAR(255) default NULL,
        phoneNumber VARCHAR(255) default NULL,
        brokerageORcompany VARCHAR(255) default NULL,
        titleORrole VARCHAR(255) default NULL
        )`, (err) => {(err) ? console.error('Error creating users table:', err) : console.log('Users table created or already exists.')}
    );

    db.query(`CREATE TABLE IF NOT EXISTS transactions (
        transactionID INT AUTO_INCREMENT PRIMARY KEY,
        userID INT NOT NULL,
        fileID VARCHAR(50) NOT NULL UNIQUE,
        
        closingsThisWeek INT,
        daysToClose INT,
        deadLineType VARCHAR(255),
        dueDate DATE,
        overDueMilestones INT,

        side VARCHAR(255),
        propertyType VARCHAR(255),
        transactionType VARCHAR(255),
        stage VARCHAR(255),
        MLSNumber BIGINT,

        buyerName VARCHAR(255),
        sellerName VARCHAR(255),
        listingAgent VARCHAR(255),
        AssignedTo VARCHAR(255),

        contractDate DATE,
        closingDate DATE,
        closingTime TIME,
        EMDdueDate DATE,
        inspectionDeadline DATE,
        appraisalDeadline DATE,
        financingContingencyDeadline DATE,

        address VARCHAR(255),
        closingLocation VARCHAR(255),

        purchasePrice DECIMAL(12,2),
        listingPrice DECIMAL(12,2),
        EMDamount DECIMAL(12,2),

        titleCompanyName VARCHAR(255),
        titleCompanyContact VARCHAR(255),
        lenderName VARCHAR(255),
        lenderContact VARCHAR(255),

        riskLevel VARCHAR(255),
        nextAction VARCHAR(255),
        nextActionDue DATE,
        blocker VARCHAR(255),
        notes TEXT,

        earnestMoneyReceived TINYINT(1) NOT NULL DEFAULT 0,
        inspectionComplete TINYINT(1) NOT NULL DEFAULT 0,
        appraisalReceived TINYINT(1) NOT NULL DEFAULT 0,
        titleClear TINYINT(1) NOT NULL DEFAULT 0,
        insuranceConfirmed TINYINT(1) NOT NULL DEFAULT 0,
        clearToCloseConfirmed TINYINT(1) NOT NULL DEFAULT 0,
        FOREIGN KEY (userID) REFERENCES users(privateID) ON DELETE CASCADE
        )`, (err) => {(err) ? console.error('Error creating transactions table:', err) : console.log('Transactions table created or already exists.')}
    );

    // admins live in their own table so a normal user can never log in as an admin
    db.query(`CREATE TABLE IF NOT EXISTS admins (
        adminID INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(255) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) return console.error('Error creating admins table:', err);
            console.log('Admins table created or already exists.');
            seedFirstAdmin();
        }
    );
};

// ===== FIRST ADMIN (TEMPORARY) ===== ///
// TEMP: creates the very first admin account on startup, only if the admins table is empty.
// 1. Fill in a username and password below.
// 2. Deploy / start the server once and check the log for "First admin created".
// 3. Set the password back to '' and deploy again, so it doesn't stay in the repo.
// Once an admin exists this never runs again, so it can't overwrite anyone.
// (FIRST_ADMIN_USERNAME / FIRST_ADMIN_PASSWORD environment variables override these, if set.)
// Remove this whole section once there is a proper way to create admins.
const FIRST_ADMIN = {
    username: 'admin',
    password: '', // <-- put the first admin's password here
};

const seedFirstAdmin = async () => {
    const username = process.env.FIRST_ADMIN_USERNAME || FIRST_ADMIN.username;
    const password = process.env.FIRST_ADMIN_PASSWORD || FIRST_ADMIN.password;
    if (!username || !password) return; // nothing configured, skip

    try {
        const [rows] = await db.promise().query('SELECT COUNT(*) AS count FROM admins');
        if (rows[0].count > 0) return; // an admin already exists, never overwrite

        const hash = await bcrypt.hash(password, 10);
        await db.promise().query('INSERT INTO admins (username, password) VALUES (?, ?)', [username, hash]);
        console.log(`First admin created: ${username}`);
    } catch (err) {
        console.error('Error creating first admin:', err);
    }
};
// ===== END FIRST ADMIN ===== ///

createDatabaseIfNotExists();

// Bug reports: saves them in MySQL and emails the team (Backend/bugReports.js)
const bugReports = createBugReports({ db });
app.use(bugReports.serverErrorMiddleware); // every 5xx answer becomes an automatic report
bugReports.init();

// Login brute-force protection: 5 wrong passwords = that username is locked for 1 hour (Backend/loginGuard.js)
const loginGuard = createLoginGuard({ db });
loginGuard.init();

console.log({ PORT, HOST, USER, PORT, API_PORT, hasJWT: !!process.env.JWT_SECRET });
// ===== USER REGISTRATION / USER LOGIN ===== ///
// registration
app.post('/register', async (req, res) => {
    const { username, password, email, firstname, lastname,
            phoneNumber, linkedIn, brokerageORcompany, titleORrole } = req.body;

    if (!username || !password || !email || !firstname || !lastname) {
        return res.status(400).json({ error: 'Missing required fields' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email format' });
    }
    if (linkedIn && !/^(https?:\/\/)?(www\.)?linkedin\.com\/.*$/.test(linkedIn)) {
        return res.status(400).json({ error: 'Invalid LinkedIn URL' });
    }
    if (phoneNumber && !/^\+?[1-9]\d{1,14}$/.test(phoneNumber)) {
        return res.status(400).json({ error: 'Invalid phone number format' });
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/.test(password)) {
        return res.status(400).json({ error: 'Password must be at least 8 characters and include uppercase, lowercase, number, and special character (@$!%*?&)' });
    }

    try {
        const hash = await bcrypt.hash(password, 10);
        console.log('flag: start query');
        const [result] = await db.promise().query(
            `INSERT INTO users (publicID, username, password, email, firstname, lastname,
                                phoneNumber, linkedIN, brokerageORcompany, titleORrole)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [nanoid(), username, hash, email, firstname, lastname,
             phoneNumber, linkedIn || '', brokerageORcompany || '', titleORrole || '']
        );
        const token = jwt.sign({ userID: result.insertId }, process.env.JWT_SECRET, { expiresIn: '24h' });
        console.log('flag: user created successfully');
        const { sendWelcomeEmail } = require('./email');

        await sendWelcomeEmail(email, firstname);   

        res.status(201).json({ message: 'User created successfully', token });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'Username, email, phone number, or LinkedIn is already in use' });
        }
        console.error('Error creating user:', err);
        res.status(500).json({ error: 'Internal server error (registration)' });
    }
});

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// login
// 5 wrong passwords for the same username within an hour locks that username for an hour
app.post('/login', async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim()) {
        return res.status(400).json({ error: 'Username and password are required' });
    }
    const tooMany = (seconds) => {
        res.set('Retry-After', String(seconds));
        return res.status(429).json({
            error: `Too many failed login attempts. Please try again in ${waitText(seconds)}.`,
            retryAfterSeconds: seconds
        });
    };
    try {
        // 1. already locked? Refuse before looking at the password, so a correct guess does not help
        try {
            const lock = await loginGuard.check(username, req.ip);
            if (lock.locked) return tooMany(lock.retryAfterSeconds);
        } catch (err) {
            console.error('Login guard check failed (continuing without it):', err.message);
        }

        // 2. check the password
        const [rows] = await db.promise().query('SELECT * FROM users WHERE username = ?', [username]);
        // an unknown username is compared against a dummy hash too, so it takes as long as a wrong password
        const passwordOk = await bcrypt.compare(password, rows.length ? rows[0].password : DUMMY_HASH);
        if (!rows.length || !passwordOk) {
            // 3. wrong: count it. The answer is the same for a wrong password and an unknown username.
            let state = { locked: false };
            try {
                state = await loginGuard.recordFailure(username, req.ip);
            } catch (err) {
                console.error('Login guard could not record the failure:', err.message);
            }
            if (state.justLocked) {
                // tell the team: someone may be guessing this account's password
                bugReports.record({ source: 'auto-server', category: 'login', description: '', email: '', userAgent: req.headers['user-agent'] || '', context: '',
                    stack: '', errorName: 'LoginLockout', pageURL: '/login',
                    errorMessage: `Login locked for 1 hour after repeated wrong passwords: username "${username.trim().slice(0, 60)}" from IP ${req.ip}` }).catch(() => {});
            }
            if (state.locked) return tooMany(state.retryAfterSeconds);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // 4. correct: forget the earlier mistakes
        loginGuard.recordSuccess(username).catch(err => console.error('Login guard reset failed:', err.message));
        const token = jwt.sign({ userID: rows[0].privateID }, process.env.JWT_SECRET, { expiresIn: '24h' });
        res.json({ token });
    } catch (err) {
        console.error('Error logging in:', err);
        res.status(500).json({ error: 'Internal server error, (login)' });
    }
});

// token and authentication
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid or expired token' });
        }
        req.user = user;
        next();
    });
};

// ===== ADMIN LOGIN ===== ///
app.post('/admin/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const [rows] = await db.promise().query('SELECT * FROM admins WHERE username = ?', [username]);
        if (!rows.length || !(await bcrypt.compare(password, rows[0].password))) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        const token = jwt.sign({ adminID: rows[0].adminID, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '8h' });
        res.json({ token, username: rows[0].username });
    } catch (err) {
        console.error('Error logging in admin:', err);
        res.status(500).json({ error: 'Internal server error, (admin login)' });
    }
});

// use after authenticateToken on any admin-only route: app.get('/admin/x', authenticateToken, requireAdmin, ...)
const requireAdmin = (req, res, next) => {
    if (req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
};

// lets the admin page check that its saved token is still a valid admin token
app.get('/admin/me', authenticateToken, requireAdmin, (req, res) => {
    res.json({ adminID: req.user.adminID });
});

// ===== TRANSACTION FIELDS (shared by /newDeal and the edit route) ===== ///
// Only these columns may be filled in from a form (whitelist).
// fileID and userID are NOT here: the server decides those.
const allowedFields = [
    'side', 'propertyType', 'transactionType', 'stage', 'MLSNumber',
    'buyerName', 'sellerName', 'listingAgent', 'assignedTo',
    'contractDate', 'closingDate', 'closingTime', 'EMDdueDate', 'inspectionDeadline',
    'appraisalDeadline', 'financingContingencyDeadline',
    'address', 'closingLocation',
    'purchasePrice', 'listingPrice', 'EMDamount',
    'titleCompanyName', 'titleCompanyContact', 'lenderName', 'lenderContact',
    'riskLevel', 'nextAction', 'nextActionDue', 'blocker', 'notes'
];
const milestoneFields = [
    'earnestMoneyReceived', 'inspectionComplete', 'appraisalReceived',
    'titleClear', 'insuranceConfirmed', 'clearToCloseConfirmed'
];

// ===== USER TRANSACTION PAGE ===== ///
app.post('/transactions', authenticateToken, (req, res) => {
    const userJWT = req.user.userID;
    const { userID, fileID, address, stage, closingDate, daysToClose, riskLevel, action } = req.body;

    // grab user transactions
    db.query('SELECT * FROM transactions WHERE userID = ?', [userJWT], (err, results) => {
        if (err) {
            console.error('Error fetching transactions:', err);
            return res.status(500).json({ error: 'Internal server error (transactions page)' });
        }
        res.json(results);
    });
});

app.get('/transactions', authenticateToken, (req, res) => {
    const userJWT = req.user.userID;

    db.query('SELECT * FROM transactions WHERE userID = ?', [userJWT], (err, results) => {
        if (err) {
            console.error('Error fetching transactions:', err);
            return res.status(500).json({ error: 'Internal server error (transactions page)' });
        }
        res.json(results);
    });
});

// ----- Edit transaction ----- //
// Updates one existing deal. Only the fields that are sent get changed.
app.put('/transactions/:fileID', authenticateToken, async (req, res) => {
    const changes = {};
    for (const field of allowedFields) {
        if (field in req.body) changes[field] = req.body[field] === '' ? null : req.body[field];
    }
    for (const field of milestoneFields) {
        if (field in req.body) changes[field] = req.body[field] ? 1 : 0;
    }
    if (!Object.keys(changes).length) {
        return res.status(400).json({ error: 'Nothing to update' });
    }

    try {
        // "AND userID = ?" means you can only edit YOUR deals, even if someone guesses a fileID
        const [result] = await db.promise().query(
            'UPDATE transactions SET ? WHERE fileID = ? AND userID = ?',
            [changes, req.params.fileID, req.user.userID]
        );
        if (!result.affectedRows) {
            return res.status(404).json({ error: 'Deal not found' });
        }

        // send back the saved row so the page can show it right away
        const [rows] = await db.promise().query(
            'SELECT * FROM transactions WHERE fileID = ? AND userID = ?',
            [req.params.fileID, req.user.userID]
        );
        res.json(rows[0]);
    } catch (err) {
        console.error('Error updating deal:', err);
        res.status(500).json({ error: 'Internal server error (edit deal)' });
    }
});

// ----- Delete transaction ----- //
// removes a transaction
app.delete('/transactions/:fileID', authenticateToken, async (req, res) => {
    try {
        const [result] = await db.promise().query(
            'DELETE FROM transactions WHERE fileID = ? AND userID = ?',
            [req.params.fileID, req.user.userID]
        );
        if (!result.affectedRows) {
            return res.status(404).json({ error: 'Deal not found' });
        }
        res.json({ message: 'Deal deleted', fileID: req.params.fileID });
    } catch (err) {
        console.error('Error deleting deal:', err);
        res.status(500).json({ error: 'Internal server error (delete deal)' });
    }
});


// ===== DASHBOARD PAGE ===== ///
app.post('/dashboard', authenticateToken, (req, res) => {
    const userJWT = req.user.userID;
    const { userID, fileID, address, stage, closingDate, closingsThisWeek, daysToClose, deadlineType, dueDate, overDueMilestones, riskLevel, action } = req.body;

    db.query('SELECT * FROM transactions WHERE userID = ?', [userJWT], (err, results) => {
        if (err) {
            console.error('Error fetching dashboard data:', err);
            return res.status(500).json({ error: 'Internal server error (dashboard)' });
        }
        res.json(results);
    });
})

// ===== New Deal ===== ///
// The token tells us WHO is adding the deal (req.user.userID), so the deal is
// always saved under the logged-in user, never under an ID the browser sends.
app.post('/newDeal', authenticateToken, async (req, res) => {
    const userJWT = req.user.userID;

    // Generate a fileID like 26_11_17-TC-AB12CD if the user left File ID blank
    const generateFileID = () => {
        const datePrefix = new Date().toISOString().slice(2, 10).replace(/-/g, '_');
        return `${datePrefix}-TC-${generateFileIDKey()}`;
    };

    // Build { columnName: value } for the INSERT; empty strings become NULL
    // (MySQL rejects '' for DATE / DECIMAL columns)
    const fileID = (req.body.fileID || '').trim() || generateFileID();
    const newDeal = { userID: userJWT, fileID };
    for (const field of allowedFields) {
        const value = req.body[field];
        newDeal[field] = (value === '' || value === undefined) ? null : value;
    }
    for (const field of milestoneFields) {
        newDeal[field] = req.body[field] ? 1 : 0;
    }

    try {
        // "INSERT ... SET ?" lets mysql2 turn the object into `col1 = ?, col2 = ?, ...`
        // so the column list and values can never get out of sync
        await db.promise().query('INSERT INTO transactions SET ?', [newDeal]);
        res.status(201).json({ message: 'New deal created successfully', fileID });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: `File ID ${fileID} already exists` });
        }
        console.error('Error creating new deal:', err);
        res.status(500).json({ error: 'Internal server error (new Deal)' });
    }
});



// ===== Settings Page ===== ///
// load the logged-in user's profile (never the password)
app.get('/settings', authenticateToken, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `SELECT username, email, firstname, lastname, phoneNumber, linkedIN, brokerageORcompany, titleORrole
             FROM users WHERE privateID = ?`,
            [req.user.userID]
        );
        if (!rows.length) return res.status(404).json({ error: 'User not found' });
        res.json(rows[0]);
    } catch (err) {
        console.error('Error loading user settings:', err);
        res.status(500).json({ error: 'Internal server error (settings)' });
    }
});

// update the profile fields only. Username and password are NOT changed here
// (a password change should be its own form that checks the old password and bcrypt-hashes the new one)
app.post('/settings', authenticateToken, async (req, res) => {
    const { email, firstname, lastname, linkedIN, phoneNumber, brokerageORcompany, titleORrole } = req.body;

    if (!email || !firstname) {
        return res.status(400).json({ error: 'Name and email are required' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email format' });
    }
    if (linkedIN && !/^(https?:\/\/)?(www\.)?linkedin\.com\/.*$/.test(linkedIN)) {
        return res.status(400).json({ error: 'Invalid LinkedIn URL' });
    }

    try {
        await db.promise().query(
            `UPDATE users SET email = ?, firstname = ?, lastname = ?, linkedIN = ?, phoneNumber = ?,
                              brokerageORcompany = ?, titleORrole = ?
             WHERE privateID = ?`,
            [email, firstname, lastname || '', linkedIN || '', phoneNumber || null,
             brokerageORcompany || '', titleORrole || '', req.user.userID]
        );
        res.json({ message: 'User settings updated successfully' });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'That email is already used by another account' });
        }
        console.error('Error updating user settings:', err);
        res.status(500).json({ error: 'Internal server error (settings)' });
    }
});

// ===== Chatbot ===== ///
// POST /assistant answers help questions (needs the login token like the other routes)
app.use('/assistant', createAssistant({ authenticateToken }).router);

// ===== Email a transaction as a PDF ===== ///
// POST /transactions/:fileID/email-pdf  sends the deal as a PDF attachment (needs SMTP_* env vars, see emailPdf.js)
// POST /transactions/:fileID/pdf        returns the same PDF with the email info on top, to view or download
app.use('/transactions', createEmailPdf({ db, authenticateToken }).router);

// ===== Bug reports ===== ///
// POST /bug-reports sends a report (login optional), GET /bug-reports lists them (admin key).
// Must come before the catch-all below, or GET /bug-reports would return the React page.
app.use('/bug-reports', bugReports.router);
process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
    bugReports.record({ source: 'auto-server', category: 'other', description: '', email: '', userAgent: '', context: '', stack: String(reason && reason.stack || '').slice(0, 4000),
        errorName: 'UnhandledRejection', errorMessage: String(reason && reason.message || reason).slice(0, 500), pageURL: 'server' }).catch(() => {});
});

// Serve React frontend
app.use(express.static(path.join(__dirname, 'frontend/dist')));

// Catch-all for React Router
app.get(/.*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'frontend/dist', 'index.html'));
});

app.use(bugReports.errorHandler); // must stay after all routes

// ===== Start the server ===== ///
const server = app.listen(PORT, () => { 
    console.log(`Server is running on port ${PORT}`);
});

app.get('/', (req, res) => res.status(200).send('OK'));






app.delete('/account', authenticateToken, async (req, res) => {
    const { password } = req.body;

    if (!password) {
        return res.status(400).json({ error: 'Password is required to delete your account' });
    }

    try {
        const [rows] = await db.promise().query(
            'SELECT * FROM users WHERE privateID = ?', [req.user.userID]
        );
        if (!rows.length) return res.status(404).json({ error: 'User not found' });

        const valid = await bcrypt.compare(password, rows[0].password);
        if (!valid) return res.status(401).json({ error: 'Incorrect password' });

        // ON DELETE CASCADE handles transactions automatically
        await db.promise().query(
            'DELETE FROM users WHERE privateID = ?', [req.user.userID]
        );

        res.json({ message: 'Account deleted successfully' });
    } catch (err) {
        console.error('Error deleting account:', err);
        res.status(500).json({ error: 'Internal server error (delete account)' });
    }

    
});

// lets the tests start and stop the server
module.exports = { app, server };