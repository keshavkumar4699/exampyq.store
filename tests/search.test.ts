import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editDistance, normalize, queryTokens, search, type IndexEntry, type SearchIndex } from '../src/lib/search.ts';

const entries: IndexEntry[] = [
  { k: 'exam', id: 'ssc-cgl', n: { en: 'SSC CGL', hi: 'एसएससी सीजीएल' }, a: ['cgl', 'combined graduate level', 'सीजीएल'], p: 96, u: '/ssc-cgl/', y: [2022, 2024], c: 3 },
  { k: 'exam', id: 'ssc-chsl', n: { en: 'SSC CHSL' }, a: ['chsl'], p: 88, u: '/ssc-chsl/' },
  { k: 'exam', id: 'jee-main', n: { en: 'JEE Main' }, a: ['jee mains'], p: 98, u: '/jee-main/' },
  { k: 'exam', id: 'cbse-12', n: { en: 'CBSE Class 12' }, a: ['cbse 12', '12th board'], p: 95, u: '/cbse-12/' },
  { k: 'bundle', id: 'ssc-cgl/tier-1', n: { en: 'SSC CGL Tier 1' }, p: 96, u: '/ssc-cgl/tier-1/', y: [2022, 2024], c: 3, l: true, e: 'ssc-cgl' },
  { k: 'paper', id: 'ssc-cgl/tier-1/2023-07-14-shift-1', n: { en: 'SSC CGL Tier 1 2023 Shift 1' }, p: 96, u: '/ssc-cgl/tier-1/2023-07-14-shift-1/', y: [2023, 2023], l: true, e: 'ssc-cgl' },
  { k: 'paper', id: 'ssc-cgl/tier-1/2024-09-09-shift-1', n: { en: 'SSC CGL Tier 1 2024 Shift 1' }, p: 96, u: '/ssc-cgl/tier-1/2024-09-09-shift-1/', y: [2024, 2024], l: true, e: 'ssc-cgl' },
];
const index: SearchIndex = { v: 1, entries };
const ids = (q: string) => search(index, q).map((h) => h.entry.id);

describe('search', () => {
  it('normalizes case, punctuation and quotes', () => {
    assert.equal(normalize('  SSC-CGL’s  Tier-1! '), 'ssc cgls tier 1');
    assert.deepEqual(queryTokens('ssc cgl previous year question paper pdf'), ['ssc', 'cgl']);
  });

  it('puts the exam first for a plain exam name', () => {
    assert.equal(ids('ssc cgl')[0], 'ssc-cgl');
  });

  it('forgives a typo and joined words', () => {
    assert.equal(ids('jee mian')[0], 'jee-main');
    assert.equal(ids('jeemain')[0], 'jee-main');
    assert.equal(editDistance('mian', 'main'), 1);
  });

  it('a year narrows papers to that year', () => {
    const hits = ids('ssc cgl 2023');
    assert.ok(hits.includes('ssc-cgl/tier-1/2023-07-14-shift-1'));
    assert.ok(!hits.includes('ssc-cgl/tier-1/2024-09-09-shift-1'));
  });

  it('finds Hindi names and aliases', () => {
    assert.equal(ids('सीजीएल')[0], 'ssc-cgl');
    assert.equal(ids('12th board')[0], 'cbse-12');
  });

  it('returns nothing for an empty or noise-only query', () => {
    assert.deepEqual(ids(''), []);
    assert.deepEqual(ids('previous year papers'), []);
    assert.deepEqual(ids('zzzz qqqq'), []);
  });
});

describe('editDistance', () => {
  it('counts insertions, deletions, changes and swaps as one edit each', () => {
    assert.equal(editDistance('main', 'main'), 0);
    assert.equal(editDistance('mian', 'main'), 1);
    assert.equal(editDistance('neet', 'net'), 1);
    assert.equal(editDistance('upsc', 'upsx'), 1);
    assert.equal(editDistance('gate', 'jee', 1), 2);
  });
});
