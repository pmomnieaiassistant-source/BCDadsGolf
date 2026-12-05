-- Found by the authorization sweep (tests/db/authSweep.test.ts): press.current_index(member) answered any signed-in
-- caller, member of the club or not (for example a suspended member), with any member's handicap index. Members
-- already see their club's indexes through press.club_members(), which checks membership; every other caller of
-- current_index runs with the owner's rights. So members lose direct access to it. Nothing else changes.
revoke execute on function press.current_index(uuid) from authenticated;
