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
  PERFORM icc_private.emit(ARRAY[v_member_id],'graphisme_programme',
   'Nouvelle création Graphisme · '||v_slot_label,
   'Une création graphique est à préparer pour le programme « '||v_slot_label||' ». Ouvre la fiche du programme pour consulter les détails et les consignes.',
   '/programme/'||v_program_id,'program',v_program_id,'graphisme-program:'||v_program_id||':'||NEW.user_id::text);
 ELSE
  PERFORM icc_private.emit(ARRAY[v_member_id],'autonomous_service_assignment',
   'Nouvelle affectation · '||v_service_name,
   'Tu es affecté(e) à « '||v_slot_label||' » le '||to_char(v_starts_at AT TIME ZONE 'Europe/Paris','DD/MM/YYYY HH24:MI')||'.',
   '/services-autonomes?periodId='||v_period_id,'autonomous_service_slot',NEW.slot_id::text,'autonomous-assignment:'||NEW.id::text);
 END IF;
 RETURN NEW;
END;
$function$;