begin;

alter table public.diagnostics drop constraint diagnostics_choice_check;
alter table public.diagnostics add constraint diagnostics_choice_check
  check (choice in ('intervention', 'devis', 'remote', 'callback'));

create table private.guest_declarations (
  diagnostic_id uuid primary key references public.diagnostics(id) on delete cascade,
  receipt_hash text not null check (receipt_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);
alter table private.guest_declarations enable row level security;
revoke all on private.guest_declarations from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on private.guest_declarations to service_role;
grant select on public.client_profiles to service_role;
grant select, insert on public.customers, public.diagnostics, public.diagnostic_answers,
  public.diagnostic_photos, public.notification_jobs to service_role;

create function public.submit_guest_declaration(
  p_id uuid, p_receipt_hash text, p_payload jsonb, p_department text,
  p_answers jsonb, p_photos jsonb, p_jobs jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare existing private.guest_declarations; customer uuid; item jsonb; result jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 0));
  select * into existing from private.guest_declarations where diagnostic_id=p_id;
  if existing.diagnostic_id is not null then
    if existing.receipt_hash is distinct from p_receipt_hash then raise exception 'GUEST_ACCESS_DENIED'; end if;
  else
    if p_receipt_hash is null or p_receipt_hash !~ '^[a-f0-9]{64}$'
      or p_payload->>'choice' not in ('intervention','callback')
      or p_payload->>'problemType' not in ('fuite','electrique','traitement-eau','pompe','chauffage','clavier-ecran','filtration','bruit-anormal','autre')
      or nullif(btrim(p_payload->>'name'),'') is null
      or nullif(btrim(p_payload->>'phone'),'') is null
      or p_payload->>'postalCode' !~ '^[0-9]{5}$'
      or nullif(btrim(p_payload->>'city'),'') is null
      or coalesce(octet_length(p_payload::text),0)>2400000 then raise exception 'INVALID_GUEST_DECLARATION'; end if;
    insert into public.customers(name,phone,email,address,spa_brand,spa_model,spa_year,installation_type,power_supply)
      values(p_payload->>'name',p_payload->>'phone',coalesce(p_payload->>'email',''),
      concat_ws(' - ',nullif(p_payload->>'address',''),p_payload->>'postalCode',p_payload->>'city'),
      coalesce(nullif(p_payload->>'spaBrand',''),'Non renseignée'),p_payload->>'spaModel',
      coalesce(nullif(p_payload->>'spaYear',''),'Non renseignée'),p_payload->>'installationType',
      case when p_payload->'answers'->>'power_supply_known' in ('230V','400V') then p_payload->'answers'->>'power_supply_known'
        else coalesce(nullif(p_payload->>'powerSupply',''),'je ne sais pas') end) returning id into customer;
    insert into public.diagnostics(id,customer_id,user_id,problem_type,request_type,department,matched_partner_ids,status,choice,customer_email_status)
      values(p_id,customer,null,p_payload->>'problemType','TECHNICAL_REQUEST',p_department,'{}','AVAILABLE',p_payload->>'choice',
        case when nullif(p_payload->>'email','') is null then 'not_requested' else 'pending' end);
    insert into private.guest_declarations(diagnostic_id,receipt_hash) values(p_id,p_receipt_hash);
    for item in select value from jsonb_array_elements(p_answers) loop
      insert into public.diagnostic_answers(diagnostic_id,question_key,question_label,answer)
        values(p_id,item->>'question_key',item->>'question_label',item->>'answer');
    end loop;
    for item in select value from jsonb_array_elements(p_photos) loop
      insert into public.diagnostic_photos(diagnostic_id,photo_type,storage_path,public_url)
        values(p_id,item->>'photo_type',item->>'storage_path',null);
    end loop;
    for item in select value from jsonb_array_elements(p_jobs) loop
      if item->>'kind'='admin' or (item->>'kind'='customer' and nullif(p_payload->>'email','') is not null) then
        insert into public.notification_jobs(key,kind,payload) values(item->>'key',item->>'kind',item->'payload') on conflict(key) do nothing;
      end if;
    end loop;
  end if;
  select jsonb_build_object('diagnosticId',id,'reference',public_reference,'choice',choice) into result from public.diagnostics where id=p_id;
  return result;
end;
$$;

create function public.guest_declaration_receipt(p_id uuid,p_receipt_hash text)
returns jsonb language sql security invoker set search_path='' as $$
  select jsonb_build_object('diagnosticId',d.id,'reference',d.public_reference,'choice',d.choice)
  from private.guest_declarations g join public.diagnostics d on d.id=g.diagnostic_id
  where g.diagnostic_id=p_id and g.receipt_hash=p_receipt_hash;
$$;

create function public.claim_guest_declaration(p_id uuid,p_receipt_hash text,p_user uuid,p_email text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare owner_email text; dossier public.diagnostics; contact_email text;
begin
  perform 1 from private.guest_declarations where diagnostic_id=p_id and receipt_hash=p_receipt_hash for share;
  if not found then return false; end if;
  -- Identity and confirmation are verified by the authenticated server route.
  owner_email := lower(nullif(btrim(p_email),''));
  if owner_email is null then return false; end if;
  select * into dossier from public.diagnostics where id=p_id for update;
  select lower(nullif(btrim(email),'')) into contact_email from public.customers where id=dossier.customer_id;
  if contact_email is distinct from owner_email or (dossier.user_id is not null and dossier.user_id<>p_user) then return false; end if;
  update public.diagnostics set user_id=p_user where id=p_id and user_id is null;
  return true;
end;
$$;
revoke all on function public.submit_guest_declaration(uuid,text,jsonb,text,jsonb,jsonb,jsonb),
  public.guest_declaration_receipt(uuid,text), public.claim_guest_declaration(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.submit_guest_declaration(uuid,text,jsonb,text,jsonb,jsonb,jsonb),
  public.guest_declaration_receipt(uuid,text), public.claim_guest_declaration(uuid,text,uuid,text) to service_role;
commit;
