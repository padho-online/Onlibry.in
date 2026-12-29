
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

// Capture SSR data for CurrentAffairsX before React replaces the root markup.
const caxInitial = document.getElementById('cax-initial-data');
if (caxInitial) {
  try {
    window.__ONLIBRY_CAX_INITIAL__ = JSON.parse(caxInitial.textContent || 'null');
  } catch { /* ignore malformed SSR bootstrap data */ }
  caxInitial.remove();
}

// RenderX to React metadata handover. CurrentAffairsX owns its scoped CAX
// metadata (adopted and updated in place) so hydrated pages never duplicate or
// lose SSR tags; every other module keeps the existing global cleanup.
document
  .querySelectorAll("head [data-renderx]:not([data-cax-renderx])")
  .forEach(element => element.remove());

// Dismiss transient disclosure menus, not content accordions or dialogs.
function dismissMenus(event) {
  if (event.type === 'keydown' && event.key !== 'Escape') return;
  document.querySelectorAll('details.books-menu[open], details.books-settings[open], details[data-dismiss-outside][open]').forEach(menu => {
    if (event.type === 'keydown' || !menu.contains(event.target)) menu.open = false;
  });
}
document.addEventListener('pointerdown', dismissMenus);
document.addEventListener('keydown', dismissMenus);
// React initialization
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
