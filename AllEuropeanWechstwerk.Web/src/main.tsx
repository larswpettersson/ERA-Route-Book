import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './tokens.css';
import './styles.css';
import App from './App';
import { applyTheme, initialTheme } from './theme';

// Before the first render, so that a dark start does not flash light.
applyTheme(initialTheme());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
