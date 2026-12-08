-- Append-only corrections leave submitted reports and signatures untouched.
create table public.partner_report_reviews(
 id uuid primary key,partner_id uuid not null references public.partners(id),report_id uuid not null,
 actor_id uuid not null references auth.users(id),actor_label text not null,created_at timestamptz not null default clock_timestamp(),
 revision integer not null check(revision>0),content jsonb,comment text not null default '',
 visibility text not null check(visibility in ('internal','customer')),reason text not null,
 unique(partner_id,report_id,revision)
);
alter table public.partner_report_reviews enable row level security;
revoke all on public.partner_report_reviews from public,anon,authenticated;
grant select,insert on public.partner_report_reviews to service_role;
create function public.review_partner_field_report(p_partner uuid,p_actor uuid,p_source text,p_visit uuid,p_report uuid,
 p_operation uuid,p_expected integer,p_content jsonb,p_comment text,p_visibility text,p_reason text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare membership public.partner_users; latest integer;company text;
begin
 select u.* into membership from public.partner_users u join public.partners p on p.id=u.partner_id
 where u.partner_id=p_partner and u.user_id=p_actor and u.role='owner' and u.active and p.active for share of u,p;
 if membership.user_id is null then raise exception 'REPORT_REVIEW_OWNER_REQUIRED';end if;
 select company_name into company from public.partners where id=p_partner;
 if p_source='private' then
   perform 1 from public.partner_field_sessions s join public.partner_private_visits v on v.partner_id=s.partner_id and v.id=s.private_visit_id
    where s.partner_id=p_partner and v.id=p_visit and s.report_id=p_report and s.submitted_at is not null for share of s,v;
 elsif p_source='sanispa' then
   perform 1 from public.intervention_reports r join public.diagnostics d on d.id=r.diagnostic_id
    where r.partner_id=p_partner and d.assigned_partner_id=p_partner and d.id=p_visit and r.id=p_report and d.archived_at is null for share of r,d;
 else raise exception 'FIELD_REPORT_NOT_FOUND';end if;
 if not found then raise exception 'FIELD_REPORT_NOT_FOUND';end if;
 if p_visibility is null or p_visibility not in ('internal','customer') or nullif(btrim(p_reason),'') is null or length(p_reason)>500
   or length(coalesce(p_comment,''))>3000 or (p_content is null and nullif(btrim(p_comment),'') is null)
   or (p_content is not null and (jsonb_typeof(p_content)<>'object' or octet_length(p_content::text)>50000)) then raise exception 'INVALID_REPORT_REVIEW';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_partner::text||p_report::text,81211));
 if exists(select 1 from public.partner_report_reviews where id=p_operation and partner_id=p_partner and report_id=p_report and actor_id=p_actor) then return p_operation;end if;
 select coalesce(max(revision),0) into latest from public.partner_report_reviews where partner_id=p_partner and report_id=p_report;
 if latest is distinct from p_expected then raise exception 'REPORT_REVIEW_CHANGED';end if;
 insert into public.partner_report_reviews(id,partner_id,report_id,actor_id,actor_label,revision,content,comment,visibility,reason)
 values(p_operation,p_partner,p_report,p_actor,company||' · responsable',latest+1,p_content,coalesce(btrim(p_comment),''),p_visibility,btrim(p_reason));
 return p_operation;
end;$$;
revoke all on function public.review_partner_field_report(uuid,uuid,text,uuid,uuid,uuid,integer,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.review_partner_field_report(uuid,uuid,text,uuid,uuid,uuid,integer,jsonb,text,text,text) to service_role;
