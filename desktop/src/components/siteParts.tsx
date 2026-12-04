import { useTranslation } from 'react-i18next';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { ApiError } from '../api/client';
import { platform } from '../platform';

/** Pieces shared by the "add site" steps and the "edit site" dialog. */

export const CONNECTOR_URL = 'https://wordpress.org/plugins/pressdock/';

export const isMixedContent = (url: string) => !platform.isTauri && location.protocol === 'https:' && /^http:\/\//i.test(url.trim());

export function errorMessage(e: unknown, t: (k: string, o?: Record<string, unknown>) => string): { text: string; install?: boolean } {
  if (e instanceof ApiError) {
    switch (e.kind) {
      case 'not_installed':
        return { text: t('sites.err.notInstalled'), install: true };
      case 'auth':
        return { text: t('sites.err.auth') };
      case 'wipe':
        return { text: t('sites.err.wipe') };
      case 'forbidden':
        return { text: t('sites.err.forbidden') };
      case 'insecure':
        return { text: t('sites.err.insecure') };
      case 'timeout':
        return { text: t('sites.err.timeout') };
      case 'network':
        return { text: t(platform.isTauri ? 'sites.err.networkDesktop' : 'sites.err.network', { detail: e.message }) };
      default:
        return { text: t('sites.err.http', { detail: e.message }) };
    }
  }
  return { text: e instanceof Error ? e.message : String(e) };
}

export function SiteError({ error }: { error: { text: string; install?: boolean } }) {
  const { t } = useTranslation();
  return (
    <div className="note tone-red sm:col-span-full" role="alert">
      <AlertTriangle size={17} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">
        <p>{error.text}</p>
        {error.install && (
          <button type="button" className="mt-1.5 font-medium underline" onClick={() => void platform.openUrl(CONNECTOR_URL)}>
            {t('sites.installConnector')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Where the password is kept; in the browser the user chooses. */
export function PasswordStorage({ remember, setRemember }: { remember: boolean; setRemember: (v: boolean) => void }) {
  const { t } = useTranslation();
  if (platform.isTauri)
    return (
      <p className="note tone-neutral text-[13px] sm:col-span-full">
        <ShieldCheck size={17} className="mt-0.5 shrink-0" /> {t('sites.keychainNote')}
      </p>
    );
  return (
    <div className="space-y-1.5 sm:col-span-full">
      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
        <input type="checkbox" className="check" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {t('sites.rememberPassword')}
      </label>
      <p className="hint">{remember ? t('sites.rememberNote') : t('sites.webNote')}</p>
    </div>
  );
}
