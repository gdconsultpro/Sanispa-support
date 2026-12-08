-- Operational follow-up is separate from signed reports, appointment dates and inventory.
create table public.partner_case_followups (
  partner_id uuid not null references public.partners(id),
  source text not null check(source in ('private','sanispa')),
  case_id uuid not null,
  private_visit_id uuid,
  diagnostic_id uuid references public.diagnostics(id) on delete cascade,
  status text not null check(status in ('pending','waiting_parts','callback','followup','closed')),
  next_action text not null default '' check(length(next_action)<=2000),
  due_on date check(due_on between date '2000-01-01' and date '2099-12-31'),
  responsible_id uuid,
  parts jsonb not null default '[]' check(jsonb_typeof(parts)='array' and jsonb_array_length(parts)<=50),
  version integer not null default 1 check(version>0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key(partner_id,source,case_id),
  foreign key(partner_id,private_visit_id) references public.partner_private_visits(partner_id,id) on delete cascade,
  foreign key(partner_id,responsible_id) references public.partner_planning_technicians(partner_id,id),
  check((source='private' and private_visit_id is not null and private_visit_id=case_id and diagnostic_id is null)
    or(source='sanispa' and diagnostic_id is not null and diagnostic_id=case_id and private_visit_id is null))
);
create index partner_case_followups_due on public.partner_case_followups(partner_id,due_on) where status<>'closed';
create index partner_case_followups_diagnostic on public.partner_case_followups(diagnostic_id) where diagnostic_id is not null;
create index partner_case_followups_visit on public.partner_case_followups(partner_id,private_visit_id) where private_visit_id is not null;
create index partner_case_followups_responsible on public.partner_case_followups(partner_id,responsible_id) where responsible_id is not null;
create index partner_case_followups_actor on public.partner_case_followups(updated_by) where updated_by is not null;
create table public.partner_case_followup_events (
  partner_id uuid not null, source text not null, case_id uuid not null, version integer not null,
  created_at timestamptz not null default clock_timestamp(), actor_id uuid references auth.users(id) on delete set null,
  snapshot jsonb not null,
  primary key(partner_id,source,case_id,version),
  foreign key(partner_id,source,case_id) references public.partner_case_followups(partner_id,source,case_id) on delete cascade
);
create index partner_case_followup_events_actor on public.partner_case_followup_events(actor_id) where actor_id is not null;
alter table public.partner_case_followups enable row level security;
alter table public.partner_case_followup_events enable row level security;
revoke all on public.partner_case_followups,public.partner_case_followup_events from public,anon,authenticated;
grant select,insert,update,delete on public.partner_case_followups to service_role;
grant select,insert on public.partner_case_followup_events to service_role;

create function private.require_case_followup_access(p_partner uuid,p_actor uuid,p_source text,p_id uuid) returns text
language plpgsql security invoker set search_path='' as $$
declare member public.partner_users; assigned uuid; scheduled timestamptz;
begin
  perform private.require_field_member(p_partner,p_actor);
  select * into member from public.partner_users where partner_id=p_partner and user_id=p_actor and active;
  if p_source='private' then
    select technician_id,starts_at into assigned,scheduled from public.partner_private_visits where partner_id=p_partner and id=p_id for update;
    if not found then raise exception 'FIELD_NOT_FOUND'; end if;
  elsif p_source='sanispa' then
    perform 1 from public.diagnostics where id=p_id and assigned_partner_id=p_partner and archived_at is null for update;
    if not found then raise exception 'FIELD_NOT_FOUND'; end if;
    select technician_id,starts_at into assigned,scheduled from public.partner_appointments where partner_id=p_partner and diagnostic_id=p_id for update;
  else raise exception 'FIELD_NOT_FOUND'; end if;
  if member.role<>'owner' and (member.technician_id is null or assigned is distinct from member.technician_id or scheduled is null)
    then raise exception 'FIELD_NOT_FOUND'; end if;
  return member.role;
end;
$$;

create function private.case_followup_json(p_row public.partner_case_followups) returns jsonb
language sql stable strict security invoker set search_path='' as $$
 select jsonb_build_object('status',p_row.status,'nextAction',p_row.next_action,'dueOn',p_row.due_on,
 'responsibleId',p_row.responsible_id,'parts',p_row.parts,'version',p_row.version,'updatedAt',p_row.updated_at);
$$;
create function public.get_partner_case_followup(p_partner uuid,p_actor uuid,p_source text,p_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb; role_name text;
begin
  role_name:=private.require_case_followup_access(p_partner,p_actor,p_source,p_id);
  select private.case_followup_json(f) into result from public.partner_case_followups f where partner_id=p_partner and source=p_source and case_id=p_id;
  result:=coalesce(result,jsonb_build_object('status','pending','nextAction','','dueOn',null,'responsibleId',null,'parts','[]'::jsonb,'version',0));
  return jsonb_build_object('followup',result||jsonb_build_object('history',coalesce((select jsonb_agg(jsonb_build_object('at',created_at,'status',snapshot->>'status','action',snapshot->>'nextAction','parts',snapshot->'parts') order by version desc)
      from (select * from public.partner_case_followup_events where partner_id=p_partner and source=p_source and case_id=p_id order by version desc limit 10) h),'[]'::jsonb)),
    'canManage',role_name='owner','technicians',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'active',active) order by name)
      from public.partner_planning_technicians where partner_id=p_partner),'[]'::jsonb));
end;
$$;
create function public.save_partner_case_followup(p_partner uuid,p_actor uuid,p_source text,p_id uuid,p_expected integer,p_value jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare role_name text; previous public.partner_case_followups; saved public.partner_case_followups; part jsonb; responsible uuid; due date;
begin
  role_name:=private.require_case_followup_access(p_partner,p_actor,p_source,p_id);
  select * into previous from public.partner_case_followups where partner_id=p_partner and source=p_source and case_id=p_id for update;
  if p_expected is null or coalesce(previous.version,0)<>p_expected then raise exception 'FOLLOWUP_CHANGED'; end if;
  if jsonb_typeof(p_value) is distinct from 'object' or p_value->>'status' is null or p_value->>'status' not in ('pending','waiting_parts','callback','followup','closed')
    or jsonb_typeof(p_value->'nextAction') is distinct from 'string' or length(p_value->>'nextAction')>2000
    or jsonb_typeof(p_value->'parts') is distinct from 'array' then raise exception 'FOLLOWUP_INVALID'; end if;
  if jsonb_array_length(p_value->'parts')>50 then raise exception 'FOLLOWUP_INVALID'; end if;
  responsible:=(p_value->>'responsibleId')::uuid; due:=(p_value->>'dueOn')::date;
  if due is not null and (due not between date '2000-01-01' and date '2099-12-31' or (p_value->>'status'<>'closed' and btrim(p_value->>'nextAction')='')) then raise exception 'FOLLOWUP_INVALID'; end if;
  if role_name<>'owner' and responsible is distinct from previous.responsible_id then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  if responsible is not null and responsible is distinct from previous.responsible_id and not exists(select 1 from public.partner_planning_technicians where partner_id=p_partner and id=responsible and active)
    then raise exception 'TECHNICIAN_RETIRED'; end if;
  for part in select value from jsonb_array_elements(p_value->'parts') loop
    if jsonb_typeof(part) is distinct from 'object' or coalesce(length(btrim(part->>'label')),0) not between 1 and 180
      or jsonb_typeof(part->'label') is distinct from 'string' or jsonb_typeof(part->'reference') is distinct from 'string' or length(part->>'reference')>120
      or jsonb_typeof(part->'quantity') is distinct from 'number' or (part->>'quantity')::numeric not between 1 and 10000
      or (part->>'quantity')::numeric<>trunc((part->>'quantity')::numeric) or part->>'status' is null or part->>'status' not in ('needed','ordered','received','ready')
      or part->>'id' is null then raise exception 'FOLLOWUP_INVALID'; end if;
    perform (part->>'id')::uuid;
    if p_value->>'status'='closed' and part->>'status' in ('needed','ordered') then raise exception 'FOLLOWUP_OPEN_PARTS'; end if;
  end loop;
  if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(p_value->'parts')) then raise exception 'FOLLOWUP_INVALID'; end if;
  if previous.version is not null and (previous.status,previous.next_action,previous.due_on,previous.responsible_id,previous.parts)
    is not distinct from (p_value->>'status',btrim(p_value->>'nextAction'),due,responsible,p_value->'parts') then return; end if;
  insert into public.partner_case_followups(partner_id,source,case_id,private_visit_id,diagnostic_id,status,next_action,due_on,responsible_id,parts,updated_by)
    values(p_partner,p_source,p_id,case when p_source='private' then p_id end,case when p_source='sanispa' then p_id end,
      p_value->>'status',btrim(p_value->>'nextAction'),due,responsible,p_value->'parts',p_actor)
    on conflict(partner_id,source,case_id) do update set status=excluded.status,next_action=excluded.next_action,due_on=excluded.due_on,
      responsible_id=excluded.responsible_id,parts=excluded.parts,version=partner_case_followups.version+1,updated_at=clock_timestamp(),updated_by=p_actor returning * into saved;
  insert into public.partner_case_followup_events(partner_id,source,case_id,version,actor_id,snapshot)
    values(p_partner,p_source,p_id,saved.version,p_actor,private.case_followup_json(saved));
end;
$$;

create function public.list_partner_case_followups(p_partner uuid,p_actor uuid,p_status text default 'all',p_search text default '',p_category text default 'sav',p_offset integer default 0) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  perform private.require_field_member(p_partner,p_actor);
  if not exists(select 1 from public.partner_users where partner_id=p_partner and user_id=p_actor and active and role='owner') then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  if p_status not in ('all','pending','waiting_parts','callback','followup','closed','overdue','parts_ready') or p_category not in ('sav','installation') or p_offset<0 or length(p_search)>140 then raise exception 'FOLLOWUP_INVALID'; end if;
  with cases as (
    select 'private'::text source,v.id,v.title,c.name customer,concat_ws(', ',nullif(c.street,''),nullif(concat_ws(' ',c.postal_code,c.city),'')) address,v.starts_at,
      v.service_category category from public.partner_private_visits v join public.partner_private_clients c on c.partner_id=v.partner_id and c.id=v.client_id
      where v.partner_id=p_partner and (v.starts_at is null or exists(select 1 from public.partner_case_followups f where f.partner_id=p_partner and f.source='private' and f.case_id=v.id))
    union all
    select 'sanispa',d.id,concat_ws(' · ',d.public_reference,case when d.problem_type='installation' then 'Installation' else 'SAV' end),c.name,c.address,a.starts_at,
      case when d.problem_type='installation' then 'installation' else 'sav' end from public.diagnostics d join public.customers c on c.id=d.customer_id
      left join public.partner_appointments a on a.partner_id=p_partner and a.diagnostic_id=d.id
      where d.assigned_partner_id=p_partner and d.archived_at is null and ((a.starts_at is null and d.status not in ('CLOSED','terminé'))
      or exists(select 1 from public.partner_case_followups f where f.partner_id=p_partner and f.source='sanispa' and f.case_id=d.id))
  ), filtered as (
    select c.*,coalesce(private.case_followup_json(f),jsonb_build_object('status','pending','nextAction','','dueOn',null,'responsibleId',null,'parts','[]'::jsonb,'version',0)) followup
    from cases c left join public.partner_case_followups f on f.partner_id=p_partner and f.source=c.source and f.case_id=c.id
    where c.category=p_category and (p_search='' or strpos(lower(concat_ws(' ',c.title,c.customer,c.address,f.next_action,f.parts::text)),lower(p_search))>0)
      and case p_status when 'all' then coalesce(f.status,'pending')<>'closed'
        when 'overdue' then f.status<>'closed' and f.due_on<=(clock_timestamp() at time zone 'Europe/Paris')::date
        when 'parts_ready' then f.status<>'closed' and jsonb_array_length(f.parts)>0 and not exists(select 1 from jsonb_array_elements(f.parts) p where p->>'status'<>'ready')
        else coalesce(f.status,'pending')=p_status end
  ), page as (select * from filtered order by (followup->>'dueOn')::date nulls last,customer,id,source limit 50 offset p_offset)
  select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(jsonb_build_object('source',source,'id',id,'title',title,'customer',customer,'address',address,'category',category,'startsAt',starts_at,'followup',followup)) from page),'[]'::jsonb)) into result;
  return result;
end;
$$;
revoke all on function private.require_case_followup_access(uuid,uuid,text,uuid),private.case_followup_json(public.partner_case_followups) from public,anon,authenticated;
grant execute on function private.require_case_followup_access(uuid,uuid,text,uuid),private.case_followup_json(public.partner_case_followups) to service_role;
revoke all on function public.get_partner_case_followup(uuid,uuid,text,uuid),public.save_partner_case_followup(uuid,uuid,text,uuid,integer,jsonb),public.list_partner_case_followups(uuid,uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.get_partner_case_followup(uuid,uuid,text,uuid),public.save_partner_case_followup(uuid,uuid,text,uuid,integer,jsonb),public.list_partner_case_followups(uuid,uuid,text,text,text,integer) to service_role;
