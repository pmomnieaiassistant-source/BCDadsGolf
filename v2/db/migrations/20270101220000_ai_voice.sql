-- The Press V2: the switch for saying scores out loud (the `voice` AI task). Starts off. The AI turns what was said
-- into scores for the golfer to check; the app saves them through the round's own score commands, as the golfer.
insert into press.features (id, note) values
  ('ai_voice', 'Say scores out loud: the AI turns what was said into scores to check (never saves by itself).')
on conflict (id) do nothing;
