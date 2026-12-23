-- 업무 챙김 — 📊 학급 성적(회차마다 과목·학생 점수를 한 줄 jsonb로). 학급 기록처럼 본인만 보기. 여러 번 실행해도 안전합니다.

-- 안전장치: 업무 챙김 전용 프로젝트에서만 실행
do $$
declare others text;
begin
  select string_agg(table_name, ', ' order by table_name) into others
  from information_schema.tables
  where table_schema = 'public'
    and obj_description(format('public.%I', table_name)::regclass, 'pg_class') is distinct from 'task-keeper';
  if others is not null then
    raise exception '다른 앱이 쓰고 있는 프로젝트입니다 (이미 있는 표: %). 업무 챙김용으로 새로 만든 빈 프로젝트의 SQL Editor에서 실행하세요. 아무것도 바뀌지 않았습니다.', others;
  end if;
end $$;

create table if not exists public.class_exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,                          -- 회차 이름 (예: 1학기 중간)
  day date not null default current_date,      -- 시험 날짜(순서용)
  subjects jsonb not null default '[]'::jsonb,  -- ["국어", "수학", …]
  rows jsonb not null default '[]'::jsonb,      -- [{ student_id, number, name, scores: { 국어: 87 } }]
  created_at timestamptz not null default now()
);
comment on table public.class_exams is 'task-keeper';
create index if not exists class_exams_user_idx on public.class_exams (user_id, day);
alter table public.class_exams enable row level security;
drop policy if exists owner_all on public.class_exams;
create policy owner_all on public.class_exams for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());
