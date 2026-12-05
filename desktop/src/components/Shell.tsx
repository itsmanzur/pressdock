import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CloudOff,
  Globe,
  History,
  Info,
  Languages,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings as Cog,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { useApp, type View } from '../state/app';
import { useSync } from '../state/sync';
import { entityIcon } from '../lib/entityIcon';
import { timeAgo } from '../lib/time';
import { Popover, SiteAvatar } from './ui';
import { openPalette, paletteShortcut } from './CommandPalette';

const host = (url: string) => url.replace(/^https?:\/\//i, '');

function SiteSwitcher() {
  const { t } = useTranslation();
  const { sites, site, navigate, selectSite } = useApp();
  return (
    <Popover
      align="left"
      className="w-full p-1.5"
      trigger={({ open, toggle }) => (
        <button
          onClick={toggle}
          aria-expanded={open}
          aria-label={t('nav.switchSite')}
          className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left shadow-card transition-colors hover:border-edge"
        >
          {site ? (
            <SiteAvatar name={site.name} seed={site.id} />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sunken text-muted">
              <Globe size={18} />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-5 font-semibold">{site?.name ?? t('nav.noSite')}</span>
            <span className="block truncate text-xs leading-4 text-muted">{site?.demo ? t('demo.tag') : site ? host(site.url) : t('nav.manageSites')}</span>
          </span>
          <ChevronsUpDown size={16} className="shrink-0 text-faint" />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="max-h-72 overflow-y-auto">
            {sites.map((s) => (
              <button
                key={s.id}
                className="menu-item"
                onClick={() => {
                  close();
                  void selectSite(s.id);
                }}
              >
                <SiteAvatar name={s.name} seed={s.id} size="h-7 w-7 text-xs" />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {s.id === site?.id && <Check size={16} className="shrink-0 text-accent" />}
              </button>
            ))}
          </div>
          <button
            className={`menu-item text-muted ${sites.length ? 'mt-1 rounded-t-none border-t border-line' : ''}`}
            onClick={() => {
              close();
              navigate({ name: 'sites' });
            }}
          >
            <Globe size={16} className="mx-1.5" /> {t('nav.manageSites')}
          </button>
        </>
      )}
    </Popover>
  );
}

function NavItem({ icon: Icon, label, active, onClick, footer, children }: { icon: LucideIcon; label: string; active: boolean; onClick: () => void; footer?: boolean; children?: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={`relative flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors ${footer ? 'short:w-auto short:flex-1 short:justify-center short:px-0' : ''} ${active ? 'bg-accent-soft font-semibold text-accent' : 'text-ink hover:bg-sunken'}`}
    >
      <Icon size={17} strokeWidth={active ? 2.25 : 1.9} className={`shrink-0 ${active ? '' : 'text-faint'}`} />
      <span className={`min-w-0 flex-1 truncate ${footer ? 'short:sr-only' : ''}`}>{label}</span>
      {children}
    </button>
  );
}

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { site, entities, counts, view, navigate, conflicts } = useApp();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const m = new Map<string, typeof entities>();
    for (const e of entities) {
      const g = e.group || t('nav.other');
      m.set(g, [...(m.get(g) ?? []), e]);
    }
    return [...m.entries()];
  }, [entities, t]);

  // on narrow windows the sidebar is a drawer: leave it once a page was chosen
  useEffect(onClose, [view, site?.id, onClose]);

  const item = (name: 'conflicts' | 'history' | 'sites' | 'settings' | 'about', icon: LucideIcon, extra?: React.ReactNode) => (
    <NavItem footer icon={icon} label={t(`nav.${name}`)} active={view.name === name} onClick={() => navigate({ name } as View)}>
      {extra}
    </NavItem>
  );

  return (
    <>
      {open && <div className="fixed inset-0 z-40 animate-fade bg-slate-950/45 md:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-68 shrink-0 flex-col border-r border-line bg-canvas transition-transform duration-200 md:visible md:static md:z-auto md:translate-x-0 ${open ? 'translate-x-0 shadow-pop md:shadow-none' : 'invisible -translate-x-full'}`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-5">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-7 w-7" />
          <span className="text-base font-bold tracking-tight">Pressdock</span>
        </div>
        <div className="px-3 pb-3">
          <SiteSwitcher />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {site && groups.length === 0 && <p className="hint px-3 py-2">{t('nav.noEntities')}</p>}
          {groups.map(([g, list]) => (
            <div key={g} className="mb-3">
              <button
                className="eyebrow flex h-8 w-full items-center gap-1 rounded-lg px-3 text-left hover:text-ink"
                aria-expanded={!collapsed[g]}
                onClick={() => setCollapsed((c) => ({ ...c, [g]: !c[g] }))}
              >
                <span className="min-w-0 truncate">{g}</span>
                <ChevronRight size={14} className={`shrink-0 transition-transform ${collapsed[g] ? '' : 'rotate-90'}`} />
              </button>
              {!collapsed[g] && (
                <div className="space-y-0.5">
                  {list.map((e) => {
                    const active = (view.name === 'entity' || view.name === 'form' || view.name === 'import') && view.key === e.key;
                    return (
                      <NavItem key={e.key} icon={entityIcon(e.key)} label={e.label} active={active} onClick={() => navigate({ name: 'entity', key: e.key })}>
                        <span className={`text-xs tabular-nums ${active ? '' : 'text-faint'}`}>{(counts[e.key] ?? 0).toLocaleString()}</span>
                      </NavItem>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </nav>
        <div className="space-y-0.5 border-t border-line p-3 short:flex short:space-y-0 short:py-2">
          {item('conflicts', AlertTriangle, conflicts > 0 && <span className="badge tone-red tabular-nums short:absolute short:-top-1 short:right-0 short:px-1.5 short:py-0">{conflicts}</span>)}
          {item('history', History)}
          {item('sites', Globe)}
          {item('settings', Cog)}
          {item('about', Info)}
        </div>
      </aside>
    </>
  );
}

/** One line that answers "is my work safe and sent?" */
function SyncState() {
  const { t } = useTranslation();
  const { pending, site, lang } = useApp();
  const { syncing, connected, lastSyncAt } = useSync();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  if (!site) return null;
  const dot = syncing ? 'bg-brand-500' : !connected || pending > 0 ? 'bg-amber-500' : 'bg-emerald-500';
  const work = pending > 0 ? t('top.waiting', { count: pending }) : t('top.clean');
  return (
    <div className="flex min-w-0 items-center gap-2.5 text-sm" role="status">
      {!connected && !syncing ? <CloudOff size={16} className="shrink-0 text-amber-600 dark:text-amber-400" /> : <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />}
      <span className="truncate" title={connected ? t('top.onlineHint') : t('top.offlineHint')}>
        {!connected && !syncing && <b className="font-semibold">{t('top.offline')} · </b>}
        <span data-testid="pending-badge">{syncing ? t('top.syncing') : work}</span>
        {!syncing && lastSyncAt && <span className="hidden text-muted sm:inline"> · {t('top.lastSync', { date: timeAgo(lastSyncAt, lang) })}</span>}
      </span>
    </div>
  );
}

export function TopBar({ onMenu }: { onMenu: () => void }) {
  const { t } = useTranslation();
  const { pending, conflicts, dark, setTheme, lang, setLang, site, navigate } = useApp();
  const { syncing, connected, syncNow } = useSync();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:px-5">
      <button className="btn btn-ghost btn-icon md:hidden" onClick={onMenu} aria-label={t('nav.menu')}>
        <Menu size={18} />
      </button>
      <SyncState />
      {conflicts > 0 && (
        <button className="badge tone-red ml-1 hover:underline" title={t('top.conflicts', { count: conflicts })} onClick={() => navigate({ name: 'conflicts' })}>
          <AlertTriangle size={13} /> <span className="hidden sm:inline">{t('top.conflicts', { count: conflicts })}</span>
          <span className="sm:hidden">{conflicts}</span>
        </button>
      )}
      <span className="flex-1" />
      <button className="btn btn-ghost px-2.5 text-muted" onClick={openPalette} aria-label={t('palette.title')} title={`${t('palette.title')} (${paletteShortcut()})`}>
        <Search size={17} />
        <span className="hidden lg:inline">{t('palette.button')}</span>
        <kbd className="hidden rounded border border-line px-1.5 text-[11px] leading-5 lg:inline">{paletteShortcut()}</kbd>
      </button>
      <button className="btn btn-ghost hidden px-2.5 sm:inline-flex" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')} title={t('settings.language')}>
        <Languages size={17} /> {lang === 'en' ? 'বাংলা' : 'English'}
      </button>
      <button className="btn btn-ghost btn-icon" onClick={() => setTheme(dark ? 'light' : 'dark')} title={t('settings.theme')} aria-label={t('settings.theme')}>
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </button>
      <button className={`btn ml-1 ${pending > 0 ? 'btn-primary' : ''}`} disabled={!site || !connected || syncing} onClick={() => void syncNow()}>
        <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} /> {syncing ? t('top.syncing') : t('top.sync')}
      </button>
    </header>
  );
}
