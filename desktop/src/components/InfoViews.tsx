import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ExternalLink, Monitor, Moon, RefreshCw, ShieldCheck, Sun, Undo2, WifiOff } from 'lucide-react';
import { useApp, type Theme } from '../state/app';
import { platform } from '../platform';
import { version } from '../../package.json';
import { useSync } from '../state/sync';
import { Page, Segmented } from './ui';

export const SITE_URL = 'https://thereadscope.com/pressdock';
export const APP_VERSION = version;

export function AboutView() {
  const { t } = useTranslation();
  return (
    <div className="flex h-full overflow-y-auto p-4 sm:p-8">
      <div className="card m-auto w-full max-w-lg">
        <div className="flex items-center gap-5 p-6 sm:p-8">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-16 w-16 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-2xl leading-8 font-semibold tracking-tight">Pressdock</h1>
            <p className="mt-0.5 text-sm text-muted">{t('about.tagline')}</p>
          </div>
        </div>
        <ul className="space-y-4 border-t border-line p-6 text-sm sm:px-8">
          {(
            [
              [WifiOff, 'offline'],
              [Undo2, 'undo'],
              [ShieldCheck, 'private'],
            ] as const
          ).map(([Icon, k]) => (
            <li key={k} className="flex gap-3.5">
              <Icon size={18} className="mt-0.5 shrink-0 text-accent" />
              <span className="leading-relaxed">{t(`about.${k}`)}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-line bg-canvas px-6 py-4 sm:px-8">
          <p className="text-[13px] text-muted">
            {t('about.version', { v: APP_VERSION })} · {t('about.by')}
          </p>
          <button className="btn" onClick={() => void platform.openUrl(SITE_URL)}>
            {t('about.website')} <ExternalLink size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2.5 text-sm font-semibold">{title}</h2>
      <div className="card">{children}</div>
    </section>
  );
}

function Row({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line px-5 py-4 first:border-t-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium">{title}</p>
        {text && <p className="hint mt-0.5">{text}</p>}
      </div>
      {children}
    </div>
  );
}

export function SettingsView() {
  const { t } = useTranslation();
  const { theme, setTheme, lang, setLang } = useApp();
  const { settings, setSettings } = useSync();
  const [upd, setUpd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function checkUpdates() {
    setBusy(true);
    setUpd(null);
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const u = await check();
      if (!u) setUpd(t('settings.upToDate'));
      else {
        setUpd(t('settings.updateFound', { v: u.version }));
        if (await platform.confirm(t('settings.installUpdate', { v: u.version }))) {
          await u.downloadAndInstall();
          const { relaunch } = await import('@tauri-apps/plugin-process');
          await relaunch();
        }
      }
    } catch (e) {
      setUpd(t('settings.updateFailed', { detail: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={t('nav.settings')} width="max-w-3xl">
      <div className="space-y-7">
        <Section title={t('settings.appearance')}>
          <Row title={t('settings.language')}>
            <Segmented
              label={t('settings.language')}
              value={lang}
              onChange={setLang}
              options={[
                { value: 'en', label: 'English' },
                { value: 'bn', label: 'বাংলা' },
              ]}
            />
          </Row>
          <Row title={t('settings.theme')}>
            <Segmented<Theme>
              label={t('settings.theme')}
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: t('settings.system'), icon: Monitor },
                { value: 'light', label: t('settings.light'), icon: Sun },
                { value: 'dark', label: t('settings.dark'), icon: Moon },
              ]}
            />
          </Row>
        </Section>
        <Section title={t('top.sync')}>
          <Row title={t('settings.autoSyncOn')} text={t('settings.autoSyncText')}>
            <input type="checkbox" className="switch" aria-label={t('settings.autoSyncOn')} checked={settings.autoSync} onChange={(e) => setSettings({ ...settings, autoSync: e.target.checked })} />
          </Row>
          <Row title={t('settings.interval')}>
            <select
              className="input w-40"
              aria-label={t('settings.interval')}
              value={settings.intervalMinutes}
              disabled={!settings.autoSync}
              onChange={(e) => setSettings({ ...settings, intervalMinutes: Number(e.target.value) })}
            >
              {[1, 2, 5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {t('settings.everyMinutes', { count: m })}
                </option>
              ))}
            </select>
          </Row>
        </Section>
        <Section title={t('settings.updates')}>
          <Row title={t('about.version', { v: APP_VERSION })} text={upd ?? (platform.isTauri ? undefined : t('settings.desktopOnly'))}>
            <button className="btn" disabled={busy || !platform.isTauri} onClick={() => void checkUpdates()}>
              {busy ? <RefreshCw size={16} className="animate-spin" /> : <Download size={16} />} {t('settings.checkUpdates')}
            </button>
          </Row>
        </Section>
      </div>
    </Page>
  );
}
