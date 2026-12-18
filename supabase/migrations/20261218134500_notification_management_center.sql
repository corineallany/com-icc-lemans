CREATE OR REPLACE FUNCTION icc_private.is_notification_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_settings s
    JOIN public.members m ON m.id = s.supervisor_member_id
    WHERE s.id = 'main'
      AND m.auth_user_id = (SELECT auth.uid())
      AND NOT m.deleted
      AND m.status = 'active'
  );
$function$;
REVOKE ALL ON FUNCTION icc_private.is_notification_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION icc_private.is_notification_manager() TO authenticated;
GRANT USAGE ON SCHEMA icc_private TO authenticated;
CREATE TABLE IF NOT EXISTS public.notification_event_settings (
 event_type text PRIMARY KEY, label text NOT NULL, enabled boolean NOT NULL DEFAULT true,
 in_app_enabled boolean NOT NULL DEFAULT true, push_enabled boolean NOT NULL DEFAULT true,
 title_template text NOT NULL DEFAULT '{titre}', body_template text NOT NULL DEFAULT '{message}',
 offset_minutes integer, updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 CONSTRAINT notification_event_settings_offset_check CHECK(offset_minutes IS NULL OR offset_minutes BETWEEN 5 AND 10080)
);
ALTER TABLE public.notification_event_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_event_settings_read ON public.notification_event_settings;
CREATE POLICY notification_event_settings_read ON public.notification_event_settings FOR SELECT TO authenticated USING(true);
DROP POLICY IF EXISTS notification_event_settings_manage ON public.notification_event_settings;
CREATE POLICY notification_event_settings_manage ON public.notification_event_settings FOR ALL TO authenticated USING((SELECT icc_private.is_notification_manager())) WITH CHECK((SELECT icc_private.is_notification_manager()));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notification_event_settings TO authenticated;
INSERT INTO public.notification_event_settings(event_type,label,title_template,body_template,offset_minutes) VALUES
('programme_affectation','Affectation à un programme','Tu es programmé(e) · {pole}','Hey {prenom}, tu es programmé(e) au pôle {pole} pour « {programme} » le {date}{heure_suffix}. À très vite !',NULL),
('programme_retrait','Retrait d’un programme','Modification de ton équipe','Bonjour {prenom}, ton affectation au pôle {pole} pour « {programme} » a été retirée.',NULL),
('programme_rappel','Rappel de service','Petit rappel pour demain · {pole}','Coucou {prenom}, c’est bientôt ! On t’attend au pôle {pole} pour « {programme} » le {date}{heure_suffix}. À très vite !',1440),
('programme_modification','Programme modifié','Une information sur ton programme','Coucou {prenom}, le programme « {programme} » a été modifié. {message}',NULL),
('indisponibilite','Indisponibilité personnelle','Indisponibilité mise à jour','Bonjour {prenom}, une information concernant ton indisponibilité : {message}',NULL),
('conflit_planning','Conflit de planning détecté','Un point à vérifier dans ton planning','Bonjour {prenom}, un conflit de planning a été détecté. {message}',NULL),
('formation_affectation','Nouveau parcours / formation attribué','Un nouveau parcours t’attend','Bonjour {prenom}, {message}',NULL),
('formation_session','Session de formation planifiée ou modifiée','Ta formation évolue','Bonjour {prenom}, {message}',NULL),
('formation_progression','Étape de formation validée / progression','Bravo pour ta progression !','Bonjour {prenom}, {message}',NULL),
('formation_terminee','Formation ou parcours terminé','Parcours terminé','Bonjour {prenom}, {message}',NULL),
('evaluation','Évaluation à rédiger, soumise, à réviser ou validée','Évaluation','Bonjour {prenom}, {message}',NULL),
('objectif_evaluation','Objectif d’évaluation créé, modifié ou arrivé à échéance','Objectif à suivre','Bonjour {prenom}, {message}',NULL),
('post_service','Post-service à compléter ou finalisé','Retour de service','Bonjour {prenom}, {message}',NULL),
('debrief_contribution','Contribution post-service demandée / reçue','Ton retour est attendu','Bonjour {prenom}, {message}',NULL),
('tache','Tâche assignée, modifiée ou arrivée à échéance','Tâche à suivre','Bonjour {prenom}, {message}',NULL),
('vie_equipe','Nouvel événement Vie d’équipe / modification','Vie d’équipe','Bonjour {prenom}, {message}',NULL),
('sondage','Nouveau sondage ou sondage modifié','Un sondage t’attend','Bonjour {prenom}, {message}',NULL),
('anniversaire','Rappel anniversaire d’un membre','Un anniversaire à célébrer','{message}',NULL),
('materiel','Matériel : demande, incident, prêt ou décision','Information matériel','Bonjour {prenom}, {message}',NULL),
('finance','Finance : contribution ou opération nécessitant mon action','Information financière','Bonjour {prenom}, {message}',NULL),
('document','Nouveau document ou ressource me concernant','Nouveau document','Bonjour {prenom}, {message}',NULL),
('administration','Alerte administrative ou action nécessitant mon attention','Information importante','Bonjour {prenom}, {message}',NULL),
('besoin_pole_ouvert','Besoin dans un pôle','Un besoin dans ton pôle','Bonjour {prenom}, {message}',NULL),
('reponse_attendue','Réponse attendue','Une réponse est attendue','Bonjour {prenom}, {message}',NULL),
('sollicitation','Sollicitation','Une réponse est attendue','Bonjour {prenom}, {message}',NULL),
('sollicitation_modification','Sollicitation modifiée','Une sollicitation a changé','Bonjour {prenom}, {message}',NULL),
('proposition_programme','Proposition de programme','Une proposition te concerne','Bonjour {prenom}, {message}',NULL),
('autonomous_service_assignment','Affectation à un service autonome','Tu es programmé(e) au service {pole}','Hey {prenom}, tu es programmé(e) au service {pole}. {message}',NULL),
('notification_test','Notification de test','Notification de test','{message}',NULL)
ON CONFLICT(event_type) DO UPDATE SET label=EXCLUDED.label;
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS reminder_minutes_before integer;
ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_reminder_minutes_before_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_reminder_minutes_before_check CHECK(reminder_minutes_before IS NULL OR reminder_minutes_before BETWEEN 5 AND 10080);

n
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_settings s
    JOIN public.members m ON m.id = s.supervisor_member_id
    WHERE s.id = 'main'
      AND m.auth_user_id = (SELECT auth.uid())
      AND NOT m.deleted
      AND m.status = 'active'
  );
$function$;
REVOKE ALL ON FUNCTION icc_private.is_notification_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION icc_private.is_notification_manager() TO authenticated;
GRANT USAGE ON SCHEMA icc_private TO authenticated;
CREATE TABLE IF NOT EXISTS public.notification_event_settings (
 event_type text PRIMARY KEY, label text NOT NULL, enabled boolean NOT NULL DEFAULT true,
 in_app_enabled boolean NOT NULL DEFAULT true, push_enabled boolean NOT NULL DEFAULT true,
 title_template text NOT NULL DEFAULT '{titre}', body_template text NOT NULL DEFAULT '{message}',
 offset_minutes integer, updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 CONSTRAINT notification_event_settings_offset_check CHECK(offset_minutes IS NULL OR offset_minutes BETWEEN 5 AND 10080)
);
ALTER TABLE public.notification_event_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_event_settings_read ON public.notification_event_settings;
CREATE POLICY notification_event_settings_read ON public.notification_event_settings FOR SELECT TO authenticated USING(true);
DROP POLICY IF EXISTS notification_event_settings_manage ON public.notification_event_settings;
CREATE POLICY notification_event_settings_manage ON public.notification_event_settings FOR ALL TO authenticated USING((SELECT icc_private.is_notification_manager())) WITH CHECK((SELECT icc_private.is_notification_manager()));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notification_event_settings TO authenticated;
INSERT INTO public.notification_event_settings(event_type,label,title_template,body_template,offset_minutes) VALUES
('programme_affectation','Affectation à un programme','Tu es programmé(e) · {pole}','Hey {prenom}, tu es programmé(e) au pôle {pole} pour « {programme} » le {date}{heure_suffix}. À très vite !',NULL),
('programme_retrait','Retrait d’un programme','Modification de ton équipe','Bonjour {prenom}, ton affectation au pôle {pole} pour « {programme} » a été retirée.',NULL),
('programme_rappel','Rappel de service','Petit rappel pour demain · {pole}','Coucou {prenom}, c’est bientôt ! On t’attend au pôle {pole} pour « {programme} » le {date}{heure_suffix}. À très vite !',1440),
('programme_modification','Programme modifié','Une information sur ton programme','Coucou {prenom}, le programme « {programme} » a été modifié. {message}',NULL),
('indisponibilite','Indisponibilité personnelle','Indisponibilité mise à jour','Bonjour {prenom}, une information concernant ton indisponibilité : {message}',NULL),
('conflit_planning','Conflit de planning détecté','Un point à vérifier dans ton planning','Bonjour {prenom}, un conflit de planning a été détecté. {message}',NULL),
('formation_affectation','Nouveau parcours / formation attribué','Un nouveau parcours t’attend','Bonjour {prenom}, {message}',NULL),
('formation_session','Session de formation planifiée ou modifiée','Ta formation évolue','Bonjour {prenom}, {message}',NULL),
('formation_progression','Étape de formation validée / progression','Bravo pour ta progression !','Bonjour {prenom}, {message}',NULL),
('formation_terminee','Formation ou parcours terminé','Parcours terminé','Bonjour {prenom}, {message}',NULL),
('evaluation','Évaluation à rédiger, soumise, à réviser ou validée','Évaluation','Bonjour {prenom}, {message}',NULL),
('objectif_evaluation','Objectif d’évaluation créé, modifié ou arrivé à échéance','Objectif à suivre','Bonjour {prenom}, {message}',NULL),
('post_service','Post-service à compléter ou finalisé','Retour de service','Bonjour {prenom}, {message}',NULL),
('debrief_contribution','Contribution post-service demandée / reçue','Ton retour est attendu','Bonjour {prenom}, {message}',NULL),
('tache','Tâche assignée, modifiée ou arrivée à échéance','Tâche à suivre','Bonjour {prenom}, {message}',NULL),
('vie_equipe','Nouvel événement Vie d’équipe / modification','Vie d’équipe','Bonjour {prenom}, {message}',NULL),
('sondage','Nouveau sondage ou sondage modifié','Un sondage t’attend','Bonjour {prenom}, {message}',NULL),
('anniversaire','Rappel anniversaire d’un membre','Un anniversaire à célébrer','{message}',NULL),
('materiel','Matériel : demande, incident, prêt ou décision','Information matériel','Bonjour {prenom}, {message}',NULL),
('finance','Finance : contribution ou opération nécessitant mon action','Information financière','Bonjour {prenom}, {message}',NULL),
('document','Nouveau document ou ressource me concernant','Nouveau document','Bonjour {prenom}, {message}',NULL),
('administration','Alerte administrative ou action nécessitant mon attention','Information importante','Bonjour {prenom}, {message}',NULL),
('besoin_pole_ouvert','Besoin dans un pôle','Un besoin dans ton pôle','Bonjour {prenom}, {message}',NULL),
('reponse_attendue','Réponse attendue','Une réponse est attendue','Bonjour {prenom}, {message}',NULL),
('sollicitation','Sollicitation','Une réponse est attendue','Bonjour {prenom}, {message}',NULL),
('sollicitation_modification','Sollicitation modifiée','Une sollicitation a changé','Bonjour {prenom}, {message}',NULL),
('proposition_programme','Proposition de programme','Une proposition te concerne','Bonjour {prenom}, {message}',NULL),
('autonomous_service_assignment','Affectation à un service autonome','Tu es programmé(e) au service {pole}','Hey {prenom}, tu es programmé(e) au service {pole}. {message}',NULL),
('notification_test','Notification de test','Notification de test','{message}',NULL)
ON CONFLICT(event_type) DO UPDATE SET label=EXCLUDED.label;
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS reminder_minutes_before integer;
ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_reminder_minutes_before_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_reminder_minutes_before_check CHECK(reminder_minutes_before IS NULL OR reminder_minutes_before BETWEEN 5 AND 10080);

CREATE OR REPLACE FUNCTION icc_private.is_notification_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_settings s
    JOIN public.members m ON m.id = s.supervisor_member_id
    WHERE s.id = 'main'
      AND m.auth_user_id = (SELECT auth.uid())
      AND NOT m.deleted
      AND m.status = 'active'
  );
$function$

INSERT INTO public.notification_event_settings(event_type,label,title_template,body_template)
VALUES
('affectation_directe','Affectation directe','Tu es programmé(e) · {pole}','Hey {prenom}, tu es programmé(e) au pôle {pole} pour « {programme} » le {date}{heure_suffix}. À très vite !'),
('autonomous_service_assignment','Affectation à un service autonome','Nouvelle affectation à un service autonome','Hey {prenom}, tu as une nouvelle affectation à un service autonome. {message}')
ON CONFLICT(event_type) DO UPDATE SET label=EXCLUDED.label,title_template=EXCLUDED.title_template,body_template=EXCLUDED.body_template;

INSERT INTO public.notification_event_settings(event_type,label,title_template,body_template)
VALUES
('affectation_directe','Affectation directe','Tu es programmé(e) · {pole}','Hey {prenom}, tu es programmé(e) au pôle {pole} pour « {programme} » le {date}{heure_suffix}. À très vite !'),
('autonomous_service_assignment','Affectation à un service autonome','Nouvelle affectation à un service autonome','Hey {prenom}, tu as une nouvelle affectation à un service autonome. {message}')
ON CONFLICT(event_type) DO UPDATE SET label=EXCLUDED.label,title_template=EXCLUDED.title_template,body_template=EXCLUDED.body_template;

CREATE OR REPLACE FUNCTION icc_private.emit(p_members text[], p_type text, p_title text, p_body text, p_link text, p_entity text, p_id text, p_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 INSERT INTO public.notifications(user_id,member_id,type,title,body,link,entity_type,entity_id,idempotency_key,in_app_visible,push_status)
 SELECT DISTINCT m.auth_user_id,m.id,p_type,p_title,p_body,p_link,p_entity,p_id,p_key||':'||m.id,
 coalesce(np.in_app,true) AND coalesce(es.in_app_enabled,true),
 CASE WHEN coalesce(np.push,true) AND coalesce(es.push_enabled,true) AND coalesce(es.enabled,true) THEN 'pending' ELSE 'disabled' END
 FROM public.members m
 LEFT JOIN public.notification_preferences np ON np.user_id=m.auth_user_id AND np.event_type=p_type
 LEFT JOIN public.notification_event_settings es ON es.event_type=p_type
 WHERE m.id=ANY(coalesce(p_members,'{}')) AND NOT m.deleted AND m.status='active' AND m.auth_user_id IS NOT NULL
 AND coalesce(es.enabled,true)
 AND ((coalesce(np.in_app,true) AND coalesce(es.in_app_enabled,true)) OR (coalesce(np.push,true) AND coalesce(es.push_enabled,true)))
 AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.idempotency_key=p_key||':'||m.id)
 ON CONFLICT DO NOTHING;
END;
$function$;
CREATE OR REPLACE FUNCTION icc_private.personalize_program_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_first_name text;
  v_program_title text;
  v_pole_name text;
  v_service_date date;
  v_service_time time;
  v_target_date date;
  v_title_template text;
  v_body_template text;
  v_base_title text;
  v_base_body text;
  v_settings_enabled boolean;
  v_in_app_enabled boolean;
  v_push_enabled boolean;
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  SELECT coalesce(nullif(btrim(m.first_name), ''), nullif(split_part(btrim(m.full_name), ' ', 1), ''), 'toi')
  INTO v_first_name
  FROM public.members m WHERE m.id = NEW.member_id LIMIT 1;

  IF NEW.type = 'programme_affectation' AND NEW.entity_type = 'program_assignment_members' THEN
    SELECT p.title, po.name, coalesce(day_info.service_date,p.start_date), coalesce(day_info.start_time,p.start_time)
    INTO v_program_title,v_pole_name,v_service_date,v_service_time
    FROM public.program_assignment_members am
    JOIN public.program_assignments a ON a.id=am.assignment_id
    JOIN public.programs p ON p.id=a.program_id
    LEFT JOIN public.poles po ON po.id=a.pole_id
    LEFT JOIN LATERAL (
      SELECT d.service_date,coalesce(ms.start_time,ss.start_time,d.start_time) start_time
      FROM public.program_days d
      LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id=am.id AND ms.program_day_id=d.id
      LEFT JOIN public.program_service_slots ss ON ss.id=ms.service_slot_id
      WHERE d.program_id=p.id AND d.service_date>=v_today AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
      ORDER BY d.service_date LIMIT 1
    ) day_info ON true
    WHERE am.id::text=NEW.entity_id AND am.member_id=NEW.member_id LIMIT 1;
  ELSIF NEW.entity_type = 'program' THEN
    IF NEW.type = 'programme_rappel' THEN v_target_date := nullif(split_part(coalesce(NEW.idempotency_key,''),':',3),'')::date; END IF;
    SELECT p.title,po.name,coalesce(day_info.service_date,p.start_date),coalesce(day_info.start_time,p.start_time)
    INTO v_program_title,v_pole_name,v_service_date,v_service_time
    FROM public.programs p
    JOIN public.program_assignments a ON a.program_id=p.id
    JOIN public.program_assignment_members am ON am.assignment_id=a.id AND am.member_id=NEW.member_id
    LEFT JOIN public.poles po ON po.id=a.pole_id
    LEFT JOIN LATERAL (
      SELECT d.service_date,coalesce(ms.start_time,ss.start_time,d.start_time) start_time
      FROM public.program_days d
      LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id=am.id AND ms.program_day_id=d.id
      LEFT JOIN public.program_service_slots ss ON ss.id=ms.service_slot_id
      WHERE d.program_id=p.id AND ((v_target_date IS NULL AND d.service_date>=v_today) OR d.service_date=v_target_date) AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
      ORDER BY d.service_date LIMIT 1
    ) day_info ON true
    WHERE p.id=NEW.entity_id LIMIT 1;
  END IF;

  v_base_title:=NEW.title;
  v_base_body:=NEW.body;
  SELECT title_template,body_template,enabled,in_app_enabled,push_enabled
  INTO v_title_template,v_body_template,v_settings_enabled,v_in_app_enabled,v_push_enabled
  FROM public.notification_event_settings WHERE event_type=NEW.type;

  IF FOUND THEN
    IF NOT v_settings_enabled THEN
      NEW.in_app_visible:=false;
      NEW.push_status:='disabled';
      RETURN NEW;
    END IF;
    IF NOT v_in_app_enabled THEN NEW.in_app_visible:=false; END IF;
    IF NOT v_push_enabled THEN NEW.push_status:='disabled'; END IF;
  END IF;

  v_title_template:=coalesce(v_title_template,'{titre}');
  v_body_template:=coalesce(v_body_template,'{message}');
  v_title_template:=replace(v_title_template,'{titre}',coalesce(v_base_title,''));
  v_title_template:=replace(v_title_template,'{message}',coalesce(v_base_body,''));
  v_body_template:=replace(v_body_template,'{titre}',coalesce(v_base_title,''));
  v_body_template:=replace(v_body_template,'{message}',coalesce(v_base_body,''));

  v_title_template:=replace(v_title_template,'{prenom}',coalesce(v_first_name,'toi'));
  v_body_template:=replace(v_body_template,'{prenom}',coalesce(v_first_name,'toi'));
  v_title_template:=replace(v_title_template,'{programme}',coalesce(v_program_title,''));
  v_body_template:=replace(v_body_template,'{programme}',coalesce(v_program_title,''));
  v_title_template:=replace(v_title_template,'{pole}',coalesce(v_pole_name,'ton pôle'));
  v_body_template:=replace(v_body_template,'{pole}',coalesce(v_pole_name,'ton pôle'));
  v_title_template:=replace(v_title_template,'{date}',coalesce(to_char(v_service_date,'DD/MM/YYYY'),''));
  v_body_template:=replace(v_body_template,'{date}',coalesce(to_char(v_service_date,'DD/MM/YYYY'),''));
  v_title_template:=replace(v_title_template,'{heure}',coalesce(to_char(v_service_time,'HH24:MI'),''));
  v_body_template:=replace(v_body_template,'{heure}',coalesce(to_char(v_service_time,'HH24:MI'),''));
  v_title_template:=replace(v_title_template,'{heure_suffix}',CASE WHEN v_service_time IS NULL THEN '' ELSE ' à '||to_char(v_service_time,'HH24:MI') END);
  v_body_template:=replace(v_body_template,'{heure_suffix}',CASE WHEN v_service_time IS NULL THEN '' ELSE ' à '||to_char(v_service_time,'HH24:MI') END);
  NEW.title:=v_title_template;
  NEW.body:=v_body_template;
  RETURN NEW;
END;
$function$;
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
   coalesce(np.reminder_minutes_before,es.offset_minutes,1440) reminder_minutes_before
  FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id
  JOIN public.program_assignment_members am ON am.assignment_id=a.id
  JOIN public.program_days d ON d.program_id=p.id
  LEFT JOIN public.program_assignment_member_slots ms ON ms.assignment_member_id=am.id AND ms.program_day_id=d.id
  LEFT JOIN public.program_service_slots ss ON ss.id=ms.service_slot_id
  LEFT JOIN public.members m ON m.id=am.member_id
  LEFT JOIN public.notification_preferences np ON np.user_id=m.auth_user_id AND np.event_type='programme_rappel'
  LEFT JOIN public.notification_event_settings es ON es.event_type='programme_rappel'
  WHERE NOT p.deleted AND NOT p.archived AND p.status NOT IN ('cancelled','postponed')
  AND d.service_date BETWEEN today AND today+7
  AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.program_member_responses x WHERE x.program_id=p.id AND x.member_id=am.member_id AND x.status='unavailable')
  UNION
  SELECT DISTINCT p.id,p.title,am.member_id,dd.service_date::date,p.start_time,'day',
   coalesce(np.reminder_minutes_before,es.offset_minutes,1440)
  FROM public.programs p JOIN public.program_assignments a ON a.program_id=p.id JOIN public.program_assignment_members am ON am.assignment_id=a.id
  LEFT JOIN public.members m ON m.id=am.member_id
  LEFT JOIN public.notification_preferences np ON np.user_id=m.auth_user_id AND np.event_type='programme_rappel'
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
