# KaziSphere

**Work. Earn. Get Paid.**

KaziSphere is a centralized Kenyan marketplace for online and offline jobs. Job creators fund the full job budget into escrow when they publish, job seekers apply and complete the work, and each worker is paid individually after approval. The platform also includes a KSH wallet, a Cash In / Cash Out funding marketplace run by approved Funding Providers, a shared credit economy, an Ad Manager for promoted jobs, a unified file upload system, a dispute system and a transaction Explorer.

KaziSphere is **not** a blockchain platform. There are no smart contracts, crypto wallets, seed phrases or on-chain components. All money lives in a PostgreSQL double-entry ledger.

## Features

**Marketplace**
- Jobs Market with search, filters, sorting and pagination (Meilisearch + Qdrant)
- Online categories (web, design, writing, transcription, voice-over and more) and offline tasks (delivery, cleaning, errands, data collection and more)
- Per-job counters: required, accepted, completed, remaining positions, total and remaining escrow
- Promoted Jobs page and boosted placement above normal results

**Jobs and escrow**
- Full job budget locked in escrow at publish
- One independent escrow allocation per worker, each with its own state
- Creator approval or admin dispute resolution is the only way to release funds

**Uploads (PDF/documents, images, video and audio)**
- One unified upload and attachment system used everywhere: job creation, worker proof of work, disputes, Cash In / Cash Out proof, messages and profiles
- Supports PDF and other common document formats, images, video and audio
- Drag-and-drop, click and mobile file picker, multiple files, progress bars, pause, resume, retry, cancel and background uploads
- In-app preview for every type: PDF viewer, image gallery, video player and audio player with waveform
- Validation, duplicate detection, virus scanning and signed-URL access
- Admin tools to view, download, delete, moderate and audit uploads

**Wallet and credits**
- KSH wallet with transfers by email or username
- One shared credit wallet for applying, posting and advertising (1 credit = KSh 5)
- 10 free credits on signup and 10 every month for active users

**Cash In / Cash Out**
- Deposit and withdraw through approved Funding Providers
- Every transaction passes through escrow, and the provider approves release
- Proof of payment can be uploaded as an image or PDF
- Providers manage their cash-in and cash-out rates, plus FloatLink, M-Pesa and bank details
- Providers apply from the Cash In / Cash Out page (KSH 5,000 fee + KSH 5,000 collateral)

**Ad Manager**
- Credit-budgeted campaigns priced per 1,000 impressions (KSh 200)
- Fair rotation, automatic expiry, unused-credit refunds, extensions and analytics

**Admin**
- Provider approval, disputes, fraud alerts, KSH supply and burn, credit dashboard
- Admin-only Revenue page with a per-source breakdown and transfers into the admin wallet

## Supported Upload Types

| Type | Formats (configurable allow-list) |
| --- | --- |
| PDF and documents | PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, ODT, RTF, TXT, CSV |
| Images | JPG, PNG, WEBP, GIF, HEIC |
| Video | MP4, MOV, WEBM, AVI, MKV, 3GP |
| Audio | MP3, WAV, M4A, AAC, OGG, OPUS, FLAC, WEBM audio, AIFF |

**Where uploads are used**

| Area | Who uploads | What |
| --- | --- | --- |
| Create / edit job | Job creator | Job image, instructions, training material, voice briefs, reference files |
| Work submission | Worker | Deliverables and proof of work of any supported type |
| Disputes | Creator, worker | Evidence files |
| Cash In / Cash Out | User, provider | Payment proof and receipts (image or PDF) |
| Messages | Participants | Attachments of any supported type |
| Profile | User | Photo and portfolio files |

**Upload behaviour**
- Resumable uploads (tus) with pause, resume, retry and cancel
- MIME-type verification by file content, not just extension
- Per-type maximum size limits, configurable by admin
- Duplicate detection by file hash
- Virus and malware scanning before a file becomes available
- Permission-based access through short-lived signed URLs

**Metadata and previews**
- All files: name, type, size, upload date, uploaded by
- Images: dimensions, optimized thumbnails (Sharp)
- Video: duration, resolution, poster frame
- Audio: duration, bitrate, sample rate, format, interactive waveform
- PDF: page count and in-app viewer

**Players and viewers**
- Audio player: play, pause, stop, replay, seek bar, clickable waveform, current time and duration, buffer indicator, speed 0.5x to 2x, volume and mute, download, keyboard accessibility and mobile-friendly controls
- Video player with the same core controls and full-screen support
- Image viewer with zoom and gallery navigation

## Fees and Constants

| Item | Rule |
| --- | --- |
| Currency | KSH only. Maximum supply KSH 1,000,000,000,000 |
| Job escrow | Payment per worker × number of workers, debited at publish |
| Job Posting Fee | 2% of total job value, to platform revenue |
| Job posting credit | 1 credit per job |
| Job Completion Fee | 5% of the worker's gross allocation |
| Job application credit | 1 credit per application |
| Wallet transfer fee | 1%, paid by the sender on top |
| Cash In / Cash Out fee | 2%: 1% platform + 1% provider commission |
| Provider application | KSH 5,000 non-refundable fee + KSH 5,000 locked collateral |
| Collateral purchase | 10% discount (pay 90, receive 100) |
| Ad pricing | 40 credits per 1,000 impressions |
| Credits | Unlimited supply, never expire |

## How Money Moves

**Publishing a job** (5 workers × KSH 500):

| Account | Change |
| --- | --- |
| Creator wallet | − KSH 2,550 (KSH 2,500 budget + KSH 50 posting fee) |
| Job escrow | + KSH 2,500 |
| Platform revenue | + KSH 50 |
| Creator credits | − 1 credit (returned to the credit pool) |

**Approving one worker** (KSH 500 allocation):

| Account | Change |
| --- | --- |
| Job escrow | − KSH 500 |
| Worker wallet | + KSH 475 |
| Platform revenue | + KSH 25 |

If only 3 of 5 workers are approved, KSH 1,000 stays locked for the other two allocations until they are completed, cancelled under the rules, or resolved by an admin. Escrow is never redistributed to other workers.

**Cash In** (KSh 10,000): the user pays the provider outside the platform and uploads proof. An escrow is created and waits for the provider. On approval the user wallet is credited KSh 9,800, the platform receives KSh 100 and the provider commission wallet receives KSh 100. On rejection a reason is recorded and nothing is credited.

**Cash Out** (KSh 10,000): the wallet is debited into escrow immediately. The provider pays the user's FloatLink email outside the platform and approves. On rejection the full amount returns to the wallet.

All of this runs inside single database transactions with row locking and idempotency keys. Frontend code can never change balances.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Next.js, TypeScript, Tailwind CSS, shadcn/ui, Radix UI, Lucide, Framer Motion, Zustand, TanStack Query and Table, React Hook Form, Zod, Recharts, date-fns, Axios |
| Backend | Node.js, TypeScript, Fastify, Prisma |
| Database | PostgreSQL (financial source of truth) |
| Cache and queues | Redis, BullMQ |
| Events | Apache Kafka (KafkaJS) |
| Workflows | Temporal, XState |
| Real time | Socket.IO |
| Search | Meilisearch, Qdrant |
| Uploads | Uppy, tus-js-client, React Dropzone, Dropzone.js, FilePond, file-type, mime-types, MinIO (S3-compatible) |
| Media processing | Sharp (images), FFmpeg (video and audio), pdf.js (PDF preview) |
| Players | WaveSurfer.js, Peaks.js, Howler.js, HTML5 media APIs, Media Session API, music-metadata-browser |
| Money math | Decimal.js, Dinero.js |
| Security | Argon2, JOSE, Helmet, CORS, CSRF protection, rate limiting, ClamAV (virus scanning) |
| Email | Nodemailer |
| Logging and tests | Pino, Winston, Vitest, Playwright |

## Architecture

- **PostgreSQL is the source of truth.** Every KSH movement creates double-entry ledger entries.
- **Separate ledger accounts** for user wallets, admin wallet, job escrow, funding escrow, provider collateral, provider commission, provider float, platform revenue (by source), treasury, supply reserve and the credit pool. They are never mixed.
- **Privileged operations are backend-only:** release escrow, change supply, burn KSH, approve providers, resolve disputes, move revenue.
- **Workflows are idempotent and retry-safe** (Temporal), with scheduled work on BullMQ.
- **One storage architecture for all files.** PDFs, images, video and audio share the same upload pipeline, MinIO buckets, metadata table and attachment UI.
- **No payment APIs.** FloatLink, M-Pesa and bank details are display and instruction fields, and providers settle manually.

The stack flows as: Next.js web app → Fastify API (with Socket.IO for live updates) → PostgreSQL, Redis/BullMQ, Kafka and Temporal, with MinIO for files and Meilisearch/Qdrant for search.

## Getting Started

These steps assume a standard monorepo with Docker Compose for infrastructure. Adjust paths to your repository.

**Prerequisites:** Node.js 20+, pnpm (or npm/yarn), Docker and Docker Compose.

```bash
git clone <your-repo-url> kazisphere
cd kazisphere
pnpm install
cp .env.example .env
docker compose up -d
pnpm prisma migrate dev
pnpm prisma db seed
pnpm dev
```

The seed script should create the KSH supply record (maximum KSH 1,000,000,000,000), ledger accounts, job categories, default fee settings, upload type allow-lists and an admin user.

## Environment Variables

```bash
# App
NODE_ENV=development
APP_URL=http://localhost:3000
API_URL=http://localhost:4000

# Database and cache
DATABASE_URL=postgresql://kazisphere:password@localhost:5432/kazisphere
REDIS_URL=redis://localhost:6379

# Auth
SESSION_SECRET=change-me
JWT_SECRET=change-me

# Kafka and Temporal
KAFKA_BROKERS=localhost:9092
TEMPORAL_ADDRESS=localhost:7233

# Object storage (MinIO / S3-compatible)
S3_ENDPOINT=http://localhost:9000
S3_ACCESS_KEY=change-me
S3_SECRET_KEY=change-me

# Search
MEILI_HOST=http://localhost:7700
MEILI_MASTER_KEY=change-me
QDRANT_URL=http://localhost:6333

# Email
SMTP_HOST=localhost
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=no-reply@kazisphere.example

# Uploads (all admin-configurable)
UPLOAD_ALLOWED_DOCUMENTS=pdf,doc,docx,xls,xlsx,ppt,pptx,odt,rtf,txt,csv
UPLOAD_ALLOWED_IMAGES=jpg,jpeg,png,webp,gif,heic
UPLOAD_ALLOWED_VIDEO=mp4,mov,webm,avi,mkv,3gp
UPLOAD_ALLOWED_AUDIO=mp3,wav,m4a,aac,ogg,opus,flac,webm,aiff
MAX_DOCUMENT_UPLOAD_MB=50
MAX_IMAGE_UPLOAD_MB=20
MAX_VIDEO_UPLOAD_MB=500
MAX_AUDIO_UPLOAD_MB=100
VIRUS_SCAN_ENABLED=true
CLAMAV_HOST=localhost
CLAMAV_PORT=3310

# Platform configuration (admin-configurable)
JOB_POSTING_FEE_PERCENT=2
JOB_COMPLETION_FEE_PERCENT=5
WALLET_TRANSFER_FEE_PERCENT=1
FUNDING_FEE_PLATFORM_PERCENT=1
FUNDING_FEE_PROVIDER_PERCENT=1
CREDIT_VALUE_KSH=5
FREE_SIGNUP_CREDITS=10
FREE_MONTHLY_CREDITS=10
AD_CREDITS_PER_1000_IMPRESSIONS=40
PROVIDER_APPLICATION_FEE_KSH=5000
PROVIDER_COLLATERAL_KSH=5000
```

Never commit real secrets. Never expose MinIO credentials to the frontend; use signed URLs.

## Suggested Project Structure

```
kazisphere/
  apps/
    web/          # Next.js frontend
    api/          # Fastify backend
  packages/
    ledger/       # double-entry ledger, Decimal.js helpers
    workflows/    # Temporal workflows
    uploads/      # upload pipeline, validation, scanning, media processing
    shared/       # Zod schemas, types, constants
  prisma/
    schema.prisma
    seed.ts
  docker-compose.yml
  .env.example
  LICENSE
  README.md
```

## Roles and Permissions

| Role | Highlights |
| --- | --- |
| JOB_SEEKER | Search, apply (1 credit), upload proof of work of any supported type, receive KSH |
| JOB_CREATOR | Post jobs with attachments, fund escrow, accept workers, approve or dispute, run ad campaigns |
| FUNDING_PROVIDER | Set and publish rates, manage payment details and collateral, approve Cash In / Cash Out, earn 1% commission |
| ADMIN | Approve providers, resolve disputes, manage supply, credits, upload moderation and revenue |

A user can hold several roles. The Revenue page and revenue APIs are admin-only, enforced in the UI, the API and the database layer. Approved providers see "Approved Funding Provider" and the Provider Dashboard instead of the "Become a Funding Provider" button.

## API Overview

| Area | Base path |
| --- | --- |
| Auth, users, profiles | `/api/auth`, `/api/users`, `/api/profiles` |
| Jobs | `/api/jobs`, `/api/jobs/:id/applications`, `/escrow`, `/workers`, `/deliverables` |
| Wallet | `/api/wallet`, `/api/wallet/transfers` |
| Credits | `/api/credits`, `/api/credits/purchase`, `/api/credits/history` |
| Ads | `/api/ads/campaigns`, `/api/ads/campaigns/:id/extend`, `/api/promoted-jobs` |
| Escrow and disputes | `/api/escrow`, `/api/disputes` |
| Funding | `/api/funding/providers`, `/api/funding/cash-in`, `/api/funding/cash-out` |
| Providers | `/api/providers`, `/:id/rates`, `/:id/payment-details`, `/:id/collateral` |
| Uploads | `/api/uploads` (tus resumable, signed URLs), `/api/uploads/:id` (metadata, stream, download, delete) |
| Messaging, notifications | `/api/messages`, `/api/notifications` |
| Explorer | `/api/explorer` |
| Admin only | `/api/revenue`, `/api/admin` (including upload moderation and storage usage) |

`/api/funding/providers` is readable by every registered user but returns only admin-approved, active providers.

## Security

- Argon2 password hashing, HTTP-only session cookies, HTTPS, Helmet, CORS, CSRF protection
- RBAC on frontend, backend and database; admin MFA
- Zod validation on every input; rate limiting on auth, transfers, credits and uploads
- Idempotency keys on every financial operation to prevent double payments and replays
- Row locking and atomic transactions with automatic rollback
- Uploads: content-based MIME verification, per-type size limits, integrity checks, hash-based duplicate detection, virus and malware scanning, and signed URLs scoped to permitted users
- Audit logs for every privileged operation, including upload deletions and moderation
- Fraud monitoring: multiple accounts, fake jobs, repeated disputes, suspicious providers, credit farming, fake ad impressions and reused payment proofs

## Testing

```bash
pnpm test        # unit tests (Vitest)
pnpm test:e2e    # end-to-end (Playwright)
```

Priority test cases for the financial core:

- Publish: wallet debit = budget + 2% fee, escrow = budget, 1 credit used, rollback on any failure
- Approval: 5% fee, net payment to the worker, other allocations untouched
- Partial completion keeps the remaining escrow locked
- Wallet transfer credits the receiver and updates both histories, and rejects self, zero and duplicate transfers
- Cash In and Cash Out: approve, reject, expiry and idempotent re-approval
- Credits: signup grant, monthly grant without duplicates, purchase, application and posting deduction
- Ads: 40 credits per 1,000 impressions, expiry, refund and extension
- Supply never exceeds KSH 1 trillion, and balances never go negative
- Revenue endpoints reject non-admin users

Priority test cases for uploads:

- Each supported document, image, video and audio format uploads, previews and downloads correctly
- Files with a mismatched extension and MIME type are rejected
- Oversized files, duplicates and infected files are rejected
- Interrupted uploads resume and failed uploads retry
- Users can only access files they have permission to view

## Contributing

1. Create a feature branch from `main`.
2. Keep all money logic in the backend and covered by tests.
3. Use Decimal.js or Dinero.js for every calculation, never floating-point math for KSH or credits.
4. Route every new file type or attachment feature through the shared upload pipeline.
5. Open a pull request describing the ledger entries affected and any new fee types.

By contributing, you agree that your contributions are licensed under the MIT License below.

## License

This project is licensed under the MIT License.

```
MIT License

Copyright (c) 2026 KaziSphere

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

