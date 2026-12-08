begin;
alter table public.notification_jobs add column not_before timestamptz not null default now();
create index appointment_jobs_lookup on public.notification_jobs((payload->>'partnerId'),(payload->>'source'),(payload->>'appointmentId')) where kind='appointment_confirmation';
create index notification_jobs_due on public.notification_jobs(not_before,created_at) where state='pending';
create or replace function public.claim_notifications(p_key text default null) returns setof public.notification_jobs
language sql security invoker set search_path='' as $$
 update public.notification_jobs set locked_until=now()+interval '2 minutes',attempts=attempts+1,
   first_delivery_attempt_at=case when kind in ('partner','partner_accepted','partner_declined','client_report','client_review_reminder','premium_care','tour_slot_changed','partner_registration','partner_approval','visio_requested','visio_updated','appointment_confirmation')
   then coalesce(first_delivery_attempt_at,case when attempts>0 then created_at else now() end) else first_delivery_attempt_at end
 where id in(select id from public.notification_jobs where state='pending' and not_before<=now()
   and (locked_until is null or locked_until<now()) and (p_key is null or key like p_key||'%')
   order by not_before,created_at limit 10 for update skip locked) returning *;
$$;
create function private.queue_appointment_confirmation() returns trigger
language plpgsql security invoker set search_path='' as $$
declare previous jsonb; current_row jsonb; source text; company uuid; appointment uuid; starts timestamptz; ends timestamptz; confirmed boolean; known boolean;
begin
  if TG_OP<>'INSERT' then previous:=to_jsonb(old); end if;
  if TG_OP<>'DELETE' then current_row:=to_jsonb(new); end if;
  if TG_OP='UPDATE' and (previous->>'starts_at',previous->>'ends_at',previous->>'client_id') is not distinct from
    (current_row->>'starts_at',current_row->>'ends_at',current_row->>'client_id') then return new; end if;
  source:=case when TG_TABLE_NAME='partner_private_visits' then 'private' else 'sanispa' end;
  company:=(coalesce(current_row,previous)->>'partner_id')::uuid;
  appointment:=coalesce(coalesce(current_row,previous)->>'diagnostic_id',coalesce(current_row,previous)->>'id')::uuid;
  select exists(select 1 from public.notification_jobs where kind='appointment_confirmation' and payload->>'partnerId'=company::text and payload->>'source'=source and payload->>'appointmentId'=appointment::text) into known;
  select exists(select 1 from public.notification_jobs where kind='appointment_confirmation'
    and payload->>'partnerId'=company::text and payload->>'source'=source and payload->>'appointmentId'=appointment::text
    and (state='sent' or (state='pending' and attempts>0 and locked_until>now()))) into confirmed;
  update public.notification_jobs set state='cancelled',locked_until=null
    where kind='appointment_confirmation' and state='pending' and payload->>'partnerId'=company::text
      and payload->>'source'=source and payload->>'appointmentId'=appointment::text;
  -- Once a client has been confirmed, all changes/cancellations are handled by
  -- the company manager, per the chosen workflow. Never send an automatic update.
  if confirmed then
    update public.notification_jobs set payload=payload||jsonb_build_object('manualContactRequired',true)
      where kind='appointment_confirmation' and payload->>'partnerId'=company::text
        and payload->>'source'=source and payload->>'appointmentId'=appointment::text;
  elsif TG_OP<>'DELETE' and current_row->>'starts_at' is not null and (TG_OP='INSERT' or previous->>'starts_at' is null or known) then
    starts:=(current_row->>'starts_at')::timestamptz;ends:=(current_row->>'ends_at')::timestamptz;
    if starts>now() then
      insert into public.notification_jobs(key,kind,payload,not_before)
      values('appointment:'||company||':'||source||':'||appointment||':'||gen_random_uuid(),'appointment_confirmation',
        jsonb_build_object('partnerId',company,'source',source,'appointmentId',appointment,
          'diagnosticId',case when source='sanispa' then appointment else null end,
          'clientId',current_row->>'client_id','startsAt',starts,'endsAt',ends),greatest(now(),starts-interval '48 hours'));
    end if;
  end if;
  if TG_OP='DELETE' then return old; else return new; end if;
end;
$$;
create trigger queue_private_appointment_confirmation after insert or update of starts_at,ends_at,client_id or delete
 on public.partner_private_visits for each row execute function private.queue_appointment_confirmation();
create trigger queue_sanispa_appointment_confirmation after insert or update of starts_at,ends_at or delete
 on public.partner_appointments for each row execute function private.queue_appointment_confirmation();

create function public.appointment_confirmation_delivery(p_job uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare job public.notification_jobs; appointment jsonb; contact jsonb; company public.partners; owner_id uuid;
begin
 select * into job from public.notification_jobs where id=p_job and kind='appointment_confirmation' and state='pending' and not_before<=now();
 if not found then return null; end if;
 select * into company from public.partners where id=(job.payload->>'partnerId')::uuid and active and verification_status<>'pending';
 if not found then return null; end if;
 if job.payload->>'source'='private' then
   select to_jsonb(v) into appointment from public.partner_private_visits v where v.partner_id=company.id and v.id=(job.payload->>'appointmentId')::uuid;
   select jsonb_build_object('name',name,'email',email) into contact from public.partner_private_clients
     where partner_id=company.id and id=(appointment->>'client_id')::uuid and deleted_at is null;
 else
   select to_jsonb(a) into appointment from public.partner_appointments a join public.diagnostics d on d.id=a.diagnostic_id
     where a.partner_id=company.id and a.diagnostic_id=(job.payload->>'appointmentId')::uuid and d.assigned_partner_id=company.id and d.archived_at is null;
   select jsonb_build_object('name',c.name,'email',c.email),d.user_id into contact,owner_id
     from public.diagnostics d join public.customers c on c.id=d.customer_id where d.id=(job.payload->>'appointmentId')::uuid;
 end if;
 if appointment is null or (appointment->>'starts_at')::timestamptz is distinct from (job.payload->>'startsAt')::timestamptz
   or (appointment->>'ends_at')::timestamptz is distinct from (job.payload->>'endsAt')::timestamptz
   or (appointment->>'starts_at')::timestamptz<=now() or contact is null then return null; end if;
 return jsonb_build_object('startsAt',appointment->>'starts_at','endsAt',appointment->>'ends_at','customer',contact,
   'userId',owner_id,'company',company.company_name,'phone',company.phone);
end;
$$;
grant select,insert,update on public.notification_jobs to service_role;
revoke all on function private.queue_appointment_confirmation(),public.appointment_confirmation_delivery(uuid) from public,anon,authenticated;
grant execute on function private.queue_appointment_confirmation(),public.appointment_confirmation_delivery(uuid) to service_role;
commit;
