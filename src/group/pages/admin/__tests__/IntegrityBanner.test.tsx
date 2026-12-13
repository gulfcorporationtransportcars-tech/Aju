import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { audit, GENESIS_HASH, useAudit } from '@/core/audit';
import { useSettings } from '@/core/settings';
import { ToastProvider } from '@/core/ui';
import { IntegrityBanner } from '../audit/IntegrityBanner';

const actor = { id: 'DH-0001', name_en: 'Owner', name_ar: 'المالك', role: 'super_admin' };

function seed(count: number) {
  for (let index = 1; index <= count; index++) {
    audit({ action: 'create', entity: 'trip', entityId: `WB-${index}`, workspace: 'logistics', actor, summary: { en: `Trip ${index}`, ar: `رحلة ${index}` } });
  }
}

const renderBanner = () =>
  render(
    <ToastProvider>
      <IntegrityBanner />
    </ToastProvider>,
  );

describe('audit integrity banner', () => {
  beforeEach(() => {
    useSettings.setState({ lang: 'en' });
    useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  });

  it('reports a verified chain with the entry count and the last hash', async () => {
    seed(3);
    renderBanner();
    const banner = await screen.findByTestId('integrity-banner');
    expect(banner).toHaveAttribute('data-state', 'verified');
    expect(banner).toHaveTextContent('Chain verified — 3 entries, hash-chained (SHA‑256)');
    const last = useAudit.getState().entries[2]!;
    expect(screen.getByTestId('last-hash')).toHaveAttribute('title', last.hash);
    expect(banner).toHaveTextContent('append-only');
  });

  it('names the first broken entry when history has been altered, and again on "Verify now"', async () => {
    seed(4);
    renderBanner();
    await screen.findByTestId('integrity-banner');

    // Rewrite the second entry the way someone editing the stored data would.
    const entries = useAudit.getState().entries.map((entry) => (entry.seq === 2 ? { ...entry, summary_en: 'Trip 2 (edited)' } : entry));
    useAudit.setState({ entries });

    // The banner re-verifies by itself once the trail has been quiet for a moment.
    await waitFor(() => expect(screen.getByTestId('integrity-banner')).toHaveAttribute('data-state', 'broken'), { timeout: 4000 });
    expect(screen.getByRole('alert')).toHaveTextContent('Chain broken at entry no. 2');

    await userEvent.click(screen.getByTestId('verify-chain'));
    await waitFor(() => expect(screen.getByTestId('verify-chain')).not.toBeDisabled(), { timeout: 3000 });
    expect(screen.getByTestId('integrity-banner')).toHaveAttribute('data-state', 'broken');
  });

  it('says so when the log is empty', async () => {
    renderBanner();
    expect(await screen.findByTestId('integrity-banner')).toHaveAttribute('data-state', 'empty');
  });
});
