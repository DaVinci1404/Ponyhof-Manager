-- Bei Terminen einhaken: "Ich bin dabei", optional mit Pferd (z. B. Hufschmied, Tierarzt, Unterricht)
begin;
create table public.event_participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  horse_id uuid references public.horses(id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);
create unique index event_participants_uniq on public.event_participants (event_id, user_id, coalesce(horse_id, '00000000-0000-0000-0000-000000000000'));
alter table public.event_participants enable row level security;
create policy "ep_select" on public.event_participants for select using (public.is_member());
create policy "ep_insert" on public.event_participants for insert with check (public.is_member() and user_id = auth.uid());
create policy "ep_delete" on public.event_participants for delete using (user_id = auth.uid() or public.is_admin());
grant select, insert, delete on public.event_participants to authenticated;
revoke all on public.event_participants from anon;
create trigger push_event_join after insert on public.event_participants
  for each row execute function public.push_trigger('event_join');
commit;
