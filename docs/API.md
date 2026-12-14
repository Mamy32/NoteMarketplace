# API reference

Base path: `/api`. JSON in, JSON out.

- Success: `{ "data": … }`, lists add `"meta": { "page", "pageSize", "total", "totalPages" }`.
- Error: `{ "error": { "code": "SNAKE_CASE", "message": "Human readable", "details"?: [{ "path", "message" }] } }`.
- Auth: session cookie (`__Host-bn_session` in production). State-changing requests also need `X-CSRF-Token` (from `GET /auth/csrf`).
- Pagination: `?page=1&pageSize=20` (max 50 unless noted).
- Access legend: **P** public · **A** logged in · **V** logged in + verified email · **C** contributor or admin · **AD** admin.

## Auth

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET | `/auth/csrf` | P | Issues the CSRF cookie and returns the token |
| POST | `/auth/register` | P | `fullName, email, universityId, facultyId, major, studentId?, password, confirmPassword`. Creates a STUDENT, sends verification email, starts a session. `409 EMAIL_TAKEN` |
| POST | `/auth/login` | P | `email, password`. `401 INVALID_CREDENTIALS`, `403 ACCOUNT_SUSPENDED`. Rotates the session |
| POST | `/auth/logout` | P | Revokes the current session |
| GET | `/auth/me` | A | Current user, profile, subscription status, unread notifications |
| POST | `/auth/verify-email` | P | `token` (single use, 24 h) |
| POST | `/auth/resend-verification` | A | Rate limited |
| POST | `/auth/forgot-password` | P | `email`. Always `{ sent: true }` |
| POST | `/auth/reset-password` | P | `token, password, confirmPassword`. Revokes all sessions |
| GET | `/auth/sessions` | A | Active sessions |
| DELETE | `/auth/sessions/:id` | A | Revoke one of your sessions |
| POST | `/auth/sessions/revoke-others` | A | Sign out other devices |

## Users

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET / PATCH | `/users/me` | A | Profile fields only (`fullName, universityId, facultyId, major, studentId, bio`); unknown fields such as `role` are rejected |
| PATCH | `/users/me/password` | A | `currentPassword, newPassword`. Signs out other devices |
| POST | `/users/me/become-contributor` | V | `acceptTerms: true` |
| DELETE | `/users/me` | A | `password`. Anonymises the account, keeps financial history |
| GET / PUT | `/users/me/enrollments` | A | PUT `{ courseIds: [] }` |
| GET | `/users/me/downloads`, `/users/me/purchases`, `/users/me/history` | A | Paginated |
| GET | `/users/:id/public` | V | Public contributor profile |

## Catalog (public)

`GET /catalog/summary` (live counts + Student Pass price) · `GET /universities` (with faculties) · `GET /universities/:id/faculties` · `GET /categories` (with subjects and live counts) · `GET /subjects?category=` · `GET /subjects/:slug` · `GET /courses?q&universityId&subjectId&categoryId` · `GET /courses/:id` · `GET /courses/:id/subjects`

## Resources

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET | `/resources` | V | `q, category, subject, courseId, type`. Only `VERIFIED` resources |
| GET | `/resources/:id` | V | |

## Notes

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET | `/notes` | V | Marketplace. `q, category, subject, courseId, universityId, authorId, semester, language (id/en/id-en), access (free/premium), sort (relevance/newest/popular/rating), page, pageSize≤48`. APPROVED only |
| GET | `/notes/mine` | V | Your notes, any status |
| GET | `/notes/:id` | V | Approved notes for everyone; drafts/pending for the author and admins. Includes `viewer.access` |
| POST | `/notes` | C | Creates a DRAFT: `title, description, courseId, subjectId, semester, academicYear (2025/2026), language, tags[], accessType, price, coverPalette` |
| PATCH | `/notes/:id` | author | Editing an APPROVED note sends it back to PENDING |
| DELETE | `/notes/:id` | author, AD | Soft delete; buyers keep access |
| POST | `/notes/:id/submit` | author | `confirmRights: true`; needs a verified file |
| POST | `/notes/:id/files` | author | `fileName, mimeType, sizeBytes` → `{ fileId, upload: { url, method, encoding, headers } }` |
| POST | `/notes/:id/files/:fileId/complete` | author | Verifies the uploaded bytes. `422 FILE_REJECTED` with the reason |
| GET | `/notes/:id/preview` | V | 5-minute signed URL of the watermarked preview (PDF only) |
| GET | `/notes/:id/read` | V + access | 5-minute signed URL of the full PDF. `403 ACCESS_REQUIRED` |
| POST | `/notes/:id/download` | V + access | Records the download, returns a 60-second signed URL |
| GET / PUT / DELETE | `/notes/:id/reviews` | V | PUT `{ rating 1–5, comment? }`; only after a download or purchase |
| POST | `/notes/:id/reports` | V | `reason (COPYRIGHT/PLAGIARISM/INAPPROPRIATE/INACCURATE/SPAM/OTHER), details?` |

## Favorites

`GET /favorites` · `POST /favorites/:noteId` · `DELETE /favorites/:noteId` (V)

## Dashboards

`GET /dashboard/student` (V) · `GET /dashboard/contributor` (C) · `GET /dashboard/admin` (AD). All numbers are database queries.

## Payments and subscriptions

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET | `/payments/methods?purpose=SUBSCRIPTION` or `?purpose=NOTE_PURCHASE&noteId=` | V | Amount is computed on the server. `503 PAYMENTS_NOT_CONFIGURED` without Duitku credentials |
| POST | `/payments/checkout` | V | `purpose, noteId?, paymentMethod` → `{ paymentUrl, merchantOrderId, … }`. Reuses an open checkout for the same item |
| POST | `/payments/webhook` | Duitku | `application/x-www-form-urlencoded` callback. Signature + merchant + amount + status check; idempotent |
| GET | `/payments/history` | A | |
| GET | `/payments/order/:merchantOrderId` | A (owner) | Used by the return page |
| POST | `/payments/:id/refresh` | A (owner) | Re-checks a pending payment with Duitku |
| GET | `/subscriptions/me` | A | Status, paid-through date, price, history |

## Notifications

`GET /notifications?unread=true` · `POST /notifications/:id/read` · `POST /notifications/read-all` (A)

## Admin (AD)

| Method | Path | Notes |
| --- | --- | --- |
| GET / PATCH | `/admin/users`, `/admin/users/:id` | Search, change role/status (suspend revokes sessions). Cannot change yourself |
| GET | `/admin/notes/pending`, `/admin/notes?status=` | Moderation queue |
| GET | `/admin/notes/:id` | Full detail, files, 10-minute review URL, reports |
| POST | `/admin/notes/:id/approve` · `/reject` `{reason}` · `/archive` `{reason}` | Notifies the author, audit-logged |
| GET / POST | `/admin/reports?status=`, `/admin/reports/:id/resolve` | `action: DISMISS / RESOLVE / RESOLVE_AND_ARCHIVE`, `resolution` |
| POST / PATCH / DELETE | `/admin/universities`, `/admin/faculties`, `/admin/categories`, `/admin/subjects`, `/admin/courses` | Reference data; deletes refuse when still in use |
| GET | `/admin/resources?status=`, `/admin/payments?status=`, `/admin/audit-logs` | |
| GET / PATCH | `/admin/settings` | `subscriptionPrice, subscriptionDays, commissionRate, minNotePrice, maxNotePrice` |

## Health

`GET /health` → `{ status, database, time }`. No versions, hosts or configuration.
