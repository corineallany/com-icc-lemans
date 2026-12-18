DO $fix$
DECLARE v_def text; v_marker text;
BEGIN
 SELECT pg_get_functiondef('icc_private.notification_maintenance()'::regprocedure) INTO v_def;
 v_marker := ' -- Recover requests lost after commit and retry temporary failures, never successful devices.';
 IF position(v_marker in v_def)=0 THEN RAISE EXCEPTION 'Recovery marker missing'; END IF;
 v_def := replace(v_def, v_marker, $block$
 IF extract(hour FROM stamp AT TIME ZONE 'Europe/Paris') BETWEEN 9 AND 20 THEN
  FOR r IN SELECT * FROM public.tasks WHERE due_date=today AND status<>'done' LOOP
   members:=ARRAY[r.assignee_member_id]||icc_private.managers(r.pole_id);
   PERFORM icc_private.emit(members,'tache','Tâche à échéance','Une tâche arrive à échéance aujourd’hui.','/taches','task',r.id::text,'task-due:'||r.id||':'||today);
  END LOOP;
  FOR r IN SELECT o.* FROM public.evaluation_objectives o JOIN public.evaluations e ON e.id=o.evaluation_id WHERE e.status='validated' AND o.due_date=today AND o.status<>'done' LOOP
   PERFORM icc_private.emit(ARRAY[r.subject_member_id,r.coach_member_id],'objectif_evaluation','Objectif à échéance','Consultez votre objectif.','/evaluations','objective',r.id::text,'objective-due:'||r.id||':'||today);
  END LOOP;
  FOR r IN SELECT id,title FROM public.programs WHERE NOT deleted AND NOT archived AND status NOT IN ('cancelled','postponed') AND coalesce(end_date,start_date)=today-1 LOOP
   PERFORM icc_private.emit(icc_private.program_members(r.id),'debrief_contribution','Votre retour de service est attendu',r.title,'/post-service','program',r.id,'debrief-due:'||r.id);
   IF NOT EXISTS(SELECT 1 FROM public.program_debriefs WHERE program_id=r.id) THEN PERFORM icc_private.emit(icc_private.managers(),'post_service','Post-service à compléter',r.title,'/post-service','program',r.id,'post-service-due:'||r.id); END IF;
  END LOOP;
  FOR r IN SELECT id,full_name FROM public.members WHERE NOT deleted AND status='active' AND NOT coalesce(birthday_hidden,false) AND birthday_day=extract(day FROM today) AND birthday_month=extract(month FROM today) LOOP
   SELECT array_agg(id) INTO members FROM public.members WHERE NOT deleted AND status='active' AND id<>r.id;
   PERFORM icc_private.emit(members,'anniversaire','Anniversaire',r.full_name||' fête son anniversaire aujourd’hui.','/trombinoscope','member',r.id,'birthday:'||r.id||':'||today);
  END LOOP;
 END IF;
$block$ || v_marker);
 EXECUTE v_def;
END
$fix$;
