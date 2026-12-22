create or replace function public.notify_autonomous_service_event()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_period_id uuid;
  v_pole_id uuid;
  v_target uuid;
  v_link text;
  v_service_name text;
  v_period_title text;
  v_starts_on date;
  v_ends_on date;
  v_period_text text;
begin
  if tg_table_name = 'autonomous_service_assignments' and new.user_id is null then
    return new;
  end if;
  if tg_table_name = 'autonomous_service_assignments' then
    v_period_id := new.period_id;
    v_link := '/services-autonomes?periodId=' || v_period_id::text;
    select m.pole_id, m.name, p.title, p.starts_on, p.ends_on
      into v_pole_id, v_service_name, v_period_title, v_starts_on, v_ends_on
    from public.autonomous_service_periods p
    join public.autonomous_service_models m on m.id = p.model_id
    where p.id = v_period_id;

    v_period_text :=
      'du ' ||
      case when extract(day from v_starts_on) = 1 then '1er ' else extract(day from v_starts_on)::int::text || ' ' end ||
      (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from v_starts_on)::int] ||
      ' ' || extract(year from v_starts_on)::int::text ||
      ' au ' ||
      case when extract(day from v_ends_on) = 1 then '1er ' else extract(day from v_ends_on)::int::text || ' ' end ||
      (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from v_ends_on)::int] ||
      ' ' || extract(year from v_ends_on)::int::text;

    if tg_op = 'INSERT' and new.status = 'confirmed' then
      insert into public.notifications(user_id,type,title,body,link,read,created_at,entity_type,entity_id)
      values(
        new.user_id,
        'autonomous_service_assignment',
        'Affectation — « ' || coalesce(v_service_name, 'Service autonome') || ' »',
        'Vous avez été affecté(e) au service « ' || coalesce(v_service_name, 'Service autonome') ||
          ' » sur la période « ' || coalesce(v_period_title, 'Période') || ' », ' || coalesce(v_period_text, '') || '.',
        v_link,false,now(),'autonomous_service_period',v_period_id::text
      );
    elsif tg_op = 'UPDATE' and old.status = 'confirmed' and new.status = 'withdrawn' then
      for v_target in
        select distinct ur.user_id
        from public.user_roles ur
        join public.role_permissions rp on rp.role = ur.role
        where ur.active = true and rp.permission = 'service_autonome_gerer'
          and (public.is_admin(ur.user_id) or public.scope_allows_pole(ur.user_id,'service_autonome','gerer',v_pole_id))
      loop
        insert into public.notifications(user_id,type,title,body,link,read,created_at,entity_type,entity_id)
        values(v_target,'autonomous_service_replacement','Désistement — remplacement nécessaire',
          'Un équipier s’est désisté du service « ' || coalesce(v_service_name, 'Service autonome') ||
          ' » sur la période « ' || coalesce(v_period_title, 'Période') || ' », ' || coalesce(v_period_text, '') || '.',
          v_link,false,now(),'autonomous_service_period',v_period_id::text);
      end loop;
    end if;
  elsif tg_table_name = 'autonomous_service_replacements' and tg_op = 'UPDATE' and new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    v_period_id := (select period_id from public.autonomous_service_assignments where id = new.assignment_id);
    v_link := '/services-autonomes?periodId=' || v_period_id::text;
    select m.name, p.title, p.starts_on, p.ends_on
      into v_service_name, v_period_title, v_starts_on, v_ends_on
    from public.autonomous_service_periods p
    join public.autonomous_service_models m on m.id = p.model_id
    where p.id = v_period_id;
    v_period_text :=
      'du ' ||
      case when extract(day from v_starts_on) = 1 then '1er ' else extract(day from v_starts_on)::int::text || ' ' end ||
      (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from v_starts_on)::int] ||
      ' ' || extract(year from v_starts_on)::int::text ||
      ' au ' ||
      case when extract(day from v_ends_on) = 1 then '1er ' else extract(day from v_ends_on)::int::text || ' ' end ||
      (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from v_ends_on)::int] ||
      ' ' || extract(year from v_ends_on)::int::text;
    insert into public.notifications(user_id,type,title,body,link,read,created_at,entity_type,entity_id)
    values(new.replacement_user_id,
      'autonomous_service_replacement_confirmed',
      'Remplacement confirmé — « ' || coalesce(v_service_name, 'Service autonome') || ' »',
      'Vous avez été affecté(e) au service « ' || coalesce(v_service_name, 'Service autonome') ||
        ' » sur la période « ' || coalesce(v_period_title, 'Période') || ' », ' || coalesce(v_period_text, '') || '.',
      v_link,false,now(),'autonomous_service_period',v_period_id::text);
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$function$;

create or replace function public.log_autonomous_service_assignment_change()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_action text;
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op = 'INSERT' then
    v_action := 'person_added';
    v_before := null;
    v_after := jsonb_build_object('user_id', new.user_id, 'member_id', new.member_id, 'status', new.status);
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    v_action := case when new.status = 'withdrawn' then 'person_removed' else 'assignment_updated' end;
    v_before := jsonb_build_object('user_id', old.user_id, 'member_id', old.member_id, 'status', old.status);
    v_after := jsonb_build_object('user_id', new.user_id, 'member_id', new.member_id, 'status', new.status);
  else
    return new;
  end if;

  insert into public.autonomous_service_change_log(period_id, slot_id, assignment_id, actor_id, action, before_data, after_data)
  values (new.period_id, new.slot_id, new.id, auth.uid(), v_action, v_before, v_after);
  return new;
end;
$function$;
