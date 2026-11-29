-- The Press (0.7.5): there is no Use/Build toggle any more; the build board is reached from "Help build this app" at the
-- bottom of the Clubhouse. The how-it-works guide's first page still talked about Use and Build, so it is reworded.
-- Only the body of that one page of the one guide changes. Safe to run more than once.

update public.splashes
   set pages = jsonb_set(pages, '{0,body}', to_jsonb('The Press is our golf app: rounds, side games and the ledger. It is built by the group, for the group. To suggest what it should do next, tap "Help build this app" at the bottom of the Clubhouse.'::text))
 where id = 'howto-v1' and pages->0->>'body' like '%Build is where%';
