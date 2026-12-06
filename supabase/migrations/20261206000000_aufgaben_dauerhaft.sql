-- Wiederkehrende Aufgaben: nach dem Erledigen ist die nächste Runde frei,
-- außer jemand hat die Aufgabe "dauerhaft übernommen". Fest eingeteilte Aufgaben bleiben fest.
begin;
alter table public.task_assignees add column if not exists permanent boolean not null default false;

create or replace function public.task_set_permanent(tid uuid, perm boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
  update public.task_assignees set permanent = perm where task_id = tid and user_id = auth.uid();
  if not found then raise exception 'Du bist bei dieser Aufgabe nicht eingetragen.'; end if;
end $$;
grant execute on function public.task_set_permanent(uuid, boolean) to authenticated;
revoke execute on function public.task_set_permanent(uuid, boolean) from anon, public;

create or replace function public.task_signup(tid uuid, join_task boolean, perm boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
  select * into t from public.tasks where id = tid;
  if join_task then
    if not t.self_signup and not public.is_admin() then raise exception 'Für diese Aufgabe teilt der Admin ein.'; end if;
    if (select count(*) from public.task_assignees where task_id = tid) >= t.people_needed then
      raise exception 'Es sind schon genug Leute eingetragen.'; end if;
    insert into public.task_assignees (task_id, user_id, permanent) values (tid, auth.uid(), coalesce(perm, false)) on conflict do nothing;
  else
    delete from public.task_assignees where task_id = tid and user_id = auth.uid();
  end if;
end $$;
drop function if exists public.task_signup(uuid, boolean);
grant execute on function public.task_signup(uuid, boolean, boolean) to authenticated;
revoke execute on function public.task_signup(uuid, boolean, boolean) from anon, public;

create or replace function public.task_set_done(tid uuid, done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; nid uuid; nd date;
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
  select * into t from public.tasks where id = tid for update;
  if done then
    if t.status = 'erledigt' then return; end if;
    update public.tasks set status = 'erledigt', done_by = auth.uid(), done_at = now() where id = tid;
    if t.recurrence <> 'none' then
      nd := coalesce(t.due_date, current_date) + case t.recurrence
        when 'daily' then interval '1 day' when 'weekly' then interval '7 days'
        when 'biweekly' then interval '14 days' else interval '1 month' end;
      insert into public.tasks (title, description, category, horse_id, due_date, recurrence, people_needed, self_signup, created_by)
        values (t.title, t.description, t.category, t.horse_id, nd, t.recurrence, t.people_needed, t.self_signup, t.created_by)
        returning id into nid;
      -- fest eingeteilt: alle bleiben; selbst eingetragen: nur wer "dauerhaft" gewählt hat
      insert into public.task_assignees (task_id, user_id, permanent)
        select nid, user_id, permanent from public.task_assignees
         where task_id = tid and (not t.self_signup or permanent);
    end if;
  else
    update public.tasks set status = 'offen', done_by = null, done_at = null where id = tid;
  end if;
end $$;
commit;
