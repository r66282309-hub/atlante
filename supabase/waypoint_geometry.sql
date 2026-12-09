-- Existing point places keep lat/lon and a NULL geometry.
alter table public.waypoints add column if not exists geometry jsonb;
do $$ begin
 if not exists (select 1 from pg_constraint where conrelid='public.waypoints'::regclass and conname='waypoints_geometry_polygon_check') then
  alter table public.waypoints add constraint waypoints_geometry_polygon_check check (geometry is null or (jsonb_typeof(geometry) = 'object' and geometry->>'type' = 'Polygon' and jsonb_typeof(geometry->'coordinates') = 'array' and octet_length(geometry::text) <= 200000) is true);
 end if;
end $$;
