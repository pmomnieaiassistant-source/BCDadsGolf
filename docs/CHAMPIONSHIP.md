# The Press Cup — development and release notes

## Product decisions
- Competition and golf history come first. Betting remains optional, tucked under Home utilities; it is not a Cup or Feed theme.
- The four original illustrations remain: fox = Feed, flag = Play, scallop = Cup, lighthouse = Home.
- Season-long, asynchronous elimination bracket with manual seeds and configurable dates; single/best-of-three/best-of-five series. Tied games replay. First golfer alternates by game.
- Pair scorecards without looking at scores. Maximize same-par pairs, then minimize par mismatch, stroke-index distance and relative yardage mismatch. Lock course/tees and handicaps. Independent course handicaps, net-to-par scoring are experimental defaults, not an official WHS cross-course match-play format.
- Gross hole scores required. Extra stats and journal shot facts optional. Unknown does not mean zero.
- Raw journal transcripts, summaries and coaching observations stay private. Only explicitly reviewed, constrained shot facts are candidates for opponent replay.

## What is implemented in this branch
- `championship.html` / `championship.js`: local championship lab, bracket, deadlines (advisory in lab), course pairing, phone-friendly 18-hole scorecard with autosaved draft, optional CSV import with review, first-player card commitment, chase, stage-specific reveals, series advancement, match archive, deterministic match recaps and local Feed links.
- `press-match.js`: deterministic assignment, handicap allocation, result and bracket engine. Identical engine implementation in server directory (keep synchronized).
- `use.js`: updated navigation, Cup landing, completed-round Feed, previous/current-hole dictation, journal display with extracted facts, explicit review/copy of typed journal facts. Multiple descriptions for a hole are intentionally not automatically merged; select one to avoid counting the same shot twice.
- `supabase/functions/championship/service.mjs`: pure server-side state transition and viewer-specific projection; `index.ts`: draft Edge adapter. Disabled unless explicitly enabled. Storage SQL is a proposal in docs, not an applied migration.
- `tests/press-match.test.mjs` and `tests/championship-service.test.mjs`: scoring, bracket, redaction and permission regression coverage.

## How to try the lab
On the development branch, serve the repository root with a static web server and open championship.html. Choose sample championship, open any matchup, lock sample course cards, tap Sample round, then commit. Play through the chase. Check the recap and archive. Alternatively enter all 18 gross scores or paste CSV, review the resulting scorecard, and add reviewed replay JSON.
In the main app's Round Journal, select Review & copy replay facts. Choose one source description per hole. Paste into the lab's optional Round Journal facts section. This is an explicit local handoff, not an official match submission.

## Additional work completed in the next pass
- `press-cup-shared.js`: gated shared frontend for seasons, player seeding, course declarations, sealed first rounds, staged opponent reveal and score submission; in-memory form drafts survive reveals/refreshes. API activation remains off.
- `press-coach.js` and Home → Coach: private journal-derived tendencies, recorded club distances, course filtering and historical descriptions. This is descriptive coaching, not a conversational AI coach. It never sends journal entries to another service.
- First golfer can post after locking their own course; the second golfer locks their course before any reveal. Admin stage extensions and deadline forfeits are audited, and voided active session data remains private.
- The service worker caches new assets and keeps the local lab navigation separate from the main offline page.

## Verification
- All 15 committed pure regression cases passed using a JavaScript harness executing the checked-in functions. Four browser/service-worker files passed JavaScript syntax checks. This is not a real-browser test or the complete existing AI test suite.
- Simulated DOM events exercised sample setup, locked courses, CSV review, score entry, journal fact import, 18-hole chase, archive, series update and recap link.
- The browser UI has not been tested on a real iPhone; existing AI extraction changes have not been deployed or validated against live AI. Draft database adapter and migration have not been integration-tested.

## Production release gates
1. Verify identity: the existing email-only sign-in makes impersonation possible. Do not enable shared Cup play until an approved identity solution and access tests exist. Do not modify existing auth/RLS without explicit approval.
2. Do not publish a sealed round in existing shared scoring tables, Feed, scorecard links, or public history before the match ends. The production Cup needs a private score entry path and private storage; review every route, query, export and notification. The local lab is NOT a security boundary.
3. Connect the shared Cup UI to authenticated API, with membership validation, revision conflict handling, explicit score correction workflow, and server-side deadlines/extension/forfeit rules. The new shared frontend is connected in code behind CONFIG.PRESS_SHARED_CUP, but is disabled and has not been exercised against a live API. The separate local lab remains independent.
4. Confirm course/tee schema and eligibility, handling of alternative pars, plus handicaps, allowable indexes, course verification, index snapshot timing, and tie policy. Test fairness using representative historical/synthetic data before settling competitive rules.
5. Review exact storage SQL and deployment sequence with owner; apply only approved new migration. Test RLS, grants, service-only access, score redaction, replay protection, concurrent submissions, idempotency, and lack of leaks from other features against a separate test project.
6. Extend existing AI Round Journal safely: preserve raw input even if extraction fails; reconcile overlapping live notes with a full-hole recap only after confirmation. Use stage facts for match replay and approved facts for published summaries; never expose raw private notes. The initial private Coach Mode now consumes existing journal facts with sample counts; a conversational coach, direct private Cup journal capture and AI match prose are still outstanding.
7. Add direct round import from authorized sources and robust reviewed screenshots. GHIN direct access is unverified; do not assume adjusted total scores are hole-by-hole actual scores. Native round handoff requires sealing and score provenance review.
8. Full real-browser and iPhone accessibility, offline behavior, speech recognition, and deployment smoke tests. Run the existing AI suite before merging AI changes. Update the live blueprint and version when an actual release is approved.

## Deferred
Round-robin seeding, consolation bracket, automatic reminders, full season archives across years, AI match prose, conversational Coach Mode, direct Cup voice capture, external integrations and betting expansion. No new wagering work is planned until the core golf experience is solid.

## Release approval required
The current account Edge Function creates a session by email without proof of inbox ownership (admin.generateLink followed by token exchange). A normal Supabase session or email-confirmed flag therefore does not establish actual identity. Keep both shared Cup feature flags disabled until the existing sign-in path is changed and verified. Proposed change: use an email-delivered one-time link/code with no token returned to the requesting browser, including existing members; preserve member UUIDs and all historical data. This is an explicit sign-in change requiring owner approval. Separately approve the SQL in `docs/championship-storage-proposal.sql` (new service-only table, no changes to existing tables or policies), the AI function deployment for journal extraction, and the championship Edge deployment after staging tests. Do not merge or promote incomplete features as a finished release.
