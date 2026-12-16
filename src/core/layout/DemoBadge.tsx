/**
 * The DEMO label of the demo server (`node server.cjs --demo`, Start-Demo.bat): in every top bar, so nobody takes
 * the sample data for the company's books. Nothing at all elsewhere (a production server, device mode).
 */
import { FlaskConical } from 'lucide-react';
import { defineMessages, useI18n } from '../i18n';
import { isDemoServer } from '../server/mode';
import { cn } from '../ui';

const m = defineMessages({
  demo: { en: 'DEMO', ar: 'تجريبي' },
  title: {
    en: 'Demo server: sample data and demo sign-ins. Nothing here is the company’s real data.',
    ar: 'خادم تجريبي: بيانات نموذجية وحسابات تجريبية. لا شيء هنا من بيانات الشركة الفعلية.',
  },
});

export function DemoBadge({ className }: { className?: string }) {
  const { tr } = useI18n();
  if (!isDemoServer()) return null;
  return (
    <span
      data-testid="demo-badge"
      title={tr(m.title)}
      aria-label={tr(m.title)}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border border-warn/40 bg-warn-soft px-2 py-0.5 text-[11px] leading-4 font-semibold text-warn',
        className,
      )}
    >
      <FlaskConical className="size-3" aria-hidden="true" />
      {tr(m.demo)}
    </span>
  );
}
