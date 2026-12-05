import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Database, Info, X, XCircle } from 'lucide-react';
import { useApp } from './state/app';
import { Sidebar, TopBar } from './components/Shell';
import SitesView from './components/SitesView';
import EntityView from './components/EntityView';
import RecordForm from './components/RecordForm';
import { ConflictsView, HistoryView } from './components/SyncViews';
import ImportWizard from './components/ImportWizard';
import { AboutView, SettingsView } from './components/InfoViews';
import ConnectWizard from './components/ConnectWizard';
import DemoBar from './components/DemoBar';
import CommandPalette from './components/CommandPalette';
import type { ConnectLink } from './sites/connectLink';
import { EmptyState } from './components/ui';

const TOAST = {
  success: { icon: CheckCircle2, cls: 'text-emerald-600 dark:text-emerald-400' },
  error: { icon: XCircle, cls: 'text-red-600 dark:text-red-400' },
  info: { icon: Info, cls: 'text-accent' },
};

export default function App() {
  const { t } = useTranslation();
  const { ready, view, site, entities, toasts, dismissToast, navigate } = useApp();
  const [menu, setMenu] = useState(false);
  const [connect, setConnect] = useState<{ link: ConnectLink | null } | null>(null);
  const openConnect = (link?: ConnectLink) => setConnect({ link: link ?? null });
  const closeMenu = useCallback(() => setMenu(false), []);
  if (!ready)
    return (
      <div className="flex h-full items-center justify-center">
        <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="Pressdock" className="h-12 w-12 animate-pulse" />
      </div>
    );

  let main;
  switch (view.name) {
    case 'sites':
      main = <SitesView onConnect={openConnect} />;
      break;
    case 'entity':
      main = <EntityView key={`${site?.id}:${view.key}`} entityKey={view.key} />;
      break;
    case 'form':
      main = <RecordForm key={`${view.key}:${view.uuid ?? 'new'}`} entityKey={view.key} uuid={view.uuid} />;
      break;
    case 'conflicts':
      main = <ConflictsView />;
      break;
    case 'history':
      main = <HistoryView />;
      break;
    case 'import':
      main = <ImportWizard key={`${site?.id}:${view.key ?? ''}`} entityKey={view.key} />;
      break;
    case 'settings':
      main = <SettingsView />;
      break;
    case 'about':
      main = <AboutView />;
      break;
  }

  return (
    <div className="flex h-full">
      <CommandPalette />
      <Sidebar open={menu} onClose={closeMenu} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setMenu(true)} />
        <DemoBar onConnect={() => openConnect()} />
        <main className="min-h-0 flex-1">
          {site && entities.length === 0 && view.name === 'entity' ? (
            <EmptyState icon={Database} title={t('nav.noEntitiesTitle')} text={t('nav.noEntities')}>
              <button className="btn btn-primary" onClick={() => navigate({ name: 'sites' })}>
                {t('nav.manageSites')}
              </button>
            </EmptyState>
          ) : (
            main
          )}
        </main>
      </div>
      {connect && <ConnectWizard prefill={connect.link} onClose={() => setConnect(null)} />}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 flex-col gap-2" role="log" aria-live="polite">
        {toasts.map((x) => {
          const { icon: Icon, cls } = TOAST[x.kind];
          return (
            <div key={x.id} className="pop pointer-events-auto flex animate-toast items-start gap-3 px-4 py-3 text-sm">
              <Icon size={18} className={`mt-px shrink-0 ${cls}`} />
              <span className="min-w-0 flex-1 leading-relaxed break-words">{x.text}</span>
              <button className="-mr-1 rounded p-0.5 text-faint hover:text-ink" onClick={() => dismissToast(x.id)} aria-label={t('common.close')}>
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
