import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { openDeviceStore } from './core/lib/deviceStore';

/**
 * Stores read their saved state synchronously while their module is being
 * imported, so the device store is opened (and loaded into memory) first and
 * the app — every module that creates a store — is imported only after that.
 * `openDeviceStore` never rejects and never hangs: when the device database
 * cannot be used, the platform runs on `localStorage` as it always did.
 */
async function start(): Promise<void> {
  await openDeviceStore();
  const { App } = await import('./app/App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
