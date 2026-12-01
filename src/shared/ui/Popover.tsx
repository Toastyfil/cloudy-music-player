import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * A small floating panel anchored to a control.
 *
 * The player bar clips its own overflow, so anything that opens above it is
 * rendered into the body and placed with fixed coordinates instead of being a
 * child of the bar. Position is expressed from the right and bottom edges, which
 * means the panel needs no measuring pass to sit above its trigger.
 */
export function Popover({
  anchor,
  open,
  onClose,
  children,
  width,
  align = 'end',
  gap = 10,
  className,
}: {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width: number;
  align?: 'start' | 'center' | 'end';
  gap?: number;
  className?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ right: number; bottom: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor) {
      setPosition(null);
      return;
    }
    const measure = () => {
      const rect = anchor.getBoundingClientRect();
      const panelWidth = panelRef.current?.offsetWidth ?? width;
      const viewport = window.innerWidth;
      const edge =
        align === 'end'
          ? viewport - rect.right
          : align === 'start'
            ? viewport - rect.left - panelWidth
            : viewport - (rect.left + rect.width / 2) - panelWidth / 2;
      setPosition({
        right: Math.max(10, Math.min(edge, viewport - panelWidth - 10)),
        bottom: window.innerHeight - rect.top + gap,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, anchor, align, gap, width]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchor, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      style={{ right: position?.right ?? 0, bottom: position?.bottom ?? 0, width }}
      className={
        className ??
        'fixed z-[80] overflow-hidden rounded-2xl border border-line bg-[color:var(--bg-elevated)] shadow-[var(--shadow)]'
      }
    >
      {children}
    </div>,
    document.body,
  );
}
