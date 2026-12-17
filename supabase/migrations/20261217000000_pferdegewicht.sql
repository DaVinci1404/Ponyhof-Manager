-- Gewicht der Pferde mit Datum (Waage, Maßband oder geschätzt)
create table if not exists public.horse_weights (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  date date not null default current_date,
  kg numeric(6,1) not null check (kg between 30 and 1500),
  method text not null default 'waage' check (method in ('waage','massband','geschaetzt')),
  note text check (char_length(note) <= 300),
  author_id uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists horse_weights_horse_date on public.horse_weights (horse_id, date desc);
alter table public.horse_weights enable row level security;

-- Lesen: alle Mitglieder, Gäste nur beim eigenen Pflegepferd
create policy "hw_select" on public.horse_weights for select using (public.is_member() or horse_id = public.guest_horse());
-- Eintragen und Ändern: wie beim Trainingstagebuch
create policy "hw_write" on public.horse_weights for all using (public.can_edit_horse(horse_id)) with check (public.can_edit_horse(horse_id));
create policy "hw_guest_insert" on public.horse_weights for insert with check (horse_id = public.guest_horse() and author_id = auth.uid());
create policy "hw_guest_delete" on public.horse_weights for delete using (horse_id = public.guest_horse() and author_id = auth.uid());

grant select, insert, update, delete on public.horse_weights to authenticated;
grant all on public.horse_weights to service_role;
revoke all on public.horse_weights from anon;
