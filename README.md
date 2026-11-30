# BombaNotes

Your campus knowledge, all in one place. A clickable frontend prototype of a student-notes marketplace for Indonesian CS students.

> Pilot prototype. Courses and course codes are real BINUS University courses (checked against curriculum.binus.ac.id). Pricing and validation numbers come from the Entrepreneurship Hatchery deck. The pilot has not launched, so every note shows no reviews and no downloads. Seller names and note pages are samples. Payments are simulated. There is no backend, login or real file upload.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Other commands:

```bash
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
npm run typecheck  # TypeScript only
npm test           # 20 end-to-end flow tests (Vitest + Testing Library)
```

Requires Node 18+. Fonts (Bricolage Grotesque, Inter, JetBrains Mono) load from Google Fonts; the app falls back to system fonts offline.

## Demo flows

**Buyer:** Home → search "Database" → open *Database Technology — SQL & Normalization Guide* → read preview → Unlock with Pass → Pay Rp25,000 and unlock → success → Read note or Download PDF → My Library (shows "Pass").

**Seller:** Sell notes → fill basics → content (topics, PDF, cover) → price + rights checkbox → review → Submit → "Your note has been submitted for review." (Pending review) → Seller dashboard.

Use **Profile → Reset demo data** to return to the starting state.

## Where things live

| Need to change | File |
| --- | --- |
| Pass price (Rp25,000), period, commission %, creator pool maths, validation numbers | `src/config.ts` (one place; subscribe, sell, dashboard and copy all read it) |
| Notes, creators, categories, universities, preview pages | `src/data/` |
| Saved state (library, bookmarks, recents, listings, draft, profile) | `src/store/store.ts` → `localStorage` key `bombanotes:v3` |
| Search, filters, sorting | `src/lib/search.ts` |
| Demo PDF download | `src/lib/download.ts` |
| Routes (hash router) | `src/App.tsx`, `src/lib/router.tsx` |
| Cover art (CSS/SVG, no images) | `src/components/Cover.tsx` |
| Design tokens | `tailwind.config.js`, `src/index.css` |

## Real data in this version

- **Courses:** 21 notes across 17 real BINUS courses, e.g. COMP6047 Algorithm and Programming, COMP6048 Data Structures, COMP6799 Database Technology, CPEN6247 Computer Networks, MATH6031 Calculus, COMP6577 Machine Learning, ENTR6486 Entrepreneurship Hatchery.
- **Validation (deck):** 20 student interviews; 20/20 survey respondents said they would pay Rp25,000/month (stated, not yet paid). Pilot: one BINUS course. Market: 50,000+ BINUS students.
- **Not real yet:** seller names, note page content and the demo student profile.

## Revenue model shown in the product

- One subscription: **Student Pass, Rp25,000 per 30 days**. It unlocks, reads and downloads every Pass note. Free notes stay free.
- BombaNotes keeps 15% of Pass revenue. The other 85% (Rp21,250 per subscriber) goes into a creator pool.
- Creator earnings shown on the dashboard are an **estimate**: the pool is split per download, assuming 5 downloads per subscriber per month (Rp4,250 each). It is not a real per-sale price.
- Cancelling keeps access until the period ends. When the Pass expires, Pass notes lock again and show "Renew Pass".

## Known prototype limits

- Uploaded PDFs are not stored. Only the file name and size are saved (the UI says so).
- Notes show hand-written sample pages, not real PDFs. "Download PDF" generates a PDF in the browser from those sample pages only, not the creator's full document.
- Payment and the 30-day Pass are simulated. There is no auto-renew or real charge.
- "Pending review" listings never go live; there is no moderation.
- Ratings, downloads and seller earnings are all zero until the pilot launches. Nothing is paid out.
- State lives in one browser's `localStorage`; it does not sync across devices.
