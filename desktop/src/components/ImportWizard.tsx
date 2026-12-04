import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Download, FileSpreadsheet, FileUp, Save, Upload } from 'lucide-react';
import { useApp } from '../state/app';
import { platform } from '../platform';
import { fieldLabel, type Entity } from '../schema/types';
import { applyTemplate, autoMap, REMOTE_ID, targetsFor, toTemplate, UUID, type MappingTemplate } from '../io/mapping';
import type { ParsedSheet } from '../io/parse';
import type { ImportConfig, ImportMode, PlanContext, PlannedRow, PlanSummary } from '../io/plan';
import { parseInWorker, planInWorker } from '../io/run';
import { exportEntity } from '../io/save';
import { EmptyState, FieldWrap } from './ui';

type Step = 'file' | 'map' | 'preview' | 'done';
const STEPS: Step[] = ['file', 'map', 'preview', 'done'];

function Progress({ value, label }: { value: number; label?: string }) {
  return (
    <div className="space-y-2" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
      {label && <p className="hint">{label}</p>}
    </div>
  );
}

export default function ImportWizard({ entityKey }: { entityKey: string | null }) {
  const { t } = useTranslation();
  const { repo, entities, site, navigate, toast } = useApp();
  const importable = useMemo(() => entities.filter((e) => e.actions.create || e.actions.update), [entities]);
  const [key, setKey] = useState(entityKey ?? importable[0]?.key ?? '');
  const entity = entities.find((e) => e.key === key);

  const [step, setStep] = useState<Step>('file');
  const [file, setFile] = useState<{ name: string; buf: ArrayBuffer } | null>(null);
  const [parsed, setParsed] = useState<ParsedSheet | null>(null);
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [mode, setMode] = useState<ImportMode>('create');
  const [matchBy, setMatchBy] = useState<string>(REMOTE_ID);
  const [relMatch, setRelMatch] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<{ rows: PlannedRow[]; summary: PlanSummary } | null>(null);
  const [onlyBad, setOnlyBad] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(true);
  const [templates, setTemplates] = useState<MappingTemplate[]>([]);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: number } | null>(null);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const tplKey = `imptpl:${site?.id}:${key}`;
  useEffect(() => {
    void platform.kv.get<MappingTemplate[]>(tplKey).then((v) => setTemplates(v ?? []));
  }, [tplKey]);

  if (!repo || !entity) return <EmptyState icon={Upload} title={t('import.noEntity')} />;

  const targets = targetsFor(entity);
  const relFields = Object.entries(entity.schema).filter(([k, d]) => d.type === 'relation' && mapping.includes(k));
  const needsMatch = mode !== 'create';
  const matchChoices = [
    { key: REMOTE_ID, label: t('import.matchRemote') },
    { key: UUID, label: 'UUID' },
    ...Object.entries(entity.schema)
      .filter(([, d]) => !d.readonly && ['string', 'int', 'enum'].includes(d.type))
      .map(([k, d]) => ({ key: k, label: fieldLabel(k, d) })),
  ];
  const matchColumnMapped = mapping.includes(matchBy);

  async function chooseFile(f: File) {
    setBusy({ label: t('import.reading'), p: 0 });
    try {
      const buf = await f.arrayBuffer();
      setFile({ name: f.name, buf });
      const p = await parseInWorker(buf, f.name, undefined, (v) => setBusy({ label: t('import.reading'), p: v }));
      setParsed(p);
      setMapping(autoMap(p.headers, entity!));
      setPlan(null);
      setResult(null);
      if (!p.rows.length) toast(t('import.emptyFile'), 'error');
    } catch (e) {
      toast(`${t('import.readFailed')}: ${e instanceof Error ? e.message : String(e)}`, 'error');
      setParsed(null);
    } finally {
      setBusy(null);
    }
  }

  async function chooseSheet(sheet: string) {
    if (!file) return;
    setBusy({ label: t('import.reading'), p: 0 });
    try {
      const p = await parseInWorker(file.buf, file.name, sheet, (v) => setBusy({ label: t('import.reading'), p: v }));
      setParsed(p);
      setMapping(autoMap(p.headers, entity!));
    } finally {
      setBusy(null);
    }
  }

  async function saveTemplate() {
    if (!parsed) return;
    const name = window.prompt(t('import.templateName'), entity!.label);
    if (!name) return;
    const next = [...templates.filter((x) => x.name !== name), toTemplate(name, parsed.headers, mapping)];
    setTemplates(next);
    await platform.kv.set(tplKey, next);
    toast(t('import.templateSaved'), 'success');
  }

  async function buildPreview() {
    if (!parsed) return;
    setBusy({ label: t('import.validating'), p: 0 });
    try {
      const existing = await repo!.listRecords(entity!.key, true);
      const related: PlanContext['related'] = {};
      for (const [, d] of Object.entries(entity!.schema)) {
        const tk = d.type === 'relation' ? d.target : undefined;
        const ent = tk ? entities.find((e: Entity) => e.key === tk) : undefined;
        if (ent && !related[ent.key]) related[ent.key] = { entity: ent, records: await repo!.listRecords(ent.key, false) };
      }
      const cfg: ImportConfig = { mode, matchBy, mapping, relationMatch: relMatch };
      const res = await planInWorker(parsed, cfg, { entity: entity!, existing, related }, (p) => setBusy({ label: t('import.validating'), p }));
      setPlan(res);
      setSkipInvalid(true);
      setOnlyBad(res.summary.invalid > 0);
      setStep('preview');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function doImport() {
    if (!plan) return;
    const good = plan.rows.filter((r) => !r.errors.length && r.action !== 'skip');
    setBusy({ label: t('import.importing'), p: 0 });
    try {
      const r = await repo!.importItems(
        entity!,
        good.map((g) => ({ action: g.action as 'create' | 'update', uuid: g.uuid, data: g.data })),
        (d, tot) => setBusy({ label: t('import.importing'), p: tot ? d / tot : 1 }),
      );
      setResult({ ...r, skipped: plan.rows.length - good.length });
      setStep('done');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  const unmappedRequired = Object.entries(entity.schema).filter(([k, d]) => d.required && !d.readonly && !mapping.includes(k));
  const noKeyColumn = needsMatch && !matchColumnMapped;
  const canNext = !!parsed && parsed.rows.length > 0 && mapping.some(Boolean) && !noKeyColumn;
  const idx = STEPS.indexOf(step);
  const canWrite = mode === 'update' ? entity.actions.update : mode === 'create' ? entity.actions.create : entity.actions.create && entity.actions.update;

  const visibleRows = plan ? (onlyBad ? plan.rows.filter((r) => r.errors.length || r.warnings.length) : plan.rows).slice(0, 200) : [];
  const shownCols = mapping.filter((m) => m && m !== REMOTE_ID && m !== UUID);
  const errText = (e: { key: string; params?: Record<string, string | number> }) => t(e.key, { ...(e.params ?? {}) });
  const importableCount = plan ? plan.rows.filter((r) => !r.errors.length && r.action !== 'skip').length : 0;
  const blocked = !!plan && plan.summary.invalid > 0 && !skipInvalid;

  return (
    <div className="h-full overflow-y-auto">
    <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-5 px-4 pt-6 sm:px-8 sm:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-2xl leading-8 font-semibold tracking-tight">{t('import.title')}</h1>
          <p className="mt-0.5 text-sm text-muted">{entity.label}</p>
        </div>
        <ol className="flex items-center gap-2 text-sm">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2" aria-current={i === idx ? 'step' : undefined}>
              {i > 0 && <span className={`h-px w-4 sm:w-8 ${i <= idx ? 'bg-brand-500' : 'bg-edge'}`} />}
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${i === idx ? 'bg-brand-600 text-white' : i < idx ? 'bg-accent-soft text-accent' : 'bg-sunken text-muted'}`}
              >
                {i < idx ? <Check size={14} strokeWidth={2.5} /> : i + 1}
              </span>
              <span className={`${i === idx ? 'font-medium' : 'hidden text-muted sm:inline'}`}>{t(`import.step.${s}`)}</span>
            </li>
          ))}
        </ol>
      </div>

      {busy && <Progress value={busy.p} label={busy.label} />}

      {step === 'file' && (
        <div className="card space-y-5 p-5 sm:p-6">
          <FieldWrap label={t('import.entity')}>
            <select
              className="input max-w-xs"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setParsed(null);
                setMapping([]);
              }}
            >
              {importable.map((e) => (
                <option key={e.key} value={e.key}>
                  {e.label}
                </option>
              ))}
            </select>
          </FieldWrap>
          <div
            role="button"
            tabIndex={0}
            className={`flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${over ? 'border-brand-500 bg-accent-soft' : 'border-edge hover:border-brand-500 hover:bg-canvas'}`}
            onClick={() => fileInput.current?.click()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              fileInput.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const f = e.dataTransfer.files[0];
              if (f) void chooseFile(f);
            }}
          >
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent">{file ? <FileSpreadsheet size={24} /> : <FileUp size={24} />}</span>
            <span className="text-sm font-medium break-all">{file ? file.name : t('import.drop')}</span>
            <span className="hint mt-1">{parsed ? t('import.parsed', { rows: parsed.rows.length, cols: parsed.headers.length }) : 'CSV · XLSX'}</span>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept=".csv,.tsv,.txt,.xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void chooseFile(f);
                e.target.value = '';
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm text-muted">{t('import.needTemplate')}</span>
            <button className="btn" onClick={() => void exportEntity({ entity, kind: 'template', format: 'xlsx', records: [] })}>
              <Download size={16} /> {t('export.templateXlsx')}
            </button>
            <button className="btn" onClick={() => void exportEntity({ entity, kind: 'template', format: 'csv', records: [] })}>
              <Download size={16} /> {t('export.templateCsv')}
            </button>
          </div>
          {parsed && parsed.sheetNames.length > 1 && (
            <FieldWrap label={t('import.sheet')}>
              <select className="input max-w-xs" value={parsed.sheet} onChange={(e) => void chooseSheet(e.target.value)}>
                {parsed.sheetNames.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </FieldWrap>
          )}
        </div>
      )}

      {step === 'map' && parsed && (
        <div className="space-y-4">
          <div className="card space-y-4 p-5">
            <h2 className="text-sm font-semibold">{t('import.mode')}</h2>
            <div className="grid gap-2.5 text-sm sm:grid-cols-3">
              {(['create', 'update', 'upsert'] as ImportMode[]).map((m) => (
                <label key={m} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3.5 ${mode === m ? 'border-brand-500 bg-accent-soft' : 'border-line hover:border-edge'}`}>
                  <input type="radio" name="import-mode" className="check mt-0.5" checked={mode === m} onChange={() => setMode(m)} />
                  <span>
                    <span className="block font-medium">{t(`import.modes.${m}`)}</span>
                    <span className="hint block">{t(`import.modes.${m}Hint`)}</span>
                  </span>
                </label>
              ))}
            </div>
            {needsMatch && (
              <FieldWrap label={t('import.matchBy')} hint={t('import.matchHint')}>
                <select className="input max-w-xs" value={matchBy} onChange={(e) => setMatchBy(e.target.value)}>
                  {matchChoices.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
                {noKeyColumn && <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">{t('import.matchUnmapped')}</p>}
              </FieldWrap>
            )}
          </div>

          <div className="card">
            <div className="flex flex-wrap items-center gap-2 p-5">
              <h2 className="mr-auto text-sm font-semibold">{t('import.mapping')}</h2>
              {templates.length > 0 && (
                <select
                  className="input w-auto"
                  value=""
                  onChange={(e) => {
                    const tpl = templates.find((x) => x.name === e.target.value);
                    if (tpl) setMapping(applyTemplate(parsed.headers, tpl, entity));
                  }}
                >
                  <option value="">{t('import.loadTemplate')}</option>
                  {templates.map((x) => (
                    <option key={x.name}>{x.name}</option>
                  ))}
                </select>
              )}
              <button className="btn" onClick={() => setMapping(autoMap(parsed.headers, entity))}>
                {t('import.autoMatch')}
              </button>
              <button className="btn" onClick={() => void saveTemplate()}>
                <Save size={16} /> {t('import.saveTemplate')}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{t('import.fileColumn')}</th>
                    <th>{t('import.sample')}</th>
                    <th>{t('import.mapTo')}</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.headers.map((h, i) => (
                    <tr key={i}>
                      <td className="font-medium">{h}</td>
                      <td className="max-w-xs truncate text-muted">
                        {parsed.rows
                          .slice(0, 3)
                          .map((r) => String(r[i] ?? ''))
                          .filter(Boolean)
                          .join(' · ')}
                      </td>
                      <td className="min-w-52">
                        <select
                          className={`input ${mapping[i] ? '' : 'text-muted'}`}
                          aria-label={`${h}: ${t('import.mapTo')}`}
                          value={mapping[i] ?? ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            setMapping(mapping.map((m, j) => (j === i ? v : v && m === v ? '' : m)));
                          }}
                        >
                          <option value="">{t('import.ignore')}</option>
                          {targets.map((tg) => (
                            <option key={tg.key} value={tg.key}>
                              {tg.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {mode !== 'update' && unmappedRequired.length > 0 && (
              <p className="note tone-amber m-5">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                {t('import.unmappedRequired', { fields: unmappedRequired.map(([k, d]) => fieldLabel(k, d)).join(', ') })}
              </p>
            )}
          </div>

          {relFields.length > 0 && (
            <div className="card space-y-4 p-5">
              <div>
                <h2 className="text-sm font-semibold">{t('import.relations')}</h2>
                <p className="hint">{t('import.relationsHint')}</p>
              </div>
              {relFields.map(([k, d]) => {
                const target = entities.find((e) => e.key === d.target);
                return (
                  <FieldWrap key={k} label={`${fieldLabel(k, d)} → ${target?.label ?? d.target}`}>
                    <select className="input max-w-xs" value={relMatch[k] ?? 'auto'} onChange={(e) => setRelMatch({ ...relMatch, [k]: e.target.value })}>
                      <option value="auto">{t('import.relAuto')}</option>
                      {target &&
                        Object.entries(target.schema)
                          .filter(([, td]) => ['string', 'int', 'enum'].includes(td.type))
                          .map(([tk, td]) => (
                            <option key={tk} value={tk}>
                              {fieldLabel(tk, td)}
                            </option>
                          ))}
                    </select>
                  </FieldWrap>
                );
              })}
            </div>
          )}
        </div>
      )}

      {step === 'preview' && plan && (
        <div className="space-y-4">
          <div className="card grid grid-cols-2 gap-y-4 p-5 sm:grid-cols-5">
            {(['total', 'create', 'update', 'skip', 'invalid'] as const).map((k) => (
              <div key={k}>
                <div className="text-xs text-muted">{t(`import.sum.${k}`)}</div>
                <div className={`text-2xl font-semibold tabular-nums ${k === 'invalid' && plan.summary.invalid ? 'text-red-700 dark:text-red-400' : plan.summary[k] ? '' : 'text-faint'}`}>{plan.summary[k].toLocaleString()}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="check" checked={onlyBad} onChange={(e) => setOnlyBad(e.target.checked)} />
              {t('import.onlyIssues')}
            </label>
            {plan.summary.invalid > 0 && (
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" className="check" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />
                {t('import.skipInvalid', { count: plan.summary.invalid })}
              </label>
            )}
            <span className="hint ml-auto">{t('import.previewLimit')}</span>
          </div>
          <div className="card max-h-[48vh] overflow-auto">
            <table className="tbl text-[13px] [&_td]:py-2">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>#</th>
                  <th>{t('import.action')}</th>
                  {shownCols.map((k) => (
                    <th key={k}>{fieldLabel(k, entity.schema[k])}</th>
                  ))}
                  <th>{t('import.issues')}</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r) => {
                  const bad = new Set(r.errors.map((e) => e.field));
                  return (
                    <tr key={r.rowNo}>
                      <td className="text-muted tabular-nums">{r.rowNo}</td>
                      <td>
                        <span className={`badge ${r.errors.length ? 'tone-red' : r.action === 'create' ? 'tone-blue' : r.action === 'update' ? 'tone-amber' : 'tone-neutral'}`}>
                          {r.errors.length ? t('import.sum.invalid') : t(`import.act.${r.action}`)}
                        </span>
                      </td>
                      {shownCols.map((k) => (
                        <td key={k} className={`max-w-56 truncate ${bad.has(k) ? 'tone-red font-medium' : ''}`}>
                          {r.data[k] === undefined ? '' : typeof r.data[k] === 'object' ? JSON.stringify(r.data[k]) : String(r.data[k])}
                        </td>
                      ))}
                      <td className="min-w-48">
                        {r.errors.map((e, i) => (
                          <div key={i} className="text-red-700 dark:text-red-400">
                            {e.field ? `${e.field}: ` : ''}
                            {errText(e)}
                          </div>
                        ))}
                        {r.warnings.map((e, i) => (
                          <div key={i} className="text-amber-700 dark:text-amber-400">
                            {e.field ? `${e.field}: ` : ''}
                            {errText(e)}
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">{t('import.localOnly')}</p>
        </div>
      )}

      {step === 'done' && result && (
        <div className="card">
          <EmptyState icon={CheckCircle2} title={t('import.done', { created: result.created, updated: result.updated, skipped: result.skipped })} text={t('import.localOnly')}>
            <button className="btn btn-primary" onClick={() => navigate({ name: 'entity', key: entity.key })}>
              {t('import.openGrid')}
            </button>
            <button
              className="btn"
              onClick={() => {
                setStep('file');
                setParsed(null);
                setFile(null);
                setPlan(null);
              }}
            >
              {t('import.another')}
            </button>
          </EmptyState>
        </div>
      )}

      {step !== 'done' && (
        <div className="sticky bottom-0 z-20 -mx-4 mt-auto flex justify-between border-t border-line bg-canvas px-4 py-3.5 sm:-mx-8 sm:px-8">
          <button className="btn" disabled={!!busy} onClick={() => (idx === 0 ? navigate({ name: 'entity', key: entity.key }) : setStep(STEPS[idx - 1]))}>
            <ArrowLeft size={16} /> {idx === 0 ? t('common.cancel') : t('import.back')}
          </button>
          {step === 'file' && (
            <button className="btn btn-primary" disabled={!parsed || !parsed.rows.length || !!busy} onClick={() => setStep('map')}>
              {t('import.next')} <ArrowRight size={16} />
            </button>
          )}
          {step === 'map' && (
            <button className="btn btn-primary" disabled={!canNext || !!busy} onClick={() => void buildPreview()}>
              {t('import.preview')} <ArrowRight size={16} />
            </button>
          )}
          {step === 'preview' && (
            <button className="btn btn-primary" disabled={!!busy || blocked || importableCount === 0 || !canWrite} onClick={() => void doImport()}>
              {t('import.run', { count: importableCount })}
            </button>
          )}
        </div>
      )}
    </div>
    </div>
  );
}
