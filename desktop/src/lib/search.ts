import type { SiteRepo } from '../db/repo';
import { enumOptions, type Entity, type EntitySchema, type FieldDef, type LocalRecord, type RecordData } from '../schema/types';
import { htmlToText } from './html';
import { recordLabel } from './recordLabel';

/** Lower-case words of a query; every one must match. */
export const searchTerms = (q: string): string[] => q.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);

/** What a person sees in a field, as text; '' for fields that are not searched (relations, media, objects). */
export function fieldText(def: FieldDef, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  switch (def.type) {
    case 'string':
    case 'text':
    case 'date':
    case 'datetime':
    case 'int':
    case 'float':
      return String(v);
    case 'html':
      return htmlToText(String(v));
    case 'enum':
      return enumOptions(def).find((o) => o.value === String(v))?.label ?? String(v);
    case 'list':
      return Array.isArray(v) ? v.join(', ') : '';
    default:
      return '';
  }
}

/** A short piece of `text` around the first place `term` occurs. */
export function snippet(text: string, term: string, width = 80): string {
  if (text.length <= width) return text;
  const at = Math.max(0, text.toLocaleLowerCase().indexOf(term));
  const start = Math.max(0, at - 20);
  return (start > 0 ? '…' : '') + text.slice(start, start + width).trim() + (start + width < text.length ? '…' : '');
}

export interface SearchMatch {
  field: string;
  text: string;
}

/** Every term must occur in some field of the record. Returns the field holding the first term. */
export function matchRecord(schema: EntitySchema, data: RecordData, terms: string[]): SearchMatch | null {
  if (terms.length === 0) return null;
  const texts = Object.entries(schema)
    .map(([key, def]) => ({ key, text: fieldText(def, data[key]) }))
    .filter((f) => f.text)
    .map((f) => ({ ...f, low: f.text.toLocaleLowerCase() }));
  for (const term of terms) if (!texts.some((f) => f.low.includes(term))) return null;
  const hit = texts.find((f) => f.low.includes(terms[0]))!;
  return { field: hit.key, text: snippet(hit.text, terms[0]) };
}

export interface SearchHit {
  record: LocalRecord;
  entity: Entity;
  label: string;
  match: SearchMatch;
}

/** Search all records of the site. Records whose label matches come first, then the most recently changed. */
export async function searchAll(repo: SiteRepo, entities: Entity[], q: string, limit = 30): Promise<SearchHit[]> {
  const terms = searchTerms(q);
  if (terms.length === 0) return [];
  const byKey = new Map(entities.map((e) => [e.key, e]));
  // The longest word narrows the candidates in SQL; the rest is checked against what each field shows.
  const longest = [...terms].sort((a, b) => b.length - a.length)[0];
  const hits: SearchHit[] = [];
  for (const record of await repo.searchAllRecords(longest, 500)) {
    const entity = byKey.get(record.entity);
    if (!entity) continue;
    const match = matchRecord(entity.schema, record.data, terms);
    if (!match) continue;
    const label = recordLabel(entity.schema, record.data, `#${record.remote_id ?? record.uuid.slice(0, 8)}`);
    hits.push({ record, entity, label, match });
  }
  const inLabel = (h: SearchHit) => terms.every((t) => h.label.toLocaleLowerCase().includes(t));
  return hits.sort((a, b) => Number(inLabel(b)) - Number(inLabel(a))).slice(0, limit);
}
