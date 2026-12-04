# The Press — V2 clean-sheet rebuild specification

**Implementation brief for Claude Fable | December 3, 2026 | 2027 product vision**  
**Status:** owner-directed requirements and proposed implementation details. Not an assertion of deployed features.

> The Press — Private. Sometimes friendly. Always competitive.  
> Any course, any day. A golf club without a clubhouse.  
> Play your golf. Compete together.

## 0. Mandate and delivery contract

The owner wants a **total rebuild**. Design a coherent application from first principles rather than trying to retrofit the existing frontend or preserve its component hierarchy. The legacy repository is reference material for existing functionality, data compatibility, tested golf calculations, and operating restrictions. You may reuse verified pure functions when useful; do not let legacy UI architecture dictate V2.

The owner has supplied **The_Press_Pitch_Deck_2027_Revised.pdf** (23 pages) to Claude. Read it with this specification. The six most recently approved phone mockups in that deck are the visual reference. The latest decisions recorded here supersede older deck copy. Score examples and drawn holes in the deck are illustrative, not validated course data. Do not reproduce their arithmetic mistakes in actual scoring logic.

**Division of labor:** Fable builds the working framework, flows, contracts, domain engines, persistence, fixtures and functional screens. ChatGPT and the owner will do the final artwork and high-fidelity visual refinement after the framework is in place. The first build should already use the new warm editorial aesthetic, not a generic SaaS theme, but do not spend the first build on elaborate final artwork. Give visual designers clear component boundaries, replaceable asset slots, responsive design tokens and a stable design-lab with representative states. Do not use static screenshots as interactive screens.

### 0.1 Non-destructive clean sheet

- Create a new development branch (suggested `v2-rebuild`) and isolated preview/test environment. The current app remains available; no force-pushing main, database reset, destructive schema change or silent historical-result recalculation.
- Read the current `CLAUDE.md` in this repository first. Its owner approval and security restrictions govern live actions. A new architecture is not approval to change login, access permissions, send member data to a new service, alter records, enable an AI function, run a migration or cut over hosting.
- Owner accepted existing email-only honor-system sign-in for a very small club. Retain that interaction for V2 unless explicitly changed. It does not verify inbox ownership; membership, roles and object-level authorization remain essential. Use a compatible identity migration; no duplicate accounts or silently reassigned identities.
- Existing rounds, handicap history, imported records, historical course snapshots, notes, game results, ledger, members and Build board must survive any cutover. Prepare a read-only comparison and reversible migration; existing production tables remain untouched until explicitly approved.
- Public repository: no real member emails, names tied to private records, raw journals, live exports, passwords, service-role credentials, provider keys or private images. Use synthetic fixtures. The private deck already provided to Claude is a reference, not a file to publish to GitHub.
- No launch splash or "what's new" screens unless the owner requests one. Optional tour/help can teach new users; don't repeat marketing text throughout live views.
- Keep this long document separate from `docs/BLUEPRINT.md` (the live idea assistant reads it, max 14,000 characters). Update the latter only to describe actual released capabilities.
- This specification does not authorize a live deployment. Build and test locally or in approved staging. Provide a list of exact migrations, access changes, data transfers, flags and release steps requiring approval.

### 0.2 Delivery expectations

Build a real, connected application, with end-to-end vertical slices: set up -> declare -> play -> submit -> compare -> finish -> record -> follow. No disconnected static demo screens or false working controls. Aim for the broadest coherent first build, including infrastructure for features that are not ready to enable. Report what is implemented, tested, staging-only, disabled and still blocked. Prioritize playing golf over polishing rare features.

Labels:
- **CORE** — working first beta, after tests.
- **GATED CORE** — build now, enable real competition only after scoring/privacy/fairness and owner approval.
- **FUTURE** — contracts, adapters, schema proposals, test fixtures and useful dev prototypes now; no dependency on these capabilities to release core golf.
- **PROPOSED** — a concrete default to allow building. Keep configurable where reasonable and ask the owner to ratify before high-stakes use.

## 1. Product model and non-negotiable philosophy

**Golf comes first.** The Press should never become a burden during a round. A valid hole-by-hole gross scorecard is sufficient for the data-entry portion of competition eligibility. Other agreed eligibility requirements (layout, declaration, handicap snapshot, dates) still apply. Optional stats and voice descriptions are never mandatory. Additional detail rewards the golfer with richer history, coaching, ghost opponents and match coverage. No golfer loses access to ordinary competition for omitting putts, shot notes or GPS.

One scorecard, five levels of competition, in this order:

| Level | Function |
|---|---|
| Practice | Casual round, solo or with friends; no formal competition, or optional ghost play |
| Games | Independent side competitions layered onto any eligible round |
| Challenge | One-off agreed head-to-head match |
| Tournament | Organized event or trip with sessions, teams, pairings and formats |
| Championship | Season-long competition, standings and configurable playoffs |

These are not separate scoring systems or mutually exclusive modes. A physical round can supply scores to a season fixture, a tournament session, a separate agreed challenge and several side games if each rule allows it. Ghost players can be added to compatible games/rounds. Never require entering the same golfer's strokes again. Do not automatically apply a round to a formal match without a valid pre-play declaration.

Three timing/course policies are shared engine capabilities, not more modes:
- Traditional: same course, same time.
- Asynchronous: same course, different days.
- Cross-course: different eligible courses, same or different dates, immutable hole pairing and course-adjusted handicaps.

Challenge, tournament, championship and compatible side games can adopt these policies. Games requiring opponent-responsive decisions (traditional Wolf, discretionary presses reacting to concealed opponent scores, etc.) must be restricted to compatible live formats unless a precise alternate rule is agreed.

The social layer is independent: two friends in the same cart can be followed live by other members just as an asynchronous match can. Make matches feel alive even when friends are elsewhere. All projections must respect privacy and score concealment. Betting remains optional, secondary and disabled by default for new features; focus on golf/points, not wagering.

## 2. Navigation and screen architecture

### 2.1 Proposed global navigation

Replace grainy illustrated bottom icons with four clean, labeled destinations consistent with the deck: **Feed · Play · Compete · Home**. Simple 22–24px line icons, visible labels, underline/ink/green selected treatment. The old illustrations become meaningful editorial assets rather than navigation glyphs. No fake crest at top right.

- Feed: live activity, followed matches, recent results, chat, club records.
- Play: start, resume, import, recent rounds.
- Compete: invitations, challenges, games, tournaments, championships, archive, create.
- Home: personal statistics, handicap, rounds, profile, course library, settings, coach if enabled, club utilities and Build board.

Use a desktop rail and spacious main/content columns if needed; do not stretch a mobile card across desktop. A round uses contextual **Hole | Card | Games | Standings** tabs and a Journal entry (tab or overflow). Avoid nested tabs everywhere. The active round is easy to resume from global navigation.

**Only one AI note launcher:** small round green pencil bottom right during an active round. No Describe Hole N/N-1 buttons or extra permanent recording form. Hide FAB when not relevant, such as setup, Feed, generic standings or an opponent's round. Never overlay score/finish controls.

### 2.2 Route map (suggested; adapt to static hosting)

| Screen group | Routes / children |
|---|---|
| Feed | /feed, /feed/live/:id, /feed/post/:id, /feed/chat, /feed/records |
| Play | /play, /play/new/course, /players, /ghosts, /games, /review |
| Active round | /play/round/:id/hole/:number, /card, /games, /games/:gameId, /standings, /journal, /finish |
| Import / history | /play/import, /play/import/review, /play/history/:id |
| Compete | /compete, /compete/challenges, /new, /:id, /:id/declare, /:id/match, /:id/card, /:id/result |
| Tournaments | /compete/tournaments, /new, /:id, /:id/sessions/:sid, /:id/standings, /:id/settings |
| Championships | /compete/championships, /new, /:id, /:id/fixtures, /:id/standings, /:id/bracket, /:id/settings, /:id/archive |
| Home | /home, /home/rounds, /stats, /handicap, /courses, /courses/:id, /coach, /settings, /club, /build |
| Developer gallery | /design-lab (synthetic, dev-only) |

Route names are a suggestion, not a requirement to use a particular router. Deep links must work on reload (including GitHub Pages subpath, hash router or compatible fallback). Browser back and scroll restoration must work. Route guards derive from server projections, not UI hidden buttons. Feed links open spectator views; never redirect spectators into editors. Navigating to a round never creates one. Resumable setup drafts are local until explicit start.

### 2.3 Common screen contract

For each route define: actor/role, inputs/data source, initial/loading/empty/error/private/offline states, visible actions, validation, success destination, back/cancel behavior, and accessibility. Preserve local input while realtime data refreshes. Use unobtrusive pending indication, stale data timestamp when needed, clear retry, and no jumping scroll. Don't present controls that do nothing. No unexplained disabled screen: show why a format/course is unavailable. Separate setup from live play; expose only moment-relevant decisions during the round.

## 3. Graphical design — approved new aesthetic

### 3.1 Art direction

The new deck is the source of truth, not the old app UI. Warm private-club printed scorecard, antique sporting illustrations, editorial typography, warm cream paper, dark ink and quiet forest green. Sophisticated, whimsical, tactile. Avoid grainy/gritty logos, heavy texture, high-saturation dashboards, gratuitous badges, huge rounded SaaS cards or gradient everything. Use whitespace, thin ruled dividers, large type and tasteful illustrations to convey premium quality.

Signature original artwork: vintage marksman with rifle/golf iron mounted on top, stored at `icons/marksman-cut.png` in the existing repo; authentic app crest at `icons/icon-192.png`. Do not invent a replacement crest. Retain the signature rifle-and-club motif as branding, not gameplay. The new golfer illustration should use that same warm flat cap, cream/tan sweater and muted blue details, swinging a golf club with the club **behind his head** in follow-through, not passing in front of his face. Use the swinging golfer on appropriate setup/cover/practice scenes; do not place a giant illustration on every live screen. Art should feel like part of a classic sporting publication. Preserve image aspect ratio; crop intentionally.

The hand-drawn overhead golf holes in the approved mockups are a key motif: painterly/engraving-like fairway, bunkers, green, trees, muted red flag. A generic illustration is not a verified course map. Mark as illustrative if it could be mistaken for accurate layout; avoid invented yardages/coordinates. Section 6 specifies the future real-layout pipeline.

### 3.2 Design tokens (initial proposals; final visual pass can change tokens)

| Token | Suggested value |
|---|---|
| paper | #F7F2E6 |
| card | #FFFDF6 |
| paper-muted | #EFE8D8 |
| ink | #1E1D19 |
| muted | #55544A |
| rule | #D6CCB5 |
| green | #2E5134 |
| green-soft | #E1E8DA |
| gold | #A8792E |
| rust | #8A3A22 |
| ghost | warm olive-gray, italic names, readable contrast |
| display | Playfair Display or suitable elegant serif |
| body | EB Garamond or suitable readable serif |
| dense UI | system sans where clearer; tabular numerals |

Local fonts if properly licensed; no runtime external font dependency. Wordmark italic serif approx 25–30px; headings 24–34px; body 16–18px; labels 12–14px; big hole numeral 48–64px. Scores and yardages tabular and upright. Ghost names italic, not the numbers. 4/8 spacing grid, modest 6–10px card radius, hairline rules, little shadow except sheets/FAB. 44px minimum tap target, 48–56px ideal for scores. Strong contrast in sunlight, large-text/zoom support, reduced motion. Do not rely on color alone for outcomes: combine number/arrow/shape/labels.

### 3.3 Device and screenshots

Build actual responsive portrait views, not phones drawn into the app. Use approximately 402x874 CSS-pixel baseline for review, test 375/390/402/430 widths, landscape and desktop. Verify real current iPhone frame dimensions when producing marketing screenshots. Crop top half/top two-thirds for deck images instead of stretching phones. Honor notch and safe-area insets; no bottom content obscured by nav/FAB. Dense scorecards may scroll horizontally with sticky row headers and current-hole emphasis; never shrink text until illegible.

Remove deck copy from live interface: no "one scorecard powers every active competition", "play the chase" marketing tagline, explanatory cards on each hole, unnecessary "Practice Mode" banner once round is active. Setup labels are functional. Show actual data/controls, not a tour. Use contextual help only on demand.

### 3.4 Six approved mockup references

1. Practice setup: golfer, course selector, Ghost player dropdown (your past / friend's past / simulated pro), source and strokes control, start.
2. Live Ghost round: big 07, par/yardage, overhead illustrated hole, italic historical opponent/date, actual scores and one-touch stats.
3. Add game: open scrollable game-format dropdown with multiple choices and a scrollbar; no hardcoded favorite tile. Participants, allowance, hole scope and game-specific rules.
4. Live round + side game: big illustrated hole, prominent score choices, optional stats, Games in play with actual status. No setup marketing.
5. Async challenge: Ryder Cup-style cumulative match strip, current hole, optional revealed intermediate state if recorded, opponent final hidden, own score submission compares. Intermediate detail belongs to a gated future replay capability; score-only works today.
6. Cross-course: Nantucket Golf Club scorecard in natural order on top, Great River Golf Club (Connecticut) matched holes below, par/SI/gross/net rows, status boxes. Do not use letter codes for winner or fake exact real-world hole data.

Other approved views: Feed with **Follow live** (not Watch live), individual match results, clubhouse chat, season standings, bracket, tournament setup/dashboard, challenge setup. In deck sample standings owner is last. In production sort by actual results, never by name/favoritism. For head-to-head summary where ranking/lead is the point, render trailing player above leading player as requested; the cross-course alignment view keeps live/natural course on top (fixed course identity takes priority over dynamically shuffling rows). For general rankings use explicit sortable ranking defaults and test that the actual data is coherent. Ask owner to resolve ambiguous desired general leaderboard direction if needed.

### 3.5 UI architecture to support later ChatGPT visual work

Create a dev-only design lab with deterministic synthetic fixtures and controllable time. Each screen can be opened independently without production data or creating records. Provide fixture IDs for empty/live/final/offline/guest/ghost concealed/ghost revealed/tie/lead/trail/active press/Wolf decision/invitation/cross-course/invalid layout/bracket/privacy/spectator states. Provide a screenshot command for representative routes at target viewport. Document route -> fixture -> component -> art slot. Use semantic tables and reusable controls such as ScoreTile, HoleStrip, MatchStrip, CardGrid, StatChip, PlayerRow, CourseArt, GameSettingsForm, ModalSheet, VisibilityControl, EmptyState and RoundNoteFAB. Keep engine logic out of these components; visual refinement must not affect match arithmetic. Use local assets and avoid external image requests during play.

## 4. Core entity model and relationships

Use one durable round and one canonical gross score per (round, participant, actual hole). Each competitive occurrence references scores and snapshots; never duplicate mutable score entry into multiple forms. A participant is a member, round-scoped guest, or ghost; a ghost is a read-only historical/simulated source, not an account or actual physical round. A game is scoped to one or more eligible holes and participants; a challenge has agreed terms and one fixture; a tournament has sessions/fixtures; a championship has stages and fixtures. A fixture can use a round reference and immutable submitted-score snapshot. An event projection for a spectator is separate from authoritative private storage.

Use UUIDs, UTC timestamps plus IANA event time zone, schema/ruleset versions, immutable course/tee/handicap snapshots, explicit status enums, idempotent mutation keys and revisions. Store integer strokes, nullable stats, exact money minor units only if future wagering is approved. Keep aggregate read models rebuildable from canonical records and audited results. Do not use zero to mean missing. Never treat historical GHIN adjusted totals as actual hole-by-hole scores.

## 5. The primary journey — Play and round setup

### 5.1 Play home
Show resume current round, Start round, Import round, and recent rounds. Contextual pending challenge/fixture if valid. Do not automatically attach a competition. Member selects a fixture from Compete or uses the appropriate round setup action. If more than one active round, show choice instead of discarding one. Resume offline cached round without network when safe.

### 5.2 Round setup screens
1. Course: searchable library, recent/favorite courses, course logo if present, choose tees and actual layout (18/front 9/back 9/approved 9-hole card), play date/time, resolve alternate pars. Search alternatives; add a course if missing. Never require artwork to start.
2. Players: default self; add existing members, local/round-scoped guests and ghosts where eligible. Choose tee per player if different, tee order for relevant games, handicap/index snapshot. Guest can provide a display name and optional handicap, not a required email. Guest is not automatically a member. Scorekeeper role explicit.
3. Ghost player: optional expandable setup only; detailed section 8. No extra steps if off.
4. Games: optional Add game; select formats and scope; can skip. Do not ask for wagering settings by default.
5. Competition links: show accepted/eligible challenge or event fixtures selected explicitly; surface conflicts (round used elsewhere, privacy, dates, layout, rules). Make eligibility rules visible in review, not after the round.
6. Review: course/tee/layout/date, players, computed strokes per competition, side games, visibility and data obligations. Start/Tee off creates round and links atomically once. If invalid, highlight the affected row and retain draft. Resuming/canceling does not create a second round.

Setup may be a short progressive form rather than six full pages. Keep solo practice fast. Provide defaulted recent course/tees, no repeated input where data is known. If offline starting a casual round from cached verified course is supported, stage it with temporary UUID/idempotency key and clearly disallow formal match commitment until server confirmation.

### 5.3 Guest players
Allow recording a playing partner who has no account, including games. Create a scoped guest profile owned by creator or club policy, not a fake login identity. At finish, optional invite/share link. Claim/link history only with clear consent and proof/owner review appropriate to the honor-system model. Never merge by display-name match. Existing guest rounds remain snapshots. For formal events default to registered/accepted members; organizer may explicitly permit guest participation under approved rules.

