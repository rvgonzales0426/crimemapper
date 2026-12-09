-- =========================================================
-- Record incidents from the app.
--
-- Signed-in users who can open /incidents may ADD incident records (one row
-- per offense, like the imported blotters). They can never edit or delete a
-- record: corrections go through the station's blotter process. Who encoded
-- the record and when are set here, server-side, never trusted from the
-- browser. Imports (ingest.js, service role) are unaffected.
-- =========================================================

alter table public.incidents
  add column if not exists encoded_by uuid references public.profiles (id) on delete set null,
  add column if not exists source text not null default 'import';

do $$ begin
  alter table public.incidents add constraint incidents_source_check check (source in ('import', 'app'));
exception when duplicate_object then null; end $$;

comment on column public.incidents.encoded_by is 'Profile that recorded the incident in the app (null for imported rows).';
comment on column public.incidents.source is '''import'' = loaded by ingest.js from the blotter exports; ''app'' = recorded in Crime Mapper.';

-- Runs before trg_set_geom / trg_set_committed_at (triggers fire in name order),
-- so the map point and committed_at are derived from the validated values.
create or replace function public.incidents_before_insert_app()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Service role (imports, maintenance scripts): leave the row as given.
  if auth.uid() is null then
    return new;
  end if;

  new.encoded_by   := auth.uid();
  new.source       := 'app';
  new.date_encoded := now();
  new.created_at   := now();
  new.embedding    := null;   -- filled by the embed-incidents function
  new.coord_flag   := null;

  -- Station fields default to this station's values.
  new.region    := coalesce(nullif(trim(new.region), ''), 'CARAGA');
  new.ppo       := coalesce(nullif(trim(new.ppo), ''), 'BUTUAN CPO');
  new.stn       := coalesce(nullif(trim(new.stn), ''), 'Butuan City PS 4');
  new.municipal := coalesce(nullif(trim(new.municipal), ''), 'BUTUAN CITY PS 4');

  new.blotterno   := nullif(trim(new.blotterno), '');
  new.offense     := nullif(trim(new.offense), '');
  new.barangay    := upper(nullif(trim(new.barangay), ''));
  new.case_status := coalesce(nullif(trim(new.case_status), ''), 'Under Investigation');

  if new.blotterno is null or new.offense is null or new.barangay is null or new.date_committed is null then
    raise exception 'Blotter no., offense, barangay and date committed are required.' using errcode = '23514';
  end if;
  if new.case_status not in ('Solved', 'Cleared', 'Under Investigation') then
    raise exception 'Case status must be Solved, Cleared or Under Investigation.' using errcode = '23514';
  end if;
  if new.date_committed > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Date committed cannot be in the future.' using errcode = '23514';
  end if;
  if new.date_reported is not null and new.date_reported < new.date_committed then
    raise exception 'Date reported cannot be before the date committed.' using errcode = '23514';
  end if;
  if new.lat is null or new.lng is null then
    raise exception 'Pin the location on the map.' using errcode = '23514';
  end if;
  -- Generous box around Butuan City.
  if new.lat not between 8.6 and 9.3 or new.lng not between 125.3 and 125.9 then
    raise exception 'The location must be in Butuan City.' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists incidents_before_insert_app on public.incidents;
create trigger incidents_before_insert_app
  before insert on public.incidents
  for each row execute function public.incidents_before_insert_app();

-- Clients may insert only the blotter fields; everything derived or
-- attributed (id, geom, committed_at, coord_flag, embedding, encoded_by,
-- source, date_encoded, created_at) is server-side. No client updates/deletes.
revoke insert, update, delete on public.incidents from anon, authenticated;
grant insert (
  blotterno, region, ppo, stn, municipal, barangay, street, type_of_place,
  date_reported, time_reported, date_committed, time_committed,
  incident_type, offense, offense_type, modus, victim_raw, suspect_raw,
  narrative, case_status, case_solve_type, lat, lng
) on public.incidents to authenticated;

drop policy if exists incidents_insert on public.incidents;
create policy incidents_insert on public.incidents
  for insert to authenticated
  with check ((select public.can_access('/incidents')));
