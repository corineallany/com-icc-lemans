-- One monthly planning per autonomous service, with a simple per-day task note.
alter table public.autonomous_service_slots
  add column if not exists notes text;

create or replace function public.prevent_duplicate_autonomous_service_month()
returns trigger
language plpgsql
as $$
declare
  target_month date;
begin
  target_month := date_trunc('month', coalesce(new.planning_month, new.starts_on)::date)::date;
  new.planning_month := target_month;

  perform pg_advisory_xact_lock(hashtext(new.model_id::text), hashtext(target_month::text));

  if exists (
    select 1
    from public.autonomous_service_periods p
    where p.model_id = new.model_id
      and p.planning_month = target_month
      and p.id is distinct from new.id
  ) then
    raise exception 'Un planning existe déjà pour ce service et ce mois. Ouvre-le pour le consulter ou le modifier.'
      using errcode = '23505';
  end if;

  return new;
end;
$$;

drop trigger if exists autonomous_service_month_unique_guard
  on public.autonomous_service_periods;

create trigger autonomous_service_month_unique_guard
before insert or update of model_id, planning_month, starts_on
on public.autonomous_service_periods
for each row
execute function public.prevent_duplicate_autonomous_service_month();
