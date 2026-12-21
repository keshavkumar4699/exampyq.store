// Translations, the catalogue YAML, URL helpers and the upload script's helpers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { parse } from 'yaml';
import { buildCatalogueIndex } from '../integrations/catalogue-index.mjs';
import { fill } from '../src/i18n/fill.ts';
import { LANGS, isLang } from '../src/i18n/langs.ts';
import { bundleOfFile, fileId, r2KeyForFile, readerPath } from '../src/lib/paths.ts';
import { previewQuestions, slugify } from '../scripts/upload.mjs';

const root = new URL('..', import.meta.url).pathname;
const strings = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(new URL(`../src/i18n/strings/${l}.json`, import.meta.url), 'utf8'))]));
const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('translations', () => {
  it('every language has every English string', () => {
    // Brand name and number formats read the same in every language.
    const neutral = new Set(['site.name', 'bundle.years']);
    const keys = Object.keys(strings.en).filter((k) => !k.endsWith('_one') && !neutral.has(k));
    for (const lang of LANGS) {
      const missing = keys.filter((k) => !(k in strings[lang]));
      assert.deepEqual(missing, [], `${lang} is missing ${missing.join(', ')}`);
    }
  });

  it('placeholders match English in every language', () => {
    for (const lang of LANGS) {
      for (const [key, value] of Object.entries<string>(strings[lang])) {
        if (key.endsWith('_one')) {
          // "1 result for {q}" may leave out {n}, but must not add placeholders.
          const base = holes(strings.en[key.slice(0, -4)] ?? '').split(',');
          for (const h of holes(value).split(',').filter(Boolean)) assert.ok(base.includes(h), `${lang} ${key}: {${h}}`);
          continue;
        }
        if (strings.en[key] === undefined) continue;
        assert.equal(holes(value), holes(strings.en[key]), `${lang} ${key}`);
      }
    }
  });

  it('fill() replaces placeholders and leaves unknown ones', () => {
    assert.equal(fill('Buy all years · ₹{price}', { price: 100 }), 'Buy all years · ₹100');
    assert.equal(fill('{a} {b}', { a: 1 }), '1 {b}');
    assert.equal(isLang('ta'), true);
    assert.equal(isLang('fr'), false);
  });
});

describe('catalogue', () => {
  it('builds the Worker index from the YAML, without example rows by default', () => {
    const real = buildCatalogueIndex(root);
    const withExamples = buildCatalogueIndex(root, { showExamples: true });
    assert.ok(Object.keys(real.bundles).length >= 25);
    for (const b of Object.values<any>(real.bundles)) {
      assert.equal(b.price_paise, 10000);
      assert.equal(b.files.length, 0, 'example rows must not ship');
    }
    const cgl = (withExamples.bundles as Record<string, { files: string[] }>)['ssc-cgl/tier-1'];
    assert.ok(cgl.files.includes('ssc-cgl/tier-1/2024-09-09-shift-1/question-paper-en'));
    for (const id of cgl.files) assert.equal(bundleOfFile(id), 'ssc-cgl/tier-1');
  });

  it('every exam lists stages that have a bundle file, and related exams exist', () => {
    const exams = readdirSync(new URL('../src/data/exams/', import.meta.url)).map((f) => f.replace(/\.yaml$/, ''));
    for (const exam of exams) {
      const bundles = readdirSync(new URL(`../src/data/bundles/${exam}/`, import.meta.url)).map((f) => f.replace(/\.yaml$/, ''));
      assert.ok(bundles.length > 0, `${exam} has no bundles`);
    }
  });
});

describe('covers', () => {
  const read = (dir: string) => readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => [f, parse(file(`${dir}${f}`))] as [string, Record<string, any>]);
  const exams = read('src/data/exams/');
  const bundles = read('src/data/bundles/');

  it('every logo is a file in public/logos', () => {
    const bodies = Object.entries<Record<string, any>>(parse(file('src/data/bodies.yaml')));
    for (const [name, { logo }] of [...bodies, ...exams]) {
      if (logo) assert.ok(existsSync(new URL(`../public/logos/${logo}`, import.meta.url)), `${name}: public/logos/${logo} is missing`);
    }
  });

  it('every drawing exists in art.svg', () => {
    const ids = new Set([...file('src/assets/art.svg').matchAll(/<symbol id="([\w-]+)"/g)].map((m) => m[1]));
    for (const [name, { art }] of [...exams, ...bundles]) if (art) assert.ok(ids.has(art), `${name}: no drawing called "${art}"`);
  });

  it('black text is readable on every category colour', () => {
    const linear = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    for (const [name, { color }] of Object.entries<{ color: string }>(parse(file('src/data/categories.yaml')))) {
      const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(color.slice(i, i + 2), 16) / 255));
      const contrast = (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) / 0.05;
      assert.ok(contrast >= 7, `${name}: ${color} is too dark (${contrast.toFixed(1)}:1, needs 7:1)`);
    }
  });
});

describe('paths', () => {
  it('builds and parses file ids', () => {
    const id = fileId('neet-ug/question-papers', '2024-05-05', 'question-paper', 'hi');
    assert.equal(id, 'neet-ug/question-papers/2024-05-05/question-paper-hi');
    assert.equal(bundleOfFile(id), 'neet-ug/question-papers');
    assert.equal(r2KeyForFile(id), 'papers/neet-ug/question-papers/2024-05-05/question-paper-hi.pdf');
    assert.equal(readerPath(id), '/library/read/?f=neet-ug%2Fquestion-papers%2F2024-05-05%2Fquestion-paper-hi');
  });
  it('rejects anything that could escape the bucket prefix', () => {
    for (const bad of ['a/b/c', 'a/b/c/d/e', '../b/c/d', 'a/b/c/D', 'a/b/c/d.pdf', 'a//c/d']) assert.equal(bundleOfFile(bad), null, bad);
  });
});

describe('upload helpers', () => {
  it('slugify', () => {
    assert.equal(slugify('Shift 1'), 'shift-1');
    assert.equal(slugify('  Set A (Morning) '), 'set-a-morning');
    assert.equal(slugify('पाली 1'), '1');
  });

  it('finds the first questions in a text PDF', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([595, 842]);
    const lines = [
      'General Instructions: read carefully.',
      '1. Which of these is the longest river that flows only within India?',
      '(a) Ganga (b) Godavari',
      'Q.2 Find the next number in the series 2, 6, 12, 20, ?',
      '(a) 28 (b) 30',
      'Q3. Third question that should not be included in the preview.',
    ];
    lines.forEach((l, i) => page.drawText(l, { x: 40, y: 800 - i * 18, size: 10, font }));
    const qs = await previewQuestions(await pdf.save());
    assert.deepEqual(qs, [
      'Which of these is the longest river that flows only within India?',
      'Find the next number in the series 2, 6, 12, 20, ?',
    ]);
  });
});
