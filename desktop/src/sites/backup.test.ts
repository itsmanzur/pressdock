import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../platform/web';
import { SiteRepo } from '../db/repo';
import { LATEST_VERSION } from '../db/migrations';
import type { Entity } from '../schema/types';
import { BackupError, decryptBackup, dumpTables, encryptBackup, isBackupFile, loadTables, type BackupContent } from './backup';

const FAST = 100_000; // lowest iteration count a backup may carry; keeps the tests quick

const content = (over: Partial<BackupContent> = {}): BackupContent => ({
  created_at: '2026-12-05T10:00:00.000Z',
  schema_version: LATEST_VERSION,
  site: { name: 'Shop', url: 'https://shop.example', username: 'amina' },
  tables: { records: [{ uuid: 'u1', data_json: '{"title":"আমিনা"}' }] },
  ...over,
});

const reject = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as BackupError;
  }
  throw new Error('expected a rejection');
};

describe('backup encryption', () => {
  it('round-trips with the right password, Bengali included', async () => {
    const bytes = await encryptBackup(content(), 'correct horse ১২৩', FAST);
    expect(isBackupFile(bytes)).toBe(true);
    expect(new TextDecoder().decode(bytes)).not.toContain('আমিনা');
    expect(await decryptBackup(bytes, 'correct horse ১২৩')).toEqual(content());
  });

  it('refuses a wrong password and a changed header', async () => {
    const bytes = await encryptBackup(content(), 'secret-one', FAST);
    expect((await reject(decryptBackup(bytes, 'secret-two'))).kind).toBe('password');
    const env = JSON.parse(new TextDecoder().decode(bytes));
    env.kdf.iterations = FAST + 1;
    expect((await reject(decryptBackup(new TextEncoder().encode(JSON.stringify(env)), 'secret-one'))).kind).toBe('password');
  });

  it('tells other files apart', async () => {
    const junk = new TextEncoder().encode('name,price\nwallet,1200');
    expect(isBackupFile(junk)).toBe(false);
    expect((await reject(decryptBackup(junk, 'x'))).kind).toBe('format');
  });

  it('refuses a backup from a newer app', async () => {
    const bytes = await encryptBackup(content({ schema_version: LATEST_VERSION + 1 }), 'pw-pw-pw-pw', FAST);
    expect((await reject(decryptBackup(bytes, 'pw-pw-pw-pw'))).kind).toBe('newer');
  });
});

describe('backup tables', () => {
  const books: Entity = {
    key: 'book',
    label: 'Books',
    group: 'Library',
    cursor: null,
    actions: { read: true, create: true, update: true, delete: true },
    schema: { title: { type: 'string', required: true } },
  };

  it('copies records, unsent changes, cursors and history into a fresh database', async () => {
    const a = await SiteRepo.open(await openMemoryDb('a' + Math.random(), false));
    await a.saveEntities([books]);
    await a.db.execute(`UPDATE entities SET cursor = 42`);
    await a.createRecord(books, { title: 'Dune' });
    await a.createRecord(books, { title: "O'Neil \"quoted\"" });
    await a.db.execute(`INSERT INTO sync_log (started_at, pushed) VALUES ('2026-12-01', 3)`);
    const tables = await dumpTables(a.db);
    tables.records.push({ ...tables.records[0], uuid: 'extra', unknown_column: 'ignored' });

    const b = await SiteRepo.open(await openMemoryDb('b' + Math.random(), false));
    await loadTables(b.db, tables);
    const after = await dumpTables(b.db);
    expect(after.entities).toEqual(tables.entities);
    expect(after.outbox).toEqual(tables.outbox);
    expect(after.sync_log).toEqual(tables.sync_log);
    expect(after.records).toHaveLength(3);
    expect((await b.listEntities())[0].cursor).toBe(42);
    expect(await b.pendingCount()).toBe(await a.pendingCount());
  });
});
