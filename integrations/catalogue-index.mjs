// Writes src/generated/catalogue.json: the small part of the catalogue the
// Worker needs (bundle ids, prices, titles and file ids). Pages read the full
// catalogue through content collections; the Worker never bundles it.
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
  const bundlesDir = join(dataDir, 'bundles');
  for (const examId of readdirSync(bundlesDir)) {
    const dir = join(bundlesDir, examId);
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.yaml')) continue;
      const data = parse(readFileSync(join(dir, name), 'utf8')) ?? {};
      const id = `${data.exam}/${data.stage}`;
      const exam = exams[data.exam];
      if (!exam) continue; // the page build reports this properly
      const sittings = (data.sittings ?? []).filter((s) => showExamples || !s.example);
      bundles[id] = {
        title: `${exam.name.en} ${data.name.en}`,
        price_paise: data.price_paise ?? 10000,
        files: sittings.flatMap((s) =>
          (s.files ?? []).map((f) => `${id}/${s.slug}/${f.type}-${f.lang ?? 'en'}`),
        ),
      };
    }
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
