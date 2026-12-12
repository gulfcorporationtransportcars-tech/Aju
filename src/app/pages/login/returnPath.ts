/**
 * Where to go after signing in: the address the visitor was sent to the login
 * screen from (path, query and fragment), but only when it lies inside the
 * workspace they signed in to. Anything else opens the workspace home.
 */
export function returnPath(state: unknown, basePath: string): string {
  const from = state !== null && typeof state === 'object' ? (state as { from?: unknown }).from : undefined;
  if (typeof from !== 'string') return basePath;
  const path = (from.split(/[?#]/, 1)[0] ?? '').toLowerCase();
  return path === basePath || path.startsWith(`${basePath}/`) ? from : basePath;
}
