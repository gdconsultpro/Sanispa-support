begin;
-- Hosted-only infrastructure; business queue logic is in the preceding migration.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
revoke usage on schema cron,net from public,anon,authenticated,service_role;
grant usage on schema cron,net to postgres;
create function private.dispatch_scheduled_notifications() returns bigint
language plpgsql security definer set search_path='' as $$
declare secret text; request_id bigint;
begin
  if not exists(select 1 from public.notification_jobs where kind='appointment_confirmation' and state='pending'
      and not_before<=now() and (locked_until is null or locked_until<now()))
    and not exists(select 1 from private.technician_push_jobs where state in ('pending','processing')
      and attempts<3 and created_at>now()-interval '1 day' and (locked_until is null or locked_until<now())) then return null; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='sanispa_appointment_cron' limit 1;
  if secret is null then return null; end if;
  select net.http_post(url:='https://support.sani-spa.fr/api/cron/appointments',
    headers:=jsonb_build_object('Authorization','Bearer '||secret,'Content-Type','application/json'),body:='{}'::jsonb,timeout_milliseconds:=30000) into request_id;
  return request_id;
end;
$$;
revoke all on function private.dispatch_scheduled_notifications() from public,anon,authenticated,service_role;
select cron.schedule('sanispa-due-notifications','* * * * *','select private.dispatch_scheduled_notifications()');
commit;
