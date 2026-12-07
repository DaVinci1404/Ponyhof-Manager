-- Geburtstags-Glückwünsche, "Danke"-Herzen für Aufgaben/Dienste, Reaktionen im Chat
begin;

-- ---------- Glückwünsche (an Person oder Pferd) ----------
create table public.greetings (
  id uuid primary key default gen_random_uuid(),
  to_user uuid references public.profiles(id) on delete cascade,
  to_horse uuid references public.horses(id) on delete cascade,
  year int not null default extract(year from now())::int,
  message text not null check (length(message) between 1 and 300),
  from_user uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  seen boolean not null default false,
  created_at timestamptz not null default now(),
  check ((to_user is null) <> (to_horse is null))
);
create unique index greetings_once on public.greetings (from_user, coalesce(to_user, to_horse), year);
alter table public.greetings enable row level security;
create policy "gr_select" on public.greetings for select using (public.is_member());
create policy "gr_insert" on public.greetings for insert with check (public.is_member() and from_user = auth.uid());
create policy "gr_seen" on public.greetings for update using (to_user = auth.uid() or public.owns_horse(to_horse));
create policy "gr_delete" on public.greetings for delete using (from_user = auth.uid());

-- ---------- Danke-Herzen ----------
create table public.thanks (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('task','duty')),
  ref text not null,
  label text,
  to_user uuid not null references public.profiles(id) on delete cascade,
  from_user uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  seen boolean not null default false,
  created_at timestamptz not null default now(),
  unique (kind, ref, from_user)
);
alter table public.thanks enable row level security;
create policy "th_select" on public.thanks for select using (public.is_member());
create policy "th_insert" on public.thanks for insert with check (public.is_member() and from_user = auth.uid() and to_user <> auth.uid());
create policy "th_seen" on public.thanks for update using (to_user = auth.uid());
create policy "th_delete" on public.thanks for delete using (from_user = auth.uid());

-- ---------- Reaktionen im Chat ----------
create table public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  emoji text not null check (emoji in ('❤️','🐴','😂','👍','🥕')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.message_reactions enable row level security;
create or replace function public.can_see_message(mid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.messages m where m.id = mid and public.can_see_conversation(m.conversation_id))
$$;
grant execute on function public.can_see_message(uuid) to authenticated;
create policy "mr_select" on public.message_reactions for select using (public.can_see_message(message_id));
create policy "mr_insert" on public.message_reactions for insert with check (user_id = auth.uid() and public.can_see_message(message_id));
create policy "mr_delete" on public.message_reactions for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.greetings, public.thanks, public.message_reactions to authenticated;
revoke all on public.greetings, public.thanks, public.message_reactions from anon;
alter publication supabase_realtime add table public.greetings, public.thanks, public.message_reactions;

-- Push-Nachrichten
create trigger push_greeting after insert on public.greetings for each row execute function public.push_trigger('greeting');
create trigger push_thanks after insert on public.thanks for each row execute function public.push_trigger('thanks');
create trigger push_reaction after insert on public.message_reactions for each row execute function public.push_trigger('reaction');
commit;
