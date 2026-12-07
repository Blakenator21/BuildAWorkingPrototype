import './gray-scale.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { startData } from './db'
// Audit fixes 12/4/2026 (remove these 3 lines to undo them)
import './audit-fixes.css'
import './popup-upgrade.css' // pop-up look (remove this line to undo only the pop-up change)
import { startA11yLayer } from './A11yLayer'
startA11yLayer()

// Misa: call connect(adapter) here first. See DATA-MODEL.md.
void startData().catch(() => { setTimeout(() => window.dispatchEvent(new CustomEvent('portal-notice', { detail: { title: 'Shared data did not load', body: 'You are seeing only what is saved in this browser.', target: 'data' } })), 3000) }).then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
))
