begin;
create table private.technician_push_subscriptions (
  endpoint text primary key,user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,p256dh text not null,auth text not null,created_at timestamptz not null default now()
);
alter table private.technician_push_subscriptions enable row level security;
revoke all on private.technician_push_subscriptions from public,anon,authenticated;
grant select,insert,update,delete on private.technician_push_subscriptions to service_role;
create index technician_push_subscriptions_user on private.technician_push_subscriptions(user_id);
create table private.technician_push_jobs (
  id uuid primary key default gen_random_uuid(),partner_id uuid not null references public.partners(id),
  user_id uuid not null references auth.users(id),technician_id uuid not null,
  source text not null check(source in ('private','sanispa')),appointment_id uuid not null,
  kind text not null check(kind in ('assigned','updated','cancelled')),
  starts_at timestamptz,ends_at timestamptz,
  state text not null default 'pending' check(state in ('pending','processing','sent','cancelled','failed')),
  attempts int not null default 0,locked_until timestamptz,created_at timestamptz not null default now()
);
alter table private.technician_push_jobs enable row level security;
revoke all on private.technician_push_jobs from public,anon,authenticated;
grant select,insert,update on private.technician_push_jobs to service_role;
create index technician_push_jobs_pending on private.technician_push_jobs(created_at) where state in ('pending','processing');

create function public.save_technician_push_subscription(p_user uuid,p_session uuid,p_endpoint text,p_p256dh text,p_auth text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.partner_users u join public.partners p on p.id=u.partner_id where u.user_id=p_user and u.active and u.role='technician' and p.active and p.verification_status<>'pending') then raise exception 'TECHNICIAN_ACCOUNT_REQUIRED'; end if;
  if not coalesce((public.private_session_status(p_user,p_session)->>'active')::boolean,false) then raise exception 'SESSION_REQUIRED'; end if;
  -- The server additionally validates the push-provider URL and encryption keys.
  if length(coalesce(p_endpoint,'')) not between 20 and 2048 then raise exception 'INVALID_SUBSCRIPTION'; end if;
  insert into private.technician_push_subscriptions(endpoint,user_id,session_id,p256dh,auth)
    values(p_endpoint,p_user,p_session,p_p256dh,p_auth)
    on conflict(endpoint) do update set user_id=excluded.user_id,session_id=excluded.session_id,p256dh=excluded.p256dh,auth=excluded.auth;
end;
$$;
create function public.remove_technician_push_subscription(p_user uuid,p_endpoint text) returns void
language sql security invoker set search_path='' as $$
  delete from private.technician_push_subscriptions where user_id=p_user and endpoint=p_endpoint;
$$;
create function private.queue_technician_push() returns trigger
language plpgsql security invoker set search_path='' as $$
declare previous jsonb; current_row jsonb; src text; company uuid; appointment uuid; old_tech uuid; new_tech uuid; action text;
begin
  if TG_OP<>'INSERT' then previous:=to_jsonb(old); end if;
  if TG_OP<>'DELETE' then current_row:=to_jsonb(new); end if;
  if TG_OP='UPDATE' and (previous->>'technician_id',previous->>'starts_at',previous->>'ends_at') is not distinct from
    (current_row->>'technician_id',current_row->>'starts_at',current_row->>'ends_at') then return new; end if;
  src:=case when TG_TABLE_NAME='partner_private_visits' then 'private' else 'sanispa' end;
  company:=(coalesce(current_row,previous)->>'partner_id')::uuid;
  appointment:=coalesce(coalesce(current_row,previous)->>'diagnostic_id',coalesce(current_row,previous)->>'id')::uuid;
  old_tech:=nullif(previous->>'technician_id','')::uuid;new_tech:=nullif(current_row->>'technician_id','')::uuid;
  if old_tech is not null and previous->>'starts_at' is not null
    and (TG_OP='DELETE' or old_tech is distinct from new_tech or current_row->>'starts_at' is null) then
    insert into private.technician_push_jobs(partner_id,user_id,technician_id,source,appointment_id,kind)
      select company,u.user_id,old_tech,src,appointment,'cancelled' from public.partner_users u
      where u.partner_id=company and u.technician_id=old_tech and u.active and u.role='technician'
        and exists(select 1 from private.technician_push_subscriptions s where s.user_id=u.user_id);
  end if;
  if new_tech is not null and current_row->>'starts_at' is not null then
    action:=case when TG_OP='INSERT' or old_tech is distinct from new_tech or previous->>'starts_at' is null then 'assigned' else 'updated' end;
    insert into private.technician_push_jobs(partner_id,user_id,technician_id,source,appointment_id,kind,starts_at,ends_at)
      select company,u.user_id,new_tech,src,appointment,action,(current_row->>'starts_at')::timestamptz,(current_row->>'ends_at')::timestamptz
      from public.partner_users u where u.partner_id=company and u.technician_id=new_tech and u.active and u.role='technician'
        and exists(select 1 from private.technician_push_subscriptions s where s.user_id=u.user_id);
  end if;
  if TG_OP='DELETE' then return old; else return new; end if;
end;
$$;
create trigger queue_private_technician_push after insert or update of technician_id,starts_at,ends_at or delete
  on public.partner_private_visits for each row execute function private.queue_technician_push();
create trigger queue_sanispa_technician_push after insert or update of technician_id,starts_at,ends_at or delete
  on public.partner_appointments for each row execute function private.queue_technician_push();

create function public.claim_technician_push_jobs(p_partner uuid default null) returns jsonb
language sql security invoker set search_path='' as $$
  with expired as (
    update private.technician_push_jobs set state='failed',locked_until=null
      where state='processing' and attempts>=3 and locked_until<now() returning id
  ), claimed as (
    update private.technician_push_jobs set state='processing',attempts=attempts+1,locked_until=now()+interval '2 minutes'
    where id in(select id from private.technician_push_jobs
      where state in ('pending','processing') and attempts<3 and (locked_until is null or locked_until<now())
        and (p_partner is null or partner_id=p_partner) and created_at>now()-interval '1 day'
      order by created_at limit 20 for update skip locked)
    returning *
  ) select coalesce(jsonb_agg(to_jsonb(claimed)),'[]') from claimed;
$$;
create function public.technician_push_subscription_active(p_user uuid,p_session uuid,p_endpoint text) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select 1 from private.technician_push_subscriptions where user_id=p_user and session_id=p_session and endpoint=p_endpoint);
$$;
create function public.technician_push_delivery(p_job uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare job private.technician_push_jobs; appointment jsonb; devices jsonb;
begin
  select * into job from private.technician_push_jobs where id=p_job;
  if not found or not exists(select 1 from public.partner_users u join public.partners p on p.id=u.partner_id
    where u.partner_id=job.partner_id and u.user_id=job.user_id and u.active and u.role='technician'
      and u.technician_id=job.technician_id and p.active and p.verification_status<>'pending') then return null; end if;
  if job.source='private' then
    select to_jsonb(v) into appointment from public.partner_private_visits v where v.partner_id=job.partner_id and v.id=job.appointment_id;
  else
    select to_jsonb(a) into appointment from public.partner_appointments a join public.diagnostics d on d.id=a.diagnostic_id
      where a.partner_id=job.partner_id and a.diagnostic_id=job.appointment_id and d.assigned_partner_id=job.partner_id and d.archived_at is null;
  end if;
  if job.kind<>'cancelled' and (appointment is null or (appointment->>'technician_id')::uuid is distinct from job.technician_id
    or (appointment->>'starts_at')::timestamptz is distinct from job.starts_at or (appointment->>'ends_at')::timestamptz is distinct from job.ends_at) then return null; end if;
  if job.kind='cancelled' and (appointment->>'technician_id')::uuid=job.technician_id and appointment->>'starts_at' is not null then return null; end if;
  select jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth))) into devices
    from private.technician_push_subscriptions s where s.user_id=job.user_id and coalesce((public.private_session_status(s.user_id,s.session_id)->>'active')::boolean,false);
  if devices is null then return null; end if;
  return jsonb_build_object('kind',job.kind,'source',job.source,'appointmentId',job.appointment_id,'subscriptions',devices);
end;
$$;
create function public.finish_technician_push_job(p_id uuid,p_state text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if p_state not in ('sent','pending','cancelled','failed') then raise exception 'INVALID_PUSH_STATE'; end if;
  update private.technician_push_jobs set state=case when p_state='pending' and attempts>=3 then 'failed' else p_state end,
    locked_until=case when p_state='pending' then now()+interval '1 minute' else null end
    where id=p_id and state='processing';
end;
$$;
revoke all on function private.queue_technician_push(),public.save_technician_push_subscription(uuid,uuid,text,text,text),
 public.remove_technician_push_subscription(uuid,text),public.technician_push_subscription_active(uuid,uuid,text),public.claim_technician_push_jobs(uuid),public.technician_push_delivery(uuid),public.finish_technician_push_job(uuid,text) from public,anon,authenticated;
grant execute on function private.queue_technician_push(),public.save_technician_push_subscription(uuid,uuid,text,text,text),
 public.remove_technician_push_subscription(uuid,text),public.technician_push_subscription_active(uuid,uuid,text),public.claim_technician_push_jobs(uuid),public.technician_push_delivery(uuid),public.finish_technician_push_job(uuid,text) to service_role;
commit;
