
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

// RenderX to React metadata handover
document
  .querySelectorAll("head [data-renderx]")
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
