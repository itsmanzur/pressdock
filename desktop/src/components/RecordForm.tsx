import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Info, Lock, Save, Trash2 } from 'lucide-react';
import { platform } from '../platform';
import { useApp } from '../state/app';
import { validateRecord, type ValidationErrors } from '../schema/validate';
import { enumOptions, fieldLabel, type FieldDef, type LocalRecord, type RecordData } from '../schema/types';
import { recordLabel } from '../lib/recordLabel';
import { htmlToText } from '../lib/html';
import { cellText } from './DataGrid';
import FieldInput from './fields/FieldInput';
import { EmptyState, FieldWrap, StatusBadge } from './ui';

const WIDE = ['text', 'html', 'list', 'object', 'media'];
/** Types whose value needs their own component even when it cannot be edited (label lookup, nested fields). */
const RICH = ['relation', 'object'];

function ReadValue({ def, value }: { def: FieldDef; value: unknown }) {
  const { t } = useTranslation();
  if (RICH.includes(def.type)) return <FieldInput def={def} value={value} onChange={() => undefined} disabled />;
  const text =
    def.type === 'bool'
      ? t(value === true || value === 1 || value === '1' ? 'common.yes' : 'common.no')
      : def.type === 'html'
        ? htmlToText(String(value ?? ''))
        : def.type === 'enum'
          ? (enumOptions(def).find((o) => o.value === String(value))?.label ?? cellText(def, value))
          : cellText(def, value);
  return <p className={`text-sm leading-relaxed break-words whitespace-pre-line ${text ? '' : 'text-faint'}`}>{text || '—'}</p>;
}

const isBlank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export default function RecordForm({ entityKey, uuid }: { entityKey: string; uuid: string | null }) {
  const { t } = useTranslation();
  const { repo, entities, navigate, guardLeave, toast } = useApp();
  const entity = entities.find((e) => e.key === entityKey);
  const [rec, setRec] = useState<LocalRecord | null>(null);
  const [values, setValues] = useState<RecordData>({});
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Load once per record. Every sync refreshes the schemas and hands out new entity objects; depending on those
  // would reload the record and silently throw away what the user is typing.
  const entityRef = useRef(entity);
  entityRef.current = entity;
  const hasEntity = !!entity;
  useEffect(() => {
    const entity = entityRef.current;
    if (!repo || !entity) return;
    let alive = true;
    void (async () => {
      if (uuid) {
        const r = await repo.getRecord(uuid);
        if (!alive) return;
        setRec(r);
        setValues(r?.data ?? {});
      } else {
        const init: RecordData = {};
        for (const [k, d] of Object.entries(entity.schema)) if (d.type === 'bool') init[k] = false;
        setValues(init);
      }
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [repo, hasEntity, uuid]);

  const isNew = !uuid;
  const readOnlyAll = !!rec && (rec.status === 'deleted' || (entity ? !entity.actions.update : false));
  const canCreate = entity?.actions.create ?? false;

  const tErr = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [k, e] of Object.entries(errors)) out[k] = t(`validation.${e.key}`, { ...(e.params ?? {}) });
    return out;
  }, [errors, t]);

  // unsaved edits are not dropped without asking, whichever way the form is left
  useEffect(() => {
    guardLeave(dirty ? async () => await platform.confirm(t('form.confirmLeave')) : null);
    return () => guardLeave(null);
  }, [dirty, guardLeave, t]);

  const back = useCallback(() => navigate({ name: 'entity', key: entityKey }), [navigate, entityKey]);

  // Ctrl/Cmd+S saves
  const saveRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      saveRef.current();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  if (!entity) return null;
  if (!loaded) return null;
  if (uuid && !rec)
    return (
      <EmptyState icon={Info} title={t('form.notFound')}>
        <button className="btn" onClick={back}>
          <ArrowLeft size={16} /> {t('common.back')}
        </button>
      </EmptyState>
    );

  async function save() {
    if (!repo || !entity) return;
    // drop untouched blanks on create; keep user-cleared values on update
    const data: RecordData = isNew ? Object.fromEntries(Object.entries(values).filter(([, v]) => !isBlank(v))) : values;
    const errs = validateRecord(entity.schema, data);
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast(t('form.fixErrors', { count: Object.keys(errs).length }), 'error');
      return;
    }
    setSaving(true);
    try {
      if (isNew) await repo.createRecord(entity, data);
      else await repo.updateRecord(entity, uuid!, data);
      toast(t('form.saved'), 'success');
      guardLeave(null);
      back();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!repo || !uuid) return;
    if (!(await platform.confirm(t('grid.confirmDelete', { count: 1 })))) return;
    await repo.deleteRecords([uuid]);
    toast(t('grid.deleted', { count: 1 }), 'success');
    guardLeave(null);
    back();
  }

  const canSave = !saving && !readOnlyAll && (!isNew || canCreate);
  saveRef.current = () => {
    if (canSave) void save();
  };
  const isLocked = (def: FieldDef) => readOnlyAll || !!def.readonly || (!isNew && rec?.status !== 'new' && !!def.create_only);
  const all = Object.entries(entity.schema);
  const editable = all.filter(([, d]) => !isLocked(d));
  const locked = isNew ? [] : all.filter(([, d]) => isLocked(d));
  const title = isNew ? t('form.newTitle', { entity: entity.label }) : recordLabel(entity.schema, rec!.data, t('form.editTitle', { entity: entity.label }));

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3 sm:px-6">
        <button className="btn btn-ghost btn-icon -ml-2" onClick={back} aria-label={t('common.back')} title={t('common.back')}>
          <ArrowLeft size={18} />
        </button>
        <div className="mr-auto min-w-0 flex-1 basis-48">
          <p className="truncate text-xs text-muted">
            {entity.label}
            {rec?.remote_id && <span className="tabular-nums"> · #{rec.remote_id}</span>}
          </p>
          <h1 className="truncate text-lg leading-6 font-semibold">{title}</h1>
        </div>
        {dirty ? <span className="badge tone-amber">{t('form.unsaved')}</span> : rec && <StatusBadge status={rec.status} />}
        {!isNew && !readOnlyAll && entity.actions.delete && (
          <button className="btn btn-ghost hover:text-red-700 dark:hover:text-red-400" onClick={() => void remove()}>
            <Trash2 size={16} /> {t('common.delete')}
          </button>
        )}
        {readOnlyAll ? (
          <button className="btn" onClick={back}>
            {t('common.close')}
          </button>
        ) : (
          <>
            <button className="btn" onClick={back}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" disabled={!canSave} title="Ctrl+S" onClick={() => void save()}>
              <Save size={16} /> {t('common.save')}
            </button>
          </>
        )}
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className={`mx-auto grid items-start gap-5 px-4 py-6 sm:px-6 ${editable.length && locked.length ? 'max-w-6xl xl:grid-cols-[minmax(0,1fr)_20rem]' : 'max-w-3xl'}`}>
          {readOnlyAll && rec && (
            <p className="note tone-neutral xl:col-span-full">
              {rec.status === 'deleted' ? <Trash2 size={17} className="mt-0.5 shrink-0" /> : <Lock size={17} className="mt-0.5 shrink-0" />}
              {t(rec.status === 'deleted' ? 'form.deletedNotice' : 'form.readOnlyNotice')}
            </p>
          )}
          {editable.length > 0 && (
            <section className="card grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
              {editable.map(([key, def]) => (
                <div key={key} className={WIDE.includes(def.type) ? 'min-w-0 sm:col-span-full' : 'min-w-0'}>
                  <FieldWrap label={fieldLabel(key, def)} required={def.required} error={tErr[key]} hint={def.type === 'datetime' ? 'GMT' : undefined}>
                    <FieldInput
                      def={def}
                      value={values[key]}
                      invalid={!!errors[key]}
                      errors={tErr}
                      path={key}
                      onChange={(v) => {
                        setValues((s) => ({ ...s, [key]: v }));
                        setDirty(true);
                        if (errors[key])
                          setErrors((s) => {
                            const n = { ...s };
                            delete n[key];
                            return n;
                          });
                      }}
                    />
                  </FieldWrap>
                </div>
              ))}
            </section>
          )}
          {locked.length > 0 && (
            <section className="card p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Lock size={15} className="text-faint" /> {t(readOnlyAll ? 'form.details' : 'form.fromSite')}
              </h2>
              <dl className={`mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-2 ${editable.length ? 'xl:grid-cols-1' : ''}`}>
                {locked.map(([key, def]) => (
                  <div key={key} className={`min-w-0 ${WIDE.includes(def.type) ? 'col-span-full' : ''}`}>
                    <dt className="mb-0.5 text-xs text-muted">
                      {fieldLabel(key, def)}
                      {def.type === 'datetime' && ' (GMT)'}
                    </dt>
                    <dd>
                      <ReadValue def={def} value={values[key]} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
