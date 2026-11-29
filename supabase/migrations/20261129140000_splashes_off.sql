-- The Press (0.7.5): Paul switched the splash screens off for now, for everyone.
-- Sets every splash screen to inactive. Nothing is deleted: the guide text and each member's "Don't show this again" choices
-- stay, so a screen can be switched back on later with active = true. Safe to run more than once.

update public.splashes set active = false where active;
