-- Central notification governance and autonomous-service reminder lifecycle.
CREATE OR REPLACE FUNCTION icc_private.is_notification_manager()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT EXISTS (
   SELECT 1 FROM public.app_settings s
   JOIN public.members m ON m.id=s.supervisor_member_id
   WHERE s.id='main' AND m.auth_user_id=(SELECT auth.uid()) AND NOT m.deleted AND m.status='active'
 ) OR EXISTS (
   SELECT 1 FROM public.user_roles ur
   WHERE ur.user_id=(SELECT auth.uid()) AND ur.active AND ur.role='admin_technique'
 );
$function$;
REVOKE ALL ON FUNCTION icc_private.is_notification_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION icc_private.is_notification_manager() TO authenticated;
GRANT USAGE ON SCHEMA icc_private TO authenticated;
ALTER TABLE public.autonomous_service_slots ADD COLUMN IF NOT EXISTS deadline_at timestamptz;
UPDATE public.notification_preferences SET reminder_minutes_before=NULL WHERE reminder_minutes_before IS NOT NULL;
INSERT INTO public.notification_event_settings(event_type,label,enabled,in_app_enabled,push_enabled,title_template,body_template,offset_minutes)
VALUES
 ('autonomous_service_assignment','Affectation à un service autonome',true,true,true,'{titre}','{message}',NULL),
 ('autonomous_service_rappel','Rappel avant un service autonome',true,true,true,'Rappel · {titre}','{message}',1440),
 ('graphisme_programme','Graphisme : notification sur un programme',true,true,true,'{titre}','{message}',NULL),
 ('graphisme_deadline_rappel','Graphisme : rappel de deadline',true,true,true,'Deadline Graphisme proche · {titre}','{message}',1440)
ON CONFLICT(event_type) DO UPDATE SET label=EXCLUDED.label;
CREATE OR REPLACE FUNCTION icc_private.notify_autonomous_service_assignment()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_member_id text; v_service_name text; v_slot_label text; v_program_id text; v_period_id uuid; v_starts_at timestamptz;
BEGIN
 IF NEW.status<>'confirmed' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.status='confirmed' THEN RETURN NEW; END IF;
 SELECT m.id::text,mo.name,s.label,s.program_id,s.period_id,s.starts_at
 INTO v_member_id,v_service_name,v_slot_label,v_program_id,v_period_id,v_starts_at
 FROM public.autonomous_service_slots s
 JOIN public.autonomous_service_periods p ON p.id=s.period_id
 JOIN public.autonomous_service_models mo ON mo.id=p.model_id
 JOIN public.members m ON m.auth_user_id=NEW.user_id
 WHERE s.id=NEW.slot_id AND NOT m.deleted AND m.status='active'
 LIMIT 1;
 IF v_member_id IS NULL THEN RETURN NEW; END IF;
 IF lower(v_service_name)='graphisme' AND v_program_id IS NOT NULL THEN
  PERFORM icc_private.emit(ARRAY[v_member_id],'graphisme_programme','Nouvelle création Graphisme · '||v_slot_label,'Une création graphique est à préparer pour le programme « '||v_slot_label||' ». Ouvre la fiche du programme pour consulter les détails et les consignes.','/programme/'||v_program_id,'program',v_program_id,'graphisme-program:'||NEW.id::text);
 ELSE
  PERFORM icc_private.emit(ARRAY[v_member_id],'autonomous_service_assignment','Nouvelle affectation · '||v_service_name,'Tu es affecté(e) à « '||v_slot_label||' » le '||to_char(v_starts_at AT TIME ZONE 'Europe/Paris','DD/MM/YYYY HH24:MI')||'.','/services-autonomes?periodId='||v_period_id,'autonomous_service_slot',NEW.slot_id::text,'autonomous-assignment:'||NEW.id::text);
 END IF;
 RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS autonomous_service_assignment_notification ON public.autonomous_service_assignments;
CREATE TRIGGER autonomous_service_assignment_notification AFTER INSERT OR UPDATE OF status ON public.autonomous_service_assignments FOR EACH ROW EXECUTE FUNCTION icc_private.notify_autonomous_service_assignment();
CREATE OR REPLACE FUNCTION icc_private.notification_maintenance()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE r record; stamp timestamptz:=now(); today date:=(now() AT TIME ZONE 'Europe/Paris')::date; members text[];
BEGIN
 PERFORM icc_private.notify_planning_conflicts();
 -- Every actual date/slot is used; legacy icc_app_state is never read.
 FOR r IN
  SELECT DISTINCT p.id,p.title,am.member_id,d.service_date,
   coalesce(ms.start_time,ss.start_time,d.start_time,p.start_time) start_time,coalesce(ss.id::text,'day') slot_key,
   coalesce(es.offset_minutes,1440) reminder_minutes_before
  FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id
  JOIN public.program_assignment_members am ON am.assignment_id=a.id
  JOIN public.program_days d ON d.program_id=p.id
  LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id=am.id AND ms.program_day_id=d.id
  LEFT JOIN public.program_service_slots ss ON ss.id=ms.service_slot_id
  LEFT JOIN public.notification_event_settings es ON es.event_type='programme_rappel'
  WHERE NOT p.deleted AND NOT p.archived AND p.status NOT IN ('cancelled','postponed')
  AND d.service_date BETWEEN today AND today+7
  AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.program_member_responses x WHERE x.program_id=p.id AND x.member_id=am.member_id AND x.status='unavailable')
  UNION
  SELECT DISTINCT p.id,p.title,am.member_id,dd.service_date::date,p.start_time,'day',
   coalesce(es.offset_minutes,1440)
  FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id JOIN public.program_assignment_members am ON am.assignment_id=a.id
  LEFT JOIN public.notification_event_settings es ON es.event_type='programme_rappel'
  CROSS JOIN LATERAL generate_series(p.start_date,coalesce(p.end_date,p.start_date),interval '1 day') dd(service_date)
  WHERE NOT p.deleted AND NOT p.archived AND p.status NOT IN ('cancelled','postponed') AND dd.service_date::date BETWEEN today AND today+7
  AND NOT p.detailed_scheduling
  AND NOT EXISTS(SELECT 1 FROM public.program_member_responses x WHERE x.program_id=p.id AND x.member_id=am.member_id AND x.status='unavailable')
  AND NOT EXISTS(SELECT 1 FROM public.program_days d WHERE d.program_id=p.id)
 LOOP
  IF r.start_time IS NOT NULL AND (r.service_date+r.start_time::time) AT TIME ZONE 'Europe/Paris' BETWEEN stamp + make_interval(mins => greatest(r.reminder_minutes_before-3,0)) AND stamp + make_interval(mins => r.reminder_minutes_before+3) THEN
   PERFORM icc_private.emit(ARRAY[r.member_id],'programme_rappel','Rappel de service',r.title||' · '||r.start_time,'/programme/'||r.id,'program',r.id,'reminder:'||r.id||':'||r.service_date||':'||r.slot_key);
  END IF;
 END LOOP;
 FOR r IN
  SELECT s.id,s.period_id,s.label,s.starts_at,am.user_id,mo.name service_name,m.id member_id,
   coalesce(es.offset_minutes,1440) reminder_minutes_before
  FROM public.autonomous_service_slots s
  JOIN public.autonomous_service_periods p ON p.id=s.period_id
  JOIN public.autonomous_service_models mo ON mo.id=p.model_id
  JOIN public.autonomous_service_assignments am ON am.slot_id=s.id AND am.status='confirmed'
  JOIN public.members m ON m.auth_user_id=am.user_id AND NOT m.deleted AND m.status='active'
  LEFT JOIN public.notification_event_settings es ON es.event_type='autonomous_service_rappel'
  WHERE lower(mo.name)<>'graphisme' AND s.starts_at BETWEEN stamp AND stamp+interval '7 days'
 LOOP
  IF r.starts_at BETWEEN stamp + make_interval(mins => greatest(r.reminder_minutes_before-3,0)) AND stamp + make_interval(mins => r.reminder_minutes_before+3) THEN
   PERFORM icc_private.emit(ARRAY[r.member_id::text],'autonomous_service_rappel','Rappel de service autonome',r.service_name||' · '||r.label||' · '||to_char(r.starts_at AT TIME ZONE 'Europe/Paris','DD/MM/YYYY HH24:MI'),'/services-autonomes?periodId='||r.period_id,'autonomous_service_slot',r.id::text,'autonomous-reminder:'||r.id||':'||r.starts_at);
  END IF;
 END LOOP;
 FOR r IN
  SELECT s.id,s.period_id,s.program_id,s.label,s.deadline_at,am.user_id,m.id member_id,
   coalesce(es.offset_minutes,1440) reminder_minutes_before
  FROM public.autonomous_service_slots s
  JOIN public.autonomous_service_periods p ON p.id=s.period_id
  JOIN public.autonomous_service_models mo ON mo.id=p.model_id
  JOIN public.autonomous_service_assignments am ON am.slot_id=s.id AND am.status='confirmed'
  JOIN public.members m ON m.auth_user_id=am.user_id AND NOT m.deleted AND m.status='active'
  LEFT JOIN public.notification_event_settings es ON es.event_type='graphisme_deadline_rappel'
  WHERE lower(mo.name)='graphisme' AND s.program_id IS NOT NULL AND s.deadline_at IS NOT NULL
   AND s.deadline_at BETWEEN stamp AND stamp+interval '7 days' AND s.program_status='active'
 LOOP
  IF r.deadline_at BETWEEN stamp + make_interval(mins => greatest(r.reminder_minutes_before-3,0)) AND stamp + make_interval(mins => r.reminder_minutes_before+3) THEN
   PERFORM icc_private.emit(ARRAY[r.member_id::text],'graphisme_deadline_rappel','Deadline Graphisme proche · '||r.label,'La date limite de livraison pour « '||r.label||' » approche. Ouvre le programme pour retrouver les détails et les consignes.','/programme/'||r.program_id,'program',r.program_id,'graphisme-deadline:'||r.id||':'||r.deadline_at);
  END IF;
 END LOOP;
 IF extract(hour FROM stamp AT TIME ZONE 'Europe/Paris') BETWEEN 9 AND 20 THEN
  FOR r IN SELECT p.id,p.title,p.response_deadline,am.member_id FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id JOIN public.program_assignment_members am ON am.assignment_id=a.id
   WHERE NOT p.deleted AND NOT p.archived AND p.status NOT IN ('cancelled','postponed') AND p.response_deadline BETWEEN today AND today+1
   AND NOT EXISTS(SELECT 1 FROM public.program_member_responses x WHERE x.program_id=p.id AND x.member_id=am.member_id AND x.status IN ('available','partial','unavailable'))
  LOOP PERFORM icc_private.emit(ARRAY[r.member_id],'reponse_attendue','Une réponse est attendue',r.title,'/programme/'||r.id,'program',r.id,'response-deadline:'||r.id||':'||r.response_deadline); END LOOP;
  FOR r IN SELECT s.id,s.event_name,s.response_deadline,sr.member_id FROM public.solicitations s JOIN public.solicitation_recipients sr ON sr.solicitation_id=s.id WHERE NOT s.deleted AND NOT s.archived AND s.cancelled_at IS NULL AND s.response_deadline BETWEEN today AND today+1 AND sr.responded_at IS NULL
  LOOP PERFORM icc_private.emit(ARRAY[r.member_id],'sollicitation_relance','Sollicitation : réponse attendue',r.event_name,'/sollicitations','solicitation',r.id,'sol-deadline:'||r.id||':'||r.response_deadline); END LOOP;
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
 -- Recover requests lost after commit and retry temporary failures, never successful devices.
 FOR r IN SELECT id FROM public.notifications WHERE push_status IN ('pending','retry','processing') AND push_next_attempt<=stamp AND push_attempts<5 ORDER BY created_at LIMIT 50 LOOP
  PERFORM net.http_post(url:='https://fticxzuzjgeypvqrfrwk.supabase.co/functions/v1/notification-push',headers:=jsonb_build_object('Content-Type','application/json','x-notification-token',public.notification_worker_token()),body:=jsonb_build_object('notification_id',r.id),timeout_milliseconds:=10000);
 END LOOP;
 UPDATE public.notifications SET push_status='failed',push_error=coalesce(push_error,'Nombre maximal de tentatives atteint') WHERE push_status IN ('processing','retry') AND push_attempts>=5 AND push_next_attempt<=stamp;
END; $function$;
