/** An audit action as an icon + label badge. */
import { useI18n } from '@/core/i18n';
import { Badge } from '@/core/ui';
import { actionMeta } from './lib';

export function ActionBadge({ action, size = 'md' }: { action: string; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const meta = actionMeta(action);
  return (
    <Badge tone={meta.tone} icon={meta.icon} size={size}>
      {tr(meta.label)}
    </Badge>
  );
}
