create table public.studenthub_calendar_events (
  event_id text primary key,
  turma_id uuid not null references public.turmas(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  original_start timestamptz,
  meet_url text,
  cancelled boolean not null default false,
  reposicao boolean not null default false,
  synced_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (meet_url is null or meet_url ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$')
);
create index studenthub_calendar_turma_start on public.studenthub_calendar_events (turma_id, starts_at);
create index studenthub_calendar_start on public.studenthub_calendar_events (starts_at);
alter table public.studenthub_calendar_events enable row level security;
revoke all on public.studenthub_calendar_events from anon, authenticated;
grant select on public.studenthub_calendar_events to authenticated;
create policy studenthub_calendar_admin_read on public.studenthub_calendar_events
  for select to authenticated using ((select public.is_admin()));
create policy studenthub_calendar_student_read on public.studenthub_calendar_events
  for select to authenticated using (
    turma_id = (select public.minha_turma_id())
    and exists (select 1 from public.students s where s.id = (select auth.uid()) and s.enrollment_status = 'ativo')
  );
