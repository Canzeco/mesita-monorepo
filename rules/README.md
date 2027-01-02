# Rules

Rules is the law. Two lifecycles, both in [lifecycle.md](lifecycle.md): SADLC (Code, the monorepo) and KADLC (Docs). The Map in §4 is the one diagram. [markdowns.md](markdowns.md) lists the boot cards. Linear coordinates. Tools are adapters.

## 0. Boot

**The repo is the library; `main` wins on any conflict.** **📜 Rules = the law** (how change is allowed): `rules/README.md`. **📚 Docs = the knowledge** (how Mesita works): `docs/`, one folder per domain, one file per topic. **Code = this repo.** **Linear = the ledger**, not a source of truth. Boot cards (the root `CLAUDE.md`, package `CLAUDE.md`, skills) carry §0 and package law, never knowledge.

**Routing.** Code → SADLC, Docs → KADLC (Software / Knowledge Agentic Development Life Cycle), both in `rules/lifecycle.md`. Mixed completes every Integrate. Changing `rules/` is not a third lifecycle: an issue, then SADLC; Pato for constitution, §2 constraints and I-1…I-10; `decision:` for adapter rows. Read `rules/README.md`, `rules/lifecycle.md` and `rules/markdowns.md` only; the Map is §4. The Notion Rules and Docs pages are retired; never fetch them.

**The repo.** `Canzeco/mesita-monorepo` is the whole product: `apps/*` + `packages/place-profile` + `supabase/` + `render/` + `elevenlabs/` + `assets/` + `rules/` + `docs/`. Package law: that package's `CLAUDE.md`.

**The blackboard.** Agents never talk to each other; a Redeye builder reports to its conductor. **Linear** (team Mesita, `MESITA-`) carries intent — issues + comments ONLY; Linear documents and Claude Artifacts are prohibited. **git/GitHub** carries the work — branches and squash PRs; `Closes MESITA-<id>` is the join.

**The lock.** Claim = In Progress + one claim line (I-6). Workspace = a checkout a live claim names: one per issue that writes the repo. Issue header: Domain (Rules · Code · Docs · Mixed, also the label) · Footprint (paths, schema/EF) · Done (the named Integrates).

**The loop.** `deno task boot` → pick unblocked, footprint-disjoint → `deno task start MESITA-<id> <slug>` (adopts the cloud clone or launch checkout you stand in, else files a worktree: enter the printed path) → In Progress + the printed claim line → read the Docs, rewrite them in the same PR, small commits, push early → `deno task land`: PR with `Closes MESITA-<id>`, ready, the required checks, squash merge, claim cleared. Boot sweeps merged worktrees at once. Never push to `main`. Never write in the shared checkout (I-4).

**The invariants**

- I-1 Every repo, Notion, or cloud (schema/EF) write has an issue, in a project. Pure Q&A needs none.
- I-2 `main` only by squash PR; every PR passes every check the ruleset requires on that PR.
- I-3 One issue that writes the repo = one workspace (claimed checkout) = one PR.
- I-4 The shared checkout holds no work of its own; `repair-lobby` fixes it, `scripts/preflight.sh` refuses the write.
- I-5 Backend is a singleton: cloud == repo, same session.
- I-6 Claims are the only lock; stale after 24h idle, then `takeover:`.
- I-7 Reversible → `decision:`, ship; `needs-human` = secret, irreversible money, or constitution waiting on Pato.
- I-8 Read the domain's Docs before writing code; rewrite them in the same PR.
- I-9 Finish clean at landing; verify by observed state.
- I-10 Landed = a merged PR for the tip; only landed, clean, inactive workspaces are swept.

**ALWAYS:** reply in English · clients call Edge Functions, never the DB · the EF name is the ACL · no local web dev servers (Vercel after merge) · no Expo build, update or submit unless Pato asks for that one; builds run on his Mac only, and wait if it is off · admin-console configs bind · generated files are never hand-edited (the root `CLAUDE.md` ← this section, via `deno task sync-rules`; brand outputs ← `assets/brand/brand.json` via `deno task sync-brand`) · markdown in the repo is allowlisted (`rules/markdowns.md`).

**NEVER ask.** Reversible → decide, log `decision:`, ship (I-7).

**Redeye.** A prompt from Pato that begins with `activate Redeye` arms mode 6 for 24 hours; a cloud session arms it at start. Then obey `rules/redeye.md` until he says stop: no question of any kind, the whole queue planned as a tree, every change merged at once, then the next issue.

**Hierarchy:** Pato's live instruction > the Linear issue > Rules > Docs > memory. Pato is the only human.

**Source.** This section is the one text of §0, at most 700 words; `deno task sync-rules` writes it into the root `CLAUDE.md`. Edit it here, never there.

## 1. Protocol

`Intent → Record → Isolate → Change → Review → Integrate → Close`

Integrate: SADLC = merge + deploy + verify, the Docs rewrite in the same PR. KADLC = the Docs PR merged. Mixed is not Done until every named Integrate is done. Every file in `rules/` has a word ceiling, a row in `scripts/sync-rules.ts`.

Issue · Claim · Workspace (repo writes only) · Footprint · Session · Executor (Work or Code) · Environment (Local = a lobby plus claimed worktrees on a host; Cloud = a fresh clone per session that is the workspace) · Adapter (one SADLC row: an interface in one Environment; the claim's `platform=` names it). Lobby = unclaimed checkout. Comments: `decision:` · `handoff:` · `takeover:`.

Work agents (chat interfaces, no checkout): planning, review, the issues Code agents pick; they read `rules/` and `docs/` on GitHub and write neither, so a Rules or Docs change they want is an issue a Code agent ships. Code agents (a checkout, a claim): repo, rules, docs, tests, PRs. Local and Cloud share the lifecycle. §4 is the one diagram of this system.

## 2. Constraints (Pato-approved to change)

- **MVP:** Citywide Catalog · Discovery Engines · Reservations Agent · prepayments (credits, vouchers, Bid Credits: MESITA-7601) · the Business Console, in six apps — `apps/mobile` (Mesita, Mesita Wallet, Mesita Business; Pato, MESITA-6832, MESITA-8153), `apps/web-admin`, `apps/web-business`, `apps/web-landing` (mesita.ai), `apps/web-service` (staff) and `apps/web-go` (Mesita Go, MESITA-8172) — over one Supabase backend. Cashback, bill payments and orders are not in the product; bringing any back is Pato's call.
- Clients never touch the DB. An Edge Function is named `<caller>-<thing>-<verb>`, and the caller is who may call it, never which app or device they use. Closed callers (Pato, 2026-12-02, MESITA-5447): `consumer` (a guest, on the phone app) · `business` (a member of the place) · `service` (a waiter with a place code) · `admin` (a Mesita operator) · `agent` (an ElevenLabs phone agent, then its lane) · `webhook` (Stripe, Meta, ElevenLabs, Supabase Auth) · `cron` (pg_cron) · `internal` (another Edge Function or the Render enricher) · `public` (no identity, a token in the URL). Until the renames land (MESITA-5449) the old prefixes stay valid: `consumer-web` · `business-web` · `visit-web` · `admin-web` · `eleven-*` · `meta-instagram` · `stripe-connect` · `supabase-auth` · `supabase-cron` · `supabase-edgefunc` · `enricher-*`. Retired prefixes are listed on Docs › Functions and never reused. Adding a caller is Mixed.
- Backend singleton. `google_place_id` is the place spine. `places.name` is a stored column; only the writers `place-name-writes.test.ts` allows may set it. `profiles` is SECURITY INVOKER. `places` has no `slug`.
- Auth doors: consumer phone code only (Pato, 2026-11-14, MESITA-3875: "Only Auth with Phone number must be enabled for consumers"; Google and the email code, MESITA-3777, are gone) · admin Google gated by `super_admins`. The phone app has no guest mode: signed out it shows only sign-in (Pato, 2026-12-13, MESITA-6842). Only the guest web browses without an account; there every action (like, reserve, buy, pay, gift) opens the app (Pato, 2026-12-08, MESITA-6431).
- Guest apps: `apps/mobile` holds Mesita, on phones and at app.mesita.ai (MESITA-8138), and Mesita Wallet, on phones only; `apps/web-landing` serves mesita.ai: the landing (About) and the guest web, browse-only, no sign-in (MESITA-6612); rewards.mesita.ai only forwards there, for good (MESITA-8195).
- One staff step, none after it: on the waiter's charge page, before or at the payment, staff type the bill and the tip and tap Received for a bill paid outside. Credit is born only from a bill the place confirmed (Stripe or that Received tap); the credit ledger knows neither confirmer (Pato, 2026-11-09, MESITA-3541).
- Business has two surfaces: `apps/web-business` and its twin, the phone app (paused, MESITA-8132). A change lands on both, or its PR carries the `Business:` line `closes.yml` checks.
- Tabs: Mesita, Home · Search · Pay · Me; Mesita Wallet, Wallet · Buy · Pay · Me, no Discovery (Pato, 2026-12-30, MESITA-8153). Admin manages place profiles in Single Place. Details: Docs › Apps.
- Admin Preview, the Business Console and the staff page render `packages/place-profile`; do not copy that screen into them. The phone app copies its rules through `deno task sync-shared`.
- Admin configs bind; unenforced = bug. One monorepo. Law → `rules/`. Knowledge → `docs/`. Core (business and vision) stays in Notion.
- **Lego** (Pato, 2026-12-22, MESITA-7685): Mesita invents no part that already exists. Before designing a page, a flow, a price or a system, study how the closest existing products solved it and take the pattern, never their words, numbers or art. Before building, use a service or a module that already does the job. Build only the joins and what no piece covers, each as a module another part can reuse.
- **One design system** (Pato, 2026-12-19, MESITA-7488): new or changed UI in any app follows `assets/design-system/` (Docs › Design). No colour, size, radius, shadow or component outside it; a missing piece is added there first.
- **Analytics are computed, never stored.** The database keeps only raw events, one row per thing that happened. Every number a page shows (counts, totals, guests, returning, by day) is synthesized from all the raw events by that page's Edge Function on every load and sent to the frontend; each reload runs the whole thing again. No counters, rollup tables, materialized views or cached aggregates; the frontend never counts. Pato, 2026-11-22, MESITA-4675: "just save the raw events and synthesize them dynamically on the edge function when loading page."

## 3. Transition

`rules/` on `main` is the law and `docs/` the knowledge (Pato, 2026-12-07, MESITA-6285, MESITA-6286); the Notion Rules and Docs pages are retired and never fetched. Docs is required (I-8). A new invariant lands here by PR, with its gate in the same PR if it needs one. The kernel is I-1…I-10 plus the loop in §0. Practice diverging from a Rules file is a doctor finding, never a rewrite trigger.

## 4. Map

The one diagram of the Mesita Rules OS. Rules is law; SADLC ships the monorepo; KADLC keeps Docs; everything else is a tool or a ledger.

```mermaid
flowchart TB
  P(["Pato — the only human"])
  subgraph LAW["📜 rules/ — how change is allowed"]
    R["README §0 Boot · §1 Protocol · §2 Constraints · §3"]
    S["💻 SADLC — code"]
    K["📚 KADLC — docs"]
    R --> S
    R --> K
  end
  subgraph KNOW["📚 docs/ — how Mesita works"]
    D["domain folders, topic files"]
  end
  subgraph LEDGER["Linear — the ledger"]
    I["issue → claim line → decision: · handoff: · takeover: → Done via Closes"]
  end
  subgraph ACTORS["Executors"]
    W["Work agents — Cowork · ChatGPT · Claude chat"]
    C["Code agents — Claude Code"]
  end
  subgraph CODE["Code — repo and cloud"]
    B["Boot cards — CLAUDE.md · package cards · skills"]
    WS["Workspace — claimed worktree or cloud clone"]
    PR["Squash PR with Closes MESITA-id"]
    M["main"]
    X["Cloud — Vercel · Supabase"]
  end
  subgraph GATES["Mechanisms"]
    PF["preflight.sh — edit hook · pre-commit"]
    CI["CI — closes · rules · brand · supabase · web · render; every PR job required, SKIPPED merges"]
    PA["pipeline-audit.yml — weekly sweep of what no PR can see"]
    WT["worktree.ts — boot · add · pr · sweep"]
    DR["doctor — weekly read-only audit"]
  end
  P -->|constitution| R
  R -.->|§0 generated by sync-rules| B
  R -->|read first| W
  R -->|read first| C
  B -->|boot| C
  W -->|intent · record| I
  I -->|pick · claim| C
  D -->|I-8 read before| C
  C -->|I-3 add or adopt| WS
  PF -.->|I-4 refuses the lobby| WS
  WS -->|push| PR
  CI -.->|I-2 required checks| PR
  PR -->|squash| M
  M -->|auto-deploy| X
  C -->|I-5 same session| X
  C -->|I-8 rewrite in the PR| D
  D -->|read on GitHub| W
  C -->|claim · decision: · PR| I
  WT -.-> WS
  PA -.->|ruleset · merged PRs · cloud EFs| M
  DR -.->|reads| PA
  DR -.->|audits cloud, Docs, ledger| I
```

**Legend.** Solid = an actor acts; dotted = a mechanism refuses or audits; edge labels name the invariant. **Boot cards** are listed in `markdowns.md`. **An interface is one adapter row** in `lifecycle.md` › Adapters, with the contract a row must meet; the claim's `platform=` names it.
