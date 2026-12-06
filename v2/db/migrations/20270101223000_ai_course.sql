-- The Press V2: the switch for reading a printed scorecard when adding a course (the `course` AI task). Starts off.
-- The AI only fills in the Add a course form; the golfer checks it and saves it through the usual checked function.
insert into press.features (id, note) values
  ('ai_course', 'Read a printed scorecard to fill in the Add a course form (never saves by itself).')
on conflict (id) do nothing;
