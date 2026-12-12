import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';

export interface PaperFitProps {
  /** A `DocumentSheet`, `ThermalReceipt` or `ThermalReport`. */
  children: ReactNode;
  /** `'fit'` shrinks the paper to the available width (never enlarges it); a number is an explicit scale (1 = actual size). */
  zoom?: number | 'fit';
  className?: string;
  /** Reports the scale in use, e.g. to show "68%". */
  onScale?: (scale: number) => void;
}

interface Box {
  available: number;
  width: number;
  height: number;
}

/**
 * Shows paper at true proportions inside any container: the document keeps
 * its physical size (210mm / 80mm) for layout and is scaled as a whole, so
 * what you see is what prints. Used by `PrintPreview`; also handy for an
 * inline document preview on a detail page.
 */
export function PaperFit({ children, zoom = 'fit', className, onScale }: PaperFitProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);

  useLayoutEffect(() => {
    const area = areaRef.current;
    const inner = innerRef.current;
    if (!area || !inner) return;
    const measure = () => {
      const next: Box = { available: area.clientWidth, width: inner.offsetWidth, height: inner.offsetHeight };
      setBox((prev) =>
        prev && prev.available === next.available && prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  const measured = box !== null && box.width > 0;
  const scale = !measured ? 1 : zoom === 'fit' ? Math.min(1, box.available / box.width) : zoom;

  const onScaleRef = useRef(onScale);
  onScaleRef.current = onScale;
  useLayoutEffect(() => {
    if (measured) onScaleRef.current?.(scale);
  }, [measured, scale]);

  return (
    <div ref={areaRef} className={clsx('print-fit-area', className)}>
      <div
        className="print-fit"
        data-measured={measured || undefined}
        style={measured ? { width: box.width * scale, height: box.height * scale } : undefined}
      >
        <div
          ref={innerRef}
          className="print-fit__inner"
          style={measured && scale !== 1 ? { transform: `scale(${scale})` } : undefined}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
