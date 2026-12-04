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

