begin;
create function public.decline_partner_technician_appointment(p_partner uuid,p_actor uuid,p_source text,p_id uuid,p_expected timestamptz,p_reason text,p_note text)
returns void language plpgsql security invoker set search_path='' as $$
declare line uuid; visit public.partner_private_visits; previous jsonb;
begin
  perform private.require_field_member(p_partner,p_actor);
  select technician_id into line from public.partner_users where partner_id=p_partner and user_id=p_actor and active and role='technician' for share;
  if line is null then raise exception 'FIELD_NOT_FOUND'; end if;
  if p_source='private' then
    select * into visit from public.partner_private_visits where partner_id=p_partner and id=p_id for update;
    if not found then raise exception 'FIELD_NOT_FOUND'; end if;
    previous:=visit.unplanned_appointments->-1;
    if visit.starts_at is null and visit.technician_id is null and previous->>'declined'='true'
      and previous->>'actor_id'=p_actor::text and (previous->>'appointment_version')::timestamptz=p_expected then return; end if;
  elsif p_source='sanispa' then
    if exists(select 1 from public.diagnostic_activity where diagnostic_id=p_id and event_type='appointment_cancelled'
      and metadata->>'declined'='true' and metadata->>'actor_id'=p_actor::text
      and (metadata->>'appointment_version')::timestamptz=p_expected)
      and not exists(select 1 from public.partner_appointments where diagnostic_id=p_id) then return; end if;
  end if;
  perform public.unplan_partner_technician_appointment(p_partner,p_actor,p_source,p_id,p_expected,coalesce(p_reason,'other'),p_note);
  if p_source='private' then
    update public.partner_private_visits set technician_id=null,updated_at=clock_timestamp(),
      unplanned_appointments=(unplanned_appointments-(jsonb_array_length(unplanned_appointments)-1))
        || jsonb_build_array((unplanned_appointments->-1)||jsonb_build_object('declined',true))
      where partner_id=p_partner and id=p_id;
  else
    update public.diagnostic_activity set metadata=metadata||jsonb_build_object('declined',true)
      where diagnostic_id=p_id and event_type='appointment_cancelled' and metadata->>'actor_id'=p_actor::text
        and (metadata->>'appointment_version')::timestamptz=p_expected;
  end if;
  -- The technician already sees the confirmation; no redundant self-notification.
  update private.technician_push_jobs set state='cancelled',locked_until=null
    where user_id=p_actor and source=p_source and appointment_id=p_id and kind='cancelled' and state='pending';
end;
$$;
grant update on public.diagnostic_activity to service_role;
revoke all on function public.decline_partner_technician_appointment(uuid,uuid,text,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.decline_partner_technician_appointment(uuid,uuid,text,uuid,timestamptz,text,text) to service_role;
commit;
