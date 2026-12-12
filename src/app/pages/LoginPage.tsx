/**
 * Department sign-in (`/login/:sector`): Employee ID or email + password for
 * every department, plus the fast PIN pad where the department enables it
 * (the restaurant). In demo mode the department's demo accounts sit beside it.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Grid3x3, KeyRound, LogIn } from 'lucide-react';
import { canAccessWorkspace, DEMO_MODE, login, loginWithPin, useCurrentUser, type DemoAccount } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { m as shell, sectorCodesLabel, workspaceLabel } from '@/core/layout/messages';
import { useDocumentTitle, useMediaQuery } from '@/core/lib/hooks';
import { workspaceFromSlug, type WorkspaceMeta } from '@/core/sectors';
import { Button, cn, Field, Input, LinkButton, PinPad, Tabs, type TabItem } from '@/core/ui';
import { GatewayHeader } from '../components/GatewayHeader';
import { SignedInNotice } from '../components/SignedInNotice';
import { DemoAccounts } from './login/DemoAccounts';
import { LoginFailure, type Failure } from './login/LoginFailure';
import { m } from './login/messages';
import NotFoundPage from './NotFoundPage';

type Mode = 'pin' | 'password';

/** The identifier `core/auth` keys the PIN pad's failed-attempt lock on. */
const PIN_LOCK_ID = 'pin-pad';

const sameIdentifier = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The kit `Tabs` do not take test ids, and the sign-in tabs need stable ones
 * for end-to-end tests: tag the rendered tabs, in order, after each render.
 */
function useTabTestIds(container: RefObject<HTMLElement | null>, ids: readonly string[]): void {
  useLayoutEffect(() => {
    container.current?.querySelectorAll('[role="tab"]').forEach((tab, index) => {
      const id = ids[index];
      if (id) tab.setAttribute('data-testid', id);
    });
  });
}

const TAB_TEST_IDS = ['login-tab-pin', 'login-tab-password'] as const;

export default function LoginPage() {
  const { sector } = useParams();
  const workspace = workspaceFromSlug(sector);
  if (!workspace) return <NotFoundPage />;
  return <LoginScreen key={workspace.id} workspace={workspace} />;
}

function LoginScreen({ workspace }: { workspace: WorkspaceMeta }) {
  const { tr, lang } = useI18n();
  const location = useLocation();
  const user = useCurrentUser();
  const tallScreen = useMediaQuery('(min-height: 900px) and (min-width: 640px)');

  const [mode, setMode] = useState<Mode>(workspace.pinLogin ? 'pin' : 'password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [missing, setMissing] = useState({ identifier: false, password: false });
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pinResetKey, setPinResetKey] = useState(0);

  const attempts = useRef(0);
  const focusSubmitNext = useRef(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const panelId = useId();

  const signInLabel = tr(m.signInTo, { department: workspace.id === 'group' ? tr(m.executivePortal) : workspaceLabel(workspace, lang) });
  useDocumentTitle(signInLabel);
  useTabTestIds(tabsRef, TAB_TEST_IDS);

  // After "Use this account" the form is filled: move to the button that signs in.
  useEffect(() => {
    if (!focusSubmitNext.current) return;
    focusSubmitNext.current = false;
    submitRef.current?.focus();
  });

  const clearFailure = useCallback(() => setFailure(null), []);

  // Signed in (just now, or already) with access to this department: go in.
  if (user && canAccessWorkspace(user, workspace.id)) {
    const from = (location.state as { from?: unknown } | null)?.from;
    const inside = typeof from === 'string' && (from === workspace.basePath || from.startsWith(`${workspace.basePath}/`));
    return <Navigate to={inside ? from : workspace.basePath} replace />;
  }

  const fail = (code: Failure['code'], via: Mode, lockId: string) => {
    attempts.current += 1;
    setFailure({ code, via, lockId, attempt: attempts.current });
  };

  const submitPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const empty = { identifier: identifier.trim() === '', password: password === '' };
    setMissing(empty);
    if (empty.identifier || empty.password) {
      (empty.identifier ? identifierRef : passwordRef).current?.focus();
      return;
    }
    const result = login(workspace.id, identifier, password);
    if (!result.ok) fail(result.error, 'password', identifier);
  };

  const submitPin = (pin: string) => {
    const result = loginWithPin(workspace.id, pin);
    if (result.ok) return;
    fail(result.error, 'pin', PIN_LOCK_ID);
    setPinResetKey((key) => key + 1);
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setFailure(null);
    setMissing({ identifier: false, password: false });
  };

  const fillFromDemoAccount = (account: DemoAccount) => {
    setMode('password');
    setIdentifier(account.employeeId);
    setPassword(account.password);
    setFailure(null);
    setMissing({ identifier: false, password: false });
    focusSubmitNext.current = true;
  };

  const locked = failure?.code === 'locked';
  const passwordLocked = locked && failure.via === 'password' && sameIdentifier(failure.lockId, identifier);
  const pinLocked = locked && failure.via === 'pin';
  const failureNotice = failure ? <LoginFailure key={failure.attempt} failure={failure} workspace={workspace.id} onUnlock={clearFailure} /> : null;

  const Icon = workspace.icon;
  const codes = sectorCodesLabel(workspace, lang);
  const tabs: TabItem<Mode>[] = [
    { id: 'pin', label: tr(m.tabPin), icon: Grid3x3 },
    { id: 'password', label: tr(m.tabPassword), icon: KeyRound },
  ];

  return (
    <div data-sector={workspace.id} className="flex min-h-dvh flex-col bg-canvas text-ink">
      <GatewayHeader linkHome />
      {user ? <SignedInNotice /> : null}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-3 pb-8 sm:px-6 lg:px-8">
        <LinkButton to="/" variant="ghost" icon={ArrowLeft} flipIcon className="-ms-2.5">
          {tr(shell.backToSectors)}
        </LinkButton>

        <div className={cn('mt-3 grid items-start gap-5', DEMO_MODE ? 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-6' : 'mx-auto max-w-md')}>
          <section aria-labelledby={titleId} className="overflow-hidden rounded-lg border border-line bg-surface">
            {/* The department's own sign — the shopfront chosen under the company signboard. */}
            <header className="bg-accent px-5 py-4 text-accent-fg sm:px-6 dark:bg-accent-soft dark:text-accent-ink">
              <div className="flex items-start gap-3.5">
                <Icon className="mt-1 size-7 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h1 id={titleId} className="font-display text-[1.625rem] leading-[1.3] font-medium">
                    {tr(workspace.name)}
                  </h1>
                  {codes ? <p className="text-sm font-medium">{codes}</p> : null}
                </div>
              </div>
              <p className="mt-2 text-sm">{tr(workspace.subtitle)}</p>
            </header>

            <div className="px-5 pt-4 pb-5 sm:px-6">
              {workspace.pinLogin ? (
                <div ref={tabsRef} className="mb-3">
                  <Tabs variant="pills" size="touch" label={tr(m.method)} tabs={tabs} value={mode} onChange={changeMode} panelId={panelId} className="w-full [&>button]:flex-1" />
                </div>
              ) : null}

              {mode === 'pin' ? (
                <div id={panelId} role="tabpanel" aria-label={tr(m.tabPin)}>
                  {/* One reserved line above the pad: the prompt, or why the last PIN was refused. */}
                  <div className="flex min-h-[4.5rem] items-center justify-center">
                    {failureNotice ?? <p className="text-center text-base font-medium text-ink">{tr(m.pinPrompt)}</p>}
                  </div>
                  <PinPad onComplete={submitPin} resetKey={pinResetKey} disabled={pinLocked} size={tallScreen ? 'lg' : 'md'} autoFocus className="mt-2" />
                </div>
              ) : (
                <form
                  id={panelId}
                  role={workspace.pinLogin ? 'tabpanel' : undefined}
                  aria-label={workspace.pinLogin ? tr(m.tabPassword) : signInLabel}
                  noValidate
                  onSubmit={submitPassword}
                  className="flex flex-col gap-4"
                >
                  {failureNotice}
                  <Field label={tr(m.identifier)} error={missing.identifier ? tr(common.required) : undefined}>
                    <Input
                      ref={identifierRef}
                      data-testid="login-identifier"
                      name="username"
                      ltr
                      inputSize="lg"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={identifier}
                      onChange={(event) => {
                        setIdentifier(event.target.value);
                        setMissing((current) => ({ ...current, identifier: false }));
                      }}
                    />
                  </Field>
                  <Field label={tr(m.password)} error={missing.password ? tr(common.required) : undefined}>
                    <Input
                      ref={passwordRef}
                      data-testid="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      ltr
                      inputSize="lg"
                      autoComplete="current-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setMissing((current) => ({ ...current, password: false }));
                      }}
                      trailing={
                        <button
                          type="button"
                          data-testid="login-password-toggle"
                          aria-pressed={showPassword}
                          aria-label={tr(showPassword ? m.hidePassword : m.showPassword)}
                          title={tr(showPassword ? m.hidePassword : m.showPassword)}
                          onClick={() => setShowPassword((shown) => !shown)}
                          className="-me-1.5 grid size-8 place-items-center rounded-md text-ink-3 transition-colors hover:bg-sunken hover:text-ink"
                        >
                          {showPassword ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
                        </button>
                      }
                    />
                  </Field>
                  <Button ref={submitRef} data-testid="login-submit" type="submit" variant="primary" size="lg" block icon={LogIn} flipIcon disabled={passwordLocked} className="mt-1">
                    {signInLabel}
                  </Button>
                </form>
              )}
            </div>
          </section>

          {DEMO_MODE ? <DemoAccounts workspace={workspace.id} pinMode={mode === 'pin'} onUse={fillFromDemoAccount} /> : null}
        </div>
      </main>
    </div>
  );
}
