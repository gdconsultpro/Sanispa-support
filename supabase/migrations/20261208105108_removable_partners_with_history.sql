begin;
alter table public.partners add column removed_at timestamptz;
alter table public.partners add constraint removed_partner_inactive check (removed_at is null or not active);

-- A tombstone keeps invoices, appointments, purchases and reports consistent.
-- No customer dossier, file or shared Auth identity is deleted.
create or replace function public.delete_admin_partner(p_partner uuid, p_actor uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.admin_users where user_id=p_actor and active) then
    raise exception 'ADMIN_REQUIRED';
  end if;
  perform 1 from public.partners where id=p_partner for update;
  if not found then return; end if;
  update public.partners set active=false,removed_at=coalesce(removed_at,now()) where id=p_partner;
  update public.partner_users set active=false where partner_id=p_partner;
  update public.notification_jobs set state='cancelled',locked_until=null
    where state='pending' and payload->>'partnerId'=p_partner::text;
end;
$$;
grant select,update on public.notification_jobs to service_role;
revoke all on function public.delete_admin_partner(uuid,uuid) from public,anon,authenticated;
grant execute on function public.delete_admin_partner(uuid,uuid) to service_role;
commit;
