-- Finishing may precede the scheduled slot after an explicit early field start.
alter table public.partner_private_visits drop constraint partner_private_visits_completion_order;
alter table public.partner_private_visits add constraint partner_private_visits_completion_order check (
  (completed_at is null or (starts_at is not null and completed_at >= coalesce(field_started_at,starts_at)))
  and (validated_at is null or (completed_at is not null and validated_at >= completed_at))
);

-- The scheduled slot is a planning reference; started_at records the actual start.
-- Keep assignment checks, locks, retries and the requirement for an appointment.
create or replace function public.start_partner_field_visit(p_partner uuid,p_actor uuid,p_source text,p_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  visit public.partner_private_visits;
  dossier public.diagnostics;
  appointment timestamptz;
  existing uuid;
begin
  perform private.require_field_assignment(p_partner,p_actor,p_source,p_id);
  if p_source='private' then
    select * into visit from public.partner_private_visits where partner_id=p_partner and id=p_id for update;
    if not found then raise exception 'FIELD_NOT_FOUND'; end if;
    select id into existing from public.partner_field_sessions where partner_id=p_partner and private_visit_id=p_id;
    if existing is not null then return existing; end if;
    if visit.completed_at is not null then raise exception 'FIELD_ALREADY_FINISHED'; end if;
    appointment := visit.starts_at;
  elsif p_source='sanispa' then
    select * into dossier from public.diagnostics where id=p_id and assigned_partner_id=p_partner and archived_at is null for update;
    if not found then raise exception 'FIELD_NOT_FOUND'; end if;
    if dossier.status in ('CLOSED','terminé') then raise exception 'FIELD_ALREADY_FINISHED'; end if;
    select starts_at into appointment from public.partner_appointments where diagnostic_id=p_id and partner_id=p_partner;
    select id into existing from public.partner_field_sessions
      where diagnostic_id=p_id and partner_id=p_partner and (appointment_start=appointment or submitted_at is null)
      order by started_at desc limit 1;
    if existing is not null then return existing; end if;
    if exists(select 1 from public.intervention_reports where diagnostic_id=p_id and
      (client_validated_at is null or performed_at>=appointment)) then raise exception 'FIELD_ALREADY_FINISHED'; end if;
  else
    raise exception 'FIELD_NOT_FOUND';
  end if;
  if appointment is null then raise exception 'FIELD_APPOINTMENT_REQUIRED'; end if;
  insert into public.partner_field_sessions(partner_id,private_visit_id,diagnostic_id,appointment_start,started_by)
    values(p_partner,case when p_source='private' then p_id end,case when p_source='sanispa' then p_id end,appointment,p_actor)
    returning id into existing;
  if p_source='private' then
    update public.partner_private_visits set field_started_at=clock_timestamp(),updated_at=clock_timestamp()
    where partner_id=p_partner and id=p_id;
  end if;
  return existing;
end;
$$;


-- An early start must also allow its field report to be completed early.
create or replace function public.submit_partner_field_report(
  p_partner uuid,p_actor uuid,p_session uuid,p_report uuid,p_performed timestamptz,p_findings text,p_actions text,p_next text
) returns void language plpgsql security invoker set search_path = '' as $$
declare session public.partner_field_sessions;
begin
  session := private.lock_partner_field_session(p_partner,p_actor,p_session);
  if session.submitted_at is not null then
    if (session.report_id,session.performed_at,session.findings,session.actions,session.next_steps)
      is not distinct from (p_report,p_performed,p_findings,p_actions,p_next) then return; end if;
    raise exception 'FIELD_ALREADY_FINISHED';
  end if;
  if p_performed is null or not isfinite(p_performed) or p_performed>clock_timestamp()+interval '5 minutes'
     or coalesce(length(btrim(p_findings)),0) not between 20 and 5000
     or coalesce(length(btrim(p_actions)),0) not between 20 and 5000
     or coalesce(length(btrim(p_next)),0) not between 5 and 3000 then raise exception 'INVALID_FIELD_REPORT'; end if;
  if session.diagnostic_id is not null then
    perform public.submit_intervention_report(p_report,session.diagnostic_id,p_partner,p_actor,p_performed,p_findings,p_actions,p_next,true);
  else
    update public.partner_private_visits set completed_at=finished.at,validated_at=finished.at,updated_at=finished.at
    from (select clock_timestamp() as at) finished
    where partner_id=p_partner and id=session.private_visit_id and completed_at is null and starts_at is not null and field_started_at is not null;
    if not found then raise exception 'FIELD_ALREADY_FINISHED'; end if;
  end if;
  update public.partner_field_sessions set report_id=p_report,submitted_at=clock_timestamp(),performed_at=p_performed,
    findings=p_findings,actions=p_actions,next_steps=p_next where id=p_session;
end;
$$;


-- Retain the legacy report window unless this actor has started this exact appointment.
create or replace function public.submit_intervention_report(p_id uuid,p_diagnostic uuid,p_partner uuid,p_actor uuid,p_performed timestamptz,p_findings text,p_actions text,p_next text,p_on_site boolean) returns uuid
language plpgsql security invoker set search_path='' as $$
declare d public.diagnostics; r public.intervention_reports; k text;
begin
 select * into d from public.diagnostics where id=p_diagnostic for update;
 if d.id is null or d.assigned_partner_id is distinct from p_partner or d.archived_at is not null
 or not exists(select 1 from public.partner_users u join public.partners p on p.id=u.partner_id where u.partner_id=p_partner and u.user_id=p_actor and u.active and p.active) then raise exception 'ASSIGNED_PARTNER_REQUIRED';end if;
 select * into r from public.intervention_reports where id=p_id;
 if r.id is not null then
  if r.diagnostic_id=d.id and r.partner_id=p_partner and r.author_id=p_actor and r.performed_at=p_performed and r.findings=p_findings and r.actions=p_actions and r.next_steps=p_next then return r.id;end if;
  raise exception 'REPORT_CONFLICT';
 end if;
 if d.user_id is null then raise exception 'CLIENT_ACCOUNT_REQUIRED';end if;
 if d.status in ('CLOSED','terminé') then raise exception 'CASE_CLOSED';end if;
 if not exists(select 1 from public.partner_appointments a where a.diagnostic_id=d.id and a.partner_id=p_partner and (
   (a.starts_at<=p_performed+interval '30 minutes' and a.ends_at>=p_performed-interval '12 hours')
   or exists(select 1 from public.partner_field_sessions s where s.partner_id=p_partner and s.diagnostic_id=d.id
     and s.appointment_start=a.starts_at and s.submitted_at is null and s.started_by=p_actor)
 )) then raise exception 'APPOINTMENT_REQUIRED';end if;
 if p_on_site is distinct from true or p_performed is null or p_performed>now()+interval '5 minutes' or p_performed<d.created_at then raise exception 'ON_SITE_REPORT_REQUIRED';end if;
 insert into public.intervention_reports(id,diagnostic_id,partner_id,author_id,performed_at,findings,actions,next_steps)
 values(p_id,d.id,p_partner,p_actor,p_performed,p_findings,p_actions,p_next);
 update public.diagnostics set intervened_at=p_performed,intervened_partner_id=p_partner,
 intervened_company_name=(select company_name from public.partners where id=p_partner) where id=d.id;
 k:='report:'||p_id;
 insert into public.notification_jobs(key,kind,payload) values(k,'client_report',jsonb_build_object('diagnosticId',d.id,'reportId',p_id,'userId',d.user_id,'notificationKey',k));
 insert into public.diagnostic_activity(diagnostic_id,actor,status,event_type,metadata) values(d.id,p_actor::text,d.status,'intervention_report_submitted',jsonb_build_object('report_id',p_id));
 return p_id;
end;$$;


revoke all on function public.start_partner_field_visit(uuid,uuid,text,uuid),
  public.submit_partner_field_report(uuid,uuid,uuid,uuid,timestamptz,text,text,text),
  public.submit_intervention_report(uuid,uuid,uuid,uuid,timestamptz,text,text,text,boolean)
from public,anon,authenticated;
grant execute on function public.start_partner_field_visit(uuid,uuid,text,uuid),
  public.submit_partner_field_report(uuid,uuid,uuid,uuid,timestamptz,text,text,text),
  public.submit_intervention_report(uuid,uuid,uuid,uuid,timestamptz,text,text,text,boolean)
to service_role;
