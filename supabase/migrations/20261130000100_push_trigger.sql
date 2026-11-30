-- Push-Benachrichtigungen per Trigger und stündliche Erinnerungen.
-- Voraussetzung: Secret 'push_secret' im Vault (gleicher Wert wie PUSH_SECRET der Edge Function):
--   select vault.create_secret('<wert>', 'push_secret');
begin;

create or replace function public.push_call(body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare sec text;
begin
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'push_secret';
  perform net.http_post(
    url := 'https://qknswcngtzjnyvxjheus.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', sec),
    body := body,
    timeout_milliseconds := 10000);
end $$;
revoke execute on function public.push_call(jsonb) from public, anon, authenticated;

create or replace function public.push_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.push_call(jsonb_build_object('type', tg_argv[0], 'record', to_jsonb(new), 'actor', auth.uid()));
  return new;
end $$;

create trigger push_help after insert on public.help_requests
  for each row execute function public.push_trigger('help');
create trigger push_help_taken after update on public.help_requests
  for each row when (old.status = 'offen' and new.status = 'übernommen') execute function public.push_trigger('help_taken');
create trigger push_message after insert on public.messages
  for each row execute function public.push_trigger('message');
create trigger push_task_assigned after insert on public.task_assignees
  for each row execute function public.push_trigger('task_assigned');
create trigger push_duty_assigned after insert on public.duty_assignments
  for each row execute function public.push_trigger('duty_assigned');
create trigger push_event after insert on public.events
  for each row execute function public.push_trigger('event');

-- Jede Stunde; die Funktion verschickt nur um 18 Uhr deutscher Zeit
select cron.schedule('ponyhof-erinnerungen', '2 * * * *', $$ select public.push_call('{"action":"reminders"}'::jsonb) $$);

commit;
