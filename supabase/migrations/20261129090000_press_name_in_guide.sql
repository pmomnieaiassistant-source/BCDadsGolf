-- The Press: the app was renamed from BC Dads Golf (v0.7.0). The how-it-works guide still says the old name on its pages.
-- Replaces the old name with "The Press" wherever it appears in the guide's pages. Changes nothing else.
-- Safe to run more than once: once the old name is gone, the row no longer matches.

update public.splashes
   set pages = replace(pages::text, 'BC Dads Golf', 'The Press')::jsonb
 where id = 'howto-v1' and pages::text like '%BC Dads Golf%';
