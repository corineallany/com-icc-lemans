ALTER TABLE public.notification_event_settings
  ADD COLUMN IF NOT EXISTS reminder_days_before integer NOT NULL DEFAULT 1;
ALTER TABLE public.notification_event_settings
  DROP CONSTRAINT IF EXISTS notification_event_settings_reminder_days_before_check;
ALTER TABLE public.notification_event_settings
  ADD CONSTRAINT notification_event_settings_reminder_days_before_check
  CHECK (reminder_days_before BETWEEN 0 AND 30);
UPDATE public.notification_event_settings
SET reminder_days_before = 1
WHERE event_type IN ('programme_rappel','autonomous_service_rappel','graphisme_deadline_rappel');

DO $migration$
DECLARE
  v_def text;
  v_old text;
BEGIN
  SELECT pg_get_functiondef('icc_private.notification_maintenance()'::regprocedure) INTO v_def;
  v_def := replace(v_def,
    'coalesce(es.send_time,time ''21:00'') reminder_send_time',
    'coalesce(es.send_time,time ''21:00'') reminder_send_time, coalesce(es.reminder_days_before,1) reminder_days_before');
  v_def := replace(v_def,
    'coalesce(es.offset_minutes,1440)',
    'coalesce(es.send_time,time ''21:00''), coalesce(es.reminder_days_before,1)');
  v_def := replace(v_def,'r.service_date - 1 + r.reminder_send_time','r.service_date - r.reminder_days_before + r.reminder_send_time');
  v_def := replace(v_def,'::date - 1 + r.reminder_send_time','::date - r.reminder_days_before + r.reminder_send_time');
  v_def := replace(v_def,'BETWEEN today+1 AND today+8','BETWEEN today AND today+38');
  v_old := substring(v_def from position(' IF extract(hour FROM stamp AT TIME ZONE ''Europe/Paris'') BETWEEN 9 AND 20 THEN' in v_def)
    for position(' -- Recover requests lost after commit' in v_def) - position(' IF extract(hour FROM stamp AT TIME ZONE ''Europe/Paris'') BETWEEN 9 AND 20 THEN' in v_def));
  IF v_old IS NOT NULL AND length(v_old) > 0 THEN v_def := replace(v_def,v_old,''); END IF;
  EXECUTE v_def;
END
$migration$;
