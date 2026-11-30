-- Einmalige Änderungen am Stalltage-Plan (Tausch): für ein Datum + Tageszeit kümmert sich jemand anderes
begin;
create table public.horse_care_changes (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  date date not null,
  daytime text not null check (daytime in ('morgens','mittags','abends')),
  user_id uuid references public.profiles(id) on delete cascade,
  contact_id uuid references public.horse_contacts(id) on delete cascade,
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (contact_id is null))
);
create unique index horse_care_changes_slot on public.horse_care_changes (horse_id, date, daytime);
alter table public.horse_care_changes enable row level security;
create policy "cc_select" on public.horse_care_changes for select using (public.is_member());
-- Tauschen darf jedes Mitglied (z. B. Jessi übernimmt Vinci)
create policy "cc_insert" on public.horse_care_changes for insert with check (public.is_member() and created_by = auth.uid());
create policy "cc_update" on public.horse_care_changes for update using (created_by = auth.uid() or user_id = auth.uid() or public.can_edit_horse(horse_id));
create policy "cc_delete" on public.horse_care_changes for delete using (created_by = auth.uid() or user_id = auth.uid() or public.can_edit_horse(horse_id));
grant select, insert, update, delete on public.horse_care_changes to authenticated;
revoke all on public.horse_care_changes from anon;
create trigger push_care_change after insert on public.horse_care_changes
  for each row execute function public.push_trigger('care_change');
commit;
