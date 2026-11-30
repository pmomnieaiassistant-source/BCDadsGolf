-- Eastward Ho! (Chatham, MA), Paul's home course, added by hand so there is a real course to play with.
-- Re-runnable: does nothing if a course with this name already exists. It goes through save_course, so it gets exactly the
-- same checks and history as a course typed in the app, and it is left "Not verified yet" until a member checks it
-- against the real card (Courses > Eastward Ho! > mark it verified).
--
-- Where the numbers come from (no official scorecard is published): the club's own course tour page (pars, the men's
-- stroke index, and five unlabelled yardage columns; matched to Black / Blue / Gold / Silver by their totals, 6437 / 6168 /
-- 5843 / 5378, the same totals 18Birdies prints; the fifth column is the Green tees, total 4352) and 18Birdies (ratings and
-- slopes, men's). The Silver and Green ratings are approximate: the sources disagree. The card is par 71 (hole 18 as a par 4).
-- The 18th can also play as a par 5 (par 72); choosing that when a round starts is a later change.

do $$
declare
  v_admin uuid := (select id from public.members where is_admin and merged_into is null order by created_at limit 1);
begin
  if v_admin is null or exists (select 1 from public.courses where lower(name) = 'eastward ho!') then return; end if;
  -- act as that admin for this one call (the same way a signed-in request identifies itself)
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);
  perform public.save_course('{"name":"Eastward Ho!","location":"Chatham, MA","holes":18,"source":"manual","hole_list":[{"number":1,"par":4,"stroke_index":7},{"number":2,"par":4,"stroke_index":9},{"number":3,"par":4,"stroke_index":11},{"number":4,"par":3,"stroke_index":17},{"number":5,"par":5,"stroke_index":3},{"number":6,"par":4,"stroke_index":1},{"number":7,"par":3,"stroke_index":15},{"number":8,"par":4,"stroke_index":13},{"number":9,"par":4,"stroke_index":5},{"number":10,"par":3,"stroke_index":14},{"number":11,"par":5,"stroke_index":2},{"number":12,"par":4,"stroke_index":8},{"number":13,"par":4,"stroke_index":12},{"number":14,"par":4,"stroke_index":16},{"number":15,"par":3,"stroke_index":18},{"number":16,"par":4,"stroke_index":4},{"number":17,"par":5,"stroke_index":10},{"number":18,"par":4,"stroke_index":6}],"tees":[{"name":"Black","course_rating":72.2,"slope":143,"par_total":71,"yards":{"1":380,"2":350,"3":326,"4":182,"5":525,"6":455,"7":181,"8":348,"9":396,"10":208,"11":485,"12":333,"13":336,"14":371,"15":153,"16":411,"17":537,"18":460}},{"name":"Blue","course_rating":70.6,"slope":141,"par_total":71,"yards":{"1":373,"2":345,"3":305,"4":165,"5":499,"6":410,"7":168,"8":338,"9":381,"10":195,"11":485,"12":320,"13":326,"14":365,"15":145,"16":380,"17":520,"18":448}},{"name":"Gold","course_rating":69.3,"slope":133,"par_total":71,"yards":{"1":363,"2":334,"3":289,"4":155,"5":475,"6":399,"7":155,"8":318,"9":364,"10":184,"11":448,"12":317,"13":318,"14":316,"15":137,"16":362,"17":505,"18":404}},{"name":"Silver","course_rating":67.1,"slope":122,"par_total":71,"yards":{"1":357,"2":295,"3":256,"4":149,"5":464,"6":386,"7":140,"8":305,"9":355,"10":179,"11":405,"12":236,"13":264,"14":308,"15":128,"16":304,"17":451,"18":396}},{"name":"Green","course_rating":62.8,"slope":111,"par_total":71,"yards":{"1":271,"2":221,"3":197,"4":91,"5":349,"6":276,"7":62,"8":303,"9":300,"10":135,"11":340,"12":234,"13":262,"14":258,"15":78,"16":281,"17":391,"18":303}}]}'::jsonb);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
