import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, CheckCircle2, History, RefreshCw, Undo2 } from 'lucide-react';
import { platform } from '../platform';
import { useApp } from '../state/app';
import { useSync } from '../state/sync';
import type { SyncLogRow } from '../db/repo';
import type { Choice, Resolution } from '../sync/resolve';
import { defaultPick, diffFields, resolveConflict, undoSyncBatch } from '../sync/resolve';
import { coerceInput } from '../schema/validate';
import { fieldLabel, INLINE_TYPES, type LocalRecord } from '../schema/types';
import { recordLabel } from '../lib/recordLabel';
import { dateTime, timeAgo } from '../lib/time';
import { cellText } from './DataGrid';
import { EmptyState, Page } from './ui';

const show = (def: Parameters<typeof cellText>[0], v: unknown) => cellText(def, v) || '—';

export function ConflictsView() {
  const { t } = useTranslation();
  const { repo, entities, toast } = useApp();
  const { syncNow } = useSync();
  const [list, setList] = useState<LocalRecord[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});

  const load = useCallback(async () => {
    if (repo) setList(await repo.listConflicts());
  }, [repo]);
  useEffect(() => {
    void load();
    return repo?.subscribe(() => void load());
  }, [repo, load]);

  const rec = list.find((r) => r.uuid === open) ?? null;
  const entity = rec ? entities.find((e) => e.key === rec.entity) : undefined;

  async function resolve(r: Resolution) {
    if (!repo || !rec || !entity) return;
    await resolveConflict(repo, entity, rec.uuid, r);
    toast(t('conflicts.resolved'), 'success');
    setOpen(null);
    setChoices({});
  }

  if (list.length === 0)
    return (
      <div className="h-full overflow-y-auto pt-8">
        <EmptyState icon={CheckCircle2} title={t('conflicts.none')} text={t('conflicts.noneText')}>
          <button className="btn" onClick={() => void syncNow()}>
            <RefreshCw size={16} /> {t('top.sync')}
          </button>
        </EmptyState>
      </div>
    );

  const diffs = rec && entity ? diffFields(entity, rec) : [];
  const changed = diffs.filter((d) => d.differs);
  const same = diffs.filter((d) => !d.differs);

  return (
    <div className="flex h-full">
      <div className={`w-full shrink-0 overflow-y-auto border-r border-line bg-surface p-3 lg:block lg:w-80 ${rec ? 'hidden' : ''}`}>
        <div className="px-2.5 pt-2 pb-4">
          <h1 className="text-xl font-semibold tracking-tight">{t('conflicts.title')}</h1>
          <p className="hint mt-1">{t('conflicts.intro')}</p>
        </div>
        {list.map((r) => {
          const e = entities.find((x) => x.key === r.entity);
          const gone = r.server?.deleted ? t('conflicts.deletedOnServer') : r.local_deleted ? t('conflicts.deletedLocally') : '';
          return (
            <button
              key={r.uuid}
              aria-current={open === r.uuid}
              onClick={() => {
                setOpen(r.uuid);
                setChoices({});
              }}
              className={`mb-1 block w-full rounded-lg px-3 py-2.5 text-left ${open === r.uuid ? 'bg-accent-soft' : 'hover:bg-sunken'}`}
            >
              <span className="block truncate text-sm font-medium">{recordLabel(e?.schema ?? {}, r.data, r.uuid.slice(0, 8))}</span>
              <span className="block truncate text-xs text-muted">
                {e?.label ?? r.entity}
                {gone && ' · ' + gone}
              </span>
            </button>
          );
        })}
      </div>
      <div className={`min-w-0 flex-1 overflow-y-auto lg:block ${rec ? '' : 'hidden'}`}>
        {!rec || !entity ? (
          <EmptyState icon={AlertTriangle} title={t('conflicts.pickTitle')} text={t('conflicts.pick')} />
        ) : (
          <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
            <button className="btn btn-ghost -ml-3 mb-2 lg:hidden" onClick={() => setOpen(null)}>
              <ArrowLeft size={16} /> {t('conflicts.title')}
            </button>
            <p className="text-sm text-muted">{entity.label}</p>
            <h2 className="text-xl font-semibold tracking-tight">{recordLabel(entity.schema, rec.data, rec.uuid.slice(0, 8))}</h2>
            {rec.server?.deleted || rec.local_deleted ? (
              <div className="card mt-5 p-6">
                <p className="text-sm leading-relaxed">{rec.server?.deleted ? t('conflicts.msgServerDeleted') : t('conflicts.msgLocalDeleted')}</p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button className={`btn ${rec.server?.deleted ? 'btn-primary' : 'btn-danger'}`} onClick={() => void resolve('mine')}>
                    {rec.server?.deleted ? t('conflicts.recreate') : t('conflicts.deleteAnyway')}
                  </button>
                  <button className="btn" onClick={() => void resolve('server')}>
                    {rec.server?.deleted ? t('conflicts.acceptDelete') : t('conflicts.keepServerRecord')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {rec.server?._reason === 'unique' && (
                  <p className="note tone-amber mt-4">
                    <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {t('conflicts.unique', { field: rec.server._field ?? '' })}
                  </p>
                )}
                <div className="mt-5 space-y-3">
                  {changed.map((d) => {
                    const choice = choices[d.key] ?? { pick: defaultPick(d.local, d.server) };
                    const fixed = !!d.def.readonly;
                    const pick = (p: 'mine' | 'server' | 'manual') => setChoices({ ...choices, [d.key]: p === 'manual' ? { pick: 'manual', value: d.local ?? '' } : { pick: p } });
                    return (
                      <fieldset key={d.key} className="card p-4" data-differs>
                        <legend className="sr-only">{fieldLabel(d.key, d.def)}</legend>
                        <p className="mb-2.5 flex items-center gap-2 text-sm font-medium">
                          {fieldLabel(d.key, d.def)}
                          {fixed && <span className="text-xs font-normal text-muted">{t('conflicts.serverOwned')}</span>}
                        </p>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {(['mine', 'server'] as const).map((p) => {
                            const on = fixed ? p === 'server' : choice.pick === p;
                            return (
                              <label
                                key={p}
                                className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-brand-500 ${on ? 'border-brand-500 bg-accent-soft' : 'border-line'} ${fixed ? 'opacity-70' : 'cursor-pointer hover:border-edge'}`}
                              >
                                <input type="radio" className="check mt-0.5 outline-none" name={`c-${d.key}`} checked={on} disabled={fixed} onChange={() => pick(p)} />
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs text-muted">{t(p === 'mine' ? 'conflicts.mineLong' : 'conflicts.serverLong')}</span>
                                  <span className="block break-words">{show(d.def, p === 'mine' ? d.local : d.server)}</span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        {!fixed && INLINE_TYPES.includes(d.def.type) && (
                          <label className="mt-2.5 flex flex-wrap items-center gap-2.5 px-3 text-sm">
                            <input type="radio" className="check" name={`c-${d.key}`} checked={choice.pick === 'manual'} onChange={() => pick('manual')} />
                            {t('conflicts.manualLong')}
                            {choice.pick === 'manual' && (
                              <input
                                autoFocus
                                className="input h-8 max-w-sm flex-1 basis-48"
                                aria-label={fieldLabel(d.key, d.def)}
                                defaultValue={String(choice.value ?? '')}
                                onChange={(e) => setChoices({ ...choices, [d.key]: { pick: 'manual', value: coerceInput(d.def, e.target.value) } })}
                              />
                            )}
                          </label>
                        )}
                      </fieldset>
                    );
                  })}
                </div>
                <div className="sticky bottom-0 -mx-4 mt-5 flex flex-wrap gap-2 border-t border-line bg-canvas px-4 py-3.5 sm:-mx-8 sm:px-8">
                  <button className="btn" onClick={() => void resolve('mine')}>
                    {t('conflicts.allMine')}
                  </button>
                  <button className="btn" onClick={() => void resolve('server')}>
                    {t('conflicts.allServer')}
                  </button>
                  <button className="btn btn-primary ml-auto" onClick={() => void resolve(choices)}>
                    {t('conflicts.applyChoices')}
                  </button>
                </div>
                {same.length > 0 && (
                  <details className="mt-3 text-sm">
                    <summary className="w-fit rounded text-muted hover:text-ink">{t('conflicts.sameFields', { count: same.length })}</summary>
                    <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                      {same.map((d) => (
                        <div key={d.key} className="min-w-0">
                          <dt className="text-xs text-muted">{fieldLabel(d.key, d.def)}</dt>
                          <dd className="break-words">{show(d.def, d.local)}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function HistoryView() {
  const { t } = useTranslation();
  const { repo, toast, lang } = useApp();
  const { api, syncNow, connected } = useSync();
  const [rows, setRows] = useState<SyncLogRow[]>([]);

  const load = useCallback(async () => {
    if (repo) setRows(await repo.listSyncLog());
  }, [repo]);
  useEffect(() => {
    void load();
    return repo?.subscribe(() => void load());
  }, [repo, load]);

  async function undo(row: SyncLogRow) {
    if (!repo || !(await platform.confirm(t('history.confirmUndo')))) return;
    const a = await api();
    if (!a) return;
    try {
      const r = await undoSyncBatch(repo, a, row);
      toast(t('history.undone', { count: r.restored }), r.errors ? 'error' : 'success');
      await syncNow();
    } catch (e) {
      const x = e as { status?: number; message?: string };
      toast(x.status === 403 ? t('history.adminOnly') : x.message ?? String(e), 'error');
    }
  }

  const num = (n: number, tone = '') => <span className={n ? `font-medium ${tone}` : 'text-faint'}>{n.toLocaleString()}</span>;

  return (
    <Page title={t('history.title')} text={t('history.intro')} width="max-w-5xl">
      <div className="card overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState icon={History} title={t('history.none')} text={t('history.noneText')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tabular-nums">
              <thead>
                <tr>
                  <th className="w-full">{t('history.when')}</th>
                  <th>
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowUpFromLine size={13} /> {t('history.pushed')}
                    </span>
                  </th>
                  <th>
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowDownToLine size={13} /> {t('history.pulled')}
                    </span>
                  </th>
                  <th>{t('history.conflicts')}</th>
                  <th>{t('history.errors')}</th>
                  <th aria-label={t('history.undo')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td title={new Date(r.started_at).toLocaleString()}>
                      <span className="font-medium">{timeAgo(r.started_at, lang)}</span>
                      <span className="ml-2 text-xs whitespace-nowrap text-muted">{dateTime(r.started_at, lang)}</span>
                      {!r.finished_at && <span className="badge tone-amber ml-2">{t('history.interrupted')}</span>}
                      {r.error && <p className="mt-1 max-w-md text-xs text-red-700 dark:text-red-400">{r.error}</p>}
                    </td>
                    <td>{num(r.pushed)}</td>
                    <td>{num(r.pulled)}</td>
                    <td>{num(r.conflicts, 'text-amber-700 dark:text-amber-400')}</td>
                    <td>{num(r.errors, 'text-red-700 dark:text-red-400')}</td>
                    <td className="text-right whitespace-nowrap">
                      {r.undone_at ? (
                        <span className="badge tone-neutral">{t('history.wasUndone')}</span>
                      ) : (
                        r.batch_id &&
                        r.pushed > 0 && (
                          <button className="btn btn-sm" disabled={!connected} title={t('history.undo')} onClick={() => void undo(r)}>
                            <Undo2 size={14} /> {t('history.undoShort')}
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Page>
  );
}
