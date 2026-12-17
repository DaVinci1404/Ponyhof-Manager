-- Gäste dürfen Aufgaben genauso abhaken wie Einsteller (nicht nur die, für die sie eingetragen sind)
create or replace function public.task_set_done(tid uuid, done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; nid uuid; nd date;
begin
  if not (public.is_member() or public.is_guest()) then raise exception 'nicht erlaubt'; end if;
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
