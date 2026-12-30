// Translations, the catalogue YAML, URL helpers and the upload script's helpers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { parse } from 'yaml';
import { buildCatalogueIndex } from '../integrations/catalogue-index.mjs';
import { fill, tie } from '../src/i18n/fill.ts';
import { LANGS, isLang } from '../src/i18n/langs.ts';
import { bundleOfFile, fileId, r2KeyForFile, readerPath } from '../src/lib/paths.ts';
import { findStamps, stampBytes } from '../src/lib/stamp.ts';
import { secret } from '../src/server/env.ts';
import { fillPolicy, inlineScripts } from '../integrations/csp.mjs';
import { readSecrets } from '../scripts/secrets.mjs';
import { countPages, dateProblem, previewImage, previewQuestions, readable, slugify, stamp } from '../scripts/upload.mjs';

const root = join(import.meta.dirname, '..');
const strings = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(new URL(`../src/i18n/strings/${l}.json`, import.meta.url), 'utf8'))]));
const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const yamls = (dir: string) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.yaml'))
  .map((f) => [f, parse(file(`${dir}${f}`))] as [string, Record<string, any>]);
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('translations', () => {
  it('every language has every English string', () => {
    const keys = Object.keys(strings.en).filter((k) => !k.endsWith('_one'));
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

  it('headlines are marked the same way in every language', () => {
    // *word* is set in italics and _word_ under a highlighter: rich() in src/i18n.
    const marks = (text: string) => [text.split('*').length - 1, text.split('_').length - 1].map((n) => { assert.equal(n % 2, 0, text); return n > 0; });
    for (const [key, english] of Object.entries<string>(strings.en)) {
      if (!/[*_]/.test(english)) continue;
      for (const lang of LANGS) assert.deepEqual(marks(strings[lang][key]), marks(english), `${lang} ${key}`);
    }
    assert.match(strings.en['home.h1'], /_.+_/);
  });

  it('the word list for exams is complete', () => {
    // Used by pick() in src/i18n/index.ts. A gap would put one English word in the middle of a page.
    const terms: Record<string, Record<string, string>> = JSON.parse(file('src/i18n/terms.json'));
    for (const [en, words] of Object.entries(terms)) {
      assert.deepEqual(Object.keys(words).sort(), LANGS.filter((l) => l !== 'en').sort(), en);
      for (const [lang, word] of Object.entries(words)) assert.ok(word.trim() && word !== en, `${en}: ${lang}`);
    }
  });

  it('tie() keeps a number with its word', () => {
    const nb = '\u00a0';
    assert.equal(tie('SSC CGL Tier 1'), `SSC CGL Tier${nb}1`);
    assert.equal(tie('Paper 1 and Paper 2'), `Paper${nb}1 and Paper${nb}2`);
    assert.equal(tie('सीबीएसई इयत्ता 10वी'), `सीबीएसई इयत्ता${nb}10वी`);
    // "10th class": the number belongs to the word after it.
    assert.equal(tie('சிபிஎஸ்இ 10ஆம் வகுப்பு'), 'சிபிஎஸ்இ 10ஆம் வகுப்பு');
    assert.equal(tie('సీబీఎస్ఈ 10వ తరగతి'), 'సీబీఎస్ఈ 10వ తరగతి');
  });

  it('fill() replaces placeholders and leaves unknown ones', () => {
    assert.equal(fill('Buy all years · ₹{price}', { price: 100 }), 'Buy all years · ₹100');
    assert.equal(fill('{a} {b}', { a: 1 }), '1 {b}');
    assert.equal(isLang('ta'), true);
    assert.equal(isLang('fr'), false);
  });
});

describe('catalogue', () => {
  // Made-up data, so that this keeps working whatever is on sale.
  it('gives the Worker every real paper, and example papers only when asked', () => {
    const dir = mkdtempSync(join(tmpdir(), 'exampyq-'));
    try {
      mkdirSync(join(dir, 'src/data/exams'), { recursive: true });
      mkdirSync(join(dir, 'src/data/papers/ssc-cgl'), { recursive: true });
      writeFileSync(join(dir, 'src/data/exams/ssc-cgl.yaml'), 'name: { en: SSC CGL }\nparts: [tier-1]\n');
      writeFileSync(join(dir, 'src/data/papers/ssc-cgl/tier-1.yaml'), `
exam: ssc-cgl
part: tier-1
name: { en: Tier 1 }
sittings:
  - { slug: "2024-09-09", year: 2024, files: [{ type: question-paper, lang: hi }, { type: answer-key }] }
  - { slug: "2023", year: 2023, example: true, files: [{ type: question-paper }] }
`);
      writeFileSync(join(dir, 'src/data/papers/ssc-cgl/mocks.yaml'), `
exam: ssc-cgl
part: mocks
name: { en: Mock tests }
sittings:
  - { slug: mock-1, year: 2026, files: [{ type: mock-test }] }
`);
      const sorted = (o?: object) => {
        const all: Record<string, any> = buildCatalogueIndex(dir, o).bundles;
        for (const b of Object.values(all)) b.files.sort();
        return all;
      };
      const mock = 'ssc-cgl/mocks/mock-1/mock-test-en';
      const real = ['ssc-cgl/tier-1/2024-09-09/answer-key-en', 'ssc-cgl/tier-1/2024-09-09/question-paper-hi'];
      const bundle = { title: 'SSC CGL', price_paise: 10000 };
      assert.deepEqual(sorted(), { 'ssc-cgl': { ...bundle, files: [mock, ...real] } });
      assert.deepEqual(sorted({ showExamples: true }), { 'ssc-cgl': { ...bundle, files: [mock, 'ssc-cgl/tier-1/2023/question-paper-en', ...real] } });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it('every bundle has a price Razorpay takes, and files of its own', () => {
    const all = Object.entries(buildCatalogueIndex(root, { showExamples: true }).bundles as Record<string, { price_paise: number; files: string[] }>);
    assert.ok(all.length > 0);
    for (const [id, { price_paise, files }] of all) {
      assert.ok(Number.isInteger(price_paise) && price_paise >= 100, `${id}: price_paise ${price_paise} is under ₹1`);
      assert.equal(new Set(files).size, files.length, `${id}: the same file is listed twice`);
      for (const f of files) assert.equal(bundleOfFile(f), id, `${f}: not a file id the site can serve`);
    }
  });

  it('every exam is one bundle, with the file of every tier or subject it names', () => {
    const ids = yamls('src/data/exams/').map(([f, exam]) => {
      const id = f.replace(/\.yaml$/, '');
      for (const part of exam.parts) assert.ok(existsSync(join(root, 'src/data/papers', id, `${part}.yaml`)), `src/data/papers/${id}/${part}.yaml is missing`);
      return id;
    });
    assert.deepEqual(Object.keys(buildCatalogueIndex(root).bundles).sort(), ids.sort());
  });

  it('every link to a book, course or mock test leads somewhere safe', () => {
    const links: Array<{ url: string; exams: string[]; name: unknown }> = Object.values(parse(file('src/data/resources.yaml')));
    assert.ok(links.length > 20);
    for (const { url, exams } of links) {
      assert.match(url, /^https:\/\/[\w.-]+\//, url);
      for (const id of exams) assert.ok(existsSync(join(root, 'src/data/exams', `${id}.yaml`)), `${url}: no exam "${id}"`);
    }
  });

  it('no paper is in the public folder', () => {
    // public/ is on the internet for everyone. Only a syllabus may be there.
    const pdfs = readdirSync(join(root, 'public'), { recursive: true, encoding: 'utf8' }).filter((f) => f.toLowerCase().endsWith('.pdf'));
    assert.deepEqual(pdfs.filter((f) => !f.replaceAll('\\', '/').startsWith('syllabus/')), []);
  });

  it('every preview picture and syllabus PDF is in public/', () => {
    const missing = (path: string) => !existsSync(join(root, 'public', path));
    for (const [name, { sittings }] of yamls('src/data/papers/')) {
      for (const s of sittings ?? []) if (s.preview?.image) assert.ok(!missing(s.preview.image), `${name}, ${s.slug}: public/${s.preview.image} is missing`);
    }
    for (const [name, { syllabus }] of yamls('src/data/exams/')) {
      for (const path of Object.values<string>(syllabus?.files ?? {})) assert.ok(!missing(path), `${name}: public/${path} is missing`);
    }
  });
});

describe('covers', () => {
  const exams = yamls('src/data/exams/');

  it('every logo is a file in public/logos', () => {
    const bodies = Object.entries<Record<string, any>>(parse(file('src/data/bodies.yaml')));
    for (const [name, { logo }] of [...bodies, ...exams]) {
      if (logo) assert.ok(existsSync(new URL(`../public/logos/${logo}`, import.meta.url)), `${name}: public/logos/${logo} is missing`);
    }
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
    assert.equal(bundleOfFile(id), 'neet-ug');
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

  it('refuses dates that do not exist or have not come yet', () => {
    const today = '2024-06-15';
    assert.equal(dateProblem('2024-02-29', today), null);
    assert.equal(dateProblem(today, today), null);
    for (const bad of ['2023-02-29', '2024-04-31', '2024-13-01', '2024-06-16', '15-06-2024', '2024-6-1', '']) assert.ok(dateProblem(bad, today), bad);
  });

  it('refuses files a buyer could not open', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.addPage();
    assert.equal(await countPages(await pdf.save()), 2);
    await assert.rejects(countPages(Buffer.from('<html>Not found</html>')), /not a PDF/);
    await assert.rejects(countPages(Buffer.from('%PDF-1.7\ncut off')), /damaged/);
  });

  it("leaves room for the buyer's address on every page, however it is turned", async () => {
    const pdf = await PDFDocument.create();
    for (const turn of [0, 90, 180, 270]) pdf.addPage([595, 842]).setRotation(degrees(turn));
    const { bytes, at } = await stamp(await pdf.save());
    assert.deepEqual(findStamps(bytes), at);
    assert.equal(at.length, 2);
    const copy = Buffer.from(bytes);
    for (const p of at) copy.set(stampBytes({ id: 'usr_0123456789', email: 'asha@example.com' }), p);
    // Still a whole PDF, and every page shows the address.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(copy), verbosity: 0 }).promise;
    assert.equal(doc.numPages, 4);
    for (let n = 1; n <= 4; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      const text = items.map((i) => ('str' in i ? i.str : '')).join(' ');
      assert.equal(text.split('asha@example.com').length, 3, `page ${n}: at the bottom and across the page`);
    }
    await doc.loadingTask.destroy();
  });

  it('draws the first page as a picture', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]);
    const jpg = await previewImage(await pdf.save());
    assert.deepEqual([...jpg.subarray(0, 3)], [0xff, 0xd8, 0xff], 'a JPEG');
  });

  it('does not show questions typed in an old Hindi font as text', () => {
    assert.equal(readable("fuEufyf[kr esa ls dkSu lh unh dsoy Hkkjr esa cgrh gS", 'hi'), false);
    assert.equal(readable('निम्नलिखित में से कौन सी नदी केवल भारत में बहती है?', 'hi'), true);
    assert.equal(readable('Which of these is the longest river in India?', 'en'), true);
    assert.equal(readable('Which river\ue012\ue044 is the longest?', 'en'), false);
    assert.equal(readable('कौन सी नदी केवल भारत में बहती है?', 'en'), false);
  });
});

describe('secrets sent with a deploy', () => {
  const session = 'a1'.repeat(32);

  it('reads the file, and never sends a value that is not one', () => {
    const text = `\uFEFF# note\r\nSESSION_SECRET=${session}\r\nRAZORPAY_KEY_SECRET="pa$$ w#rd"\r\nRAZORPAY_WEBHOOK_SECRET=not-set\r\n`;
    assert.deepEqual(readSecrets(text, true), {
      send: { SESSION_SECRET: session, RAZORPAY_KEY_SECRET: 'pa$$ w#rd' },
      kept: ['RAZORPAY_WEBHOOK_SECRET'],
    });
    // Without payments, the first deploy still needs something for every name.
    assert.deepEqual(readSecrets(`SESSION_SECRET=${session}`, false), {
      send: { SESSION_SECRET: session, RAZORPAY_KEY_SECRET: 'not-set', RAZORPAY_WEBHOOK_SECRET: 'not-set' },
      kept: [],
    });
    assert.equal(secret('not-set'), '');
    assert.equal(secret(undefined), '');
    assert.equal(secret('real'), 'real');
  });

  it('refuses secrets that are missing, public or cut off', () => {
    for (const example of ['.secrets.example', '.dev.vars.example']) {
      assert.throws(() => readSecrets(file(example), false), /SESSION_SECRET=[0-9a-f]{64}$/, example);
    }
    assert.throws(() => readSecrets(`SESSION_SECRET=${session}\nRAZORPAY_WEBHOOK_SECRET=one#two`, true), /double quotes/);
    assert.throws(() => readSecrets(`SESSION_SECRET=${session}\nSESION=x`, true), /"SESION"/);
  });
});

describe('content security policy', () => {
  it('fingerprints the inline scripts of a page, and nothing else', () => {
    const html = `<script src="/a.js"></script><script type="module" src="/b.js"></script>
<script type="application/ld+json">{"@type":"Product"}</script><script type="application/json" id="i18n">{}</script>
<script>alert(1)</script><script type="module">alert(2)</script><script>alert(1)</script>`;
    assert.deepEqual([...inlineScripts(html)], [
      "'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='",
      `'sha256-${createHash('sha256').update('alert(2)').digest('base64')}'`,
    ]);
  });

  it('puts them into the policy in public/_headers', () => {
    const policy = (headers: string) => headers.split('\n').find((line) => line.startsWith('  Content-Security-Policy:')) ?? '';
    const done = policy(fillPolicy(file('public/_headers'), ["'sha256-one='", "'sha256-two='"]));
    assert.match(done, /; script-src 'self' [^;{]*'sha256-one=' 'sha256-two=' https:/);
    assert.doesNotMatch(done, /\{|script-src [^;]*'unsafe-(inline|eval)'/);
    assert.throws(() => fillPolicy("# {inline-scripts}\n/*\n  Content-Security-Policy: script-src 'self'", []), /has no \{inline-scripts\}/);
    assert.throws(() => fillPolicy(file('public/_headers'), Array(40).fill(`'sha256-${'a'.repeat(44)}'`)), /longer than 2000/);
  });
});
