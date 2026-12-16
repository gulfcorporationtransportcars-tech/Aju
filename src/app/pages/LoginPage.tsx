/**
 * Department sign-in (`/login/:sector`): Employee ID or email + password for
 * every department, plus the fast PIN pad where the department enables it
 * (the restaurant). In demo mode the department's demo accounts sit beside it.
 *
 * In server mode the office server checks the credentials (a request: the form
 * waits for it), and a browser that had no session loads the page again on the
 * shared data once it is signed in.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Grid3x3, KeyRound, LogIn } from 'lucide-react';
import {
  canAccessWorkspace,
  DEMO_MODE,
  login,
  loginWithPin,
  pinLockSecondsRemaining,
  signIn,
  signInLoadsPage,
  signInWithPin,
  useCurrentUser,
  type DemoAccount,
  type LoginError,
  type User,
} from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { m as shell, sectorCodesLabel, workspaceLabel } from '@/core/layout/messages';
import { Redirect } from '@/core/layout/Redirect';
import { useDocumentTitle, useMediaQuery } from '@/core/lib/hooks';
import { isServerMode } from '@/core/server/mode';
import type { Result } from '@/core/types';
import { workspaceFromSlug, type WorkspaceMeta } from '@/core/sectors';
import { ADORNMENT_BUTTON, Button, cn, Field, Input, LinkButton, PinPad, Tabs, type TabItem } from '@/core/ui';
import { GatewayHeader } from '../components/GatewayHeader';
import { SignedInNotice } from '../components/SignedInNotice';
import { DemoAccounts } from './login/DemoAccounts';
import { LoginFailure, type Failure } from './login/LoginFailure';
import { m } from './login/messages';
import { returnPath } from './login/returnPath';
import NotFoundPage from './NotFoundPage';

type Mode = 'pin' | 'password';

const sameIdentifier = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * On a screen under 760px tall (a 720p laptop, a small phone) the page gives
 * up what it can spare above the form, so the whole PIN pad stays in reach.
 */
const SHORT_SCREEN = {
  main: '[@media(max-height:760px)]:pt-1',
  grid: '[@media(max-height:760px)]:mt-1',
  subtitle: '[@media(max-height:760px)]:hidden',
} as const;

export default function LoginPage() {
  const { sector } = useParams();
  // Addresses are matched without regard to case everywhere else in the router; the department slug follows suit.
  const workspace = workspaceFromSlug(sector?.toLowerCase());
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
  // A PIN-pad lock is still running when someone leaves this screen and comes back to it.
  const [failure, setFailure] = useState<Failure | null>(() =>
    workspace.pinLogin && pinLockSecondsRemaining(workspace.id) > 0 ? { code: 'locked', via: 'pin', identifier: '', attempt: 0 } : null,
  );
  const [pinResetKey, setPinResetKey] = useState(0);
  // "Switch user" from the account menu: the person signed in on this window stays until someone else signs in.
  const switching = new URLSearchParams(location.search).get('switch') === '1';
  const [entered, setEntered] = useState(false);
  /** A sign-in is with the office server (server mode): the form waits for its answer. */
  const [pending, setPending] = useState(false);

  const attempts = useRef(0);
  /** Who was signed in on this window when the screen opened (a "switch user" screen waits for someone else). */
  const switchedFrom = useRef(user?.id);
  const focusSubmitNext = useRef(false);
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const panelId = useId();

  const signInLabel = tr(m.signInTo, { department: workspace.id === 'group' ? tr(m.executivePortal) : workspaceLabel(workspace, lang) });
  useDocumentTitle(signInLabel);

  // After "Use this account" the form is filled: move to the button that signs in.
  useEffect(() => {
    if (!focusSubmitNext.current) return;
    focusSubmitNext.current = false;
    submitRef.current?.focus();
  });

  const clearFailure = useCallback(() => setFailure(null), []);

  // Signed in (just now, or already) with access to this department: go in. On a "switch user" screen, as soon as
  // someone other than the person it was opened for is signed in (or that person signed in again).
  if (user && canAccessWorkspace(user, workspace.id) && (!switching || entered || user.id !== switchedFrom.current)) {
    return <Redirect to={returnPath(location.state, workspace.basePath)} />;
  }

  const fail = (code: Failure['code'], via: Mode, attemptedWith: string) => {
    attempts.current += 1;
    setFailure({ code, via, identifier: attemptedWith, attempt: attempts.current });
  };

  /** Signed in. On a page without data (server mode, no session before) the page loads again where the person was going. */
  const enter = () => {
    if (signInLoadsPage()) {
      window.location.assign(returnPath(location.state, workspace.basePath));
      return;
    }
    setPending(false);
    setEntered(true);
  };

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const empty = { identifier: identifier.trim() === '', password: password === '' };
    setMissing(empty);
    if (empty.identifier || empty.password) {
      // The refusal of an earlier attempt says nothing about this one.
      setFailure(null);
      (empty.identifier ? identifierRef : passwordRef).current?.focus();
      return;
    }
    // Device mode answers at once, as it always has; the office server is asked, and the form waits for it.
    const result = isServerMode() ? await waitFor(signIn(workspace.id, identifier, password)) : login(workspace.id, identifier, password);
    if (result.ok) return enter();
    setPending(false);
    fail(result.error, 'password', identifier);
  };

  const submitPin = async (pin: string) => {
    if (pending) return;
    const result = isServerMode() ? await waitFor(signInWithPin(workspace.id, pin)) : loginWithPin(workspace.id, pin);
    if (result.ok) return enter();
    setPending(false);
    fail(result.error, 'pin', '');
    setPinResetKey((key) => key + 1);
  };

  const waitFor = (request: Promise<Result<User, LoginError>>) => {
    setPending(true);
    return request;
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setMissing({ identifier: false, password: false });
    // The pad's lock does not end because the other tab was opened in between.
    if (next === 'pin' && pinLockSecondsRemaining(workspace.id) > 0) fail('locked', 'pin', '');
    else setFailure(null);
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
  const passwordLocked = locked && failure.via === 'password' && sameIdentifier(failure.identifier, identifier);
  const pinLocked = locked && failure.via === 'pin';
  const failureNotice = failure ? <LoginFailure key={failure.attempt} failure={failure} workspace={workspace.id} onUnlock={clearFailure} /> : null;

  const Icon = workspace.icon;
  const codes = sectorCodesLabel(workspace, lang);
  const tabs: TabItem<Mode>[] = [
    { id: 'pin', label: tr(m.tabPin), icon: Grid3x3, testId: 'login-tab-pin' },
    { id: 'password', label: tr(m.tabPassword), icon: KeyRound, testId: 'login-tab-password' },
  ];

  return (
    <div data-sector={workspace.id} className="relative isolate flex min-h-dvh flex-col bg-canvas text-ink">
      {/* A low champagne glow behind the form, as on the front page. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[36rem] bg-[radial-gradient(52rem_24rem_at_30%_-4rem,rgb(197_165_103/0.13),transparent_70%)] rtl:bg-[radial-gradient(52rem_24rem_at_70%_-4rem,rgb(197_165_103/0.13),transparent_70%)]"
      />
      <GatewayHeader linkHome />
      {user ? <SignedInNotice /> : null}
      <main className={cn('mx-auto w-full max-w-7xl flex-1 px-4 pt-4 pb-12 sm:px-6 sm:pt-6 lg:px-8', SHORT_SCREEN.main)}>
        <LinkButton to="/" variant="ghost" size="sm" icon={ArrowLeft} flipIcon className="-ms-2.5 text-ink-3">
          {tr(shell.backToSectors)}
        </LinkButton>

        <div
          className={cn(
            'mt-4 grid items-start gap-6',
            SHORT_SCREEN.grid,
            DEMO_MODE ? 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)] xl:gap-8' : 'mx-auto max-w-md',
          )}
        >
          {/* Beside a long list of demo accounts the form stays in view (where the screen is tall enough to hold it). */}
          <section
            aria-labelledby={titleId}
            className="relative overflow-hidden rounded-xl border border-line bg-surface shadow-raised lg:[@media(min-height:820px)]:sticky lg:[@media(min-height:820px)]:top-24"
          >
            {/* A gold hairline crowns the card. */}
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/80 to-transparent" />
            {/* The department chosen under the company plaque: its identity chip, codes and name. */}
            <header className="border-b border-line px-6 pt-6 pb-5 sm:px-7">
              <div className="flex items-center justify-between gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-sector-soft text-sector ring-1 ring-sector/25 ring-inset">
                  <Icon className="size-5" strokeWidth={1.6} aria-hidden="true" />
                </span>
                {codes ? <p className="micro-label text-ink-3">{codes}</p> : null}
              </div>
              <h1 id={titleId} className="mt-4 font-display text-[1.625rem] leading-[1.25] font-semibold text-ink">
                {tr(workspace.name)}
              </h1>
              <p className={cn('mt-1.5 text-sm text-ink-3', SHORT_SCREEN.subtitle)}>{tr(workspace.subtitle)}</p>
            </header>

            <div className="px-6 pt-5 pb-6 sm:px-7">
              {switching && user ? (
                <p data-testid="login-switch-hint" className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-ink">
                  {tr(m.switchHint)}
                </p>
              ) : null}
              {workspace.pinLogin ? (
                <Tabs variant="pills" size="touch" label={tr(m.method)} tabs={tabs} value={mode} onChange={changeMode} panelId={panelId} className="mb-4 w-full [&>button]:flex-1" />
              ) : null}

              {mode === 'pin' ? (
                <div id={panelId} role="tabpanel" aria-label={tr(m.tabPin)}>
                  {/* Room is kept above the pad for the prompt or for why the last PIN was refused, so a wrong PIN does not move the keys under a finger. */}
                  <div className="flex min-h-[4.5rem] items-center justify-center">
                    {failureNotice ?? <p className="text-center text-base font-medium text-ink">{tr(m.pinPrompt)}</p>}
                  </div>
                  {/* Wider than the kit default: on the counter tablet the keys are the whole point of this screen. */}
                  <PinPad
                    onComplete={(pin) => void submitPin(pin)}
                    resetKey={pinResetKey}
                    disabled={pinLocked}
                    busy={pending}
                    size={tallScreen ? 'lg' : 'md'}
                    autoFocus
                    className={cn('mt-1', tallScreen ? 'max-w-[24rem]' : 'max-w-[21rem]')}
                  />
                </div>
              ) : (
                <form
                  id={panelId}
                  role={workspace.pinLogin ? 'tabpanel' : undefined}
                  aria-label={workspace.pinLogin ? tr(m.tabPassword) : signInLabel}
                  noValidate
                  onSubmit={(event) => void submitPassword(event)}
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
                          className={cn('grid shrink-0 place-items-center rounded-md text-ink-3 transition-colors hover:bg-sunken hover:text-ink', ADORNMENT_BUTTON.lg)}
                        >
                          {showPassword ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
                        </button>
                      }
                    />
                  </Field>
                  {/* A long department name wraps inside the button on a narrow phone rather than being cut off. */}
                  <Button
                    ref={submitRef}
                    data-testid="login-submit"
                    type="submit"
                    variant="primary"
                    size="lg"
                    block
                    icon={LogIn}
                    flipIcon
                    disabled={passwordLocked}
                    loading={pending}
                    className="mt-2 h-auto min-h-12 py-2.5 text-center whitespace-normal"
                  >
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
