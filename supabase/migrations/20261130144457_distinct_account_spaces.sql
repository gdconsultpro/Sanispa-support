begin;
-- Extend the existing server-only session check. The browser cannot choose a role.
create or replace function public.private_session_status(p_user uuid, p_session uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'active', exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=p_user and (s.not_after is null or s.not_after>now())),
    'is_admin', exists(select 1 from public.admin_users a where a.user_id=p_user and a.active),
    'account_space', case
      when exists(select 1 from public.admin_users a where a.user_id=p_user and a.active) then 'admin'
      when exists(select 1 from public.partner_users p where p.user_id=p_user) then 'partner'
      else 'customer' end,
    'mfa_verified', exists(select 1 from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
      where s.id=p_session and s.user_id=p_user and s.aal='aal2' and f.status='verified' and f.factor_type='totp')
  );
$$;
revoke all on function public.private_session_status(uuid,uuid) from public, anon, authenticated;
grant execute on function public.private_session_status(uuid,uuid) to service_role;
commit;
