import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

type Props = {
  value: number;
  min: number;
  max: number | (() => number);
  defaultValue: number;
  direction?: 'right' | 'left';
  storageKey: string;
  label: string;
  className?: string;
  onChange: (next: number) => void;
};

export function readStoredSidebarWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.round(Math.max(min, Math.min(max, parsed)));
  } catch {
    return fallback;
  }
}

export function ResizeHandle({
  value,
  min,
  max,
  defaultValue,
  direction = 'right',
  storageKey,
  label,
  className = '',
  onChange,
}: Props) {
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const resolveMax = () => (typeof max === 'function' ? max() : max);

  const commit = (raw: number) => {
    const upper = Math.max(min, resolveMax());
    const next = Math.round(Math.max(min, Math.min(upper, raw)));
    onChange(next);
    return next;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startWidth: value };
    document.body.classList.add('is-resizing-sidebar');
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const delta = event.clientX - dragRef.current.startX;
    const nextWidth = direction === 'right' ? dragRef.current.startWidth + delta : dragRef.current.startWidth - delta;
    commit(nextWidth);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const delta = event.clientX - dragRef.current.startX;
    const nextWidth = direction === 'right' ? dragRef.current.startWidth + delta : dragRef.current.startWidth - delta;
    const finalWidth = commit(nextWidth);
    dragRef.current = null;
    document.body.classList.remove('is-resizing-sidebar');
    try {
      localStorage.setItem(storageKey, String(finalWidth));
    } catch {
      // ignore storage errors
    }
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore release errors
    }
  };

  const handleDoubleClick = () => {
    const finalWidth = commit(defaultValue);
    try {
      localStorage.setItem(storageKey, String(finalWidth));
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={typeof max === 'number' ? max : undefined}
      aria-valuenow={value}
      title={`${label} (nhấp đúp để đặt lại)`}
      className={`sidebar-resize-handle ${direction === 'left' ? 'edge-left' : 'edge-right'} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={handleDoubleClick}
    />
  );
}
