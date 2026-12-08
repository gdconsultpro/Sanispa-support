begin;
alter table public.partner_planning_technicians add column active boolean not null default true;
alter table public.partner_planning_technicians add column removed_at timestamptz;
alter table public.partner_access_history drop constraint partner_access_history_action_check;
alter table public.partner_access_history add constraint partner_access_history_action_check check(action in ('linked','reactivated','deactivated'));

create or replace function public.configure_partner_team(p_partner uuid,p_actor uuid,p_count integer) returns void
language plpgsql security invoker set search_path='' as $$
declare current_count int; i int; solo_name text;
begin
  perform 1 from public.partners p join public.partner_users u on u.partner_id=p.id
    where p.id=p_partner and p.active and p.removed_at is null and u.user_id=p_actor and u.active and u.role='owner' for update of p;
  if not found then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  if p_count is null or p_count not between 0 and 50 then raise exception 'INVALID_TEAM_SIZE'; end if;
  select count(*) into current_count from public.partner_planning_technicians where partner_id=p_partner and active;
  select left(coalesce(nullif(btrim(contact_name),''),'Moi'),100) into solo_name from public.partners where id=p_partner;
  if current_count<p_count then
    for i in current_count+1..p_count loop
      insert into public.partner_planning_technicians(partner_id,id,name)
        values(p_partner,gen_random_uuid(),case when p_count=1 and current_count=0 then solo_name else 'Technicien '||i end);
    end loop;
  end if;
  update public.partners set requested_technician_count=greatest(current_count,p_count) where id=p_partner;
end;
$$;

create function public.manage_partner_technician(p_partner uuid,p_actor uuid,p_id uuid,p_name text,p_remove boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare line public.partner_planning_technicians; member record; released int:=0; n int; remaining int;
begin
  perform private.require_field_member(p_partner,p_actor);
  perform 1 from public.partners p join public.partner_users u on u.partner_id=p.id
    where p.id=p_partner and p.active and u.user_id=p_actor and u.active and u.role='owner' for update of p;
  if not found then raise exception 'PARTNER_OWNER_REQUIRED'; end if;
  select * into line from public.partner_planning_technicians where partner_id=p_partner and id=p_id;
  if p_id is null or p_remove is null then raise exception 'INVALID_TECHNICIAN'; end if;
  if not p_remove then
    if length(btrim(coalesce(p_name,''))) not between 1 and 100 then raise exception 'INVALID_TECHNICIAN'; end if;
    if line.id is not null then
      if not line.active then raise exception 'TECHNICIAN_RETIRED'; end if;
      update public.partner_planning_technicians set name=btrim(p_name) where partner_id=p_partner and id=p_id;
    else
      select count(*) into n from public.partner_planning_technicians where partner_id=p_partner and active;
      if n>=50 then raise exception 'TEAM_LIMIT_REACHED'; end if;
      insert into public.partner_planning_technicians(partner_id,id,name) values(p_partner,p_id,btrim(p_name));
    end if;
  else
    if line.id is null then raise exception 'TECHNICIAN_NOT_FOUND'; end if;
    if not line.active then return jsonb_build_object('saved',true,'reassign',0); end if;
    -- Keep membership/work-item locks before the same availability advisory lock
    -- used by booking writes. Appointments keep their dates and client mail state.
    perform 1 from public.partner_users where partner_id=p_partner and technician_id=p_id for update;
    perform 1 from public.partner_private_visits where partner_id=p_partner and technician_id=p_id for update;
    perform 1 from public.partner_appointments where partner_id=p_partner and technician_id=p_id for update;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_partner::text||':'||p_id::text,0));
    update public.partner_planning_technicians set active=false,removed_at=clock_timestamp() where partner_id=p_partner and id=p_id;
    update private.partner_team_invitations set cancelled_at=clock_timestamp()
      where partner_id=p_partner and technician_id=p_id and accepted_at is null and cancelled_at is null;
    for member in update public.partner_users set active=false,technician_id=null
      where partner_id=p_partner and technician_id=p_id and role='technician' and active returning user_id loop
      insert into public.partner_access_history(partner_id,user_id,actor,action) values(p_partner,member.user_id,p_actor,'deactivated');
    end loop;
    update public.partner_private_visits set technician_id=null,updated_at=clock_timestamp()
      where partner_id=p_partner and technician_id=p_id and completed_at is null and (ends_at is null or ends_at>now());
    get diagnostics released=row_count;
    update public.partner_appointments set technician_id=null,updated_at=clock_timestamp()
      where partner_id=p_partner and technician_id=p_id and ends_at>now();
    get diagnostics n=row_count;released:=released+n;
  end if;
  select count(*) into remaining from public.partner_planning_technicians where partner_id=p_partner and active;
  update public.partners set requested_technician_count=remaining where id=p_partner;
  return jsonb_build_object('saved',true,'reassign',released,'count',remaining);
end;
$$;

-- Every newly assigned slot/account/invitation must reference an active line.
-- Historical references remain valid and ordinary report updates remain possible.
create function private.require_active_planning_technician() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.technician_id is null then return new; end if;
  if TG_TABLE_NAME='partner_users' and not (to_jsonb(new)->>'active')::boolean then return new; end if;
  if TG_OP='UPDATE' and to_jsonb(new)->'technician_id' is not distinct from to_jsonb(old)->'technician_id'
    and to_jsonb(new)->'starts_at' is not distinct from to_jsonb(old)->'starts_at'
    and to_jsonb(new)->'ends_at' is not distinct from to_jsonb(old)->'ends_at'
    and to_jsonb(new)->'active' is not distinct from to_jsonb(old)->'active' then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.partner_id::text||':'||new.technician_id::text,0));
  if exists(select 1 from public.partner_planning_technicians where partner_id=new.partner_id and id=new.technician_id and not active) then raise exception 'TECHNICIAN_RETIRED'; end if;
  return new;
end;
$$;
create trigger require_active_private_technician before insert or update on public.partner_private_visits for each row execute function private.require_active_planning_technician();
create trigger require_active_sanispa_technician before insert or update on public.partner_appointments for each row execute function private.require_active_planning_technician();
create trigger require_active_account_technician before insert or update on public.partner_users for each row execute function private.require_active_planning_technician();
create trigger require_active_invited_technician before insert or update on private.partner_team_invitations for each row execute function private.require_active_planning_technician();
revoke all on function public.manage_partner_technician(uuid,uuid,uuid,text,boolean),private.require_active_planning_technician() from public,anon,authenticated;
grant execute on function public.manage_partner_technician(uuid,uuid,uuid,text,boolean),private.require_active_planning_technician() to service_role;
create or replace function public.suggest_partner_appointment_slots(
  p_partner uuid, p_technician uuid, p_day date, p_duration integer, p_after timestamptz default null
) returns table(technician_id uuid, technician_name text, starts_at timestamptz, ends_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select greatest(p_day, (now() at time zone 'Europe/Paris')::date) as first_day,
      greatest(now(), coalesce(p_after, now())) as earliest,
      make_interval(mins => p_duration) as duration
    where p_duration between 1 and 720 and p_day <= current_date + 730
  ), members as materialized (
    select t.id, t.name, w.hours
    from public.partner_planning_technicians t
    left join public.partner_technician_workweeks w on w.partner_id = t.partner_id and w.technician_id = t.id
    where t.partner_id = p_partner and t.active and (p_technician is null or t.id = p_technician)
  ), busy as materialized (
    select m.id as technician_id, booking.starts_at, booking.ends_at from members m cross join bounds b
    cross join lateral private.partner_technician_bookings(p_partner, m.id,
      (b.first_day::timestamp at time zone 'Europe/Paris'), ((b.first_day + 14)::timestamp at time zone 'Europe/Paris')) booking
    union all
    select a.technician_id, a.starts_at, a.ends_at
    from public.partner_technician_absences a join members m on m.id = a.technician_id cross join bounds b
    where a.partner_id = p_partner
      and a.starts_at < ((b.first_day + 14)::timestamp at time zone 'Europe/Paris')
      and a.ends_at > (b.first_day::timestamp at time zone 'Europe/Paris')
  ), working as (
    select m.id, m.name, b.duration, b.earliest,
      ((b.first_day + d.offset_days + h."start") at time zone 'Europe/Paris') as begins,
      ((b.first_day + d.offset_days + h."end") at time zone 'Europe/Paris') as finishes
    from members m cross join bounds b cross join generate_series(0, 13) d(offset_days)
    cross join lateral jsonb_to_recordset(coalesce(m.hours, '[{"weekday":1,"start":"08:00","end":"18:00"},{"weekday":2,"start":"08:00","end":"18:00"},{"weekday":3,"start":"08:00","end":"18:00"},{"weekday":4,"start":"08:00","end":"18:00"},{"weekday":5,"start":"08:00","end":"18:00"}]'::jsonb))
      as h(weekday integer, "start" time, "end" time)
    where h.weekday = extract(isodow from b.first_day + d.offset_days)
  ), first_free as (
    select w.id, w.name, w.duration, available.slot
    from working w cross join lateral (
      select s.slot
      from generate_series(w.begins, w.finishes - w.duration, interval '15 minutes') s(slot)
      where s.slot >= w.earliest and not exists (
        select 1 from busy b where b.technician_id = w.id and b.starts_at < s.slot + w.duration and b.ends_at > s.slot
      )
      order by s.slot limit 1
    ) available
  )
  select f.id, f.name, f.slot, f.slot + f.duration
  from first_free f order by f.slot, f.name, f.id limit 6;
$$;

commit;
