/** Shown by a detail page when its document id matches nothing on file. */
import { FileQuestion } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { EmptyState, LinkButton, PageHeader, Panel } from '@/core/ui';
import { m } from '../messages';

export function DocumentNotFound({
  title,
  backTo = 'sales',
  backLabel,
  what = 'document',
}: {
  title: string;
  backTo?: string;
  backLabel?: string;
  /** What was looked for: a document (default) or a customer account. */
  what?: 'document' | 'customer';
}) {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const label = backLabel ?? tr(m.backToSales);
  return (
    <>
      <PageHeader title={title} back={{ to: path(backTo), label }} />
      <Panel>
        <EmptyState
          icon={FileQuestion}
          title={tr(what === 'customer' ? m.customerNotFoundTitle : m.notFoundTitle)}
          description={tr(what === 'customer' ? m.customerNotFoundBody : m.notFoundBody)}
          action={
            <LinkButton to={path(backTo)} variant="primary">
              {label}
            </LinkButton>
          }
        />
      </Panel>
    </>
  );
}
