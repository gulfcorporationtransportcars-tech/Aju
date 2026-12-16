/**
 * Starting the app in server mode (see `mode.ts`), before the device store opens and before any store module is
 * imported (`main.tsx`):
 *
 *  1. `GET /api/health` (and the company details, which every letterhead uses).
 *  2. The server has no owner yet: `setup` — the first-run screen; no data is loaded.
 *  3. `GET /api/auth/me`: is this browser signed in to the office server? Data is only served to a session.
 *  4. Signed in: the device store is set up for the server — its backend is `/api/kv`, its channel adds the
 *     server's live updates to the windows of this browser, document sequences are shared, migration of old
 *     browser data is off — and opened. The app then starts as usual, on the shared data.
 *  5. Not signed in: `signed-out` — the app starts on a store that keeps nothing (`signedOutBackend.ts`), so the
 *     front page and the departments' own sign-in screens (password, PIN pad) work; signing in loads the page again.
 *  6. Not reachable at all: `unreachable`.
 */
import { applyCompanyIdentity } from '../company';
import { claimBookkeeping, configureDeviceStore, deviceBackendKind, openBroadcastChannel, openDeviceStore, SERVER_LOCAL_ONLY_KEYS } from '../lib/deviceStore';
import { openServerBackend } from '../lib/serverBackend';
import { openSignedOutBackend, signedOutLocalStorage, SIGNED_OUT_BACKEND_KIND, SILENT_CHANNEL } from '../lib/signedOutBackend';
import { reportStorageProblem, storageProblem } from '../lib/storageHealth';
import { serverCompany, serverHealth, serverMe, ServerError, type ServerHealth, type SignedIn } from './api';
import { createServerConnection, type ServerConnection } from './connection';
import { serverContext as currentContext, setServerContext } from './context';

export type ServerBoot =
  | { state: 'ready'; me: SignedIn; health: ServerHealth; connection: ServerConnection }
  | { state: 'signed-out'; health: ServerHealth }
  | { state: 'setup'; health: ServerHealth }
  | { state: 'unreachable'; reason: string };

/** The live connection, the signed-in user and the server's health once {@link bootServerMode} is `ready`. */
export function serverContext(): { me: SignedIn; health: ServerHealth; connection: ServerConnection } | null {
  const context = currentContext();
  return context?.me && context.connection ? { me: context.me, health: context.health, connection: context.connection } : null;
}

/** The per-computer preferences a signed-out page may still keep: the language and the theme. */
const SIGNED_OUT_KEPT_KEYS = ['darwas:v1:settings'];

/** The app without data: everything it writes stays in this page's memory (see `signedOutBackend.ts`). */
async function openWithoutData(): Promise<boolean> {
  configureDeviceStore({
    openBackend: openSignedOutBackend,
    openChannel: () => SILENT_CHANNEL,
    local: () => signedOutLocalStorage(SIGNED_OUT_KEPT_KEYS),
    localOnly: SERVER_LOCAL_ONLY_KEYS,
    migrateLocal: false,
  });
  await openDeviceStore();
  return deviceBackendKind() === SIGNED_OUT_BACKEND_KIND;
}

/** The app is running in server mode without a session (the sign-in screens): signing in must load the page again. */
export function isSignedOutPage(): boolean {
  return deviceBackendKind() === SIGNED_OUT_BACKEND_KIND;
}

export async function bootServerMode(): Promise<ServerBoot> {
  let health: ServerHealth;
  try {
    health = await serverHealth();
  } catch (error) {
    return { state: 'unreachable', reason: error instanceof ServerError ? error.code : 'network' };
  }
  try {
    applyCompanyIdentity((await serverCompany()).company);
  } catch {
    /* the built-in details stand in until the next load */
  }
  if (health.setupRequired) {
    setServerContext({ health, me: null, connection: null });
    if (!(await openWithoutData())) return { state: 'unreachable', reason: 'load_failed' };
    return { state: 'setup', health };
  }
  let me: SignedIn;
  try {
    me = await serverMe();
  } catch (error) {
    if (error instanceof ServerError && error.status === 401) {
      setServerContext({ health, me: null, connection: null });
      if (!(await openWithoutData())) return { state: 'unreachable', reason: 'load_failed' };
      return { state: 'signed-out', health };
    }
    return { state: 'unreachable', reason: error instanceof ServerError ? error.code : 'network' };
  }

  // Revision stamps left by another copy of the data (device mode on this address, a restored backup) go first.
  claimBookkeeping(`server:${health.generation}`);
  const connection = createServerConnection();
  configureDeviceStore({
    openBackend: () =>
      openServerBackend({
        clientId: connection.clientId,
        onSeq: connection.noteSeq,
        onFailure: connection.noteFailure,
        onSuccess: connection.noteSuccess,
      }),
    openChannel: () => connection.channel(openBroadcastChannel()),
    localOnly: SERVER_LOCAL_ONLY_KEYS,
    migrateLocal: false,
    // A write that did not reach the server is "offline", not a full disk; the store retries it.
    report: (problem) => reportStorageProblem(problem === 'full' ? 'offline' : problem),
    problem: () => {
      const problem = storageProblem();
      return problem === 'offline' ? 'full' : problem;
    },
    // The whole data set comes over the network: allow it time, the alternative is not starting.
    openTimeoutMs: 60_000,
  });
  await openDeviceStore();
  if (deviceBackendKind() !== 'server') {
    connection.close();
    return { state: 'unreachable', reason: 'load_failed' };
  }

  // Before every user action, a cheap check that this computer has not missed a change (at most once a second).
  if (typeof window !== 'undefined') {
    const check = () => connection.check();
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, check, true);
  }
  connection.subscribe(() => {
    const state = connection.state();
    if (state === 'offline') reportStorageProblem('offline');
    else if (state === 'online' && storageProblem() === 'offline') reportStorageProblem(null);
  });
  setServerContext({ health, me, connection });
  return { state: 'ready', me, health, connection };
}
