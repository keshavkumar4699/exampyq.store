#!/usr/bin/env node
// Add a paper (or a syllabus) to the site.
//
// A paper: stamps a small "exampyq.store" footer on every page, uploads the PDF
// to the private R2 bucket, makes a first-page preview image, and adds the
// file to the bundle's YAML (creating the year/shift row if needed).
//
//   npm run upload -- paper.pdf --bundle ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1"
//   npm run upload -- key.pdf   --bundle ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1" --type answer-key
//   npm run upload -- p.pdf     --bundle neet-ug/question-papers --date 2024-05-05 --lang hi
//
// A syllabus (free): copied into public/ and linked from the exam's YAML.
//
//   npm run upload -- --syllabus syllabus.pdf --exam ssc-cgl --lang hi
//
// Options:
//   --type question-paper | answer-key | solutions     (default question-paper)
//   --lang en | hi | bn | mr | te | ta | gu | kn | ml  (default en)
//   --year 2024            when there is no exact date
//   --slug 2024-set-a      URL part, if the automatic one is not right
//   --questions 100        number of questions, shown on the page
//   --sections "Reasoning, General Awareness"
//   --local                upload to the local development bucket
//   --no-r2                do not upload (update the YAML only)
//   --no-preview           do not make a preview image
//   --dry-run              print what would happen; change nothing
//
// Then rebuild and deploy (npm run deploy) for the paper to appear.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { isMap, isSeq, parseDocument, Scalar } from 'yaml';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml'];
const TYPES = ['question-paper', 'answer-key', 'solutions'];

// True when run as a script; tests import the helpers without the CLI.
const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

const { values: opt, positionals } = !isMain ? { values: {}, positionals: [] } : parseArgs({
  allowPositionals: true,
  options: {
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
    local: { type: 'boolean', default: false },
    'no-r2': { type: 'boolean', default: false },
    'no-preview': { type: 'boolean', default: false },
    'no-footer': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

function fail(message) {
  console.error(`upload: ${message}`);
  process.exit(1);
}

if (isMain && opt.help) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(0);
}
if (isMain && !LANGS.includes(opt.lang)) fail(`--lang must be one of ${LANGS.join(', ')}`);
const dry = opt['dry-run'];

export function slugify(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Adds a small footer to every page. Returns the original bytes if the PDF cannot be edited. */
async function stamp(bytes) {
  try {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    const pages = pdf.getPageCount();
    if (opt['no-footer']) return { bytes, pages };
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (const page of pdf.getPages()) {
      const { width } = page.getSize();
      const text = 'exampyq.store';
      const size = 7;
      page.drawText(text, { x: (width - font.widthOfTextAtSize(text, size)) / 2, y: 8, size, font, color: rgb(0.45, 0.45, 0.45), opacity: 0.8 });
    }
    return { bytes: await pdf.save(), pages };
  } catch (e) {
    console.warn(`upload: could not add the footer (${e.message}); uploading the PDF as it is`);
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true }).catch(() => null);
    return { bytes, pages: pdf?.getPageCount() };
  }
}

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

/** First questions on the first two pages, for the free preview. Text PDFs only. */
export async function previewQuestions(bytes, max = 2) {
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 }).promise;
    const lines = [];
    for (let n = 1; n <= Math.min(2, doc.numPages); n++) lines.push(...(await pageLines(await doc.getPage(n))), '');
    const found = [];
    let current = null;
    const finish = () => {
      const q = current?.join(' ').replace(/\s+/g, ' ').trim();
      if (q && q.length >= 20) found.push(q.length > 220 ? q.slice(0, 217) + '…' : q);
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

function makePreviewImage(pdfPath, outFile) {
  const which = spawnSync('pdftoppm', ['-v']);
  if (which.error) {
    console.warn('upload: pdftoppm not found (install poppler-utils), so no preview image');
    return false;
  }
  mkdirSync(dirname(outFile), { recursive: true });
  const base = outFile.replace(/\.jpg$/, '');
  const r = spawnSync('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-scale-to', '680', '-jpeg', '-jpegopt', 'quality=72', pdfPath, base]);
  return r.status === 0 && existsSync(outFile);
}

function r2Bucket() {
  const config = readFileSync(join(ROOT, 'cloudflare.config.ts'), 'utf8');
  return config.match(/bindings\.r2\(\{\s*name:\s*'([^']+)'/)?.[1] ?? fail('R2 bucket name not found in cloudflare.config.ts');
}

function putR2(key, file) {
  const args = ['cf', 'r2', 'objects', 'put', key, '--bucket-name', r2Bucket(), '--file', file, '--content-type', 'application/pdf'];
  if (opt.local) args.push('--local');
  const r = spawnSync('npx', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) fail(`R2 upload failed. Are you signed in? Run: npx cf auth login`);
}

const quoted = (value) => {
  const s = new Scalar(value);
  s.type = Scalar.QUOTE_DOUBLE;
  return s;
};

// ---- Syllabus ---------------------------------------------------------------

async function uploadSyllabus() {
  const src = resolve(opt.syllabus);
  const exam = opt.exam ?? fail('--exam is required with --syllabus');
  const yamlPath = join(ROOT, 'src/data/exams', `${exam}.yaml`);
  if (!existsSync(yamlPath)) fail(`no exam "${exam}" in src/data/exams`);
  if (!existsSync(src)) fail(`file not found: ${src}`);
  const rel = `syllabus/${exam}/${opt.lang}.pdf`;
  const { bytes, pages } = await stamp(readFileSync(src));
  console.log(`syllabus: ${exam} (${opt.lang}), ${pages ?? '?'} pages → public/${rel}`);
  if (dry) return;
  mkdirSync(join(ROOT, 'public', dirname(rel)), { recursive: true });
  writeFileSync(join(ROOT, 'public', rel), bytes);
  const doc = parseDocument(readFileSync(yamlPath, 'utf8'));
  doc.setIn(['syllabus', 'files', opt.lang], rel);
  writeFileSync(yamlPath, doc.toString({ lineWidth: 0 }));
  console.log(`updated src/data/exams/${exam}.yaml`);
}

// ---- Paper ------------------------------------------------------------------

async function uploadPaper() {
  const src = resolve(positionals[0] ?? fail('give the PDF to upload, e.g. npm run upload -- paper.pdf --bundle ssc-cgl/tier-1 --date 2024-09-09'));
  if (!existsSync(src) || !statSync(src).isFile()) fail(`file not found: ${src}`);
  const bundle = opt.bundle ?? fail('--bundle exam/stage is required, e.g. --bundle ssc-cgl/tier-1');
  const [exam, stage] = bundle.split('/');
  const yamlPath = join(ROOT, 'src/data/bundles', exam ?? '', `${stage ?? ''}.yaml`);
  if (!existsSync(yamlPath)) fail(`no bundle "${bundle}" (expected ${yamlPath})`);
  if (!TYPES.includes(opt.type)) fail(`--type must be one of ${TYPES.join(', ')}`);
  if (opt.date && !/^\d{4}-\d{2}-\d{2}$/.test(opt.date)) fail('--date must look like 2024-09-09');
  const year = Number(opt.year ?? opt.date?.slice(0, 4));
  if (!year || year < 1990 || year > 2100) fail('give --date 2024-09-09 or --year 2024');
  const slug = opt.slug ?? [opt.date ?? String(year), opt.label ? slugify(opt.label) : ''].filter(Boolean).join('-');
  if (!/^[a-z0-9-]+$/.test(slug)) fail(`"${slug}" cannot be a URL part; pass --slug, e.g. --slug ${year}-set-a`);

  const fileId = `${bundle}/${slug}/${opt.type}-${opt.lang}`;
  const original = readFileSync(src);
  const { bytes, pages } = await stamp(original);
  console.log(`paper: ${fileId} (${pages ?? '?'} pages, ${(bytes.length / 1024).toFixed(0)} KB)`);

  const doc = parseDocument(readFileSync(yamlPath, 'utf8'));
  let sittings = doc.get('sittings');
  if (!isSeq(sittings)) {
    doc.set('sittings', doc.createNode([]));
    sittings = doc.get('sittings');
  }
  sittings.flow = false; // "sittings: []" in a new bundle file
  let sitting = sittings.items.find((item) => isMap(item) && String(item.get('slug')) === slug);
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
  const entry = doc.createNode({ type: opt.type, lang: opt.lang, ...(pages ? { pages } : {}), bytes: bytes.length });
  entry.flow = true;
  const at = files.items.findIndex((f) => isMap(f) && f.get('type') === opt.type && (f.get('lang') ?? 'en') === opt.lang);
  if (at >= 0) files.items[at] = entry;
  else files.items.push(entry);

  // Free preview: the first page as an image, and two questions as text.
  if (opt.type === 'question-paper') {
    const preview = sitting.get('preview');
    const hasQuestions = isMap(preview) && isSeq(preview.get('questions')) && preview.get('questions').items.length > 0;
    if (!hasQuestions) {
      const questions = await previewQuestions(original);
      if (questions.length) sitting.setIn(['preview', 'questions'], doc.createNode(questions));
      else console.log('  no preview questions found (scanned PDF?); add them by hand under preview.questions if you like');
    }
    if (!opt['no-preview'] && !dry) {
      const image = `previews/${bundle}/${slug}.jpg`;
      if (makePreviewImage(src, join(ROOT, 'public', image))) sitting.setIn(['preview', 'image'], image);
    }
  }

  if (dry) {
    console.log(`dry run: would upload papers/${fileId}.pdf and write ${yamlPath}:\n`);
    console.log(doc.toString({ lineWidth: 0 }));
    return;
  }
  if (!opt['no-r2']) {
    const staged = join(ROOT, 'uploads', `${fileId}.pdf`);
    mkdirSync(dirname(staged), { recursive: true });
    writeFileSync(staged, bytes);
    putR2(`papers/${fileId}.pdf`, staged);
    rmSync(staged);
    console.log(`  uploaded to R2${opt.local ? ' (local)' : ''}: papers/${fileId}.pdf`);
  }
  writeFileSync(yamlPath, doc.toString({ lineWidth: 0 }));
  console.log(`  ${isNew ? 'added' : 'updated'} ${slug} in src/data/bundles/${bundle}.yaml`);
  console.log('Rebuild and deploy (npm run deploy) to publish it.');
}

if (isMain) {
  if (opt.syllabus) await uploadSyllabus();
  else await uploadPaper();
}
