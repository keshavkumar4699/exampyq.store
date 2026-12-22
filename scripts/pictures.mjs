#!/usr/bin/env node
// Draws the pictures that are files rather than HTML, from the same colours,
// logos, drawings and typeface as the covers on the site:
//
//   public/share/<exam>.png    shown when a page of that exam is shared
//   public/share/exampyq.png   shown for every other page
//   public/icons/, public/favicon.ico
//
//   npm run pictures           all of them
//   npm run pictures -- neet-ug ssc-cgl    only these exams
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { parse } from 'yaml';
import { SITE } from '../src/site.config.ts';

const ROOT = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(ROOT, path));
const yaml = (path) => parse(read(path).toString('utf8'));

GlobalFonts.register(read('src/assets/fonts/anek-rupee.woff2'), 'Rupee');
GlobalFonts.register(read('src/assets/fonts/anek-latin.woff2'), 'Anek');

const W = 1200;
const H = 630;
const LINE = 3;
const LEMON = '#f1f333';
const PINK = '#ff90e8';

const categories = yaml('src/data/categories.yaml');
const bodies = yaml('src/data/bodies.yaml');
const exams = Object.fromEntries(
  readdirSync(join(ROOT, 'src/data/exams'))
    .filter((name) => name.endsWith('.yaml'))
    .map((name) => [name.slice(0, -5), yaml(`src/data/exams/${name}`)]),
);

/** The site's heading style: heavy and wide. */
function type(ctx, size, weight = 800, width = 'expanded') {
  ctx.font = `${weight} ${size}px Anek, Rupee`;
  ctx.fontStretch = width;
  ctx.letterSpacing = `${-0.02 * size}px`;
}

const symbols = Object.fromEntries([...read('src/assets/art.svg').toString('utf8').matchAll(/<symbol id="([^"]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)].map(([, id, box, inner]) => [id, { box, inner }]));

async function drawing(ctx, id, accent, x, y, size) {
  const { box, inner } = symbols[id];
  const [, , w, h] = box.split(' ').map(Number);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${size}" height="${Math.round((size * h) / w)}">${inner.replaceAll('var(--a)', accent).replaceAll('currentColor', '#000')}</svg>`;
  const image = await loadImage(Buffer.from(svg));
  ctx.drawImage(image, x, y, size, (size * h) / w);
}

/** A logo inside a box, as large as fits; initials when there is none. */
async function logo(ctx, exam, x, y, w, h) {
  const body = bodies[exam.body];
  const file = SITE.showLogos && (exam.logo ?? body.logo);
  if (!file) {
    type(ctx, h * 0.5);
    ctx.textAlign = 'center';
    ctx.fillText(body.short, x + w / 2, y + h * 0.68, w);
    return;
  }
  const image = await loadImage(read(`public/logos/${file}`));
  const k = Math.min(w / image.width, h / image.height);
  ctx.drawImage(image, x + (w - image.width * k) / 2, y + (h - image.height * k) / 2, image.width * k, image.height * k);
}

/** Splits a name into at most `most` lines and finds the largest size at which it fits. */
function fit(ctx, text, width, size, most) {
  for (; ; size -= 2) {
    type(ctx, size);
    const lines = [];
    for (const word of text.split(' ')) {
      const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    if (size <= 24 || (lines.length <= most && lines.every((l) => ctx.measureText(l).width <= width))) return { lines, size };
  }
}

/** The front page of a question paper, turned around its bottom centre. */
async function paper(ctx, exam, x, y, w, degrees) {
  const h = w * 1.39;
  ctx.save();
  ctx.translate(x + w / 2, y + h);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-w / 2, -h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = LINE;
  ctx.strokeStyle = '#000';
  ctx.strokeRect(0, 0, w, h);
  if (exam) {
    ctx.fillStyle = '#000';
    await logo(ctx, exam, w * 0.17, h * 0.07, w * 0.66, h * 0.28);
    const { lines, size } = fit(ctx, exam.name.en, w * 0.86, w * 0.16, 2);
    ctx.textAlign = 'center';
    lines.forEach((line, i) => ctx.fillText(line, w / 2, h * 0.47 + i * size));
    const omr = w * (lines.length > 1 ? 0.44 : 0.52);
    await drawing(ctx, 'omr', '#000', (w - omr) / 2, h * 0.47 + (lines.length - 1) * size + w * 0.09, omr);
  }
  ctx.restore();
}

/** The pink price flag. */
function flag(ctx, text, x, y, h) {
  type(ctx, h * 0.56, 700, 'semi-expanded');
  ctx.textAlign = 'left';
  const cut = h * 0.34;
  const w = ctx.measureText(text).width + h * 0.62 + cut;
  ctx.beginPath();
  for (const [px, py] of [[0, 0], [w, 0], [w - cut, h / 2], [w, h], [0, h]]) ctx.lineTo(x + px, y + py);
  ctx.closePath();
  ctx.fillStyle = PINK;
  ctx.fill();
  ctx.lineWidth = LINE;
  ctx.strokeStyle = '#000';
  ctx.stroke();
  ctx.fillStyle = '#000';
  ctx.fillText(text, x + h * 0.3, y + h * 0.7);
}

const price = `₹${SITE.pricePaise / 100}`;
const address = new URL(SITE.url).host;

/** "SSC CGL" in up to two lines, then PYQ, the word students use for these papers. */
function words(ctx, name, width) {
  const { lines, size } = fit(ctx, name, width, 128, 2);
  lines.push('PYQ');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000';
  type(ctx, size);
  const top = 72 + size * 0.74;
  lines.forEach((line, i) => ctx.fillText(line, 68, top + i * size * 1.02));
  flag(ctx, price, 72, H - 72 - 84, 84);
  type(ctx, 40, 700, 'semi-expanded');
  ctx.fillText(address, 276, H - 72 - 28);
}

async function save(canvas, path) {
  // Flat colours: 64 of them look the same and make the file four times smaller.
  const { default: sharp } = await import('sharp');
  const png = await sharp(canvas.toBuffer('image/png')).png({ palette: true, colours: 128, effort: 10 }).toBuffer();
  mkdirSync(join(ROOT, path, '..'), { recursive: true });
  writeFileSync(join(ROOT, path), png);
  console.log(`${path} (${Math.round(png.length / 1024)} KB)`);
}

async function examPicture(id) {
  const exam = exams[id];
  const { color, accent } = categories[exam.category];
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
  await drawing(ctx, exam.art, accent, 560, 40, 620);
  await paper(ctx, null, 810, 96, 312, 15);
  await paper(ctx, null, 794, 92, 312, 9);
  await paper(ctx, exam, 776, 88, 312, 3);
  words(ctx, exam.name.en, 560);
  await save(canvas, `public/share/${id}.png`);
}

async function sitePicture() {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = LEMON;
  ctx.fillRect(0, 0, W, H);
  // The most wanted exam of each body, as on the home page.
  const seen = new Set();
  const top = Object.values(exams).sort((a, b) => b.popularity - a.popularity).filter((e) => !seen.has(e.logo ?? e.body) && seen.add(e.logo ?? e.body)).slice(0, 5);
  const places = [[688, 34, -5], [910, 22, 6], [592, 262, -7], [788, 286, 1], [978, 268, 7]];
  for (const [i, exam] of top.entries()) await paper(ctx, exam, places[i][0], places[i][1], 204, places[i][2]);
  words(ctx, 'Exam', 470);
  await save(canvas, 'public/share/exampyq.png');
}

async function icon(size, { full = false } = {}) {
  let svg = read('public/favicon.svg').toString('utf8');
  // Phones cut their own shape: the colour goes to the edge and the paper stays in the middle.
  if (full) svg = svg.replace(/<rect[^>]*\/>/, `<rect width="32" height="32" fill="${LEMON}"/>`).replace(/(<rect[^>]*\/>)([\s\S]*)<\/svg>/, '$1<g transform="translate(3.2 3.2) scale(.8)">$2</g></svg>');
  const canvas = createCanvas(size, size);
  canvas.getContext('2d').drawImage(await loadImage(Buffer.from(svg.replace('<svg ', `<svg width="${size}" height="${size}" `))), 0, 0, size, size);
  return canvas;
}

/** An .ico file: a short list, then ordinary PNG pictures. */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let at = head.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size, o);
    head.writeUInt8(size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

async function icons() {
  await save(await icon(192), 'public/icons/icon-192.png');
  await save(await icon(512), 'public/icons/icon-512.png');
  await save(await icon(512, { full: true }), 'public/icons/icon-maskable-512.png');
  await save(await icon(180, { full: true }), 'public/icons/apple-touch-icon.png');
  const sizes = [16, 32, 48];
  const file = ico(await Promise.all(sizes.map(async (size) => ({ size, data: (await icon(size)).toBuffer('image/png') }))));
  writeFileSync(join(ROOT, 'public/favicon.ico'), file);
  console.log(`public/favicon.ico (${Math.round(file.length / 1024)} KB)`);
}

const wanted = process.argv.slice(2);
const unknown = wanted.find((id) => !exams[id]);
if (unknown) {
  console.error(`pictures: no exam "${unknown}" in src/data/exams`);
  process.exit(1);
}
for (const id of wanted.length ? wanted : Object.keys(exams)) await examPicture(id);
if (!wanted.length) {
  await sitePicture();
  await icons();
}
