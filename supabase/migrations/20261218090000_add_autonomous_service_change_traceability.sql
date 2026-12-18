create table if not exists public.autonomous_service_change_log (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.autonomous_service_periods(id) on delete cascade,
  slot_id uuid references public.autonomous_service_slots(id) on delete set null,
  assignment_id uuid,
  actor_id uuid,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

alter table public.autonomous_service_change_log enable row level security;

drop policy if exists autonomous_service_change_log_read on public.autonomous_service_change_log;
create policy autonomous_service_change_log_read on public.autonomous_service_change_log
for select to authenticated
using (
  exists (
    select 1 from public.autonomous_service_periods p
    join public.autonomous_service_models m on m.id = p.model_id
    where p.id = autonomous_service_change_log.period_id
      and public.can_manage_autonomous_service(m.pole_id)
  )
);

drop policy if exists autonomous_service_change_log_insert on public.autonomous_service_change_log;
create policy autonomous_service_change_log_insert on public.autonomous_service_change_log
for insert to authenticated
with check (
  actor_id = (select auth.uid())
  and exists (
    select 1 from public.autonomous_service_periods p
    join public.autonomous_service_models m on m.id = p.model_id
    where p.id = autonomous_service_change_log.period_id
      and public.can_manage_autonomous_service(m.pole_id)
  )
);

create or replace function public.log_autonomous_service_assignment_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_action text;
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op = 'INSERT' then
    v_action := 'person_added';
    v_before := null;
    v_after := jsonb_build_object('user_id', new.user_id, 'status', new.status);
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    v_action := case when new.status = 'withdrawn' then 'person_removed' else 'assignment_updated' end;
    v_before := jsonb_build_object('user_id', old.user_id, 'status', old.status);
    v_after := jsonb_build_object('user_id', new.user_id, 'status', new.status);
  else
    return new;
  end if;

  insert into public.autonomous_service_change_log(period_id, slot_id, assignment_id, actor_id, action, before_data, after_data)
  values (new.period_id, new.slot_id, new.id, auth.uid(), v_action, v_before, v_after);
  return new;
end;
$$;

drop trigger if exists autonomous_service_assignment_audit on public.autonomous_service_assignments;
create trigger autonomous_service_assignment_audit
after insert or update on public.autonomous_service_assignments
for each row execute function public.log_autonomous_service_assignment_change();

create or replace function public.log_autonomous_service_slot_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if old.notes is distinct from new.notes then
    insert into public.autonomous_service_change_log(period_id, slot_id, actor_id, action, before_data, after_data)
    values (
      new.period_id, new.id, auth.uid(), 'instructions_updated',
      jsonb_build_object('notes', old.notes),
      jsonb_build_object('notes', new.notes)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists autonomous_service_slot_audit on public.autonomous_service_slots;
create trigger autonomous_service_slot_audit
after update on public.autonomous_service_slots
for each row execute function public.log_autonomous_service_slot_change();

grant select, insert on public.autonomous_service_change_log to authenticated;
