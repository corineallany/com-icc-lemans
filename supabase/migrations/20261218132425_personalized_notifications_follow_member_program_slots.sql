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
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF NEW.type = 'programme_affectation' AND NEW.entity_type = 'program_assignment_members' THEN
    SELECT
      coalesce(nullif(btrim(m.first_name), ''), nullif(split_part(btrim(m.full_name), ' ', 1), ''), 'toi'),
      p.title,
      po.name,
      coalesce(day_info.service_date, p.start_date),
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
      LEFT JOIN public.program_assignment_member_slots ms
        ON ms.assignment_member_id = am.id AND ms.program_day_id = d.id
      LEFT JOIN public.program_service_slots ss ON ss.id = ms.service_slot_id
      WHERE d.program_id = p.id AND d.service_date >= v_today AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
      ORDER BY d.service_date
      LIMIT 1
    ) day_info ON true
    WHERE am.id::text = NEW.entity_id AND am.member_id = NEW.member_id
    LIMIT 1;

    IF v_program_title IS NOT NULL THEN
      NEW.title := 'Tu es programmé(e) · ' || coalesce(v_pole_name, 'ton pôle');
      NEW.body := 'Hey ' || v_first_name || ', tu es programmé(e) au pôle ' ||
        coalesce(v_pole_name, 'concerné') || ' pour « ' || v_program_title || ' »' ||
        CASE WHEN v_service_date IS NOT NULL THEN ' le ' || to_char(v_service_date, 'DD/MM/YYYY') ELSE '' END ||
        CASE WHEN v_service_time IS NOT NULL THEN ' à ' || to_char(v_service_time, 'HH24:MI') ELSE '' END ||
        '. À très vite !';
    END IF;
  ELSIF NEW.type = 'programme_rappel' AND NEW.entity_type = 'program' THEN
    SELECT
      coalesce(nullif(btrim(m.first_name), ''), nullif(split_part(btrim(m.full_name), ' ', 1), ''), 'toi'),
      p.title,
      po.name,
      coalesce(day_info.service_date, p.start_date),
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
      LEFT JOIN public.program_assignment_member_slots ms
        ON ms.assignment_member_id = am.id AND ms.program_day_id = d.id
      LEFT JOIN public.program_service_slots ss ON ss.id = ms.service_slot_id
      WHERE d.program_id = p.id AND d.service_date = v_today + 1 AND (NOT p.detailed_scheduling OR ms.id IS NOT NULL)
      ORDER BY d.service_date
      LIMIT 1
    ) day_info ON true
    WHERE p.id = NEW.entity_id
    LIMIT 1;

    IF v_program_title IS NOT NULL THEN
      NEW.title := 'Petit rappel pour demain · ' || coalesce(v_pole_name, 'ton pôle');
      NEW.body := 'Coucou ' || v_first_name || ', c’est demain ! On t’attend au pôle ' ||
        coalesce(v_pole_name, 'concerné') || ' pour « ' || v_program_title || ' »' ||
        CASE WHEN v_service_date IS NOT NULL THEN ' le ' || to_char(v_service_date, 'DD/MM/YYYY') ELSE '' END ||
        CASE WHEN v_service_time IS NOT NULL THEN ' à ' || to_char(v_service_time, 'HH24:MI') ELSE '' END ||
        '. À demain !';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$
