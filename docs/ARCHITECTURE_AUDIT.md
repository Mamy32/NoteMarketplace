# Phase 1: Architecture audit (7 Dec 2026)

## What the repository contained

| Area | Finding |
| --- | --- |
| Framework | React 18.3 + TypeScript 5.9, built with Vite 5, styled with Tailwind 3 and a custom design system (`tailwind.config.js`, `src/index.css`: ink / paper / coral / mint / sun, Bricolage Grotesque + Inter). |
| Routing | A small hash router (`src/lib/router.tsx`) with a route table in `App.tsx`. No React Router. |
| State | One `localStorage` store (`src/store/store.ts`, key `bombanotes:v3`) holding library, bookmarks, orders, a simulated Student Pass, listings and a demo profile ("Nadia Pramesti"). |
| Data | 21 hard-coded notes (`src/data/notes1.ts`, `notes2.ts`) for 17 real BINUS course codes, with invented seller names and hand-written sample pages. |
| Payments | Simulated: clicking "Pay" created a `DEMO-0001` order and a 30-day pass locally. |
| Uploads | File name and size only; nothing was stored. "Pending review" listings never changed state. |
| Downloads | A PDF generated in the browser from the sample pages. |
| Backend / database | None. |
| Tests | 20 Vitest + Testing Library flow tests against the localStorage store. |
| Deployment | Vercel static site (`note-marketplace.vercel.app`), git remote `Mamy32/NoteMarketplace`. |

What worked and was kept: the visual identity, layout shell, generated covers (`Cover.tsx`), icons, toasts, form `Field` component, formatting helpers and the hash router.

What could not ship as-is: every number, name and note came from the browser, so nothing persisted across devices, anyone could "pay", and the marketplace showed invented sellers.

## Decisions

1. **Keep the React app, add `server/`.** The frontend stays at the repository root so the existing Vercel project keeps deploying. The API is a separate Node service (Railway or Render).
2. **Same-origin API through a Vercel rewrite.** The browser only ever talks to `https://<app>/api/*`; Vercel forwards to the API. Session cookies are therefore first-party (`__Host-` prefixed, `HttpOnly`, `Secure`, `SameSite=Lax`) and are not blocked as third-party cookies. In development Vite proxies `/api` the same way.
3. **Server-side sessions, not JWTs in localStorage.** A random 256-bit token lives in the cookie; only its SHA-256 is stored in the `Session` table, so sessions can be listed, expired (30-day absolute, 7-day idle) and revoked.
4. **CSRF:** origin check plus a signed double-submit token (`X-CSRF-Token`) on every state-changing request. The Duitku webhook is exempt (server-to-server, signature-verified).
5. **Uploads go directly to Supabase** with a signed upload URL for a key the server generated (`notes/<noteId>/<uuid>.<ext>`). This avoids proxy body limits and keeps the API light. After upload the API downloads the object and verifies the real bytes (PDF header + parse, DOCX/PPTX ZIP structure, macro check, size), hashes it, rejects exact duplicates from other authors, and builds a watermarked preview of the first pages for PDFs. Nothing is trusted from the client: not the MIME type, the path or the owner.
6. **Access rules live in one function** (`server/src/services/access.ts`): admin, owner, free, purchase, or an active Student Pass. Every read/download URL is minted only after this check and expires in minutes.
7. **Payments are never granted from the browser.** Access is created only by a Duitku callback whose MD5 signature and merchant code verify, whose amount matches the stored price, and which a fresh `transactionStatus` call confirms. The PENDING → PAID transition is a conditional update inside the same database transaction that creates the purchase or subscription, so duplicate callbacks cannot double-fulfil.
8. **Prisma 7 with the `pg` driver adapter** (no Rust query engine at runtime). Migrations are committed SQL and are applied by `prisma migrate deploy`.
9. **No fabricated data.** Production seeds only reference data (university, faculties, categories, subjects, real course codes). Sample accounts exist only in development, use the reserved `.test` domain and are labelled `[SAMPLE]`. Ratings, download counts, sales and dashboard numbers are database queries.
10. **Open resources are linked, not re-hosted.** Each has its license, attribution and a live link check; only `VERIFIED` entries are shown.

## Data model (summary)

`User` 1–1 `Profile` (university, faculty, major, student ID) · `Session` · `EmailToken` · `University` → `Faculty` → `Course` ↔ `Subject` (via `CourseSubject`) → `Category` · `Enrollment` (user ↔ course) · `Note` (author, course, subject, status DRAFT/PENDING/APPROVED/REJECTED/ARCHIVED, FREE/PREMIUM, price, soft delete) → `NoteFile` (ORIGINAL/PREVIEW, storage key, sha256) · `Tag`/`NoteTag` · `ResourceSource` → `Resource` · `Favorite` · `NoteView` · `Download` · `Payment` → `Purchase` / `Subscription` · `PaymentWebhookEvent` · `Review` · `Notification` · `Report` · `AuditLog` · `PlatformSetting`.

Financial rows (`Payment`, `Purchase`, `Subscription`, `Download`) use `ON DELETE RESTRICT`; deleting an account anonymises the user instead of deleting history.
