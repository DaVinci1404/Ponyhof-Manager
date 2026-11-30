-- Grundrechte für angemeldete Nutzer. Was im Einzelnen erlaubt ist, regeln die RLS-Policies.
begin;
do $$ declare t text; begin
  foreach t in array array['horses','training_plan','training_log','duty_slots','duty_votes','duty_assignments','help_requests',
    'conversations','conversation_members','messages','chat_reads','tasks','task_assignees','events','absences',
    'hof_log','wishes','push_subscriptions'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
revoke all on public.profiles from anon;
grant execute on function public.is_member(), public.is_admin(), public.can_edit_horse(uuid), public.can_see_conversation(uuid),
  public.my_calendar_token(), public.renew_calendar_token(), public.take_help_request(uuid), public.open_direct_chat(uuid),
  public.task_signup(uuid, boolean), public.task_set_done(uuid, boolean) to authenticated;
revoke execute on function public.my_calendar_token(), public.renew_calendar_token(), public.take_help_request(uuid),
  public.open_direct_chat(uuid), public.task_signup(uuid, boolean), public.task_set_done(uuid, boolean), public.push_call(jsonb) from anon, public;
commit;
