-- Vergebene Aufgabe übernehmen: wer nicht "dauerhaft" eingetragen ist, kann abgelöst werden.
-- Die abgelöste Person bekommt eine Push-Nachricht.
create or replace function public.task_take_over(tid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; old_user uuid;
begin
  if not (public.is_member() or public.is_guest()) then raise exception 'nicht erlaubt'; end if;
  select * into t from public.tasks where id = tid for update;
  if t.id is null or t.status <> 'offen' then raise exception 'Diese Aufgabe ist nicht mehr offen.'; end if;
  if not t.self_signup and not public.is_admin() then raise exception 'Für diese Aufgabe teilt der Admin ein.'; end if;
  if exists (select 1 from public.task_assignees where task_id = tid and user_id = auth.uid()) then
    raise exception 'Du bist schon eingetragen.'; end if;
  -- Ist noch ein Platz frei, einfach eintragen
  if (select count(*) from public.task_assignees where task_id = tid) < t.people_needed then
    insert into public.task_assignees (task_id, user_id) values (tid, auth.uid());
    return;
  end if;
  -- sonst eine Person ablösen, die nicht dauerhaft eingetragen ist
  select user_id into old_user from public.task_assignees
   where task_id = tid and not permanent limit 1;
  if old_user is null then raise exception 'Alle hier haben die Aufgabe dauerhaft übernommen.'; end if;
  delete from public.task_assignees where task_id = tid and user_id = old_user;
  insert into public.task_assignees (task_id, user_id) values (tid, auth.uid());
  perform public.push_call(jsonb_build_object('type', 'task_taken', 'actor', auth.uid(),
    'record', jsonb_build_object('task_id', tid, 'from_user', old_user, 'title', t.title)));
end $$;
grant execute on function public.task_take_over(uuid) to authenticated;
revoke execute on function public.task_take_over(uuid) from anon, public;
