import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../platform/web';
import { SiteRepo } from '../db/repo';
import type { Entity } from '../schema/types';
import { matchRecord, searchAll, searchTerms, snippet } from './search';

const books: Entity = {
  key: 'book',
  label: 'Books',
  group: 'Library',
  cursor: null,
  actions: { read: true, create: true, update: true, delete: true },
  schema: {
    title: { type: 'string', label: 'Title' },
    status: { type: 'enum', options: { publish: 'Published', draft: 'Draft' } },
    body: { type: 'html' },
    pages: { type: 'int' },
    tags: { type: 'list' },
    author: { type: 'relation', target: 'person' },
  },
};
const people: Entity = { ...books, key: 'person', label: 'People', schema: { name: { type: 'string' }, city: { type: 'string' } } };

describe('matchRecord', () => {
  it('needs every word, in any field', () => {
    const data = { title: 'Dune', body: '<p>Desert <b>planet</b></p>', pages: 412, tags: ['sci-fi'] };
    expect(matchRecord(books.schema, data, searchTerms('dune planet'))).toEqual({ field: 'title', text: 'Dune' });
    expect(matchRecord(books.schema, data, searchTerms('planet'))?.field).toBe('body');
    expect(matchRecord(books.schema, data, searchTerms('412 SCI'))?.field).toBe('pages');
    expect(matchRecord(books.schema, data, searchTerms('dune ocean'))).toBeNull();
  });
  it('searches what is shown: enum labels and text of html, not tags or relation ids', () => {
    expect(matchRecord(books.schema, { status: 'publish' }, ['published'])?.field).toBe('status');
    expect(matchRecord(books.schema, { body: '<b>x</b>' }, ['b'])).toBeNull();
    expect(matchRecord(books.schema, { author: 42 }, ['42'])).toBeNull();
  });
  it('works for Bengali', () => {
    expect(matchRecord(people.schema, { name: 'আমিনা খাতুন', city: 'ঢাকা' }, searchTerms('খাতুন ঢাকা'))?.field).toBe('name');
  });
  it('cuts long text around the word', () => {
    const long = 'a'.repeat(100) + ' needle ' + 'b'.repeat(100);
    const s = snippet(long, 'needle');
    expect(s).toContain('needle');
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true);
  });
});

describe('searchAll', () => {
  it('finds records of every entity, label matches first, deleted ones never', async () => {
    const repo = await SiteRepo.open(await openMemoryDb('s' + Math.random(), false));
    await repo.saveEntities([books, people]);
    await repo.createRecord(people, { name: 'Rahim', city: 'Dune Town' });
    await repo.createRecord(books, { title: 'Dune', pages: 412 });
    const gone = await repo.createRecord(books, { title: 'Dune Messiah' });
    await repo.createRecord(books, { title: 'Emma', body: '<p>not this</p>' });
    await repo.deleteRecords([gone]);

    const hits = await searchAll(repo, [books, people], 'dune');
    expect(hits.map((h) => h.label)).toEqual(['Dune', 'Rahim']);
    expect(hits[1].entity.key).toBe('person');
    expect(hits[1].match).toEqual({ field: 'city', text: 'Dune Town' });
    expect(await searchAll(repo, [books, people], '   ')).toEqual([]);
    expect(await searchAll(repo, [books, people], '100%')).toEqual([]);
  });
});
