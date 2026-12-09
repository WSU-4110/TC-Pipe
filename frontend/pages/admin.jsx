import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import "./styleSheets/theme.css"
import "./styleSheets/loginStyle.css"

// Placeholder admin page: checks the saved admin token with the backend and
// sends you to /admin/login if it is missing or invalid. Admin tools go here.
function Admin() {
    const navigate = useNavigate();
    const [checked, setChecked] = useState(false);

    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

    useEffect(() => {
        const token = localStorage.getItem('adminToken');
        if (!token) {
            navigate('/admin/login', { replace: true });
            return;
        }
        fetch(`${API_URL}/admin/me`, { headers: { Authorization: `Bearer ${token}` } })
            .then((res) => {
                if (!res.ok) throw new Error('not admin');
                setChecked(true);
            })
            .catch(() => {
                localStorage.removeItem('adminToken');
                navigate('/admin/login', { replace: true });
            });
    }, [API_URL, navigate]);

    function logout() {
        localStorage.removeItem('adminToken');
        navigate('/admin/login');
    }

    if (!checked) return null;

    return (
        <div className="tc-dark auth-page">
            <title>TC Pipeline | Admin</title>
            <div className="auth-card">
                <div className="auth-brand">TC<span>Pipeline</span></div>
                <h1>Admin</h1>
                <p className="auth-sub">You are signed in as an admin.</p>
                <button type="button" className="btn btn-primary auth-submit" onClick={logout}>
                    Log Out
                </button>
            </div>
        </div>
    );
}

export default Admin
