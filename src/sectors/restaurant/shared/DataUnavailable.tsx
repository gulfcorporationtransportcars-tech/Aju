/**
 * Shown in place of every café screen when the café's saved data could not be read on this load
 * (`restaurantDataUnavailable()`): the device has run the café before, yet its store read back empty. Nothing is
 * seeded and every action refuses, so no payment is taken against data the next load would throw away.
 */
import { DatabaseZap, RotateCw } from 'lucide-react';
import { defineMessages, useT } from '@/core/i18n';
import { Button, EmptyState } from '@/core/ui';

const m = defineMessages({
  title: { en: 'The café data could not be read', ar: 'تعذّرت قراءة بيانات المقهى' },
  description: {
    en: 'This device holds the café’s orders, shifts and stock, but they did not load this time. Nothing has been lost and nothing can be recorded until they load. Reload the page; if this keeps happening, close the other windows of the app and reload.',
    ar: 'يحتفظ هذا الجهاز بطلبات المقهى ووردياته ومخزونه، لكنها لم تُحمَّل هذه المرة. لم يُفقد شيء، ولا يمكن تسجيل أي عملية حتى تُحمَّل. أعد تحميل الصفحة، وإن تكرر ذلك فأغلق نوافذ التطبيق الأخرى ثم أعد التحميل.',
  },
  reload: { en: 'Reload the page', ar: 'إعادة تحميل الصفحة' },
});

export function DataUnavailable() {
  const t = useT(m);
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6" data-testid="restaurant-data-unavailable">
      <EmptyState
        icon={DatabaseZap}
        title={t('title')}
        description={t('description')}
        action={
          <Button icon={RotateCw} size="lg" onClick={() => window.location.reload()} data-testid="restaurant-data-reload">
            {t('reload')}
          </Button>
        }
      />
    </div>
  );
}
