#!/usr/bin/env node
// Draws the pictures that are files rather than HTML, from the same colours,
// logos, notebooks and typeface as the site:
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

GlobalFonts.register(read('src/assets/fonts/serif-rupee.woff2'), 'Rupee');
GlobalFonts.register(read('src/assets/fonts/instrument-serif.woff2'), 'Head');
GlobalFonts.register(read('src/assets/fonts/instrument-serif-italic.woff2'), 'HeadItalic');
GlobalFonts.register(read('src/assets/fonts/dm-sans.woff2'), 'Body');

const W = 1200;
const H = 630;
const NAVY = '#1b2154';
const PAPER = '#f8f1e4';
const WHITE = '#fffdf7';
const RED = '#e5432b';
const PEN = '#c5311b';
const MUSTARD = '#f3b13a';

/** The notebooks, as in src/styles/global.css: cover, elastic band, bubble, label. */
const NOTEBOOKS = {
  red: [RED, NAVY, WHITE, WHITE],
  navy: [NAVY, MUSTARD, WHITE, WHITE],
  sage: ['#8fb39a', '#fffaf0', WHITE, WHITE],
  pink: ['#f0bcb0', RED, NAVY, WHITE],
  cream: ['#fffaf0', RED, NAVY, '#ffe474'],
  sky: ['#7fa9d8', NAVY, WHITE, WHITE],
};

const categories = yaml('src/data/categories.yaml');
const bodies = yaml('src/data/bodies.yaml');
const exams = Object.fromEntries(
  readdirSync(join(ROOT, 'src/data/exams'))
    .filter((name) => name.endsWith('.yaml'))
    .map((name) => [name.slice(0, -5), yaml(`src/data/exams/${name}`)]),
);

/** The site's headline letters. */
function type(ctx, size, family = 'Head') {
  ctx.font = `${size}px ${family}, Rupee`;
  ctx.letterSpacing = `${-0.025 * size}px`;
}

/** A logo inside a box, as large as fits; initials when there is none. */
async function logo(ctx, exam, x, y, w, h) {
  const body = bodies[exam.body];
  const file = SITE.showLogos && (exam.logo ?? body.logo);
  if (!file) {
    type(ctx, h * 0.5);
    ctx.fillStyle = NAVY;
    ctx.textAlign = 'center';
    ctx.fillText(body.short, x + w / 2, y + h * 0.68, w);
    return;
  }
  const image = await loadImage(read(`public/logos/${file}`));
  const k = Math.min(w / image.width, h / image.height);
  ctx.drawImage(image, x + (w - image.width * k) / 2, y + (h - image.height * k) / 2, image.width * k, image.height * k);
}

/** Splits a name into at most `most` lines and finds the largest size at which it fits. */
function fit(ctx, text, width, size, most, step = 2, family = 'Head') {
  for (; ; size -= step) {
    type(ctx, size, family);
    const lines = [];
    for (const word of text.split(' ')) {
      const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    if (size <= step * 8 || (lines.length <= most && lines.every((l) => ctx.measureText(l).width <= width))) return { lines, size };
  }
}

const shadow = (ctx, size) => Object.assign(ctx, { shadowColor: 'rgb(15 22 56 / .28)', shadowBlur: size * 0.7, shadowOffsetX: size * 0.25, shadowOffsetY: size * 0.4 });

/** Draws inside a box that is turned around its middle. `em` is a notebook's own unit: it is 13 wide and 17.4 high. */
async function turned(ctx, x, y, em, degrees, draw) {
  ctx.save();
  ctx.translate(x + 6.5 * em, y + 8.7 * em);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.scale(em, em);
  ctx.translate(-6.5, -8.7);
  await draw();
  ctx.restore();
}

function box(ctx, x, y, w, h, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

const notebook = (ctx, exam, x, y, em, degrees) =>
  turned(ctx, x, y, em, degrees, async () => {
    const [cover, band, mark, label] = NOTEBOOKS[exam.cover];
    ctx.save();
    shadow(ctx, em);
    ctx.fillStyle = cover;
    box(ctx, 0, 0, 13, 17.4, [0.35, 0.95, 0.95, 0.35]);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = exam.cover === 'navy' ? 'rgb(255 255 255 / .12)' : 'rgb(15 22 56 / .2)';
    ctx.fillRect(0, 0, 0.75, 17.4);
    ctx.fillStyle = band;
    ctx.fillRect(10.75, 0, 0.5, 17.4);
    ctx.restore();
    ctx.fillStyle = label;
    ctx.fillRect(1.75, 1.9, 8.25, 6.9);
    await logo(ctx, exam, 3.1, 2.5, 5.6, 3.3);
    const { lines, size } = fit(ctx, exam.name.en, 7.8, 1.6, 2, 0.05);
    ctx.fillStyle = NAVY;
    ctx.textAlign = 'center';
    lines.forEach((line, i) => ctx.fillText(line, 5.88, (lines.length > 1 ? 7.1 : 7.7) + i * size));
    ctx.strokeStyle = ctx.fillStyle = mark;
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.arc(7.55, 14.05, 0.97, 0, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(7.55, 14.05, 0.61, 0, 7);
    ctx.fill();
  });

/** A question paper: ruled lines, and bubbles down the side. */
const sheet = (ctx, x, y, em, degrees) =>
  turned(ctx, x, y, em, degrees, async () => {
    ctx.save();
    shadow(ctx, em);
    ctx.fillStyle = WHITE;
    ctx.fillRect(0, 0, 13, 17.4);
    ctx.restore();
    ctx.fillStyle = ctx.strokeStyle = NAVY;
    ctx.fillRect(1.3, 1.5, 5, 0.5);
    for (let k = 3.6; k < 16.4; k += 1.1) ctx.fillRect(1.3, k, 6.4, 0.13);
    ctx.lineWidth = 0.1;
    for (let k = 4; k < 16; k += 1.6) {
      for (let j = 0; j < 3; j++) {
        ctx.beginPath();
        ctx.arc(8.65 + j * 1.3, k, 0.4, 0, 7);
        if ((k * 10 + j * 7) % 4 < 1) ctx.fill();
        else ctx.stroke();
      }
    }
  });

const pencil = (ctx, x, y, em, degrees) =>
  turned(ctx, x, y, em, degrees, async () => {
    const parts = [['#f0a89a', 0, 1.1], ['#c9cdd6', 1.1, 0.7], [MUSTARD, 1.8, 11.4]];
    for (const [color, at, h] of parts) {
      ctx.fillStyle = color;
      ctx.fillRect(0, at, 1.3, h);
    }
    ctx.fillStyle = 'rgb(15 22 56 / .16)';
    ctx.fillRect(0.86, 0, 0.44, 13.2);
    const point = (color, from, half) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0.65 - half, from);
      ctx.lineTo(0.65 + half, from);
      ctx.lineTo(0.65, 15.4);
      ctx.fill();
    };
    point('#f3d9b1', 13.2, 0.65);
    point(NAVY, 14.6, 0.24);
  });

/** ExamPYQ, with the examiner's tick in front. */
function wordmark(ctx, x, y, size) {
  const r = size * 0.4;
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.arc(x + r, y - size * 0.29, r, 0, 7);
  ctx.fill();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = r * 0.27;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + r * 0.55, y - size * 0.26);
  ctx.lineTo(x + r * 0.87, y - size * 0.13);
  ctx.lineTo(x + r * 1.48, y - size * 0.47);
  ctx.stroke();
  type(ctx, size);
  ctx.fillStyle = NAVY;
  ctx.textAlign = 'left';
  ctx.fillText('ExamPYQ', x + r * 2 + size * 0.24, y);
}

const price = `₹${SITE.pricePaise / 100}`;

/** The left half: paper with ruled lines, the headline, and the price on a label. */
function words(ctx, lines, small) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, 660, H);
  ctx.fillStyle = 'rgb(27 33 84 / .07)';
  for (let y = 42; y < H; y += 42) ctx.fillRect(0, y, 660, 2);
  wordmark(ctx, 64, 106, 50);
  const size = Math.min(...lines.map(([text, family]) => fit(ctx, text, 530, 118, 1, 1, family).size));
  const step = size * 0.98;
  let y = 352 - ((lines.length - 1) * step) / 2;
  for (const [text, family = 'Head'] of lines) {
    type(ctx, size, family);
    ctx.fillStyle = family === 'HeadItalic' ? PEN : NAVY;
    ctx.fillText(text, 62, y);
    y += step;
  }
  // One flat pill, turned a little, like the badge on the home page.
  ctx.font = '600 27px Body, Rupee';
  ctx.letterSpacing = '0px';
  const w = ctx.measureText(small).width + 52;
  ctx.save();
  ctx.translate(64, H - 102);
  ctx.rotate(-0.025);
  ctx.fillStyle = MUSTARD;
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 2.5;
  box(ctx, 0, 0, w, 58, 29);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = NAVY;
  ctx.fillText(small, 26, 38);
  ctx.restore();
}

async function save(canvas, path) {
  // Flat colours: 128 of them look the same and make the file four times smaller.
  const { default: sharp } = await import('sharp');
  const png = await sharp(canvas.toBuffer('image/png')).png({ palette: true, colours: 128, effort: 10 }).toBuffer();
  mkdirSync(join(ROOT, path, '..'), { recursive: true });
  writeFileSync(join(ROOT, path), png);
  console.log(`${path} (${Math.round(png.length / 1024)} KB)`);
}

function start(desk) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = desk;
  ctx.fillRect(0, 0, W, H);
  return { canvas, ctx };
}

async function examPicture(id) {
  const exam = exams[id];
  const { canvas, ctx } = start(categories[exam.category].color);
  await sheet(ctx, 788, 74, 26.5, 9);
  await pencil(ctx, 1096, 118, 26, 13);
  await notebook(ctx, exam, 732, 88, 26.5, -5);
  words(ctx, [[exam.name.en], ['all papers,'], ['one bundle', 'HeadItalic']], `${price}, once · Syllabus free`);
  ctx.fillStyle = NAVY;
  ctx.fillRect(660, 0, 3, H);
  await save(canvas, `public/share/${id}.png`);
}

async function sitePicture() {
  const { canvas, ctx } = start('#f3c3b8');
  // One notebook of each colour: the most wanted exam of each.
  const byWanted = Object.values(exams).sort((a, b) => b.popularity - a.popularity);
  const [red, navy, cream, sage] = ['red', 'navy', 'cream', 'sage'].map((n) => byWanted.find((e) => e.cover === n));
  await sheet(ctx, 968, 250, 19, 14);
  await notebook(ctx, cream, 926, 22, 18.5, 8);
  await notebook(ctx, red, 694, 12, 18.5, -7);
  await notebook(ctx, sage, 914, 296, 18.5, 5);
  await notebook(ctx, navy, 706, 292, 18.5, -4);
  words(ctx, [['Stop searching.'], ['Start solving.', 'HeadItalic']], 'Papers · Books · Mocks · Syllabus');
  ctx.fillStyle = NAVY;
  ctx.fillRect(660, 0, 3, H);
  await save(canvas, 'public/share/exampyq.png');
}

async function icon(size, { full = false } = {}) {
  let svg = read('public/favicon.svg').toString('utf8');
  // Phones cut their own shape: the colour goes to the edge and the tick stays in the middle.
  if (full) svg = svg.replace(/<rect[^>]*\/>/, `<rect width="32" height="32" fill="${RED}"/>`).replace(/(<rect[^>]*\/>)([\s\S]*)<\/svg>/, '$1<g transform="translate(3.2 3.2) scale(.8)">$2</g></svg>');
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
