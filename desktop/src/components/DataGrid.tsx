import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Check, Lock, Minus, Paperclip, SearchX, SquarePen } from 'lucide-react';
import {
  enumOptions,
  fieldLabel,
  INLINE_TYPES,
  type Entity,
  type FieldDef,
  type LocalRecord,
} from '../schema/types';
import { coerceInput, validateValue } from '../schema/validate';
import { htmlToText } from '../lib/html';
import { relationKey, type RelationNames } from '../lib/recordLabel';
import { EmptyState, StatusBadge } from './ui';

const ROW_H = 44;
const W_SELECT = 44;
const W_OPEN = 36;
const W_STATUS = 124;
const W_LEAD = W_SELECT + W_OPEN + W_STATUS;

const isNumber = (def: FieldDef) => def.type === 'int' || def.type === 'float';
const isOn = (v: unknown) => v === true || v === 1 || v === '1';
const enumLabel = (def: FieldDef, v: unknown) => enumOptions(def).find((o) => o.value === String(v))?.label ?? String(v);

export function cellText(def: FieldDef, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  switch (def.type) {
    case 'bool':
      return v === true || v === 1 || v === '1' ? '✓' : '–';
    case 'html':
      return htmlToText(String(v)).slice(0, 160);
    case 'list':
      return Array.isArray(v) ? v.join(', ') : String(v);
    case 'object':
      return '{…}';
    case 'relation':
    case 'media':
      return typeof v === 'string' && v.startsWith('pending:') ? '📎' : `#${String(v)}`;
    default:
      return String(v);
  }
}

/** Text as the user sees it: the name of a related record when it is on this device, else its id. */
const shownText = (def: FieldDef, v: unknown, names: RelationNames): string =>
  (def.type === 'relation' && names.get(relationKey(def.target, v))) || cellText(def, v);

const sortValue = (def: FieldDef, v: unknown, names: RelationNames): number | string => {
  if (def.type === 'int' || def.type === 'float' || def.type === 'media') {
    const n = Number(v);
    return Number.isFinite(n) ? n : Number.NEGATIVE_INFINITY;
  }
  if (def.type === 'bool') return v === true || v === 1 || v === '1' ? 1 : 0;
  return shownText(def, v, names).toLowerCase();
};

/** What a cell shows; `shownText` is the plain text used for search, sorting and tooltips. */
function CellValue({ def, value, names }: { def: FieldDef; value: unknown; names: RelationNames }) {
  const text = shownText(def, value, names);
  if (!text) return null;
  if (def.type === 'bool') return isOn(value) ? <Check size={16} className="text-emerald-600 dark:text-emerald-400" /> : <Minus size={16} className="text-faint" />;
  if (def.type === 'enum') return <span className="badge tone-neutral min-w-0 shrink truncate">{enumLabel(def, value)}</span>;
  if (text === '📎') return <Paperclip size={15} className="text-muted" />;
  return <span className="truncate">{text}</span>;
}

interface Props {
  entity: Entity;
  rows: LocalRecord[];
  names: RelationNames;
  selected: Set<string>;
  onSelect: (next: Set<string>) => void;
  onOpen: (uuid: string) => void;
  onInlineEdit: (uuid: string, key: string, value: unknown) => Promise<void>;
  visibility: VisibilityState;
  onVisibility: (v: VisibilityState) => void;
  globalFilter: string;
  /** show the filter field under every column; hiding it clears the filters */
  showFilters: boolean;
  onCount?: (n: number) => void;
  /** uuid -> last push error */
  errors?: Record<string, string>;
  /** filled with getters for the current (filtered + sorted) rows and visible columns, for export */
  viewRef?: { current: GridView | null };
}

export interface GridView {
  uuids: () => string[];
  columns: () => string[];
}

interface EditingCell {
  uuid: string;
  key: string;
}

function DataGridInner({ entity, rows, names, selected, onSelect, onOpen, onInlineEdit, visibility, onVisibility, globalFilter, showFilters, onCount, errors, viewRef }: Props) {
  const { t } = useTranslation();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [colFilters, setColFilters] = useState<ColumnFiltersState>([]);
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const lastClicked = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const canUpdate = entity.actions.update;

  useEffect(() => {
    if (!showFilters) setColFilters((f) => (f.length ? [] : f));
  }, [showFilters]);

  const columns = useMemo<ColumnDef<LocalRecord>[]>(
    () =>
      Object.entries(entity.schema).map(([key, def], i) => ({
        id: key,
        header: fieldLabel(key, def),
        accessorFn: (r: LocalRecord) => r.data[key],
        size: def.type === 'html' || def.type === 'text' || (i === 0 && def.type === 'string') ? 260 : def.type === 'bool' ? 110 : def.type === 'int' ? 120 : def.type === 'date' || def.type === 'enum' ? 150 : 180,
        sortingFn: (a, b, id) => {
          const x = sortValue(def, a.getValue(id), names);
          const y = sortValue(def, b.getValue(id), names);
          return x < y ? -1 : x > y ? 1 : 0;
        },
        filterFn: (row, id, filter: string) => {
          const v = row.getValue(id);
          if (def.type === 'enum' || def.type === 'bool') return filter === '' || String(v ?? '') === filter || (def.type === 'bool' && cellText(def, v) === (filter === 'true' ? '✓' : '–'));
          return shownText(def, v, names).toLowerCase().includes(filter.toLowerCase());
        },
        meta: { def },
      })),
    [entity.schema, names],
  );

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, columnFilters: colFilters, columnVisibility: visibility, globalFilter },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColFilters,
    onColumnVisibilityChange: (u) => onVisibility(typeof u === 'function' ? u(visibility) : u),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getRowId: (r) => r.uuid,
    globalFilterFn: (row, _id, q: string) => {
      const needle = q.toLowerCase();
      if (!needle) return true;
      for (const [key, def] of Object.entries(entity.schema)) {
        const v = row.original.data[key];
        const text = shownText(def, v, names);
        if (text.toLowerCase().includes(needle)) return true;
        if (def.type === 'enum' && text && enumLabel(def, v).toLowerCase().includes(needle)) return true;
      }
      return String(row.original.remote_id ?? '').includes(needle);
    },
  });

  const modelRows = table.getRowModel().rows;
  const visibleCols = table.getVisibleLeafColumns();
  const totalWidth = W_LEAD + visibleCols.reduce((s, c) => s + c.getSize(), 0);

  if (viewRef) viewRef.current = { uuids: () => modelRows.map((r) => r.id), columns: () => visibleCols.map((c) => c.id) };

  const shownCount = modelRows.length;
  useEffect(() => {
    onCount?.(shownCount);
  }, [shownCount, onCount]);

  const virt = useVirtualizer({
    count: modelRows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_H,
    overscan: 14,
  });

  const toggleRow = useCallback(
    (index: number, uuid: string, shift: boolean) => {
      const next = new Set(selected);
      if (shift && lastClicked.current !== null) {
        const [a, b] = [Math.min(lastClicked.current, index), Math.max(lastClicked.current, index)];
        for (let i = a; i <= b; i++) next.add(modelRows[i].original.uuid);
      } else if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      lastClicked.current = index;
      onSelect(next);
    },
    [selected, modelRows, onSelect],
  );

  const allSelected = modelRows.length > 0 && modelRows.every((r) => selected.has(r.original.uuid));

  async function commit(r: LocalRecord, key: string, def: FieldDef, raw: string | boolean) {
    const value = typeof raw === 'boolean' ? raw : coerceInput(def, raw);
    const blankRequired = def.required && (value === '' || value === null);
    const err = blankRequired ? { key: 'required' } : validateValue(def, value);
    if (err) {
      setEditError(t(`validation.${err.key}`, { ...(err.params ?? {}) }));
      return;
    }
    setEditError(null);
    setEditing(null);
    await onInlineEdit(r.uuid, key, value);
  }

  // columns share the spare width of a wide window
  const gridTemplate = `${W_LEAD}px ${visibleCols.map((c) => `minmax(${c.getSize()}px, ${c.getSize()}fr)`).join(' ')}`;
  // the checkbox, open button and status stay in view while scrolling sideways
  const lead = 'z-10 flex items-center bg-inherit sm:sticky sm:left-0';

  return (
    <div ref={scroller} className="@container relative h-full overflow-auto bg-surface" data-testid="grid-scroller">
      <div style={{ width: totalWidth, minWidth: '100%' }}>
        {/* header */}
        <div className="sticky top-0 z-20 border-b border-line bg-sunken" style={{ display: 'grid', gridTemplateColumns: gridTemplate }}>
          <div className={`h-10 ${lead}`}>
            <span className="flex justify-center" style={{ width: W_SELECT }}>
              <input
                type="checkbox"
                className="check"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = !allSelected && selected.size > 0;
                }}
                onChange={() => onSelect(allSelected ? new Set() : new Set(modelRows.map((r) => r.original.uuid)))}
                aria-label={t('grid.selectAll')}
              />
            </span>
            <span style={{ width: W_OPEN }} />
            <span className="px-2 text-xs font-semibold text-muted">{t('grid.status')}</span>
          </div>
          {table.getHeaderGroups()[0].headers.filter((h) => h.column.getIsVisible()).map((h) => {
            const sorted = h.column.getIsSorted();
            const def = h.column.columnDef.meta as { def: FieldDef };
            return (
              <button
                key={h.id}
                className={`group flex h-10 min-w-0 items-center gap-1.5 px-3 text-left text-xs font-semibold text-muted hover:text-ink ${isNumber(def.def) ? 'flex-row-reverse text-right' : ''} ${sorted ? 'text-ink' : ''}`}
                onClick={h.column.getToggleSortingHandler()}
                title={t('grid.sort')}
              >
                <span className="truncate">{flexRender(h.column.columnDef.header, h.getContext())}</span>
                {def.def.readonly && <Lock size={11} className="shrink-0 text-faint" aria-label={t('form.readonly')} />}
                {sorted === 'asc' ? (
                  <ArrowUp size={13} className="shrink-0 text-accent" />
                ) : sorted === 'desc' ? (
                  <ArrowDown size={13} className="shrink-0 text-accent" />
                ) : (
                  <ArrowUpDown size={13} className="shrink-0 opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60" />
                )}
              </button>
            );
          })}
        </div>
        {/* per-column filters */}
        {showFilters && (
        <div className="sticky top-10 z-20 border-b border-line bg-surface" style={{ display: 'grid', gridTemplateColumns: gridTemplate }}>
          <div className={lead} />
          {visibleCols.map((c) => {
            const def = (c.columnDef.meta as { def: FieldDef }).def;
            const val = (c.getFilterValue() as string) ?? '';
            return (
              <div key={c.id} className="p-1.5">
                {def.type === 'enum' || def.type === 'bool' ? (
                  <select className="input input-sm" value={val} onChange={(e) => c.setFilterValue(e.target.value || undefined)} aria-label={t('grid.filter')}>
                    <option value="">{t('grid.all')}</option>
                    {def.type === 'bool' ? (
                      <>
                        <option value="true">✓</option>
                        <option value="false">–</option>
                      </>
                    ) : (
                      enumOptions(def).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))
                    )}
                  </select>
                ) : (
                  <input className="input input-sm" placeholder={t('grid.filter')} value={val} onChange={(e) => c.setFilterValue(e.target.value || undefined)} />
                )}
              </div>
            );
          })}
        </div>
        )}

        {/* virtualized body */}
        <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
          {modelRows.length === 0 && (
            <div className="sticky left-0 w-[100cqw]">
              <EmptyState icon={SearchX} title={t('grid.noMatch')} text={t('grid.noMatchText')} />
            </div>
          )}
          {virt.getVirtualItems().map((vi) => {
            const row = modelRows[vi.index];
            const r = row.original;
            const isSel = selected.has(r.uuid);
            const deleted = r.status === 'deleted';
            return (
              <div
                key={row.id}
                data-index={vi.index}
                data-testid="grid-row"
                className={`group absolute top-0 left-0 w-full border-b border-line text-sm ${isSel ? 'bg-accent-soft' : 'bg-surface hover:bg-canvas'} ${deleted ? 'text-faint' : ''}`}
                style={{ height: ROW_H, transform: `translateY(${vi.start}px)`, display: 'grid', gridTemplateColumns: gridTemplate }}
              >
                <div className={lead}>
                  <span className="flex justify-center" style={{ width: W_SELECT }}>
                    <input
                      type="checkbox"
                      className="check"
                      checked={isSel}
                      onChange={() => undefined}
                      onClick={(e) => toggleRow(vi.index, r.uuid, e.shiftKey)}
                      aria-label={t('grid.selectRow')}
                    />
                  </span>
                  <span style={{ width: W_OPEN }}>
                    <button className="btn btn-ghost btn-icon btn-sm text-faint group-hover:text-accent" onClick={() => onOpen(r.uuid)} title={t('grid.open')} aria-label={t('grid.open')}>
                      <SquarePen size={16} />
                    </button>
                  </span>
                  <span className="flex items-center gap-1.5 px-2">
                    <StatusBadge status={r.status} />
                    {errors?.[r.uuid] && (
                      <span className="cursor-help text-red-600 dark:text-red-400" title={errors[r.uuid]} data-testid="row-error">
                        <AlertTriangle size={15} />
                      </span>
                    )}
                  </span>
                </div>
                {visibleCols.map((c, ci) => {
                  const def = (c.columnDef.meta as { def: FieldDef }).def;
                  const v = r.data[c.id];
                  const editable = canUpdate && !deleted && !def.readonly && !(def.create_only && r.status !== 'new') && INLINE_TYPES.includes(def.type);
                  const isEditing = editing?.uuid === r.uuid && editing.key === c.id;
                  if (isEditing) {
                    return (
                      <div key={c.id} className="relative flex min-w-0 items-center px-1.5">
                        {def.type === 'enum' ? (
                          <select
                            autoFocus
                            className="input h-8 px-2"
                            defaultValue={v === null || v === undefined ? '' : String(v)}
                            onChange={(e) => void commit(r, c.id, def, e.target.value)}
                            onBlur={() => setEditing(null)}
                            onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                          >
                            <option value="">{t('form.choose')}</option>
                            {enumOptions(def).map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            autoFocus
                            className={`input h-8 px-2 ${editError ? 'input-error' : ''}`}
                            type={def.type === 'date' ? 'date' : def.type === 'int' || def.type === 'float' ? 'number' : 'text'}
                            step={def.type === 'float' ? 'any' : undefined}
                            defaultValue={v === null || v === undefined ? '' : String(v)}
                            title={editError ?? undefined}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commit(r, c.id, def, (e.target as HTMLInputElement).value);
                              if (e.key === 'Escape') {
                                setEditing(null);
                                setEditError(null);
                              }
                            }}
                            onBlur={(e) => {
                              if (!editError) void commit(r, c.id, def, e.target.value);
                              else {
                                setEditing(null);
                                setEditError(null);
                              }
                            }}
                          />
                        )}
                        {editError && <span className="absolute top-full left-1.5 z-30 rounded-md bg-red-600 px-2 py-1 text-xs whitespace-nowrap text-white shadow-pop">{editError}</span>}
                      </div>
                    );
                  }
                  if (def.type === 'bool' && editable) {
                    return (
                      <div key={c.id} className="flex items-center px-3">
                        <input type="checkbox" className="check" aria-label={fieldLabel(c.id, def)} checked={isOn(v)} onChange={(e) => void commit(r, c.id, def, e.target.checked)} />
                      </div>
                    );
                  }
                  return (
                    <div
                      key={c.id}
                      className={`flex min-w-0 items-center px-3 ${editable ? 'cursor-text' : ''} ${isNumber(def) ? 'justify-end tabular-nums' : ''} ${ci === 0 ? 'font-medium' : ''} ${deleted ? 'line-through' : def.readonly && ci > 0 ? 'text-muted' : ''}`}
                      title={def.type === 'bool' ? undefined : shownText(def, v, names)}
                      onDoubleClick={() => {
                        if (editable) {
                          setEditError(null);
                          setEditing({ uuid: r.uuid, key: c.id });
                        } else onOpen(r.uuid);
                      }}
                    >
                      <CellValue def={def} value={v} names={names} />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default memo(DataGridInner);
