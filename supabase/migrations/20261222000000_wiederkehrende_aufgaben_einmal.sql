-- Wiederkehrende Aufgaben: immer nur eine offene Runde.
-- Bisher entstand bei "Haken raus, Haken wieder rein" jedes Mal eine zusätzliche nächste Runde,
-- und bei überfälligen Aufgaben lag die nächste Runde oft schon in der Vergangenheit.
begin;

alter table public.tasks add column if not exists prev_id uuid references public.tasks(id) on delete set null;
create index if not exists tasks_prev_id on public.tasks (prev_id);

create or replace function public.task_set_done(tid uuid, done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; nid uuid; nd date; heute date := (now() at time zone 'Europe/Berlin')::date;
begin
  if not (public.is_member() or public.is_guest()) then raise exception 'nicht erlaubt'; end if;
  select * into t from public.tasks where id = tid for update;
  if done then
    if t.status = 'erledigt' then return; end if;
    update public.tasks set status = 'erledigt', done_by = auth.uid(), done_at = now() where id = tid;
    if t.recurrence <> 'none'
       -- schon eine nächste Runde von dieser Aufgabe?
       and not exists (select 1 from public.tasks where prev_id = tid)
       -- oder ist dieselbe Aufgabe ohnehin noch offen?
       and not exists (select 1 from public.tasks x where x.id <> tid and x.status = 'offen' and x.title = t.title
                         and x.recurrence = t.recurrence and x.category = t.category and x.horse_id is not distinct from t.horse_id) then
      -- nächste Runde ab heute rechnen, wenn die Aufgabe überfällig war
      nd := greatest(coalesce(t.due_date, heute), heute) + case t.recurrence
        when 'daily' then interval '1 day' when 'weekly' then interval '7 days'
        when 'biweekly' then interval '14 days' else interval '1 month' end;
      insert into public.tasks (title, description, category, horse_id, due_date, recurrence, people_needed, self_signup, created_by, prev_id)
        values (t.title, t.description, t.category, t.horse_id, nd, t.recurrence, t.people_needed, t.self_signup, t.created_by, tid)
        returning id into nid;
      -- fest eingeteilt: alle bleiben; selbst eingetragen: nur wer "dauerhaft" gewählt hat
      insert into public.task_assignees (task_id, user_id, permanent)
        select nid, user_id, permanent from public.task_assignees
         where task_id = tid and (not t.self_signup or permanent);
    end if;
  else
    update public.tasks set status = 'offen', done_by = null, done_at = null where id = tid;
    -- Haken wieder raus: die dabei entstandene nächste Runde entfernen, solange sie noch offen ist
    delete from public.tasks where prev_id = tid and status = 'offen';
  end if;
end $$;

-- Aufräumen: von "Stallgasse fegen" bleibt nur die Runde für den 23.12. offen (die drei Kopien sind leer)
delete from public.tasks where id in ('d382548c-8f95-40ed-bde8-f8ff2a2b6956', '74b11efc-283d-473c-a0b5-e839d52e8eec', '3101665f-a87e-4226-a63e-8e30d3d8a396')
  and status = 'offen' and not exists (select 1 from public.task_assignees a where a.task_id = tasks.id);

commit;
