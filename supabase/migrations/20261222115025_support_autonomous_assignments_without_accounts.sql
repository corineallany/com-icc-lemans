alter table public.autonomous_service_assignments
  alter column user_id drop not null;

alter table public.autonomous_service_assignments
  add column member_id text references public.members(id) on delete set null;

update public.autonomous_service_assignments a
set member_id = m.id
from public.members m
where a.member_id is null
  and m.auth_user_id = a.user_id;

create unique index autonomous_service_assignments_slot_member_key
  on public.autonomous_service_assignments(slot_id, member_id)
  where member_id is not null;

alter table public.autonomous_service_assignments
  add constraint autonomous_service_assignments_has_person
  check (user_id is not null or member_id is not null);
