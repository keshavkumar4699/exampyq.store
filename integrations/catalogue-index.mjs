// Writes src/generated/catalogue.json: the small part of the catalogue the
// Worker needs. One bundle per exam: its price, its title and the id of every
// file in it. Pages read the full catalogue through content collections.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { loadEnv } from 'vite';

export function buildCatalogueIndex(root, { showExamples = false } = {}) {
  const dataDir = join(root, 'src', 'data');
  const exams = {};
  for (const name of readdirSync(join(dataDir, 'exams'))) {
    if (!name.endsWith('.yaml')) continue;
    exams[name.slice(0, -5)] = parse(readFileSync(join(dataDir, 'exams', name), 'utf8'));
  }
  const bundles = {};
  const papersDir = join(dataDir, 'papers');
  for (const [examId, exam] of Object.entries(exams)) {
    const dir = join(papersDir, examId);
    const files = [];
    for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) {
      if (!name.endsWith('.yaml')) continue;
      const part = name.slice(0, -5);
      const { sittings } = parse(readFileSync(join(dir, name), 'utf8')) ?? {};
      for (const s of (sittings ?? []).filter((x) => showExamples || !x.example)) {
        for (const f of s.files ?? []) files.push(`${examId}/${part}/${s.slug}/${f.type}-${f.lang ?? 'en'}`);
      }
    }
    bundles[examId] = { title: exam.name.en, price_paise: exam.price_paise ?? 10000, files };
  }
  return { bundles };
}

export default function catalogueIndex() {
  return {
    name: 'exampyq:catalogue-index',
    hooks: {
      'astro:config:setup': ({ config, command, logger }) => {
        const root = fileURLToPath(config.root);
        const env = loadEnv(command === 'dev' ? 'development' : 'production', root, 'PUBLIC_');
        const showExamples = (process.env.PUBLIC_SHOW_EXAMPLES ?? env.PUBLIC_SHOW_EXAMPLES) === '1';
        const index = buildCatalogueIndex(root, { showExamples });
        const outDir = join(root, 'src', 'generated');
        if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, 'catalogue.json'), JSON.stringify(index, null, 2) + '\n');
        logger.info(`catalogue index: ${Object.keys(index.bundles).length} bundles${showExamples ? ' (with example rows)' : ''}`);
      },
    },
  };
}
