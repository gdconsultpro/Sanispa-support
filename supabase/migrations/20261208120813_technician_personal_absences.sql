begin;
-- Derive the line from live membership; never accept a browser-chosen technician.
create function public.set_partner_personal_absence(p_partner uuid,p_actor uuid,p_id uuid,
  p_start timestamptz,p_end timestamptz,p_label text,p_remove boolean default false)
returns void language plpgsql security invoker set search_path='' as $$
declare line uuid;
begin
  perform private.require_field_member(p_partner,p_actor);
  select technician_id into line from public.partner_users
    where partner_id=p_partner and user_id=p_actor and active and role='technician' for share;
  if line is null then raise exception 'TECHNICIAN_ACCOUNT_REQUIRED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_partner::text||':'||line::text,0));
  if p_id is null or p_remove is null then raise exception 'INVALID_ABSENCE'; end if;
  if p_remove then
    delete from public.partner_technician_absences where partner_id=p_partner and technician_id=line and id=p_id;
    return;
  end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_start>=p_end or length(coalesce(p_label,''))>100 then raise exception 'INVALID_ABSENCE'; end if;
  if exists(select 1 from private.partner_technician_bookings(p_partner,line,p_start,p_end)) then
    raise exception 'ABSENCE_OVERLAPS_APPOINTMENT';
  end if;
  insert into public.partner_technician_absences(partner_id,technician_id,id,starts_at,ends_at,label)
    values(p_partner,line,p_id,p_start,p_end,btrim(coalesce(p_label,'')))
    on conflict(partner_id,technician_id,id) do update set starts_at=excluded.starts_at,ends_at=excluded.ends_at,label=excluded.label;
end;
$$;
revoke all on function public.set_partner_personal_absence(uuid,uuid,uuid,timestamptz,timestamptz,text,boolean) from public,anon,authenticated;
grant execute on function public.set_partner_personal_absence(uuid,uuid,uuid,timestamptz,timestamptz,text,boolean) to service_role;
commit;
