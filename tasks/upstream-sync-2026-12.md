# Upstream sync — NKPS → Murlipura (December 2026)

- **Upstream:** `deepanshsingh8/NKPS` `main` @ **`1495b56`** (2026-12-16)
- **Base (last sync):** `2886b25` — `tasks/upstream-sync-2026-09.md`
- **Delta:** 124 upstream commits, 16 migrations (127–142), Next 16.2.2 →
  16.3.8, xlsx 0.18 → 0.20.3.

## 1. Merge

Three-way merge of `apps/erp`, `apps/cms`, `packages/shared`, as in September.

| Outcome | Files |
|---|---:|
| Taken from upstream | 255 updated, 94 added, 1 deleted |
| Changed on both sides | 24 — 13 auto-merged, 9 by hand, 2 favicons kept ours |
| Murlipura-only or changed only here, kept | 44 |

By hand: users page (Super admin + our temporary-password UI), reset-password
route, `create-portal-user.ts` (upstream's set-password link + our vault),
`constants.ts`, `seo.ts`, ERP layout and sidebar, `AnimatedSection`
(`aboveFold`), `CounterAnimation` (`display`).

Outside those folders:

- `apps/website`: Next/React versions, and `await` on `rateLimit()`, which is
  now async. Nothing else; upstream's website changes were not ported.
- `api/users/temp-password` (ours): same `await`.
- `.github/workflows/ci.yml`: upstream's read-only token, newer actions and
  non-blocking dependency audit, merged into ours.

## 2. Database

**`scripts/migrations/CONSOLIDATED-upstream-sync-2026-12.sql`** — 133, 138, 141
and the new Murlipura-local 904. One transaction, re-runnable.

127–132, 134–137, 139, 140 and 142 were already live on Murlipura (read-only
check on 2026-12-16: function bodies, policies, triggers, indexes). The script
aborts if one of them is missing.

Tested on a local Postgres 14 loaded from `supabase-schema.sql`: applies,
applies again, and aborts cleanly on the wrong database and on a missing
prerequisite.

**Status: applied 2026-12-16** by the owner in the SQL editor, before the
code was deployed; 133, 138, 141 and 904 verified live by read-only query. Until
this branch is deployed, Clash Check on the live ERP fails to load.

Expected NOTICE: 133 leaves `has_editor_feature` executable by anon because the
Class Diary read policy has no `TO authenticated`. Harmless.

## 3. Verification

`typecheck`, `lint` (0 errors), `check:guide|api-auth|mobile|colors|pwa` and
`build` (3/3) pass. Browser: ERP and CMS login render with the new nonce CSP;
protected routes redirect; a cross-site POST to `/api` gets 403. **Not done:** a
signed-in pass.

## 4. To do

1. [ ] Merge and deploy (restores Clash Check).
2. [x] Run the SQL file — 2026-12-16.
3. [ ] Signed-in pass: Users (temporary passwords), Fees, Exams, Class Diary.
4. [ ] Set the first super admin under Users & Access. Until then nobody at
       Murlipura can approve a fee refund.
5. [ ] Optional: WhatsApp and Turnstile keys.
