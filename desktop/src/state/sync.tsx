import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, PressdockApi } from '../api/client';
import { getPassword, openRepo, removeSite, type Site } from '../sites/siteStore';
import { DemoServer } from '../sites/demo';
import { platform } from '../platform';
import { SyncEngine, isSyncing } from '../sync/engine';
import type { SiteApi, SyncPlan, SyncSettings, SyncSummary } from '../sync/types';
import { useApp } from './app';
import SyncPreview from '../components/SyncPreview';
import { Modal } from '../components/ui';

interface SyncCtx {
  syncing: boolean;
  /** navigator.onLine AND the site answered a lightweight /handshake */
  connected: boolean;
  lastSyncAt: string | null;
  settings: SyncSettings;
  setSettings(s: SyncSettings): void;
  syncNow(): Promise<void>;
  /** the API client for the current site (null while unavailable) */
  api(): Promise<SiteApi | null>;
  /**
   * If the error is the site's remote erase order ("Remove & erase" in the Connector), delete the site from
   * this device and return true. Call it only for requests made to that site as that site's user.
   */
  obeyErase(error: unknown, site: Site, api: SiteApi): Promise<boolean>;
}

const Ctx = createContext<SyncCtx | null>(null);
export const useSync = (): SyncCtx => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync outside provider');
  return v;
};

const DEFAULTS: SyncSettings = { autoSync: true, intervalMinutes: 5 };
const PING_MS = 30_000;
const SWEEP_MS = 3_600_000;

export function SyncProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { site, sites, repo, online, toast, reloadMeta, reloadSites } = useApp();
  const [syncing, setSyncing] = useState(false);
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [settings, setSettingsState] = useState<SyncSettings>(DEFAULTS);
  const [confirmReq, setConfirmReq] = useState<{ plan: SyncPlan; resolve: (ok: boolean) => void } | null>(null);
  const apiRef = useRef<{ siteId: string; api: SiteApi } | null>(null);
  const warned = useRef(false);
  const [erased, setErased] = useState<string[]>([]);
  const erasing = useRef(new Set<string>());
  const reloadSitesRef = useRef(reloadSites);
  reloadSitesRef.current = reloadSites;

  useEffect(() => {
    void platform.kv.get<SyncSettings>('syncSettings').then((s) => s && setSettingsState({ ...DEFAULTS, ...s }));
  }, []);
  const setSettings = useCallback((s: SyncSettings) => {
    setSettingsState(s);
    void platform.kv.set('syncSettings', s);
  }, []);

  const getApi = useCallback(async (): Promise<SiteApi | null> => {
    if (!site) return null;
    if (apiRef.current?.siteId === site.id) return apiRef.current.api;
    const pw = site.demo ? null : await getPassword(site.id);
    if (!site.demo && !pw) return null;
    const api = site.demo ? await DemoServer.open((await openRepo(site.id)).db) : new PressdockApi({ url: site.url, username: site.username, password: pw! });
    apiRef.current = { siteId: site.id, api };
    return api;
  }, [site]);

  useEffect(() => {
    apiRef.current = null;
    setReachable(null);
    setLastSyncAt(null);
  }, [site?.id, site?.url, site?.username]);

  const obeyErase = useCallback(async (error: unknown, s: Site, api: SiteApi): Promise<boolean> => {
    if (!(error instanceof ApiError) || error.kind !== 'wipe') return false;
    // a running sync could still write; it fails by itself, and the next ping gets here again
    if (isSyncing(s.id) || erasing.current.has(s.id)) return false;
    erasing.current.add(s.id);
    try {
      await removeSite(s.id, true);
    } catch (e) {
      console.error('Remote erase failed, will retry', e);
      return false;
    } finally {
      erasing.current.delete(s.id);
    }
    setErased((list) => [...list, s.name]);
    await reloadSitesRef.current();
    await api.confirmErased();
    return true;
  }, []);

  const runSync = useCallback(
    async (manual: boolean) => {
      if (!site || !repo || syncing || isSyncing(site.id)) return;
      const api = await getApi();
      if (!api) {
        if (manual) toast(t('sites.noPassword'), 'error');
        return;
      }
      setSyncing(true);
      try {
        const engine = new SyncEngine({ siteId: site.id, repo, api });
        // refresh schemas first (cheap) so forms/validation follow server changes
        try {
          const fresh = await api.entities();
          if (fresh) await repo.saveEntities(fresh);
        } catch {
          /* offline: the run below reports it */
        }
        const s: SyncSummary = await engine.run({
          confirm: manual ? (plan) => new Promise<boolean>((resolve) => setConfirmReq({ plan, resolve })) : undefined,
        });
        setConfirmReq(null);
        if (s.aborted === 'cancelled') {
          if (manual) toast(t('sync.cancelled'), 'info');
          else if (!warned.current) {
            warned.current = true;
            toast(t('sync.needsConfirm'), 'info');
          }
        } else if (s.aborted === 'offline' || s.aborted === 'failed') {
          setReachable(s.aborted === 'offline' ? false : reachable);
          toast(t('sync.failed', { detail: s.message ?? '' }), 'error');
        } else if (s.aborted !== 'busy') {
          if (!site.demo) setReachable(true);
          setLastSyncAt(new Date().toISOString());
          warned.current = false;
          if (manual || s.pushed || s.pulled || s.conflicts || s.errors) {
            toast(t('sync.summary', { pushed: s.pushed, pulled: s.pulled, conflicts: s.conflicts, errors: s.errors }), s.conflicts || s.errors ? 'error' : 'success');
          }
        }
      } finally {
        setSyncing(false);
        await reloadMeta();
      }
    },
    [site, repo, syncing, getApi, toast, t, reloadMeta, reachable],
  );

  const runRef = useRef(runSync);
  runRef.current = runSync;

  // lightweight connectivity probe; the sample shop is always there
  useEffect(() => {
    if (!site || site.demo) return;
    let alive = true;
    const ping = async () => {
      if (!navigator.onLine) return setReachable(false);
      if (isSyncing(site.id)) return;
      const api = await getApi();
      if (!api) return;
      try {
        await api.handshake();
        if (alive) setReachable(true);
      } catch (e) {
        if (alive) setReachable(false);
        await obeyErase(e, site, api);
      }
    };
    void ping();
    const id = setInterval(() => void ping(), PING_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [site, getApi, online, obeyErase]);

  // the other saved sites: look for a remote erase order on start, when coming online and every hour
  const others = sites.filter((s) => s.id !== site?.id);
  const othersRef = useRef(others);
  othersRef.current = others;
  const othersKey = others.map((s) => s.id).join();
  useEffect(() => {
    if (!online || !othersKey) return;
    const sweep = async () => {
      for (const s of othersRef.current) {
        const pw = await getPassword(s.id).catch(() => null);
        if (!pw) continue;
        const api = new PressdockApi({ url: s.url, username: s.username, password: pw });
        await api.handshake().catch((e: unknown) => obeyErase(e, s, api));
      }
    };
    void sweep();
    const id = setInterval(() => void sweep(), SWEEP_MS);
    return () => clearInterval(id);
  }, [online, othersKey, obeyErase]);

  // auto-sync when coming online / becoming reachable
  const prev = useRef<boolean | null>(null);
  useEffect(() => {
    const connected = online && reachable === true;
    if (settings.autoSync && connected && prev.current !== true) void runRef.current(false);
    prev.current = connected;
  }, [online, reachable, settings.autoSync]);

  // auto-sync every N minutes; in the sample shop the user presses Sync to see what it does
  useEffect(() => {
    if (site?.demo || !settings.autoSync || settings.intervalMinutes <= 0) return;
    const id = setInterval(() => {
      if (navigator.onLine) void runRef.current(false);
    }, settings.intervalMinutes * 60_000);
    return () => clearInterval(id);
  }, [site?.demo, settings.autoSync, settings.intervalMinutes]);

  const value = useMemo<SyncCtx>(
    () => ({
      syncing,
      connected: site?.demo || (online && reachable !== false),
      lastSyncAt,
      settings,
      setSettings,
      syncNow: () => runSync(true),
      api: getApi,
      obeyErase,
    }),
    [site?.demo, syncing, online, reachable, lastSyncAt, settings, setSettings, runSync, getApi, obeyErase],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {confirmReq && <SyncPreview plan={confirmReq.plan} onAnswer={(ok) => { confirmReq.resolve(ok); setConfirmReq(null); }} />}
      {erased.length > 0 && (
        <Modal
          title={t('sites.erasedTitle')}
          onClose={() => setErased([])}
          footer={
            <button className="btn btn-primary" onClick={() => setErased([])}>
              {t('common.close')}
            </button>
          }
        >
          <p>{t('sites.erased', { names: erased.join(', ') })}</p>
        </Modal>
      )}
    </Ctx.Provider>
  );
}
