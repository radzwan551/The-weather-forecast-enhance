/**
 * @module main
 * Application bootstrap entry point.
 * Configures global Google Maps Platform authentication/quota listeners
 * and mounts the root React application into `#root`.
 */
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

/**
 * Task: Register global Maps JS API authentication failure hook so quota or
 * credential issues surface a user-facing banner in the UI.
 */
(window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

/**
 * Task: Intercept `console.error` calls to detect runtime Google Maps Platform
 * quota exhaustion errors (`OverQuotaMapError` / `QuotaExceededError`).
 */
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

// Task: Hydrate and render the Cirrus Weather React application
createRoot(document.getElementById('root')!).render(<App />);
