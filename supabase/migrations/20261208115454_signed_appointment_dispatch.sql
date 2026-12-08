begin;
-- Hosted pg_net grants are platform-managed. Never place the permanent Vault
-- secret in its request queue. Only a domain-separated, 60-second HMAC is sent.
create or replace function private.dispatch_scheduled_notifications() returns bigint
language plpgsql security definer set search_path='' as $$
declare secret text; request_id bigint; stamp text; signature text;
begin
  if not exists(select 1 from public.notification_jobs where kind='appointment_confirmation' and state='pending'
      and not_before<=now() and (locked_until is null or locked_until<now()))
    and not exists(select 1 from private.technician_push_jobs where state in ('pending','processing')
      and attempts<3 and created_at>now()-interval '1 day' and (locked_until is null or locked_until<now())) then return null; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='sanispa_appointment_cron' limit 1;
  if secret is null then return null; end if;
  stamp:=floor(extract(epoch from clock_timestamp()))::bigint::text;
  signature:=encode(extensions.hmac('sanispa-appointments:'||stamp,secret,'sha256'),'hex');
  select net.http_post(url:='https://support.sani-spa.fr/api/cron/appointments',
    headers:=jsonb_build_object('x-sanispa-timestamp',stamp,'x-sanispa-signature',signature,'Content-Type','application/json'),body:='{}'::jsonb,timeout_milliseconds:=30000) into request_id;
  return request_id;
end;
$$;
revoke all on function private.dispatch_scheduled_notifications() from public,anon,authenticated,service_role;
commit;
