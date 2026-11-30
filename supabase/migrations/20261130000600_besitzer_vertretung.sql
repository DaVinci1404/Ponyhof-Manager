-- Besitzer ohne App-Konto, Geburtstage der Mitglieder, Vertretung & Kontakte je Pferd
begin;

-- Besitzer-Name, solange die Person noch kein Konto hat (owner_id hat Vorrang)
alter table public.horses add column if not exists owner_name text;
update public.horses set owner_name = 'Jessi' where name = 'Fabius' and owner_id is null and owner_name is null;
update public.horses set owner_name = 'Marie' where name = 'Louis' and owner_id is null and owner_name is null;
update public.horses set owner_name = 'Anni' where name = 'Dancer' and owner_id is null and owner_name is null;

-- Geburtstag der Mitglieder
alter table public.profiles add column if not exists birthday date;
grant select (birthday) on public.profiles to authenticated;
grant update (birthday) on public.profiles to authenticated;

-- Vertretung & Kontakte: Person aus der App (user_id) oder von außen (name + phone)
create table public.horse_contacts (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  role text not null default 'vertretung' check (role in ('vertretung','pflegebeteiligung','partner','familie','tierarzt','sonstiges')),
  user_id uuid references public.profiles(id) on delete cascade,
  name text,
  phone text,
  notes text,
  created_at timestamptz not null default now(),
  check (user_id is not null or nullif(trim(name), '') is not null)
);
create index on public.horse_contacts (horse_id);
alter table public.horse_contacts enable row level security;
create policy "hc_select" on public.horse_contacts for select using (public.is_member());
create policy "hc_write" on public.horse_contacts for all using (public.can_edit_horse(horse_id)) with check (public.can_edit_horse(horse_id));
grant select, insert, update, delete on public.horse_contacts to authenticated;
revoke all on public.horse_contacts from anon;

-- Abwesenheit eintragen -> Vertretungen aus der App werden benachrichtigt
create trigger push_absence after insert on public.absences
  for each row execute function public.push_trigger('absence');

commit;
