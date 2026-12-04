import { useTranslation } from 'react-i18next';
import { FlaskConical } from 'lucide-react';
import { useApp } from '../state/app';

/** Line above every page of the sample shop: what this is, what to try now, and the way out. */
export default function DemoBar({ onConnect }: { onConnect: () => void }) {
  const { t } = useTranslation();
  const { site, pending, conflicts, view } = useApp();
  if (!site?.demo) return null;
  const tip = conflicts > 0 ? (view.name === 'conflicts' ? 'choose' : 'conflict') : pending > 0 ? 'sync' : 'edit';
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-accent-soft px-3 py-2 text-sm sm:px-5">
      <p className="flex min-w-0 flex-1 basis-64 items-start gap-2.5">
        <FlaskConical size={16} className="mt-0.5 shrink-0 text-accent" />
        <span>
          <b className="font-semibold">{t('demo.label')}</b> <span data-testid="demo-tip">{t(`demo.tip.${tip}`)}</span>
        </span>
      </p>
      <button className="btn btn-sm" onClick={onConnect}>
        {t('demo.connect')}
      </button>
    </div>
  );
}
