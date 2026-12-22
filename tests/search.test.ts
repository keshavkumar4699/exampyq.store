import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editDistance, normalize, queryTokens, search, tokenize, type IndexEntry, type SearchIndex } from '../src/lib/search.ts';

const paper = (slug: string, name: string, year: number): IndexEntry => ({
  k: 'paper', id: `ssc-cgl/tier-1/${slug}`, n: { en: name }, p: 91, u: `/ssc-cgl/tier-1/${slug}/`, y: [year, year], e: 'ssc-cgl',
});
const entries: IndexEntry[] = [
  { k: 'exam', id: 'ssc-cgl', n: { en: 'SSC CGL' }, a: ['cgl', 'combined graduate level', 'एसएससी सीजीएल', 'এসএসসি সিজিএল', 'എസ്എസ്സി സിജിഎൽ'], p: 96, u: '/ssc-cgl/', y: [2022, 2024], c: 3 },
  { k: 'exam', id: 'ssc-chsl', n: { en: 'SSC CHSL' }, a: ['chsl'], p: 88, u: '/ssc-chsl/' },
  { k: 'exam', id: 'jee-main', n: { en: 'JEE Main' }, a: ['jee mains'], p: 98, u: '/jee-main/' },
  { k: 'exam', id: 'neet-ug', n: { en: 'NEET UG' }, a: ['neet', 'নিট', 'நீட்'], p: 99, u: '/neet-ug/' },
  { k: 'exam', id: 'cbse-12', n: { en: 'CBSE Class 12', hi: 'सीबीएसई कक्षा 12', kn: 'ಸಿಬಿಎಸ್ಇ 12ನೇ ತರಗತಿ' }, a: ['cbse 12', '12th board'], p: 95, u: '/cbse-12/' },
  { k: 'bundle', id: 'ssc-cgl/tier-1', n: { en: 'SSC CGL Tier 1' }, p: 95, u: '/ssc-cgl/tier-1/', y: [2022, 2024], c: 3, l: true, e: 'ssc-cgl' },
  { k: 'bundle', id: 'ssc-cgl/tier-2', n: { en: 'SSC CGL Tier 2' }, p: 95, u: '/ssc-cgl/tier-2/', l: false, e: 'ssc-cgl' },
  { k: 'bundle', id: 'cbse-12/physics', n: { en: 'CBSE Class 12 Physics', hi: 'सीबीएसई कक्षा 12 भौतिकी' }, p: 94, u: '/cbse-12/physics/', l: false, e: 'cbse-12' },
  { k: 'bundle', id: 'cbse-12/hindi', n: { en: 'CBSE Class 12 Hindi' }, p: 94, u: '/cbse-12/hindi/', l: false, e: 'cbse-12' },
  { k: 'bundle', id: 'neet-ug/question-papers', n: { en: 'NEET UG All papers' }, w: ['biology', 'physics'], p: 98, u: '/neet-ug/question-papers/', l: false, e: 'neet-ug' },
  { k: 'bundle', id: 'jee-main/paper-1', n: { en: 'JEE Main Paper 1' }, p: 97, u: '/jee-main/paper-1/', l: false, e: 'jee-main' },
  { k: 'bundle', id: 'jee-main/paper-2', n: { en: 'JEE Main Paper 2' }, p: 97, u: '/jee-main/paper-2/', l: false, e: 'jee-main' },
  paper('2023-07-14-shift-1', 'SSC CGL 2023 Tier 1 Shift 1', 2023),
  paper('2024-09-09-shift-1', 'SSC CGL 2024 Tier 1 Shift 1', 2024),
  paper('2024-09-09-shift-2', 'SSC CGL 2024 Tier 1 Shift 2', 2024),
];
const index: SearchIndex = { v: 2, entries };
const find = (q: string) => {
  const { hits, ...rest } = search(index, q);
  return { ids: hits.map((h) => h.entry.id), ...rest };
};
const top = (q: string) => find(q).ids[0];
/** Every word matched, and this came first. */
const exactly = (q: string, id: string) => {
  const r = find(q);
  assert.equal(r.ids[0], id, q);
  assert.equal(r.exact, true, q);
};

describe('search', () => {
  it('normalizes case, punctuation, digits and spelling variants', () => {
    assert.equal(normalize('  SSC-CGL’s  Tier-1! '), 'ssc cgls tier 1');
    assert.equal(normalize('कक्षा १२'), 'कक्षा 12');
    assert.equal(normalize('ক্লাস ১০'), 'ক্লাস 10');
    assert.equal(normalize('अंग्रेज़ी'), normalize('अंग्रेजी'));
    assert.equal(normalize('ಎಸ್‌ಎಸ್‌ಸಿ'), normalize('ಎಸ್ಎಸ್ಸಿ'));
    assert.deepEqual(tokenize('10th 12वीं 12ನೇ 1st 2a'), ['10', '12', '12', '1', '2a']);
  });

  it('leaves out words that name no exam', () => {
    assert.deepEqual(queryTokens('ssc cgl previous year question paper pdf'), ['ssc', 'cgl']);
    assert.deepEqual(queryTokens('ssc cgl last 10 years papers'), ['ssc', 'cgl']);
    assert.deepEqual(queryTokens('jee main paper 2'), ['jee', 'main', 'paper', '2']);
    assert.deepEqual(queryTokens('नीट पिछले साल के प्रश्न पत्र'), ['नीट']);
    assert.deepEqual(queryTokens('நீட் முந்தைய ஆண்டு வினாத்தாள்'), ['நீட்']);
  });

  it('puts the exam first for a plain exam name', () => {
    exactly('ssc cgl', 'ssc-cgl');
  });

  it('forgives a typo and joined words', () => {
    for (const q of ['jee mian', 'jeemain', 'jeemian']) exactly(q, 'jee-main');
    for (const q of ['ssccgl', 'sscgl']) exactly(q, 'ssc-cgl');
    exactly('cbse12', 'cbse-12');
    assert.equal(top('ssccgl2023'), 'ssc-cgl/tier-1/2023-07-14-shift-1');
  });

  it('a year narrows papers to that year, and two years are a range', () => {
    const { ids } = find('ssc cgl 2023');
    assert.ok(ids.includes('ssc-cgl/tier-1/2023-07-14-shift-1'));
    assert.ok(!ids.includes('ssc-cgl/tier-1/2024-09-09-shift-1'));
    assert.equal(find('ssc cgl 2023 to 2024').ids.filter((id) => id.includes('shift')).length, 3);
  });

  it('a number belongs to the word before it', () => {
    const tier2 = find('ssc cgl tier 2');
    assert.deepEqual(tier2.ids, ['ssc-cgl/tier-2', 'ssc-cgl'], 'no Tier 1 papers, not even Shift 2');
    assert.equal(top('jee main paper 2'), 'jee-main/paper-2');
    const shift2 = find('ssc cgl 2024 shift 2').ids;
    assert.equal(shift2[0], 'ssc-cgl/tier-1/2024-09-09-shift-2');
    assert.ok(!shift2.includes('ssc-cgl/tier-1/2024-09-09-shift-1'));
  });

  it('shows the bundle and exam a paper belongs to', () => {
    assert.deepEqual(find('ssc cgl 2023 shift 1').ids, ['ssc-cgl/tier-1/2023-07-14-shift-1', 'ssc-cgl/tier-1', 'ssc-cgl']);
  });

  it('finds names and aliases in Indian languages', () => {
    exactly('सीजीएल', 'ssc-cgl');
    exactly('এসএসসি সিজিএল বিগত বছরের প্রশ্নপত্র', 'ssc-cgl');
    exactly('എസ്എസ്‌സി സിജിഎൽ', 'ssc-cgl');
    exactly('நீட் முந்தைய ஆண்டு வினாத்தாள்', 'neet-ug');
    exactly('12वीं भौतिकी', 'cbse-12/physics');
    exactly('12th board', 'cbse-12');
  });

  it('a language is a wish, unless it is a subject', () => {
    exactly('ssc cgl question paper in hindi', 'ssc-cgl');
    exactly('cbse class 12 hindi', 'cbse-12/hindi');
  });

  it('finds an exam by a subject inside it', () => {
    exactly('neet biology', 'neet-ug/question-papers');
    assert.equal(top('physics class 12'), 'cbse-12/physics');
  });

  it('notices a search for the syllabus', () => {
    assert.deepEqual([find('ssc cgl syllabus').syllabus, top('ssc cgl syllabus')], [true, 'ssc-cgl']);
    assert.equal(find('नीट सिलेबस').syllabus, true);
    assert.equal(find('ssc cgl').syllabus, false);
  });

  it('offers the closest matches, and says that they are not exact', () => {
    const gd = find('ssc gd constable');
    assert.equal(gd.exact, false);
    assert.deepEqual(gd.ids.slice(0, 1), ['ssc-cgl']);
    assert.ok(gd.ids.includes('ssc-chsl'));
    assert.ok(!gd.ids.some((id) => id.includes('shift')), 'no single papers');
    assert.equal(find('ssc cgl 1999').exact, false);
    const maths = find('ssc cgl 2024 shift 1 maths');
    assert.deepEqual([maths.exact, maths.ids[0]], [false, 'ssc-cgl/tier-1/2024-09-09-shift-1']);
  });

  it('finds nothing when no real word matches', () => {
    for (const q of ['', '?', 'zzzz qqqq', 'bihar police', 'ctet', 'up police']) assert.deepEqual(find(q).ids, [], q);
  });

  it('shows every exam when only filler is typed', () => {
    assert.deepEqual(find('previous year papers').ids, ['neet-ug', 'jee-main', 'ssc-cgl', 'cbse-12', 'ssc-chsl']);
  });

  it('stays fast with thousands of papers', () => {
    const many = Array.from({ length: 5_000 }, (_, i) => paper(`p-${i}`, `SSC CGL ${2000 + (i % 25)} Tier 1 Shift ${i % 9}`, 2000 + (i % 25)));
    const big: SearchIndex = { v: 2, entries: [...entries, ...many] };
    search(big, 'warm up');
    const start = performance.now();
    for (const q of ['s', 'ss', 'ssc', 'ssc cgl', 'ssc cgl 2015', 'graduate levle', 'qwertyuiop']) search(big, q);
    const each = (performance.now() - start) / 7;
    assert.ok(each < 100, `${each.toFixed(0)} ms per search`);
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
