import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// import './index.css'
import Router from './Router.jsx'
import ErrorBoundary from './pages/components/ErrorBoundary.jsx'
import { initBugReporter } from './pages/scripts/bugReporter.js'

initBugReporter() // reports uncaught errors to the team automatically

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <Router />
    </ErrorBoundary>
  </StrictMode>,
)
