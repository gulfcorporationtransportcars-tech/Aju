/** Copy a value to the clipboard; the button confirms with a tick and a toast. */
import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { Button, IconButton, useToast, type ButtonSize } from '@/core/ui';

const m = defineMessages({
  copy: { en: 'Copy', ar: 'نسخ' },
  copied: { en: 'Copied to the clipboard', ar: 'تم النسخ إلى الحافظة' },
  copyFailed: { en: 'Could not copy. Select the text and copy it by hand.', ar: 'تعذّر النسخ. حدّد النص وانسخه يدوياً.' },
});

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the selection-based copy */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  } catch {
    return false;
  }
}

export interface CopyButtonProps {
  /** The text placed on the clipboard. */
  value: string;
  /** Accessible name, e.g. "Copy password". With `children` omitted the button is icon-only. */
  label: string;
  /** Visible label; omit for an icon button. */
  children?: string;
  size?: ButtonSize;
  className?: string;
}

export function CopyButton({ value, label, children, size = 'sm', className }: CopyButtonProps) {
  const { tr } = useI18n();
  const toast = useToast();
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(false), 1800);
    return () => window.clearTimeout(timer);
  }, [done]);

  const copy = async () => {
    const copied = await writeClipboard(value);
    if (copied) {
      setDone(true);
      toast.success(tr(m.copied), { id: 'clipboard' });
    } else {
      toast.error(tr(m.copyFailed), { id: 'clipboard' });
    }
  };

  const icon = done ? Check : Copy;
  if (children === undefined) {
    return <IconButton icon={icon} label={label} size={size} className={className} onClick={copy} />;
  }
  return (
    <Button icon={icon} size={size} className={className} aria-label={label} onClick={copy}>
      {children}
    </Button>
  );
}
