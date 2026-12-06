-- The Press V2: four-ball and Sixes switched on (owner's yes, 2026-12-06). The server's list of games
-- (20270101110000_game_formats) started them off; this turns both on. Nothing else changes.
update press.game_formats set enabled = true where id in ('fourball', 'sixes');
