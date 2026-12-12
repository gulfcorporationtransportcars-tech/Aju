/**
 * The pre-dispatch checklist: every reason a trip cannot (yet) be dispatched,
 * in the store's own wording, with the detail that makes it actionable (the
 * expiry date, the payload, the port the gate pass is for).
 */
import { CircleX, TriangleAlert } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { cn } from '@/core/ui';
import { dispatchIssueMessage, documentType, type DispatchIssue } from '@/sectors/logistics/data';
import { formatQuantity, placeName } from '../lib';
import { m } from '../messages';

function useIssueDetail(): (issue: DispatchIssue) => string {
  const { tr, date, lang } = useI18n();
  return (issue) => {
    const { detail } = issue;
    const parts: string[] = [];
    if (issue.code === 'overweight' && detail.capacityTons !== undefined && detail.weightTons !== undefined) {
      parts.push(tr(m.issueOverweightDetail, { weight: formatQuantity(detail.weightTons), capacity: formatQuantity(detail.capacityTons) }));
    }
    if ((issue.code === 'gate_pass_missing' || issue.code === 'gate_pass_expired') && detail.documentType) {
      parts.push(
        detail.locationId
          ? tr(m.issueGatePassDetail, { pass: tr(documentType[detail.documentType]), place: placeName(detail.locationId, lang) })
          : tr(documentType[detail.documentType]),
      );
    }
    if (detail.expiryDate) parts.push(tr(m.issueExpiredOn, { date: date(detail.expiryDate) }));
    else if (issue.code === 'mulkiya_expired' || issue.code === 'insurance_expired' || issue.code === 'trailer_mulkiya_expired') {
      parts.push(tr(m.issueNotOnRecord));
    }
    if (issue.overridable) parts.push(tr(m.issueOverridable));
    return parts.join(' ');
  };
}

export function IssueList({ issues, className }: { issues: readonly DispatchIssue[]; className?: string }) {
  const { tr } = useI18n();
  const detailOf = useIssueDetail();
  if (issues.length === 0) return null;
  return (
    <ul className={cn('flex flex-col gap-2', className)}>
      {issues.map((issue, index) => {
        const Icon = issue.overridable ? TriangleAlert : CircleX;
        const detail = detailOf(issue);
        return (
          <li
            key={`${issue.code}-${issue.subject}-${index}`}
            data-issue={issue.code}
            className={cn(
              'flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm',
              issue.overridable ? 'border-warn/30 bg-warn-soft' : 'border-bad/25 bg-bad-soft',
            )}
          >
            <Icon className={cn('mt-0.5 size-4 shrink-0', issue.overridable ? 'text-warn' : 'text-bad')} aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-medium text-ink">{tr(dispatchIssueMessage(issue))}</p>
              {detail ? <p className="mt-0.5 text-[13px] text-ink-2">{detail}</p> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
