#!/usr/bin/env node
// Add a file to an exam's bundle (or its free syllabus).
//
// It checks the PDF, writes the line on every page that will carry the buyer's
// address, uploads it to the private R2 bucket, makes a first-page preview
// image, and adds the file to the exam's YAML (creating the row if needed).
//
//   npm run upload -- paper.pdf --to ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1"
//   npm run upload -- key.pdf   --to ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1" --type answer-key
//   npm run upload -- p.pdf     --to cbse-10/science --year 2024 --label "Set 1" --lang hi
//
// --to is the exam and the subject or tier the paper is from. All of an exam's
// files are sold together, as one bundle.
//
// Your own mock tests, notes and books go into the same bundle:
//
//   npm run upload -- mock.pdf  --to ssc-cgl/mocks --year 2026 --label "Mock 1" --type mock-test
//   npm run upload -- notes.pdf --to cbse-10/notes --year 2026 --label "Science notes" --type notes
//   npm run upload -- book.pdf  --to cbse-10/books --year 2026 --label "Maths guide" --type book
//
// A syllabus (free): copied into public/ and linked from the exam's YAML.
//
//   npm run upload -- --syllabus syllabus.pdf --exam ssc-cgl --lang hi
//
// Options:
//   --type question-paper | answer-key | solutions | mock-test | notes | book
//   --lang en | hi | bn | mr | te | ta | gu | kn | ml  (default en)
//   --year 2024            when there is no exact date
//   --slug 2024-set-a      URL part, if the automatic one is not right
//   --questions 100        number of questions, shown on the page
//   --sections "Reasoning, General Awareness"
//   --replace              put this PDF in place of one that is already there
//   --local                upload to the local development bucket
//   --no-r2                do not upload (update the YAML only)
//   --no-preview           do not make a preview image
//   --no-stamp             upload it without the buyer's address (not advised)
//   --dry-run              print what would happen; change nothing
//
// Then publish with: npm run deploy

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PDFDocument, PDFName, StandardFonts, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, setGraphicsState } from 'pdf-lib';
import { isMap, isSeq, parseDocument, Scalar } from 'yaml';
import { STAMP_BLANK, findStamps, stampedType } from '../src/lib/stamp.ts';
import { ROOT, bucket, cf } from './cf.mjs';

const LANGS = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml'];
const TYPES = ['question-paper', 'answer-key', 'solutions', 'mock-test', 'notes', 'book'];
/** What a new mocks, notes or books file is called on the site. */
const EXTRA_TYPES = { mocks: 'mock-test', notes: 'notes', books: 'book' };
const EXTRA_NAMES = { mocks: 'Mock tests', notes: 'Notes', books: 'Books' };
/** Above this a paper takes long on a phone. */
const HEAVY = 20 * 1024 * 1024;
/** Cloudflare does not take larger files in public/. */
const LARGEST_PUBLIC = 25 * 1024 * 1024;

// True when run as a script; tests import the helpers without the CLI.
const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

function readOptions() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        to: { type: 'string' },
        // The old name of --to.
        bundle: { type: 'string' },
        exam: { type: 'string' },
        syllabus: { type: 'string' },
        date: { type: 'string' },
        year: { type: 'string' },
        label: { type: 'string' },
        slug: { type: 'string' },
        type: { type: 'string', default: 'question-paper' },
        lang: { type: 'string', default: 'en' },
        questions: { type: 'string' },
        sections: { type: 'string' },
        replace: { type: 'boolean', default: false },
        local: { type: 'boolean', default: false },
        'no-r2': { type: 'boolean', default: false },
        'no-preview': { type: 'boolean', default: false },
        'no-stamp': { type: 'boolean', default: false },
        'no-footer': { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (e) {
    fail(e.message);
  }
}
const { values: opt, positionals } = isMain ? readOptions() : { values: {}, positionals: [] };
const dry = opt['dry-run'];

function fail(message) {
  console.error(`upload: ${message}`);
  process.exit(1);
}

export function slugify(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** What is wrong with an exam date, or null. "2024-02-31" looks like a date but is not one. */
export function dateProblem(date, today = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'must look like 2024-09-09';
  const day = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return `is not a real date: ${date}`;
  if (date > today) return `is in the future: ${date}`;
  return null;
}

// ---- Reading PDFs (the same library as the reader on the site) ----------------

async function openPdf(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const at = (dir) => `${join(ROOT, 'node_modules', 'pdfjs-dist', dir)}/`;
  return pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0, wasmUrl: at('wasm'), standardFontDataUrl: at('standard_fonts') }).promise;
}

/** Number of pages. Throws, in plain words, for anything a buyer could not open. */
export async function countPages(bytes) {
  if (!Buffer.from(bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error('this is not a PDF file');
  try {
    const doc = await openPdf(bytes);
    const pages = doc.numPages;
    await doc.getPage(1);
    await doc.loadingTask.destroy();
    return pages;
  } catch (e) {
    if (e.name === 'PasswordException') throw new Error('this PDF asks for a password. Save a copy without one and upload that');
    throw new Error(`this PDF is damaged and cannot be opened (${e.message})`);
  }
}

/** Size of the line's own drawing: 96 letters of Courier, 6.5 points. */
const LINE = { width: 96 * 0.6 * 6.5, height: 9 };

/**
 * Writes the line for the buyer's address on every page: small at the bottom,
 * and large and very light across the middle. Every page draws the same one
 * drawing, so the Worker has one place to fill in (src/server/files.ts). A
 * second copy lies unseen in the file.
 */
export async function stamp(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const { context } = pdf;
  const font = await pdf.embedFont(StandardFonts.Courier);
  const line = context.register(
    context.stream(`BT /F 6.5 Tf 0.35 g 0 2 Td <${STAMP_BLANK}> Tj ET`, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, LINE.width, LINE.height],
      Resources: { Font: { F: font.ref } },
    }),
  );
  const light = context.register(context.obj({ Type: 'ExtGState', ca: 0.13 }));
  pdf.catalog.set(PDFName.of('EPQCopy'), context.register(context.stream(`% ${STAMP_BLANK}`)));

  for (const page of pdf.getPages()) {
    const { x, y, width, height } = page.getCropBox();
    const turn = ((page.getRotation().angle % 360) + 360) % 360;
    // The page as it is seen: from its own left-bottom corner to the paper's.
    const [w, h] = turn % 180 ? [height, width] : [width, height];
    const seen = { 0: [1, 0, 0, 1, x, y], 90: [0, 1, -1, 0, x + width, y], 180: [-1, 0, 0, -1, x + width, y + height], 270: [0, -1, 1, 0, x, y + height] }[turn] ?? [1, 0, 0, 1, x, y];
    const small = Math.min(1, (w * 0.94) / LINE.width);
    const long = Math.hypot(w, h);
    const big = (long * 0.95) / LINE.width;
    const name = page.node.newXObject('EPQ', line);
    const gs = page.node.newExtGState('EPQG', light);
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...seen),
      pushGraphicsState(),
      concatTransformationMatrix(small, 0, 0, small, (w - LINE.width * small) / 2, 5),
      drawObject(name),
      popGraphicsState(),
      setGraphicsState(gs),
      concatTransformationMatrix((w / long) * big, (h / long) * big, (-h / long) * big, (w / long) * big, w * 0.025, h * 0.025),
      drawObject(name),
      popGraphicsState(),
    );
  }
  const stamped = await pdf.save();
  const at = findStamps(stamped);
  if (!at.length) throw new Error('the line for the buyer is missing');
  return { bytes: stamped, at };
}

const NO_STAMP = `Open it in Chrome, press Print,
choose "Save as PDF", and upload that copy. To sell it without the address, so that a copy that is
passed around cannot be traced, add --no-stamp`;

/** Text lines of a PDF page, top to bottom (items on the same baseline joined). */
async function pageLines(page) {
  const content = await page.getTextContent();
  const rows = new Map();
  for (const item of content.items) {
    if (!item.str?.trim()) continue;
    const y = Math.round(item.transform[5]);
    const row = rows.get(y) ?? [];
    row.push({ x: item.transform[4], s: item.str });
    rows.set(y, row);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, row]) => row.sort((a, b) => a.x - b.x).map((r) => r.s).join(' ').replace(/\s+/g, ' ').trim());
}

const QUESTION_START = /^(?:(?:Q|Que|Ques|Question|प्रश्न)\s*\.?\s*(\d{1,3})\s*[.):-]?|(\d{1,3})\s*[.)])\s+(.*)$/i;
const OPTION_START = /^(?:\(?[a-dA-D1-4]\)|[a-dA-D]\.\s|\([i]{1,3}v?\))/;

const SCRIPTS = { hi: /\p{Script=Devanagari}/gu, mr: /\p{Script=Devanagari}/gu, bn: /\p{Script=Bengali}/gu, te: /\p{Script=Telugu}/gu, ta: /\p{Script=Tamil}/gu, gu: /\p{Script=Gujarati}/gu, kn: /\p{Script=Kannada}/gu, ml: /\p{Script=Malayalam}/gu };

/**
 * Is this readable text of that language? Many Hindi PDFs are set in old fonts
 * such as Kruti Dev: they look right on paper, but their text reads "iz'u i=k".
 */
export function readable(text, lang) {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (!letters || /[\u0000-\u001f\ufffd\ue000-\uf8ff]/.test(text)) return false;
  return lang === 'en' ? (text.match(/[a-z]/gi)?.length ?? 0) > letters * 0.6 : (text.match(SCRIPTS[lang])?.length ?? 0) > letters * 0.3;
}

/** First questions on the first two pages, for the free preview. Text PDFs only. */
export async function previewQuestions(bytes, max = 2, lang = 'en') {
  try {
    const doc = await openPdf(bytes);
    const lines = [];
    for (let n = 1; n <= Math.min(2, doc.numPages); n++) lines.push(...(await pageLines(await doc.getPage(n))), '');
    await doc.loadingTask.destroy();
    const found = [];
    let current = null;
    const finish = () => {
      const q = current?.join(' ').replace(/\s+/g, ' ').trim();
      if (q && q.length >= 20 && readable(q, lang)) found.push(q.length > 220 ? `${q.slice(0, 217)}…` : q);
      current = null;
    };
    for (const line of lines) {
      const m = line.match(QUESTION_START);
      if (m) {
        finish();
        current = [m[3]];
      } else if (current && (!line || OPTION_START.test(line))) {
        finish();
      } else if (current) {
        current.push(line);
      }
      if (found.length >= max) break;
    }
    if (found.length < max) finish();
    return found.slice(0, max);
  } catch {
    return [];
  }
}

/** The first page as a JPEG, 680 px wide. */
export async function previewImage(bytes) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const doc = await openPdf(bytes);
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 680 / page.getViewport({ scale: 1 }).width });
  const canvas = createCanvas(Math.floor(viewport.width), Math.floor(viewport.height));
  await page.render({ canvas, viewport }).promise;
  await doc.loadingTask.destroy();
  return canvas.toBuffer('image/jpeg', 72);
}

function putR2(key, file, type) {
  if (!bucket) fail('R2 bucket name not found in cloudflare.config.ts');
  const args = ['r2', 'objects', 'put', key, '--bucket-name', bucket, '--file', file, '--content-type', type];
  if (opt.local) args.push('--local');
  const r = cf(args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) fail('the upload to Cloudflare failed, so nothing was changed. Are you signed in? Run: npx cf auth login');
}

const quoted = (value) => {
  const s = new Scalar(value);
  s.type = Scalar.QUOTE_DOUBLE;
  return s;
};

/** As the files are written by hand: [a, b] and { a: 1 }. */
const yamlText = (doc) => doc.toString({ lineWidth: 0 }).replace(/^([\s-]*[\w-]+: )\[ (.+) \]$/gm, '$1[$2]');

const pageCount = (n) => `${n} page${n === 1 ? '' : 's'}`;
const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function readPdf(path) {
  const src = resolve(path);
  if (!existsSync(src) || !statSync(src).isFile()) fail(`file not found: ${src}`);
  const original = readFileSync(src);
  const pages = await countPages(original).catch((e) => fail(`${src}: ${e.message}.`));
  return { original, pages };
}

async function stampForSale(original, pages) {
  if (opt['no-stamp'] || opt['no-footer']) return { bytes: original, at: [] };
  try {
    const done = await stamp(original);
    if ((await countPages(done.bytes)) !== pages) throw new Error('some pages were lost');
    return done;
  } catch (e) {
    const why = /encrypted/.test(e.message) ? 'it is protected against changes' : e.message.split('\n')[0];
    return fail(`could not make room for the buyer's address in this PDF: ${why}. ${NO_STAMP}.`);
  }
}

const listYaml = (dir) => readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.yaml')).map((f) => f.slice(0, -5));

// ---- Syllabus ---------------------------------------------------------------

async function uploadSyllabus() {
  const exam = opt.exam ?? fail('--exam is required with --syllabus');
  const yamlPath = join(ROOT, 'src/data/exams', `${exam}.yaml`);
  if (!existsSync(yamlPath)) fail(`no exam "${exam}". There are: ${listYaml('src/data/exams').join(', ')}`);
  // Free for everyone, so there is no buyer to write on it.
  const { original: bytes, pages } = await readPdf(opt.syllabus);
  if (bytes.length > LARGEST_PUBLIC) fail(`this syllabus is ${megabytes(bytes.length)}; Cloudflare takes at most 25 MB. Make the PDF smaller and try again`);
  const rel = `syllabus/${exam}/${opt.lang}.pdf`;
  console.log(`syllabus: ${exam} (${opt.lang}), ${pageCount(pages)}, ${megabytes(bytes.length)} → public/${rel}`);
  if (dry) return;
  mkdirSync(join(ROOT, 'public', dirname(rel)), { recursive: true });
  writeFileSync(join(ROOT, 'public', rel), bytes);
  const doc = parseDocument(readFileSync(yamlPath, 'utf8'));
  doc.setIn(['syllabus', 'files', opt.lang], rel);
  writeFileSync(yamlPath, yamlText(doc));
  console.log(`updated src/data/exams/${exam}.yaml`);
  console.log('Publish it with: npm run deploy');
}

// ---- Paper ------------------------------------------------------------------

async function uploadPaper() {
  if (!positionals[0]) fail('give the PDF to upload, e.g. npm run upload -- paper.pdf --to ssc-cgl/tier-1 --date 2024-09-09');
  if (positionals.length > 1) fail(`one PDF at a time, please. If the name has spaces, put it in quotes: "${positionals.join(' ')}"`);
  const to = opt.to ?? opt.bundle ?? fail('--to exam/subject is required, e.g. --to ssc-cgl/tier-1 or --to cbse-10/science');
  const [exam, part, more] = to.split('/');
  if (!TYPES.includes(opt.type)) fail(`--type must be one of ${TYPES.join(', ')}`);
  const folder = join(ROOT, 'src/data/papers', exam || '-');
  if (!existsSync(folder)) fail(`no exam "${exam}". There are: ${readdirSync(join(ROOT, 'src/data/papers')).join(', ')}`);
  const extra = Object.hasOwn(EXTRA_TYPES, part ?? '') ? part : null;
  // A mock test among the question papers would be sold as one.
  if (extra && opt.type !== EXTRA_TYPES[extra]) fail(`files in ${exam}/${extra} need --type ${EXTRA_TYPES[extra]}`);
  if (!extra && Object.values(EXTRA_TYPES).includes(opt.type)) fail(`a ${opt.type} goes to --to ${exam}/${Object.keys(EXTRA_TYPES).find((k) => EXTRA_TYPES[k] === opt.type)}`);
  const yamlPath = join(folder, `${part || '-'}.yaml`);
  if (more !== undefined || (!existsSync(yamlPath) && !extra)) fail(`no "${to}". There are: ${listYaml(`src/data/papers/${exam}`).map((x) => `${exam}/${x}`).join(', ')}`);
  const wrong = opt.date && dateProblem(opt.date);
  if (wrong) fail(`--date ${wrong}`);
  const year = Number(opt.year ?? opt.date?.slice(0, 4));
  if (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear()) fail('give --date 2024-09-09 or --year 2024');
  if (opt.questions !== undefined && !/^[1-9]\d{0,3}$/.test(opt.questions)) fail('--questions must be a number, e.g. --questions 100');
  if (opt.date && opt.year && opt.year !== opt.date.slice(0, 4)) fail(`--year ${opt.year} and --date ${opt.date} are different years`);
  // "सेट क" has nothing a URL could use, and two such sets would land on one page.
  if (opt.label && !opt.slug && !slugify(opt.label)) fail(`the label "${opt.label}" gives no URL part; add one with --slug, e.g. --slug ${opt.date ?? year}-set-a`);
  const slug = opt.slug ?? [opt.date ?? String(year), opt.label ? slugify(opt.label) : ''].filter(Boolean).join('-');
  if (!/^[a-z0-9-]+$/.test(slug)) fail(`"${slug}" cannot be a URL part; pass --slug, e.g. --slug ${year}-set-a`);

  const doc = existsSync(yamlPath)
    ? parseDocument(readFileSync(yamlPath, 'utf8'))
    : parseDocument(`exam: ${exam}\npart: ${part}\nname: { en: ${EXTRA_NAMES[part]} }\nsittings: []\n`);
  let sittings = doc.get('sittings');
  if (!isSeq(sittings)) {
    doc.set('sittings', doc.createNode([]));
    sittings = doc.get('sittings');
  }
  sittings.flow = false; // "sittings: []" in a new bundle file
  let sitting = sittings.items.find((item) => isMap(item) && String(item.get('slug')) === slug);
  // An example row never reaches the real site: the real paper takes its place.
  if (sitting?.get('example')) {
    sittings.items.splice(sittings.items.indexOf(sitting), 1);
    sitting = undefined;
  }
  const sameFile = (f) => isMap(f) && f.get('type') === opt.type && (f.get('lang') ?? 'en') === opt.lang;
  if (!opt.replace && isSeq(sitting?.get('files')) && sitting.get('files').items.some(sameFile)) {
    fail(`${slug} already has this ${opt.type} (${opt.lang}). Add --replace to put this PDF in its place, or --label "Shift 2" if it is another paper of that day`);
  }

  const fileId = `${exam}/${part}/${slug}/${opt.type}-${opt.lang}`;
  const { original, pages } = await readPdf(positionals[0]);
  const { bytes, at: lines } = await stampForSale(original, pages);
  console.log(`paper: ${fileId} (${pageCount(pages)}, ${megabytes(bytes.length)})`);
  if (bytes.length > HEAVY) console.warn(`  this is large for a phone (${megabytes(bytes.length)}); a compressed copy would open faster`);

  const isNew = !sitting;
  if (!sitting) {
    sitting = doc.createNode({ slug: '', year });
    sitting.set('slug', quoted(slug));
    if (opt.date) sitting.set('held_on', opt.date);
    if (opt.label) sitting.set('label', opt.label);
    sitting.set('files', doc.createNode([]));
    sittings.items.push(sitting);
    // Newest first.
    const key = (item) => String(item.get('held_on') ?? `${item.get('year')}-12-31`);
    sittings.items.sort((a, b) => key(b).localeCompare(key(a)));
  }
  if (opt.questions) sitting.set('question_count', Number(opt.questions));
  if (opt.sections) {
    const node = doc.createNode(opt.sections.split(',').map((s) => s.trim()).filter(Boolean));
    node.flow = true;
    sitting.set('sections', node);
  }
  let files = sitting.get('files');
  if (!isSeq(files)) {
    sitting.set('files', doc.createNode([]));
    files = sitting.get('files');
  }
  files.flow = false;
  const entry = doc.createNode({ type: opt.type, lang: opt.lang, pages, bytes: bytes.length });
  entry.flow = true;
  const at = files.items.findIndex(sameFile);
  if (at >= 0) files.items[at] = entry;
  else files.items.push(entry);

  // Free preview: the first page as an image, and two questions as text.
  let image = null;
  if (opt.type === 'question-paper') {
    const preview = sitting.get('preview');
    const hasQuestions = isMap(preview) && isSeq(preview.get('questions')) && preview.get('questions').items.length > 0;
    if (!hasQuestions) {
      const questions = await previewQuestions(original, 2, opt.lang);
      if (questions.length) sitting.setIn(['preview', 'questions'], doc.createNode(questions));
      else console.log('  no readable questions found (a scan, or an old font); add some by hand under preview.questions if you like');
    }
    const path = `previews/${exam}/${part}/${slug}.jpg`;
    // A second language does not replace the preview of the first.
    if (!opt['no-preview'] && (opt.replace || !(isMap(preview) && preview.get('image')))) {
      try {
        image = { path, data: await previewImage(original) };
        sitting.setIn(['preview', 'image'], path);
      } catch (e) {
        console.warn(`  no preview image (${e.message.split('\n')[0]})`);
      }
    }
  }

  if (dry) {
    console.log(`dry run: would upload papers/${fileId}.pdf${image ? `, write public/${image.path} (${Math.round(image.data.length / 1024)} KB)` : ''} and write ${yamlPath}:\n`);
    console.log(yamlText(doc));
    return;
  }
  if (!opt['no-r2']) {
    const staged = join(ROOT, 'uploads', `${fileId}.pdf`);
    mkdirSync(dirname(staged), { recursive: true });
    writeFileSync(staged, bytes);
    putR2(`papers/${fileId}.pdf`, staged, stampedType(lines));
    rmSync(staged);
    console.log(`  uploaded to R2${opt.local ? ' (local)' : ''}: papers/${fileId}.pdf`);
  }
  if (image) {
    mkdirSync(join(ROOT, 'public', dirname(image.path)), { recursive: true });
    writeFileSync(join(ROOT, 'public', image.path), image.data);
  }
  writeFileSync(yamlPath, yamlText(doc));
  console.log(`  ${isNew ? 'added' : 'updated'} ${slug} in src/data/papers/${exam}/${part}.yaml`);
  console.log('Publish it with: npm run deploy');
}

if (isMain) {
  if (opt.help) {
    const lines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1);
    console.log(lines.slice(0, lines.findIndex((l) => !l.startsWith('//'))).map((l) => l.slice(3)).join('\n'));
  } else {
    if (!LANGS.includes(opt.lang)) fail(`--lang must be one of ${LANGS.join(', ')}`);
    if (opt.syllabus) await uploadSyllabus();
    else await uploadPaper();
  }
}
