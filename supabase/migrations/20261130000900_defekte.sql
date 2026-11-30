-- Defekt melden: kaputte oder zu prüfende Dinge auf dem Hof
begin;
create table public.defects (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  location text not null default 'Sonstiges',
  description text,
  urgency text not null default 'bald' check (urgency in ('sofort','bald','irgendwann')),
  photo_path text,
  status text not null default 'gemeldet' check (status in ('gemeldet','in_arbeit','erledigt')),
  reported_by uuid references public.profiles(id) on delete set null default auth.uid(),
  handled_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.defects enable row level security;
create policy "df_select" on public.defects for select using (public.is_member());
create policy "df_insert" on public.defects for insert with check (public.is_member() and reported_by = auth.uid());
-- Status ändern darf jedes Mitglied (wer repariert, hakt ab)
create policy "df_update" on public.defects for update using (public.is_member());
create policy "df_delete" on public.defects for delete using (reported_by = auth.uid() or public.is_admin());
grant select, insert, update, delete on public.defects to authenticated;
revoke all on public.defects from anon;
create trigger push_defect after insert on public.defects
  for each row execute function public.push_trigger('defect');
create trigger push_defect_fixed after update on public.defects
  for each row when (old.status <> 'erledigt' and new.status = 'erledigt') execute function public.push_trigger('defect_fixed');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('defekte', 'defekte', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "defekte_read" on storage.objects for select using (bucket_id = 'defekte' and public.is_member());
create policy "defekte_write" on storage.objects for insert with check (bucket_id = 'defekte' and public.is_member());
create policy "defekte_delete" on storage.objects for delete using (bucket_id = 'defekte' and public.is_admin());
commit;
