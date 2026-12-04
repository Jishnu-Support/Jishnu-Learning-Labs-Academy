# Jishnu Learning Labs

Jishnu Learning Labs is a multi-organization learning platform. Each organization has isolated users and data. Checkpoint 1A delivers the tenant-aware database/authentication foundation, organization registration, and approval flows. Checkpoint 1B adds Tutor management, student/Tutor directories, and protected notes. Checkpoint 2A adds tenant-scoped courses, topics, student enrollment, and course-linked notes. Student Portal SP1 adds question-bank management, practice history, published assessment snapshots, timed attempts, and results.

## Requirements

- Node.js 24 and npm for local development
- Local PostgreSQL listening on port 5432
- Windows PowerShell
- Docker is optional for production deployment; it is not required for local development
- No Redis or BullMQ

## Local databases

Create these databases in pgAdmin:

- `jishnu_learning_labs` for development
- `jishnu_learning_labs_test` for tests; keep it separate and disposable

Do not reset or manually edit either database. Prisma migrations manage schema changes. Migrations are forward-only and preserve existing data. The multi-tenant migration backfills existing tenant records into a legacy organization instead of deleting existing data.

## Environment setup

From PowerShell in the repository root:

```powershell
if (-not (Test-Path .\server\.env)) { Copy-Item .\server\.env.example .\server\.env }
if (-not (Test-Path .\client\.env)) { Copy-Item .\client\.env.example .\client\.env }
```

Edit `server/.env` with the local PostgreSQL connection strings. Set `DATABASE_URL` to `jishnu_learning_labs` and `TEST_DATABASE_URL` to `jishnu_learning_labs_test`. Keep both URLs and JWT secrets private. `REQUIRE_ENROLLMENT_APPROVAL=false` allows students to enroll immediately; set it to `true` to create pending enrollments for Tutors to approve. Generate two different JWT secrets (at least 32 characters) with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Put each result in a different JWT secret variable. Set `REQUIRE_ORG_APPROVAL=false` for immediate activation (the default); set it to `true` only when organization registrations should wait for Super Admin approval. `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and `SUPER_ADMIN_PASSWORD` configure the platform administrator. Keep the password in a private environment variable or Easypanel secret; do not commit it. `SEED_PASSWORD` controls the other development accounts. `NOTE_STORAGE_DIR` defaults to `storage/notes` and `TUTOR_STORAGE_DIR` to `storage/tutors` under the server working directory; configure private absolute directories if needed. The example values are local development identifiers only.

Tutor AI question generation is optional. To enable it, set `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, and `AZURE_OPENAI_DEPLOYMENT` together in `server/.env`; `AZURE_OPENAI_API_VERSION` defaults to `2024-10-21`. Keep the API key private. If these values are blank, the app still runs and the generation endpoint reports that the feature is not configured.

## Install, migrate, and seed

```powershell
Set-Location "D:\Learning labs"
npm install
npm run prisma:generate --workspace server
Set-Location .\server
npx prisma migrate deploy
Set-Location ..
npm run db:seed --workspace server
```

Before applying pending migrations, back up the target database and verify that the backup can be restored. `migrate deploy` applies forward-only pending migrations without resetting or dropping application tables. If Prisma reports a migration error, stop and investigate; do not reset the database. The seed is idempotent and prints its development-only credentials and organization codes; it does not delete old records.

## Run locally

Open two PowerShell terminals in `D:\Learning labs`.

Terminal 1:

```powershell
npm run dev:server
```

Terminal 2:

```powershell
npm run dev:client
```

Open `http://localhost:5173`. All portals share that host:

- Student: `/student/login`
- Tutor: `/tutor/login` (existing Instructor accounts are converted to Tutors by the forward-only migration)
- Org Admin: `/org-admin/login`
- Super Admin: `/super-admin/login`

The old `/staff/*` web routes redirect to the corresponding `/tutor/*` route. `/instructor/*` routes are removed. Deprecated Instructor registration and login API endpoints return HTTP 410; existing Instructor accounts are converted to Tutors by the forward-only migration. The client uses the same-origin `/api` path. Vite proxies it to the local API on port 4000 during development, so browser login and API requests stay on the frontend host. For a single-domain deployment, configure the platform's reverse proxy to serve the frontend and forward `/api` to the backend; keep `VITE_API_URL=/api`. The API health endpoint is available at `http://localhost:4000/api/health` during local development.

## Docker and EasyPanel deployment

The root `Dockerfile` provides production `web`, `api`, and one-shot `migrate` targets. `compose.yaml` runs the web app, API, PostgreSQL, and forward-only Prisma migration service together. Docker is only an optional deployment path; the Windows local-development workflow above remains unchanged.

Before the first deployment, take a restorable backup of any existing database. Create a root `.env` from `docker.env.example`, then set strong, unique values for both JWT secrets and the PostgreSQL password. Keep `.env` private; it is ignored by Git. Set `DATABASE_URL` to the same database credentials, with special characters in the password URL-encoded. Generate the PII encryption key with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Set `CLIENT_URL` to the exact public HTTPS origin assigned in EasyPanel. Production rejects the `MOCK` payment provider, so configure Razorpay test credentials for staging or live credentials for real payments. Do not run the development seed against production.

Deploy `compose.yaml` through EasyPanel and route the public domain to the `web` service on port 80. The API (port 4000) and PostgreSQL are internal-only. The Compose migration service runs `prisma migrate deploy` before the API starts; it does not reset or seed the database. Keep both named volumes (`postgres_data` and `app_storage`) persistent, and maintain independent database backups. The application stores private uploads on disk, so run one API replica unless storage is moved to a shared object-storage adapter.

The API image includes LibreOffice Writer and Impress for DOC/DOCX/PPTX page conversion. Nginx serves the built Vite SPA, proxies `/api` and its WebSocket/SSE traffic to the API, and allows uploads up to 600 MB to accommodate the configured 500 MB video limit. EasyPanel should terminate HTTPS at its proxy; secure auth cookies are enabled when `NODE_ENV=production`. `TRUST_PROXY_HOPS=2` trusts the EasyPanel ingress and the Nginx proxy in this Compose topology; adjust it only if the number of trusted proxy hops changes.

Build the images locally (optional):

```powershell
docker build --target api -t jishnu-learning-labs-api .
docker build --target web -t jishnu-learning-labs-web .
```

## Video, audio, and YouTube media

Tutors can upload and manage media for their assigned courses; Org Admins can manage all media for their organization. File uploads are streamed to private storage outside the client web root, validated by extension, MIME type and file signature, then processed by the server's background worker. The uploader can preview, edit, publish, unpublish and soft-delete media. A draft can be resumed after a file is selected. Published file media plays through authenticated routes. YouTube links may be Public or Unlisted; YouTube content is not protected by the platform and can be accessed or shared outside the student viewer.

`server/.env.example` documents the media configuration:

- `MEDIA_STORAGE_DIR` defaults to `storage/media` under the server working directory. Use a private path outside any public web root.
- `MEDIA_STORAGE_QUOTA_GB` defaults to 10 GB per organization.
- `MAX_VIDEO_MB` defaults to 500 MB and `MAX_AUDIO_MB` to 100 MB.
- `KEEP_ORIGINAL_MEDIA` defaults to `true`; set it to `false` to remove the source after successful processing.
- `MEDIA_PROCESSING_MAX_ATTEMPTS` defaults to 3.
- `TUTOR_STORAGE_DIR` defaults to `storage/tutors`; profile photos remain outside the web root and are served only through authenticated routes.

Install dependencies and apply the forward-only schema migration before starting the server:

```powershell
Set-Location "D:\Learning labs"
npm install
npm run prisma:generate --workspace server
Set-Location .\server
npx prisma migrate deploy
Set-Location ..
npm run dev:server
```

In another PowerShell terminal, start the frontend with `npm run dev:client`. To generate and queue small local video/audio samples for the seeded `jll-demo` courses, run `npm run media:sample` after seeding. The script is safe to rerun and does not delete media or other database data.

Video processing uses bundled FFmpeg to create HLS renditions and a thumbnail; audio is normalized to AAC/M4A. Production deployments need a compatible FFmpeg binary on the server or a managed media service such as Mux, Cloudflare Stream, or AWS MediaConvert. The media storage adapter is isolated behind a streaming-capable interface so a private object-storage adapter can replace local disk. Do not expose the media storage directory through a static web server; playback and encryption keys are available only through authenticated API routes. YouTube playback uses an embedded `youtube-nocookie` player; it does not provide platform watermarking or DRM protection.

## CP-5 Tutor profile and notifications

The Tutor portal uses the `/tutor/*` web routes. Existing `/staff/*` web routes redirect to matching Tutor routes; Instructor web routes are removed. Org Admins review Tutor registrations at `/org-admin/tutors/pending`. Existing Tutor IDs such as `STF-1001` are retained and continue to work for login; newly created Tutor IDs use the `TUT-` prefix. Tutor profiles support a bio, expertise, and a private photo. In-app notifications are available from the bell and `/notifications`; the authenticated event stream has polling fallback. Notification preferences are configurable in My Profile. The scheduler uses node-cron and a database lock; multi-server production deployments need a distributed queue. Email delivery is disabled; ask before configuring SMTP.

## Brand theme and welcome intro

The client uses the Jishnu Learning Labs brand palette, shared logo, responsive portal styling, and a seven-second welcome intro. `VITE_INTRO_MODE` in `client/.env` controls when it plays: `every-load` (default) plays on each full page load and after every successful login, `once-per-session` plays only once in the browser session, and `after-login-only` plays only after successful login. It does not replay on in-app route changes, API calls, or tab refocus. The app and authentication checks continue loading behind the intro. Skip appears after one second, and Escape also skips it.

The intro uses the OWNER copy (“Welcome to Jishnu Learning Labs”) for Super Admin, the platform-owner organization, unknown organization codes, and as the fallback. Other organizations see the PARTNER copy (“Powered by Jishnu Learning Labs”). The organization is selected from the current user's organization, the `?org=code` URL query, the last tenant organization saved in `localStorage` (`jll-last-org-code`), then the default OWNER variant. To optionally show “Welcome to {organization name}” on partner intros, set `SHOW_PARTNER_ORG_NAME=true` in `server/.env` and `VITE_SHOW_PARTNER_ORG_NAME=true` in `client/.env`. The public `/api/public/brand` response discloses only the variant and, when enabled, the partner name; unknown codes return the default OWNER response shape.

The forward-only platform-owner migration adds a unique owner flag. The seed marks `jll-demo` as platform owner when no conflicting owner is set; it stops rather than changing a different organization's owner. To change it, sign in as Super Admin, open **Organizations**, choose **Set as platform owner**, and confirm. The transaction unsets the previous owner and records audit entries.

Sound is synthesized locally with the Web Audio API by default. `client/src/lib/brand-config.ts` contains the intro copy, shared animation/sound cue timings, and these options:

- `INTRO_SOUND_ENABLED` enables or disables intro sound.
- `INTRO_SOUND_SOURCE` is `synth` by default. Set it to `file` to use `client/public/brand/intro-chime.mp3`; a missing or unreadable file falls back to the synth.
- `INTRO_REQUIRE_TAP` defaults to `false`. Set it to `true` to require the branded Enter button, which starts the animation and sound from the same user gesture.

Browsers may block audio started without a user gesture. When that happens, the intro continues silently and offers a “Tap for sound” control; later cues are synchronized to the current point in the animation. The mute preference is stored in browser `localStorage` under `jll-intro-sound`. Reduced-motion mode uses a short fade and does not play audio.

Only use an intro audio file that you own or are licensed to use, and keep its license and attribution with the asset. Do not add a third-party audio file without confirming its redistribution and commercial-use terms.

## Seed accounts and production Super Admin bootstrap

The development seed creates a platform administrator with `SUPER_ADMIN_USERNAME` (default `JIT_Admin`) and `SUPER_ADMIN_EMAIL` (default `admin@jishnu.local`). It uses `SUPER_ADMIN_PASSWORD` when set. Other seeded accounts use `SEED_PASSWORD`, or `JishnuDevOnly!2026` if unset. The seed prints its development-only credentials and organization codes in PowerShell. Do not run the development seed in production.

For a deployed server, set `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and `SUPER_ADMIN_PASSWORD` in Easypanel. After the application is deployed and migrations have completed, run this one-time command in the app container:

```powershell
npm run super-admin:bootstrap --workspace server
```

This command creates or updates only the Super Admin account, writes an audit entry, and never prints the password. Set the password as an Easypanel secret; the repository does not contain a production password.

For local development only, set `VITE_SHOW_DEMO_LOGINS=true` in `client/.env` to show the matching demo account and a fill-in button on each login page. Keep `VITE_DEMO_PASSWORD`, `VITE_DEMO_SUPER_ADMIN_USERNAME`, and `VITE_DEMO_SUPER_ADMIN_PASSWORD` in sync with the seed settings in `server/.env`. The credential panel is hidden from production builds; never use demo credentials outside local development.

| Portal | Sign-in identifier | Organization code |
|---|---|---|
| Super Admin | `SUPER_ADMIN_USERNAME` (default `JIT_Admin`) or `SUPER_ADMIN_EMAIL` | Not required |
| Org Admin | `orgadmin@jll-demo.local` | `jll-demo` |
| Tutor | `tutor1@jll-demo.local` (`STF-1001`), `tutor2@jll-demo.local` (`STF-1002`) | `jll-demo` |
| Student | `STU-1001` through `STU-1006` | `jll-demo` |
| Northstar Org Admin | `orgadmin@northstar.local` | `northstar-academy` |
| Northstar Tutor | `tutor@northstar.local` (`STF-2001`), `tutor2@northstar.local` (`STF-2002`) | `northstar-academy` |
| Northstar Students | `STU-1001`, `NST-2002` | `northstar-academy` |

The same `STU-1001` exists in both organizations to demonstrate tenant-scoped IDs. Both demo organizations are active and have Tutor accounts. Tutor seed email identifiers changed from `staff1@jll-demo.local`, `staff2@jll-demo.local`, and `pending-staff@jll-demo.local` to the `tutor1@jll-demo.local`, `tutor2@jll-demo.local`, and `pending-tutor@jll-demo.local` addresses shown in the seed output. Northstar Tutor emails changed from `staff@northstar.local` and `staff2@northstar.local` to `tutor@northstar.local` and `tutor2@northstar.local`. Rerunning the seed updates these matching accounts in place; it preserves their records, passwords, and existing `STF-` IDs.

## Registration and approval flow

- An organization registers at `/organizations/register`. By default, registration activates it immediately, creates its Org Admin, and displays its unique organization code. `REQUIRE_ORG_APPROVAL=true` restores a pending Super Admin approval flow.
- Super Admin monitors organizations at `/super-admin/organizations` and can suspend or reactivate them. Organization summaries show role counts only, not internal student records.
- Self-registering Tutor accounts are approved by the Org Admin of the same organization.
- Students are approved by Tutors in the same organization; Tutors are approved by the Org Admin. The Super Admin does not approve individual tenant accounts.
- Only approved accounts can sign in. Pending, rejected (including the reason), and suspended accounts receive distinct messages.
- Super Admin accounts are created only by the seed script.
- Students have one active session; signing in again revokes the earlier session.
- Approval, rejection, and account creation actions are written to `AuditLog`.
- Student approval routes are backend-protected; Students and unassigned Tutors receive 403 responses.
- Organization registration is rate-limited per IP and rejects duplicate organization email. Add email verification and CAPTCHA before production use.

## Checkpoint 1B organization modules

- **Create Tutor** is Org Admin-only. Created accounts are approved, receive a temporary password once, and are required to change it at first sign-in. The API blocks other authenticated actions until the password is changed.
- **Student Details** is available to Org Admins and Tutors. Search matches Student ID and name; results are tenant-scoped, filterable, and paginated. Student detail shows safe profile fields plus the last 10 successful login timestamps. Org Admins can suspend/reactivate students; Tutors are read-only.
- **Tutor Details** is available to Org Admins and Tutors. Search matches Tutor ID and name; results are tenant-scoped, filterable, and paginated. Org Admins can edit, suspend, and reactivate Tutors.
- **Publish Notes** is available to Org Admins and Tutors. Each can create and publish notes; Org Admins can manage any organization note, while non-admin authors can edit, unpublish, or soft-delete only their own notes. Tutors see published notes and their own drafts.
- Note attachments are limited to PDF, PNG, JPG, and WEBP, at most 20 MB, and the extension must match the MIME type. DOC/DOCX/PPT/PPTX files must be converted to PDF before uploading.
- Local files are stored outside the client web root in `NOTE_STORAGE_DIR`; all views and downloads use authenticated routes. The `StorageService` abstraction is the replacement point for a private S3 or Cloudflare R2 adapter.
- Students see only published notes. Their viewer streams attachments inline through an authenticated endpoint, renders PDFs with PDF.js and images in-page, overlays the student's name and ID on every page, and omits download/print controls. View events are recorded. Browser controls cannot fully prevent screenshots or saving; the watermark and viewer restrictions are deterrents. DRM would be a stronger future option.

## Teaching Library and Reference Books

Teaching Library materials and Reference Books are stored outside the client web root and delivered through authenticated, role- and organization-scoped routes. Supported uploads are PDF, DOC, DOCX, PPTX, JPG/JPEG, and PNG (up to 20 MB); Reference Books continue to accept PDF uploads. Office files are saved first, then converted to PDF asynchronously. Saving or publishing does not require LibreOffice. If conversion is unavailable or fails, the original remains saved and published, and the viewer offers an authenticated download with a “Preview not available” notice.

Expert Sessions support Google Meet, Zoom, Microsoft Teams, other HTTPS links, and an in-platform Jitsi room. External meeting links open in a new tab; they are not embedded because conferencing providers commonly block iframe use. Set `JITSI_DOMAIN` in `server/.env` to the Jitsi hostname (default `meet.jit.si`). For the public Jitsi service, the tutor should open the room first so they are the first participant and receive moderator privileges. Use a configured authenticated Jitsi deployment for stronger moderator guarantees in production.

Install LibreOffice to enable inline Office previews: `brew install --cask libreoffice` on macOS, or `sudo apt-get install libreoffice` on Debian/Ubuntu. On Windows, install LibreOffice normally. The server auto-detects common installation paths and `soffice`/`libreoffice` on `PATH`, and logs whether it found a usable executable at startup. To specify a non-standard location, set `LIBREOFFICE_PATH` in `server/.env` (for example, `C:\Program Files\LibreOffice\program\soffice.exe` on Windows, or `/Applications/LibreOffice.app/Contents/MacOS/soffice` on macOS).

To restore per-recipient rows for campaigns that were already published before delivery fan-out was fixed, run `npm run notifications:backfill --workspace server` once. The operation is idempotent and does not reset or delete notification data.

Tutors and students receive only assigned/published materials allowed by their organization, course, tutor, or group access. Existing Reference Books without assignments remain unchanged and visible to administrators in the Unassigned Books section, but are not available to Tutors or students until assigned. Super Admin platform materials are read-only to organization users and require explicit organization/course/tutor/group assignments.

The secure viewer requests one server-rendered, watermarked PNG page at a time; original storage URLs and paths are not returned. It provides page navigation and zoom and applies browser-level deterrents for printing, copying, context menus, and tab/window deactivation. Browsers cannot reliably prevent operating-system screenshots, camera capture, or external recording; watermarks and these controls discourage misuse but are not DRM or a guarantee against capture.

## Student profile privacy

- Students may update their profile and view their own profile photo. Org Admins can view the full profile and masked identity numbers through tenant-scoped Student Details; Tutors see only student name, Student ID, education level, and active-course progress. The Super Admin cannot access individual student identity data.
- Aadhaar collection is optional and should be enabled only where legally permitted and necessary. Set `ENABLE_AADHAAR_FIELD=false` to disable collection. Aadhaar and APAAR values are encrypted with AES-256-GCM using `PII_ENCRYPTION_KEY`; production startup refuses to run without a valid base64-encoded 32-byte key. Generate a local development key with `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"` and place it in the ignored `server/.env`. Never commit the key or reuse the example value.
- Identity values are masked in normal responses. Revealing one requires the student's password (or an Org Admin's password and reason) and writes an audit entry containing the actor, student, and field but not the value. Never place identity numbers in logs, notifications, audit metadata, or CSV exports.
- Collect Aadhaar only when legally permitted and necessary; comply with the Digital Personal Data Protection Act and applicable rules. Obtain verifiable parent/guardian consent where required for minors. Document a deletion-on-request process and remove optional identifiers when consent is withdrawn or deletion is requested, subject to applicable retention obligations.

## Student and Tutor registration

- Both registration forms retain the organization code, account ID, and password required by the existing tenant-aware sign-in flow, and collect the applicant's name, contact, email, parents' names, optional identity numbers, interested course, and Terms & Conditions acceptance.
- Student registrations select a published course with an Org Admin-configured first-month registration fee. The application remains `Pending Payment` until the Org Admin records the offline payment; payment confirmation automatically approves and activates the Student account, enabling login immediately. Use the registration status page in the same browser session to view the fee and status. Rejected, paid registrations may be refunded offline by the Org Admin, with the refund reason audited. This registration payment is separate from ongoing Tutor-specific subscription renewals in Pay My Fee.
- Tutor registrations continue to be reviewed by Org Admins. The course selector uses published courses belonging to the entered organization; course interest is saved as a registration-time subject/course label and does not enroll the applicant.
- Aadhaar remains optional and may be disabled with `ENABLE_AADHAAR_FIELD=false`. Aadhaar and APAAR collection is available only when encryption is configured and the applicant separately consents. Values are encrypted at rest and shown only masked to authorized Org Admins; Tutors never see student identity numbers.
- Student registrations are approved automatically when payment is recorded; Tutor registrations continue to be reviewed by Org Admins. The Super Admin does not approve individual tenant accounts. Tutor review remains available for legacy pending Student accounts. Rejection reasons are optional and appear in the applicant's sign-in status message.

## Checkpoint 2A courses and enrollment

- Org Admins manage courses for their organization; Tutors can manage only courses assigned to them. Course codes are unique within each organization.
- Course pages support Tutor assignment as faculty, planned hours and completion rules, topic creation/reordering/coverage, publishing, archiving, student search, and linked notes.
- Students can browse only published courses in their organization, enroll, view course progress and notes, and drop active enrollment. Enrollment approvals are optional and default off through `REQUIRE_ENROLLMENT_APPROVAL`.
- The seed provides 12 published courses per demo organization: SAP101, ENG101, TAM101, MAT101, SOC101, SCI101, PY101, CPP101, JAV101, JS101, HTML101, and CSS101. Each has subject-specific practice questions for single- and multiple-answer MCQ, True/False, Match, and Fill in the blanks, plus a published assessment, linked notes, and demo enrollment/progress. Course fixture seeding is additive and idempotent: it preserves existing course, topic, enrollment, note, and user edits; an existing course's status alone is restored to PUBLISHED.

## Student Portal SP1: Practice Q/A and assessments

- Org Admins manage learning content for their organization; Tutors can manage content only for their assigned courses. Students cannot access teacher management APIs.
- The question bank supports MCQ single/multiple, True/False, Match, Fill in the blanks, and short answers. CSV import reports errors per row; Match questions are entered in the form. Questions use soft deletion and have a read-only View action.
- Tutors and Org Admins can create topic/difficulty-scoped Practice Sets from bank questions, preview question types and answers, and publish or unpublish sets. Students see only published sets for actively enrolled courses; their set attempts use the same answer-checking and history flow as random practice.
- Students can practice only courses they are actively enrolled in. Practice is unlimited and never contributes to assessment grades. The server reveals the correct answer and explanation only after a practice answer is submitted.
- Publishing an assessment stores an immutable question snapshot. Each student has a server-timed attempt with autosaved answers, attempt limits, availability dates, and randomized questions/options when configured. Assessment grading and result release are server-side.
- Assessment Reports are available to Org Admins and Tutors for published/closed assessments. Tutors see reports for assigned courses and only students who selected them. Reports include filters, status tabs, summary metrics, student attempt history, CSV export, and a print view. Students cannot access reports.
- The Tutor workspace shows only assigned courses and students with an active enrollment who selected that Tutor; Tutor course pages, session attendance, assessment results, and Study Materials apply the same scope. Tutor profile ratings are shown inside My Profile, with student identities anonymized.
- Course assessment creation supports manual MCQs and optional Azure OpenAI generation. AI output is validated server-side and must be reviewed before a draft is saved and published.
- Grading: MCQ single/multiple and True/False require an exact normalized answer; short answers and fill-in blanks are trimmed and case-insensitive. Fill-in blanks award equal partial credit per correctly answered blank. Match questions award equal partial credit per correctly matched pair. Practice feedback is immediate; assessment answers are withheld until results are released and answer review is allowed.

## API endpoints

- `POST /api/organizations/register`
- `GET /api/super-admin/organizations` (summary list and optional `?search=`; does not expose student records)
- `GET /api/super-admin/organizations/pending` (approval-mode registrations)
- `POST /api/super-admin/organizations/:organizationId/approve`
- `POST /api/super-admin/organizations/:organizationId/reject`
- `POST /api/super-admin/organizations/:organizationId/suspend` and `/reactivate`
- `POST /api/auth/students/register`, `/api/auth/tutors/register`
- `GET /api/auth/registration-options?organizationCode=&role=STUDENT|TUTOR` (published courses; student options require an Org Admin-configured registration fee)
- `POST /api/auth/students/registration-status` (status-token protected; reports only course fee, payment, and account state)
- `POST /api/auth/students/login`, `/api/auth/tutors/login`
- Deprecated `/api/auth/instructors/register` and `/api/auth/instructors/login` return HTTP 410.
- `POST /api/auth/org-admin/login`, `/api/auth/super-admin/login`
- `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/org-admin/tutors/registrations?status=PENDING|APPROVED|REJECTED`
- `POST /api/org-admin/tutors/:userId/approve` and `/reject`
- `GET /api/tutor/registrations?status=PENDING|APPROVED|REJECTED`
- `POST /api/tutor/registrations/:studentId/approve` and `/reject`
- `GET /api/payments/registration?status=PENDING|PAID|REFUNDED` (Org Admin only; tenant-scoped offline registration payments)
- `PUT /api/payments/registration/:paymentId/confirm` and `/refund` (Org Admin only; audited)
- `GET /api/students` (scoped to the authenticated organization)
- `GET /api/students?search=&status=&page=&pageSize=`
- `GET /api/students/:studentId` (safe profile and last 10 successful login timestamps)
- `POST /api/students/:studentId/suspend` and `/reactivate` (authorized organization staff)
- `GET /api/tutors?search=&status=&page=&pageSize=` and `GET /api/tutors/:userId`
- `POST /api/tutors` (Org Admin creates an approved Tutor account; temporary password returned once)
- `PATCH /api/tutors/:userId`, `POST /api/tutors/:userId/suspend`, and `/reactivate` (Org Admin)
- `POST /api/auth/change-password` (required for Tutors created with temporary passwords)
- `GET /api/notes?search=&subject=`, `POST /api/notes`, `PATCH /api/notes/:noteId`, `DELETE /api/notes/:noteId`
- `POST /api/notes/:noteId/publish` and `/unpublish`
- `GET /api/notes/:noteId/view` (authenticated inline viewer; student access only to published notes)
- `GET /api/notes/:noteId/download` (Org Admin and Tutor only)
- `GET /api/courses`, `POST /api/courses`, `GET /api/courses/:courseId`, and `PATCH /api/courses/:courseId` (Org Admin or assigned Tutor)
- `GET /api/courses/faculty`, `POST /api/courses/:courseId/publish`, `POST /api/courses/:courseId/archive`
- `POST /api/courses/:courseId/topics`, `PATCH /api/courses/:courseId/topics/reorder`, and `PATCH /api/courses/:courseId/topics/:topicId`
- `GET /api/courses/:courseId/enrollments?search=` and `POST /api/courses/:courseId/enrollments/:enrollmentId/approve`
- `GET /api/student/courses/browse?search=`, `GET /api/student/courses/enrolled`, `GET /api/student/courses/:courseId`
- `POST /api/student/courses/:courseId/enroll` and `/drop`
- `GET/POST /api/learning/teacher/practice-sets`; `GET/PATCH/DELETE /api/learning/teacher/practice-sets/:setId`
- `GET /api/learning/student/practice-sets`, `POST /api/learning/student/practice-sets/:setId/start`
- `GET /api/learning/reports`, `/api/learning/reports/export.csv`, `/api/learning/reports/students/:studentId?assessmentId=...` (Org Admin and Tutor; tenant-scoped)

Access and refresh tokens are sent only in httpOnly cookies. Every tenant login requires an organization code; Super Admin login does not.

The authenticated `GET /api/notifications` and `/api/notifications/events` endpoints provide in-app notifications and live updates. Notification preferences, read state, and deletion are also tenant-scoped.

## Test and quality checks

Apply pending migrations to the dedicated test database before running tests:

```powershell
Set-Location "D:\Learning labs\server"
$testLine = Get-Content .env | Where-Object { $_ -match '^TEST_DATABASE_URL=' } | Select-Object -First 1
$env:DATABASE_URL = $testLine.Substring('TEST_DATABASE_URL='.Length)
npx prisma migrate deploy
Remove-Item Env:DATABASE_URL
Set-Location ..
npm test
npm run lint
npm run typecheck
```

Server tests use `TEST_DATABASE_URL`, create uniquely named fixtures, and remove only those fixtures. Never point it at the development database.

## Checkpoint scope

- 1A: multi-tenant schema/migration, authentication, organization registration, approval flows, seed, and tests.
- 1B: Create Tutor with forced first-login password change, Student/Tutor Details, and Publish Notes with private storage and student view-only protection.
- SP1: Practice Q/A and My Assessment (teacher question bank, assessment authoring/results, student practice and timed attempts).
- 1C: Expert Sessions and remaining final tests.
- 2A: tenant-scoped Courses, topics, enrollment, linked notes, and seeded assessment/practice examples. Course tests use the dedicated test database.

The Jitsi implementation planned for 1C is a basic live-class integration; it is not DRM and cannot prevent screen recording or screenshots. Production camera and microphone access requires HTTPS. The public Jitsi Meet service does not provide platform-managed room authentication, so an unguessable room name is a deterrent rather than provider-side access control.
