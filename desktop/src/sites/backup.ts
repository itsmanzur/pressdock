import type { SqlDb, SqlValue, Stmt } from '../platform/types';
import { currentVersion, LATEST_VERSION } from '../db/migrations';
import { newId } from '../db/repo';
import { getPassword, listSites, openRepo, removeSite, saveSite, type Site } from './siteStore';
import { normalizeSiteUrl } from '../api/client';

/**
 * Encrypted backup of one site's local data: records, unsent changes, sync cursors and history.
 *
 * File (`.pdbackup`): a small JSON envelope with the key derivation and cipher parameters, and the encrypted,
 * gzip-compressed content. Key: PBKDF2-SHA-256 of the backup password; cipher: AES-256-GCM with the envelope
 * header as additional data, so a changed header fails like a wrong password. The site's Application Password
 * is never part of a backup.
 */

export const BACKUP_EXT = 'pdbackup';
const FORMAT = 'pressdock-backup';
const ITERATIONS = 600_000;
/** Tables copied, in insert order. */
const TABLES = ['entities', 'records', 'outbox', 'sync_log', 'media_pending'] as const;

interface Header {
  format: typeof FORMAT;
  version: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  gzip: boolean;
}
interface Envelope extends Header {
  data: string;
}

export interface BackupContent {
  created_at: string;
  /** PRAGMA user_version of the database it was made from */
  schema_version: number;
  site: { name: string; url: string; username: string; wpSiteName?: string };
  tables: Record<string, Record<string, SqlValue>[]>;
}

export class BackupError extends Error {
  constructor(
    readonly kind: 'format' | 'password' | 'newer',
    message: string = kind,
  ) {
    super(message);
  }
}

// ----------------------------------------------------------------------------- bytes

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const canGzip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const headerBytes = (h: Header) =>
  new TextEncoder().encode(JSON.stringify({ format: h.format, version: h.version, kdf: h.kdf, cipher: h.cipher, gzip: h.gzip }));

// ----------------------------------------------------------------------------- encrypt / decrypt

export async function encryptBackup(content: BackupContent, password: string, iterations = ITERATIONS): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const gzip = canGzip();
  let plain = new TextEncoder().encode(JSON.stringify(content));
  if (gzip) plain = await pipe(plain, new CompressionStream('gzip'));
  const header: Header = {
    format: FORMAT,
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    gzip,
  };
  const key = await deriveKey(password, salt, iterations);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: headerBytes(header) }, key, plain));
  const envelope: Envelope = { ...header, data: toB64(data) };
  return new TextEncoder().encode(JSON.stringify(envelope));
}

function readEnvelope(bytes: Uint8Array): Envelope {
  let e: Envelope;
  try {
    e = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new BackupError('format');
  }
  const ok =
    e &&
    e.format === FORMAT &&
    e.version === 1 &&
    e.kdf?.name === 'PBKDF2' &&
    e.kdf.hash === 'SHA-256' &&
    Number.isInteger(e.kdf.iterations) &&
    e.kdf.iterations >= 100_000 &&
    e.kdf.iterations <= 10_000_000 &&
    typeof e.kdf.salt === 'string' &&
    e.cipher?.name === 'AES-GCM' &&
    typeof e.cipher.iv === 'string' &&
    typeof e.gzip === 'boolean' &&
    typeof e.data === 'string';
  if (!ok) throw new BackupError('format');
  return e;
}

/** Whether these bytes look like a Pressdock backup (before asking for the password). */
export function isBackupFile(bytes: Uint8Array): boolean {
  try {
    readEnvelope(bytes);
    return true;
  } catch {
    return false;
  }
}

export async function decryptBackup(bytes: Uint8Array, password: string): Promise<BackupContent> {
  const e = readEnvelope(bytes);
  if (e.gzip && !canGzip()) throw new BackupError('format', 'This device cannot read compressed backups.');
  let plain: Uint8Array<ArrayBuffer>;
  try {
    const key = await deriveKey(password, fromB64(e.kdf.salt), e.kdf.iterations);
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(e.cipher.iv), additionalData: headerBytes(e) }, key, fromB64(e.data)));
  } catch {
    // AES-GCM cannot tell a wrong password from a changed file
    throw new BackupError('password');
  }
  if (e.gzip) plain = await pipe(plain, new DecompressionStream('gzip'));
  let c: BackupContent;
  try {
    c = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new BackupError('format');
  }
  const ok =
    c &&
    typeof c.created_at === 'string' &&
    Number.isInteger(c.schema_version) &&
    typeof c.site?.name === 'string' &&
    typeof c.site.url === 'string' &&
    typeof c.site.username === 'string' &&
    c.tables &&
    typeof c.tables === 'object' &&
    Object.values(c.tables).every(Array.isArray);
  if (!ok) throw new BackupError('format');
  if (c.schema_version > LATEST_VERSION) throw new BackupError('newer');
  return c;
}

// ----------------------------------------------------------------------------- site <-> content

export async function dumpTables(db: SqlDb): Promise<BackupContent['tables']> {
  const out: BackupContent['tables'] = {};
  for (const t of TABLES) out[t] = await db.select<Record<string, SqlValue>>(`SELECT * FROM ${t}`);
  return out;
}

const host = (url: string) => url.replace(/^https?:\/\//i, '').replace(/[^a-z0-9.-]+/gi, '-').replace(/^-|-$/g, '');

/** Encrypted backup of a site, with a file name for it. */
export async function createBackup(site: Site, password: string): Promise<{ bytes: Uint8Array; name: string }> {
  const repo = await openRepo(site.id);
  const content: BackupContent = {
    created_at: new Date().toISOString(),
    schema_version: await currentVersion(repo.db),
    site: { name: site.name, url: site.url, username: site.username, wpSiteName: site.wpSiteName },
    tables: await dumpTables(repo.db),
  };
  const bytes = await encryptBackup(content, password);
  return { bytes, name: `pressdock-${host(site.url) || 'site'}-${content.created_at.slice(0, 10)}.${BACKUP_EXT}` };
}

export interface BackupSummary {
  records: number;
  pending: number;
  types: number;
  /** a site on this device with the same address and username */
  existing: Site | null;
}

export async function summarize(c: BackupContent): Promise<BackupSummary> {
  const url = normalizeSiteUrl(c.site.url);
  const user = c.site.username.toLowerCase();
  const existing = (await listSites()).find((s) => !s.demo && normalizeSiteUrl(s.url) === url && s.username.toLowerCase() === user) ?? null;
  return {
    records: (c.tables.records ?? []).filter((r) => r.status !== 'deleted').length,
    pending: (c.tables.outbox ?? []).length,
    types: (c.tables.entities ?? []).length,
    existing,
  };
}

/** Insert the backed-up rows into a freshly migrated database, one transaction. Unknown columns are skipped. */
export async function loadTables(db: SqlDb, tables: BackupContent['tables']): Promise<void> {
  const stmts: Stmt[] = [];
  for (const t of TABLES) {
    const cols = new Set((await db.select<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => c.name));
    for (const row of tables[t] ?? []) {
      const keys = Object.keys(row).filter((k) => cols.has(k));
      if (!keys.length) continue;
      stmts.push({
        sql: `INSERT INTO ${t} (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        params: keys.map((k) => row[k] ?? null),
      });
    }
  }
  await db.batch(stmts);
}

/**
 * Restore a backup as a new site on this device. With `replace`, that site is removed afterwards and its
 * Application Password (kept in this device's keychain) moves to the restored site; otherwise the restored
 * site has no password yet.
 */
export async function restoreBackup(c: BackupContent, replace: Site | null): Promise<{ site: Site; hasPassword: boolean }> {
  const site: Site = {
    id: newId(),
    name: c.site.name,
    url: c.site.url,
    username: c.site.username,
    wpSiteName: c.site.wpSiteName,
    createdAt: new Date().toISOString(),
  };
  try {
    const repo = await openRepo(site.id);
    await loadTables(repo.db, c.tables);
    const password = replace ? ((await getPassword(replace.id)) ?? undefined) : undefined;
    await saveSite(site, password);
    if (replace) await removeSite(replace.id);
    return { site, hasPassword: !!password };
  } catch (e) {
    await removeSite(site.id).catch(() => undefined);
    throw e;
  }
}
