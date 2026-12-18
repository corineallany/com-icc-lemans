-- Daily free-text tasks/consignes for each autonomous service date.
alter table public.autonomous_service_slots add column if not exists notes text;
