import clsx from 'clsx';
import { QRCodeSVG } from 'qrcode.react';
import { defineMessages, useI18n } from '@/core/i18n';

const m = defineMessages({
  qr: { en: 'QR code', ar: 'رمز الاستجابة السريعة' },
});

export interface QrCodeProps {
  /** Text or URL to encode. */
  value: string;
  /** Rendered size in CSS pixels, quiet zone included (96px = 1 inch on paper). */
  size?: number;
  /** Accessible name, e.g. "Track waybill WB-2026-00311". */
  title?: string;
  className?: string;
}

/**
 * QR code for documents, receipts and tracking links. Always pure black on
 * white with the 4-module quiet zone scanners need — the two literal colours
 * below are deliberate and must not follow the theme.
 */
export function QrCode({ value, size = 96, title, className }: QrCodeProps) {
  const { tr } = useI18n();
  return (
    <QRCodeSVG
      value={value}
      size={size}
      level="M"
      marginSize={4}
      bgColor="#ffffff"
      fgColor="#000000"
      title={title}
      role="img"
      aria-label={title ?? tr(m.qr)}
      className={clsx('qr-code', className)}
    />
  );
}
