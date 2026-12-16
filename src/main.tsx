import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { claimBookkeeping, openDeviceStore } from './core/lib/deviceStore';
import { isServerMode } from './core/server/mode';

/**
 * Stores read their saved state synchronously while their module is being
 * imported, so the device store is opened (and loaded into memory) first and
 * the app — every module that creates a store — is imported only after that.
 * `openDeviceStore` never rejects and never hangs: when the device database
 * cannot be used, the platform runs on `localStorage` as it always did.
 *
 * Served by the office server (`server/server.cjs`), the data lives there
 * instead: `bootServerMode` signs the device store on to the server first. A
 * browser that is not signed in gets the app on a store that keeps nothing
 * (its sign-in screens work; signing in loads the page again on the shared
 * data); a server with no owner yet gets the first-run screen; a server out of
 * reach gets a retry screen — so nothing is ever kept on this computer by
 * mistake.
 */
async function startApp(): Promise<void> {
  const { App } = await import('./app/App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

async function startServerMode(): Promise<void> {
  const { bootServerMode } = await import('./core/server/boot');
  const boot = await bootServerMode();
  const root = document.getElementById('root')!;
  if (boot.state === 'unreachable') {
    const { ServerUnreachable } = await import('./app/server/ServerUnreachable');
    createRoot(root).render(<ServerUnreachable />);
    return;
  }
  if (boot.state === 'setup') {
    const { FirstRunSetup } = await import('./app/server/FirstRunSetup');
    createRoot(root).render(
      <StrictMode>
        <FirstRunSetup />
      </StrictMode>,
    );
    return;
  }
  if (boot.state === 'ready') {
    const { ServerStatusBanner } = await import('./core/server/ServerStatusBanner');
    const holder = document.createElement('div');
    holder.id = 'server-status';
    document.body.appendChild(holder);
    createRoot(holder).render(<ServerStatusBanner connection={boot.connection} />);
  }
  await startApp();
}

async function start(): Promise<void> {
  if (isServerMode()) {
    await startServerMode();
    return;
  }
  claimBookkeeping('device');
  await openDeviceStore();
  await startApp();
}

void start();
