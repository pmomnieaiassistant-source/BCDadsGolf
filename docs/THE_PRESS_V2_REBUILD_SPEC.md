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

## 6. Course library and evolving course intelligence

The owner specifically wants the course catalog to become richer over time. A course must be usable with a basic scorecard on day one, but the agent should gradually build logos, real hole layouts, illustrations and course context as members contribute material. Missing visual detail must never prevent golf.

### 6.1 Course screens and canonical layout data (CORE)

- Course directory: search normalized name, town/state, aliases, recent/favorites, logo thumbnail or plain initials fallback, verification state. Search and deduplication before create; distinguish same-name clubs, resort properties and individual 18-hole layouts. One club may have multiple courses; avoid collapsing them. Preserve stable internal IDs and aliases.
- Course detail: authentic logo if saved, course/club name, location, tee table (rating, slope, par, rating category where supplied), front/back totals, 9/18 hole card, yardages, stroke indexes, alternative layout notes, verification/history, optional illustrated hole gallery. Tabs Card | Holes | Details; Edit via owner/member policy, not implicit overwrite.
- Hole detail: number, par, SI, per-tee distances, actual layout artwork if available, course notes and private player memories separated. Decorative generic art distinctly labeled if shown. If no image, simple beautiful typography and card.
- Add course wizard: search -> scan printed scorecard (front/back, up to supported limit) or type -> review structured fields -> save -> optional add logo / hole overview photos. Required for casual play: actual holes/pars and a usable layout. Competition eligibility additionally requires approved rating/slope/tee and stroke indexes; missing data means "not eligible for handicap-adjusted matches yet", not guessed numbers. Rating/SI ambiguity must be resolved before official use.
- Review screen: side-by-side source and editable fields, highlight unreadable/missing values, distinguish extracted from verified. Validate exact selected hole list, unique numbers/SI, pars, rating/slope, tee labels, yards, nine-hole layout, alternative pars, totals and source provenance. Support front/back split, genuine nine-hole courses, 27/36-hole facility combinations, different tee rating categories, temporary/alternate pars. Never derive a supposedly official nine-hole rating by blindly halving an 18-hole rating.
- Save a new layout version on a correction; require reason for played layouts; existing round and match snapshots remain immutable. Merge duplicates by mapping aliases and new references only after review; don't overwrite historical IDs/snapshots. Admin audit list includes proposed edits and before/after changes. Course art revisions are independent of scoring layout revisions.

### 6.2 Course logo capture (CORE contract; enrichment can be gated)

At course creation offer optional logo input: uploaded image, an authorized official source URL or skip. Store the actual club/course logo in an asset registry with course association, source, attribution/rights status, review state, fetch date, MIME, dimensions, checksum, original and normalized variants, focal crop, alt text and version. Use logos only where reuse is permitted and owner has approved any external transfer; do not scrape or republish private/copyrighted material without authorization. Do not invent a crest, stretch logos or add heavy texture. If source cannot be saved legitimately, use monogram/name and keep a review task. Logo files should be served from authorized storage and cached locally; no uncontrolled third-party hotlinks on live screens. Keep course logo small and legible in picker/detail/round header, not as a distracting watermark.

### 6.3 Hole-overview ingestion -> verified geometry -> illustrated artwork (FUTURE, scaffold now)

The hand-drawn hole illustrations approved in the deck should ultimately correspond to the **actual** course layout, not a generic golf hole. Support optional authorized overhead imagery per hole: member-uploaded overview photo, printed hole diagram, clubhouse-provided map, licensed aerial/geospatial asset, or other legitimate source. Do not assume an API to commercial golf apps/maps or permission to use imagery merely because it is visible online.

Pipeline:
1. Create enrichment task with course/layout version, hole ID, source type, user-supplied file/URL, intended rights, author and upload consent. Validate MIME, size, dimensions, malware/metadata policies; strip EXIF location not necessary for intended course geometry. Store original privately with appropriate expiry/rights; do not publish raw source automatically.
2. Extract/trace a structured hole outline draft from authorized overheads: tee boxes (where visible), general play direction, centerline/dogleg, fairway and rough polygons, green, bunkers, water, tree lines, paths, hazard notes and optional scale/orientation. Store coordinates in a normalized local image coordinate system (0..1), with explicit source confidence and optional georeferencing only when authorized/verified. Mark unknown elements unknown. A diagram is not a surveyed measurement; do not infer precise yardages, distances to hazards, GPS location or slope from a visual impression.
3. Human review: overlay vector trace on original source, add/remove vertices/features, confirm hole number/course/tee/rotation, orientation and geometry confidence. Approve a layout representation independently from rating/scorecard data. Keep source revision and review timestamp. If source is poor, mark illustrative and do not claim exact geography.
4. Render an artwork draft in The Press style: warm cream negative space, muted sage/olive fairways, warm sand bunkers, delicate ink/engraving or watercolor texture, trees with fine hatching, small muted red flag. A deterministic SVG renderer using reviewed geometry is preferred for consistent topology and easy styling; optionally use an image-generation provider as a style layer with explicit approval for sending authorized images, then compare generated composition to verified geometry. Art must preserve the relative hazard/green/tee locations, doglegs and major features. Do not let a generative model change the shape/positions without a review.
5. Approve art, publish a versioned rendition with source/geometry version and alt text. Store thumbnail, lightweight mobile illustration, larger gallery variant, and optional geometry vector. Never silently replace an existing approved illustration; allow rollback. Provide crop-safe art slots and orientation metadata for the later visual pass.
6. At runtime use best approved asset: exact verified layout illustration > reviewed schematic (clearly labeled) > generic decorative landscape (clearly not the hole) > no art. Always prioritize score entry and load speed. No network lookup or AI generation on the tee.

### 6.4 Agent-driven incremental enrichment

Implement an asynchronous task queue/worker abstraction, not synchronous work during a round. Possible task types: duplicate course check, scorecard extraction, missing tee data, authorized logo retrieval, hole source classification, geometry trace, artwork generation, verification reminder, asset resize, accessibility text. Proposed task lifecycle: queued -> running -> draft_ready -> needs_review -> approved/published or failed/rejected. Include attempts, idempotency key, source revision/hash, model/provider version, safe error and next retry time, provenance and cost budget. Only approved data enters canonical competitive course snapshots; agents may prepare drafts but never autonomously overwrite course handicap data or publish uncertain claims.

Admin/curator Course enrichment view: completeness grid per course (logo, tees, rating, holes, verified overviews, illustrations), per-hole progress, approve/correct/reject, attach source, retry. Prioritize courses members use most, then missing handicap-critical data, then logos/illustrations; no scraping or unsolicited uploads. Deduplicate jobs by course+hole+source hash. If only one of 18 holes has an overview, publish that one independently; no requirement to complete all holes. On adding a new course, create optional enrichment tasks for missing logo/art (not jobs that assume internet assets are authorized). Let members gradually contribute details, flag discrepancies and propose changes. In the long term, personal journals and verified public course facts can enrich private course strategy; keep private anecdotes separate from shared verified course features.

Suggested entities: course, course_layout_version, tee_rating_version, hole_layout_version, course_asset, hole_geometry_revision, hole_art_revision, asset_source, enrichment_task, review_event. Store approval, visibility, source licensing, hashes, expiry and attribution explicitly. Separate public decorative art from private original uploads. Configure job provider interface (disabled/stub by default), budget, review queue and storage bucket proposal. No provider or external sourcing is live until explicitly approved. Tests: missing imagery fallback; duplicate source; changed layout invalidates stale geometry; no fabricated dimensions; rights-denied image not published; rejected art cannot be used; original deletion/retention works; round snapshots unchanged; no art requests during score commit.

## 7. Live round, scorecard and journal (CORE)

### 7.1 Hole screen

Actual round context, not marketing title. Wordmark/back/overflow, course and tee, hole strip (1–9/18, active/completed/unknown; horizontal scroll if needed). Big two-digit hole number, par, stroke index, yards and compact illustration. Display relevant competition summary (e.g. 1 up through 6) only if present. Score rows for live players and read-only ghosts/opponents; player name, gross/to-par through recorded holes, handicap stroke indicator. Leading/trailing labels explicit. Main score entry gets the most space; don't put a large illustration between the thumb and score controls. Design for one-handed outdoor use. Current hole is a physical hole in this round, not match ordinal if cross-course mapping differs.

Score control: single tap on common gross values (e.g. par-1 through par+3, plus 1/2 and more sheet as needed), or large minus/par/+ fallback with accessible value. Do not use fiddly vertical spinner. Unentered score displays dash or unselected suggested par (not counted until tapped). Keep actual stroke count, not net. More opens 1–99 numeric picker/keyboard as appropriate; no silent cap/truncation. Undo/clear explicit. Voice entry and manual entry share canonical model. A golfer can enter scores for authorized playing partners; stats private/own by default unless permission supports others. Guest scores work like local scores. Draft state separate from committed state.

Optional one-touch stats:
- Tee shot for par 4/5/6: left, fairway/center, right; extended options bunker, OB, water, other/miss. Model directional accuracy separately from lie/outcome and penalties (a right fairway bunker is both miss/right and bunker if known); don't infer one from the other. Par 3 FIR N/A, never counted as miss. Tap selected chip again to clear if appropriate.
- Putts: 0, 1, 2, 3, 4+ opens exact numeric entry. Unknown distinct from zero. Do not record "4+" as four.
- GIR: Yes/No/Auto with explicit unknown. Derive only from valid score/putt information and clearly defined strokes-to-green convention; actual golfer confirmation overrides. A chip may show a computed result but retain source. Fringe putts/penalties can make naive gross-minus-putts insufficient; accept actual GIR if stated.
- Penalties and bunker strokes: optional expandable chips/count sheet. Bunker strokes count actual bunker shots (not number of bunkers entered); penalties count strokes, not events. Never add penalty again to gross when already included.
- Journal voice note via sole green round pencil button, current hole default with selector for previous/any hole. Save and return immediately; parsing can complete later. Browser speech recognition where available, fallback keyboard dictation/text. No background microphone. Explicit consent and stop/cancel. No repeated Describe Hole buttons.
- Skip optional stats. A complete gross score alone is valid.
- Previous/Next hole controls and swipe gesture (not sole navigation). Normal casual play may jump to any physical hole; concealed competition progression cannot reveal future holes by jumping.
- Finish hole for async: explicit final score confirmation (own draft still editable before submit), server commit and opponent reveal atomically. No "tap to see final" before commitment. For ordinary round direct edits autosave with visible unobtrusive status; moving to next hole does not double-submit.

### 7.2 Card tab

Printed scorecard hierarchy, rows for par, SI, each participant's gross and optional net, totals OUT/IN/TOTAL and to-par. Partial totals show holes played (e.g. 6/9) and no fabricated scores. Birdies/eagles circles, bogey boxes, double or worse appropriate distinct markings, text accessibility labels. Dense columns can horizontal scroll; keep names/row labels sticky and highlight current hole. For multi-tee, show player-specific par/strokes context and clarify if comparing net-to-par. Tap hole opens authorized editor or read-only detail. Ghost date italic; hidden holes remain dash/lock until reveal, not merely CSS hidden. Score status boxes must remain mathematically coherent and accessible.

### 7.3 Games / standings / finish

Games tab: all independent game instances, actual rule summary, active status, participants, points, next relevant decision, details, Add game action. Standings: current round gross/net standings, completion counts, primary competitions and game summaries. No need to visit every game after each score entry. Show unfinished games as provisional. When a match clinches early, preserve result and allow remaining physical holes to be recorded for the golfer's history without changing decided result.

Finish: review incomplete holes, unsynced entries, linked competition submission, optional stats, visibility, journal pending. Never fabricate missing holes. Confirm ordinary round completion separately from match submission; for score-only import, require actual hole scores if used competitively. Casual partial rounds allowed with clear status and excluded from complete-round aggregates. A formal match may finish 3 & 2 before full card, but championship fixture completion and full designated-round eligibility are separately defined; retain trailing holes if played, never reveal unnecessary sealed holes prematurely. Reopening a casual round follows existing edit rights; submitted competitive scores immutable except formal audited correction path. Guests invite option on completion. Completed round result links to authorized history and Feed as appropriate.

### 7.4 Round import and manual score entry

Import from scorecard photos, reviewed CSV, manual holes, total-only historical entries, existing legitimate exports (GHIN/other app if available and authorized). Do not imply direct GHIN/Arccos API exists. OCR/AI extracts draft, display original review, choose player, resolve course/tees/layout/date, verify gross/adjusted provenance, each hole score and optional stats. Invalid/missing fields highlighted, not guessed. Original scorecard file deletion/retention per consent and existing approved policy; never publish raw scans. Save only on explicit review. Total-only rounds may support personal history with correct label but not match/ghost hole comparisons. Adjusted gross isn't necessarily actual strokes; don't treat it as eligible raw score. Duplicate import detection (source id or content hash + date/course/player), user review; never delete history automatically.

### 7.5 Voice journal / AI extraction

Keep original private text and extracted facts as separate records with source note ID, hole association, extraction version and review status. AI is assistive parser, not authoritative scorer. Example: "Tee shot 250 yards into the fairway bunker, 140 out, missed right, chipped on, two-putted" -> candidate five strokes, two putts, missed fairway, no GIR on par 4, one bunker shot if the second shot actually played from bunker; don't infer unspecified club, distances or exact hazard positions. Explicit score statement overrides uncertain inference only after validation. Preserve narrative even if extraction fails. Distinguish intended ("I'll hit seven iron") from actual ("hit seven iron"). If several notes overlap one hole, do not sum duplicate shots; preserve independent facts, propose reconciled sequence with review. Do not rewrite existing notes.

Suggested structured facts: hole number, explicit gross, putts, FIR status/direction, GIR, penalty count, bunker shots, club, shot stage, start/finish lie, target and actual distance with units, observed/inferred, confidence, source note revision. Whitelist values and cap lengths; plain escaped text, no executable content. Raw text private by default. Score updates only to authorized own round and current allowed state; show proposed changes or unobtrusive applied summary with Undo when safe. If score already committed to sealed competition, journal cannot edit it; route formal correction. AI failure must not block manual scoring. Store speech transcript (not continuous audio) only as approved. Use AI request limits, dedupe keys, privacy-respecting logging and synthetic tests.

## 8. Ghost Player — optional practice/game layer (CORE; simulation gated)

### 8.1 Ghost setup (approved wording and flow)

Ghost Player lives in round setup and Add player. Can also add to eligible existing rounds/games for an explicitly chosen future hole scope. It is optional and not a sixth competition level. Menu:
- Your past round.
- Friend's past round.
- Simulated round (choose target handicap / simulated professional).
- None.

For own/friend historical selection, choose eligible course/layout, optional specific last round or a random pool of recent rounds / best recent N / other clearly defined sample (owner's preference is not knowing exact selected round for random option). Filter completed actual hole scores, compatible layout or explicitly approved cross-course policy, valid historical handicap/tee snapshot, visibility and permissions. Favor better-recorded rounds when the user chooses richer experience; use configurable score-independent quality criteria (coverage of optional stats/shot facts, not cherry-picked opponent outcomes). Random selection by deterministic persisted seed or server random draw once per match; record candidate policy and source ID privately. Do not reroll after seeing scores. Let golfer choose/adjust stroke allowance or fixed strokes, no money or stakes language. Option to notify friend or not; notification only if desired and allowed. Selecting an already known specific last round is fine, but random choice should not leak score/date if that reveals answer until appropriate. If no valid history, explain reason and offer simulation or ordinary solo round.

At start snapshot the ghost source, its historical handicap at time of play, original tee/layout, selected hole mapping, eligibility and consent. Do not use today's handicap to rewrite a round from five years ago. If handicap missing, offer clearly labeled manual casual override or scratch only if permitted, never treat as verified competitive handicap. Adjustments apply to ghost game only, never rewrite golfer's historical stats. A ghost is read-only. Add multiple ghosts if compatible game supports it; e.g. live golfer and friend compete with an eligible historical ghost on a team/best-ball or independent ghost match (game-specific rules determine compatibility). Do not claim ordinary Wolf works with a historical ghost that cannot make live choices.

### 8.2 Live Ghost screen

Same live Hole/Card views as ordinary play. Names italic and date ("Kev · Jul 17, 2025" in private deck example), subtle ghost identifier, not giant marketing panel. Score-only mode reveals corresponding historical score after own hole completion. Optional richer replay only when data and permissions allow. A known chosen historical round may already be familiar to golfer; do not present secrecy as guaranteed in casual ghost play. Match strip shows cumulative result, independent from any formal competition. Historical source round is never edited, duplicated as a physical round, credited a new played round or added to ghost owner's handicap/statistics. Record ghost-game outcome as a game result if allowed and label it clearly as ghost/simulated; never mix simulation records into real wins/losses or handicap. Friend notification optional and not a challenge invitation.

### 8.3 Simulated golfer (FUTURE/GATED)

Design provider interface returning an immutable complete scorecard distribution for a given approved layout, tee, target handicap, random seed and model/version. Simulated pro round means a statistical opponent, not real named professional data or impersonation. Generate full card before live play; keep score hidden and do not change it based on player's score. Use course rating, slope, par, SI and calibration dataset where licensed/approved; model realistic score dispersion/correlation, variance by par/skill, plausible extreme values. Do not simply assign gross equal to par+allocated strokes every hole. Test reproducibility, total-score distribution, per-hole distributions, variance, plus/scratch/high handicap, no impossible negative scores, no result-dependent adaptation. Label synthetic/provisional and no handicap official claims. Until validated, enable only in local demo/practice with explicit label, not official competition.

## 9. Game engine and Game Mode (CORE + gated extended formats)

### 9.1 One engine, configurable formats

A game is an independent competition instance over selected round participants and hole scope. It subscribes to canonical gross scores and explicit game events. Never creates a second physical round. Multiple games can overlap holes and participants. The same round might be a Summer Cup fixture and a three-hole side match with a playing partner. Their rules and outcomes are separate. Use a format registry rather than a growing if/else in the view. Each format definition has stable id, ruleset version, eligibility, settings schema, defaults, live decision schema, pure reducer/scorer, result serializer, explanatory help, tests and compatibility metadata.

Suggested interface (illustrative TypeScript):
```ts
interface GameFormat<Settings, Event, Result> {
  id: string;
  rulesetVersion: string;
  eligibility(ctx: GameContext): ValidationResult;
  validateSettings(raw: unknown, ctx: GameContext): Settings;
  requiredEvents(state: GameState, holeId: string): DecisionSpec[];
  validateEvent(raw: unknown, state: GameState): Event;
  compute(input: Readonly<{
    settings: Settings;
    layout: LayoutSnapshot;
    participants: ParticipantSnapshot[];
    scores: GrossScoreMap;
    events: Event[];
    scope: string[];
  }>): Result;
  compatibility: {
    minPlayers: number;
    maxPlayers: number;
    teamSizes?: number[];
    simultaneous: boolean;
    asynchronous: boolean;
    crossCourse: boolean;
    ghost: boolean;
    requiresLiveDecisions: boolean;
  };
}
```
Settings definitions drive both UI and server validation. Same reducer on client for optimistic provisional results and authoritative server. Pure computation accepts no clock, network, mutable global or model. Explicit decisions carry timestamps, actor, eligibility context and revision. Recompute deterministically after approved score correction. Do not silently change rules on old games when updating a format. Keep old scorer/version for replay.

### 9.2 Add Game workflow and screens

Entry from round setup or Games tab mid-round, also from an eligible tournament/season session. Show actual round and scope. Use an accessible searchable dropdown/scrollable sheet listing dozens of formats over time, with visible scroll affordance and disabled reasons (e.g. 18-hole Nassau requires full 18, live Wolf cannot use ghost). Do not show one chosen format as the only favored default. List name and short description; keep tutorial in optional help.

Select format -> participants/teams -> scope -> handicaps -> game-specific rules -> review -> Add. Scope: whole round before play; remaining holes; front/back nine where legal; next 3 or selected contiguous holes. If adding during play, proposed default no retroactive competitive game creation from known outcomes; allow retrospective casual replay only if explicitly labeled and accepted. No preselected monetary stake. Optional participant-confirmation rules configurable; every formal challenge accepts terms. Scope must use actual hole IDs/order, not an assumed 1..18. Press child games have their own start hole and end scope. Game settings locked once applicable play begins; pre-start edits require agreed changes, post-start audit/void/recreate rather than rewrite history.

Live view is concise: game title, eligible players, points/match status, relevant controls only. Nassau front/back/overall + active presses; Wolf current chooser and valid partner/lone/blind options; Vegas team numbers/points; last-three-putt marker if required. Show current and cumulative state, not setup settings repeated. Missing scores/events show pending, do not invent decisions. The engine should not block saving gross strokes merely because an optional side game needs another decision; keep that game's result pending and surface completion action. Completion shows outcome, points breakdown, hole-by-hole, rules version, optional settlements if enabled and explicit finish.

### 9.3 Game catalog and configuration (proposed defaults must be ratified)

Do not treat variant names as standardized universal rules. Show chosen rule definition in review and preserve it. Implement a broad engine/catalog, not dozens of hardcoded bespoke pages. Start with existing familiar formats; additional variations can remain gated until tests. All games can use points/bragging rights without money.

| Format | Settings and calculation |
|---|---|
| Match play | Two players or supported teams; hole scope; gross/net; handicap allowance; lowest applicable net wins hole, ties halve; cumulative 1 up/AS, clinch when lead > remaining. Tie policy explicit (halve/replay/sudden death if new agreed holes). |
| Stroke play | Gross or net total over identical eligible scope; no incomplete card ranked as finished; lower total wins; tie policy configurable. Cross-course requires net-to-par normalization, not raw gross across unequal pars. |
| Skins | 2+ golfers, gross/net, carryover on/off, scope, tie on last hole (unawarded/other agreed rule); award skin to unique low; missing participant score means pending. |
| Nassau | Standard full 18 split front 9, back 9, overall match; separate standings and outcomes; handicap allocation base policy fixed; optional manual/automatic presses. A back-nine-only side game is Match play, not standard Nassau. |
| Presses | Child match with start hole, parent segment/end, eligible trigger, voluntary acceptance or configured automatic trigger at N down (e.g. 2); choose whether child presses may re-press, max count/depth, scope, threshold reference, starting hole convention. Trigger based on finalized preceding hole, not after seeing upcoming result. Persist event once; deterministic idempotence under reconnect/recompute. Freeze terms and never recursively explode presses. Disable discretionary press in asynchronous concealment unless declared decision policy is fair and agreed. |
| Wolf | 3/4 players per configured variant; tee order/rotating Wolf by hole, partner selection before defined shot boundary, lone and blind options, per-side best net/gross ball, scoring matrix (partner/lone/blind win/loss/tie), alternative last holes rotation if chosen. Live only by default. Decisions explicit, no guessing from scores. Points may be non-zero-sum if rule says so; define per-player deltas and test examples. |
| Vegas | 2v2, team pairing, order digit policy (often lower score first), base mapping, double-digit score handling, birdie flip/rollover if configured, handicap treatment and point cap if agreed; difference between combined team values yields points. Example 4+5 -> 45 vs 5+6 -> 56 gives 11-point advantage to lower team under basic rules. No implicit special rules. |
| Stableford | Explicit point table relative to par/net par; configurable modified variants. Unknown/pickup distinction; formal gross-score eligibility remains separate. |
| Four-ball/best ball | Teams, best eligible gross/net score per hole, partner handicaps, require score or defined pickup rule, points/match/stroke variant. Simultaneous or async only if team card and concealment policy support it. |
| Foursomes/alternate shot | One actual team ball score per hole, alternating tee/shot order as agreed; do not pretend it supplies separate individual gross cards. Separate team score subject type and competition eligibility. No fabricated individual handicap record. |
| Scramble | One team score, team handicap policy explicit, drive minimum optional; team-only scorecard, no fake individual rounds. |
| Sixes | Rotate partnerships by predefined 6-hole blocks; explicit 3+ player variant, scoring, scope; draw schedule pre-start. |
| Three-putt / snake | Track last eligible 3-putt occurrence, explicit putt stats required for this *specific side game* only; unknown putts keep side-game decision unresolved, not formal round ineligible. Tie/same-hole order and final-holder consequence specified. |
| Junk/dots | Configurable greenies, sandies, birdies etc.; optional stats or explicit declaration, award policy/ties/carryover. Don't infer achievements from insufficient stats. |
| Custom | Build from safe declarative supported scoring primitives, points tables, team rotations, scope, stroke policies and validated decision events. Do not eval user code or allow AI-generated arbitrary rules to execute. Unsupported custom format stays draft. |

Infrastructure: format schema with field types (enum, boolean, integer, decimal, player list, team partition, points matrix, date, hole subset), conditional visibility, validation and version. Maintain metadata for incompatible combinations, missing optional input, format documentation and examples. Test all variants including no stakes, plus handicaps, ties, partial holes, edited results, two games same score, guests, scope starting at hole 10, early clinch, over-18 strokes, repeated press trigger, unknown putts and player withdrawal. Add formats as independent modules with fixtures and admin feature flag, not arbitrary dynamic JavaScript.

## 10. Challenge Mode (CORE synchronous; GATED CORE asynchronous/cross-course)

### 10.1 Create, negotiate, accept

One-off head-to-head rivalry, declared before play. Compete -> New challenge -> choose member -> format -> rules -> timing/course policy -> optional permitted stakes -> visibility -> deadline -> send. Form includes 9/18, selected eligible layout or allowed courses, tee policy, allowance, who posts first (assigned/alternating/first valid declaration as agreed), tie resolution, whether scores/stats visible to spectators, permitted use of same physical round in other competitions. No default stakes. Invitation recipients see clear terms, Accept / Counter / Decline. Counter creates new terms version and invalidates earlier acceptance. Accepted terms immutable except mutually agreed amendment before play. Expired/canceled/withdrawn states retained with reason; not silently deleted. Notify only meaningful events; privacy rules apply.

Challenge detail: names, format, dates, course/time policy, terms, accepted/awaiting state, Declare/Start match round if eligible, follow controls for authorized viewers. Avoid a prominent "card locked" banner or unnecessary lock icon for ordinary simultaneous head-to-head; show normal status/score. Concealment is only needed where asynchronous competition requires it. After match, Result includes outcome (e.g. 2 & 1, halved), actual hole comparison, ruleset, any approved recap, independent of other games.

### 10.2 Same-time head-to-head

Both can use same physical round or linked rounds if agreement and scoring authority support it. Shared gross scores with authorized updates; realtime projection shows progress through contiguous scored holes. Match status per finalized comparison. Spectators see only allowed shared information. If golfers jointly score, handle conflict with optimistic version checks and transparent corrections. Do not require an opponent to have the app for casual side game; formal challenge acceptance is by member (guest alternative should be explicitly separate).

### 10.3 Same-course asynchronous — sealed scorecard, standard release

State machine:
draft -> offered -> accepted -> declared -> first_playing -> first_submitted -> chase_ready -> chase_in_progress -> match_decided -> finalized/archive. Terminal expired/withdrawn/void/forfeit recorded. Either can post first according to locked terms; race for first slot resolved transactionally; first declaration not necessarily first completion unless agreed. Both rounds designated before play, no retroactive selection of best known scorecard. Scorecard layout/tees and handicap snapshots immutable for competitive scoring.

First golfer records normal scorecard in **private competition-aware pathway**. Existing regular shared scores/Feed/history would leak their totals; sealed data must never enter a readable table/response/log/notification/cache visible to opponent or spectator. The first golfer can see own scores; everyone else sees first round submitted (no totals/hole scores). On second golfer's start, show only authorized metadata, match AS. Opponent result revealed one matched hole at a time only after live golfer commits own gross for that hole. Server transaction validates actor, match, revision, hole, scope, deadline and exact score; writes own immutable submission, derives paired result and authorized projection; idempotent retries return same result. Do not fetch whole hidden card to browser then hide with CSS. No future hole reveal through navigation, client clock, raw realtime updates, export or indirect aggregate stats.

Live screen: real current course/hole, score input, opponent name/recorded status with dash for final score until own commit. Button "Submit final score to compare" for live user. After submit show both gross, allocated strokes/net-to-par where applicable, hole result and updated cumulative match strip. Tap Next hole. Other optional details can be absent. No editable committed score unless formal correction invalidates/reconciles downstream results under audited owner/organizer process. If offline, save local pending score; reveal waits for server acknowledgment. No preloading concealed cards for offline convenience. Show "Saved on this phone — result will reveal when connected"; permit continued offline gross recording if competition policy supports ordered later submissions; never let offline mode bypass concealment.

First golfer's physical round, public round history and overlapping games must not indirectly disclose hidden score. Options: embargo all derived projections until eligible reveal/finalization, or reject incompatible public game links at setup. Default to the safer embargo with clear disclosure. Do not send score notifications to followed users for the concealed card before release. Realtime subscription receives projection events, not raw state. At end, apply agreed visibility and publish permitted results/history, never private raw notes.

### 10.4 Future rich replay (scaffold now; optional)

Approved async mockup illustrates intermediate data such as "On green in 3" or GIR; it is conditional on both golfers supplying enough accurate, timely facts. Core release is score-only hole reveal. Stage machine can support tee -> approach/recovery -> on_green -> putting strokes -> finish, with per-shot evidence and explicit player progression. No early final scores or future facts. Only structured, reviewed, shareable facts; no raw transcript, later summary or hidden-score inference. If first golfer supplied only score, render simple concealed score and reveal on finish. If stage is unknown, say not recorded.

If chaser reports tee right rough, show matching opponent tee outcome if authorized. If both report reaching green and strokes used, show known lies (e.g. "Opponent on green in 3") without future putts. During putting, reveal completed recorded stages only under agreed parity policy; calculate conditional "make this putt and opponent must make theirs to halve" from known net stroke states, not speculation. Never say "putt to win" when opponent result remains uncertain; distinguish possible vs guaranteed. If intermediate facts imply final (e.g. hole-out, holed shot), defer that fact to final reveal or agreed stage. Recovery/penalties can change stage ordering; store explicit shot ordinal and terminal markers, don't infer each sequence begins with tee. Progressive revealing must be resistant to fake advance actions; agree honor-system policy for self-reported stages, record events, do not treat as tamper-proof. Spectators receive exactly the same permitted replay progression, not raw shot chronology ahead of chaser. Do not require this data for eligibility or clutter normal rounds.

## 11. Cross-course scoring and universal competition engine (GATED CORE)

### 11.1 Source and handicap snapshots

Each match has policy (same layout / same course different tees / cross-course), exact 9 or 18 actual holes, selected rating/slope/par, ordered actual hole IDs, SI, verified yardage where available, alternate par choices, handicap index as of declaration/play per agreed policy, allowance and ruleset version. Use immutable snapshots from canonical approved course library; do not accept arbitrary client-supplied rating for official match. First golfer may declare own course before second chooses; **pairings computed before chaser starts/reveals and independent of scores**. Ideally both course choices fixed before either round plays; if allowing first post before second chooses, enforce declared eligible course policy to avoid cherry-picking and compute before any revealed data. Never optimize pairings based on actual score, golfer's result, shot history or predicted winner.

Current repo's experimental method uses course handicap from index × slope/113 + (rating − par), allowance and independent net-to-par; this is not automatically official WHS cross-course match play. Define and version separate policies for same-course standard match vs custom cross-course comparison. Preserve existing historical calculations rather than changing old results. For genuine rated 9-hole layout use applicable 9-hole rating and slope, index contribution per accepted 9-hole rules and actual SI allocation; do not silently halve arbitrary 18-hole rating/slope. If missing exact 9-hole rating, mark ineligible or explicit recreational approximation only after owner review. Confirm formula, rounding, plus-handicap and competition allowance with applicable handicap guidance before official activation. Treat this document's candidate as engineering proposal, not a certified WHS rule.

Allocate signed handicap strokes over selected holes, including >N strokes and plus handicaps (deductions on easiest first under agreed policy). Normalize SI order over the selected nine (may be odd/even or 1–9), never assume contiguous 18. Test negative zero, extreme supported indices, tie rounding, total strokes, mixed tee/layout ratings. Same-course traditional match may use relative playing handicaps from lowest player; cross-course candidate independently allocates each course's playing handicap and compares net relative to each paired hole's par. Document difference in UI help. Do not adjust actual gross score. Gross remains canonical and visible when released.

### 11.2 Deterministic one-to-one assignment

For 9 or 18 selected holes, pair each A hole with exactly one B hole. Same identical layout maps actual hole identity, not arbitrarily same SI. For cross-course, use a deterministic minimum-cost bipartite assignment (Hungarian algorithm O(n^3) or equivalent) with lexicographic priority:
1. Maximize same-par pairs.
2. Minimize total absolute par mismatch among remaining pairs.
3. Minimize relative difficulty/SI rank distance.
4. Minimize normalized length difference within comparable par, if valid yardages exist.
5. Deterministic stable tie-break on canonical layout IDs and hole order.

Use explicit lexicographic cost bounds or exact tuple strategy ensuring lower objectives cannot dominate higher objectives over full N. Avoid missing yardage being artificially favored; define neutral missing-data policy and confidence. Snapshot actual pair IDs, source layout versions, algorithm version, costs, mismatches, input hash, allowance and signed strokes. Swapping A/B must yield inverse mapping, not a second different result; canonicalize ordering. Never use AI to choose winner or change pairings; AI may help extract draft course data or explain the deterministic result. If incompatible/too many mismatches or unresolved alternate pars, present actionable validation error or explicit proposed manual pair review before match, no after-score changes.

Illustrative fictional example (not real course card): live Nantucket hole 1 par 4 SI 8 aligns with recorded Cape Cod hole 8 par 4 comparable rank. A gross 5 with one stroke -> net-to-par 0; B gross 5 with zero strokes -> +1; A wins. Distinguish net stroke count 4 from net-to-par 0. Both golfers know course handicap policy before play. Show paired physical holes and signed strokes. Test mapping bijection, par priorities, symmetry, nine-hole subsets, changed layout version, duplicate SI, missing yards, multiple par mismatch, same course, plus index, unequal ratings, swapped roles, and no dependence on scores. Validate fairness empirically with representative consented historical or synthetic cards, not just unit math. Compare win rates across handicap levels, courses, tees, 9/18, course difficulty and pairing distributions. Report limitations before real championship.

### 11.3 Match result and scorecard UI

For each completed paired comparison: netRelativeA = grossA − parA − strokesA, likewise B. Smaller wins; equal halves. Running lead = winsA − winsB; status AS, A n UP or B n UP; when absolute lead > remaining holes, clinch (e.g. 3 & 2); final 1 up/2 up/halved as applicable. Do not continue changing a clinched result if remaining physical round holes are later recorded. Store both hole outcome and cumulative lead at each step; distinguish isolated hole win from cumulative match status. Match order is chaser's actual playing order. Live Nantucket card on top, Connecticut Great River card below in matched order (keep explicit hole numbers even if 5,1,8,...). Both display par, SI, gross, strokes, net; unrevealed cells dashes, only paired current/previous revealed values. Use actual valid selected nine from each course, never show holes outside that declared segment.

Ryder Cup-inspired strip: header physical/live hole numbers, aligned result cells, cumulative AS / 1↑ / 1↓ etc. Color reinforces status but text/arrow/accessible description is primary. Define perspective consistently (e.g. "Marquis 1 up through 6"), no M/M/V initials as outcome encoding. Where head-to-head summary shows trailing and leading rows, trailing above leading per owner's visual preference. Keep fixed course ordering in alignment view for clarity; don't reorder the cards each hole. Standings default based on actual scoring not named players; deck sample owner last. If match final early, subsequent holes blank/not part of match, not artificial wins. Show full final result only after permission. Side games can independently compare same mapping only if format supports it.

## 12. Tournament Mode (CORE staging; GATED CORE shared competition)

Short organized event, not a season. Organizer builds event with name, start/end, time zone, participants, teams/captains, venues/tees, sessions, pairings, formats, points, handicap rules, eligibility, visibility, tie-break and optional permitted stakes. Example in deck: **Winter Cup — Ryder Cup format at Kiawah Island** (illustrative event; no claim about booked dates or exact course). UI should say "Tournament Mode" then show this example, not make Winter Cup hardcoded app-wide event.

### 12.1 Organizer flow
Create event -> select registered members/optional invited guests -> make teams (manual or seeded/balanced suggestions with review) -> session schedule -> matches/foursomes -> rules and points -> publish invite. Support one-day/three-day, multiple courses, 9/18, simultaneous or asynchronous/cross-course by session if enabled. Sessions define window/tee time, course policy, format (singles, four-ball, alternate shot, etc.), team/player pairing, eligibility, allowance and points per win/tie/loss. Validate overlapping times, same player in incompatible fixtures, unsupported format/participant counts, missing tees/ratings, unresolved holes, uneven teams/byes and deadline. Organizer preview printable starter sheet. Confirm before publishing; version changes audited; notify affected participants, require acceptance where appropriate.

### 12.2 Player and spectator views
Tournament landing: dates, team points, current session, next assignment, team rosters, schedule, live fixtures, completed results. Player taps assigned session -> round setup prefilled, validates terms, adds guest/side games/challenges if compatible -> plays same canonical round. Side games and separate challenges available during tournament rounds; they never change tournament points unless explicitly included by tournament rules. If session is team-ball format, cannot treat as personal complete gross for individual match unless separate actual scores legitimately recorded and eligible. No forced duplicate entry.

Session/match screen shows actual scorecards and live result; Ryder Cup scoreboard groups sessions and team cumulative points, singles/fourball/etc. Honor asynchronous embargo. Score-only rounds valid; other stats optional. Organizer controls postpone/reschedule/replace player (pre-play or formal adjudication), close session, resolve disputes/forfeits, audit changes. Team total computed from finalized results with fractional points represented as integers in agreed units (e.g. half-point = 1, full=2); no floating drift. Distinguish provisional score from final result. End-of-event archive, winners and recap; side games/challenges recorded separately.

## 13. Championship Mode and Summer Cup (GATED CORE)

Long competition over weeks/months, configurable, not hardcoded bracket-only. Organizer chooses season title, duration/time zone, participant roster, regular season structure, points, match format, hole count, timing/course policy, handicap snapshots, qualification/tiebreak, playoff format, deadlines and notification policy. Support pure knockout, round robin, repeated round robin, groups/leagues + knockout, eventual consolation; build schedule and bracket infrastructure generically. Allow simultaneous same-club season as well as asynchronous/cross-course. Side games/challenges can attach to same eligible round.

### 13.1 Season creation
Compete -> Championships -> Create -> name/dates -> players -> format -> match policy -> regular season -> playoffs -> review/publish. Config fields: start/end, week length/individual windows, number of regular-season rounds, 9/18, per-match format, eligible layouts/courses/tees, allow async/cross-course, handicap allowance/policy, declaration/first-player policy, schedule generation/manual overrides, points W/T/L (proposal 2/1/0 or 3/1/0 owner selects), byes, incomplete fixture policy, top K qualification, seeding order, best-of-1/3/5 or aggregate playoff rule, tie resolution, deadlines, spectators/visibility, capacity. Preview exact schedule and fairness before publish. Editing rules after accepted play requires explicit version/adjudication; no silent retroactive changes.

### 13.2 Proposed Summer Cup format
Twelve weeks total; ten regular-season weeks + semifinal week + final week, nine holes weekly, course of each golfer's choice subject to eligibility; different times/courses permitted. App creates round-robin match schedule adjusted to entrant count. This is a proposed configuration, not the only championship type. Do not assign members permanent courses or show "where we all play" section in app. Example weekly fixture: one golfer in Connecticut (Great River) vs another at Nantucket Golf Club; display actual illustrative paired card and final individual outcome, not generic team tournament. Names in private deck are examples; use synthetic fixture names in public code.

Round-robin scheduler: circle method or deterministic equivalent, even/odd participant support and BYE distinct from win; balanced number of matches, avoid repeat pair until complete cycle when possible; if weeks do not equal cycle length, organizer reviews partial/repeated cycle and fairness. With four players there are three pairings per player per cycle, repeated cycles for 10 weeks may be uneven; do not imply everyone plays everyone exactly equal number if impossible. Give schedule preview, per-player opponent counts, rest/byes and home/first-round assignments; allow agreed adjustments before publication. Weekly window in event IANA time zone; store UTC instants, DST handled. No accidental automatic rollover due to device clock.

### 13.3 Standings and bracket
Season dashboard: title/season week, next/active fixture, standings (played/W/L/T/points, optional hole differential if explicitly agreed), fixture list/calendar, playoff preview and archive. No promotional headline. Actual rank sorted by agreed points/tiebreak; deck owner bottom example not logic. Never count an unfinished match as played; bye/forfeit separately indicated. Tie-break options: head-to-head, aggregate hole difference, strength of schedule, playoff or organizer decision per agreed rules. Deterministic tie handling; do not secretly choose alphabetically for qualification unless approved. Show unresolved tie as pending.

At regular-season cutoff, freeze standings from finalized fixtures, handle missed deadlines via explicit extension/forfeit/void policy and audit. Generate top-four 1v4 / 2v3 bracket (configurable K and bye), progress winners exactly once, best-of series counts only decisive games under configured tie policy; do not let duplicate result advance bracket twice. Playoff re-seeding/fixed bracket setting explicit. Final determines champion; archive full rules, fixtures, standings, bracket and final result. Historical seasons immutable except audited adjudication. Provide admin extension/reschedule/forfeit with reason and consent per policy, no fabricated scorecard. Notifications reminders, invite, first posted, match live, result, playoff qualified, final; avoid noisy per-hole pushes unless followed.

### 13.4 Competitive round linking
One physical round may fulfill multiple declared fixtures only if explicit each accepts. Link table tracks fixture, member/subject, round, selected hole scope, declaration time, source score snapshot and terms version. Enforce no opportunistic after-the-fact round assignment or reuse of known results; if policy allows one round across events, define distinct embargo obligations and choose strictest visibility. Result calculators run independently against same canonical gross. Match completion shouldn't prevent ordinary remainder of round from being recorded.

