# The Press — visual system 0.1 (ChatGPT visual branch)

This is source code, not a rendering. Branch: chatgpt/press-visual-system. Based on the original approved deck and sections 3.4, 10.3 and 11.3 of THE_PRESS_V2_REBUILD_SPEC.md, plus the owner's later aged-white-paper correction. All fixtures are synthetic, no real member names or scores. No production route, flag, database, AI or scoring engine changes.

## Reproduce
From v2, run npm ci, then npm run dev. Open http://localhost:5173/visual-preview.html (or the port printed by Vite). Choose the live hole, asynchronous match, or cross-course view in the preview. npm run typecheck and npm test run the normal checks, including tests/visual/components.test.ts. The separate preview HTML is not a production build entry; do not expose it via the production router. No extra packages, remote artwork or network calls. The preview has deliberately simulated interactions and no persistence.

## Library
- src/visual/press-visual.css: scoped aged-white design tokens, typography, touch controls, tabs, score grids and semantic tables.
- src/visual/components.tsx: Wordmark, MatchStrip, ScoreTiles, ChoiceRow, HoleStrip, HoleHeading, NoteButton, CrossCourseCards. React props and callbacks; no scoring or storage.
- src/visual/course-sketch.tsx: original schematic pen-and-wash placeholder, explicitly not real course geometry. Preserve original owner artwork in icons/; do not redraw it.
- src/visual/preview.tsx and preview.css: separate development gallery.

Paper #F6F5F0; card #FDFCF8; charcoal #252720; green #294D37; rust #843C32; restrained gold #8E7950. Deliberately much less yellow than the earlier mockups. Serif display, system UI for numeric and input controls. Flat line art, not 3D or photographs. Minimum 44–48px touch controls. Tables use text as well as color. No external font dependencies.

## Required competitive visuals
MatchStrip shows cumulative status after each released hole: AS, 1↑, 1↓, etc., never W/L, never winner initials. Two rows; trailing golfer above leader, tie stable order. Pending holes show dashes. Caller must supply the released server projection, authoritative lead, and final label (including early clinch); no concealed values. CrossCourseCards always keeps live natural order on top and matched course below; adapter provides both already aligned, no ordering by score. All score/handicap/net data supplied by domain, never calculated by visual components. Demo uses fictional equal-par data. The existing Match.tsx uses a single strip and does not yet have all scorecard rows; integrate components with checked projections, not demo values.

## Integration path and enhancements for Opus
1. Visual adapter for actual round score controls and game status using existing RoundScreen, quickScores, commands, and NoteFab; do not replace the engine.
2. Match projection adapter using only released cells. Ensure early clinch and perspective, both course stroke indexes, allocated strokes and net values are available. Match net strokes vs net-to-par must be explicitly labeled; no client reconstruction of concealed data.
3. Verified course art asset DTO: local/cached image, provenance, review state, optional dimensions and description; absent assets should not occupy scoring space. Preserve real course geometry.
4. Round-to-many-competitions and one-tap fixture handoff will improve Play and Games cards. Keep manual game selection and existing round entry until supported.
5. Future shot stage replay, live spectatorship, notifications and course enrichment stay gated. Never present them as currently enabled.
6. Later extend the library to sign-in, Play and setup, game sheet, tournament/season, Feed, Home, offline and error states; connect to the existing Design Lab fixtures.

## Scope and approval
Visual branch only. Do not merge to main or activate anything without the owner approving the visual integration. Preview state and colors are a first implementation, not a final approval. Run typecheck, component tests and phone-width browser checks before merging. Keep design changes separable from Opus's domain and server changes.

## 0.2 — expanded screen gallery (2026-12-05)
14 screens: Play, round setup, live hole, Add a game, Compete, challenge setup, asynchronous match, cross-course, Summer Cup, Winter Cup, Clubhouse (gated), Home, Courses, round history. Shared line icons and four-tab navigation; phone-sized screen selector. All new screens in src/visual/screens.tsx, shared styling in screens.css. Fixture state is intentionally local to each screen and resets on navigation. Setup, guest and ghost choices, game selection, challenge offers, standings and playoff tabs, tournament sessions and public spectator preview demonstrate interaction only. No cross-screen round persistence, actual saved scores, real account or course assets, or live competition binding yet. Use actual ports and domain validation when integrating, especially for scope/format eligibility, active-round deletion, team-ball scoring, match privacy and imported card requirements. Do not copy demo controls into production without preserving current behavior. The Feed is a future enabled-state preview, not an enabled feature.

Claude's latest VISUAL_HANDOFF.md describes scan, social, ghost, course intelligence and tournament data contracts; preserve the existing validated controls. Visual improvements to request: direct fixture-to-round handoff, approved artwork slots, a read-only follow-live projection, and accessible round options (existing hold-to-delete behavior remains). A scorecard scan review sheet, authenticated sign-in and settings, format-specific game controls and offline states remain to design. The new illustrations are schematic, not finished art.

Reproducible isolated build: from v2 run npm ci and npx vite build --config visual-preview.config.ts. Serve dist-visual locally; open visual-preview.html. No application service worker, backend URL or auth in this bundle. GitHub Actions Visual studio preview runs typecheck, static build, phone-width browser checks across 14 screens, match reveal and season tabs, and uploads the static build plus screenshots as press-visual-studio. This is not a hosted deployment. Initial 0.1 V2 build and test passed (run 47534191821); new 0.2 checks pending at time of writing.
