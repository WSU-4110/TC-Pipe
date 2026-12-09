import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import "./styleSheets/style.css";
import "./styleSheets/theme.css";
import "./styleSheets/settings.css";
import TopNav from "./components/TopNav.jsx";
import Assistant from "./components/Assistant.jsx";
import { loadData, saveData } from "./scripts/app.js";

// ======================== FIELDS (as data, like newDeal.jsx) ========================= //
// Profile keys match what the rest of the app reads from localStorage 'tcSettings'
// (TopNav initials, dashboard greeting, email signature in app.js).
const PROFILE_FIELDS = [
    { name: 'fullName',           label: 'Full Name',          type: 'text',  placeholder: 'First Last', required: true },
    { name: 'email',              label: 'Email',              type: 'email', placeholder: 'you@example.com', required: true },
    { name: 'phoneNumber',        label: 'Phone',              type: 'tel',   placeholder: '+15550000000' },
    { name: 'companyOrBrokerage', label: 'Company / Brokerage', type: 'text',  placeholder: 'Your brokerage' },
    { name: 'titleOrRole',        label: 'Title / Role',       type: 'text',  placeholder: 'Transaction Coordinator' },
    { name: 'linkedInUrl',        label: 'LinkedIn URL',       type: 'url',   placeholder: 'https://linkedin.com/in/...' },
];

// Deal Defaults keys are the New Deal form's field names, so newDeal.jsx can
// drop them straight into its starting state.
const DEFAULT_FIELDS = [
    { name: 'titleCompanyName',    label: 'Default Title Company',  placeholder: 'ABC Title Co.' },
    { name: 'titleCompanyContact', label: 'Default Title Contact',  placeholder: 'Jane Smith' },
    { name: 'lenderName',          label: 'Default Lender',         placeholder: 'First National Bank' },
    { name: 'lenderContact',       label: 'Default Lender Contact', placeholder: 'John Doe' },
    { name: 'assignedTo',          label: 'Default Assigned To',    placeholder: 'Your name or team member', full: true },
];

const EMPTY_PROFILE = Object.fromEntries(PROFILE_FIELDS.map(f => [f.name, '']));
const EMPTY_DEFAULTS = Object.fromEntries(DEFAULT_FIELDS.map(f => [f.name, '']));
const DEFAULT_PREFS = { emailNotifications: false, deadlineReminderDays: '3' };

const initialsOf = name =>
    name.trim() ? name.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() : '?';

// backend row (users table columns) -> form keys
const fromBackend = u => ({
    fullName: [u.firstname, u.lastname].filter(Boolean).join(' '),
    email: u.email || '',
    phoneNumber: u.phoneNumber || '',
    companyOrBrokerage: u.brokerageORcompany || '',
    titleOrRole: u.titleORrole || '',
    linkedInUrl: u.linkedIN || '',
});

// form keys -> backend (users table columns). "Ana Maria Ruiz" -> first "Ana", last "Maria Ruiz"
const toBackend = p => {
    const [firstname, ...rest] = p.fullName.trim().split(/\s+/);
    return {
        firstname,
        lastname: rest.join(' '),
        email: p.email.trim(),
        phoneNumber: p.phoneNumber.trim(),
        brokerageORcompany: p.companyOrBrokerage.trim(),
        titleORrole: p.titleOrRole.trim(),
        linkedIN: p.linkedInUrl.trim(),
    };
};

// ======================== ONE INPUT ========================= //
function FormGroup({ field, value, onChange }) {
    return (
        <div className={'form-group' + (field.full ? ' full' : '')}>
            <label htmlFor={field.name}>{field.label}</label>
            <input
                type={field.type || 'text'}
                id={field.name}
                name={field.name}
                value={value}
                onChange={onChange}
                placeholder={field.placeholder}
                required={field.required}
            />
        </div>
    );
}

// ======================== SETTINGS PAGE ========================= //
function Settings() {
    const navigate = useNavigate();
    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

    // Start from what's saved in this browser, then replace the profile with the
    // backend's copy once it loads. (A function passed to useState only runs once.)
    const [profile, setProfile] = useState(() => ({ ...EMPTY_PROFILE, ...(loadData('tcSettings') || {}) }));
    const [defaults, setDefaults] = useState(() => ({ ...EMPTY_DEFAULTS, ...(loadData('tcDealDefaults') || {}) }));
    const [prefs, setPrefs] = useState(() => ({ ...DEFAULT_PREFS, ...(loadData('tcPreferences') || {}) }));
    const [username, setUsername] = useState('');
    const [savingProfile, setSavingProfile] = useState(false);
    const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
    const [twoFactorSetup, setTwoFactorSetup] = useState(null);
    const [twoFactorRecoveryCodes, setTwoFactorRecoveryCodes] = useState([]);
    const [twoFactorPassword, setTwoFactorPassword] = useState('');
    const [twoFactorCode, setTwoFactorCode] = useState('');
    const [savingTwoFactor, setSavingTwoFactor] = useState(false);

    // delete-account modal
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [deletePassword, setDeletePassword] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    // ======================== TOAST MESSAGE ========================= //
    const [toast, setToast] = useState({ message: '', type: 'success', show: false });
    const toastTimer = useRef(null);
    const showToast = (message, type = 'success') => {
        setToast({ message, type, show: true });
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(t => ({ ...t, show: false })), 3000);
    };
    // clear the timer if the user leaves the page while a toast is showing
    useEffect(() => () => clearTimeout(toastTimer.current), []);

    // keeps the auth check + headers in one place
    const authHeaders = () => {
        const token = localStorage.getItem('token');
        if (!token) return null;
        return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` };
    };
    const logoutIfRejected = (response) => {
        if (response.status === 401 || response.status === 403) {
            localStorage.removeItem('token');
            navigate('/login');
            return true;
        }
        return false;
    };

    // ======================== LOAD PROFILE FROM BACKEND ========================= //
    useEffect(() => {
        let ignore = false;

        const load = async () => {
            const token = localStorage.getItem('token');
            if (!token) {
                navigate('/login');
                return;
            }
            try {
                const response = await fetch(`${API_URL}/settings`, {
                    headers: { 'Authorization': `Bearer ${token}` },
                });
                if (response.status === 401 || response.status === 403) {
                    localStorage.removeItem('token');
                    navigate('/login');
                    return;
                }
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Could not load your profile.');
                if (ignore) return;
                const loaded = fromBackend(data);
                setProfile(loaded);
                setUsername(data.username || '');
                saveData('tcSettings', loaded); // keep the browser copy in sync for TopNav / greeting / emails
                const twoFactorResponse = await fetch(`${API_URL}/settings/two-factor`, {
                    headers: { 'Authorization': `Bearer ${token}` },
                });
                if (!twoFactorResponse.ok) throw new Error('Could not load two-factor status.');
                const twoFactorData = await twoFactorResponse.json();
                if (!ignore) setTwoFactorEnabled(twoFactorData.enabled);
            } catch (err) {
                console.error('Error loading settings:', err);
                if (!ignore) showToast('Could not load your profile from the server.', 'error');
            }
        };

        load();
        return () => { ignore = true; };
    }, [API_URL, navigate]);

    // ======================== SAVE: PROFILE (backend) ========================= //
    const saveProfile = async (e) => {
        e.preventDefault(); // the browser already checked the required fields + email format
        const headers = authHeaders();
        if (!headers) {
            navigate('/login');
            return;
        }

        setSavingProfile(true);
        try {
            const response = await fetch(`${API_URL}/settings`, {
                method: 'POST',
                headers,
                body: JSON.stringify(toBackend(profile)),
            });
            if (logoutIfRejected(response)) return;
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Save failed.');

            saveData('tcSettings', profile); // TopNav re-renders with the new initials
            showToast('Profile saved.', 'success');
        } catch (err) {
            showToast(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message, 'error');
        } finally {
            setSavingProfile(false);
        }
    };

    const submitTwoFactor = async (e, action) => {
        e.preventDefault();
        const headers = authHeaders();
        if (!headers) return navigate('/login');
        setSavingTwoFactor(true);
        try {
            const body = action === 'setup'
                ? { password: twoFactorPassword }
                : { password: twoFactorPassword, code: twoFactorCode };
            const response = await fetch(`${API_URL}/settings/two-factor/${action}`, {
                method: 'POST', headers, body: JSON.stringify(body),
            });
            const data = await response.json();
            if (response.status === 403) {
                logoutIfRejected(response);
                return;
            }
            if (!response.ok) throw new Error(data.error || 'Two-factor request failed.');

            if (action === 'setup') {
                setTwoFactorSetup({ qrCode: data.qrCode, secret: data.secret });
            } else if (action === 'enable') {
                localStorage.setItem('token', data.token);
                setTwoFactorEnabled(true);
                setTwoFactorSetup(null);
                setTwoFactorRecoveryCodes(data.recoveryCodes);
                setTwoFactorPassword('');
                setTwoFactorCode('');
            } else {
                setTwoFactorEnabled(false);
                setTwoFactorRecoveryCodes([]);
                setTwoFactorPassword('');
                setTwoFactorCode('');
            }
            showToast(`Two-factor authentication ${action === 'disable' ? 'disabled' : action === 'enable' ? 'enabled' : 'setup started'}.`);
        } catch (err) {
            showToast(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message, 'error');
        } finally {
            setSavingTwoFactor(false);
        }
    };

    // ======================== SAVE: DEAL DEFAULTS + PREFERENCES (this browser) ========================= //
    const saveDefaults = (e) => {
        e.preventDefault();
        const trimmed = Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, v.trim()]));
        saveData('tcDealDefaults', trimmed);
        showToast('Deal defaults saved.', 'success');
    };

    // ======================== DELETE ACCOUNT ========================= //
    const deleteAccount = async () => {
        if (!deletePassword) {
            setDeleteError('Please enter your password to confirm.');
            return;
        }
        const headers = authHeaders();
        if (!headers) { navigate('/login'); return; }

        setDeleting(true);
        setDeleteError('');
        try {
            const response = await fetch(`${API_URL}/account`, {
                method: 'DELETE',
                headers,
                body: JSON.stringify({ password: deletePassword }),
            });
            const data = await response.json();
            if (!response.ok) {
                // Wrong password or server error — show the message, stay on the modal
                setDeleteError(data.error || 'Something went wrong. Try again.');
                setDeleting(false);
                return;
            }
            // Success: wipe the token and send them to login
            localStorage.removeItem('token');
            navigate('/login');
        } catch {
            setDeleteError('Could not reach the server.');
            setDeleting(false);
        }
    };

    // preferences save as soon as they change (no Save button, like Julian's page)
    const changePref = (name, value) => {
        const next = { ...prefs, [name]: value };
        setPrefs(next);
        saveData('tcPreferences', next);
        showToast('Preferences saved.', 'success');
    };

    // one change handler per form: `name` says which key to update
    const onProfileChange = e => setProfile(p => ({ ...p, [e.target.name]: e.target.value }));
    const onDefaultsChange = e => setDefaults(d => ({ ...d, [e.target.name]: e.target.value }));

    // ======================== SETTINGS UI ========================= //
    return (
        <div className="tc-dark st-page">
            <TopNav />

            <div className="page-wrap">
                <div className="page-header">
                    <h1>Settings</h1>
                    <p>Manage your profile, preferences, and deal defaults.</p>
                </div>

                {/* ---------- PROFILE ---------- */}
                <form className="settings-card" onSubmit={saveProfile}>
                    <div className="settings-card-header">
                        <h2>Profile</h2>
                        <p>Your name and contact info, used in the nav, the dashboard greeting and your email signature.</p>
                    </div>

                    <div className="profile-photo-row">
                        <div className="photo-circle" aria-hidden="true">{initialsOf(profile.fullName)}</div>
                        <div className="photo-actions">
                            <strong>{profile.fullName || 'Your name'}</strong>
                            <p>{username ? '@' + username : 'Signed in'}</p>
                        </div>
                    </div>

                    <div className="form-grid">
                        {PROFILE_FIELDS.map(f => (
                            <FormGroup key={f.name} field={f} value={profile[f.name]} onChange={onProfileChange} />
                        ))}
                    </div>

                    <div className="save-row">
                        <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                            {savingProfile ? <><span className="spin"></span> Saving…</> : 'Save Profile'}
                        </button>
                    </div>
                </form>

                <section className="settings-card">
                    <div className="settings-card-header">
                        <h2>Two-Factor Authentication</h2>
                        <p>Use an authenticator app to add a sign-in verification step. Email codes are also available when SMTP is configured.</p>
                    </div>
                    <p className="two-factor-status">
                        Status: <strong>{twoFactorEnabled ? 'Enabled' : 'Not enabled'}</strong>
                    </p>
                    {twoFactorEnabled ? (
                        <form onSubmit={e => submitTwoFactor(e, 'disable')}>
                            <div className="form-grid">
                                <div className="form-group">
                                    <label htmlFor="twoFactorDisablePassword">Current password</label>
                                    <input id="twoFactorDisablePassword" type="password" autoComplete="current-password"
                                        value={twoFactorPassword} onChange={e => setTwoFactorPassword(e.target.value)} required />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="twoFactorDisableCode">Current authenticator code</label>
                                    <input id="twoFactorDisableCode" inputMode="numeric" autoComplete="one-time-code"
                                        pattern="[0-9]{6}" maxLength="6" value={twoFactorCode}
                                        onChange={e => setTwoFactorCode(e.target.value.replace(/\D/g, ''))} required />
                                </div>
                            </div>
                            <div className="save-row">
                                <button type="submit" className="btn btn-ghost" disabled={savingTwoFactor}>
                                    {savingTwoFactor ? 'Disabling…' : 'Disable Two-Factor'}
                                </button>
                            </div>
                        </form>
                    ) : twoFactorSetup ? (
                        <form onSubmit={e => submitTwoFactor(e, 'enable')}>
                            <p>Scan this QR code with Google Authenticator, Microsoft Authenticator, or another TOTP app.</p>
                            <img className="two-factor-qr" src={twoFactorSetup.qrCode} alt="Authenticator setup QR code" />
                            <p>If you can’t scan it, enter this setup key manually:</p>
                            <code className="two-factor-secret">{twoFactorSetup.secret}</code>
                            <div className="form-group">
                                <label htmlFor="twoFactorEnableCode">Six-digit authenticator code</label>
                                <input id="twoFactorEnableCode" inputMode="numeric" autoComplete="one-time-code"
                                    pattern="[0-9]{6}" maxLength="6" value={twoFactorCode}
                                    onChange={e => setTwoFactorCode(e.target.value.replace(/\D/g, ''))} required />
                            </div>
                            <div className="save-row">
                                <button type="button" className="btn btn-ghost" onClick={() => setTwoFactorSetup(null)}>Cancel</button>
                                <button type="submit" className="btn btn-primary" disabled={savingTwoFactor}>
                                    {savingTwoFactor ? 'Verifying…' : 'Verify and Enable'}
                                </button>
                            </div>
                        </form>
                    ) : (
                        <form onSubmit={e => submitTwoFactor(e, 'setup')}>
                            <div className="form-group">
                                <label htmlFor="twoFactorSetupPassword">Confirm your password to set up</label>
                                <input id="twoFactorSetupPassword" type="password" autoComplete="current-password"
                                    value={twoFactorPassword} onChange={e => setTwoFactorPassword(e.target.value)} required />
                            </div>
                            <div className="save-row">
                                <button type="submit" className="btn btn-primary" disabled={savingTwoFactor}>
                                    {savingTwoFactor ? 'Preparing…' : 'Set Up Authenticator'}
                                </button>
                            </div>
                        </form>
                    )}
                    {twoFactorRecoveryCodes.length > 0 && (
                        <div className="two-factor-recovery" role="status">
                            <strong>Save these recovery codes now. They are shown only once.</strong>
                            <ul>{twoFactorRecoveryCodes.map(code => (
                                <li key={code}><code>{code.match(/.{1,4}/g).join('-')}</code></li>
                            ))}</ul>
                        </div>
                    )}
                </section>

                {/* ---------- DEAL DEFAULTS ---------- */}
                <form className="settings-card" onSubmit={saveDefaults}>
                    <div className="settings-card-header">
                        <h2>Deal Defaults</h2>
                        <p>Pre-fill these fields whenever you create a new deal.</p>
                    </div>

                    <div className="form-grid">
                        {DEFAULT_FIELDS.map(f => (
                            <FormGroup key={f.name} field={f} value={defaults[f.name]} onChange={onDefaultsChange} />
                        ))}
                    </div>

                    <div className="save-row">
                        <span className="note">Saved in this browser.</span>
                        <button type="submit" className="btn btn-primary">Save Defaults</button>
                    </div>
                </form>

                {/* ---------- PREFERENCES ---------- */}
                <div className="settings-card">
                    <div className="settings-card-header">
                        <h2>Preferences</h2>
                        <p>Notifications and app behavior. Saved in this browser.</p>
                    </div>

                    <div className="toggle-row">
                        <div>
                            <div className="toggle-label" id="emailNotificationsLabel">Email Notifications</div>
                            <div className="toggle-desc">Receive deal updates and reminders by email.</div>
                        </div>
                        <label className="toggle">
                            <input
                                type="checkbox"
                                aria-labelledby="emailNotificationsLabel"
                                checked={prefs.emailNotifications}
                                onChange={e => changePref('emailNotifications', e.target.checked)}
                            />
                            <span className="slider"></span>
                        </label>
                    </div>

                    <div className="toggle-row">
                        <div>
                            <div className="toggle-label" id="reminderLabel">Deadline Reminder</div>
                            <div className="toggle-desc">Days before a deadline to send a reminder.</div>
                        </div>
                        <select
                            aria-labelledby="reminderLabel"
                            value={prefs.deadlineReminderDays}
                            onChange={e => changePref('deadlineReminderDays', e.target.value)}
                        >
                            {['1', '2', '3', '5', '7'].map(d => <option key={d} value={d}>{d} day{d === '1' ? '' : 's'}</option>)}
                        </select>
                    </div>
                </div>

                {/* ---------- DANGER ZONE ---------- */}
                <div className="settings-card danger-zone">
                    <div className="settings-card-header">
                        <h2>Danger Zone</h2>
                        <p>Permanently delete your account and every deal associated with it. This cannot be undone.</p>
                    </div>
                    <div className="save-row">
                        <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => { setDeletePassword(''); setDeleteError(''); setShowDeleteModal(true); }}
                        >
                            Delete Account
                        </button>
                    </div>
                </div>
            </div>

            {/* ---------- DELETE ACCOUNT MODAL ---------- */}
            {showDeleteModal && (
                <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="delModalTitle">
                    <div className="modal-box">
                        <h3 id="delModalTitle">Delete Your Account?</h3>
                        <p>
                            This will permanently remove your account and all associated deals.
                            There is no way to recover this data.
                        </p>
                        <input
                            type="password"
                            className="modal-input"
                            placeholder="Enter your password to confirm"
                            value={deletePassword}
                            onChange={e => { setDeletePassword(e.target.value); setDeleteError(''); }}
                            autoFocus
                        />
                        {deleteError && <p className="modal-error">{deleteError}</p>}
                        <div className="modal-actions">
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setShowDeleteModal(false)}
                                disabled={deleting}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="btn btn-danger"
                                onClick={deleteAccount}
                                disabled={deleting}
                            >
                                {deleting ? <><span className="spin"></span> Deleting…</> : 'Yes, Delete My Account'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div id="toast" className={(toast.show ? 'show ' : '') + toast.type} role="status" aria-live="polite">
                {toast.message}
            </div>

            <Assistant />
        </div>
    );
}

export default Settings;