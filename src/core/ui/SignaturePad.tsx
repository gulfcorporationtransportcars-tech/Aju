/**
 * Hand-drawn signature (proof of delivery, material receipt, handover).
 *
 * ```tsx
 * <SignaturePad label={tr(m.receiverSignature)} value={pod.signature} onChange={(png) => setSignature(png)} />
 * ```
 *
 * The value is a PNG data URL with dark ink on a white background — the same
 * in both themes, because it ends up on a printed document.
 */
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eraser } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Button } from './Button';
import { cn } from './cn';

const m = defineMessages({
  signature: { en: 'Signature', ar: 'التوقيع' },
  hint: { en: 'Sign here with a finger, pen or mouse', ar: 'وقّع هنا بالإصبع أو القلم أو الفأرة' },
});

export interface SignaturePadProps {
  /** PNG data URL of an existing signature. */
  value?: string | null;
  /** Receives a PNG data URL when a stroke ends and `null` when the pad is cleared. */
  onChange: (dataUrl: string | null) => void;
  /** Height of the signing area in CSS pixels; default 160. */
  height?: number;
  label?: string;
  disabled?: boolean;
  className?: string;
}

/** Document ink and paper. Fixed colours on purpose: a signature is black-on-white in light and dark mode alike. */
const INK = '#16213a';
const PAPER = '#ffffff';
const STROKE_WIDTH = 2.2;
const MAX_PIXEL_RATIO = 2;

interface Point {
  x: number;
  y: number;
}

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function SignaturePad({ value = null, onChange, height = 160, label, disabled = false, className }: SignaturePadProps) {
  const { tr } = useI18n();
  const labelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contextRef = useRef<CanvasRenderingContext2D | null>(null);
  /** CSS-pixel size the bitmap was last prepared for. */
  const sizeRef = useRef({ width: 0, height: 0 });
  const strokeRef = useRef<{ pointerId: number; points: Point[] } | null>(null);
  /** The data URL the canvas currently shows (drawn here or loaded from `value`). */
  const shownRef = useRef<string | null>(null);
  /** A loaded `value` that could not be painted yet because the pad had no size (hidden tab, closed panel). */
  const pendingImage = useRef<HTMLImageElement | null>(null);
  const [hasInk, setHasInk] = useState(Boolean(value));

  /** Size the bitmap for the element and device pixel ratio; keeps what is already drawn, scaled to fit. */
  const prepare = useCallback((): CanvasRenderingContext2D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const width = Math.round(canvas.clientWidth);
    const cssHeight = Math.round(canvas.clientHeight);
    if (width === 0 || cssHeight === 0) return contextRef.current;
    const firstUse = contextRef.current === null;
    const context = contextRef.current ?? canvas.getContext('2d');
    if (!context) return null;
    contextRef.current = context;

    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(cssHeight * ratio);
    if (firstUse || canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      let snapshot: HTMLCanvasElement | null = null;
      if (!firstUse && shownRef.current && canvas.width > 0 && canvas.height > 0) {
        snapshot = document.createElement('canvas');
        snapshot.width = canvas.width;
        snapshot.height = canvas.height;
        snapshot.getContext('2d')?.drawImage(canvas, 0, 0);
      }
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      context.fillStyle = PAPER;
      context.fillRect(0, 0, pixelWidth, pixelHeight);
      if (snapshot) {
        const scale = Math.min(pixelWidth / snapshot.width, pixelHeight / snapshot.height);
        const drawWidth = snapshot.width * scale;
        const drawHeight = snapshot.height * scale;
        context.drawImage(snapshot, (pixelWidth - drawWidth) / 2, (pixelHeight - drawHeight) / 2, drawWidth, drawHeight);
      }
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = STROKE_WIDTH;
    context.strokeStyle = INK;
    context.fillStyle = INK;
    sizeRef.current = { width, height: cssHeight };
    return context;
  }, []);

  const wipe = useCallback(() => {
    const canvas = canvasRef.current;
    const context = contextRef.current;
    if (!canvas || !context) return;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PAPER;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.restore();
  }, []);

  /** Paint a loaded signature image, scaled to fit and centred. Waits for the pad to have a size. */
  const paint = useCallback(
    (image: HTMLImageElement) => {
      const context = prepare();
      if (!context) {
        pendingImage.current = image;
        return;
      }
      pendingImage.current = null;
      wipe();
      const { width, height: cssHeight } = sizeRef.current;
      const scale = Math.min(width / image.width, cssHeight / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      context.drawImage(image, (width - drawWidth) / 2, (cssHeight - drawHeight) / 2, drawWidth, drawHeight);
    },
    [prepare, wipe],
  );

  // Show a signature that comes from outside (a saved record), and follow external clears.
  useEffect(() => {
    if (value === shownRef.current) return;
    const previous = shownRef.current;
    shownRef.current = value;
    pendingImage.current = null;
    setHasInk(Boolean(value));
    if (!value) {
      wipe();
      return;
    }
    let cancelled = false;
    let loaded = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled || shownRef.current !== value) return;
      loaded = true;
      paint(image);
    };
    image.src = value;
    return () => {
      cancelled = true;
      // A load that was cut short (StrictMode re-runs effects on mount) must start again next time.
      if (!loaded && shownRef.current === value) shownRef.current = previous;
    };
  }, [value, paint, wipe]);

  // Re-fit the bitmap when the container is resized (rotation, drawer width, zoom).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (pendingImage.current) paint(pendingImage.current);
      else if (contextRef.current && !strokeRef.current) prepare();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [prepare, paint]);

  const pointOf = (event: ReactPointerEvent<HTMLCanvasElement> | PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  /** Draw the newest segment: a quadratic curve through the midpoints keeps fast strokes smooth. */
  const drawSegment = (context: CanvasRenderingContext2D, points: Point[]) => {
    const count = points.length;
    if (count < 2) return;
    const previous = points[count - 2]!;
    const current = points[count - 1]!;
    const from = count === 2 ? previous : midpoint(points[count - 3]!, previous);
    const to = midpoint(previous, current);
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.quadraticCurveTo(previous.x, previous.y, to.x, to.y);
    context.stroke();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || strokeRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const context = prepare();
    if (!context) return;
    event.preventDefault();
    try {
      // Keeps the stroke going when the pointer leaves the pad.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone (or capture is unsupported): draw without it.
    }
    strokeRef.current = { pointerId: event.pointerId, points: [pointOf(event)] };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stroke = strokeRef.current;
    const context = contextRef.current;
    if (!stroke || !context || stroke.pointerId !== event.pointerId) return;
    const native = event.nativeEvent;
    const samples = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    for (const sample of samples.length > 0 ? samples : [native]) {
      const point = pointOf(sample);
      const last = stroke.points[stroke.points.length - 1]!;
      if (Math.hypot(point.x - last.x, point.y - last.y) < 0.75) continue;
      stroke.points.push(point);
      drawSegment(context, stroke.points);
    }
  };

  const endStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stroke = strokeRef.current;
    const context = contextRef.current;
    const canvas = canvasRef.current;
    if (!stroke || !context || !canvas || stroke.pointerId !== event.pointerId) return;
    strokeRef.current = null;
    const { points } = stroke;
    const last = points[points.length - 1]!;
    if (points.length === 1) {
      // A tap leaves a dot (the point of an "i", a full stop).
      context.beginPath();
      context.arc(last.x, last.y, STROKE_WIDTH * 0.7, 0, Math.PI * 2);
      context.fill();
    } else {
      const previous = points.length > 2 ? midpoint(points[points.length - 2]!, last) : points[0]!;
      context.beginPath();
      context.moveTo(previous.x, previous.y);
      context.lineTo(last.x, last.y);
      context.stroke();
    }
    const dataUrl = canvas.toDataURL('image/png');
    shownRef.current = dataUrl;
    pendingImage.current = null;
    setHasInk(true);
    onChange(dataUrl);
  };

  const clear = () => {
    strokeRef.current = null;
    wipe();
    shownRef.current = null;
    pendingImage.current = null;
    setHasInk(false);
    onChange(null);
  };

  const name = label ?? tr(m.signature);

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <span id={labelId} className="text-sm font-medium text-ink">
          {name}
        </span>
        {disabled ? null : (
          <Button size="sm" variant="ghost" icon={Eraser} onClick={clear} disabled={!hasInk}>
            {tr(common.clear)}
          </Button>
        )}
      </div>
      <div
        className={cn('relative overflow-hidden rounded-md border border-line-strong bg-white', disabled && 'opacity-70')}
        style={{ height }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-labelledby={labelId}
          data-signed={hasInk || undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          className={cn('absolute inset-0 block size-full touch-none select-none', disabled ? 'cursor-not-allowed' : 'cursor-crosshair')}
        />
        {/* Signing line and prompt sit above the canvas so they never end up in the exported image. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-5 bottom-7 border-b border-dashed opacity-35"
          style={{ borderColor: INK }}
        />
        {hasInk || disabled ? null : (
          <p
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-5 bottom-1.5 truncate text-center text-xs opacity-70"
            style={{ color: INK }}
          >
            {tr(m.hint)}
          </p>
        )}
      </div>
    </div>
  );
}
