import { describe, expect, it } from 'vitest';
import { SiteRepo } from '../db/repo';
import { openMemoryDb } from '../platform/web';
import { SyncEngine } from '../sync/engine';
import { resolveConflict, undoSyncBatch } from '../sync/resolve';
import { relationKey, relationNames } from '../lib/recordLabel';
import { DEMO_ORDERS, DemoServer, seedDemoShop } from './demo';

async function shop() {
  const repo = await SiteRepo.open(await openMemoryDb('demo' + Math.random(), false));
  await seedDemoShop(repo, 'en');
  // a new server object every time: its state must come from the database, as after a restart
  const sync = async () => new SyncEngine({ siteId: 'd' + Math.random(), repo, api: await DemoServer.open(repo.db) }).run({ confirm: async () => true });
  return { repo, sync };
}

describe('sample shop', () => {
  it('starts with data, two waiting edits and no conflict', async () => {
    const { repo } = await shop();
    expect(await repo.countByEntity()).toMatchObject({ demo_customers: 12, demo_products: 8, [DEMO_ORDERS]: 36 });
    expect(await repo.pendingCount()).toBe(2);
    expect(await repo.conflictCount()).toBe(0);
  });

  it('first sync sends one edit and shows one conflict, which can be resolved', async () => {
    const { repo, sync } = await shop();
    expect(await sync()).toMatchObject({ pushed: 1, conflicts: 1, errors: 0 });
    const [c] = await repo.listConflicts();
    expect([c.data.quantity, c.server?.data?.quantity]).toEqual([5, 2]);
    const orders = (await repo.listEntities()).find((e) => e.key === DEMO_ORDERS)!;
    await resolveConflict(repo, orders, c.uuid, 'mine');
    expect(await sync()).toMatchObject({ pushed: 1, conflicts: 0, errors: 0 });
    expect(await repo.pendingCount()).toBe(0);
  });

  it('grids can show the names of related records', async () => {
    const { repo } = await shop();
    const names = await relationNames(repo, DEMO_ORDERS);
    const [o] = await repo.listRecords(DEMO_ORDERS);
    expect(names.get(relationKey('demo_customers', o.data.customer))).toBe('Amina Rahman');
  });

  it('new records and undo work', async () => {
    const { repo, sync } = await shop();
    await sync();
    const customers = (await repo.listEntities()).find((e) => e.key === 'demo_customers')!;
    const uuid = await repo.createRecord(customers, { name: 'New person' });
    await sync();
    expect((await repo.getRecord(uuid))?.status).toBe('synced');
    const [last] = await repo.listSyncLog();
    await undoSyncBatch(repo, await DemoServer.open(repo.db), last);
    await sync();
    expect(await repo.getRecord(uuid)).toBeNull();
  });
});
