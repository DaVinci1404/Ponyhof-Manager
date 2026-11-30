-- Stalltage: fester Wochenplan je Pferd, wer wann da ist (App-Mitglied oder Kontakt von außen)
begin;
create table public.horse_care (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  daytime text not null check (daytime in ('morgens','mittags','abends')),
  user_id uuid references public.profiles(id) on delete cascade,
  contact_id uuid references public.horse_contacts(id) on delete cascade,
  notes text,
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (contact_id is null))
);
create index on public.horse_care (horse_id);
create index on public.horse_care (weekday);
alter table public.horse_care enable row level security;
create policy "care_select" on public.horse_care for select using (public.is_member());
create policy "care_write" on public.horse_care for all using (public.can_edit_horse(horse_id)) with check (public.can_edit_horse(horse_id));
grant select, insert, update, delete on public.horse_care to authenticated;
revoke all on public.horse_care from anon;
commit;
