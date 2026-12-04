-- Used by the V1 remove job: anything outside V1 (other than storage policies) that depends on a V1 table or
-- function. It must be none before V1 is removed, so nothing else in the project loses a rule or a default.
with v1 as (
  select oid, 'pg_class'::regclass as cls from pg_class where relnamespace = 'public'::regnamespace and relname = any(:'t'::text[])
  union all select oid, 'pg_proc'::regclass from pg_proc where pronamespace = 'public'::regnamespace and proname = any(:'f'::text[])
), dep as (
  select coalesce(po.polrelid, tg.tgrelid, rw.ev_class, co.conrelid, ad.adrelid, cl.oid) as rel
  from pg_depend d join v1 on v1.oid = d.refobjid and v1.cls = d.refclassid
  left join pg_policy po on d.classid = 'pg_policy'::regclass and po.oid = d.objid
  left join pg_trigger tg on d.classid = 'pg_trigger'::regclass and tg.oid = d.objid
  left join pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
  left join pg_constraint co on d.classid = 'pg_constraint'::regclass and co.oid = d.objid
  left join pg_attrdef ad on d.classid = 'pg_attrdef'::regclass and ad.oid = d.objid
  left join pg_class cl on d.classid = 'pg_class'::regclass and cl.oid = d.objid
)
select coalesce(string_agg(distinct rel::regclass::text, ', '), 'none')
from dep where rel is not null and rel <> 'storage.objects'::regclass
  and not (rel in (select oid from v1 where cls = 'pg_class'::regclass))
  and not exists (select 1 from pg_class c where c.oid = dep.rel and c.relnamespace = 'public'::regnamespace and c.relname = any(:'t'::text[]))
  and not exists (select 1 from pg_class c where c.oid = dep.rel and c.relkind in ('i','S','t'));
