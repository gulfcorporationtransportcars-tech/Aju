/**
 * What server mode knows once it has started (`boot.ts`): the server's health, and — when this browser is signed in —
 * the signed-in user with their session and the live connection. A tiny module of its own, so the sign-in code
 * (`core/auth`) can read it without loading the connection machinery.
 */
import type { ServerHealth, SignedIn } from './api';
import type { ServerConnection } from './connection';

export interface ServerContext {
  health: ServerHealth;
  /** `null`: not signed in (the app shows its sign-in screens; no data is loaded). */
  me: SignedIn | null;
  connection: ServerConnection | null;
}

let active: ServerContext | null = null;

export function setServerContext(context: ServerContext | null): void {
  active = context;
}

/** `null` in device mode (and in server mode before the start-up has finished). */
export function serverContext(): ServerContext | null {
  return active;
}
