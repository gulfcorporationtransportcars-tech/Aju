import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '../../settings';
import { ErrorBoundary } from '../ErrorBoundary';

function Broken({ message }: { message: string }): never {
  throw new Error(message);
}

beforeEach(() => {
  useSettings.setState({ lang: 'en', theme: 'light' });
  // React and the boundary both report the error; keep the test output quiet.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('renders its children while nothing is wrong', () => {
    render(
      <ErrorBoundary>
        <p>All good</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('All good')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('replaces a crashed page with an explanation, the technical detail and a reload button', () => {
    render(
      <ErrorBoundary>
        <Broken message="Chunk failed to load" />
      </ErrorBoundary>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong');
    expect(alert).toHaveTextContent('Data you already saved is not affected');
    expect(alert).toHaveTextContent('Chunk failed to load');
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    // Inside the shell the navigation is still there, so no second way out is needed.
    expect(screen.queryByRole('link', { name: 'Back to sector selection' })).not.toBeInTheDocument();
  });

  it('offers the way back to the sector selection when the whole screen is gone', () => {
    render(
      <ErrorBoundary fullPage>
        <Broken message="Boom" />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sector selection' })).toHaveAttribute('href', '/');
  });

  it('clears the error when its reset key changes (the user moved to another page)', () => {
    const { rerender } = render(
      <ErrorBoundary resetKey="/logistics/trips">
        <Broken message="Boom" />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <ErrorBoundary resetKey="/logistics/fleet">
        <p>Fleet page</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('Fleet page')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('speaks Arabic when the interface does', () => {
    useSettings.setState({ lang: 'ar' });
    render(
      <ErrorBoundary fullPage>
        <Broken message="Boom" />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('حدث خطأ غير متوقع');
    expect(screen.getByRole('button', { name: 'إعادة تحميل الصفحة' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'العودة لاختيار القطاع' })).toBeInTheDocument();
  });
});
