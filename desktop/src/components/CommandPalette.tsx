import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Cog, FileText, Globe, History, Info, Languages, Moon, Plus, RefreshCw, Search, Sun, type LucideIcon } from 'lucide-react';
import { useApp, type View } from '../state/app';
import { useSync } from '../state/sync';
import { entityIcon } from '../lib/entityIcon';
import { searchAll, searchTerms, type SearchHit } from '../lib/search';

const OPEN_EVENT = 'pressdock:palette';

/** Open the palette from anywhere (the top bar button). */
export const openPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** "Ctrl K" or "⌘K", for hints. */
export const paletteShortcut = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K');

interface Item {
  id: string;
  icon: LucideIcon;
  label: string;
  detail?: string;
  /** extra words that find the item, in both languages */
  keywords?: string;
  run: () => void;
}

type Group = { key: 'records' | 'types' | 'commands'; items: Item[] };

/** Ctrl/Cmd+K: search every record of the site, jump to a data type, or run a command. */
export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const show = () => setOpen(true);
    window.addEventListener('keydown', key);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, []);
  return open ? <Palette onClose={() => setOpen(false)} /> : null;
}

const matches = (item: Item, terms: string[]) => {
  const text = `${item.label} ${item.keywords ?? ''}`.toLocaleLowerCase();
  return terms.every((t) => text.includes(t));
};

function Palette({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { site, repo, entities, view, navigate, dark, setTheme, lang, setLang } = useApp();
  const { syncNow, connected, syncing } = useSync();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const terms = useMemo(() => searchTerms(q), [q]);

  // focus the field; give focus back to where it was on close
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    if (!repo || terms.length === 0) {
      setHits([]);
      return;
    }
    let alive = true;
    const id = setTimeout(() => {
      void searchAll(repo, entities, q).then((h) => alive && setHits(h));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [repo, entities, q, terms.length]);

  const groups = useMemo<Group[]>(() => {
    const go = (v: View) => () => navigate(v);
    const current = view.name === 'entity' || view.name === 'form' || view.name === 'import' ? entities.find((e) => e.key === view.key) : undefined;
    const page = (name: 'conflicts' | 'history' | 'sites' | 'settings' | 'about', icon: LucideIcon): Item => ({
      id: name,
      icon,
      label: t('palette.goto', { page: t(`nav.${name}`) }),
      run: go({ name }),
    });
    const commands: Item[] = [
      ...(site && connected && !syncing ? [{ id: 'sync', icon: RefreshCw, label: t('palette.sync'), run: () => void syncNow() }] : []),
      ...(current?.actions.create ? [{ id: 'new', icon: Plus, label: t('palette.new', { entity: current.label }), run: go({ name: 'form', key: current.key, uuid: null }) }] : []),
      ...(site ? [page('conflicts', AlertTriangle), page('history', History)] : []),
      page('sites', Globe),
      page('settings', Cog),
      page('about', Info),
      { id: 'theme', icon: dark ? Sun : Moon, label: t(dark ? 'palette.themeLight' : 'palette.themeDark'), keywords: 'theme dark light থিম ডার্ক লাইট', run: () => setTheme(dark ? 'light' : 'dark') },
      { id: 'lang', icon: Languages, label: t('palette.lang'), keywords: 'language bangla bengali english ভাষা বাংলা ইংরেজি', run: () => setLang(lang === 'en' ? 'bn' : 'en') },
    ];
    const types: Item[] = entities.map((e) => ({ id: `type:${e.key}`, icon: entityIcon(e.key), label: e.label, detail: e.group, run: go({ name: 'entity', key: e.key }) }));
    const records: Item[] = hits.map((h) => ({
      id: `rec:${h.record.uuid}`,
      icon: FileText,
      label: h.label,
      detail: h.match.text === h.label ? h.entity.label : `${h.entity.label} · ${h.match.text}`,
      run: go({ name: 'form', key: h.entity.key, uuid: h.record.uuid }),
    }));
    const list: Group[] = terms.length
      ? [
          { key: 'records', items: records },
          { key: 'types', items: types.filter((i) => matches(i, terms)) },
          { key: 'commands', items: commands.filter((i) => matches(i, terms)) },
        ]
      : [
          { key: 'types', items: types },
          { key: 'commands', items: commands },
        ];
    return list.filter((g) => g.items.length > 0);
  }, [t, site, connected, syncing, syncNow, view, entities, navigate, dark, setTheme, lang, setLang, hits, terms]);

  const items = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  useEffect(() => setActive(0), [q, hits]);
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  const run = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(items[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  let index = -1;
  return (
    <div className="fixed inset-0 z-50 flex animate-fade items-start justify-center bg-slate-950/45 p-4 pt-[10vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t('palette.title')} className="pop flex max-h-[75vh] w-full max-w-xl flex-col overflow-hidden">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} className="shrink-0 text-faint" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={items.length ? `${listId}-${active}` : undefined}
            aria-label={t('palette.title')}
            className="h-13 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
            placeholder={t(site ? 'palette.placeholder' : 'palette.placeholderNoSite')}
            spellCheck={false}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          <kbd className="hidden shrink-0 rounded border border-line px-1.5 py-0.5 text-[11px] text-muted sm:inline">Esc</kbd>
        </div>
        <div id={listId} role="listbox" aria-label={t('palette.title')} className="min-h-0 overflow-y-auto p-2">
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={t(`palette.${g.key}`)} className="mb-1">
              <div className="px-2.5 pt-2 pb-1 text-xs font-semibold text-faint" aria-hidden>
                {t(`palette.${g.key}`)}
              </div>
              {g.items.map((item) => {
                index++;
                const i = index;
                const Icon = item.icon;
                return (
                  <div
                    key={item.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseMove={() => i !== active && setActive(i)}
                    onClick={() => run(item)}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm ${i === active ? 'bg-accent-soft text-ink' : 'text-ink'}`}
                  >
                    <Icon size={16} className={`shrink-0 ${i === active ? 'text-accent' : 'text-muted'}`} />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.detail && <span className="max-w-[55%] shrink truncate text-xs text-muted">{item.detail}</span>}
                  </div>
                );
              })}
            </div>
          ))}
          {items.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">{t('palette.none')}</p>}
        </div>
        <div className="hidden border-t border-line px-4 py-2 text-xs text-faint sm:block">{t('palette.hint')}</div>
      </div>
    </div>
  );
}
