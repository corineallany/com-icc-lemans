alter table public.program_assignments
  add column if not exists is_active boolean not null default true;

create index if not exists program_assignments_program_active_idx
  on public.program_assignments (program_id, is_active);
