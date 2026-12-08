begin;
alter table public.partners add column requested_technician_count integer check (requested_technician_count between 0 and 50);

create function public.configure_partner_team(p_partner uuid,p_actor uuid,p_count integer) returns void
language plpgsql security invoker set search_path='' as $$
declare current_count int; i int;
begin
  perform 1 from public.partners p join public.partner_users u on u.partner_id=p.id
    where p.id=p_partner and p.active and p.removed_at is null and u.user_id=p_actor and u.active and u.role='owner' for update of p;
  if not found then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  if p_count is null or p_count not between 0 and 50 then raise exception 'INVALID_TEAM_SIZE'; end if;
  select count(*) into current_count from public.partner_planning_technicians where partner_id=p_partner;
  if current_count<p_count then
    for i in current_count+1..p_count loop
      insert into public.partner_planning_technicians(partner_id,id,name) values(p_partner,gen_random_uuid(),'Technicien '||i);
    end loop;
  end if;
  update public.partners set requested_technician_count=greatest(current_count,p_count) where id=p_partner;
end;
$$;
-- Keep registration, role assignment and initial planning lines in one transaction.
alter function public.register_partner_self(uuid,text,jsonb) set schema private;
create function public.register_partner_self(p_user uuid,p_email text,p_profile jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare company uuid;
begin
  company:=private.register_partner_self(p_user,p_email,p_profile);
  if (select requested_technician_count from public.partners where id=company) is null then
    perform public.configure_partner_team(company,p_user,coalesce((p_profile->>'technicianCount')::int,1));
  end if;
  return company;
end;
$$;

create table private.partner_team_invitations (
  id uuid primary key,partner_id uuid not null references public.partners(id),
  technician_id uuid not null,created_by uuid not null references auth.users(id),
  name text not null check(length(name) between 1 and 100),email text not null,
  secret_hash text not null check(secret_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null default now()+interval '7 days',created_at timestamptz not null default now(),
  sent_at timestamptz,cancelled_at timestamptz,accepted_at timestamptz,accepted_by uuid references auth.users(id),
  foreign key(partner_id,technician_id) references public.partner_planning_technicians(partner_id,id)
);
alter table private.partner_team_invitations enable row level security;
revoke all on private.partner_team_invitations from public,anon,authenticated;
grant select,insert,update on private.partner_team_invitations to service_role;
grant select,insert,update on public.partner_planning_technicians to service_role;
create index partner_team_invites_company on private.partner_team_invitations(partner_id,created_at desc);

create function public.prepare_partner_team_invitation(p_id uuid,p_partner uuid,p_actor uuid,p_technician uuid,p_name text,p_email text,p_hash text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform private.require_field_member(p_partner,p_actor);
  perform 1 from public.partners where id=p_partner and active and verification_status<>'pending' for update;
  if not found or not exists(select 1 from public.partner_users where partner_id=p_partner and user_id=p_actor and active and role='owner') then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  perform 1 from public.partner_planning_technicians where partner_id=p_partner and id=p_technician for update;
  if not found then raise exception 'TECHNICIAN_NOT_FOUND'; end if;
  if exists(select 1 from public.partner_users where partner_id=p_partner and technician_id=p_technician) then raise exception 'TECHNICIAN_LINE_LINKED'; end if;
  if length(btrim(coalesce(p_name,''))) not between 1 and 100 or length(coalesce(p_email,'')) not between 3 and 254 then raise exception 'INVALID_TEAM_INVITATION'; end if;
  update private.partner_team_invitations set cancelled_at=now()
    where partner_id=p_partner and accepted_at is null and cancelled_at is null
      and (technician_id=p_technician or email=lower(btrim(p_email)));
  insert into private.partner_team_invitations(id,partner_id,technician_id,created_by,name,email,secret_hash)
    values(p_id,p_partner,p_technician,p_actor,btrim(p_name),lower(btrim(p_email)),p_hash);
end;
$$;
create function public.list_partner_team_invitations(p_partner uuid,p_actor uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  perform private.require_field_member(p_partner,p_actor);
  if not exists(select 1 from public.partner_users where partner_id=p_partner and user_id=p_actor and active and role='owner') then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'email',email,'technician_id',technician_id,'expires_at',expires_at,'sent_at',sent_at))
    from private.partner_team_invitations where partner_id=p_partner and accepted_at is null and cancelled_at is null and expires_at>now()),'[]');
end;
$$;
create function public.manage_partner_team_invitation(p_partner uuid,p_actor uuid,p_id uuid,p_action text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  perform private.require_field_member(p_partner,p_actor);
  if not exists(select 1 from public.partner_users where partner_id=p_partner and user_id=p_actor and active and role='owner') then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  if p_action='sent' then
    update private.partner_team_invitations set sent_at=now() where id=p_id and partner_id=p_partner and cancelled_at is null;
  elsif p_action='cancel' then
    update private.partner_team_invitations set cancelled_at=now() where id=p_id and partner_id=p_partner and accepted_at is null;
  else raise exception 'INVALID_TEAM_ACTION'; end if;
end;
$$;
create function public.accept_partner_team_invitation(p_id uuid,p_hash text,p_user uuid,p_email text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare invite private.partner_team_invitations; member public.partner_users;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,31415));
  select * into invite from private.partner_team_invitations where id=p_id and secret_hash=p_hash;
  if not found or invite.email is distinct from lower(btrim(p_email)) or invite.cancelled_at is not null then raise exception 'INVITATION_INVALID'; end if;
  perform 1 from public.partners where id=invite.partner_id and active and verification_status<>'pending' for update;
  if not found then raise exception 'PARTNER_REQUIRED'; end if;
  select * into invite from private.partner_team_invitations where id=p_id and secret_hash=p_hash for update;
  if not found or invite.cancelled_at is not null then raise exception 'INVITATION_INVALID'; end if;
  if invite.accepted_by=p_user then return true; end if;
  if invite.accepted_at is not null or invite.expires_at<=now() then raise exception 'INVITATION_INVALID'; end if;
  if exists(select 1 from public.admin_users where user_id=p_user)
    or exists(select 1 from public.partner_users where user_id=p_user and partner_id<>invite.partner_id) then raise exception 'ACCOUNT_LINKED_ELSEWHERE'; end if;
  select * into member from public.partner_users where user_id=p_user and partner_id=invite.partner_id for update;
  if member.id is not null and (member.role<>'technician' or (member.technician_id is not null and member.technician_id<>invite.technician_id)) then raise exception 'PARTNER_ROLE_CONFLICT'; end if;
  perform 1 from public.partner_planning_technicians where id=invite.technician_id and partner_id=invite.partner_id for update;
  if not found or exists(select 1 from public.partner_users where partner_id=invite.partner_id and technician_id=invite.technician_id and user_id<>p_user) then raise exception 'TECHNICIAN_LINE_LINKED'; end if;
  if member.id is null then
    insert into public.partner_users(partner_id,user_id,role,active,contact_name,technician_id,created_by)
      values(invite.partner_id,p_user,'technician',true,invite.name,invite.technician_id,invite.created_by);
  else
    update public.partner_users set active=true,contact_name=invite.name,technician_id=invite.technician_id where id=member.id;
  end if;
  update public.partner_planning_technicians set name=invite.name where partner_id=invite.partner_id and id=invite.technician_id;
  insert into public.partner_access_history(partner_id,user_id,actor,action)
    values(invite.partner_id,p_user,invite.created_by,case when member.id is null then 'linked' else 'reactivated' end);
  update private.partner_team_invitations set accepted_at=now(),accepted_by=p_user where id=p_id;
  return true;
end;
$$;
revoke all on function public.configure_partner_team(uuid,uuid,int),public.register_partner_self(uuid,text,jsonb),
  public.prepare_partner_team_invitation(uuid,uuid,uuid,uuid,text,text,text),public.list_partner_team_invitations(uuid,uuid),
  public.manage_partner_team_invitation(uuid,uuid,uuid,text),public.accept_partner_team_invitation(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.configure_partner_team(uuid,uuid,int),public.register_partner_self(uuid,text,jsonb),
  public.prepare_partner_team_invitation(uuid,uuid,uuid,uuid,text,text,text),public.list_partner_team_invitations(uuid,uuid),
  public.manage_partner_team_invitation(uuid,uuid,uuid,text),public.accept_partner_team_invitation(uuid,text,uuid,text) to service_role;
commit;
