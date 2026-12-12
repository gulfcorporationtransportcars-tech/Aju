/**
 * Error boundary with a bilingual "Something went wrong" fallback.
 * The shell wraps every page in one (reset on navigation); the app wraps the
 * whole router in another so a crash never leaves a blank screen.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import { Button, buttonClasses, cn } from '../ui';
import { m } from './messages';
import { StatusMessage } from './StatusMessage';

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** When this value changes (e.g. the route path) the boundary clears its error and renders the children again. */
  resetKey?: string | number;
  /** Fill the viewport — for the boundary around the whole app. */
  fullPage?: boolean;
}

interface ErrorBoundaryState {
  error: Error | null;
  resetKey: string | number | undefined;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled error while rendering a page:', error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <ErrorFallback error={error} fullPage={this.props.fullPage} />;
  }
}

function ErrorFallback({ error, fullPage = false }: { error: Error; fullPage?: boolean }) {
  const { tr } = useI18n();
  return (
    <div role="alert" className={cn(fullPage && 'grid min-h-dvh place-items-center bg-canvas text-ink')}>
      <StatusMessage
        icon={TriangleAlert}
        tone="bad"
        title={tr(m.errorTitle)}
        actions={
          <>
            <Button variant="primary" icon={RotateCw} onClick={() => window.location.reload()}>
              {tr(m.reload)}
            </Button>
            {/* With the whole screen gone there is no navigation left: offer the way back to the start. A plain link, so the app starts afresh. */}
            {fullPage ? (
              <a href="/" className={buttonClasses({ variant: 'ghost' })}>
                {tr(m.backToSectors)}
              </a>
            ) : null}
          </>
        }
      >
        <p>{tr(m.errorText)}</p>
        {error.message ? (
          <details className="mt-4 text-start">
            <summary className="mx-auto w-fit rounded-md px-1 text-[13px] text-ink-3 hover:text-ink-2">{tr(m.errorDetails)}</summary>
            <p dir="ltr" className="mt-2 rounded-md border border-line bg-sunken px-3 py-2 text-start text-[13px] break-words text-ink-2">
              {error.message}
            </p>
          </details>
        ) : null}
      </StatusMessage>
    </div>
  );
}
