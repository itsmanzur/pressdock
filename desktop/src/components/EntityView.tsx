import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { VisibilityState } from '@tanstack/react-table';
import { ChevronDown, Columns3, Download, FileSpreadsheet, FileText, Filter, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { useApp } from '../state/app';
import { platform } from '../platform';
import { fieldLabel, type Entity, type LocalRecord } from '../schema/types';
import DataGrid, { type GridView } from './DataGrid';
import BulkDialogs, { BulkDeleteDialog } from './BulkDialogs';
import { exportEntity, type ExportFormat, type ExportKind } from '../io/save';
import { entityIcon } from '../lib/entityIcon';
import { relationNames, type RelationNames } from '../lib/recordLabel';
import { EmptyState, Popover } from './ui';

export default function EntityView({ entityKey }: { entityKey: string }) {
  const { t } = useTranslation();
  const { repo, entities, site, navigate, toast } = useApp();
  const entity = entities.find((e) => e.key === entityKey);
  const [rows, setRows] = useState<LocalRecord[]>([]);
  const [names, setNames] = useState<RelationNames>(new Map());
  const [loading, setLoading] = useState(true);
  const [showDeleted, setShowDeleted] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [visibility, setVisibility] = useState<VisibilityState>({});
  const [showFilters, setShowFilters] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const viewRef = useRef<GridView | null>(null);
  const [shown, setShown] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const colsKey = `cols:${site?.id}:${entityKey}`;

  // sensible default: first 7 fields visible, rest hidden (user can change; persisted)
  useEffect(() => {
    if (!entity) return;
    let alive = true;
    void platform.kv.get<VisibilityState>(colsKey).then((saved) => {
      if (!alive) return;
      if (saved) setVisibility(saved);
      else {
        const v: VisibilityState = {};
        Object.keys(entity.schema).forEach((k, i) => (v[k] = i < 7));
        setVisibility(v);
      }
    });
    return () => {
      alive = false;
    };
  }, [colsKey, entity]);

  const load = useCallback(async () => {
    if (!repo) return;
    setNames(await relationNames(repo, entityKey));
    setRows(await repo.listRecords(entityKey, showDeleted));
    setErrors(await repo.outboxErrors(entityKey));
    setLoading(false);
  }, [repo, entityKey, showDeleted]);

  useEffect(() => {
    setLoading(true);
    setSelected(new Set());
    setSearch('');
    void load();
  }, [load]);

  // reload when local data changes elsewhere (e.g. form saved, later: sync)
  useEffect(() => {
    if (!repo) return;
    return repo.subscribe(() => void load());
  }, [repo, load]);

  const onVisibility = useCallback(
    (v: VisibilityState) => {
      setVisibility(v);
      void platform.kv.set(colsKey, v);
    },
    [colsKey],
  );

  const onInlineEdit = useCallback(
    async (uuid: string, key: string, value: unknown) => {
      if (!repo || !entity) return;
      try {
        await repo.updateRecord(entity, uuid, { [key]: value });
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), 'error');
      }
    },
    [repo, entity, toast],
  );

  const writableFields = useMemo(
    () => Object.entries(entity?.schema ?? {}).filter(([, d]) => !d.readonly && !d.create_only),
    [entity],
  );

  if (!entity || !repo) return null;

  async function doExport(kind: ExportKind, format: ExportFormat) {
    try {
      const all = kind === 'template' ? [] : await repo!.listRecords(entityKey, false);
      const v = viewRef.current;
      const ok = await exportEntity({ entity: entity as Entity, kind, format, records: all, view: v ? { uuids: v.uuids(), columns: v.columns() } : undefined });
      if (ok) toast(t('export.done'), 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  const Icon = entityIcon(entity.key);
  const canImport = entity.actions.create || entity.actions.update;
  const hiddenCols = Object.keys(entity.schema).filter((k) => visibility[k] === false).length;
  const newButton = entity.actions.create && (
    <button className="btn btn-primary" onClick={() => navigate({ name: 'form', key: entityKey, uuid: null })}>
      <Plus size={17} /> {t('common.new')}
    </button>
  );
  const importButton = canImport && (
    <button className="btn" onClick={() => navigate({ name: 'import', key: entityKey })}>
      <Upload size={16} /> {t('import.button')}
    </button>
  );

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-5 sm:px-6">
        <span className="mr-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Icon size={20} />
        </span>
        <div className="mr-auto min-w-40">
          <h1 className="text-xl leading-6 font-semibold tracking-tight">{entity.label}</h1>
          <p className="text-[13px] text-muted">
            {!canImport && !entity.actions.delete && <>{t('grid.readOnly')} · </>}
            {shown === rows.length || !rows.length ? t('grid.records', { count: rows.length, n: rows.length.toLocaleString() }) : t('grid.rowCount', { count: shown, total: rows.length })}
          </p>
        </div>
        {import.meta.env.DEV && (
          <button
            className="btn btn-ghost"
            title="DEV only"
            onClick={async () => {
              await repo.seedDemo(entity, 50000);
              toast('50,000 demo rows added', 'success');
            }}
          >
            +50k demo
          </button>
        )}
        {importButton}
        <Popover
          className="w-72 p-1.5"
          trigger={({ open, toggle }) => (
            <button className={`btn ${open ? 'btn-on' : ''}`} aria-expanded={open} onClick={toggle}>
              <Download size={16} /> {t('export.button')} <ChevronDown size={15} className="-mr-1 text-faint" />
            </button>
          )}
        >
          {(close) =>
            (
              [
                ['view', t('export.view')],
                ['all', t('export.all')],
                ['template', t('export.template')],
              ] as [ExportKind, string][]
            ).map(([kind, label]) => (
              <div key={kind} className="flex items-center gap-1.5 rounded-lg py-1.5 pr-1.5 pl-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {(['csv', 'xlsx'] as ExportFormat[]).map((format) => (
                  <button
                    key={format}
                    className="btn btn-sm"
                    aria-label={`${label}, ${format.toUpperCase()}`}
                    onClick={() => {
                      close();
                      void doExport(kind, format);
                    }}
                  >
                    {format === 'csv' ? <FileText size={13} /> : <FileSpreadsheet size={13} />} {format.toUpperCase()}
                  </button>
                ))}
              </div>
            ))
          }
        </Popover>
        {newButton}
      </div>

      {selected.size > 0 ? (
        <div className="mx-4 my-3 flex min-h-11 flex-wrap items-center gap-2 rounded-lg bg-accent-soft px-3 py-1 sm:mx-6">
          <span className="mr-2 text-sm font-semibold text-accent">{t('grid.selected', { count: selected.size })}</span>
          {entity.actions.update && writableFields.length > 0 && (
            <button className="btn h-8" onClick={() => setBulk(true)}>
              <Pencil size={15} /> {t('grid.bulkEdit')}
            </button>
          )}
          {entity.actions.delete && (
            <button className="btn h-8 text-red-700 dark:text-red-400" onClick={() => setConfirmDel(true)}>
              <Trash2 size={15} /> {t('common.delete')}
            </button>
          )}
          <button className="btn btn-ghost ml-auto h-8" onClick={() => setSelected(new Set())}>
            <X size={15} /> {t('grid.clearSelection')}
          </button>
        </div>
      ) : (
        <div className="my-3 flex min-h-11 flex-wrap items-center gap-2 px-4 sm:px-6">
          <div className="relative min-w-48 flex-1 sm:max-w-sm">
            <Search size={16} className="pointer-events-none absolute top-2.5 left-3 text-faint" />
            <input className="input pr-9 pl-9" placeholder={t('grid.search')} aria-label={t('grid.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
            {search && (
              <button className="absolute top-1.5 right-1.5 rounded-md p-1 text-faint hover:text-ink" onClick={() => setSearch('')} aria-label={t('form.clear')}>
                <X size={15} />
              </button>
            )}
          </div>
          <button className={`btn ${showFilters ? 'btn-on' : ''}`} aria-pressed={showFilters} onClick={() => setShowFilters((x) => !x)}>
            <Filter size={16} /> {t('grid.filter')}
          </button>
          <Popover
            className="max-h-96 w-64 overflow-y-auto p-1.5"
            trigger={({ open, toggle }) => (
              <button className={`btn ${open ? 'btn-on' : ''}`} aria-expanded={open} onClick={toggle}>
                <Columns3 size={16} /> {t('grid.columns')}
                {hiddenCols > 0 && <span className="text-xs font-normal text-muted tabular-nums">{`${Object.keys(entity.schema).length - hiddenCols}/${Object.keys(entity.schema).length}`}</span>}
              </button>
            )}
          >
            {() =>
              Object.entries(entity.schema).map(([k, d]) => (
                <label key={k} className="menu-item cursor-pointer">
                  <input type="checkbox" className="check" checked={visibility[k] !== false} onChange={(e) => onVisibility({ ...visibility, [k]: e.target.checked })} />
                  <span className="min-w-0 truncate">{fieldLabel(k, d)}</span>
                </label>
              ))
            }
          </Popover>
          {entity.actions.delete && (
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="switch" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} />
              {t('grid.showDeleted')}
            </label>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 border-t border-line">
        {loading ? (
          <div className="space-y-px" aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex h-11 items-center gap-6 px-6">
                <span className="h-3 w-20 animate-pulse rounded bg-sunken" />
                <span className="h-3 w-56 animate-pulse rounded bg-sunken" />
                <span className="h-3 w-32 animate-pulse rounded bg-sunken" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Icon} title={t('grid.emptyTitle')} text={t(entity.actions.create ? 'grid.emptyText' : 'grid.emptyReadOnly')}>
            {importButton}
            {newButton}
          </EmptyState>
        ) : (
          <DataGrid
            entity={entity}
            rows={rows}
            names={names}
            selected={selected}
            onSelect={setSelected}
            onOpen={(uuid) => navigate({ name: 'form', key: entityKey, uuid })}
            onInlineEdit={onInlineEdit}
            visibility={visibility}
            onVisibility={onVisibility}
            globalFilter={search}
            showFilters={showFilters}
            onCount={setShown}
            errors={errors}
            viewRef={viewRef}
          />
        )}
      </div>

      {bulk && <BulkDialogs entity={entity} records={rows.filter((r) => selected.has(r.uuid))} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setSelected(new Set()); }} />}
      {confirmDel && (
        <BulkDeleteDialog
          entity={entity}
          records={rows.filter((r) => selected.has(r.uuid))}
          onClose={() => setConfirmDel(false)}
          onDone={() => {
            setConfirmDel(false);
            setSelected(new Set());
          }}
        />
      )}
    </div>
  );
}
