begin;
create or replace function public.complete_moving_media_upload(p_id uuid,p_user uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare media public.moving_media_uploads%rowtype; draft public.diagnostic_drafts%rowtype;
begin
 select * into media from public.moving_media_uploads where id=p_id and user_id=p_user;
 if not found then raise exception 'MEDIA_NOT_FOUND';end if;
 select * into draft from public.diagnostic_drafts where id=media.draft_id and user_id=p_user for update;
 if not found or coalesce(draft.payload->>'problemType','') not in ('demenagement','installation') then raise exception 'DRAFT_NOT_FOUND';end if;
 select * into media from public.moving_media_uploads where id=p_id and user_id=p_user for update;
 if not found then raise exception 'MEDIA_NOT_FOUND';end if;
 if media.document_id is not null then return media.document_id;end if;
 insert into public.client_documents(id,user_id,draft_id,diagnostic_id,document_type,file_name,mime_type,file_size,storage_bucket,storage_path)
 values(media.id,p_user,draft.id,case when draft.submitted_at is not null then draft.id else null end,case when draft.payload->>'problemType'='installation' then 'Installation — vidéo des accès' else 'Déménagement — vidéo de faisabilité' end,media.file_name,media.mime_type,media.file_size,'moving-videos',media.storage_path);
 update public.moving_media_uploads set document_id=media.id where id=media.id;
 return media.id;
end $$;
revoke all on function public.complete_moving_media_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_moving_media_upload(uuid,uuid) to service_role;

commit;
