-- Collections are tags of a place; existing RLS applies unchanged.
alter table public.waypoints add column if not exists collections text[] not null default '{}';
do $$ begin
 if not exists (select 1 from pg_constraint where conrelid='public.waypoints'::regclass and conname='waypoints_collections_limit') then
  alter table public.waypoints add constraint waypoints_collections_limit check (cardinality(collections) <= 20 and octet_length(collections::text) <= 6000);
 end if;
end $$;
