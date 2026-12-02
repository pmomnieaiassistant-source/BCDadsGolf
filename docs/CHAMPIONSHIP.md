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

## Verification
- All eleven committed pure regression cases passed using a JavaScript harness executing the checked-in functions.
- Simulated DOM events exercised sample setup, locked courses, CSV review, score entry, journal fact import, 18-hole chase, archive, series update and recap link.
- The browser UI has not been tested on a real iPhone; existing AI extraction changes have not been deployed or validated against live AI. Draft database adapter and migration have not been integration-tested.

## Production release gates
1. Verify identity: the existing email-only sign-in makes impersonation possible. Do not enable shared Cup play until an approved identity solution and access tests exist. Do not modify existing auth/RLS without explicit approval.
2. Do not publish a sealed round in existing shared scoring tables, Feed, scorecard links, or public history before the match ends. The production Cup needs a private score entry path and private storage; review every route, query, export and notification. The local lab is NOT a security boundary.
3. Connect the shared Cup UI to authenticated API, with membership validation, revision conflict handling, explicit score correction workflow, and server-side deadlines/extension/forfeit rules. The current browser lab is not connected to this API.
4. Confirm course/tee schema and eligibility, handling of alternative pars, plus handicaps, allowable indexes, course verification, index snapshot timing, and tie policy. Test fairness using representative historical/synthetic data before settling competitive rules.
5. Review exact storage SQL and deployment sequence with owner; apply only approved new migration. Test RLS, grants, service-only access, score redaction, replay protection, concurrent submissions, idempotency, and lack of leaks from other features against a separate test project.
6. Extend existing AI Round Journal safely: preserve raw input even if extraction fails; reconcile overlapping live notes with a full-hole recap only after confirmation. Use stage facts for match replay and approved facts for published summaries; never expose raw private notes. Future private Coach Mode should consume chronological notes with provenance and distinguish recorded facts from inferences.
7. Add direct round import from authorized sources and robust reviewed screenshots. GHIN direct access is unverified; do not assume adjusted total scores are hole-by-hole actual scores. Native round handoff requires sealing and score provenance review.
8. Full real-browser and iPhone accessibility, offline behavior, speech recognition, and deployment smoke tests. Run the existing AI suite before merging AI changes. Update the live blueprint and version when an actual release is approved.

## Deferred
Round-robin seeding, consolation bracket, automatic reminders, full season archives across years, AI match prose, Coach Mode, external integrations and betting expansion. No new wagering work is planned until the core golf experience is solid.
