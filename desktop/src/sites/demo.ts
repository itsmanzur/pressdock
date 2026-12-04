import { newId, type SiteRepo } from '../db/repo';
import type { SqlDb } from '../platform/types';
import type { Entity, RecordData } from '../schema/types';
import { SyncEngine } from '../sync/engine';
import { MockConnector } from '../sync/mockConnector';
import type { PushOp, PushResponse, SiteApi } from '../sync/types';
import type { Lang } from '../i18n';
import { openRepo, saveSite, type Site } from './siteStore';

/**
 * The sample shop: a site without a server. `DemoServer` plays the Connector inside the app and keeps its state
 * in the demo site's own database, so editing, syncing, conflicts and undo all work and nothing leaves the device.
 */
export const DEMO_ORDERS = 'demo_orders';

const actions = { read: true, create: true, update: true, delete: true };

function demoEntities(lang: Lang): Entity[] {
  const L = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  const entity = (key: string, label: string, schema: Entity['schema']): Entity => ({ key, label, group: L('Sample shop', 'নমুনা দোকান'), actions, schema, cursor: null });
  return [
    entity('demo_customers', L('Customers', 'ক্রেতা'), {
      name: { type: 'string', label: L('Name', 'নাম'), required: true },
      phone: { type: 'string', label: L('Phone', 'ফোন') },
      city: { type: 'string', label: L('City', 'শহর') },
      regular: { type: 'bool', label: L('Regular', 'নিয়মিত') },
      note: { type: 'text', label: L('Note', 'নোট') },
    }),
    entity(DEMO_ORDERS, L('Orders', 'অর্ডার'), {
      order_no: { type: 'string', label: L('Order no.', 'অর্ডার নং'), required: true },
      customer: { type: 'relation', target: 'demo_customers', label: L('Customer', 'ক্রেতা'), required: true },
      product: { type: 'relation', target: 'demo_products', label: L('Product', 'পণ্য') },
      quantity: { type: 'int', label: L('Quantity', 'পরিমাণ') },
      status: {
        type: 'enum',
        label: L('Status', 'অবস্থা'),
        options: { new: L('New', 'নতুন'), packed: L('Packed', 'প্যাক করা'), delivered: L('Delivered', 'পৌঁছেছে'), cancelled: L('Cancelled', 'বাতিল') },
      },
      order_date: { type: 'date', label: L('Order date', 'অর্ডারের তারিখ') },
      paid: { type: 'bool', label: L('Paid', 'পরিশোধিত') },
      note: { type: 'text', label: L('Note', 'নোট') },
    }),
    entity('demo_products', L('Products', 'পণ্য'), {
      name: { type: 'string', label: L('Name', 'নাম'), required: true },
      price: { type: 'int', label: L('Price', 'দাম') },
      stock: { type: 'int', label: L('In stock', 'মজুত') },
      description: { type: 'html', label: L('Description', 'বিবরণ') },
    }),
  ];
}

const PEOPLE: [string, string][] = [
  ['Amina Rahman', 'আমিনা রহমান'], ['Daniel Costa', 'ড্যানিয়েল কস্তা'], ['Farhan Kabir', 'ফারহান কবির'], ['Grace Miller', 'গ্রেস মিলার'],
  ['Hasan Mahmud', 'হাসান মাহমুদ'], ['Jui Das', 'জুঁই দাস'], ['Kamal Uddin', 'কামাল উদ্দিন'], ['Liam Walker', 'লিয়াম ওয়াকার'],
  ['Mitu Akter', 'মিতু আক্তার'], ['Nadia Islam', 'নাদিয়া ইসলাম'], ['Omar Faruk', 'ওমর ফারুক'], ['Priya Sen', 'প্রিয়া সেন'],
];
const CITIES: [string, string][] = [['Dhaka', 'ঢাকা'], ['Chattogram', 'চট্টগ্রাম'], ['Sylhet', 'সিলেট'], ['Khulna', 'খুলনা']];
const PRODUCTS: [string, string, number][] = [
  ['Cotton shirt', 'সুতি শার্ট', 950], ['Leather wallet', 'চামড়ার মানিব্যাগ', 1200], ['Table lamp', 'টেবিল ল্যাম্প', 1450], ['Clay mug', 'মাটির মগ', 280],
  ['Jute bag', 'পাটের ব্যাগ', 420], ['Notebook', 'নোটবুক', 150], ['Honey 500 g', 'মধু ৫০০ গ্রাম', 650], ['Wall clock', 'দেয়াল ঘড়ি', 1100],
];

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

/** The connector's state in one row; written after every change. */
const TABLE = 'demo_server';

export class DemoServer extends MockConnector implements SiteApi {
  private constructor(private readonly db: SqlDb) {
    super({
      demo_customers: { required: ['name'], relations: [] },
      [DEMO_ORDERS]: { required: ['order_no', 'customer'], relations: ['customer', 'product'], unique: 'order_no' },
      demo_products: { required: ['name'], relations: [] },
    });
  }

  static async open(db: SqlDb): Promise<DemoServer> {
    const s = new DemoServer(db);
    await db.execute(`CREATE TABLE IF NOT EXISTS ${TABLE} (id INTEGER PRIMARY KEY, json TEXT NOT NULL)`);
    const [row] = await db.select<{ json: string }>(`SELECT json FROM ${TABLE}`);
    if (row) s.restore(row.json);
    return s;
  }

  async save(): Promise<void> {
    await this.db.execute(`INSERT INTO ${TABLE} (id, json) VALUES (1, $1) ON CONFLICT(id) DO UPDATE SET json = excluded.json`, [this.dump()]);
  }

  async push(batchId: string, ops: PushOp[]): Promise<PushResponse> {
    const r = await super.push(batchId, ops);
    await this.save();
    return r;
  }

  async undo(batchId: string): Promise<{ restored: number; errors: unknown[] }> {
    const r = await super.undo(batchId);
    await this.save();
    return r;
  }

  /** null: the data types never change, so the ones saved with the site stay. */
  async entities(): Promise<null> {
    return null;
  }

  async confirmErased(): Promise<void> {}
}

/**
 * Fill an empty repo with the sample shop. It starts with two edits waiting to sync; one of those orders was also
 * changed "on the site", so the first sync shows a normal change and a conflict.
 */
export async function seedDemoShop(repo: SiteRepo, lang: Lang): Promise<void> {
  const n = lang === 'bn' ? 1 : 0;
  const server = await DemoServer.open(repo.db);
  const entities = demoEntities(lang);
  const customers = PEOPLE.map((p, i) =>
    server.seed('demo_customers', { name: p[n], phone: `01700-000${String(101 + i * 7)}`, city: CITIES[i % CITIES.length][n], regular: i % 3 === 0, note: '' }),
  );
  const products = PRODUCTS.map((p, i) => server.seed('demo_products', { name: p[n], price: p[2], stock: (i * 17 + 6) % 60, description: '' }));
  // newest first, so the two waiting edits are on the first screen
  const orders = Array.from({ length: 36 }, (_, i) => {
    const ago = i + 1;
    const data: RecordData = {
      order_no: String(1036 - i),
      customer: customers[(i * 5) % customers.length].remote_id,
      product: products[(i * 3) % products.length].remote_id,
      quantity: (i % 4) + 1,
      status: i % 11 === 7 ? 'cancelled' : ago > 8 ? 'delivered' : ago > 4 ? 'packed' : 'new',
      order_date: day(ago),
      paid: ago > 6 && i % 11 !== 7,
      note: '',
    };
    return server.seed(DEMO_ORDERS, data);
  });
  await server.save();

  await repo.saveEntities(entities);
  const first = await new SyncEngine({ siteId: newId(), repo, api: server }).run();
  if (first.aborted) throw new Error(first.message ?? first.aborted);

  const order = entities.find((e) => e.key === DEMO_ORDERS)!;
  const [a, b] = orders;
  await repo.updateRecord(order, a.uuid, { status: 'packed' });
  await repo.updateRecord(order, b.uuid, { quantity: 5 });
  server.adminEdit(b.remote_id, { quantity: 2, paid: true });
  await server.save();
}

/** Add the sample shop to this device; returns its site. */
export async function createDemoSite(lang: Lang): Promise<Site> {
  // a new id each time: the database of a removed site is closed and must not be reused
  const id = `demo-${newId()}`;
  await seedDemoShop(await openRepo(id), lang);
  const now = new Date().toISOString();
  const site: Site = { id, demo: true, name: lang === 'bn' ? 'নমুনা দোকান' : 'Sample shop', url: '', username: '', createdAt: now, lastConnectedAt: now };
  await saveSite(site);
  return site;
}
