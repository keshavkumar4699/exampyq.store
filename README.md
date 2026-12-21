# exampyq.store

Previous-year question papers for India's most popular exams. ₹100 buys a
bundle: every year of one exam stage (for school boards, one subject), with
answer keys and solutions where they exist, and later years free. Syllabus
pages and PDFs are free for everyone.

- Search-first home page, with in-browser search (typos, Hindi names, years).
- One-tap Google sign-in, ₹100 UPI payment by QR (computers) or UPI app
  (phones) through Razorpay, a status message at every step.
- 9 languages at launch: English, हिन्दी, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી,
  ಕನ್ನಡ, മലയാളം.
- 10 exams to start: CBSE Class 10 and 12, UPSC CSE, SSC CGL, SSC CHSL,
  JEE Main, JEE Advanced, NEET UG, RRB NTPC and GATE.

## What it costs to run

Everything runs on Cloudflare's free plans:

| Part | Free allowance |
| --- | --- |
| Pages (static HTML for every exam, bundle, paper and language) | Unlimited static asset requests |
| Worker (`/api/*`: sign-in, orders, webhook, paid files) | 100,000 requests a day |
| D1 database (users, orders, entitlements) | 5 GB |
| R2 bucket (paid PDFs) | 10 GB, no download fees |

The other costs are the domain and Razorpay's fee on each payment. Pages are
plain HTML, so most visits never reach the Worker; it runs only for sign-in,
payment, the library and reading a paper.

## How it fits together

```
src/data/            The catalogue, in YAML: categories, exam bodies, exams
                     (with syllabus outlines), and one file per bundle listing
                     its years and PDFs.
src/pages, views/    Static pages, prerendered at build time for every language.
src/i18n/strings/    Interface text, one JSON file per language.
src/styles/          The design system: colours, type and components.
src/lib/cover.ts     Draws the question-paper covers.
src/scripts/         Browser code: search, sign-in, the payment sheet, the
                     library and the PDF reader.
src/pages/api/       The Worker's endpoints.
src/server/          Worker logic: sessions, Google tokens, Razorpay, orders.
src/worker.ts        Worker entry: Astro plus a once-a-minute payment check.
migrations/          Database tables (D1).
scripts/upload.mjs   Adds a paper or a syllabus.
cloudflare.config.ts Worker name, domain, database, bucket and secrets.
```

A payment unlocks a bundle in whichever of three ways happens first:

1. Razorpay's webhook (`payment.captured`, `order.paid`, `qr_code.credited`).
2. On phones, Razorpay Checkout's signed success response.
3. A check every minute (and every few seconds while the payment sheet is
   open) that asks Razorpay about unpaid orders, in case the webhook is late.

Unlocking is idempotent, so a payment confirmed twice unlocks once. If a buyer
pays twice for one order (QR and app), the second payment is recorded in the
`payments` table and logged; refund it from the Razorpay dashboard.

## Run it on your computer

You need Node.js 22.23.4 or later (Astro 7.5 refuses older versions; check with
`node -v`).

```bash
npm ci
```

`npm ci` installs exactly the versions in `package-lock.json`. If an install is
interrupted, delete `node_modules` and run it again rather than `npm install`,
which can leave mismatched versions behind.

```bash
cp .env.example .env
```

```bash
cp .dev.vars.example .dev.vars
```

Fill in both files. For `SESSION_SECRET`, use 64 random characters, e.g. from:

```bash
openssl rand -hex 32
```

Create the local database tables, then start the site at http://localhost:4321:

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

The bundle files contain a few example rows (`example: true`) so the pages
have something to show. They appear only when `.env` has
`PUBLIC_SHOW_EXAMPLES=1`, never in a real build. Delete them once real papers
are in.

## Add papers

Each command stamps a small `exampyq.store` footer on every page, uploads the
PDF to the private bucket, makes a preview image of the first page, picks the
first two questions as a free preview, and adds the file to the bundle's YAML.

```bash
npm run upload -- paper.pdf --bundle ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1" --questions 100
```

```bash
npm run upload -- key.pdf --bundle ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1" --type answer-key
```

```bash
npm run upload -- paper-hi.pdf --bundle neet-ug/question-papers --date 2024-05-05 --lang hi
```

A syllabus (free, served as a plain file):

```bash
npm run upload -- --syllabus syllabus.pdf --exam ssc-cgl --lang hi
```

Run `node scripts/upload.mjs --help` for every option (`--year` when there is
no exact date, `--slug`, `--sections`, `--local`, `--dry-run`). The preview
image needs `pdftoppm` (poppler-utils). Scanned PDFs have no text, so add their
preview questions by hand under `preview.questions` if you want them.

Then publish with `npm run deploy`. New exams or stages are a new YAML file in
`src/data/exams/` or `src/data/bundles/<exam>/`; copy an existing one.

## Logos, drawings and colours

Every cover is built from three things in the YAML, so a new exam looks right
without any design work:

| What | Where it is set |
| --- | --- |
| Logo | `logo:` in `src/data/bodies.yaml`, naming a file in `public/logos/`. An exam with its own logo sets `logo:` in its own file. |
| Drawing | `art:` in an exam or bundle file, naming an `id` in `src/assets/art.svg`. |
| Colour | `color:` and `accent:` in `src/data/categories.yaml`. Text on `color` is black, so keep it light. |

Logos are WebP files, up to 360 px a side, with the empty margin cropped off.
`logo_source` records where each one came from. The JEE Advanced and GATE logos carry the
year, so replace them when the next year's exam is announced.

The logos belong to the exam bodies. If one asks you to stop using its logo,
delete its `logo:` line and the covers show its initials instead. To turn every
logo off, set `showLogos: false` in `src/site.config.ts`.

The typeface is [Anek](https://github.com/EkType/Anek), under the SIL Open Font
License (`src/assets/fonts/OFL.txt`). The files are cut down from the
`@fontsource-variable/anek-*` packages with `pyftsubset` and
`fonttools varLib.instancer`: the Latin one keeps weights 400 to 800 and widths
100 to 125, and each Indian script keeps one weight for headings only. The body
text in those scripts uses the font already on the phone or computer.

## Go live

1. **Domain.** Add exampyq.store to your Cloudflare account and switch the
   domain's nameservers at your registrar to the two Cloudflare gives you.
2. **Sign in to Cloudflare** from this folder:

   ```bash
   npx cf auth login
   ```

3. **Create the database and the bucket:**

   ```bash
   npx cf d1 create --name exampyq
   ```

   ```bash
   npx cf r2 buckets create --name exampyq-papers
   ```

   Paste the database ID that the first command prints into
   `D1_DATABASE_ID` in `cloudflare.config.ts` (IDs are not secret), then
   create the tables:

   ```bash
   npm run db:migrate
   ```

4. **Google sign-in.** In Google Cloud Console, APIs & Services, Credentials,
   create an OAuth client ID of type "Web application". Add
   `https://exampyq.store` and `http://localhost:4321` as authorised
   JavaScript origins. Put the client ID in `.env` as
   `PUBLIC_GOOGLE_CLIENT_ID`.
5. **Razorpay.**
   - Put the Key ID in `.env` as `PUBLIC_RAZORPAY_KEY_ID` (use test keys
     first, live keys once your account is activated).
   - Payments, Settings, Capture: set payments to be captured automatically.
     The site captures them itself if this is off, but automatic is simpler.
   - Ask Razorpay to enable QR Codes on your account if the dashboard does not
     show them.
   - Webhooks: add `https://exampyq.store/api/webhooks/razorpay` with the
     events `payment.captured`, `order.paid` and `qr_code.credited`, and
     choose a webhook secret.
6. **Policy pages.** Fill in `legalName` and `address` in `src/site.config.ts`.
   Razorpay reviews the About, Contact, Terms, Privacy, Refund and Delivery
   pages before activating live payments.
7. **Deploy:**

   ```bash
   npm run deploy
   ```

8. **Secrets.** After the first deploy, set the three secrets (the Worker's
   API returns errors until they are set):

   ```bash
   npx cf workers secrets update SESSION_SECRET --worker exampyq --text "$(openssl rand -hex 32)"
   ```

   ```bash
   npx cf workers secrets update RAZORPAY_KEY_SECRET --worker exampyq --text "<your Razorpay key secret>"
   ```

   ```bash
   npx cf workers secrets update RAZORPAY_WEBHOOK_SECRET --worker exampyq --text "<the webhook secret from step 5>"
   ```

9. **Test a real payment** with Razorpay test keys: buy a bundle, pay with
   the test UPI ID, and check the bundle opens in the library. Then switch to
   live keys, rebuild and deploy.

## Translations

The interface text in `src/i18n/strings/` was drafted for all nine languages
and needs a check by a native speaker of each before launch. Exam and syllabus
names live in the YAML files and fall back to English where a translation is
missing. Policy pages are English only.

## Checks

```bash
npm test
```

```bash
npm run check
```

`npm test` covers search ranking, translations, the catalogue, sessions,
Google tokens, Razorpay signatures, and the order and unlocking logic against
the real database schema. `npm run check` type-checks everything.
