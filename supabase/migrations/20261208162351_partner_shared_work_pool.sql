create table public.partner_work_claims (
  partner_id uuid not null references public.partners(id), source text not null check(source in ('private','sanispa')),
  work_id uuid not null, technician_id uuid not null, actor_id uuid not null references auth.users(id),
  claimed_at timestamptz not null default clock_timestamp(), primary key(partner_id,source,work_id),
  foreign key(partner_id,technician_id) references public.partner_planning_technicians(partner_id,id)
);
create table public.partner_work_claim_events (
  id uuid primary key default gen_random_uuid(),partner_id uuid not null references public.partners(id),
  source text not null check(source in ('private','sanispa')),work_id uuid not null,actor_id uuid not null references auth.users(id),
  technician_id uuid,event text not null check(event in ('claimed','scheduled','released')),reason text,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.partner_work_claims enable row level security;
alter table public.partner_work_claim_events enable row level security;
revoke all on public.partner_work_claims,public.partner_work_claim_events from public,anon,authenticated;
grant select,insert,update,delete on public.partner_work_claims to service_role;
grant select,insert on public.partner_work_claim_events to service_role;
create index partner_work_claim_events_company on public.partner_work_claim_events(partner_id,created_at desc);

create view private.partner_pool_items with(security_invoker=true) as
 select v.partner_id,'private'::text source,v.id,v.title,v.description,v.service_category,c.name customer,c.phone,
   concat_ws(', ',nullif(c.street,''),nullif(concat_ws(' ',c.postal_code,c.city),'')) address,
   v.technician_id,v.updated_at version,null::text reference
 from public.partner_private_visits v join public.partner_private_clients c on c.partner_id=v.partner_id and c.id=v.client_id
 where v.starts_at is null and v.field_started_at is null and v.completed_at is null and c.deleted_at is null
 union all
 select d.assigned_partner_id,'sanispa',d.id,case when d.problem_type='installation' then 'Installation et mise en service' else 'Intervention SAV' end,
   coalesce(d.preview_description,''),case when d.problem_type='installation' then 'installation' else 'sav' end,
   coalesce(c.name,'Client'),c.phone,c.address,cl.technician_id,coalesce(cl.claimed_at,d.created_at),d.public_reference
 from public.diagnostics d join public.customers c on c.id=d.customer_id
 left join public.partner_work_claims cl on cl.partner_id=d.assigned_partner_id and cl.source='sanispa' and cl.work_id=d.id
 where d.assigned_partner_id is not null and d.archived_at is null and d.status not in ('CLOSED','terminé')
   and d.intervened_at is null and not exists(select 1 from public.partner_appointments a where a.diagnostic_id=d.id)
   and not exists(select 1 from public.intervention_reports r where r.diagnostic_id=d.id)
   and not exists(select 1 from public.partner_field_sessions s where s.diagnostic_id=d.id and s.submitted_at is null);
revoke all on private.partner_pool_items from public,anon,authenticated;
grant select on private.partner_pool_items to service_role;

create function public.get_partner_work_pool(p_partner uuid,p_actor uuid,p_search text default '') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare member public.partner_users; result jsonb;
begin
 select u.* into member from public.partner_users u join public.partners p on p.id=u.partner_id
 where u.partner_id=p_partner and u.user_id=p_actor and u.active and p.active and p.verification_status<>'pending';
 if not found then raise exception 'FIELD_ACCESS_REQUIRED'; end if;
 if member.role<>'owner' and (member.technician_id is null or not exists(select 1 from public.partner_planning_technicians t where t.partner_id=p_partner and t.id=member.technician_id and t.active)) then raise exception 'TECHNICIAN_ACCOUNT_REQUIRED'; end if;
 if char_length(coalesce(p_search,''))>100 then raise exception 'INVALID_POOL_SEARCH'; end if;
 with items as (
   select i.*,t.name technician from private.partner_pool_items i left join public.partner_planning_technicians t on t.partner_id=i.partner_id and t.id=i.technician_id
   where i.partner_id=p_partner and (i.technician_id is null or member.role='owner' or i.technician_id=member.technician_id)
     and concat_ws(' ',i.title,i.customer,i.address,i.reference,i.description) ilike '%'||coalesce(p_search,'')||'%'
   order by i.version,i.id limit 201
 ) select jsonb_build_object('available',coalesce(jsonb_agg(to_jsonb(items)-'partner_id') filter(where technician_id is null),'[]'::jsonb),
   'mine',coalesce(jsonb_agg(to_jsonb(items)-'partner_id') filter(where technician_id is not null),'[]'::jsonb),
   'scope',case when member.role='owner' then 'team' else 'personal' end,'more',count(*)>200) into result from items;
 return result;
end; $$;

create function public.change_partner_work_claim(p_partner uuid,p_actor uuid,p_source text,p_id uuid,p_action text,
 p_technician uuid default null,p_start timestamptz default null,p_end timestamptz default null,p_expected timestamptz default null,p_reason text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare member public.partner_users; line uuid; current_line uuid; visit public.partner_private_visits;
 dossier public.diagnostics; claim public.partner_work_claims; old_slot public.partner_appointments;
begin
 select u.* into member from public.partner_users u join public.partners p on p.id=u.partner_id
 where u.partner_id=p_partner and u.user_id=p_actor and u.active and p.active and p.verification_status<>'pending' for share of u,p;
 if not found then raise exception 'FIELD_ACCESS_REQUIRED'; end if;
 if p_source is null or p_action is null or p_id is null or p_source not in ('private','sanispa') or p_action not in ('claim','book','release') then raise exception 'INVALID_POOL_ACTION'; end if;
 line:=case when member.role='owner' then p_technician else member.technician_id end;
 if member.role<>'owner' and p_technician is not null and p_technician is distinct from line then raise exception 'FIELD_ASSIGNMENT_REQUIRED'; end if;
 perform 1 from public.partner_planning_technicians where partner_id=p_partner and id=line and active for share;
 if not found then raise exception 'TECHNICIAN_ACCOUNT_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_partner::text||p_source||p_id::text,81209));
 if p_source='private' then
   select * into visit from public.partner_private_visits where partner_id=p_partner and id=p_id for update;
   if not found then raise exception 'FIELD_NOT_FOUND'; end if;
   if p_action='book' and visit.starts_at=p_start and visit.ends_at=p_end and visit.technician_id=line then return jsonb_build_object('saved',true); end if;
   if visit.starts_at is not null or visit.field_started_at is not null or visit.completed_at is not null then raise exception 'POOL_ITEM_UNAVAILABLE'; end if;
   if not exists(select 1 from public.partner_private_clients where partner_id=p_partner and id=visit.client_id and deleted_at is null) then raise exception 'POOL_ITEM_UNAVAILABLE'; end if;
   current_line:=visit.technician_id;
 else
   select * into dossier from public.diagnostics where id=p_id and assigned_partner_id=p_partner and archived_at is null for update;
   if not found then raise exception 'FIELD_NOT_FOUND'; end if;
   select * into old_slot from public.partner_appointments where diagnostic_id=p_id for update;
   if found then
     if p_action='book' and old_slot.partner_id=p_partner and old_slot.technician_id=line and old_slot.starts_at=p_start and old_slot.ends_at=p_end then return jsonb_build_object('saved',true); end if;
     raise exception 'POOL_ITEM_UNAVAILABLE';
   end if;
   if dossier.status in ('CLOSED','terminé') or dossier.intervened_at is not null
     or exists(select 1 from public.intervention_reports where diagnostic_id=p_id)
     or exists(select 1 from public.partner_field_sessions where diagnostic_id=p_id and submitted_at is null) then raise exception 'POOL_ITEM_UNAVAILABLE'; end if;
   select * into claim from public.partner_work_claims where partner_id=p_partner and source=p_source and work_id=p_id for update;
   current_line:=claim.technician_id;
 end if;
 if p_action='claim' then
   if current_line=line then return jsonb_build_object('saved',true); end if;
   if current_line is not null then raise exception 'POOL_ITEM_TAKEN'; end if;
   insert into public.partner_work_claims(partner_id,source,work_id,technician_id,actor_id) values(p_partner,p_source,p_id,line,p_actor);
   if p_source='private' then update public.partner_private_visits set technician_id=line,updated_at=clock_timestamp() where partner_id=p_partner and id=p_id; end if;
 elsif p_action='book' then
   if current_line is distinct from line then raise exception 'POOL_ITEM_TAKEN'; end if;
   if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
     or p_end<p_start+interval '1 minute' or p_end>p_start+interval '12 hours' then raise exception 'INVALID_APPOINTMENT_DURATION'; end if;
   if p_source='private' then
     if p_expected is null or visit.updated_at is distinct from p_expected then raise exception 'APPOINTMENT_CHANGED'; end if;
     update public.partner_private_visits set starts_at=p_start,ends_at=p_end,updated_at=clock_timestamp() where partner_id=p_partner and id=p_id;
   else
     insert into public.partner_appointments(diagnostic_id,partner_id,starts_at,ends_at,technician_id)
       values(p_id,p_partner,p_start,p_end,line);
   end if;
   delete from public.partner_work_claims where partner_id=p_partner and source=p_source and work_id=p_id;
 else
   if nullif(btrim(p_reason),'') is null or length(p_reason)>300 then raise exception 'INVALID_UNPLAN_REASON'; end if;
   if current_line is null and exists(select 1 from public.partner_work_claim_events where partner_id=p_partner and source=p_source and work_id=p_id and actor_id=p_actor and event='released') then return jsonb_build_object('saved',true); end if;
   if current_line is distinct from line and member.role<>'owner' then raise exception 'POOL_ITEM_TAKEN'; end if;
   if current_line is null then raise exception 'POOL_ITEM_UNAVAILABLE'; end if;
   if p_source='private' then update public.partner_private_visits set technician_id=null,updated_at=clock_timestamp(),
     unplanned_appointments=unplanned_appointments||jsonb_build_array(jsonb_build_object('declined',true,'actor_id',p_actor,'technician_id',current_line,'reason','other','note',btrim(p_reason),'unplanned_at',clock_timestamp()))
     where partner_id=p_partner and id=p_id; end if;
   delete from public.partner_work_claims where partner_id=p_partner and source=p_source and work_id=p_id;
 end if;
 insert into public.partner_work_claim_events(partner_id,source,work_id,actor_id,technician_id,event,reason)
 values(p_partner,p_source,p_id,p_actor,line,case p_action when 'claim' then 'claimed' when 'book' then 'scheduled' else 'released' end,nullif(btrim(p_reason),''));
 return jsonb_build_object('saved',true);
end; $$;

-- Office changes invalidate reservations; completed work is never returned to the pool.
create function private.sync_partner_work_claim() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_table_name='partner_private_visits' then
   if tg_op='DELETE' then delete from public.partner_work_claims where partner_id=old.partner_id and source='private' and work_id=old.id;
   elsif new.starts_at is not null or new.field_started_at is not null or new.completed_at is not null then delete from public.partner_work_claims where partner_id=new.partner_id and source='private' and work_id=new.id;
   else delete from public.partner_work_claims where partner_id=new.partner_id and source='private' and work_id=new.id and technician_id is distinct from new.technician_id; end if;
 elsif tg_table_name='partner_appointments' then
   delete from public.partner_work_claims where source='sanispa' and work_id=new.diagnostic_id;
 else
   delete from public.partner_work_claims where source='sanispa' and work_id=new.id and (partner_id is distinct from new.assigned_partner_id or new.archived_at is not null or new.status in ('CLOSED','terminé'));
 end if;
 return null;
end; $$;
create trigger partner_private_work_claim_sync after update or delete on public.partner_private_visits for each row execute function private.sync_partner_work_claim();
create trigger partner_assigned_work_claim_sync after insert or update on public.partner_appointments for each row execute function private.sync_partner_work_claim();
create trigger partner_diagnostic_work_claim_sync after update of assigned_partner_id,archived_at,status on public.diagnostics for each row execute function private.sync_partner_work_claim();
revoke all on function private.sync_partner_work_claim() from public,anon,authenticated;
grant execute on function private.sync_partner_work_claim() to service_role;
revoke all on function public.get_partner_work_pool(uuid,uuid,text),public.change_partner_work_claim(uuid,uuid,text,uuid,text,uuid,timestamptz,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.get_partner_work_pool(uuid,uuid,text),public.change_partner_work_claim(uuid,uuid,text,uuid,text,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;

-- Realtime carries only a revision counter. Case data is always reloaded through live authorized APIs.
create table public.partner_pool_revisions(partner_id uuid primary key references public.partners(id),revision bigint not null default 0);
alter table public.partner_pool_revisions enable row level security;
revoke all on public.partner_pool_revisions from public,anon,authenticated;
grant select on public.partner_pool_revisions to authenticated;
grant select,insert,update on public.partner_pool_revisions to service_role;
-- The membership tables are server-only. This narrow private definer reveals only
-- whether the authenticated user belongs to the requested company, never case data.
create function private.can_observe_partner_pool(p_partner uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.partner_users u join public.partners p on p.id=u.partner_id
 where u.partner_id=p_partner and u.user_id=auth.uid() and u.role in ('owner','technician') and u.active and p.active);
$$;
revoke all on function private.can_observe_partner_pool(uuid) from public,anon,authenticated;
grant execute on function private.can_observe_partner_pool(uuid) to authenticated,service_role;
create policy partner_pool_revision_member on public.partner_pool_revisions for select to authenticated using(private.can_observe_partner_pool(partner_id));
create function private.bump_partner_pool_revision() returns trigger language plpgsql security invoker set search_path='' as $$
declare company uuid;previous_company uuid;
begin
 if tg_table_name='diagnostics' then
   company:=case when tg_op='DELETE' then old.assigned_partner_id else new.assigned_partner_id end;
   if tg_op='UPDATE' then previous_company:=old.assigned_partner_id; end if;
 else company:=case when tg_op='DELETE' then old.partner_id else new.partner_id end; end if;
 if company is not null then insert into public.partner_pool_revisions(partner_id,revision) values(company,1) on conflict(partner_id) do update set revision=partner_pool_revisions.revision+1; end if;
 if previous_company is not null and previous_company is distinct from company then insert into public.partner_pool_revisions(partner_id,revision) values(previous_company,1) on conflict(partner_id) do update set revision=partner_pool_revisions.revision+1; end if;
 return null;
end; $$;
revoke all on function private.bump_partner_pool_revision() from public,anon,authenticated;
grant execute on function private.bump_partner_pool_revision() to service_role;
create trigger pool_claim_revision after insert or update or delete on public.partner_work_claims for each row execute function private.bump_partner_pool_revision();
create trigger pool_private_revision after insert or update or delete on public.partner_private_visits for each row execute function private.bump_partner_pool_revision();
create trigger pool_diagnostic_revision after insert or update or delete on public.diagnostics for each row execute function private.bump_partner_pool_revision();
do $$ begin if exists(select 1 from pg_publication where pubname='supabase_realtime') then alter publication supabase_realtime add table public.partner_pool_revisions; end if; end $$;

-- Removing a planning line releases only undated, unstarted work.
create function private.release_inactive_work_claims() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.active and not new.active then
  insert into public.partner_work_claim_events(partner_id,source,work_id,actor_id,technician_id,event,reason)
   select partner_id,source,work_id,actor_id,technician_id,'released','Intervenant retiré de l’équipe' from public.partner_work_claims where partner_id=new.partner_id and technician_id=new.id;
  update public.partner_private_visits set technician_id=null,updated_at=clock_timestamp() where partner_id=new.partner_id and technician_id=new.id and starts_at is null and field_started_at is null and completed_at is null;
  delete from public.partner_work_claims where partner_id=new.partner_id and technician_id=new.id;
 end if;
 return null;
end;$$;
revoke all on function private.release_inactive_work_claims() from public,anon,authenticated;
grant execute on function private.release_inactive_work_claims() to service_role;
create trigger inactive_line_work_claims after update of active on public.partner_planning_technicians for each row execute function private.release_inactive_work_claims();
