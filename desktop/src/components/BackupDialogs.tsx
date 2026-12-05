import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArchiveRestore, DatabaseBackup, FileUp, KeyRound, RefreshCw } from 'lucide-react';
import { useApp } from '../state/app';
import { platform } from '../platform';
import { openRepo, type Site } from '../sites/siteStore';
import { BACKUP_EXT, BackupError, createBackup, decryptBackup, isBackupFile, restoreBackup, summarize, type BackupContent, type BackupSummary } from '../sites/backup';
import { dateTime } from '../lib/time';
import { FieldWrap, Modal } from './ui';

const MIN_PASSWORD = 8;

/** Save an encrypted copy of one site's local data. */
export function BackupDialog({ site, onClose }: { site: Site; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useApp();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const short = password.length > 0 && password.length < MIN_PASSWORD;
  const mismatch = repeat.length > 0 && repeat !== password;
  const ready = password.length >= MIN_PASSWORD && repeat === password;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      const { bytes, name } = await createBackup(site, password);
      if (await platform.saveFile(name, bytes, 'application/octet-stream')) {
        toast(t('backup.saved'), 'success');
        onClose();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t('backup.title', { site: site.name })}
      description={t('backup.text')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="backup" className="btn btn-primary" disabled={!ready || busy}>
            {busy ? <RefreshCw size={16} className="animate-spin" /> : <DatabaseBackup size={16} />} {t('backup.create')}
          </button>
        </>
      }
    >
      <form id="backup" className="space-y-4" onSubmit={(e) => void submit(e)}>
        <FieldWrap label={t('backup.password')} error={short ? t('backup.tooShort') : undefined}>
          <input autoFocus className="input" type="password" autoComplete="new-password" aria-label={t('backup.password')} value={password} onChange={(e) => setPassword(e.target.value)} />
          {!short && <p className="hint mt-1.5">{t('backup.passwordHint')}</p>}
        </FieldWrap>
        <FieldWrap label={t('backup.repeat')} error={mismatch ? t('backup.mismatch') : undefined}>
          <input className="input" type="password" autoComplete="new-password" aria-label={t('backup.repeat')} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </FieldWrap>
        <p className="note tone-neutral">
          <KeyRound size={17} className="mt-0.5 shrink-0" /> {t('backup.notIncluded')}
        </p>
      </form>
    </Modal>
  );
}

interface Opened {
  content: BackupContent;
  summary: BackupSummary;
  existingPending: number;
}

/** Open a backup file and restore it as a site on this device. */
export function RestoreDialog({ onClose, onRestored }: { onClose: () => void; onRestored: (site: Site, hasPassword: boolean) => void }) {
  const { t } = useTranslation();
  const { lang, toast } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);

  async function choose(f: File) {
    setOpened(null);
    const bytes = new Uint8Array(await f.arrayBuffer());
    setFile({ name: f.name, bytes });
    setError(isBackupFile(bytes) ? '' : t('backup.err_format'));
  }

  async function open(e: FormEvent) {
    e.preventDefault();
    if (!file || !password || busy) return;
    setBusy(true);
    setError('');
    try {
      const content = await decryptBackup(file.bytes, password);
      const summary = await summarize(content);
      const existingPending = summary.existing ? await (await openRepo(summary.existing.id)).pendingCount() : 0;
      setOpened({ content, summary, existingPending });
    } catch (err) {
      setError(err instanceof BackupError ? t(`backup.err_${err.kind}`) : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!opened || busy) return;
    const { existing } = opened.summary;
    if (existing && opened.existingPending > 0 && !(await platform.confirm(t('backup.confirmReplace', { name: existing.name, count: opened.existingPending })))) return;
    setBusy(true);
    try {
      const { site, hasPassword } = await restoreBackup(opened.content, existing);
      onRestored(site, hasPassword);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
      setBusy(false);
    }
  }

  const s = opened?.summary;
  return (
    <Modal
      title={t('backup.restoreTitle')}
      description={t('backup.restoreText')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={opened ? () => setOpened(null) : onClose}>
            {t(opened ? 'common.back' : 'common.cancel')}
          </button>
          {opened ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void restore()}>
              {busy ? <RefreshCw size={16} className="animate-spin" /> : <ArchiveRestore size={16} />} {t(s?.existing ? 'backup.replaceButton' : 'backup.restoreButton')}
            </button>
          ) : (
            <button type="submit" form="restore" className="btn btn-primary" disabled={!file || !password || busy || error === t('backup.err_format')}>
              {busy && <RefreshCw size={16} className="animate-spin" />} {t('backup.open')}
            </button>
          )}
        </>
      }
    >
      {opened && s ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-line p-4">
            <p className="font-semibold">{opened.content.site.name}</p>
            <p className="truncate text-sm text-muted">
              {opened.content.site.url} · {opened.content.site.username}
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
              {(
                [
                  ['made', dateTime(opened.content.created_at, lang)],
                  ['records', s.records.toLocaleString()],
                  ['pending', s.pending.toLocaleString()],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-muted">{t(`backup.${k}`)}</dt>
                  <dd className="truncate font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          {s.existing && (
            <p className="note tone-amber">
              <AlertTriangle size={17} className="mt-0.5 shrink-0" />
              <span>
                {t('backup.replaceNote', { name: s.existing.name })}
                {opened.existingPending > 0 && ' ' + t('backup.replacePending', { count: opened.existingPending })}
              </span>
            </p>
          )}
          {!s.existing && (
            <p className="note tone-neutral">
              <KeyRound size={17} className="mt-0.5 shrink-0" /> {t('backup.passwordAfter')}
            </p>
          )}
        </div>
      ) : (
        <form id="restore" className="space-y-4" onSubmit={(e) => void open(e)}>
          <FieldWrap label={t('backup.file')}>
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" className="btn shrink-0" onClick={() => fileInput.current?.click()}>
                <FileUp size={16} /> {t('backup.choose')}
              </button>
              <span className="min-w-0 truncate text-sm text-muted">{file?.name ?? ''}</span>
            </div>
            <input
              ref={fileInput}
              type="file"
              hidden
              aria-label={t('backup.file')}
              accept={`.${BACKUP_EXT}`}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void choose(f);
                e.target.value = '';
              }}
            />
          </FieldWrap>
          <FieldWrap label={t('backup.password')}>
            <input className="input" type="password" autoComplete="off" aria-label={t('backup.password')} value={password} onChange={(e) => setPassword(e.target.value)} />
          </FieldWrap>
          {error && (
            <p className="note tone-red" role="alert">
              <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}
