# exampyq.store

Everything for one Indian exam on one page. ₹100 buys the exam's bundle: every
past question paper we have, all years and all subjects, with answer keys and
solutions where they exist, and later papers free. The same page lists books,
mock tests, courses and official websites, and has the syllabus, free for
everyone.

- In-browser search (typos, names in 9 languages, years, "ssc cgl books").
- One-tap Google sign-in, ₹100 UPI payment by QR (computers) or UPI app
  (phones) through Razorpay. Every step says what is happening and what comes
  next, and has its own small sound (there is a switch in the footer).
- After paying: a celebration, and one press downloads the whole bundle as a
  ZIP sorted by year.
- Papers are private, opened only for people who paid, and carry the buyer's
  email address on every page.
- 9 languages at launch: English, हिन्दी, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી,
  ಕನ್ನಡ, മലയാളം.
- 10 exams to start: CBSE Class 10 and 12, UPSC CSE, SSC CGL, SSC CHSL,
  JEE Main, JEE Advanced, NEET UG, RRB NTPC and GATE.

## What it costs to run

Everything runs on Cloudflare's free plans:

| Part | Free allowance |
| --- | --- |
| Pages (static HTML for every exam, paper and language) | Unlimited static asset requests |
| Worker (`/api/*`: sign-in, orders, webhook, paid files) | 100,000 requests a day |
| D1 database (users, orders, who owns what, sign-ins) | 5 GB, 100,000 written rows a day |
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
                     (with syllabus outlines), the papers of each exam
                     (papers/<exam>/<tier or subject>.yaml), and the links to
                     books, mock tests and courses (resources.yaml).
src/pages, views/    Static pages, prerendered at build time for every language.
src/i18n/strings/    Interface text, one JSON file per language.
src/styles/          The design system: colours, type and components.
src/lib/cover.ts     Draws the notebooks.
src/lib/stamp.ts     The line with the buyer's address in every PDF.
src/scripts/         Browser code: search, sign-in, the payment sheet, sounds,
                     the celebration, the library, downloads and the PDF reader.
src/pages/api/       The Worker's endpoints.
src/server/          Worker logic: sign-ins, Google tokens, Razorpay, orders,
                     sending papers.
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
2. Razorpay Checkout's signed success response, after asking Razorpay whether
   the money has arrived.
3. A check every minute (and every few seconds while the payment sheet is
   open) that asks Razorpay about unpaid orders, in case the webhook is late.

Unlocking is idempotent, so a payment confirmed twice unlocks once. If a buyer
pays twice for one order (QR and app), the second payment is recorded in the
`payments` table and logged; refund it from the Razorpay dashboard. A full
refund or a lost dispute locks the bundle again by itself.

## How papers are protected

- **Nothing to find.** Paid PDFs are only in a private storage bucket. The site
  has no address that leads to one except `/api/files/…`, and pages show no
  more than a paper's first page and first two questions.
- **Checked every time.** Each request for a file has to come with a sign-in
  that is still valid and belong to someone who owns that exam, looked up in
  the database at that moment. What the browser claims counts for nothing.
- **Only real money unlocks.** Payment messages must carry Razorpay's
  signature, the exact amount in rupees and an order of ours, and one payment
  can never unlock two orders.
- **Three devices.** An account works on 3 devices at once (`maxDevices` in
  `src/site.config.ts`). One more signs out the one unused for longest, so a
  shared password stops being useful. Signing out also kills copied cookies.
- **Signed copies.** Every page of every paid PDF shows the buyer's email
  address. The upload script leaves room for it and the Worker fills it in
  while the file is on its way. If a paper turns up on Telegram, open it: the
  last line on each page says whose copy it is.
- **Limits.** 4,000 files a day for one account, 20 new orders an hour.

What no website can do is stop someone who paid from passing on a file or
photographing the screen. The address on every page is there to make people
think twice, and to show you who did it. To close such an account's access:

```sql
DELETE FROM entitlements WHERE user_id = (SELECT id FROM users WHERE email = 'name@example.com');
DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'name@example.com');
```

Two rules keep this true. Never turn on public access or a public domain for
the R2 bucket, and never put a paid PDF in this repository, which anyone can
read (`.gitignore` refuses PDFs outside `public/syllabus/`, and the tests check
`public/`).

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

The paper files contain a few example rows (`example: true`) so the pages
have something to show. They appear only when `.env` has
`PUBLIC_SHOW_EXAMPLES=1`, and never on the live site. The first real paper for
the same date takes the place of an example row; delete the others whenever you
like.

## Add papers

Each command checks the PDF, makes room on every page for the buyer's address,
uploads it to the private bucket, makes a preview picture of the first page,
picks the first two questions as a free preview, and adds the file to the
exam's YAML. `--to` is the exam and the tier or subject the paper is from; all
of an exam's files are sold together.

```bash
npm run upload -- paper.pdf --to ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1" --questions 100
```

```bash
npm run upload -- key.pdf --to ssc-cgl/tier-1 --date 2024-09-09 --label "Shift 1" --type answer-key
```

```bash
npm run upload -- paper-hi.pdf --to cbse-10/science --year 2024 --label "Set 1" --lang hi
```

Mock tests, notes and books of your own go into the same bundle:

```bash
npm run upload -- mock.pdf --to ssc-cgl/mocks --year 2026 --label "Mock 1" --type mock-test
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

### Books, courses and mock tests on other websites

They are in `src/data/resources.yaml`: a name, who it is by, the link, whether
it is free, and the exams it is for. Open each link yourself before you publish
it. If you join a partner programme (Amazon's, for example), put your partner
link in `url`, and say so on the About page, which now promises that nobody
pays to be listed.

### A new exam

Copy a file in `src/data/exams/` and the folder `src/data/papers/<exam>/`, and
change them. `parts:` in the exam file names the files in that folder.
Three things make it easy to find and nice to share:

- `aliases` are other names people type for it, in any script. `covers` in a
  paper file lists the subjects inside it, so a search for "maths" finds it.
- Names need only `en` when the words are in `src/i18n/terms.json`, the shared
  word list for exams ("Tier 1", "Physics", "Set A"). Otherwise add the other
  languages in the YAML, or the word to the list.
- `npm run pictures -- <exam>` draws the picture shown when someone shares a
  link to it.

## The look

A stationery shop for exams: every exam is a notebook on a coloured desk, with
its logo on the label, a question paper behind it and a 2B pencil beside it. A
new exam needs no design work, only this:

| What | Where it is set |
| --- | --- |
| Logo | `logo:` in `src/data/bodies.yaml`, naming a file in `public/logos/`. An exam with its own logo sets `logo:` in its own file. |
| Notebook | `cover:` in the exam file: red, navy, sage, pink, cream or sky. |
| Desk | `color:` in `src/data/categories.yaml`. Navy text has to be readable on it. |

Logos are WebP files, up to 360 px a side, with the empty margin cropped off.
`logo_source` records where each one came from. The JEE Advanced and GATE logos carry the
year, so replace them when the next year's exam is announced.

The logos belong to the exam bodies. If one asks you to stop using its logo,
delete its `logo:` line and the notebooks show its initials instead. To turn
every logo off, set `showLogos: false` in `src/site.config.ts`.

Everything is drawn in CSS: see "The desk" in `src/styles/global.css`, with the
colours at the top of that file. `scripts/pictures.mjs` draws the same things on
the share pictures, and `public/favicon.svg` is the drawing all icons are made
from. In the interface texts, `*word*` is set in red italics and `_word_` under
a highlighter.

The sounds are made by the browser (`src/scripts/sound.ts`), so there are no
sound files. The celebration is a Lottie animation kept in
`src/assets/lottie/`, played by `lottie-web`. Visitors whose device asks for
less motion see neither moving pictures nor confetti.

Headlines are set in Instrument Serif, text in DM Sans, the notes in Kalam, and
headlines in Indian scripts in Noto Serif, all under the SIL Open Font License
(`src/assets/fonts/OFL.txt`) and cut down with `pyftsubset`. Body text in Indian
scripts uses the font already on the phone or computer.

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
     `payment.captured`, `order.paid`, `qr_code.credited`, `refund.processed`
     and `payment.dispute.lost`. Choose a secret for it, and put the same one in
     `.secrets`.

   Run `npm run deploy` again, buy a bundle with the test UPI ID, and check
   that it opens in the library. Then put the live key ID, key secret and
   webhook secret in the same places and deploy once more.
10. **Google Search.** This is what gets the site found, so do it on the first
    day. Add exampyq.store as a "Domain" property in
    [Google Search Console](https://search.google.com/search-console), and
    submit `https://exampyq.store/sitemap.xml` under Sitemaps. Then ask for
    each exam page under URL inspection, "Request indexing". Bing Webmaster
    Tools can copy all of it from Search Console in one step. New websites need
    weeks to rise: what helps most is real papers (each one is a page of its
    own in 9 languages) and links from places where students are.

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

- **Refunds.** Refund the payment in the Razorpay dashboard. The bundle leaves
  the buyer's library by itself when the refund goes through. When someone paid
  twice for one order, refund the second payment (the one the log calls "extra
  payment"), and the bundle stays. A part of the money back changes nothing.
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
deploy scripts, sign-ins, Google tokens, Razorpay signatures, the buyer's line in
every PDF, and orders, refunds and unlocking against the real database schema. `npm run check` type-checks
everything. Both also run on GitHub for every pull request.
