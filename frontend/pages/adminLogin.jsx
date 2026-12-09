import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import "./styleSheets/theme.css"
import "./styleSheets/loginStyle.css"

// Admin sign-in. Uses its own backend route (/admin/login) and its own
// localStorage key (adminToken) so it never mixes with a normal user's session.
function AdminLogin() {
    const navigate = useNavigate();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [message, setMessage] = useState('');
    const [messageClass, setMessageClass] = useState('');
    const [loading, setLoading] = useState(false);

    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

    async function onAdminLoginSubmit(event) {
        event.preventDefault();
        setMessage('');
        setLoading(true);

        try {
            const response = await fetch(`${API_URL}/admin/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });
            const data = await response.json();

            if (response.ok && data.token) {
                localStorage.setItem('adminToken', data.token);
                setMessage("Signed in as admin.");
                setMessageClass("success");
                setTimeout(() => navigate('/admin'), 600);
                return;
            }
            setMessage(data.error || "Invalid username or password.");
            setMessageClass("error");
        } catch {
            setMessage("Could not reach the server.");
            setMessageClass("error");
        }
        setLoading(false);
    }

    return (
        <div className="tc-dark auth-page">
            <title>TC Pipeline | Admin Log In</title>
            <div className="auth-card">
                <div className="auth-brand">TC<span>Pipeline</span></div>
                <h1>Admin sign in</h1>
                <p className="auth-sub">Restricted area. Admin accounts only.</p>

                <form id="adminLoginForm" onSubmit={onAdminLoginSubmit}>
                    <div className="input-group">
                        <label htmlFor="adminUsername" className="required">Username</label>
                        <input
                            type="text"
                            id="adminUsername"
                            autoComplete="username"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            required
                        />
                    </div>
                    <div className="input-group">
                        <label htmlFor="adminPassword" className="required">Password</label>
                        <input
                            type="password"
                            id="adminPassword"
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>
                    <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>
                        {loading ? 'Signing in…' : 'Sign In as Admin'}
                    </button>
                </form>

                {message && <div className={'auth-message ' + messageClass} role="status">{message}</div>}

                <p className="auth-switch">
                    Not an admin? <Link to="/login">Go to the regular login</Link>
                </p>
            </div>
        </div>
    );
}

export default AdminLogin
