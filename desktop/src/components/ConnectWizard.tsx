import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, Check, ExternalLink, KeyRound, RefreshCw, WifiOff } from 'lucide-react';
import { useApp } from '../state/app';
import { PressdockApi, normalizeSiteUrl } from '../api/client';
import { openRepo, saveSite, type Site } from '../sites/siteStore';
import { parseConnectLink, type ConnectLink } from '../sites/connectLink';
import { platform } from '../platform';
import { PasswordStorage, SiteError, errorMessage, isMixedContent } from './siteParts';
import { FieldWrap, Modal } from './ui';

/** Name shown in WordPress under Application Passwords, so the device can be recognised there later. */
function deviceName(): string {
  const ua = navigator.userAgent;
  const os = /android/i.test(ua) ? 'Android' : /iphone|ipad/i.test(ua) ? 'iOS' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : '';
  return `Pressdock ${[os, platform.isTauri ? 'app' : 'web'].filter(Boolean).join(' ')}`;
}

/** Add a site in two steps: its address (checked at once), then a password made in WordPress. */
export default function ConnectWizard({ prefill, onClose }: { prefill: ConnectLink | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { online, sites, reloadSites, selectSite, toast } = useApp();
  // a link from the plugin's dashboard already proves that the address is right and the Connector is there
  const [step, setStep] = useState<1 | 2>(prefill?.username ? 2 : 1);
  const [url, setUrl] = useState(prefill?.url ?? '');
  const [username, setUsername] = useState(prefill?.username ?? '');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorMessage> | null>(null);
  useEffect(() => {
    if (!platform.isTauri) void platform.kv.get<boolean>('remember-passwords').then((v) => setRemember(v === true));
  }, []);

  const base = normalizeSiteUrl(url);
  const host = base.replace(/^https?:\/\//i, '');

  function go(to: 1 | 2) {
    setError(null);
    setStep(to);
  }

  function changeUrl(text: string) {
    setError(null);
    const link = parseConnectLink(text);
    if (!link) return setUrl(text);
    setUrl(link.url);
    if (link.username) setUsername(link.username);
  }

  async function checkAddress() {
    if (!online) return go(2);
    setBusy(true);
    setError(null);
    try {
      await PressdockApi.probe(url);
      go(2);
    } catch (e) {
      setError(errorMessage(e, t as never));
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const user = username.trim();
    if (sites.some((s) => !s.demo && normalizeSiteUrl(s.url) === base && s.username.toLowerCase() === user.toLowerCase())) {
      setError({ text: t('connect.exists') });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const api = new PressdockApi({ url, username: user, password: password.trim() });
      const result = online ? { handshake: await api.handshake(), entities: await api.entities() } : null;
      const now = new Date().toISOString();
      const site: Site = {
        id: crypto.randomUUID(),
        name: result?.handshake.site.name.trim() || host,
        url: base,
        username: user,
        createdAt: now,
        wpSiteName: result?.handshake.site.name,
        lastConnectedAt: result ? now : undefined,
      };
      // desktop: password goes to the OS keychain only; web: this tab, or this browser if the user opted in
      if (!platform.isTauri) await platform.kv.set('remember-passwords', remember);
      await saveSite(site, password.trim());
      if (result) await (await openRepo(site.id)).saveEntities(result.entities);
      await reloadSites();
      onClose();
      await selectSite(site.id);
      toast(result ? t('connect.done', { site: site.name, count: result.entities.length }) : t('sites.saved'), 'success');
    } catch (e) {
      setError(errorMessage(e, t as never));
    } finally {
      setBusy(false);
    }
  }

  const ready = step === 1 ? url.trim() !== '' : username.trim() !== '' && password.trim() !== '';
  function submit(e: FormEvent) {
    e.preventDefault();
    if (ready && !busy) void (step === 1 ? checkAddress() : connect());
  }

  return (
    <Modal
      wide
      title={t('connect.title')}
      description={t('connect.step', { n: step })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={step === 1 ? onClose : () => go(1)}>
            {t(step === 1 ? 'common.cancel' : 'common.back')}
          </button>
          {step === 1 && error && !error.install && (
            <button type="button" className="btn" onClick={() => go(2)}>
              {t('connect.anyway')}
            </button>
          )}
          <button type="submit" form="connect" className="btn btn-primary" disabled={!ready || busy}>
            {busy ? <RefreshCw size={16} className="animate-spin" /> : step === 2 && <Check size={16} />}
            {t(busy ? 'connect.checking' : step === 1 ? 'connect.next' : online ? 'connect.connect' : 'common.save')}
            {!busy && step === 1 && <ArrowRight size={16} />}
          </button>
        </>
      }
    >
      <form id="connect" onSubmit={submit} className="space-y-5 pt-1">
        {step === 1 ? (
          <>
            <FieldWrap label={t('connect.address')}>
              <input autoFocus aria-label={t('connect.address')} className="input" inputMode="url" autoCapitalize="none" spellCheck={false} value={url} onChange={(e) => changeUrl(e.target.value)} placeholder="https://example.com" />
              <p className="hint mt-1.5">{t('connect.addressHint')}</p>
            </FieldWrap>
            {isMixedContent(url) && (
              <p className="note tone-amber">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {t('sites.mixedContent')}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="rounded-lg border border-line bg-canvas p-4">
              <p className="text-sm font-semibold">{t('connect.makeTitle')}</p>
              <p className="hint mt-1">{t('connect.makeText', { host })}</p>
              <button type="button" className="btn mt-3" onClick={() => void platform.openUrl(`${base}/wp-admin/authorize-application.php?app_name=${encodeURIComponent(deviceName())}`)}>
                <KeyRound size={16} /> {t('connect.make')} <ExternalLink size={14} className="text-faint" />
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FieldWrap label={t('sites.username')}>
                <input aria-label={t('sites.username')} className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
              </FieldWrap>
              <FieldWrap label={t('sites.appPassword')}>
                <input aria-label={t('sites.appPassword')} className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" />
              </FieldWrap>
            </div>
            <PasswordStorage remember={remember} setRemember={setRemember} />
          </>
        )}
        {!online && (
          <p className="note tone-amber">
            <WifiOff size={17} className="mt-0.5 shrink-0" /> {t('sites.offlineNote')}
          </p>
        )}
        {error && <SiteError error={error} />}
      </form>
    </Modal>
  );
}
