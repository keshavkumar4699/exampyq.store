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

The first limit you will meet is the number of files. Every paper is 10 of them
(a page in each language and a preview picture), and the free plan takes
20,000, which is about 1,900 papers. `npm run deploy` warns you in time. The
next plan costs $5 a month and takes 100,000.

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
scripts/             Adding papers, share pictures, database tables, publishing.
integrations/        Build steps: the Worker's list of papers, the "page not
                     found" pages per language, and the security policy.
public/_headers      Security and caching rules for every page and file.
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
`node -v`). Every command below works in PowerShell on Windows too.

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

Create the local database tables, then start the site at http://localhost:4321:

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

The site works before you have any keys: visitors are told that sign-in and
payments are not open yet. To try those too, put the two public IDs in `.env`
and Razorpay's two test secrets in `.dev.vars`.

The bundle files contain a few example rows (`example: true`) so the pages
have something to show. They appear only when `.env` has
`PUBLIC_SHOW_EXAMPLES=1`, and never on the live site. The first real paper for
the same date takes the place of an example row; delete the others whenever you
like.

## Add papers

Each command checks the PDF, stamps a small `exampyq.store` footer on every
page, uploads it to the private bucket, makes a preview picture of the first
page, picks the first two questions as a free preview, and adds the file to the
bundle's YAML.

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

Files that a buyer could not open (damaged, locked with a password, not a PDF)
and dates that do not exist are refused. A paper that is already there is not
overwritten unless you add `--replace`. For every option, such as `--year` when
there is no exact date, or `--dry-run` to see what would happen:

```bash
npm run upload -- --help
```

Scanned PDFs have no text, so their free preview is the picture of the first
page. If you want questions on the page as well, for visitors and for Google,
type them under `preview.questions` in the YAML.

Then publish with `npm run deploy`.

### A new exam or stage

Copy a file in `src/data/exams/` or `src/data/bundles/<exam>/` and change it.
Three things make it easy to find and nice to share:

- `aliases` are other names people type for it, in any script. `covers` in a
  bundle lists the subjects inside it, so a search for "maths" finds it.
- Names need only `en` when the words are in `src/i18n/terms.json`, the shared
  word list for exams ("Tier 1", "Physics", "Set A"). Otherwise add the other
  languages in the YAML, or the word to the list.
- `npm run pictures -- <exam>` draws the picture shown when someone shares a
  link to it.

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

The site is an online store that looks like an exam. Each mark has one meaning,
so keep it for that:

| Mark | Means | Class in `src/styles/global.css` |
| --- | --- | --- |
| Written and ringed in red pen | A price, and nothing else | `.price` |
| Red tick, red double underline | What you get; the headline's key words | `.tick`, `.underlined` |
| Yellow highlighter | "Free", and the Buy button | `.free`, `.btn-buy` |
| Filled bubble | The option you chose, or a finished step | `.option`, `.bubble` |
| Green rubber stamp | Paid for | `.stamp` |
| Two sheets under a card | A bundle | `.pile` |
| Row of black marks | The edge of a page header, and "loading" | `.rule`, `.loading-bar` |

The pen strokes are small SVG files in `src/assets/pen/`. The colours are at the
top of the stylesheet. `scripts/pictures.mjs` draws the same marks on the share
pictures, and `public/favicon.svg` is the drawing all icons are made from.

The typeface is [Anek](https://github.com/EkType/Anek), under the SIL Open Font
License (`src/assets/fonts/OFL.txt`). The files are cut down from the
`@fontsource-variable/anek-*` packages with `pyftsubset` and
`fonttools varLib.instancer`: the Latin one keeps weights 400 to 800 and widths
100 to 125, and each Indian script keeps one weight for headings only. The body
text in those scripts uses the font already on the phone or computer. Prices use
Kalam Bold by the Indian Type Foundry, under the same license, cut down from
`@fontsource/kalam` to the digits, ₹ and `, . / +`.

## Go live

Do these once, in this order. Google and Razorpay can wait: without them the
site runs, and tells visitors that sign-in or payments are not open yet.

1. **Domain.** Add exampyq.store to your Cloudflare account, and set the two
   nameservers it gives you at the company where you bought the domain.
2. **Sign in to Cloudflare** from this folder:

   ```bash
   npx cf auth login
   ```

3. **Database and storage.** First open R2 in the Cloudflare dashboard (Storage
   & databases) and finish its sign-up; it is free up to 10 GB, but Cloudflare
   wants a payment method on file. Then:

   ```bash
   npx cf r2 buckets create --name exampyq-papers
   ```

   ```bash
   npx cf d1 create --name exampyq
   ```

   Paste the database ID that the second command prints into `D1_DATABASE_ID`
   in `cloudflare.config.ts` (it is not secret), then create the tables:

   ```bash
   npm run db:migrate
   ```

4. **Your details.** Fill in `legalName` and `address` in `src/site.config.ts`,
   and read the policy pages: they are promises you make. Razorpay checks them
   before it allows real payments. Make sure mail to support@exampyq.store
   reaches you: Cloudflare forwards it for free (Compute, Email Service, Email
   Routing).
5. **Secrets.** The first deploy needs them; Cloudflare keeps them afterwards.

   ```bash
   cp .secrets.example .secrets
   ```

   Put 64 random characters after `SESSION_SECRET=`. This makes them:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

6. **Publish.** This runs the tests, builds the site without the example
   papers, sends it to Cloudflare, and says what is still missing:

   ```bash
   npm run deploy
   ```

   To rehearse it without publishing, use `npm run deploy -- --dry-run`. On the
   live site, https://exampyq.store/api/health shows what is set up.
7. **Four settings** in the Cloudflare dashboard, under exampyq.store:
   - SSL/TLS, Edge Certificates: turn on Always Use HTTPS.
   - DNS: add a proxied `AAAA` record named `www` with the address `100::`.
     Then Rules, Redirect Rules: use the template "Redirect from WWW to root".
   - Security, Security rules: create a rate limiting rule for a URI path that
     starts with `/api/`: 50 requests in 10 seconds for one IP address, then
     block. It stops one computer from using up the free 100,000 requests a day.
   - Security, Settings: leave Bot Fight Mode off. It can block Razorpay's
     payment messages, and it cannot make an exception for them.
8. **Google sign-in.** In Google Cloud Console, APIs & Services, Credentials,
   create an OAuth client ID of type "Web application". Add
   `https://exampyq.store` and `http://localhost:4321` as authorised JavaScript
   origins. Put the client ID in `.env` as `PUBLIC_GOOGLE_CLIENT_ID`.
9. **Razorpay**, first with the test keys:
   - Put the key ID in `.env` as `PUBLIC_RAZORPAY_KEY_ID`, and the key secret
     in `.secrets`.
   - Payments, Settings, Capture: set payments to be captured automatically.
     The site captures them itself if this is off, but automatic is simpler.
   - Ask Razorpay's support to turn on UPI QR codes; they are off for new
     accounts. Until then, computers show Razorpay's own payment window instead
     of our QR.
   - Webhooks: add `https://exampyq.store/api/webhooks/razorpay` with the events
     `payment.captured`, `order.paid` and `qr_code.credited`. Choose a secret
     for it, and put the same one in `.secrets`.

   Run `npm run deploy` again, buy a bundle with the test UPI ID, and check
   that it opens in the library. Then put the live key ID, key secret and
   webhook secret in the same places and deploy once more.
10. **Google Search.** Add exampyq.store in Google Search Console and submit
    `https://exampyq.store/sitemap.xml`.

## Keep it running

- **Is it up?** Point any free uptime monitor at
  `https://exampyq.store/api/health`. It answers with an error when the database
  or the paper storage cannot be reached.
- **What went wrong?** Cloudflare dashboard, Workers & Pages, exampyq,
  Observability. Payment problems are written there with the order number.
- **Which papers do people ask for?** Open the database in the dashboard
  (Storage & databases, D1, exampyq, Console) and run:

  ```sql
  SELECT sample_query, lang, count FROM paper_requests ORDER BY count DESC LIMIT 50;
  ```

- **After a refund** in the Razorpay dashboard, take the bundle back, as the
  refund policy says. In the same console, with the payment ID from Razorpay:

  ```sql
  DELETE FROM entitlements WHERE order_id = (SELECT id FROM orders WHERE razorpay_payment_id = 'pay_XXXX');
  UPDATE orders SET status = 'refunded' WHERE razorpay_payment_id = 'pay_XXXX';
  ```

  When someone paid twice for one order, refund the second payment (the one the
  log calls "extra payment") and leave the bundle where it is.
- **Undo a mistake in the database.** Cloudflare keeps the last 7 days:

  ```bash
  npx cf d1 time-travel restore <database-id> --timestamp 2027-01-31T10:00:00+05:30
  ```

- **Updates.** Once a month, look for packages with known security problems,
  then run the checks below and deploy:

  ```bash
  npm audit fix
  ```

## Translations

The interface text in `src/i18n/strings/`, the exam word list in
`src/i18n/terms.json` and the names and summaries in `src/data/` were drafted
for all nine languages. Have a native speaker of each read them before launch.
Policy pages are English only.

## Checks

```bash
npm test
```

```bash
npm run check
```

`npm test` covers search ranking, translations, the catalogue, the upload and
deploy scripts, sessions, Google tokens, Razorpay signatures, and the order and
unlocking logic against the real database schema. `npm run check` type-checks
everything. Both also run on GitHub for every pull request.
