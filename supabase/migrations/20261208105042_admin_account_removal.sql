begin;
create table private.customer_account_removals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.customer_account_removals enable row level security;
revoke all on private.customer_account_removals from public,anon,authenticated,service_role;
-- This internal operation needs access to Auth rows to revoke live sessions.
-- It remains callable only by the server, after administrator MFA verification.
create or replace function public.manage_admin_customer_account(p_actor uuid,p_user uuid,p_action text)
returns void language plpgsql security definer set search_path='' as $$
declare account private.admin_customer_accounts; contact_ids uuid[]; dossier_ids uuid[];
begin
  if not exists(select 1 from public.admin_users where user_id=p_actor and active) then raise exception 'ADMIN_REQUIRED'; end if;
  if p_action is null or p_action not in ('block','unblock','delete') then raise exception 'INVALID_ACCOUNT_ACTION'; end if;
  perform 1 from auth.users where id=p_user and deleted_at is null for update;
  if p_actor=p_user or exists(select 1 from public.admin_users where user_id=p_user)
    or exists(select 1 from public.partner_users where user_id=p_user) then raise exception 'ACCOUNT_SHARED'; end if;
  if not found and p_action='delete' then return; end if;
  select * into account from private.admin_customer_accounts where id=p_user;
  if not found then raise exception 'ACCOUNT_NOT_FOUND'; end if;
  if p_action<>'delete' and exists(select 1 from private.customer_account_removals where user_id=p_user) then raise exception 'ACCOUNT_REMOVAL_PENDING'; end if;
  if p_action='unblock' then
    update auth.users set banned_until=null,updated_at=now() where id=p_user;
    return;
  end if;
  update auth.users set banned_until=now()+interval '100 years',updated_at=now() where id=p_user;
  delete from auth.sessions where user_id=p_user;
  if p_action='block' then return; end if;

  insert into private.customer_account_removals(user_id) values(p_user) on conflict do nothing;
  select array_agg(id),array_agg(customer_id) into dossier_ids,contact_ids from public.diagnostics where user_id=p_user;
  -- References, technical answers and private files remain. Contact snapshots disappear.
  update public.customers set name='Client supprimé',phone='',email='',address=''
    where id=any(coalesce(contact_ids,'{}'))
      and not exists(select 1 from public.diagnostics d where d.customer_id=customers.id and d.user_id is distinct from p_user);
  update public.diagnostics set user_id=null where user_id=p_user;
  delete from public.client_profiles where user_id=p_user;
  update public.client_documents set file_name='Document conservé' where user_id=p_user;
  -- Draft payloads and pending e-mails also contain identifying contact details.
  update public.diagnostic_drafts set payload='{}' where user_id=p_user;
  delete from public.client_signup_drafts where user_id=p_user;
  update public.notification_jobs set state=case when state='pending' then 'cancelled' else state end,
    locked_until=null,payload=jsonb_build_object('redacted',true)
    where payload->>'userId'=p_user::text or payload->>'customerId'=p_user::text
      or payload->>'diagnosticId'=any(coalesce(dossier_ids::text[],'{}'));
  -- Auth soft deletion is performed with the official admin API by the server.
  -- The tombstone retains FK integrity for documents and other historical records.
end;
$$;
revoke all on function public.manage_admin_customer_account(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.manage_admin_customer_account(uuid,uuid,text) to service_role;
commit;
