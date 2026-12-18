import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { BedsTable, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { findLinks } from '../lib/links';
import { LinkifiedText } from './LinkifiedText';

interface BedsTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

const MAX_COLUMNS = 12;
const MAX_ROWS = 60;
const DEFAULT_WIDTH = 150;
const MIN_WIDTH = 48;
const MAX_WIDTH = 800;
const ACTION_WIDTH = 32;

const cellCls =
  'block w-full resize-none overflow-hidden bg-transparent px-1.5 py-1 text-sm leading-snug break-words placeholder:text-[#B2BBB5] hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)] rounded';

/** A textarea that grows with its text, so long cells wrap instead of scrolling. */
function WrapCell({
  value,
  className = '',
  onFocus,
  onBlur,
  autoFocus,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  const showLinks = !focused && findLinks(value).length > 0;
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit);
  useEffect(() => {
    // Column resizes change the wrap, so refit when the cell's width changes.
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showLinks]);

  if (showLinks) {
    return (
      <div
        role="textbox"
        tabIndex={0}
        aria-label={props['aria-label']}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          setFocused(true);
        }}
        onFocus={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          setFocused(true);
        }}
        className={`${className} cursor-text whitespace-pre-wrap break-words`}
      >
        <LinkifiedText inline text={value} />
      </div>
    );
  }

  return (
    <textarea
      ref={ref}
      rows={1}
      {...props}
      value={value}
      autoFocus={focused || autoFocus}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      className={className}
    />
  );
}

function widthsOf(t: BedsTable): number[] {
  return t.columns.map((_, i) => t.widths?.[i] ?? DEFAULT_WIDTH);
}

/** A plain table anyone can edit: rename, add, remove and resize columns; add or remove rows. */
export function BedsTab({ state, onRefresh }: BedsTabProps) {
  const { trip } = state;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [table, setTable] = useState<BedsTable>(trip.beds);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ col: number; startX: number; startW: number } | null>(null);

  // Take in edits from others unless someone is typing in or resizing the table.
  const serverKey = JSON.stringify(trip.beds);
  useEffect(() => {
    if (drag.current || wrapRef.current?.contains(document.activeElement)) return;
    setTable(trip.beds);
  }, [serverKey]);

  const save = async (next: BedsTable) => {
    setError(null);
    try {
      await api.updateTripDetails(trip.slug, { beds: next });
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    }
  };

  const saveIfChanged = () => {
    if (JSON.stringify(table) !== serverKey) void save(table);
  };

  const change = (next: BedsTable, persist: boolean) => {
    setTable(next);
    if (persist) void save(next);
  };

  const widths = widthsOf(table);
  const setHeader = (c: number, v: string) =>
    change({ ...table, columns: table.columns.map((x, i) => (i === c ? v : x)) }, false);
  const setCell = (r: number, c: number, v: string) =>
    change(
      { ...table, rows: table.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) },
      false,
    );
  const addRow = () =>
    change({ ...table, rows: [...table.rows, table.columns.map(() => '')] }, true);
  const removeRow = (r: number) =>
    change({ ...table, rows: table.rows.filter((_, i) => i !== r) }, true);
  const addColumn = () =>
    change(
      {
        columns: [...table.columns, ''],
        rows: table.rows.map((row) => [...row, '']),
        widths: [...(table.widths ?? table.columns.map(() => null)), null],
      },
      true,
    );
  const removeColumn = (c: number) =>
    change(
      {
        columns: table.columns.filter((_, i) => i !== c),
        rows: table.rows.map((row) => row.filter((_, i) => i !== c)),
        widths: (table.widths ?? table.columns.map(() => null)).filter((_, i) => i !== c),
      },
      true,
    );

  const setWidth = (c: number, w: number, persist: boolean) => {
    const next = widths.map((x, i) =>
      i === c ? Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w))) : (table.widths?.[i] ?? null),
    );
    change({ ...table, widths: next }, persist);
  };

  const onResizeStart = (c: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { col: c, startX: e.clientX, startW: widths[c]! };
  };
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setWidth(d.col, d.startW + e.clientX - d.startX, false);
  };
  const onResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setWidth(d.col, d.startW + e.clientX - d.startX, true);
  };

  const totalWidth = widths.reduce((a, b) => a + b, 0) + ACTION_WIDTH;

  return (
    <div className="space-y-3" ref={wrapRef}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Beds</h2>
        <span className="text-xs text-[#6B7770]">Drag a column’s right edge to resize it.</span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--c-border)] bg-white/60">
        <table className="table-fixed border-collapse text-sm" style={{ width: totalWidth, minWidth: '100%' }}>
          <colgroup>
            {widths.map((w, c) => (
              <col key={c} style={{ width: w }} />
            ))}
            <col style={{ width: ACTION_WIDTH }} />
          </colgroup>
          <thead>
            <tr className="border-b border-[var(--c-border)] bg-[var(--c-surface)]/60">
              {table.columns.map((col, c) => (
                <th key={c} className="relative p-0.5 text-left align-top font-semibold border-r border-[var(--c-border)]">
                  <div className="flex items-start gap-0.5 pr-1.5">
                    <WrapCell
                      value={col}
                      maxLength={80}
                      onChange={(e) => setHeader(c, e.target.value)}
                      onBlur={saveIfChanged}
                      placeholder="Column"
                      aria-label={`Column ${c + 1} heading`}
                      className={`${cellCls} font-semibold text-[var(--c-ink)]`}
                    />
                    {table.columns.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeColumn(c)}
                        title="Remove column"
                        aria-label={`Remove column ${col || c + 1}`}
                        className="mt-1 p-0.5 rounded text-[#A3ACA6] hover:text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Resize column ${col || c + 1}`}
                    title="Drag to resize"
                    onPointerDown={onResizeStart(c)}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeEnd}
                    onPointerCancel={onResizeEnd}
                    onDoubleClick={() => setWidth(c, DEFAULT_WIDTH, true)}
                    className="absolute top-0 -right-1.5 z-10 h-full w-3 cursor-col-resize touch-none group"
                  >
                    <span className="mx-auto block h-full w-0.5 group-hover:bg-[var(--c-accent)]" />
                  </div>
                </th>
              ))}
              <th className="p-0.5 align-top">
                {table.columns.length < MAX_COLUMNS && (
                  <button
                    type="button"
                    onClick={addColumn}
                    title="Add column"
                    aria-label="Add column"
                    className="p-1.5 rounded text-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r} className="border-b border-[var(--c-border)] last:border-b-0">
                {row.map((cell, c) => (
                  <td key={c} className="p-0.5 align-top border-r border-[var(--c-border)]/60">
                    <WrapCell
                      value={cell}
                      maxLength={500}
                      onChange={(e) => setCell(r, c, e.target.value)}
                      onBlur={saveIfChanged}
                      aria-label={`${table.columns[c] || `Column ${c + 1}`}, row ${r + 1}`}
                      className={cellCls}
                    />
                  </td>
                ))}
                <td className="p-0.5 align-top">
                  <button
                    type="button"
                    onClick={() => removeRow(r)}
                    title="Remove row"
                    aria-label={`Remove row ${r + 1}`}
                    className="p-1 mt-0.5 rounded text-[#A3ACA6] hover:text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {table.rows.length < MAX_ROWS && (
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add row
        </button>
      )}

      {error && <p className="text-xs text-[#8F3A1E]">{error}</p>}
    </div>
  );
}
