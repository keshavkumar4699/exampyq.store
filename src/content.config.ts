import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** A string in one or more of the launch languages. English is required; others fall back to it. */
const localized = z
  .object({
    en: z.string(),
    hi: z.string().optional(),
    bn: z.string().optional(),
    mr: z.string().optional(),
    te: z.string().optional(),
    ta: z.string().optional(),
    gu: z.string().optional(),
    kn: z.string().optional(),
    ml: z.string().optional(),
  })
  .strict();

const hex = z.string().regex(/^#[0-9a-f]{6}$/);
const logoFile = z.string().regex(/^[a-z0-9-]+\.(webp|png|svg)$/);
const lang = z.enum(['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml']);

const categories = defineCollection({
  loader: file('src/data/categories.yaml'),
  schema: z.object({
    name: localized,
    order: z.number().int(),
    /** Fills the covers and the page header. Black text must be readable on it. */
    color: hex,
    /** Second colour in the cover drawing. */
    accent: hex,
  }),
});

const bodies = defineCollection({
  loader: file('src/data/bodies.yaml'),
  schema: z.object({
    short: z.string(),
    name: localized,
    /** File in public/logos/. Without it, covers show the initials. */
    logo: logoFile.optional(),
    /** Where the logo came from. */
    logo_source: z.url().optional(),
  }),
});

const exams = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/exams' }),
  schema: z.object({
    name: localized,
    full_name: localized,
    body: z.string(),
    category: z.string(),
    /** Cover drawing: a <symbol> id in src/assets/art.svg. */
    art: z.string().default('bubbles'),
    /** The exam's own logo, when it has one. Otherwise the body's logo is used. */
    logo: logoFile.optional(),
    logo_source: z.url().optional(),
    level: z.enum(['national', 'state']).default('national'),
    state: z.string().optional(),
    /** 0–100. Ranks search results and shelves, like views on a video. */
    popularity: z.number().min(0).max(100).default(50),
    aliases: z.array(z.string()).default([]),
    related: z.array(z.string()).default([]),
    /** Bundle slugs in the order they are shown, e.g. [tier-1, tier-2]. */
    stages: z.array(z.string()).min(1),
    /** How bundles are named: by exam stage (SSC tiers) or by subject (school boards). */
    bundle_kind: z.enum(['stage', 'subject']).default('stage'),
    syllabus: z.object({
      summary: localized,
      sections: z
        .array(
          z.object({
            name: localized,
            topics: z.array(localized).default([]),
          }),
        )
        .default([]),
      /** Free syllabus PDFs under public/, by language, e.g. { en: syllabus/ssc-cgl/en.pdf }. */
      files: z.partialRecord(lang, z.string()).default({}),
      source_url: z.url().optional(),
    }),
  }),
});

const fileType = z.enum(['question-paper', 'answer-key', 'solutions']);

const bundles = defineCollection({
  loader: glob({ pattern: '**/*.yaml', base: './src/data/bundles' }),
  schema: z.object({
    exam: z.string(),
    stage: z.string(),
    name: localized,
    /** Other names people type for this bundle, e.g. [maths, math]. */
    aliases: z.array(z.string()).default([]),
    /** Subjects inside it, so that "neet biology" finds NEET. */
    covers: z.array(z.string()).default([]),
    /** Cover drawing. Without it, the exam's drawing is used. */
    art: z.string().optional(),
    /** In paise: 10000 is ₹100. Razorpay takes ₹1 or more. */
    price_paise: z.number().int().min(100).default(10000),
    sittings: z
      .array(
        z.object({
          /** URL part, e.g. 2024-09-09-shift-1 */
          slug: z.string().regex(/^[a-z0-9-]+$/),
          year: z.number().int().min(1950).max(2100),
          held_on: z.coerce.date().optional(),
          /** Shift, set or paper label, e.g. "Shift 1", "Set A", "Paper 2". */
          label: z.string().optional(),
          question_count: z.number().int().positive().optional(),
          sections: z.array(z.string()).default([]),
          preview: z
            .object({
              image: z.string().optional(),
              questions: z.array(z.string()).default([]),
            })
            .default({ questions: [] }),
          files: z
            .array(
              z.object({
                type: fileType,
                lang: lang.default('en'),
                pages: z.number().int().positive().optional(),
                bytes: z.number().int().positive().optional(),
              }),
            )
            .min(1),
          /** Example rows for local testing. Left out of real builds. */
          example: z.boolean().default(false),
        }),
      )
      .default([]),
  }),
});

export const collections = { categories, bodies, exams, bundles };
