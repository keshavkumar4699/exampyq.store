#!/usr/bin/env node
// Publishes the site: checks it, builds it without the example papers, sends it
// to Cloudflare, and then asks the live site what is still missing.
//
//   npm run deploy
//   npm run deploy -- --dry-run    everything except sending it
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from 'vite';
import { SITE } from '../src/site.config.ts';
import { buildCatalogueIndex } from '../integrations/catalogue-index.mjs';
import { cf, node, placeholderId, ROOT } from './cf.mjs';
import { readSecrets } from './secrets.mjs';

const dry = process.argv.includes('--dry-run');
/** Cloudflare's limits on the free plan. */
const MOST_FILES = 20_000;
const LARGEST_FILE = 25 * 1024 * 1024;

const stop = (message) => {
  console.error(`\nNot published. ${message}`);
  process.exit(1);
};

if (placeholderId && !dry) {
  stop('cloudflare.config.ts still has the placeholder database ID. Run "npx cf d1 create --name exampyq", paste the ID it prints into D1_DATABASE_ID, then run "npm run db:migrate".');
}

// Things to know that do not stop you.
const env = loadEnv('production', ROOT, 'PUBLIC_');
const notes = [];
const { bundles } = buildCatalogueIndex(ROOT);
const withPapers = Object.values(bundles).filter((b) => b.files.length).length;
if (!withPapers) notes.push('No bundle has papers yet, so nothing can be bought. Add some with "npm run upload".');
if (!env.PUBLIC_GOOGLE_CLIENT_ID) notes.push('PUBLIC_GOOGLE_CLIENT_ID is not in .env: visitors are told that sign-in is not open yet.');
if (!env.PUBLIC_RAZORPAY_KEY_ID) notes.push('PUBLIC_RAZORPAY_KEY_ID is not in .env: visitors are told that payments are not open yet.');
else if (env.PUBLIC_RAZORPAY_KEY_ID.startsWith('rzp_test_')) notes.push('PUBLIC_RAZORPAY_KEY_ID is a test key: no real money moves, and test payments unlock bundles.');
if (!SITE.legalName || !SITE.address) notes.push('legalName and address are empty in src/site.config.ts. Razorpay asks for both on the Contact page.');
const noPicture = readdirSync(join(ROOT, 'src/data/exams')).map((name) => name.replace('.yaml', '')).filter((id) => !existsSync(join(ROOT, 'public/share', `${id}.png`)));
if (noPicture.length) notes.push(`No share picture yet for ${noPicture.join(', ')}. Run "npm run pictures".`);

let secrets;
if (existsSync(join(ROOT, '.secrets'))) {
  try {
    const { send, kept } = readSecrets(readFileSync(join(ROOT, '.secrets'), 'utf8'), Boolean(env.PUBLIC_RAZORPAY_KEY_ID));
    secrets = send;
    if (kept.length) notes.push(`${kept.join(' and ')} not in .secrets, so Cloudflare keeps the value it has.`);
  } catch (e) {
    stop(e.message);
  }
}

console.log('Testing…');
const tests = node(['--test', '--experimental-sqlite', '--disable-warning=ExperimentalWarning', '--test-reporter=dot', ...readdirSync(join(ROOT, 'tests')).filter((name) => name.endsWith('.test.ts')).map((name) => join('tests', name))]);
if (tests.status !== 0) stop('A test failed. Run "npm test" to see which.');

console.log('\nBuilding, without the example papers…');
const OUT = join(ROOT, '.cloudflare', 'output');
const build = node([join('node_modules', 'astro', 'bin', 'astro.mjs'), 'build', '--silent'], { env: { ...process.env, PUBLIC_SHOW_EXAMPLES: '0' } });
if (build.status !== 0) stop('The build failed; the reason is above.');

const assets = join(OUT, 'v1', 'workers', 'default', 'assets');
const files = readdirSync(assets, { recursive: true }).map((name) => join(assets, name)).filter((path) => statSync(path).isFile());
const tooLarge = files.find((path) => statSync(path).size > LARGEST_FILE);
if (tooLarge) stop(`${tooLarge} is larger than 25 MB, which Cloudflare does not accept.`);
// On the paid plan Cloudflare takes 100,000, so say what is wrong but let its own check decide.
if (files.length > MOST_FILES * 0.9) notes.push(`The site has ${files.length} files. Cloudflare's free plan takes ${MOST_FILES}; its $5-a-month plan takes 100,000.`);
console.log(`${files.length} files, ${withPapers} bundles with papers.`);

// As JSON, because in the other format Cloudflare's tool would change a value that contains a $.
const secretsFile = join(ROOT, '.cloudflare', 'secrets.json');
if (secrets) writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
const sent = cf(['deploy', '--prebuilt', ...(secrets ? ['--secrets-file', secretsFile] : []), ...(dry ? ['--dry-run'] : [])]);
rmSync(secretsFile, { force: true });
if (sent.status !== 0) {
  stop('Cloudflare did not take it; the reason is above.\n- Not signed in? Run "npx cf auth login".\n- Secrets missing? Copy .secrets.example to .secrets and fill it in. The first deploy needs them.');
}

for (const note of notes) console.log(`\nNote: ${note}`);
if (dry) {
  console.log('\nDry run finished. Nothing was published.');
} else {
  const url = `${SITE.url}/api/health`;
  try {
    const health = await (await fetch(url, { signal: AbortSignal.timeout(15_000) })).json();
    console.log(`\n${SITE.url} is live. ${url} says:`);
    console.table(health);
    if (!health.ready) console.log('Anything that is not "ok" above still has to be set up: see "Go live" in README.md.');
  } catch {
    console.log(`\nPublished. A new domain can take a few minutes to answer; then open ${url} to see what is still missing.`);
  }
}
