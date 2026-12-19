-- Retire the obsolete open-program-need notification flow.
-- Direct staff assignments remain unchanged; this trigger only emitted legacy
-- "places à couvrir" notifications to everyone in a pole.
DROP TRIGGER IF EXISTS trg_notify_open_program_need ON public.program_assignments;
DROP FUNCTION IF EXISTS public.notify_open_program_need();
