// A panel edge that resizes it: drag it, use the arrow keys while it has focus, or double-click to reset.
import type { KeyboardEvent, PointerEvent } from 'react';
import { windowKeys } from '@/lib/sse-debugger';
import { useLocalState } from './useLocalState';

type SetWidth = (next: (width: number) => number) => void;

interface ResizerProps {
  label: string;
  // Absent while the panel keeps its CSS width, as a column does until it is first resized.
  width?: number;
  min: number;
  // The width a pointer at this x gives the panel, which arrow key widens it, and the largest width there is room for.
  measure: (clientX: number, handle: HTMLElement) => number;
  grows: 'left' | 'right';
  clamp: (width: number, handle: HTMLElement) => number;
  setWidth: SetWidth;
  reset: () => void;
  // The width shown now, which arrow keys start from when it may differ from `width`.
  shown?: (handle: HTMLElement) => number;
  className?: string;
}

export function Resizer({ label, width, min, measure, grows, clamp, setWidth, reset, shown, className }: ResizerProps) {
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    handle.dataset.dragging = '';
    const move = (moved: globalThis.PointerEvent) => setWidth(() => clamp(measure(moved.clientX, handle), handle));
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', () => { handle.removeEventListener('pointermove', move); delete handle.dataset.dragging; }, { once:true });
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    // Kept from a table's own arrow keys, such as the lanes', which the edge sits inside.
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const wider = (event.key === 'ArrowRight') === (grows === 'right');
    const from = shown?.(handle);
    setWidth(current => clamp((from ?? current) + (wider ? 24 : -24), handle));
  }
  return (
    <div className={'resizer' + (className ? ' ' + className : '')} role="separator" aria-orientation="vertical" aria-label={label}
      aria-valuenow={width} aria-valuemin={min} tabIndex={0} onPointerDown={start} onKeyDown={key} onDoubleClick={reset} />
  );
}

// The details panel beside Steps and beside a service log's calls: one width for both, kept in this window's storage.
const inspectorDefault = 300;
const inspectorMin = 240;
// The lanes or calls beside it keep at least this much.
const workMin = 240;

export function useInspectorWidth() {
  return useLocalState(windowKeys.inspector, stored => Math.max(inspectorMin, Math.round(Number(stored) || inspectorDefault)));
}

// The inspector's edge, a child of the `.work` grid it sits in, which is what the width is measured against.
export function InspectorResizer({ width, setWidth }: { width: number; setWidth: SetWidth }) {
  const work = (handle: HTMLElement) => handle.parentElement!.getBoundingClientRect();
  return (
    <Resizer className="inspector-resizer" label="Resize details panel" width={width} min={inspectorMin} grows="left"
      measure={(clientX, handle) => work(handle).right - clientX}
      clamp={(next, handle) => Math.round(Math.max(inspectorMin, Math.min(work(handle).width - workMin, next)))}
      setWidth={setWidth} reset={() => setWidth(() => inspectorDefault)} />
  );
}

// A table column's right edge, inside its header cell. Until it is dragged the column keeps its CSS width.
export function useColumnWidth(key: string) {
  return useLocalState<number | undefined>(key, stored => Number(stored) || undefined, value => value ? String(value) : '');
}

export function ColumnResizer({ label, width, setWidth, min, max }: { label: string; width?: number; setWidth: (width?: number) => void; min: number; max: (handle: HTMLElement) => number }) {
  const cell = (handle: HTMLElement) => handle.parentElement!.getBoundingClientRect();
  return (
    <Resizer className="column-resizer" label={label} width={width} min={min} grows="right"
      measure={(clientX, handle) => clientX - cell(handle).left}
      clamp={(next, handle) => Math.round(Math.max(min, Math.min(max(handle), next)))}
      shown={handle => cell(handle).width}
      setWidth={next => setWidth(next(width ?? 0))} reset={() => setWidth(undefined)} />
  );
}
