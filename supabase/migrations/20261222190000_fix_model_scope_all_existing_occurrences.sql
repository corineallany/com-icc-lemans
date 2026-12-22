create or replace function public.propagate_program_model_changes(
  p_model_id text, p_old jsonb, p_new jsonb, p_scope text, p_from_date date default null
) returns integer
language plpgsql
set search_path = ''
as $$
declare r record; changed integer := 0;
begin
  if auth.uid() is null then raise exception 'Reconnectez-vous pour continuer.'; end if;
  if p_scope not in ('future','past','from_date','model_only') then raise exception 'Portée invalide.'; end if;
  if p_scope = 'from_date' and p_from_date is null then raise exception 'Choisissez une date de début.'; end if;
  if not public.can_manage_program_model(coalesce(p_new->'poles','[]'::jsonb)) then raise exception 'Vous ne pouvez pas gérer ce modèle.'; end if;
  if p_scope = 'model_only' then return 0; end if;
  for r in
    select p.* from public.programs p
    where (
      p.id in (select id from public.programs where creation_key like 'model:' || p_model_id || ':%')
      or p.recurrence_rule->>'source_program_id' in
        (select id from public.programs where creation_key like 'model:' || p_model_id || ':%')
    )
    and coalesce(p.deleted,false) = false
    and coalesce(p.archived,false) = false
    and (
      (p_scope = 'future' and p.start_date >= current_date)
      or p_scope = 'past'
      or (p_scope = 'from_date' and p.start_date >= p_from_date and p.start_date < current_date)
    )
  loop
    if not public.scope_allows_program(auth.uid(),'programmes','modifier',r.id) then continue; end if;
    update public.programs p set
      title = case when p.title is not distinct from p_old->>'name' then p_new->>'name' else p.title end,
      description = case when p.description is not distinct from nullif(p_old->>'description','') then nullif(p_new->>'description','') else p.description end,
      program_type = case when p.program_type is not distinct from nullif(p_old->>'program_type','') then nullif(p_new->>'program_type','') else p.program_type end,
      format = case when p.format is not distinct from nullif(p_old->>'format','') then nullif(p_new->>'format','') else p.format end,
      audience = case when p.audience is not distinct from nullif(p_old->>'audience','') then nullif(p_new->>'audience','') else p.audience end,
      general_note = case when p.general_note is not distinct from nullif(p_old->>'tasks','') then nullif(p_new->>'tasks','') else p.general_note end,
      start_time = case when p.start_time is not distinct from nullif(p_old#>>'{schedule,start_time}','') then nullif(p_new#>>'{schedule,start_time}','') else p.start_time end,
      end_time = case when p.end_time is not distinct from nullif(p_old#>>'{schedule,end_time}','') then nullif(p_new#>>'{schedule,end_time}','') else p.end_time end,
      notification_rules = case when p.notification_rules is not distinct from p_old->'notification_rules' then p_new->'notification_rules' else p.notification_rules end,
      updated_at = now()
    where p.id = r.id;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;
revoke all on function public.propagate_program_model_changes(text,jsonb,jsonb,text,date) from public;
grant execute on function public.propagate_program_model_changes(text,jsonb,jsonb,text,date) to authenticated;
