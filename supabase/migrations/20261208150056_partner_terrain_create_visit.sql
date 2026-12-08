-- A field worker may add work to their live line, without opening the office APIs.
create function public.create_partner_terrain_visit(
  p_partner uuid,p_actor uuid,p_visit jsonb,p_client_id uuid,p_contact jsonb
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  membership public.partner_users;
  visit record;
  assigned uuid;
  existing public.partner_private_visits;
  contact public.partner_private_clients;
begin
  select u.* into membership from public.partner_users u join public.partners p on p.id=u.partner_id
    where u.partner_id=p_partner and u.user_id=p_actor and u.active and p.active and p.verification_status<>'pending'
    for share of u,p;
  if not found then raise exception 'FIELD_ACCESS_REQUIRED'; end if;
  select * into visit from jsonb_to_record(p_visit) as item(id uuid,title text,description text,
    service_category text,starts_at timestamptz,ends_at timestamptz,technician_id uuid);
  if visit.id is null or coalesce(length(btrim(visit.title)),0) not between 1 and 140
    or coalesce(length(visit.description),0)>2500 or visit.service_category not in ('sav','installation') or visit.service_category is null
    or visit.starts_at is null or visit.ends_at is null or not isfinite(visit.starts_at) or not isfinite(visit.ends_at)
    or visit.ends_at<visit.starts_at+interval '1 minute' or visit.ends_at>visit.starts_at+interval '12 hours'
    then raise exception 'INVALID_FIELD_VISIT'; end if;
  if membership.role='owner' then assigned:=visit.technician_id;
  else
    assigned:=membership.technician_id;
    if assigned is null then raise exception 'TECHNICIAN_ACCOUNT_REQUIRED'; end if;
    if visit.technician_id is not null and visit.technician_id<>assigned then raise exception 'FIELD_ASSIGNMENT_REQUIRED'; end if;
  end if;
  perform 1 from public.partner_planning_technicians where partner_id=p_partner and id=assigned and active for share;
  if not found then raise exception 'TECHNICIAN_ACCOUNT_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_partner::text||visit.id::text,81208));
  select * into existing from public.partner_private_visits where partner_id=p_partner and id=visit.id for update;
  if found then
    if membership.role<>'owner' and existing.technician_id is distinct from assigned then raise exception 'FIELD_NOT_FOUND'; end if;
    return existing.id;
  end if;
  p_visit:=jsonb_build_object('id',visit.id,'title',btrim(visit.title),'description',coalesce(visit.description,''),
    'service_category',visit.service_category,'starts_at',visit.starts_at,'ends_at',visit.ends_at,'technician_id',assigned);
  if p_client_id is not null then
    select * into contact from public.partner_private_clients c where c.partner_id=p_partner and c.id=p_client_id and c.deleted_at is null for update;
    if not found then raise exception 'CLIENT_NOT_FOUND'; end if;
    if membership.role<>'owner' and not exists(select 1 from public.partner_private_visits v
      where v.partner_id=p_partner and v.client_id=p_client_id and v.technician_id=assigned) then raise exception 'CLIENT_NOT_FOUND'; end if;
    perform public.create_partner_visit_for_client(p_partner,p_actor,p_visit||jsonb_build_object('client_id',p_client_id),null);
  else
    if p_contact is null or nullif(btrim(p_contact->>'name'),'') is null
      or nullif(btrim(p_contact->>'street'),'') is null or coalesce(p_contact->>'postal_code','') !~ '^[0-9]{5}$'
      or nullif(btrim(p_contact->>'city'),'') is null then raise exception 'CLIENT_ADDRESS_REQUIRED'; end if;
    -- Serialize matching contacts, even when two devices submit different visit IDs.
    perform pg_advisory_xact_lock(hashtextextended(p_partner::text||lower(btrim(p_contact->>'name'))||lower(btrim(p_contact->>'street'))||btrim(p_contact->>'postal_code'),81210));
    select * into contact from public.partner_private_clients c where c.partner_id=p_partner and c.deleted_at is null
      and lower(btrim(c.name))=lower(btrim(p_contact->>'name')) and lower(btrim(c.street))=lower(btrim(p_contact->>'street'))
      and c.postal_code=btrim(p_contact->>'postal_code') order by c.id limit 1 for update;
    if found then
      if membership.role<>'owner' and not exists(select 1 from public.partner_private_visits v where v.partner_id=p_partner and v.client_id=contact.id and v.technician_id=assigned)
        then raise exception 'CLIENT_ALREADY_EXISTS'; end if;
      perform public.create_partner_visit_for_client(p_partner,p_actor,p_visit||jsonb_build_object('client_id',contact.id),null);
    else
      perform public.create_partner_visit_with_contact(p_partner,p_actor,p_contact,p_visit);
    end if;
  end if;
  return visit.id;
end;
$$;
revoke all on function public.create_partner_terrain_visit(uuid,uuid,jsonb,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.create_partner_terrain_visit(uuid,uuid,jsonb,uuid,jsonb) to service_role;
