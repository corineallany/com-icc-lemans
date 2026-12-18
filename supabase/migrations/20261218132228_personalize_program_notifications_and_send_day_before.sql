CREATE OR REPLACE FUNCTION icc_private.personalize_program_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_first_name text;
  v_program_title text;
  v_pole_name text;
  v_service_date date;
  v_service_time time;
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF NEW.type = 'programme_affectation' AND NEW.entity_type = 'program_assignment_members' THEN
    SELECT
      coalesce(nullif(btrim(m.first_name), ''), nullif(split_part(btrim(m.full_name), ' ', 1), ''), 'toi'),
      p.title, po.name, coalesce(day_info.service_date, p.start_date),
      coalesce(day_info.start_time, p.start_time)
    INTO v_first_name, v_program_title, v_pole_name, v_service_date, v_service_time
    FROM public.program_assignment_members am
    JOIN public.program_assignments a ON a.id = am.assignment_id
    JOIN public.programs p ON p.id = a.program_id
    JOIN public.members m ON m.id = am.member_id
    LEFT JOIN public.poles po ON po.id = a.pole_id
    LEFT JOIN LATERAL (
      SELECT d.service_date, coalesce(ms.start_time, ss.start_time, d.start_time) AS start_time
      FROM public.program_days d
      LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id = am.id AND ms.program_day_id = d.id
      LEFT JOIN public.program_service_slots ss ON ss.id = ms.service_slot_id
      WHERE d.program_id = p.id AND d.service_date >= v_today
      ORDER BY d.service_date, coalesce(ms.start_time, ss.start_time, d.start_time)
      LIMIT 1
    ) day_info ON true
    WHERE am.id::text = NEW.entity_id AND am.member_id = NEW.member_id
    LIMIT 1;
    IF v_program_title IS NOT NULL THEN
      NEW.title := 'Tu es programmé(e) · ' || coalesce(v_pole_name, 'ton pôle');
      NEW.body := 'Hey ' || v_first_name || ', tu es programmé(e) au pôle ' ||
        coalesce(v_pole_name, 'concerné') || ' pour « ' || v_program_title || ' »' ||
        CASE WHEN v_service_date IS NOT NULL THEN ' le ' || to_char(v_service_date, 'DD/MM/YYYY') ELSE '' END ||
        CASE WHEN v_service_time IS NOT NULL THEN ' à ' || to_char(v_service_time, 'HH24:MI') ELSE '' END || '. À très vite !';
    END IF;
  ELSIF NEW.type = 'programme_rappel' AND NEW.entity_type = 'program' THEN
    SELECT
      coalesce(nullif(btrim(m.first_name), ''), nullif(split_part(btrim(m.full_name), ' ', 1), ''), 'toi'),
      p.title, po.name, coalesce(day_info.service_date, p.start_date),
      coalesce(day_info.start_time, p.start_time)
    INTO v_first_name, v_program_title, v_pole_name, v_service_date, v_service_time
    FROM public.programs p
    JOIN public.program_assignments a ON a.program_id = p.id
    JOIN public.program_assignment_members am ON am.assignment_id = a.id AND am.member_id = NEW.member_id
    JOIN public.members m ON m.id = am.member_id
    LEFT JOIN public.poles po ON po.id = a.pole_id
    LEFT JOIN LATERAL (
      SELECT d.service_date, coalesce(ms.start_time, ss.start_time, d.start_time) AS start_time
      FROM public.program_days d
      LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id = am.id AND ms.program_day_id = d.id
      LEFT JOIN public.program_service_slots ss ON ss.id = ms.service_slot_id
      WHERE d.program_id = p.id AND d.service_date = v_today + 1
      ORDER BY d.service_date, coalesce(ms.start_time, ss.start_time, d.start_time)
      LIMIT 1
    ) day_info ON true
    WHERE p.id = NEW.entity_id
    LIMIT 1;
    IF v_program_title IS NOT NULL THEN
      NEW.title := 'Petit rappel pour demain · ' || coalesce(v_pole_name, 'ton pôle');
      NEW.body := 'Coucou ' || v_first_name || ', c’est demain ! On t’attend au pôle ' ||
        coalesce(v_pole_name, 'concerné') || ' pour « ' || v_program_title || ' »' ||
        CASE WHEN v_service_date IS NOT NULL THEN ' le ' || to_char(v_service_date, 'DD/MM/YYYY') ELSE '' END ||
        CASE WHEN v_service_time IS NOT NULL THEN ' à ' || to_char(v_service_time, 'HH24:MI') ELSE '' END || '. À demain !';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_personalize_program_notifications ON public.notifications;
CREATE TRIGGER trg_personalize_program_notifications
BEFORE INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION icc_private.personalize_program_notification();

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
   coalesce(ms.start_time,ss.start_time,d.start_time,p.start_time) start_time,coalesce(ss.id::text,'day') slot_key
  FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id
  JOIN public.program_assignment_members am ON am.assignment_id=a.id
  JOIN public.program_days d ON d.program_id=p.id
  LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id=am.id AND ms.program_day_id=d.id
  LEFT JOIN public.program_service_slots ss ON ss.id=ms.service_slot_id
  WHERE NOT p.deleted AND NOT p.archived AND p.status NOT IN ('cancelled','postponed')
  AND d.service_date BETWEEN today AND today+1
  AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.program_member_responses x WHERE x.program_id=p.id AND x.member_id=am.member_id AND x.status='unavailable')
  UNION
  SELECT DISTINCT p.id,p.title,am.member_id,dd.service_date::date,p.start_time,'day'
  FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id JOIN public.program_assignment_members am ON am.assignment_id=a.id
  CROSS JOIN LATERAL generate_series(p.start_date,coalesce(p.end_date,p.start_date),interval '1 day') dd(service_date)
  WHERE NOT p.deleted AND NOT p.archived AND p.status NOT IN ('cancelled','postponed') AND dd.service_date::date BETWEEN today AND today+1
  AND NOT p.detailed_scheduling
  AND NOT EXISTS(SELECT 1 FROM public.program_member_responses x WHERE x.program_id=p.id AND x.member_id=am.member_id AND x.status='unavailable')
  AND NOT EXISTS(SELECT 1 FROM public.program_days d WHERE d.program_id=p.id)
 LOOP
  IF r.start_time IS NOT NULL AND (r.service_date+r.start_time::time) AT TIME ZONE 'Europe/Paris' BETWEEN stamp+interval '23 hours 45 minutes' AND stamp+interval '24 hours 15 minutes' THEN
   PERFORM icc_private.emit(ARRAY[r.member_id],'programme_rappel','Rappel de service',r.title||' · '||r.start_time,'/programme/'||r.id,'program',r.id,'reminder:'||r.id||':'||r.service_date||':'||r.slot_key);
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
END; $function$
