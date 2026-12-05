import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArchiveRestore, ArrowRight, CheckCircle2, DatabaseBackup, ExternalLink, Pencil, Plus, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { useApp } from '../state/app';
import { useSync } from '../state/sync';
import { PressdockApi, normalizeSiteUrl, type Handshake } from '../api/client';
import { getPassword, openRepo, removeSite, saveSite, type Site } from '../sites/siteStore';
import { platform } from '../platform';
import { takeConnectLink, type ConnectLink } from '../sites/connectLink';
import { PasswordStorage, SiteError, errorMessage, isMixedContent } from './siteParts';
import Welcome from './Welcome';
import { BackupDialog, RestoreDialog } from './BackupDialogs';
import { FieldWrap, Modal, Page, SiteAvatar } from './ui';
import { timeAgo } from '../lib/time';
import type { Entity } from '../schema/types';

interface SiteStats {
  records: number;
  types: number;
  pending: number;
}

interface TestResult {
  handshake: Handshake;
  entities: Entity[];
}

export default function SitesView({ onConnect }: { onConnect: (link?: ConnectLink) => void }) {
  const { t } = useTranslation();
  const { sites, site: current, selectSite, reloadSites, reloadMeta, online, toast, lang, counts, pending } = useApp();
  const { obeyErase } = useSync();
  const [stats, setStats] = useState<Record<string, SiteStats>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Site | null>(null);
  const [backingUp, setBackingUp] = useState<Site | null>(null);
  const [restoring, setRestoring] = useState(false);

  // "Open in Pressdock" link from the WordPress dashboard: reuse a matching site, else prefill a new one
  useEffect(() => {
    const link = takeConnectLink();
    if (!link) return;
    const url = normalizeSiteUrl(link.url);
    const existing = sites.find((s) => !s.demo && normalizeSiteUrl(s.url) === url && s.username.toLowerCase() === link.username.toLowerCase());
    if (existing) setEditing(existing);
    else onConnect(link);
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // what this device holds for each site; refreshed when the open site changes
  useEffect(() => {
    let alive = true;
    void Promise.all(
      sites.map(async (s): Promise<[string, SiteStats] | null> => {
        try {
          const r = await openRepo(s.id);
          const [c, e, p] = await Promise.all([r.countByEntity(), r.listEntities(), r.pendingCount()]);
          return [s.id, { records: e.reduce((n, ent) => n + (c[ent.key] ?? 0), 0), types: e.length, pending: p }];
        } catch {
          return null;
        }
      }),
    ).then((list) => alive && setStats(Object.fromEntries(list.filter((x) => x !== null))));
    return () => {
      alive = false;
    };
  }, [sites, counts, pending]);

  async function refreshSchema(s: Site) {
    let api: PressdockApi | null = null;
    setBusyId(s.id);
    try {
      const pw = await getPassword(s.id);
      if (!pw) throw new Error(t('sites.noPassword'));
      api = new PressdockApi({ url: s.url, username: s.username, password: pw });
      const [hs, ents] = await Promise.all([api.handshake(), api.entities()]);
      const repo = await openRepo(s.id);
      await repo.saveEntities(ents);
      await saveSite({ ...s, wpSiteName: hs.site.name, lastConnectedAt: new Date().toISOString() });
      await reloadSites();
      if (current?.id === s.id) await reloadMeta();
      toast(t('sites.schemaUpdated', { count: ents.length }), 'success');
    } catch (e) {
      if (api && (await obeyErase(e, s, api))) return;
      toast(errorMessage(e, t as never).text, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(s: Site) {
    const repo = await openRepo(s.id);
    const pending = await repo.pendingCount();
    const msg = s.demo ? t('demo.confirmRemove') : pending > 0 ? t('sites.confirmRemovePending', { name: s.name, count: pending }) : t('sites.confirmRemove', { name: s.name });
    if (!(await platform.confirm(msg))) return;
    await removeSite(s.id);
    await reloadSites();
    toast(t('sites.removed'), 'success');
  }

  async function restored(s: Site, hasPassword: boolean) {
    setRestoring(false);
    await reloadSites();
    toast(t('backup.restored', { name: s.name }), 'success');
    // without its Application Password the site cannot sync yet: ask for it right away
    if (hasPassword) await selectSite(s.id);
    else setEditing(s);
  }

  const restoreDialog = restoring && <RestoreDialog onClose={() => setRestoring(false)} onRestored={(s, pw) => void restored(s, pw)} />;

  if (sites.length === 0)
    return (
      <>
        <Welcome onConnect={() => onConnect()} onRestore={() => setRestoring(true)} />
        {restoreDialog}
      </>
    );

  return (
    <>
      <Page
        title={t('sites.title')}
        text={t('sites.intro')}
        actions={
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => setRestoring(true)}>
              <ArchiveRestore size={17} /> {t('backup.restore')}
            </button>
            <button className="btn btn-primary" onClick={() => onConnect()}>
              <Plus size={17} /> {t('sites.add')}
            </button>
          </div>
        }
      >
        <div className="grid gap-4">
          {sites.map((s) => {
            const active = current?.id === s.id;
            const st = stats[s.id];
            const facts = [
              ['records', st?.records.toLocaleString()],
              ['types', st?.types.toLocaleString()],
              ['pending', st?.pending.toLocaleString()],
              ['connected', s.lastConnectedAt ? timeAgo(s.lastConnectedAt, lang) : t('sites.never')],
            ] as const;
            return (
              <article key={s.id} className={`card ${active ? 'border-brand-500/60' : ''}`}>
                <div className="flex flex-wrap items-center gap-4 p-5">
                  <SiteAvatar name={s.name} seed={s.id} size="h-12 w-12 text-lg" />
                  <div className="min-w-0 flex-1 basis-48">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <span className="truncate">{s.name}</span>
                      {active && <span className="badge tone-brand">{t('sites.active')}</span>}
                    </h2>
                    <p className="truncate text-sm text-muted">
                      {s.demo ? t('demo.tag') : `${s.url} · ${s.username}`}
                    </p>
                  </div>
                  {!active && (
                    <button className="btn" onClick={() => void selectSite(s.id)}>
                      {t('sites.open')} <ArrowRight size={16} />
                    </button>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line px-5 py-4 sm:grid-cols-4">
                  {facts.map(([k, v]) => (
                    <div key={k} className="min-w-0" title={k === 'connected' && s.lastConnectedAt ? new Date(s.lastConnectedAt).toLocaleString() : undefined}>
                      <dt className="text-xs text-muted">{t(`sites.stat.${k}`)}</dt>
                      <dd className={`truncate text-[15px] font-semibold tabular-nums ${k === 'pending' && st?.pending ? 'text-amber-700 dark:text-amber-400' : ''}`}>{v ?? '–'}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap items-center gap-1 border-t border-line px-3 py-2">
                  {!s.demo && (
                    <>
                      <button className="btn btn-ghost h-8 px-2.5" disabled={!online || busyId !== null} onClick={() => void refreshSchema(s)}>
                        <RefreshCw size={15} className={busyId === s.id ? 'animate-spin' : ''} /> {t('sites.refreshSchema')}
                      </button>
                      <button className="btn btn-ghost h-8 px-2.5" onClick={() => setEditing(s)}>
                        <Pencil size={15} /> {t('common.edit')}
                      </button>
                      <button className="btn btn-ghost h-8 px-2.5" onClick={() => setBackingUp(s)}>
                        <DatabaseBackup size={15} /> {t('backup.button')}
                      </button>
                    </>
                  )}
                  <button className="btn btn-ghost ml-auto h-8 px-2.5 hover:text-red-700 dark:hover:text-red-400" onClick={() => void remove(s)}>
                    <Trash2 size={15} /> {t('form.remove')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </Page>
      {editing && <SiteDialog site={editing} onClose={() => setEditing(null)} />}
      {backingUp && <BackupDialog site={backingUp} onClose={() => setBackingUp(null)} />}
      {restoreDialog}
    </>
  );
}

function SiteDialog({ site, onClose }: { site: Site; onClose: () => void }) {
  const { t } = useTranslation();
  const { online, reloadSites, site: currentSite, reloadMeta, toast } = useApp();
  const { obeyErase } = useSync();
  const [name, setName] = useState(site.name);
  const [url, setUrl] = useState(site.url);
  const [username, setUsername] = useState(site.username);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    if (!platform.isTauri) void platform.kv.get<boolean>('remember-passwords').then((v) => setRemember(v === true));
  }, []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<{ text: string; install?: boolean } | null>(null);

  const valid = name.trim() && url.trim() && username.trim();

  async function test(): Promise<TestResult | null> {
    setBusy(true);
    setError(null);
    setResult(null);
    let api: PressdockApi | null = null;
    try {
      const pw = password.trim() || (await getPassword(site.id));
      if (!pw) throw new Error(t('sites.noPassword'));
      api = new PressdockApi({ url, username: username.trim(), password: pw });
      const handshake = await api.handshake();
      const entities = await api.entities();
      const r = { handshake, entities };
      setResult(r);
      if (!name.trim()) setName(handshake.site.name);
      return r;
    } catch (e) {
      // an erase order counts for the saved site only if it was asked as that site's user
      const same = normalizeSiteUrl(url) === normalizeSiteUrl(site.url) && username.trim().toLowerCase() === site.username.toLowerCase();
      if (api && same && (await obeyErase(e, site, api))) {
        onClose();
        return null;
      }
      setError(errorMessage(e, t as never));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      const { id } = site;
      const record: Site = {
        ...site,
        name: name.trim(),
        url: normalizeSiteUrl(url),
        username: username.trim(),
        wpSiteName: result?.handshake.site.name ?? site.wpSiteName,
        lastConnectedAt: result ? new Date().toISOString() : site.lastConnectedAt,
      };
      // desktop: password goes to the OS keychain only; web: this tab, or this browser if the user opted in
      if (!platform.isTauri) await platform.kv.set('remember-passwords', remember);
      const pw = password.trim() || (!platform.isTauri ? ((await getPassword(site.id)) ?? undefined) : undefined);
      await saveSite(record, pw);
      if (result) {
        const repo = await openRepo(id);
        await repo.saveEntities(result.entities);
      }
      await reloadSites();
      if (currentSite?.id === id) await reloadMeta();
      toast(t('sites.saved'), 'success');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      wide
      title={t('sites.edit')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn" disabled={busy || !url.trim() || !username.trim() || !online} onClick={() => void test()}>
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> {busy ? t('sites.testing') : t('sites.test')}
          </button>
          <button className="btn btn-primary" disabled={busy || !valid} onClick={() => void save()}>
            {t('common.save')}
          </button>
        </>
      }
    >
      <div className="grid gap-4 pt-1 sm:grid-cols-2">
        <FieldWrap label={t('sites.name')}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My WordPress site" />
        </FieldWrap>
        <FieldWrap label={t('sites.url')}>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" />
        </FieldWrap>
        <FieldWrap label={t('sites.username')}>
          <input className="input" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
        </FieldWrap>
        <FieldWrap label={t('sites.appPassword')}>
          <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" />
        </FieldWrap>
        <p className="hint -mt-1.5 sm:col-span-full">
          {t('sites.keepPassword')}{' '}
          {/^https?:\/\/[^/\s]+/i.test(url.trim()) && (
            <button
              type="button"
              className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
              onClick={() => void platform.openUrl(`${normalizeSiteUrl(url)}/wp-admin/profile.php#application-passwords-section`)}
            >
              {t('sites.openProfile')} <ExternalLink size={12} />
            </button>
          )}
        </p>
        <PasswordStorage remember={remember} setRemember={setRemember} />
        {isMixedContent(url) && (
          <p className="note tone-amber sm:col-span-full">
            <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {t('sites.mixedContent')}
          </p>
        )}
        {!online && (
          <p className="note tone-amber sm:col-span-full">
            <WifiOff size={17} className="mt-0.5 shrink-0" /> {t('sites.offlineNote')}
          </p>
        )}

        {error && <SiteError error={error} />}
        {result && (
          <div className="rounded-lg border border-line sm:col-span-full" role="status">
            <div className="note tone-green rounded-b-none">
              <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">{t('sites.connected', { site: result.handshake.site.name })}</p>
                <p className="text-xs">
                  WordPress {result.handshake.site.wp_version} · Connector {result.handshake.site.plugin_version} · API {result.handshake.site.api_version} · {result.handshake.user.display_name}
                  {!result.handshake.https && ' · HTTP'}
                </p>
              </div>
            </div>
            <div className="p-3.5">
              <p className="mb-2 text-[13px] font-medium">{t('sites.accessible', { count: result.entities.length })}</p>
              <ul className="flex flex-wrap gap-1.5">
                {result.entities.map((e) => (
                  <li key={e.key} className="badge tone-neutral" title={`${e.group} · ${(['read', 'create', 'update', 'delete'] as const).filter((a) => e.actions[a]).join(', ')}`}>
                    {e.label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
