import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../state/app';
import type { SyncPlan } from '../sync/types';
import { recordLabel } from '../lib/recordLabel';
import { Modal } from './ui';

/** Safety preview shown before deletes or more than 20 changes are pushed. */
export default function SyncPreview({ plan, onAnswer }: { plan: SyncPlan; onAnswer: (ok: boolean) => void }) {
  const { t } = useTranslation();
  const { repo, entities } = useApp();
  const [labels, setLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!repo) return;
    void (async () => {
      const uuids = plan.groups.flatMap((g) => g.samples.map((s) => s.uuid));
      const recs = await repo.getRecords(uuids);
      const out: Record<string, string> = {};
      for (const r of recs) {
        const schema = entities.find((e) => e.key === r.entity)?.schema ?? {};
        out[r.uuid] = recordLabel(schema, r.data, r.uuid.slice(0, 8));
      }
      setLabels(out);
    })();
  }, [repo, plan, entities]);

  return (
    <Modal
      wide
      title={t('sync.previewTitle')}
      onClose={() => onAnswer(false)}
      footer={
        <>
          <button className="btn" onClick={() => onAnswer(false)}>
            {t('common.cancel')}
          </button>
          <button className={`btn ${plan.deletes ? 'btn-danger' : 'btn-primary'}`} onClick={() => onAnswer(true)}>
            {t('sync.confirmPush', { count: plan.total })}
          </button>
        </>
      }
    >
      <p className="mb-4 text-sm leading-relaxed">{t('sync.previewIntro', { creates: plan.creates, updates: plan.updates, deletes: plan.deletes })}</p>
      <div className="space-y-3">
        {plan.groups.map((g) => {
          const label = entities.find((e) => e.key === g.entity)?.label ?? g.entity;
          return (
            <div key={g.entity} className="rounded-lg border border-line p-4">
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                <span className="mr-auto">{label}</span>
                {g.creates > 0 && (
                  <span className="badge tone-blue">
                    {g.creates} {t('sync.op.create')}
                  </span>
                )}
                {g.updates > 0 && (
                  <span className="badge tone-amber">
                    {g.updates} {t('sync.op.update')}
                  </span>
                )}
                {g.deletes > 0 && (
                  <span className="badge tone-red">
                    {g.deletes} {t('sync.op.delete')}
                  </span>
                )}
              </div>
              <ul className="space-y-1 text-[13px] text-muted">
                {g.samples.map((s) => (
                  <li key={s.uuid} className="flex items-center gap-2.5">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.op === 'delete' ? 'bg-red-500' : s.op === 'create' ? 'bg-sky-500' : 'bg-amber-500'}`} title={t(`sync.op.${s.op}`)} />
                    <span className={`min-w-0 truncate ${s.op === 'delete' ? 'line-through' : ''}`}>{labels[s.uuid] ?? '…'}</span>
                  </li>
                ))}
                {g.creates + g.updates + g.deletes > g.samples.length && <li className="pl-4">{t('sync.andMore', { count: g.creates + g.updates + g.deletes - g.samples.length })}</li>}
              </ul>
            </div>
          );
        })}
      </div>
      {plan.deletes > 0 && <p className="hint mt-4">{t('sync.deleteNote')}</p>}
    </Modal>
  );
}
