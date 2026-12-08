<p align="left">
  <img src="public/favicon.svg" alt="NotToday Logo" width="48" height="48" />
</p>

# NotToday — Three priorities. Everything else can wait.

<p>
  <img src="https://img.shields.io/badge/Netlify_Unwrapped-Track_2_%E2%80%A2_Work_Tools-D9481E?style=flat-square" alt="Netlify Unwrapped Track 2" height="20" />
  <img src="https://img.shields.io/badge/AI_Gateway-TypeSafe_Jev_%2B_OpenAI-14171E?style=flat-square" alt="Netlify AI Gateway Hybrid" height="20" />
  <img src="https://img.shields.io/badge/Database-Netlify_Postgres-0F766E?style=flat-square" alt="Netlify Database" height="20" />
  <img src="https://img.shields.io/badge/Stack-React_19_%E2%80%A2_Vite_8_%E2%80%A2_Tailwind_v4-334155?style=flat-square" alt="Tech Stack" height="20" />
  <img src="https://img.shields.io/badge/Vitest-64%2F64_Passing-0F766E?style=flat-square" alt="Vitest 64/64 Passing" height="20" />
</p>

> **Discipline is subtraction.** *The Morning Focus Bouncer for Async Teams.*

**NotToday** is a calm, guided morning gatekeeper for focused product and engineering teams. Before your workday begins, NotToday walks you through a **3-Step Guided Focus Ritual** (`Your Goal` → `Dump & Sort` → `Today's 3`), audits candidate tasks against your **Weekly Goal**, enforces a hard **3-slot Daily Plan**, parks scope creep into a zero-guilt **Icebox**, collects verifiable **Completion Notes & Proof Links**, and closes the loop at the end of the day with **Close My Day** wrap-up, teammate overlap detection, and role-aware handoff notifications—powered natively by **Netlify AI Gateway** (Hybrid **TypeSafe Jev** + **OpenAI `gpt-4.1-mini`**) and **Netlify Database**.

---

## Table of Contents

- [Why NotToday?](#why-nottoday)
- [Architecture](#architecture)
- [How to Use & Judge Testing Guide](#how-to-use--judge-testing-guide)
- [Core Workflows](#core-workflows)
- [Netlify Primitives](#netlify-primitives)
- [API Reference](#api-reference)
- [Database Schema](#database-schema)
- [Project Structure](#project-structure)
- [Local Development](#local-development)
- [Environment Variables](#environment-variables)
- [Testing & Quality Checks](#testing--quality-checks)
- [Post-Hackathon Roadmap (2027+)](#post-hackathon-roadmap-2027)

---

## Why NotToday?

Most task managers reward capturing *more* work—leaving teams with 20+ competing items every morning, invisible scope drift by noon, duplicate effort across roles, and checkboxes anyone can tick without proving anything shipped.

NotToday turns the workday into a **calm, verifiable loop**:

1. **Set one Weekly Goal** — a single measurable outcome that defines what matters this week.
2. **Dump & Sort before committing** — every candidate task is scored `0–100` (`ALIGNED`, `SCOPE_CREEP`, or `BUSYWORK`) with a 1-sentence reason, plus live **Teammate Claim & Related Badges** so you immediately see what teammates are already handling.
3. **Commit to 3 focus slots maximum** — locking `Today's 3` auto-parks unselected tasks into the **Icebox** and activates the **Midday Distraction Catcher** so stray ideas never derail your day.
4. **Ship with proof & finish cleanly** — marking a slot done records a **Completion Note** and optional **Proof Link** (`proof_url`, `proof_note`, `completed_at` in Postgres) and triggers **Role-Aware Downstream Handoff Nudges**. Finishing all 3 unlocks **Queue for Tomorrow** or a gated **`+1 Overtime Bonus`** (`≥85% ALIGNED`).
5. **Close My Day (EOD Wrap-Up)** — carry unfinished slots into tomorrow's queue or park them in the Icebox, detect teammate overlaps, and notify your **Team Room** automatically.

---

## Architecture

NotToday separates its **Interactive Demo** from **Live AI** and **AI Proof** so public visitors can explore the entire ritual at zero AI credit cost while judges can run live **Netlify AI Gateway** audits and real multi-user **Netlify Database** rooms in isolated sessions:

```mermaid
flowchart LR
  subgraph Client["Frontend (React 19 + Tailwind v4 — Warm Sunlit Paper UI)"]
    HOME["Home (/)<br/>Editorial Overview & Entry"]
    DEMO["Interactive Demo (/demo)<br/>Zero-cost Bouncer + 5 Role Scenarios + Simulate Team"]
    LIVE["Live AI (/live)<br/>Passcode-Gated Netlify AI Gateway (Isolated Session)"]
    PROOF["AI Proof (/ai-proof)<br/>Public Read-Only Postgres Audit Ledger"]
  end

  subgraph Functions["Netlify Functions (TypeScript)"]
    WS["/api/workspaces<br/>/api/manifests<br/>/api/icebox"]
    TEAM["POST /api/team-actions<br/>Assign, Revision, Bug Flag, Idea, Nudge"]
    EOD["GET/POST/PATCH /api/eod-wrapup<br/>Close My Day + Notifications"]
    LOGS["GET /api/proof-logs"]
    AUDIT["POST /api/bouncer-audit<br/>POST /api/ai-assist"]
    GUARD["Credit & Auth Guards<br/>401 x-admin-passcode<br/>429 Caps + 25s Deadline"]
  end

  subgraph Platform["Netlify Platform Primitives"]
    AIGW["Netlify AI Gateway<br/>Hybrid: TypeSafe Jev + OpenAI gpt-4.1-mini"]
    DB["Netlify Database<br/>PostgreSQL"]
  end

  DEMO --> WS
  DEMO --> EOD
  LIVE --> WS
  LIVE --> TEAM
  LIVE --> EOD
  LIVE --> AUDIT
  PROOF --> LOGS
  AUDIT --> GUARD
  GUARD --> AIGW
  GUARD --> DB
  WS --> DB
  TEAM --> DB
  EOD --> DB
  LOGS --> DB
```

---

## How to Use & Judge Testing Guide

### Scope of AI vs. Live Database
- **AI (`Netlify AI Gateway`)** powers the **Role-Aware Bouncer Audit** (`POST /api/bouncer-audit`) and the **3-Mode AI Copilot** (`POST /api/ai-assist`: `sharpen_goal`, `midday_triage`, `eod_brief`) on **`Live AI`** (`/live`).
- **Everything else**—Team Rooms (`Room Code` + optional hashed `room_passcode`), Weekly Goal updates, 3-slot Daily Plans, Icebox parking/restoring, **Completion Notes & Proof Links**, **`+1 Overtime Bonus`**, **Team Actions** (`Assign`, `Revision`, `Flag Bug`, `Share Idea`, `Nudge`), **`Close My Day`** EOD wrap-up, and **Role-Based Notifications**—runs on **live PostgreSQL (`Netlify Database`)**.

### 1. Trying the Full Morning & EOD Loop (`Demo` — `/demo`)
No login or passcode required. The default **`Demo Room`** resets cleanly on refresh so every visitor starts fresh:
1. Click **`Try Example Morning`** to load one of **5 randomized 4-role team scenarios** (Product Launch, Education Cohort, Engineering Infra, Growth Marketing, or Client Agency)—or enter your own Weekly Goal and tasks.
2. In **Step 2 (`Dump & Sort`)**, click **`Sort with AI Bouncer`**, notice teammate **`Taken / Related`** badges, and pick up to 3 aligned tasks.
3. In **Step 3 (`Today's 3`)**, lock your plan, mark tasks done with a **Completion Note** & **Proof Link**, or click **`All Done`** to try **Queue for Tomorrow** / **`+1 Overtime Bonus`**.
4. Open **`Team`** and click **`Simulate Team Update`** (Demo-only) to watch a scenario-matched teammate complete a task and fire a **Role-Aware Downstream Handoff Nudge** into **`Notifications`**.
5. Open **`Notifications`** to toggle **`For My Role`** vs **`All Team`**, customize your 4 notification preferences, or send a **`Leader Nudge`** when playing as `Team Leader`.
6. Click **`Close My Day`** to carry unfinished slots to tomorrow or park them in the Icebox and trigger the **Smart Teammate Overlap Detector**.

### 2. Testing Real Multi-User Sync (`Team Room` — Live Postgres)
1. Click the **`Demo Room`** (or **`Live AI Room`**) pill in the header → **`Create New Room`** with a custom **Room Code** (e.g. `judge-sprint-w50`), your name, and a role (e.g. `Team Leader`).
2. Open a second browser/incognito window → **`Join Team Room`** with the same Room Code and a teammate name & role.
3. Lock plans, submit Completion Notes, close the day, or send a Leader Nudge—all state syncs live via **Netlify Database (PostgreSQL)**.

### 3. Testing Live Netlify AI Gateway (`Live AI` — `/live` & `AI Proof` — `/ai-proof`)
1. Switch to **`Live AI`** (`/live`, alias `/proof`). Your session starts clean as **`Live AI Room`** (completely isolated from Demo teammates and `Simulate Team Update`).
2. Enter the **Judge Passcode** provided in the Netlify Unwrapped submission credentials.
3. Enter your own Weekly Goal and tasks (or load an example) and run **`Sort with AI Bouncer`** to execute a real **Netlify AI Gateway** call.
4. Open **`AI Proof`** (`/ai-proof`) to inspect the public, read-only PostgreSQL verification ledger (`model_used`, `latency_ms`, structured scores & verdicts).

---

## Core Workflows

| Surface | Route / Drawer | Purpose |
| :--- | :--- | :--- |
| **Home** | `/` | Editorial landing page with interactive typewriter hero, 3-step ritual overview, Netlify primitives bar, and direct entry to `Demo`, `Live AI`, and `AI Proof`. |
| **Interactive Demo** | `/demo` (alias `/simulator`) | Zero-cost 3-Step Guided Focus Ritual (`Your Goal` → `Dump & Sort` → `Today's 3`), 5 randomized 4-role scenarios, Midday Distraction Catcher, Hybrid Dual-Exit (`Queue for Tomorrow` + `+1 Overtime Bonus`), `Close My Day`, and Demo-only `Simulate Team Update`. |
| **Live AI** | `/live` (alias `/proof`) | Identical 3-Step Guided Focus Ritual backed by live **Netlify AI Gateway** (`x-admin-passcode` `401` + `MAX_LIVE_RUNS = 20` `429`), isolated from Demo state. |
| **AI Proof** | `/ai-proof` | Public read-only PostgreSQL ledger proving real Netlify AI Gateway executions (`model_used`, `latency_ms`, and per-task verdicts). |
| **Icebox Drawer** | Header → `Icebox` | Zero-guilt vault for off-goal tasks and midday distractions, with 1-click **`Move to Today`** or permanent removal. |
| **Team Drawer** | Header → `Team` | Multi-user async check-in showing per-member progress bars (`X/Y DONE`), Completion Notes, clickable proof links, and role badges. |
| **Notifications Drawer** | Header → `Notifications` | Role-based Smart Inbox (`For My Role` / `All Team`), 4 customizable notification preference toggles, downstream handoff nudges, overlap alerts, and **`Send Leader Nudge`**. |

---

## Netlify Primitives

### 1. Hybrid Netlify AI Gateway (`bouncer-audit.mts` & `ai-assist.mts`)
- **Two providers through one zero-config Netlify AI Gateway** (zero hardcoded API keys — Netlify injects runtime credentials automatically after production deploy):
  - **System One — TypeSafe Jev (`@typesafe-ai/sdk`, `jev-latest`):** Powers **Midday Distraction Triage** (`POST /api/ai-assist`, `mode: 'midday_triage'`) with parallel typed `choice` + `noul` probability questions (`PARK_ICEBOX` vs `URGENT_SWAP`) in ~100–500ms with zero schema hallucination, automatically falling back to OpenAI when `TYPESAFE_API_KEY` is unavailable locally.
  - **System Two — OpenAI (`openai`, default `gpt-4.1-mini,gpt-4o-mini`):** Powers the **Role-Aware Bouncer Audit** (`POST /api/bouncer-audit`), **Weekly Goal Sharpening** (`sharpen_goal`), and **End-of-Day Handoff Briefs** (`eod_brief`) with strict JSON Schema output and a comma-separated `BOUNCER_MODEL` fallback chain.
- Protected by server-side guards executed **before** any AI call:
  - **Authentication (`401`):** Constant-time validation of `x-admin-passcode` against `process.env.ADMIN_PASSCODE`.
  - **Quota Caps (`429`) & Timeout (`504`):** Durable, atomic Postgres attempt-based caps in `ai_quota_usage` (`MAX_LIVE_RUNS = 20` on `/api/bouncer-audit` and `MAX_AI_ASSIST_RUNS = 30` on `/api/ai-assist`), plus a `25s` wall-clock deadline.

### 2. Netlify Database (`db/schema.sql`, `netlify/database/migrations/`)
- Powered by `@netlify/database` (`PostgreSQL`) with automatic local emulation via `@netlify/vite-plugin` (`PGlite`), idempotent schema self-healing in `netlify/lib/db.ts`, and fail-loud production checks (`NETLIFY_DB_URL` required when `CONTEXT=production`; local fallback only in dev/test).
- Persists verifiable AI proof runs (`ai_audit_runs`, `ai_audit_items`), atomic quotas (`ai_quota_usage`), durable member identities (`workspace_members`), and multi-user rooms, daily plans, overtime slots, Icebox items, and team notifications (`workspaces`, `daily_manifests`, `manifest_slots`, `icebox_items`, `team_notifications`).

### 3. Netlify Functions (`netlify/functions/*.mts`)
- Eight focused TypeScript serverless v2 endpoints routed declaratively via each function's `export const config: Config = { path, method }`, sharing typed repository and security helpers in `netlify/lib/`.

---

## API Reference

| Endpoint | Method | Access | Description |
| :--- | :--- | :--- | :--- |
| `/api/bouncer-audit` | `POST` | `x-admin-passcode` | Runs a role-aware live Netlify AI Gateway audit (`recommended_for_today`, `overlap_with`, `suggested_owner_role`), measures latency, and persists the run + items to Postgres. Atomically reserves quota before calling the model (`401` on invalid passcode, `429` once `20` attempts are reached). |
| `/api/ai-assist` | `POST` | `x-admin-passcode` | Hybrid Netlify AI Gateway copilot across the workday: `midday_triage` via **TypeSafe Jev** (`jev-latest`, calibrated System One decisions with automatic OpenAI fallback), plus `sharpen_goal` (Step 1) and `eod_brief` (`Close My Day` handoff & teammate tag suggestions) via **OpenAI** (`gpt-4.1-mini`). Atomically capped at `30` durable Postgres attempts. |
| `/api/proof-logs` | `GET` | Public | Returns recent persisted `ai_audit_runs` hydrated with `ai_audit_items`, total stored count, and remaining quota. |
| `/api/workspaces` | `GET` | Public / `x-room-passcode` | Hydrates a Team Room by `slug` along with its Icebox items and daily manifests (today & tomorrow). Returns `403 ROOM_PASSCODE_REQUIRED` if the room is locked and `x-room-passcode` is missing or wrong (`429 RATE_LIMITED` after 8 wrong attempts). Never exposes `room_passcode`. |
| `/api/workspaces` | `POST` | Public / Room Passcode | Creates a new Team Room (with optional salted `scrypt` `roomPasscode` protection) or joins an existing room by `slug`, member name, and role. Issues a signed HMAC `memberToken`; only the room creator may hold a `TEAM LEADER` role (`403 LEADER_ROLE_RESERVED` on join escalation). |
| `/api/workspaces` | `PATCH` | `x-member-token` (Leader) + `x-room-passcode` | Updates a Team Room's **Weekly Goal** (requires `TEAM LEADER` token; preserves `has_passcode`). |
| `/api/manifests` | `POST` | `x-member-token` + `x-room-passcode` | Saves, locks, or unlocks the authenticated member's own 3-slot Daily Plan (plus optional 4th `+1 Overtime Bonus` slot or tomorrow's queue) on their local `manifestDate`. Rejects missing/invalid tokens (`401`/`403`) and cross-member edits (`403 FORBIDDEN_MANIFEST_ACCESS`). |
| `/api/manifests` | `PATCH` | `x-member-token` + `x-room-passcode` | Commits a **Completion Note & Proof Link** on the authenticated member's own manifest for `manifestDate`, triggers idempotent server-side downstream `HANDOFF_TAG` & `TEAM_LEAD` completion digests (including bug re-fix detection), or reopens a slot (`1`–`4`). |
| `/api/team-actions` | `POST` | `x-member-token` + `x-room-passcode` | Atomically persists (`BEGIN/COMMIT/ROLLBACK`) live multi-user team actions in Postgres using verified token identity: leader-only `ASSIGN` & `REVISION` (`403 LEADER_ROLE_REQUIRED` for non-leaders), `FLAG_BUG` (auto-reopens slot + CCs `TEAM_LEAD`), `SHARE_IDEA`, and `NUDGE`. |
| `/api/eod-wrapup` | `GET \| POST \| PATCH` | `x-room-passcode` (`POST`/`PATCH` + `x-member-token`) | Fetches `team_notifications` (`GET`), executes **Close My Day** wrap-up & handoff/overlap alerts (`POST`, bound to token `memberName`), and marks notifications read (`PATCH`). |
| `/api/icebox` | `POST` | `x-member-token` + `x-room-passcode` | Parks an off-goal task or midday distraction into the room's Icebox (`401`/`403` without valid member token, `429 RATE_LIMITED` on PIN brute force). |
| `/api/icebox` | `DELETE` | `x-member-token` + `x-room-passcode` | Removes an Icebox item scoped to required `workspaceSlug` (used for both `Move to Today` and permanent deletion). |

---

## Database Schema

Defined in [`db/schema.sql`](db/schema.sql) and applied via [`netlify/database/migrations/`](netlify/database/migrations/):

- `ai_audit_runs` — Live Netlify AI Gateway run metadata (`id`, `session_label`, `weekly_north_star`, `model_used`, `latency_ms`, `total_tasks`, `aligned_count`, `bounced_count`, `created_at`).
- `ai_audit_items` — Per-task audit verdicts linked to `ai_audit_runs` (`task_title`, `alignment_score`, `verdict`, `diagnosis`).
- `workspaces` — Team Rooms keyed by unique `slug` with display name, Weekly Goal, and optional salted `scrypt` hashed `room_passcode`.
- `workspace_members` — Durable member identities and roles per Team Room (`workspace_id`, `member_name`, `member_role`, `created_at`, `updated_at`), paired with signed HMAC `x-member-token` session tokens.
- `ai_quota_usage` — Atomic, attempt-based durable AI quota counters (`scope_key`, `used_count`, `updated_at`) for `bouncer-audit` and `ai-assist`.
- `daily_manifests` — Per-member daily plans (`member_name`, `member_role`, `manifest_date`, `is_sealed`, `sealed_at`, `bounced_count`, `focus_score`).
- `manifest_slots` — Ordered `1–4` committed task slots (`1–3` core + optional `4` Overtime Bonus) with Completion Note & Proof Link (`slot_order`, `task_title`, `alignment_score`, `completed`, `proof_url`, `proof_note`, `completed_at`).
- `icebox_items` — Deferred tasks and midday distractions per room (`title`, `bounce_category`, `alignment_score`, `diagnosis`, `parked_label`).
- `team_notifications` — Role-aware handoff nudges, overlap alerts, EOD wrap-ups, task assignments/ideas, and Team Leader nudges (`id`, `workspace_id`, `sender_name`, `recipient_name`, `kind`, `message`, `related_task`, `is_read`, `created_at`).

---

## Project Structure

```text
nottoday/
├── BRAND.md                                # Brand identity, logo geometry, & typography spec
├── db/
│   └── schema.sql                          # Canonical PostgreSQL schema
├── public/
│   └── favicon.svg                         # Custom 3-slot Gate & Bouncer Bolt SVG mark
├── netlify/
│   ├── database/migrations/
│   │   ├── 20261205000000_init.sql                  # Initial schema + demo room seed
│   │   ├── 20261205000001_slot_proof_of_work.sql    # Completion Note & Proof Link columns
│   │   ├── 20261206000002_overtime_bounty_slot.sql  # Slot 4 (+1 Overtime Bonus) constraint
│   │   ├── 20261207000003_eod_notifications.sql     # team_notifications table
│   │   ├── 20261207000004_room_passcode.sql         # Optional hashed room_passcode column
│   │   └── 20261207000005_security_and_quotas.sql   # workspace_members & ai_quota_usage tables
│   ├── functions/
│   │   ├── bouncer-audit.mts               # POST /api/bouncer-audit (AI Gateway + 401/429 guards)
│   │   ├── ai-assist.mts                   # POST /api/ai-assist (sharpen_goal, midday_triage, eod_brief)
│   │   ├── team-actions.mts                # POST /api/team-actions (assign, revision, bug flag, idea, nudge)
│   │   ├── eod-wrapup.mts                  # GET | POST | PATCH /api/eod-wrapup (Close My Day & notifications)
│   │   ├── proof-logs.mts                  # GET  /api/proof-logs
│   │   ├── workspaces.mts                  # GET | POST | PATCH /api/workspaces
│   │   ├── manifests.mts                   # POST | PATCH /api/manifests
│   │   └── icebox.mts                      # POST | DELETE /api/icebox
│   └── lib/
│       ├── audit-repo.ts                   # Atomic audit run persistence & ledger queries
│       ├── workspace-repo.ts               # Rooms, plans, proofs, Icebox, & notifications queries
│       ├── security.ts                     # Constant-time auth, salted scrypt KDF, HMAC tokens, PIN rate-limit
│       ├── db.ts                           # Netlify Database connection & idempotent schema check
│       ├── env.ts                          # Environment variable helpers
│       └── fallback-store.ts               # In-memory fallback when DB credentials are absent
├── src/
│   ├── components/
│   │   ├── LandingPage.tsx                 # Editorial Home page (/) with typewriter hero
│   │   ├── HeaderBar.tsx                   # Top nav (Home | Demo | Live AI | AI Proof) + drawers
│   │   ├── SimulatorWorkspace.tsx          # 3-Step Guided Focus Ritual + Hybrid Dual-Exit
│   │   ├── CloseDayModal.tsx               # Close My Day EOD wrap-up & overlap modal
│   │   ├── NotificationsDrawer.tsx         # Role-based Smart Inbox + preferences + Leader Nudge
│   │   ├── IceboxPanel.tsx                 # Deferred task vault drawer
│   │   ├── TeamFeedPanel.tsx               # Team Check-In drawer + Demo Simulate Team Update
│   │   ├── LiveProofPage.tsx               # Public /ai-proof read-only Postgres ledger + Load More
│   │   ├── SiteFooter.tsx                  # Full-bleed website footer
│   │   ├── TypewriterPhrase.tsx            # Layout-stable hero typewriter animation
│   │   └── WorkspaceModal.tsx              # Create / join Team Room + Quick Role picker
│   ├── lib/api.ts                          # Typed frontend API client (auto-attaches x-room-passcode & x-member-token)
│   ├── shared/
│   │   ├── date-utils.ts                   # Shared YYYY-MM-DD calendar date validator
│   │   ├── simulator-engine.ts             # Zero-cost Bouncer + 5 randomized 4-role scenarios
│   │   ├── overlap-detector.ts             # Smart Teammate Overlap & role handoff matcher
│   │   └── types.ts                        # Shared TypeScript contracts
│   ├── App.tsx
│   └── index.css                           # Warm Sunlit Paper & Linen Glass design tokens
├── tests/                                  # 7 Vitest suites (64 tests)
├── netlify.toml                            # Build, functions, and SPA redirect config
└── vite.config.ts                          # Vite + Tailwind v4 + @netlify/vite-plugin config
```

---

## Local Development

### Prerequisites
- Node.js `20+`
- npm `10+`

### Install & Run

```bash
npm install
npm run dev
```

Vite starts with `@netlify/vite-plugin` enabled at `http://localhost:5173`, automatically emulating Netlify Functions and a local PostgreSQL database (`PGlite`) with migrations applied.

---

## Environment Variables

Copy `.env.example` to `.env` for local overrides or configure in **Netlify Site Configuration → Environment variables**:

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `ADMIN_PASSCODE` | Yes (for `/live` runs) | — | Judge passcode checked (constant-time) against `x-admin-passcode` in `POST /api/bouncer-audit` and `POST /api/ai-assist`. |
| `SESSION_SECRET` | Yes (in production) | Ephemeral dev key | Secret key for signing and verifying HMAC `x-member-token` Team Room session tokens. Production fails closed (`503`) if omitted. |
| `BOUNCER_MODEL` | No | `gpt-4.1-mini,gpt-4o-mini` | Single model or comma-separated fallback chain forwarded to Netlify AI Gateway (OpenAI System Two). |
| `TYPESAFE_MODEL` | No | `jev-latest` | Optional TypeSafe Jev model override for `midday_triage` (System One). |
| `NETLIFY_DATABASE_URL` / `NETLIFY_DB_URL` | Auto-managed on Netlify | Local PGlite | PostgreSQL connection string provisioned by Netlify Database. Required in production (`CONTEXT=production`). |

---

## Testing & Quality Checks

```bash
npm run typecheck   # Strict TypeScript check (tsc --noEmit)
npm test            # 64 Vitest tests (Bouncer, AI Assist, Team Actions, Auth, Room Passcode, EOD, schema)
npm run build       # Production Vite bundle
```

### Verified Production Readiness (Unit Suite + Local PGlite Postgres E2E)

Core workflows have been verified across the automated Vitest suite (`64/64` passing) and local PostgreSQL (`PGlite`, `dbStatus: CONNECTED`) E2E probes:

| Verified Flow | Scope | Status |
| :--- | :--- | :---: |
| **Typecheck + Unit & Integration Suite** | `tsc --noEmit`, 7 Vitest suites (**64/64 passing**), `vite build` | PASS |
| **Room Passcode & Member Auth** | Salted `scrypt` room PIN (`403` on missing/wrong PIN, per-instance best-effort `429` rate limit), mandatory HMAC `x-member-token` (`401`/`403`), creator-guaranteed `TEAM LEADER`, same-name auto-disambiguation | PASS |
| **Hybrid AI Suite (`sharpen_goal`, `bouncer-audit`, `midday_triage`, `eod_brief`)** | TypeSafe Jev System One + OpenAI `gpt-4.1-mini` System Two via Netlify AI Gateway, strict JSON schema, durable atomic Postgres attempt-based quota caps (`20` + `30`) | PASS |
| **Multi-User Postgres Team Sync (`/api/team-actions` + `/api/manifests`)** | Transactional (`BEGIN/COMMIT/ROLLBACK`) Leader `ASSIGN` & `REVISION`, QA `FLAG_BUG` (auto-reopen + CC `TEAM_LEAD`), `NUDGE`, timezone-safe `manifestDate` & `clientToday` `+1 Overtime Bonus` (Slot 4), server-side downstream `HANDOFF_TAG`, and `Close My Day` + Tomorrow Queue | PASS |
| **Public Verification Ledger (`/ai-proof`)** | Live AI audit runs persisted to `ai_audit_runs` & `ai_audit_items` with model name, latency, and quota synced with `ai_quota_usage` | PASS |

---

## Post-Hackathon Roadmap (2027+)

During **Netlify Unwrapped** and through **December 31, 2026**, NotToday's **Interactive Demo**, **Multi-User Team Rooms**, **Icebox**, **Close My Day**, and **AI Proof** ledger remain **100% free and publicly accessible** with zero login or paywall, while **`Live AI`** (`/live`) is passcode-gated (`MAX_LIVE_RUNS = 20`) strictly to protect hackathon free-tier AI credits.

Planned post-hackathon upgrades for general public release:

1. **User Accounts & Per-User AI Credits** — Lightweight authentication with monthly free personal Bouncer credits and workspace team quotas, replacing the shared hackathon passcode gate.
2. **Stateless BYOK (Bring Your Own Key)** — Optional power-user mode where users supply their own OpenAI/Anthropic/Gemini key per request via an ephemeral header as a **zero-storage pass-through** (never persisted to PostgreSQL or logs).
3. **Automated EOD Reminders** — Scheduled end-of-day wrap-up nudges powered by **Netlify Scheduled Functions** with optional Email and Slack webhook delivery so teams never forget to close their day.
