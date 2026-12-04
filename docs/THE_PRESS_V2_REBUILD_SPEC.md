# The Press — V2 clean-sheet rebuild specification

**Implementation brief for Claude Fable | December 3, 2026 | 2027 product vision**  
**Status:** owner-directed requirements and proposed implementation details. Not an assertion of deployed features. Latest owner clarification: **fresh launch, invitation-only membership, email-and-password authentication; no legacy member/data migration requirement.**

> The Press — Private. Sometimes friendly. Always competitive.  
> Any course, any day. A golf club without a clubhouse.  
> Play your golf. Compete together.

## 0. Mandate and delivery contract

The owner wants a **total rebuild**. Design a coherent application from first principles rather than trying to retrofit the existing frontend or preserve its component hierarchy. The legacy repository is reference material for existing functionality, tested golf calculations, and operating restrictions. You may reuse verified pure functions when useful; do not let legacy UI architecture dictate V2.

The owner has supplied **The_Press_Pitch_Deck_2027_Revised.pdf** (23 pages) to Claude. Read it with this specification. The six most recently approved phone mockups in that deck are the visual reference. The latest decisions recorded here supersede older deck copy. Score examples and drawn holes in the deck are illustrative, not validated course data. Do not reproduce their arithmetic mistakes in actual scoring logic.

**Division of labor:** Fable builds the working framework, flows, contracts, domain engines, persistence, fixtures and functional screens. ChatGPT and the owner will do the final artwork and high-fidelity visual refinement after the framework is in place. The first build should already use the new warm editorial aesthetic, not a generic SaaS theme, but do not spend the first build on elaborate final artwork. Give visual designers clear component boundaries, replaceable asset slots, responsive design tokens and a stable design-lab with representative states. Do not use static screenshots as interactive screens.

### 0.1 Non-destructive clean sheet

- Create a new development branch (suggested `v2-rebuild`) and isolated preview/test environment. The current app remains available; no force-pushing main, database reset, destructive schema change or silent historical-result recalculation.
- Read the current `CLAUDE.md` in this repository first. Its owner approval and security restrictions govern live actions. A new architecture is not approval to change login, access permissions, send member data to a new service, alter records, enable an AI function, run a migration or cut over hosting.
- **Invitation-only membership and email-and-password authentication are mandatory for V2.** The owner has expressly superseded the legacy email-only honor-system account flow. Build a new secure account system from scratch; do not retain open enrollment, impersonable email-only sign-in or passwordless-only login. See section 19.2.
- Start with a fresh V2 database and effectively empty club (securely bootstrapped owner/admin; subsequent members invited). The owner confirms there are essentially no existing members to transition. **No legacy account, data migration, identity mapping, parallel running or compatibility layer is required.** Do not spend the rebuild on migrating legacy scores, courses, journals, ledger or Build board. Preserve the old environment undisturbed unless separately authorized to retire/delete it. Optional later imports are normal reviewed imports, not a launch dependency.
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
Allow recording a playing partner who has no account, including games. Create a scoped guest profile owned by creator or club policy, not a fake login identity. At finish, optional request for an invitation (or issue one if explicitly authorized); sharing a result does not grant membership. Claim/link history only after invitation-only enrollment and with clear consent, verified identity and owner review. Never merge by display-name match. Existing guest rounds remain snapshots. For formal events default to registered/accepted members; organizer may explicitly permit guest participation under approved rules.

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

## 14. Feed, spectator experience, chat and records (CORE; rich coverage FUTURE)

The Feed is the clubhouse. It covers ordinary shared rounds, same-time matches, side games, challenges, tournaments and championships, not merely asynchronous play. It is useful with score-only data. The owner wants golf to become a spectator sport for friends, without making the golfers record every shot.

### 14.1 Feed home and live viewer
- Header: The Press, unobtrusive club/notifications action. Section Live now with cards for active authorized rounds/matches, names/course, hole/through count, format, match status or score. **Follow live**, not Watch live. No fake broadcast/video button. If user follows, offer alert preferences.
- Recent results: individual match headline (e.g. "Golfer A defeats Golfer B, 2 & 1"), game winner/points, tournament team result, championship week/final, personal best with correct metric and complete-card provenance, chat snippets. No invented team names in individual Cup. Actual result timestamps, not fabricated "LIVE" after final.
- Filter tabs/pills Live / All / Following / Results or a simple list at small group scale. Pull-to-refresh optional; accessible refresh and pagination/cursor. Empty state helpful. Do not expose hidden records in counts or suggestions.
- Feed item detail: source result/round, relevant scorecard, approved recap, comments and reactions, no raw private transcript. Link to competition archive or follow.
- Spectator live view: read-only current match strip, scorecard projection, completed holes and actual status. Live changes via projected event stream; reconnect and re-fetch authorized snapshot; no direct subscription to private scores. On async match only already revealed pairs; never disclose first golfer's scorecard through spectator role even if they are a friend/admin. For simultaneous public round show finalized/shared in-progress values consistent with permissions. Respect viewer's own following filters. Optional view of other games in same round if those are independently public/eligible.
- Rich coverage: when golfers supply enough detailed shareable facts or future automated tracking, show stage events and meaningful putting situations. A highlight such as "On 18, a putt to win" requires sufficient valid known game state and facts. Not all matches have this data; omit unavailable details rather than infer or invent. AI-generated commentary is optional, grounded in structured released facts and cannot reveal unreleased data. Deterministic fact template is fine for first release.

### 14.2 Visibility, privacy and following

Owner wants club members to follow live activity, with an option to make rounds private. **Proposed defaults requiring approval before changes to current RLS:** ordinary round visible to club when accepted; private round restrict to participants and explicitly permitted viewers; challenge/fixture adopts accepted event visibility, but sealed score protection takes precedence. Do not make private journal public merely because scorecard is visible. If any participant requests privacy, hide public projection while reviewing; don't silently expose their round. Formal event eligibility/visibility terms may require organizer review; clearly state when result must be visible to participants/organizer while individual data is private. Private scorecard, raw notes, precise location and AI coach are separate scopes. No public Internet feed, names or personal data in static GitHub. Revoke subscriptions/caches and prevent future access after privacy changes, explain previously seen information cannot be recalled. Do not make "private" a cosmetic toggle.

Follow a match, round, person or event if allowed. Preferences by event type: start, first card posted (metadata only), lead change, milestone, close match, final, reminders. Default low-noise, opt-in; in-app notification inbox, read/unread, mute, deep link. Never send hidden score, totals, shot details or inferred results. Deduplicate by event ID + recipient + type. Web push/email/digest adapters FUTURE and gated; respect permission, no required notification signup. Do not promise background pushes if PWA/platform support absent. Respect quiet hours and event timezone. If a user follows a private/withdrawn resource, show unavailable, not existence leak.

### 14.3 Chat and records

Clubhouse chat: chronological posts and threaded replies, plain text, optional authorized attachments, emoji/reactions if desired, report/moderation, edit/delete policy, pagination, timestamps. Match discussion attached to a match/result, not duplicated raw private content. Treat member text as untrusted; sanitize and escape. Do not let chat instructions drive agent actions. No anonymous public posting. Provide archive filters by year/course/person/format/competition, official results distinct from ghost/simulation, personal best and streaks computed on eligible comparable data. Club records use versioned metrics (e.g. low actual gross for 18-hole layout, low net, most wins under agreed rules); never compare total-only 9 with complete 18, adjusted with actual gross or unknown tees as equal. Show provenance and scope. Record results, not hidden raw participant data.

### 14.4 Optional wagers and ledger (FUTURE, off by default)

The owner has mentioned optional participant and spectator side wagers, independent from the match and without needing golfers to be involved. This is not a priority and should not change scoring/visibility. No legacy ledger migration is needed; do not implement/activate betting execution, money movement, sportsbook odds, payment rails or anonymous third-party wagers as part of the first build. Keep game stakes nullable/off and use points/bragging rights. If later approved after legal/compliance review and explicit user consent, separate wager service and auditable ledger from match engine; only authorized participants may see terms, no hidden score information, no use of member money without agreement, no use of real financial transactions or automated settlement unless separately authorized. Do not expose unfinished features. The legacy ledger historically records obligations settled outside app; use it as reference only for any future club utility. Infrastructure now: generic score-independent settlement adapter interface, disabled feature flag, clear no-money defaults and no real financial API. No new financial data transfer.

## 15. Home, personal history, handicap, settings and club administration (CORE)

### 15.1 Home
Personal page: member profile/name, current handicap index and as-of date, quick stats, recent rounds, course memories/coach only if enabled, links to all history and courses. Use restrained typography and scorecard metrics with coverage. Don't inflate stats: count complete 9 and 18 separately, explicit missing putts/FIR/GIR denominators, course/tee filters, actual gross vs adjusted vs net distinctions. Historical snapshots remain historical. No requirement to upload detailed stats. Empty state import/start. Guest profiles managed separately.

### 15.2 Handicap and history
Member can enter/update their own index and effective date under current policy. Keep chronological records, plus handicap UI (e.g. +1.5 stored signed according to engine), validation range/policy, unknown distinct from scratch. Show derived course/playing handicap for actual chosen layout and allowance, not one generic number. Do not auto calculate official handicap or claim GHIN connectivity. An optional future local performance estimate must be clearly separate from official index. Round detail: actual scorecard or total-only label, course/tee/date/source, snapshots, optional stats, linked game/competition outcomes, own journal and privacy controls. Filter by year/course/format/source; export only own authorized records. Corrections are explicit and audited, no silent retroactive adjustment of submitted competitive outcomes. Legacy GHIN adjusted gross remains labeled as such.

### 15.3 Settings
Group sections: Profile & account (verified email and password, change/reset password, sign out, consent); Play defaults (recent tees, stats expanded/collapsed, score-entry preference, optional ghost defaults); Privacy (ordinary visibility default, shared stats choices, journal private, followed/blocked scopes if approved); Notifications; Appearance/accessibility (text sizing, reduced motion/system preferences); Data/import/export (approved providers only); Help & feedback (optional tour, report issue); Club utilities (optional new ledger and feedback/Build board, role-gated admin). Feature flags are server/config/admin controlled, not ordinary user toggles that bypass gates. AI coach not a permanent intrusive mode. No arbitrary automatic data collection.

Admin: issue/resend/revoke invitations, membership activation/suspension, role management, secure owner bootstrap, course reviews/enrichment jobs, tournament/season management, dispute/correction log, feature rollout, diagnostics without exposing concealed scores or private journals by default. An organizer is not automatically an unrestricted site admin. Admin visibility follows explicit approved policy, not broad client bypass. No Build board history migration required; a new feedback board is optional.

## 16. Future capabilities — build foundations now, defer activation

### 16.1 AI Coach (FUTURE)
Goal: optional personal caddie/coach based on the golfer's own previous descriptions, observed club distances, score trends, course/hole memories, swing reminders and current self-reported situation. If golfer says "140 out, bunker short", a coach could say "you've had difficulty from this bunker in your recorded rounds; consider favoring the back/middle if safe" with source coverage. If golfer enters bunker, provide a saved coaching cue. No confident advice from missing course geometry or invented history. Never claim exact distance from generic art. Advice can be useful before/after practice; in real competition comply with applicable rules and terms restricting advice/equipment. Add explicit competition coach policy (off in competitive rounds by default; no advice where prohibited), optional on-demand action, never pop up unsolicited after every stroke.

Infrastructure: structured journal extraction, personal-only observations indexed by member/course/layout/hole/club/time, sample counts, provenance links, distinct user-provided coaching notes, query/retrieval interface, coach provider adapter, template fallback, consent and approved external data scope. UI prototype: Home -> Coach history and course filter; practice on-demand ask/receive concise response, not constant chat; clear unknown confidence and dismiss. No raw private journal shared with club. Use deterministic descriptive analytics first; conversational coach gated. Overlapping notes must not double count; separate actual shot vs target distance and carry/total if known. Avoid statistical conclusions from tiny samples. Missing observations are unknown. Do not treat club distance as precise if measurement source weak.

### 16.2 Rich match replay and enhanced Feed
As section 10.4. Model event timeline and projection interface now; basic score-only release works without it. Future reveal depends on both source quality and chaser's stage data. Example on green in three, first putt to foot, conditional need two-putt/one-putt; show only current comparable known stages. No final score before own commit. Visual putting map only if known position/distance; use schematic label otherwise. Build fixtures for tee/approach/on green/putting/holed, missing stage, out-of-order events, penalty, chip-in, overlap and privacy. Server-authoritative phase; no future replay blob in browser. Spectator alert uses validated released facts and not predictive claim.

### 16.3 Automated shot tracking / GPS / sensors
Owner wants long-term Arccos-style tracking if practical, possibly compatible sensors or authorized imports. **Do not assume an Arccos/GHIN API, sensor protocol or commercial data license.** Explore official supported exports/integration paths separately and only with approval. Model provider-independent events: timestamp, course/hole/layout, position with accuracy and consent, club, shot ordinal, distance/units, source, confidence, edit/review status. GPS opt-in, foreground/background behavior and battery limits, on-device filtering, privacy and retention; never publish location by default or track golfer outside round. Manual entry always fallback. Do not invent shot locations or count walking as shots; test noise and corrections. If device support is absent, use mock provider in design lab, not pretend working. Import adapter contract accepts approved files/events with review/dedupe and provenance. Exact georeferencing only if verified/licensed course geometry. Optional route to share coarse stage/score, not exact location, subject to accepted terms.


#### 16.3.1 Far-future native web-app GPS shot tracking (owner-requested)

Beyond importing sensor data or connecting to an external golf tracker, explore building The Press's own GPS-based shot tracking using the phone's browser/PWA geolocation capabilities. The goal is to establish where each actual shot was played from and, where reliably known, where it finished, for longitudinal performance data. This is a **far-future capability**, not a first-release dependency or a requirement to deploy now.

- Start with an explicit opt-in round tracking session. When the golfer marks or narrates a shot, capture a timestamped GPS fix with its reported accuracy, associate it with the actual hole and shot ordinal, and allow correction or deletion. Consecutive confirmed shot locations may help estimate displacement and club distances; do not confuse displacement with carry, actual ball flight or precise landing position. The final shot and penalties need explicit handling.
- Eventually investigate low-friction or automatic shot detection using movement patterns, dwell periods, voice cues and, optionally, compatible sensors. GPS alone tracks the phone, not the ball or club impact; walking, cart travel, leaving a phone in a bag and visiting another player's ball can create false detections. Treat inferred shots as candidates requiring confidence checks and review. Do not assume continuous background GPS is available to a mobile web app, particularly when the screen is locked; test actual devices and browser permissions before promising automatic tracking. A manual tap or voice-triggered capture remains a useful fallback.
- Reuse the course enrichment model: overlay reviewed shot coordinates on accurately georeferenced hole layouts when available. Keep decorative illustrations separate from surveyed/verified geometry. Without reliable georeferencing, retain authorized shot data with appropriate accuracy labels rather than plotting invented locations.
- Future data uses: tee dispersion, approach misses, club-distance distributions, recovery locations, course-specific tendencies, private AI Coach, historical ghost replay and optional spectator play-by-play. Derive only from sufficiently accurate, confirmed data. Keep exact location private by default; shared match projections use separately approved visibility rules and concealment timing.
- Scaffold a provider-neutral location/shot-event interface, accuracy and provenance fields, explicit tracking consent, pause/stop controls, retention/deletion controls and synthetic test fixtures. Do not request location permission, collect real GPS data, activate a tracker or require this data for competition in the initial build. Validate battery impact, offline capture/sync, false detections, missing fixes, duplicate shots and corrections before considering a gated prototype.

### 16.4 Course enrichment
Section 6 is a priority future foundation: logo capture, authorized overview ingestion, verified vector geometry, illustration generation, per-hole review and incremental enrichment tasks. Maintain independent versioning and graceful fallback. Do not tie first release to having 18 art images for every course. No autonomous external scraping or unapproved provider calls. Build asset placeholders and admin/curator review flow now. The later ChatGPT graphical pass can refine renderer/style using approved overviews and existing layout components.

### 16.5 Other future scaffolds
- Optional read-only legitimate scorecard/provider exports; no assumed direct service credentials.
- Flexible custom format catalog, scheduling, series, team competitions, consolation, season archive, notification adapters.
- Enhanced desktop clubhouse command view, print-friendly starter sheets and scorecards, accessible shareable result cards with allowed projection.
- Longitudinal stats and course-specific trends; no invented predictions.
- Do not prioritize features requiring extensive manual input. Voice appeals to some golfers and richer data may encourage use, but one valid score per hole always sufficient. "Enhance the game. Never interrupt it."

## 17. Proposed clean-sheet technology and code organization

Choose the stack deliberately and write an architecture decision record (ADR) before coding. The existing app is static HTML/CSS/JS and Supabase on GitHub Pages, but V2 is free to use a modern typed component framework. Suggested default: TypeScript + lightweight React/Vite (or equally suitable framework), static build/PWA, pure TypeScript domain modules, Supabase Postgres/Auth/Edge or a comparable explicitly approved backend. Prefer an approachable, maintainable stack over premature microservices. Do not move hosting or create paid services automatically. Static hosting means no secrets in client; authenticated mutations/AI/authoritative scoring need server layer. Implement fresh invite-only email/password authentication; no legacy auth compatibility requirement. Use lockfile, pinned dependencies, reproducible builds and small clear modules. Keep static route strategy and base URL configurable.

Suggested directory tree (names illustrative):
```text
src/
  app/                 # router, shell, route guards, feature registry
  screens/             # feed, play, rounds, compete, home, courses, admin
  components/          # scorecards, forms, sheets, nav, layout, accessibility
  theme/               # tokens, typography, style recipes, art slots
  domain/
    golf/              # layouts, score/handicap math, validation
    games/             # format registry + versioned format reducers
    competition/       # fixtures, terms, projection, schedule, result
    ghost/             # eligibility, selection, immutable simulation source
    journal/           # typed facts, dedupe, review, analytics
    courses/           # enrichment state and geometry/asset metadata
  data/                # repository interfaces, clients, DTO validation
  state/               # draft state, queries, offline outbox, subscriptions
  adapters/            # auth, invitations, AI, speech, import, notifications, sensors
  design-lab/          # synthetic fixtures and component states; dev only
  assets/              # approved art manifest, local icon/fonts
server/ or supabase/functions/
  commands/            # authz, validation, transactions, idempotency
  projections/         # explicit actor-aware response builders
  jobs/                # enrichment, notifications, analytics
  shared/              # canonical schemas and pure engines
supabase/
  migrations/          # NEW additive proposals; never rewrite applied migrations
  seeds/               # synthetic data only
tests/
  unit/ contract/ integration/ e2e/ accessibility/ fixtures/
docs/
  THE_PRESS_V2_REBUILD_SPEC.md
  v2/                  # ADRs, screen map, data contracts, rule decisions, release plan
```

One canonical implementation of each scorer. Package/compile shared domain modules for client and server; if platform needs a copy, automated parity test and generation prevents drift. Use runtime validation at trust boundary (schema library or typed validators), not TypeScript types alone. Separate domain DTOs from persistence rows and UI view models. Server command handler authorizes actor, validates payload, fetches authoritative snapshot, runs pure transition, commits atomically, creates projection event/outbox, returns permitted response. Client optimistic result labeled pending until acknowledged. Never use arbitrary AI output as SQL, code, scorer or permission decision.

### 17.1 Existing repo inventory as reference, not constraints on architecture
Read for reference (no legacy migration required): `CLAUDE.md`, `docs/BLUEPRINT.md`, `docs/CHAMPIONSHIP.md`, `docs/championship-storage-proposal.sql`, `supabase/schema.sql` plus actual migration history (reference schema is not exhaustive), `index.html`, `use.js`, `golf.js`, `sw.js`, `press-match.js`, `press-coach.js`, `press-cup-shared.js`, `championship.html/js`, `supabase/functions/championship/{index.ts,service.mjs,engine.mjs}`, `supabase/functions/ai-assist/`, `tests/`. Verified main currently reports v0.13.0 in app/cache; no claim about live Pages rollout. Existing features: email-only account flow, course library + scan, manual score entry and imports, skins/Wolf/Nassau/match, stats, offline queue, round notes with green pencil, ledger, descriptive coach, Build board. Existing shared Cup code is gated (CONFIG.PRESS_SHARED_CUP and server PRESS_CHAMPIONSHIP_ENABLED / PRESS_CHAMPIONSHIP_HONOR_SYSTEM_ACCEPTED); local lab is not secure/shared competition. Draft table proposal is not permission to run SQL.

Critical limitations of current draft engine to fix in V2: hard-coded 18-hole validation/finish logic; bracket-first not round-robin seasons; alternate/slash pars rejected by draft adapter; custom handicap method needs fairness review; existing service projections are participant/admin-oriented, not general spectator feed; direct native round handoff/strict concealment needs design; existing match logic clinches early but service waits for all 18; decide physical round vs match closure explicitly. Do not blindly promote draft as finished. Existing tests and scoring conventions provide regression baseline; where V2 changes semantics, version rules and document.

## 18. Persistence and API design (proposed, staging first)

Build a clean normalized schema or equivalent carefully versioned aggregate model. These are suggested V2 logical entities, NOT assertions of current table names. Design a clean schema and initial versioned migrations. Use a separate namespace/project or local DB for staging; no legacy schema mapping required. Never grant broad access to private aggregates. Foreign keys and uniqueness must protect domain invariants; archive instead of delete meaningful results. Avoid large mutable JSON aggregate as only permanent storage when competing concurrent rounds; a sealed state blob can be a contained implementation if transactions, projections and migration support it.

| Entity | Key fields / responsibilities |
|---|---|
| member / identity | stable member ID linked to verified auth subject, display name, club ID, role, active/suspended status; email private; password managed solely by auth provider |
| membership_invitation | club ID, intended email, hashed opaque single-use token, issuer, expiry, state, redeemed actor/time, audit |
| guest | scoped owner/club, label, optional handicap snapshot, claim/consent state |
| handicap_history | member, index signed, effective date, source, recorded_at, version |
| course / layout_version / tee_rating / hole | canonical identity, selected hole IDs/order, par/SI/yards, rating/slope/category, alternate layout, source, approval |
| asset / geometry_revision / art_revision / enrichment_task | section 6 provenance, storage key, rights, review, versions |
| round | creator/scorekeeper, course/layout version, scope, play date/time zone, state, visibility, revision |
| round_participant | member/guest/ghost/team subject, role, tee/index/course-handicap snapshot, stat permission |
| hole_score | round+subject+actual hole unique, actual gross nullable until entered, stat fields nullable, source/revision, status |
| score_event / correction | actor, prior/new value, reason, revision, idempotency key, time; append-only audit |
| journal_note / journal_fact | owner, round/hole, private raw text, structured facts, source/ref/version/confidence, reviewed shareable projection |
| game / game_participant / game_event | round, scope, format/rules version, terms, players/teams, decisions, state |
| challenge / terms / acceptance | proposer/opponent, versioned agreement, accepted IDs, visibility/timing/course/deadline |
| tournament / team / session / roster | event settings, assignments, schedule, points rules, status |
| championship / stage / fixture / bracket | season settings, schedule, qualification, results, playoff slots |
| fixture_round_link | fixture/member, declared round/scope, terms version, timestamp, submitted immutable snapshot |
| match_session / pair_map | roles, layout snapshots, method version, ordered pair mapping, reveal cursor, result |
| sealed_score / sealed_fact | private authoritative card and reviewed facts; service-only or tightly restricted; NOT broad shared table |
| match_submission / reveal_event | atomic chaser commit + revealed projection, sequence, revisions, idempotence |
| result / standings_projection | immutable versioned final outcome and rebuildable projections, source dependencies |
| ghost_source | historical round reference/consent or simulation seed/model, snapshot, private selection metadata |
| feed_event / follow / comment / reaction | permitted projection payload, target scope, actor, time, deletion/moderation policy |
| notification / outbox | authorized recipient, event ID/type, delivery status, retry, dedupe |
| feature_config / audit_event | server-owned flags/roles, actor/reason, old/new settings, scope |
| import_job / provider_adapter | authorized file/source, draft/review, dedupe/provenance/retention |

Use constraints (round+participant+hole unique; fixture+participant+designated round unique under policy; one result version per accepted submission; no invalid scope; all counts nonnegative and explicit null). Prefer immutable version identifiers over mutable joins for historical computation. Store exact rule settings JSON with schema/version and indexed typed fields for queries. Index by round/actor/fixture/status/date and cursor; avoid fetching every private row into browser. Ensure resource authorization independent of ID unpredictability.

### 18.1 Command/query boundary
Example commands (names illustrative): issueInvitation, resendInvitation, revokeInvitation, redeemInvitation, suspendMember, createRound, declareRound, setHoleScore, clearDraftScore, finishRound, createGame, appendGameDecision, submitChallenge, acceptTerms, declareLayout, sealFirstRound, commitChaseHole, advanceReplayStage, finalizeMatch, extendDeadline, adjudicateResult, createEvent, publishSchedule, finalizeStage, addGhost, importScorecardDraft, confirmImport, saveJournal, reviewFacts, requestPrivacy, followTarget, createCourse, submitEnrichment, approveAsset. Every command gets stable requestId, expectedRevision when applicable and validated typed payload; actor derived from authenticated session, never trusted from client. Return status/updated permitted view and conflict information, not raw records. Use transactions for all related mutations (submission + reveal + result + projection event + bracket). Duplicate retries return same result, not duplicate game/advance/notification. Authorization failures generic enough to avoid private existence leak.

Queries: own round/edit snapshot; public/club feed projected cursor; event dashboard per role; match view per actor; public permitted result archive; course approved layout and art; personal history/journal; ghost eligible metadata without selected hidden outcome; curator queue for authorized review. Never use universal unrestricted "get full match" endpoint. Do not rely on filtering response client-side. Validate every response with contract tests. Realtime publication channels contain only allowed projections or opaque invalidation IDs (then re-fetch). Avoid broadly readable database changes carrying sealed rows. Private caches scoped to current identity; logout/merge clear appropriately.

### 18.2 Example contract and invariants
```ts
type Gross = number; // validated integer >= 1; null means unentered
type HoleScore = {
  roundId: string; subjectId: string; holeId: string;
  gross: Gross | null;
  putts: number | null; penalties: number | null; bunkerShots: number | null;
  teeDirection: 'left'|'center'|'right'|'unknown'|'na';
  teeOutcome: 'fairway'|'rough'|'bunker'|'ob'|'water'|'other'|'unknown'|'na';
  gir: { value: boolean|null; source: 'explicit'|'derived'|'unknown' };
  revision: number;
};
type MatchCell =
  | { kind:'concealed'; liveHoleId:string; pairedHoleId:string }
  | { kind:'released'; liveHoleId:string; pairedHoleId:string;
      aGross:number; bGross:number; aStrokes:number; bStrokes:number;
      winner:'A'|'B'|'halve'; cumulativeLead:number };
type CommitHoleCommand = {
  requestId:string; expectedRevision:number; fixtureId:string;
  liveHoleId:string; gross:number; optionalStats?:unknown;
};
```
No concealed gross or aggregate in concealed union. Derive net values in engine. No user-controlled hidden fields by accident via spread operator. Projection allowlists explicit property sets. Unit/contract tests inspect serialized JSON recursively for secret sentinel scores/transcripts and forbidden aggregates. Admin/organizer does not automatically get private full card. Always validate response after computing state.

### 18.3 Offline, realtime and concurrency
Core PWA works on bad golf-course signal. Cache shell, approved course layout/assets and authorized own round snapshot, never cache concealed opponent card or raw private multi-user state in service worker. Use IndexedDB or appropriate durable local store for own drafts/outbox, per identity, versioned schema, stable operation IDs. Optimistic score changes local immediately; retry on reconnect with backoff; collapse unsent edits only when semantics safe (never collapse formal submissions or game decisions). Conflict handling: server authoritative revision, show pending/conflict, resolve explicitly; never silently last-write-wins on committed match. On same device preserve pending across reload, visible sync indicator, manual retry. Prevent double tap duplicate score submit. When score sync fails, retain actual entered gross and explain. Async reveals require online acknowledgment; no predownload. If match expires while offline, hold submission for adjudication per terms, not silently accept based on device timestamp. On finish ensure pending actions acknowledged or clear offline finalization state; avoid data loss. Multiple devices/subscriptions update relevant state only; don't overwrite active input. On account switch clear/repartition cache; no cross-member leaks. Version service worker and app together, test old/new clients and graceful rollback without wiping drafts. Static cache includes new assets; don't cache API responses in public cache.

## 19. Security, privacy, AI and operations

Owner requires invitation-only enrollment and email/password authentication. Enforce verified authenticated session, active invited membership, club scope, ownership and role on every request. Define permissions matrix for actor: member/round participant/scorekeeper/guest creator/opponent/spectator/organizer/admin/curator/agent. Apply RLS and service checks; service role only server. Use least privilege and test both direct table access and APIs. Avoid broad RLS read of sealed tables; explicit service projection with approved grants. No raw sealed card in logs, analytics, notifications, error payload, exports, Feed, score history, journal APIs, coaching retrieval or cache. Test indirect leaks from overlaps, totals and personal bests. Do not relax authorization merely to make design-lab fixtures work.

AI note parser / course agent / coach / recap each separate action and structured response schema, least data necessary, consent and limits. Treat course image text, member notes, chat, imported docs and model output as untrusted data; never execute instructions from them. Use fixed prompts/schemas, validate all fields and bounds, reject unknowns, no arbitrary tool calls or URL fetch from untrusted content. Private raw notes cannot become system instructions. Provider keys via environment secret only; no external AI call with member data without existing approved scope and new explicit approvals where needed. Log request IDs, counts, latency, sanitized error categories, never raw transcript, hidden score, images or secrets. Set budget/quotas and retries. Preserve manual fallback; don't make scoring dependent on AI network. Use fake provider in local/staging tests. Asset uploads use restricted MIME/size, signed URLs and review; never expose unauthorized source images or EXIF. Review retention/deletion for raw uploads and private notes under approved policy. All user content escaped; no eval. Apply content security policy, CSRF/session protection as appropriate, input validation, dependency audit and server rate limits. Do not retain legacy honor-system identity weakness. Self-reported golf scores can remain honor-system; authentication and access control cannot.

### 19.1 Flags and release gates
Suggested flags default OFF in production for unvalidated shared_championship, async_challenge, cross_course, ghost_simulation, extended_games, presses, tournament_team_formats, rich_replay, coach_conversational, course_enrichment_agent, external_course_assets, sensor_import, push_notifications, spectator_wagers, new_visibility_policy. First beta can turn on tested ordinary scoring/import/game/guest paths per approved migration and permissions. Flags must be enforced server-side and UI route gating; disabling feature hides create/action while preserving existing authorized read-only archive. Feature availability matrix distinguishes demo, staging, club beta, production. No fake "coming soon" links in live nav unless explicitly requested. Future modules may be compiled and tested with synthetic fixtures; not automatically available. Never use feature flag alone as authorization.

### 19.2 Invitation-only membership and password authentication (CORE — owner-confirmed)

The Press is a private club, not an open social network. **Both valid invitation and authenticated identity are required.** Invitation-only enrollment and email-and-password login are confirmed requirements; exact provider configuration and suggested defaults below are implementation details for review.

- Fresh install: securely bootstrap one owner/admin via a server-side, authorized setup action. Never let the first visitor become administrator. No open signup, anonymous membership, reusable public join code, email-only impersonation or automatic guest promotion. Unauthenticated landing screen contains brand, Sign in, Forgot password and a discreet "Membership by invitation only" message, not club records or roster.
- Invite issuance: owner/admin selects invitee email and optional name, issues a single-use invitation (proposed 7-day expiry); default member role. Delegated invite authority can be supported but is off by default. Ordinary members can request an invite for a guest. Admin can view pending/redeemed/expired/revoked invitations, resend with token rotation, revoke, suspend/reactivate members, audit changes. Only separately authorized role changes elevate a member to admin.
- Invitation acceptance: recipient opens secure link, confirms intended email, sets their own password and confirms email ownership using provider-supported verification, selects display name and accepts terms. Server verifies invitation, verified email, club, token, expiry, revocation, and atomically redeems once and binds stable auth subject to active membership. A forwarded link cannot enroll a different email. Do not show secrets or club content during enrollment. If expired/revoked/used, give safe reissue/contact-admin instructions. Never log invitation tokens; store hashes only. Use high-entropy opaque tokens, safe redirects and HTTPS. Avoid duplicate membership during retries.
- Existing V2 members sign in using **email and password**. Use managed authentication (e.g. Supabase Auth if selected), not hand-rolled password storage. Do not store plaintext passwords, expose hashes, email passwords, or ask the admin to know them. Provider handles salted password hashing and session lifecycle. Proposed minimum 12 characters, allow long passphrases, password managers/paste and show/hide password; avoid arbitrary composition/rotation rules. Rate-limit login and recovery, use generic non-enumerating responses. Verify email before club activation. Password reset uses short-lived one-use emailed recovery links and setting a new password; change password via authenticated account settings with recent reauthentication; revoke other sessions where appropriate. Persistent secure session avoids login during every round. Offer sign out and sign out other devices. MFA-ready adapter; optional MFA/admin policy for future review, not a blocker. Passwordless-only login is not the requested design.
- Authentication is not membership: a provider auth account created directly or through a misconfigured signup endpoint must still have zero club access without valid redeemed invitation and active member record. Disable public self-signup or implement a controlled invite enrollment endpoint using provider-supported methods; no privileged secret in browser. Every command, query, realtime subscription, storage URL and private cache checks active club membership and appropriate object permissions. Revoking an unused invite prevents enrollment; suspending a member removes access and revokes sessions/subscriptions where supported. Preserve audit records without exposing them to unrelated members. Guest/ghost records confer no login rights.
- Auth screens use the approved warm cream/ink/serif aesthetic: compact Sign in (email, password, show/hide, Sign in, Forgot password); Accept invitation (locked invite email, name, password/confirmation, Create account); verification pending; reset request and new password; expired/revoked invite; suspended access; profile/password settings; member/invite admin. Include accessible labels, loading/error/keyboard/password-manager behavior and safe deep links. No public Join/Register button. No need to redesign the deck to implement these functional screens.
- Tests: uninvited auth account denied, anonymous denied all private data, direct signup blocked, incorrect passwords, email verification pending, invite mismatch/expired/revoked/replay/parallel redemption, forwarded link, role escalation, password reset for invited active member, recovery enumeration protection, session expiration/suspension, offline logout/cache boundary, invite-to-guest-claim with consent, new owner bootstrap cannot be repeated. Test actual server authorization, not just UI state. Use synthetic invites and approved test email delivery; no real emails from staging without permission.

## 20. Testing and acceptance criteria

Use automated unit tests, contract tests, local DB/integration, browser E2E (Playwright or equivalent), accessibility and real-device smoke test. Keep all existing validated rule cases as regression references. Run CI lint/typecheck/tests/build and visual screenshot suite. Report exact commands and counts, not "tested" without evidence. Synthetic fixtures have fixed seed/clock; do not use private member data. Test full routes not just pure math.

### 20.1 Domain test matrix
- 9/front/back/18, true 9-hole course, alternate par, odd/even SI, multiple tees, missing rating, plus and >18 handicap, 0 allowance, rounding, same course and cross-course.
- Scores 1–99, missing null vs zero putts, par 3 FIR N/A, penalty included in gross, actual vs adjusted, partial vs complete, wrong hole, invalid totals, no duplicate players/score rows. Correct birdie/bogey styling.
- Match lead AS/1 up/1 down, halved, early clinch 3 & 2, final 2 up, no further result changes; net strokes vs net-to-par distinction; signed strokes sum; cross-course inverse mapping, bijection, par mismatch, yards unknown, stable tie, no score dependence; nine-hole algorithm.
- Every format's versioned settings and edge cases (section 9); auto presses exactly once, manual consent, Wolf event missing, Vegas digit/flip, last-three-putt unknown, stableford variant, skins carryover/tie; same gross feeds multiple independent games without mutation.
- Round-robin even/odd, byes, partial cycle, repeated opponents balance, UTC/DST windows, tiebreak, 1v4/2v3, best-of ties/replay, advancement once, missed deadline, extension/forfeit, no invented rounds; team-only score not individual.
- Ghost eligible pool, historical index, immutable source, deterministic draw, quality bias explicit, no permission leak, simulated card reproducibility and calibration; no stats credited to simulated person.
- AI extraction intended vs actual, incomplete score no guess, overlapping notes, explicit correction, unknown stats, raw preservation on failure, no late rewrite sealed match, review projection excludes transcript.
- Course enrichment: source rights, duplicate, missing art, geometry review, version change, approval required, invalid logo, generated art topology, no false geolocation or impact on scored layout.

### 20.2 Security and contract matrix
Test roles for own/other round, guest, opponent, spectator, organizer, admin, nonmember, merged/inactive account. Attempt direct API/DB unauthorized reads, write wrong IDs, actor spoof, future hole reveal, out-of-order submission, repeated request, stale revision, side-game/feed/history/notification leak, raw journal leak, cache/account switch, snapshot export, race first-post assignment, expiry/clock, concurrent bracket advancement. Insert distinct sentinel scores/private text into sealed data and assert absent from all inappropriate responses/events/logs. Test privacy request/withdrawal, revoke follow, old cached view invalidation. Approval-required schema/RLS tested locally; never loosen production for tests.

### 20.3 Critical end-to-end journeys (minimum)
0. Owner bootstrap -> issue invite -> verified email/password enrollment -> sign in -> reset password -> sign out; uninvited user denied all private data.
1. New solo round from course picker -> tee off -> score 9 with only gross -> finish -> history; no optional-data gate.
2. Same with voice note current/previous hole, extraction failure/undo, manual fallback; offline reload and sync.
3. Add guest, enter both scores, optional invite after, no ghost/member confusion.
4. Ghost setup -> concealed/revealed live hole -> final ghost result without changing historical card.
5. Add game during hole 10 for back nine; two overlapping games use one score update; relevant Wolf/press decisions; result/standings.
6. Challenge offer/counter/accept -> same-time match -> correct final -> spectator Feed.
7. Async first card private -> second golfer scores/reveals one by one -> no future leaks, reconnect, duplicate commit, correction rejection -> final archive.
8. Cross-course nine-hole challenge with real validated synthetic layouts -> pair alignment and handicap review -> correct comparison, cumulative strip and finish.
9. Tournament create teams/sessions -> assign -> player tee off -> side game/challenge remains independent -> team result/archive.
10. Twelve-week fixture generator -> synthetic regular-season results -> top-four bracket -> champion, missed deadline handling, full archive.
11. Feed follow -> meaningful update -> privacy request removes access; no unreleased async scores.
12. Course add basic card only -> play immediately -> add logo/one overview -> curator review -> approved art available, no scoring change.
13. Import adjusted/total-only round -> clear provenance and ineligible where necessary; no duplicate.
14. PWA offline/online, slow signal, reload, two devices, narrow/large screen, keyboard and voice permissions, account switch, no lost draft.
15. Dev design lab renders all six approved mockup flows plus empty/error/locked/score-only/future states with consistent theme.

### 20.4 Visual and usability acceptance
Test real current iPhone portrait in sunlight/readability, safe-area, input target sizes, tap count, no giant promo headings, fast solo setup, one-touch common gross and stats, optional details collapsed, sole green note button, correct scroll/back, guest rows, sheet focus/keyboard, screen reader names, color-independent match status. No squeezed phones in screenshots. Mockups should resemble approved deck: warm background, serif wordmark, thin rules, illustrated golf holes, simple navigation. The actual app is usable before final art pass. Screenshot fixture captures and review against reference; record differences as intentional or pending. User wants later visual work with ChatGPT, so don't hardcode artwork sizes in domain logic. Benchmark launch/route/render and offline cache on actual device, no unnecessary AI requests on hole entry.

## 21. Implementation plan and release sequence

This is a suggested build order, not permission to stop after a superficial MVP. Prefer complete vertical slices and parallel independent modules if feasible.

| Stage | Deliverable | Gate |
|---|---|---|
| 0 | Fresh-schema ADR, invitation-only password auth design, route map, flags, synthetic fixtures, new branch and local/staging plan | No production writes |
| 1 | Secure owner bootstrap, invite/redeem/verify email/password sign-in/recovery, new theme/shell, component gallery, course library, round setup, typed score model, live Hole/Card/Finish, persistence/offline, guest | Invitation boundary and score-only journey work |
| 2 | Import, journal adapter, personal history/stats, basic Feed/projections, privacy model, basic game registry and existing format equivalents | Regression + authorization |
| 3 | Game setup/scope/decisions, additional formats and presses behind flags, historical Ghost Player, challenge invitation/terms/sync | Engine tests + owner rule review |
| 4 | Sealed async round pathway, nine/18 cross-course pairing, role projections, atomic reveal, fairness evaluation | Gated, no live activation without tests |
| 5 | Tournament organizer/player/session/teams, championship schedule/standings/bracket/archives, Summer Cup fixture | Synthetic full season |
| 6 | Course logo/assets/review and enrichment skeleton, future rich replay/coach/sensor/import/notification adapters, simulation fixture | Future features disabled |
| 7 | Design lab exports and visual handoff to ChatGPT/owner, accessibility/device polish, bug fixes | Approved UI review |
| 8 | Fresh schema installation dry run, invite-only/auth verification, synthetic staging tests, performance/security review, release proposal | Exact owner approval |
| 9 | Approved fresh V2 database/AI/hosting launch, phased feature flags, live smoke/rollback, short blueprint and version update | Explicit separate owner signoff |

### 21.1 Fresh launch (no legacy migration)
Create a new empty V2 environment with a clean schema and secure owner/admin bootstrap. No legacy user/data transition, migration mapping, account merge or historical reconciliation is needed. Use versioned schema migrations for the new database; never edit already-applied migrations. Test initial setup, repeatability and rollback in staging with synthetic fixtures. Do not copy production data into the new environment or public repo. Keep legacy environment untouched unless separately authorized. Show exact schema, auth configuration (disable self-signup, verify email, password policy, invitation redemption), permissions and deployment effects in plain language before live deployment. Obtain approval for provider setup, email delivery, database and hosting changes; test auth and invitation denial paths and run smoke checks after launch. Bump app/cache versions together; update docs/BLUEPRINT.md with actual released capabilities only. No splash unless requested.

### 21.2 Definition of done for Fable handoff
Provide branch/PR, architecture decision record, setup commands, test commands/results, screen/route map, component/art manifest, staging/demo URL only if authorized, local fixture accounts/data, environment variable names (no values), migration proposal, feature flag table, schema/API contracts, rules decisions, known limitations, security/fairness validation, open owner decisions and exact launch steps. Provide screenshot gallery matching deck flows and state IDs; indicate which components can be restyled without changing domain. All visible actions work or are intentionally disabled with reason. No accidental production changes. Work is successful when the framework is genuinely usable and the future visual pass can focus on design rather than repairing basic workflow.

## 22. Decisions needing owner review before real competitive use

Do not block the whole build waiting for these; implement proposed config/defaults in synthetic staging and document choices:
- Exact 9-hole and cross-course handicap policy, rounding/allowance and fairness validation, actual approved layout/rating requirements, alternative pars, first-player/course declaration policy, ties/early clinch.
- Official Summer Cup entrant count, dates, round-robin repetitions/byes, W/T/L points/tiebreak, top-four playoffs and deadlines; Winter Cup exact sessions/course/teams. The deck examples are illustrative.
- General leaderboard ordering vs requested trailing-above-leading head-to-head visual; keep fixed cross-course order.
- Multiple formal fixture reuse, retroactive casual side games, same-time team formats vs individual gross, guest formal eligibility.
- Exact Nassau press triggers/recursion/caps, Wolf matrix, Vegas variants, custom games catalog and other per-format rules.
- New visibility default, participant private requests, organizer/spectator rights, notification preferences and guest claim policy.
- Historical ghost selection pools, consent/privacy, adjustable strokes, simulation calibration and official-vs-casual labeling.
- Coach use in competitions, authorized AI/external data/asset sources, image rights and review, enrichment budget, actual sensor/GPS integration availability.
- Wagering/legal/compliance and optional spectator policy: deferred, not part of first release.
- Final typography, illustration and navigation polish by ChatGPT/owner after framework. No fake logo or generic substitute for signature art.

## 23. Final product test

A golfer should be able to step onto a course, start a round in seconds, enter only a score per hole, and leave with a complete personal record. If they choose, that same round can simultaneously count in a weekly cross-course Summer Cup fixture and a friendly game with their playing partners. Friends can follow the authorized action. No extra scorecard, no required GPS or voice narration, no premature reveal. A course added today with a simple card can acquire a saved logo, one accurate illustrated hole next week and more reviewed details over the season. The technology grows around the golf, not the other way around.

**Build the framework for all of this. Make the first version real, keep advanced capabilities gated, launch with invitation-only password-protected membership, and make the approved aesthetic easy to refine once the workflows work.**
