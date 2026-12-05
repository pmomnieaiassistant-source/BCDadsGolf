# Course scorecards

`courses.json` holds courses for the club's library, gathered from published scorecards. The `V2 add courses` job
adds them through the app's own course functions. New courses
show as "not yet checked" until an admin compares them with the club's card.

Each course has: `name`, `place`, `sources`, `par` and `si` (one per hole), `tees` (each with `yards` per hole and,
where known, `rating`, `slope` and `ratingSource`), optional `twoWay` (hole numbers that can play one stroke longer on
the day, such as Eastward Ho!'s 18th as a 4 or a 5), a tee's optional `long` (its rating and slope with every two-way
hole played long, when the club has it rated both ways), optional `removeTees` (tees in the library this file replaces),
and `notes` saying what was chosen and why.

The job's `apply` mode adds courses that are not in the library yet. Its `update` mode brings courses that are already
there up to date: a changed tee gets a new version (past rounds keep theirs) and a replaced tee is removed only if
nothing was played or planned on it.

Where the numbers come from, in order of trust:
1. The owner's GHIN export (`data/rounds/`): par, stroke index, rating and slope for the tees played.
2. A state golf association's published ratings (Doylestown: Pennsylvania Golf Association).
3. GolfPass scorecards (hole-by-hole yardage, par and stroke index) and GolfLink cards, used where they agree with
   each other or with GHIN, and only when the rating's yardage matches the current card.

A tee with no trustworthy rating is left unrated: it can be played but gives no handicap strokes. Add its rating
later from the club's card or the GHIN app with "Add or correct tees" on the course page.
