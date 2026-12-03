// ErrorBoundary.jsx - if a page crashes while drawing, show a friendly message instead of a blank
// screen, and report the crash to the team automatically.
import { Component } from 'react';
import { reportError } from '../scripts/bugReporter.js';

export default class ErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { crashed: false };
    }

    static getDerivedStateFromError() {
        return { crashed: true };
    }

    componentDidCatch(error, info) {
        reportError(error, { componentStack: info && info.componentStack ? info.componentStack.slice(0, 1000) : '' });
    }

    render() {
        if (!this.state.crashed) return this.props.children;
        return (
            <div role="alert" style={{ maxWidth: 520, margin: '80px auto', padding: 24, textAlign: 'center', fontFamily: 'system-ui, sans-serif', color: '#e6edf3' }}>
                <h1 style={{ fontSize: 22 }}>Something went wrong</h1>
                <p>We have been told about this automatically. Try reloading the page.</p>
                <button type="button" onClick={() => window.location.reload()}>Reload</button>{' '}
                <a href="/help#report" style={{ color: '#58a6ff' }}>Add details</a>
            </div>
        );
    }
}
