import type { SiteRepo } from '../db/repo';
import type { EntitySchema, LocalRecord, RecordData } from '../schema/types';

const PREFERRED = ['title', 'name', 'label', 'package_name', 'subject', 'customer_name'];

/** Human label for a record in pickers: a title-like string field, else first string, else id. */
export function recordLabel(schema: EntitySchema, data: RecordData, fallback: string): string {
  for (const k of PREFERRED) {
    const v = data[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  for (const [k, def] of Object.entries(schema)) {
    const v = data[k];
    if ((def.type === 'string' || def.type === 'text') && typeof v === 'string' && v.trim()) return v;
  }
  return fallback;
}

/** Labels of related records, so a grid can show "Amina" instead of "#101". Keys: `relationKey`. */
export type RelationNames = Map<string, string>;
export const relationKey = (target: string | undefined, ref: unknown): string => `${target}:${String(ref)}`;

export async function relationNames(repo: SiteRepo, entityKey: string): Promise<RelationNames> {
  const names: RelationNames = new Map();
  const entities = await repo.listEntities();
  const targets = new Set(Object.values(entities.find((e) => e.key === entityKey)?.schema ?? {}).flatMap((d) => (d.type === 'relation' && d.target ? [d.target] : [])));
  for (const target of targets) {
    const schema = entities.find((e) => e.key === target)?.schema;
    if (!schema) continue;
    for (const r of await repo.listRecords(target)) {
      const label = recordLabel(schema, r.data, '');
      if (!label) continue;
      names.set(relationKey(target, r.uuid), label);
      if (r.remote_id != null) names.set(relationKey(target, r.remote_id), label);
    }
  }
  return names;
}

export const recordRef = (r: LocalRecord): string | number => r.remote_id ?? r.uuid;
