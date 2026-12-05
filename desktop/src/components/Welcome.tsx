import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArchiveRestore, ArrowRight, FlaskConical, Globe, RefreshCw, ShieldCheck, Undo2, WifiOff, type LucideIcon } from 'lucide-react';
import { useApp } from '../state/app';
import { DEMO_ORDERS, createDemoSite } from '../sites/demo';

function Choice({ icon: Icon, title, text, action, primary, busy, onClick }: { icon: LucideIcon; title: string; text: string; action: string; primary?: boolean; busy?: boolean; onClick: () => void }) {
  return (
    <section className="card flex flex-col items-start p-6">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <Icon size={22} strokeWidth={1.9} />
      </span>
      <h2 className="mt-4 text-base font-semibold">{title}</h2>
      <p className="mt-1 mb-5 text-sm leading-relaxed text-muted">{text}</p>
      <button className={`btn mt-auto ${primary ? 'btn-primary' : ''}`} disabled={busy} onClick={onClick}>
        {action} {busy ? <RefreshCw size={16} className="animate-spin" /> : <ArrowRight size={16} />}
      </button>
    </section>
  );
}

/** Shown while no site is saved on this device. */
export default function Welcome({ onConnect, onRestore }: { onConnect: () => void; onRestore: () => void }) {
  const { t } = useTranslation();
  const { lang, selectSite, navigate, toast } = useApp();
  const [busy, setBusy] = useState(false);

  async function tryDemo() {
    setBusy(true);
    try {
      const site = await createDemoSite(lang);
      await selectSite(site.id);
      navigate({ name: 'entity', key: DEMO_ORDERS });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full overflow-y-auto p-4 sm:p-8">
      <div className="m-auto w-full max-w-3xl">
        <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-14 w-14" />
        <h1 className="mt-5 text-2xl leading-9 font-semibold tracking-tight">{t('welcome.title')}</h1>
        <p className="mt-1 max-w-xl text-[15px] leading-relaxed text-muted">{t('welcome.text')}</p>
        <div className="mt-7 grid gap-4 sm:grid-cols-2">
          <Choice primary icon={Globe} title={t('welcome.connectTitle')} text={t('welcome.connectText')} action={t('welcome.connect')} onClick={onConnect} />
          <Choice icon={FlaskConical} title={t('welcome.demoTitle')} text={t('welcome.demoText')} action={t('welcome.demo')} busy={busy} onClick={() => void tryDemo()} />
        </div>
        <button className="btn btn-ghost mt-3 -ml-3 text-muted" onClick={onRestore}>
          <ArchiveRestore size={16} /> {t('backup.restoreWelcome')}
        </button>
        <ul className="mt-5 grid gap-x-6 gap-y-3 text-[13px] leading-relaxed text-muted sm:grid-cols-3">
          {(
            [
              [WifiOff, 'offline'],
              [Undo2, 'undo'],
              [ShieldCheck, 'private'],
            ] as const
          ).map(([Icon, k]) => (
            <li key={k} className="flex gap-2.5">
              <Icon size={16} className="mt-0.5 shrink-0 text-accent" />
              <span>{t(`about.${k}`)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
