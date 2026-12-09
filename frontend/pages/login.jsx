import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import "./styleSheets/theme.css"
import "./styleSheets/loginStyle.css"
import logoSrc from '../src/assets/logo.png'

function Login() {
    const navigate = useNavigate();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [challengeToken, setChallengeToken] = useState('');
    const [verificationCode, setVerificationCode] = useState('');
    const [emailCodeAvailable, setEmailCodeAvailable] = useState(false);
    const [emailCodeSent, setEmailCodeSent] = useState(false);
    const [message, setMessage] = useState('');
    const [messageClass, setMessageClass] = useState('');
    const [loading, setLoading] = useState(false);

    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

    async function onLoginSubmit(event) {
        event.preventDefault(); // Prevent the default form submission behavior
        setMessage('');
        setLoading(true);

        try {
            // send the username/password to the backend; it checks them against the database
            const response = await fetch(`${API_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });
            const data = await response.json();

            if (response.ok && data.requiresTwoFactor && data.challengeToken) {
                setChallengeToken(data.challengeToken);
                setEmailCodeAvailable(!!data.emailCodeAvailable);
                setEmailCodeSent(false);
                setMessage('Enter your authenticator code or a recovery code.');
                setMessageClass('');
                setLoading(false);
                return;
            }
            if (response.ok && data.token) {
                // save the JWT so other pages (dashboard, etc.) can prove who we are
                localStorage.setItem('token', data.token);
                setMessage("Login successful! Welcome back.");
                setMessageClass("success");
                setTimeout(() => navigate('/dashboard'), 800);
                return; // keep the button disabled while we redirect
            }
            setMessage(data.error || "Invalid username or password.");
            setMessageClass("error");
        } catch {
            setMessage("Could not reach the server.");
            setMessageClass("error");
        }
        setLoading(false);
    }

    async function onVerifyTwoFactor(event) {
        event.preventDefault();
        setMessage('');
        setLoading(true);
        try {
            const response = await fetch(`${API_URL}/login/${emailCodeSent ? 'verify-email-code' : 'verify-two-factor'}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ challengeToken, code: verificationCode }),
            });
            const data = await response.json();
            if (response.ok && data.token) {
                localStorage.setItem('token', data.token);
                navigate('/dashboard');
                return;
            }
            setMessage(data.error || 'Invalid verification code.');
            setMessageClass('error');
        } catch {
            setMessage('Could not reach the server.');
            setMessageClass('error');
        }
        setLoading(false);
    }

    async function onSendEmailCode() {
        setMessage('');
        setLoading(true);
        try {
            const response = await fetch(`${API_URL}/login/send-email-code`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ challengeToken }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not send the verification email.');
            setEmailCodeSent(true);
            setVerificationCode('');
            setMessage(data.message);
            setMessageClass('success');
        } catch (err) {
            setMessage(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message);
            setMessageClass('error');
        }
        setLoading(false);
    }

    return (
        <div className="tc-dark auth-page">
            <title>TC Pipeline | Log In</title>
            <div className="auth-card">
                <div className="auth-brand"><img src={logoSrc} alt="TC-Pipe" className="auth-logo" /></div>
                <h1>Welcome back</h1>
                <p className="auth-sub">Sign in to see your pipeline.</p>

                {!challengeToken ? <form id="loginForm" onSubmit={onLoginSubmit}>
                    <div className="input-group">
                        <label htmlFor="username" className="required">Username</label>
                        <input
                            type="text"
                            id="username"
                            autoComplete="username"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            required
                        />
                    </div>
                    <div className="input-group">
                        <label htmlFor="password" className="required">Password</label>
                        <input
                            type="password"
                            id="password"
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>
                    <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>
                        {loading ? 'Signing in…' : 'Sign In'}
                    </button>
                </form> : <form onSubmit={onVerifyTwoFactor}>
                    <div className="input-group">
                        <label htmlFor="verificationCode" className="required">
                            {emailCodeSent ? 'Email verification code' : 'Authenticator or recovery code'}
                        </label>
                        <input id="verificationCode" type="text" autoComplete="one-time-code"
                            maxLength="24" value={verificationCode}
                            onChange={e => setVerificationCode(e.target.value.toUpperCase())} required />
                    </div>
                    {emailCodeAvailable && !emailCodeSent && <button type="button" className="btn btn-ghost auth-submit"
                        onClick={onSendEmailCode} disabled={loading}>
                        {loading ? 'Sending…' : 'Send a code to my email'}
                    </button>}
                    {emailCodeSent && <button type="button" className="btn btn-ghost auth-submit" onClick={() => {
                        setEmailCodeSent(false);
                        setVerificationCode('');
                        setMessage('');
                    }}>Use authenticator or recovery code instead</button>}
                    <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>
                        {loading ? 'Verifying…' : 'Verify and Sign In'}
                    </button>
                    <button type="button" className="btn btn-ghost auth-submit" onClick={() => {
                        setChallengeToken('');
                        setVerificationCode('');
                        setEmailCodeAvailable(false);
                        setEmailCodeSent(false);
                        setMessage('');
                    }}>Back to sign in</button>
                </form>}

                {message && <div className={'auth-message ' + messageClass} role="status">{message}</div>}

                {!challengeToken && <p className="auth-switch">
                    Don&rsquo;t have an account? <Link to="/register">Register here</Link>
                </p>}
            </div>
        </div>
    );
}

export default Login
