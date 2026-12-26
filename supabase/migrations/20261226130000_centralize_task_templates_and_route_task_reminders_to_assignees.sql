-- Centralize the existing program checklists into the shared task-template library.
insert into public.task_template_models (id, name, description, tasks, poles, version, created_at, updated_at)
select
  'ttm_legacy_' || md5(pm.id),
  pm.name || ' — checklist',
  coalesce(pm.description, 'Checklist issue du modèle de programme existant.'),
  case
    when jsonb_typeof(pm.task_templates) = 'array' and jsonb_array_length(pm.task_templates) > 0 then pm.task_templates
    else coalesce((
      select jsonb_agg(jsonb_build_object('title', item, 'pole_id', null, 'priority', 'normale', 'due_offset_days', null) order by ord)
      from jsonb_array_elements_text(coalesce(pm.checklist, '[]'::jsonb)) with ordinality as x(item, ord)
    ), '[]'::jsonb)
  end,
  coalesce(pm.poles, '[]'::jsonb),
  greatest(coalesce(pm.version, 1), 1),
  now(),
  now()
from public.program_models pm
where not coalesce(pm.deleted, false)
  and (
    (jsonb_typeof(pm.task_templates) = 'array' and jsonb_array_length(pm.task_templates) > 0)
    or (jsonb_typeof(pm.checklist) = 'array' and jsonb_array_length(pm.checklist) > 0)
  )
on conflict (id) do update set tasks = excluded.tasks, poles = excluded.poles, updated_at = now();

insert into public.task_template_model_program_links (task_template_model_id, program_model_id)
select 'ttm_legacy_' || md5(pm.id), pm.id
from public.program_models pm
where not coalesce(pm.deleted, false)
  and (
    (jsonb_typeof(pm.task_templates) = 'array' and jsonb_array_length(pm.task_templates) > 0)
    or (jsonb_typeof(pm.checklist) = 'array' and jsonb_array_length(pm.checklist) > 0)
  )
on conflict do nothing;

-- Task assignment/change notifications go only to the assigned member.
do $migration$
declare v_def text;
begin
  select pg_get_functiondef('icc_private.event_notification()'::regprocedure) into v_def;
  v_def := replace(
    v_def,
    'IF nullif(j->>''assignee_member_id'','''') IS NOT NULL THEN members:=ARRAY[j->>''assignee_member_id'']||icc_private.managers(pole); ELSIF pole IS NOT NULL THEN members:=icc_private.managers(pole); ELSE members:=icc_private.managers(); END IF;',
    'IF nullif(j->>''assignee_member_id'','''') IS NOT NULL THEN members:=ARRAY[j->>''assignee_member_id'']; ELSE members:=''{}''; END IF;'
  );
  if v_def not like '%members:=ARRAY[j->>''assignee_member_id'']; ELSE members:=''{}''; END IF;%' then
    raise exception 'Could not safely update task notification recipients.';
  end if;
  execute v_def;
end
$migration$;

-- Task reminders use the central reminder delay/time and target only the assignee.
do $migration$
declare v_def text; v_old text;
begin
  select pg_get_functiondef('icc_private.notification_maintenance()'::regprocedure) into v_def;
  v_old := '  FOR r IN SELECT * FROM public.tasks WHERE due_date=today AND status<>''done'' LOOP
   members:=ARRAY[r.assignee_member_id]||icc_private.managers(r.pole_id);
   PERFORM icc_private.emit(members,''tache'',''Tâche à échéance'',''Une tâche arrive à échéance aujourd’hui.'',''/taches'',''task'',r.id::text,''task-due:''||r.id||'':''||today);
  END LOOP;';
  if position(v_old in v_def) = 0 then raise exception 'Could not locate the existing task reminder block.'; end if;
  v_def := replace(v_def, v_old, '');
  v_def := replace(
    v_def,
    ' IF extract(hour FROM stamp AT TIME ZONE ''Europe/Paris'') BETWEEN 9 AND 20 THEN',
    ' FOR r IN
   SELECT t.*, coalesce(es.send_time,time ''21:00'') reminder_send_time,
          coalesce(es.reminder_days_before,1) reminder_days_before
   FROM public.tasks t
   LEFT JOIN public.notification_event_settings es ON es.event_type=''tache''
   WHERE t.assignee_member_id IS NOT NULL
     AND t.due_date BETWEEN today AND today+30
     AND t.status<>''done''
  LOOP
   IF ((r.due_date - r.reminder_days_before + r.reminder_send_time) AT TIME ZONE ''Europe/Paris'')
      BETWEEN stamp - interval ''3 minutes'' AND stamp + interval ''3 minutes'' THEN
    PERFORM icc_private.emit(ARRAY[r.assignee_member_id],''tache'',''Rappel de tâche'',
      ''La tâche « ''||r.title||'' » arrive à échéance le ''||to_char(r.due_date,''DD/MM/YYYY'')||''.'',
      ''/taches?taskId=''||r.id::text,''task'',r.id::text,
      ''task-due:''||r.id::text||'':''||r.due_date::text||'':''||r.reminder_days_before::text);
   END IF;
  END LOOP;
 IF extract(hour FROM stamp AT TIME ZONE ''Europe/Paris'') BETWEEN 9 AND 20 THEN'
  );
  if v_def not like '%Rappel de tâche%' then raise exception 'Could not install the new scheduled task reminder.'; end if;
  execute v_def;
end
$migration$;
