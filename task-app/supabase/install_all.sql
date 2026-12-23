-- 업무 챙김 한 번에 설치 (schema.sql + schema_phase2.sql + schema_public.sql + schema_links.sql + schema_mcp.sql + schema_push.sql + schema_notes.sql + schema_today.sql + schema_throw.sql + schema_class.sql + schema_planner.sql + schema_files.sql + schema_look.sql + schema_seating.sql + schema_classimg.sql + schema_grades.sql + 관리자 이메일 등록)
-- 업무 챙김용 새 Supabase 프로젝트의 SQL Editor에 전체를 붙여넣고 Run 한 번. 여러 번 실행해도 안전합니다.
-- (GitHub 배포 작업이 배포할 때마다 이 파일을 자동으로 실행합니다.)
-- ※ schema*.sql 을 고치면 이 파일도 같이 고쳐야 합니다.

-- 업무 놓침 방지 앱 (1단계 MVP) — Supabase 스키마
-- 새 Supabase 프로젝트의 SQL Editor에 이 파일 전체를 붙여넣고 한 번 실행합니다.
-- 여러 번 실행해도 안전하도록 if not exists / or replace 를 씁니다.

-- 안전장치: 업무 챙김 전용 프로젝트에서만 실행됩니다.
-- 새싹책방·양궁 성장일지 등 다른 앱의 표가 하나라도 있는 프로젝트라면 아무것도 바꾸지 않고 멈춥니다.
-- (업무 챙김이 만든 표에는 'task-keeper' 표시를 달아 두고, 표시 없는 표가 있으면 다른 앱으로 봅니다.
--  이름이 같은 표가 우연히 있어도 표시가 없으므로 멈춥니다.)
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

alter database postgres set timezone to 'Asia/Seoul';

-- ─────────────────────────────────────────────
-- 0. 본인 계정만 허용
-- ─────────────────────────────────────────────
-- 이 표에 들어 있는 이메일로 로그인한 사람만 데이터를 읽고 쓸 수 있습니다.
-- 설치 후 아래 한 줄을 본인 이메일로 바꿔 실행하세요.
--   insert into public.allowed_emails (email) values ('본인@gmail.com');
create table if not exists public.allowed_emails (
  email text primary key
);
comment on table public.allowed_emails is 'task-keeper';
alter table public.allowed_emails enable row level security;
-- 정책을 만들지 않으므로 앱에서는 이 표를 읽을 수 없고, 아래 함수만 확인합니다.

create or replace function public.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ─────────────────────────────────────────────
-- 1. 분류
-- ─────────────────────────────────────────────
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  color text not null default '#4f7cff',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 2. 업무
-- ─────────────────────────────────────────────
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  -- 분류 삭제 시 업무를 다른 분류로 먼저 옮기도록 restrict
  category_id uuid not null references public.categories (id) on delete restrict,
  due_date date,
  status text not null default 'active' check (status in ('active', 'done')),
  next_action text not null default '',
  latest_note text,
  last_activity_at timestamptz not null default now(),
  calendar_event_id text,
  calendar_dirty boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  -- 진행 중인 업무에는 다음 행동이 비어 있으면 안 됨
  constraint active_task_has_next_action
    check (status <> 'active' or length(trim(next_action)) > 0)
);
create index if not exists tasks_user_status_idx on public.tasks (user_id, status);

-- ─────────────────────────────────────────────
-- 3. 단계
-- ─────────────────────────────────────────────
create table if not exists public.steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  position int not null default 0,
  title text not null check (length(trim(title)) > 0),
  due_date date,
  done boolean not null default false,
  done_at timestamptz,
  calendar_event_id text
);
create index if not exists steps_task_idx on public.steps (task_id, position);

-- ─────────────────────────────────────────────
-- 4. 활동 기록
-- ─────────────────────────────────────────────
create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('create', 'check', 'note', 'edit', 'complete')),
  content text
);
create index if not exists activity_task_idx on public.activity_log (task_id, at desc);

-- ─────────────────────────────────────────────
-- 5. 설정 (방치 기준일 등)
-- ─────────────────────────────────────────────
create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  neglect_days int not null default 3 check (neglect_days between 1 and 60),
  calendar_steps boolean not null default true
);

-- ─────────────────────────────────────────────
-- 6. 구글 갱신 토큰 (캘린더 연동용)
-- ─────────────────────────────────────────────
create table if not exists public.google_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 7. 행 단위 보안: 본인 행만, 허용된 이메일만
-- ─────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['categories', 'tasks', 'steps', 'activity_log', 'settings', 'google_tokens']
  loop
    execute format('comment on table public.%I is %L', t, 'task-keeper');
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all
         using (user_id = auth.uid() and public.is_allowed())
         with check (user_id = auth.uid() and public.is_allowed())', t);
  end loop;
end $$;

-- ─────────────────────────────────────────────
-- 8. 주 1회 백업 예약 (선택)
-- ─────────────────────────────────────────────
-- Edge Function `weekly-backup` 배포 후, 대시보드 Database → Extensions 에서
-- pg_cron, pg_net 을 켜고 아래를 본인 값으로 바꿔 실행하세요.
-- (<PROJECT_REF>, <BACKUP_SECRET> 은 README 참고)
--
-- select cron.schedule(
--   'weekly-backup',
--   '0 18 * * 0',   -- 매주 일요일 18:00 UTC = 월요일 03:00 KST
--   $$ select net.http_post(
--        url := 'https://<PROJECT_REF>.supabase.co/functions/v1/weekly-backup',
--        headers := jsonb_build_object('x-backup-secret', '<BACKUP_SECRET>')
--      ) $$
-- );

-- 업무 챙김 2단계 — schema.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 한 번 실행합니다.
-- 여러 번 실행해도 안전합니다.

-- 안전장치: 업무 챙김 전용 프로젝트에서만 실행됩니다.
-- 새싹책방·양궁 성장일지 등 다른 앱의 표가 하나라도 있는 프로젝트라면 아무것도 바꾸지 않고 멈춥니다.
-- (업무 챙김이 만든 표에는 'task-keeper' 표시를 달아 두고, 표시 없는 표가 있으면 다른 앱으로 봅니다.
--  이름이 같은 표가 우연히 있어도 표시가 없으므로 멈춥니다.)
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

-- ─────────────────────────────────────────────
-- 1. 공 넘겨놓은 일 (결재·회신 대기)
-- ─────────────────────────────────────────────
alter table public.tasks
  add column if not exists waiting_on text,          -- 누구/무엇을 기다리는지 (예: 교감 결재)
  add column if not exists waiting_since timestamptz; -- 공을 넘긴 시각

alter table public.activity_log drop constraint if exists activity_log_kind_check;
alter table public.activity_log add constraint activity_log_kind_check
  check (kind in ('create', 'check', 'note', 'edit', 'complete', 'wait', 'reply'));

-- ─────────────────────────────────────────────
-- 2. 설정 추가
-- ─────────────────────────────────────────────
alter table public.settings
  add column if not exists waiting_days int not null default 3 check (waiting_days between 1 and 60),
  add column if not exists gmail_label text not null default '업무',
  add column if not exists widget_token text unique,
  -- 종 시간표: [{ "period": 1, "start": "09:00", "end": "09:45" }, ...]
  add column if not exists bell_schedule jsonb not null default '[
    {"period": 1, "start": "09:00", "end": "09:45"},
    {"period": 2, "start": "09:55", "end": "10:40"},
    {"period": 3, "start": "10:50", "end": "11:35"},
    {"period": 4, "start": "11:45", "end": "12:30"},
    {"period": 5, "start": "13:30", "end": "14:15"},
    {"period": 6, "start": "14:25", "end": "15:10"},
    {"period": 7, "start": "15:20", "end": "16:05"}
  ]'::jsonb,
  -- 수업이 있는 교시: { "1": [1, 3], "2": [2, 4, 5], ... }  (1=월 … 5=금)
  add column if not exists timetable jsonb not null default '{}'::jsonb,
  add column if not exists templates_seeded boolean not null default false;

-- ─────────────────────────────────────────────
-- 3. 자주 하는 업무 템플릿
-- ─────────────────────────────────────────────
create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  category_id uuid references public.categories (id) on delete set null,
  -- [{ "title": "견적 받기", "offset_days": -7 }]  offset_days = 최종 마감 기준 며칠 전(음수)/후
  steps jsonb not null default '[]'::jsonb,
  next_action text,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 4. 받은 제안함 (Gmail 라벨에서 가져온 메일 → AI가 만든 업무 제안)
-- ─────────────────────────────────────────────
create table if not exists public.inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null default 'gmail',
  source_id text not null,        -- Gmail 메시지 ID (중복 가져오기 방지)
  subject text,
  sender text,
  received_at timestamptz,
  proposal jsonb,                 -- AI가 뽑은 업무 제안
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (user_id, source, source_id)
);

-- ─────────────────────────────────────────────
-- 5. 주간 회고 기록
-- ─────────────────────────────────────────────
create table if not exists public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  week_start date not null,
  summary text not null,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);

-- ─────────────────────────────────────────────
-- 6. 행 단위 보안
-- ─────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['templates', 'inbox', 'weekly_reviews']
  loop
    execute format('comment on table public.%I is %L', t, 'task-keeper');
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all
         using (user_id = auth.uid() and public.is_allowed())
         with check (user_id = auth.uid() and public.is_allowed())', t);
  end loop;
end $$;

-- ─────────────────────────────────────────────
-- 7. Gmail 주기적 확인 예약 (선택)
-- ─────────────────────────────────────────────
-- gmail-import 함수 배포 후 pg_cron, pg_net 을 켜고 본인 값으로 바꿔 실행.
-- 매시 정각에 라벨 메일을 확인합니다. 새 메일이 있을 때만 AI를 부르므로 비용은 메일 수에 비례합니다.
--
-- select cron.schedule(
--   'gmail-import',
--   '0 * * * *',
--   $$ select net.http_post(
--        url := 'https://<PROJECT_REF>.supabase.co/functions/v1/gmail-import',
--        headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>')
--      ) $$
-- );

-- 업무 챙김 3 — 범용 배포용 (schema.sql, schema_phase2.sql 다음에 실행). 여러 번 실행해도 안전합니다.
--  · 누구나 구글 로그인으로 가입 (관리자가 가입을 닫을 수도 있음)
--  · allowed_emails 는 이제 '관리자 이메일' 목록
--  · 서버는 AI를 부르지 않음 (AI 도움받기는 사용자가 복사·붙여넣기, 또는 자기 API 키로 자기 기기에서)
--  · 고급 구글 연동(캘린더 즉시 반영·Gmail)은 관리자 또는 관리자가 켜 준 사용자만
--  · 캘린더 구독 링크(구글 심사 없이 마감을 구글 캘린더에 표시)

-- 안전장치: 업무 챙김 전용 프로젝트에서만 실행 (schema.sql 과 같은 규칙)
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

-- ─────────────────────────────────────────────
-- 1. 앱 전체 설정 (한 줄짜리)
-- ─────────────────────────────────────────────
create table if not exists public.app_config (
  id int primary key default 1 check (id = 1),
  signup_open boolean not null default true
);
insert into public.app_config (id) values (1) on conflict do nothing;
comment on table public.app_config is 'task-keeper';
alter table public.app_config enable row level security;
-- 정책 없음: 아래 함수로만 읽고 바꿈

-- ─────────────────────────────────────────────
-- 2. 사용자 프로필 (관리자가 켜 주는 기능 표시)
-- ─────────────────────────────────────────────
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  google_advanced boolean not null default false,
  created_at timestamptz not null default now()
);
comment on table public.profiles is 'task-keeper';
alter table public.profiles enable row level security;
drop policy if exists own_read on public.profiles;
create policy own_read on public.profiles for select using (user_id = auth.uid());
-- 쓰기 정책 없음: 사용자가 자기 권한을 스스로 켤 수 없음 (아래 함수로만 변경)

alter table public.settings add column if not exists calendar_token text unique;

-- 받은 제안함: 메일 본문 보관 (초안은 앱에서 만듦)
alter table public.inbox add column if not exists body text;

-- 예전 버전(서버 AI) 정리
alter table public.profiles drop column if exists ai_enabled;
drop function if exists public.ai_allowed();
drop function if exists public.admin_set_user_flags(text, boolean, boolean);

-- ─────────────────────────────────────────────
-- 3. 권한 판단 함수
-- ─────────────────────────────────────────────
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 앱을 쓸 수 있는가: 관리자, 이미 가입한 사람, 또는 가입이 열려 있을 때 이메일이 있는 로그인 사용자
create or replace function public.is_allowed()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and coalesce(auth.jwt() ->> 'email', '') <> ''
    and (
      public.is_admin()
      or exists (select 1 from public.profiles where user_id = auth.uid())
      or coalesce((select signup_open from public.app_config where id = 1), true)
    );
$$;

create or replace function public.google_advanced_allowed()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or exists (select 1 from public.profiles where user_id = auth.uid() and google_advanced);
$$;

-- 로그인할 때 앱이 부름: 가입 처리 + 내 권한 돌려주기
create or replace function public.my_profile()
returns json language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if not public.is_allowed() then
    return json_build_object('allowed', false);
  end if;
  insert into public.profiles (user_id, email)
  values (auth.uid(), auth.jwt() ->> 'email')
  on conflict (user_id) do update set email = excluded.email
  returning * into p;
  return json_build_object(
    'allowed', true,
    'is_admin', public.is_admin(),
    'google_advanced', public.google_advanced_allowed()
  );
end $$;

-- ─────────────────────────────────────────────
-- 4. 관리자 기능
-- ─────────────────────────────────────────────
create or replace function public.admin_overview()
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return json_build_object(
    'signup_open', (select signup_open from public.app_config where id = 1),
    'users', coalesce((
      select json_agg(json_build_object(
        'email', p.email, 'google_advanced', p.google_advanced,
        'created_at', p.created_at,
        'active_tasks', (select count(*) from public.tasks t where t.user_id = p.user_id and t.status = 'active')
      ) order by p.created_at desc)
      from public.profiles p), '[]'::json)
  );
end $$;

create or replace function public.admin_set_signup_open(open boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.app_config set signup_open = open where id = 1;
end $$;

create or replace function public.admin_set_user_flags(target_email text, advanced boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.profiles set google_advanced = advanced
  where lower(email) = lower(target_email);
end $$;

-- 관리자 함수는 로그인 사용자만 부를 수 있게 (함수 안에서 관리자인지 다시 확인)
revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.admin_set_signup_open(boolean) from public, anon;
revoke execute on function public.admin_set_user_flags(text, boolean) from public, anon;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_set_signup_open(boolean) to authenticated;
grant execute on function public.admin_set_user_flags(text, boolean) to authenticated;

-- 업무 챙김 4 — 업무 연결(선후 관계). schema_public.sql 다음에 실행. 여러 번 실행해도 안전합니다.
-- "A를 끝내야 B를 할 수 있다" = from_task_id(A) → to_task_id(B)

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

create table if not exists public.task_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_task_id uuid not null references public.tasks (id) on delete cascade,
  to_task_id uuid not null references public.tasks (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (from_task_id, to_task_id),
  check (from_task_id <> to_task_id)
);
comment on table public.task_links is 'task-keeper';
alter table public.task_links enable row level security;
drop policy if exists owner_all on public.task_links;
create policy owner_all on public.task_links for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 업무 챙김 5 — AI 채팅 커넥터(MCP) 연결 키. schema_links.sql 다음에 실행. 여러 번 실행해도 안전합니다.
-- 키는 앱 설정 화면에서 사용자가 직접 만들고, 서버 함수(mcp)만 이 키로 주인을 찾습니다.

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

alter table public.settings add column if not exists mcp_token text unique;

-- 업무 챙김 6 — 시간 알림(웹 푸시). schema_mcp.sql 다음에 실행. 여러 번 실행해도 안전합니다.
-- 정해 둔 시간이 되면 서버(push 함수)가 1분마다 확인해서 휴대폰·컴퓨터로 알림을 보냅니다.
-- 1분마다 확인하는 예약 작업은 GitHub 배포 작업이 함수 주소에 맞춰 자동으로 등록합니다.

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

-- 알림을 받을 기기 (브라우저마다 하나)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now()
);
comment on table public.push_subscriptions is 'task-keeper';
alter table public.push_subscriptions enable row level security;
drop policy if exists owner_all on public.push_subscriptions;
create policy owner_all on public.push_subscriptions for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 알림 (업무에 딸린 것, 업무가 지워지면 같이 지워짐)
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  remind_at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.reminders is 'task-keeper';
create index if not exists reminders_due_idx on public.reminders (remind_at) where sent_at is null;
alter table public.reminders enable row level security;
drop policy if exists owner_all on public.reminders;
create policy owner_all on public.reminders for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 서버 전용 설정 (알림 서명 키 등). 정책이 없어서 앱에서는 읽을 수 없고 서버 함수만 씁니다.
create table if not exists public.server_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
comment on table public.server_config is 'task-keeper';
alter table public.server_config enable row level security;

-- 업무 챙김 7 — 생각 노트(업무에 관한 생각·원칙·아이디어·배운 점). schema_push.sql 다음에 실행. 여러 번 실행해도 안전합니다.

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

create table if not exists public.thoughts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  kind text not null default 'thought' check (kind in ('thought', 'principle', 'idea', 'lesson')),
  category_id uuid references public.categories (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.thoughts is 'task-keeper';
create index if not exists thoughts_user_idx on public.thoughts (user_id, created_at desc);
alter table public.thoughts enable row level security;
drop policy if exists owner_all on public.thoughts;
create policy owner_all on public.thoughts for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 업무 챙김 8 — 오늘 할 일(내가 따로 정리하는 오늘 목록). schema_notes.sql 다음에 실행. 여러 번 실행해도 안전합니다.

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

create table if not exists public.today_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  title text not null check (length(trim(title)) > 0),
  task_id uuid references public.tasks (id) on delete set null,
  done boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.today_items is 'task-keeper';
create index if not exists today_items_day_idx on public.today_items (user_id, day);
alter table public.today_items enable row level security;
drop policy if exists owner_all on public.today_items;
create policy owner_all on public.today_items for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 주간·월간 할 일과 공강(교시) 계획: scope=week 는 그 주 월요일, month 는 그 달 1일을 day 에 저장
alter table public.today_items add column if not exists scope text not null default 'day' check (scope in ('day', 'week', 'month'));
alter table public.today_items add column if not exists period int;

-- 업무 챙김 9 — 던져 둔 것(나중에 분류할 메모함). schema_today.sql 다음에 실행. 여러 번 실행해도 안전합니다.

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

create table if not exists public.throw_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  content text not null check (length(trim(content)) > 0),
  created_at timestamptz not null default now()
);
comment on table public.throw_items is 'task-keeper';
create index if not exists throw_items_user_idx on public.throw_items (user_id, created_at desc);
alter table public.throw_items enable row level security;
drop policy if exists owner_all on public.throw_items;
create policy owner_all on public.throw_items for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 업무 챙김 10 — 학급(담임): 명렬표, 조회·종례 전달사항, 출결, 특이사항. schema_throw.sql 다음에 실행. 여러 번 실행해도 안전합니다.
-- 학생 정보는 본인만 볼 수 있습니다(행 단위 보안). AI 채팅 커넥터로는 내보내지 않습니다. 탈퇴하면 함께 지워집니다.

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

-- 명렬표 (번호·이름만)
create table if not exists public.class_students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  number int not null check (number between 0 and 999),
  name text not null check (length(trim(name)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists class_students_user_idx on public.class_students (user_id, number);
comment on table public.class_students is 'task-keeper';
alter table public.class_students enable row level security;
drop policy if exists owner_all on public.class_students;
create policy owner_all on public.class_students for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 조회·종례 전달사항
create table if not exists public.class_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('morning', 'closing')),
  body text not null check (length(trim(body)) > 0),
  done boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists class_notices_day_idx on public.class_notices (user_id, day);
comment on table public.class_notices is 'task-keeper';
alter table public.class_notices enable row level security;
drop policy if exists owner_all on public.class_notices;
create policy owner_all on public.class_notices for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 출결 (결석·지각·조퇴·결과 × 질병·미인정·기타·출석인정)
create table if not exists public.class_attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id uuid not null references public.class_students (id) on delete cascade,
  day date not null,
  type text not null check (type in ('absent', 'late', 'early', 'result')),
  reason text not null default 'sick' check (reason in ('sick', 'unexcused', 'etc', 'approved')),
  memo text,
  created_at timestamptz not null default now(),
  unique (student_id, day, type)
);
create index if not exists class_attendance_day_idx on public.class_attendance (user_id, day);
comment on table public.class_attendance is 'task-keeper';
alter table public.class_attendance enable row level security;
drop policy if exists owner_all on public.class_attendance;
create policy owner_all on public.class_attendance for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 학생 특이사항
create table if not exists public.class_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id uuid not null references public.class_students (id) on delete cascade,
  day date not null,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index if not exists class_notes_idx on public.class_notes (user_id, day desc);
comment on table public.class_notes is 'task-keeper';
alter table public.class_notes enable row level security;
drop policy if exists owner_all on public.class_notes;
create policy owner_all on public.class_notes for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 학교 출결처리현황 양식용: 학번(전체), 지각·조퇴·결과 교시, 첨부서류
alter table public.class_students add column if not exists student_code text;
alter table public.class_attendance add column if not exists periods text;
alter table public.class_attendance add column if not exists docs text;

-- 업무 챙김 11 — 일지(플래너): 날짜마다 메모·교시별 기록(0~7교시)·하루 기록. schema_class.sql 다음에 실행. 여러 번 실행해도 안전합니다.
-- 체크리스트는 오늘 할 일(today_items)을 날짜별로 같이 씁니다.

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

create table if not exists public.planner_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  memo text not null default '',
  periods jsonb not null default '[]'::jsonb,
  reflection text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, day)
);
comment on table public.planner_days is 'task-keeper';
alter table public.planner_days enable row level security;
drop policy if exists owner_all on public.planner_days;
create policy owner_all on public.planner_days for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 업무 챙김 — 첨부(캡처 사진·파일). 업무나 던져 둔 것에 붙임. 파일은 비공개 저장소 task-files 의 "본인 ID/" 폴더에만. 여러 번 실행해도 안전합니다.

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

create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  throw_id uuid references public.throw_items (id) on delete set null,
  path text not null unique,          -- 저장소 안 위치: <user_id>/<무작위>.<확장자> (한글 이름은 저장소 키로 못 써서 name 에 따로)
  name text not null,                 -- 원래 파일 이름
  mime text not null default '',
  size int not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.attachments is 'task-keeper';
create index if not exists attachments_task_idx on public.attachments (task_id);
create index if not exists attachments_throw_idx on public.attachments (throw_id);
alter table public.attachments enable row level security;
drop policy if exists owner_all on public.attachments;
create policy owner_all on public.attachments for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 비공개 파일 저장소: 한 파일 20MB까지, 본인 폴더만 읽기·쓰기
-- (저장소 권한 문제로 실패해도 위의 표 설치는 그대로 되도록 따로 묶음. 배포 작업의 '첨부 저장소 확인' 단계가 결과를 보여 줌)
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('task-files', 'task-files', false, 20971520)
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

  drop policy if exists task_keeper_files_owner on storage.objects;
  create policy task_keeper_files_owner on storage.objects for all to authenticated
    using (bucket_id = 'task-files' and (storage.foldername(name))[1] = auth.uid()::text and public.is_allowed())
    with check (bucket_id = 'task-files' and (storage.foldername(name))[1] = auth.uid()::text and public.is_allowed());
exception when others then
  raise warning '첨부 저장소 준비 실패: %', sqlerrm;
end $$;

-- 업무 챙김 — 화면 꾸미기(강조색·글씨 크기·글씨 진하기·바탕) 설정 칸. 여러 번 실행해도 안전합니다.
alter table public.settings add column if not exists appearance jsonb not null default '{}'::jsonb;

-- 업무 챙김 — 🪑 자리 배치(학급). 설정·현재 배치·비밀 지정석·저장 기록을 한 줄(jsonb)로. 본인만 보기. 여러 번 실행해도 안전합니다.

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


create table if not exists public.class_seating (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,   -- { rows, cols, fillFront, useHistory, students, avoid, current, secret, records: [{ id, title, date, rows, cols, grid }] }
  updated_at timestamptz not null default now()
);
comment on table public.class_seating is 'task-keeper';
alter table public.class_seating enable row level security;
drop policy if exists owner_all on public.class_seating;
create policy owner_all on public.class_seating for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- 업무 챙김 — 학급 그림(조회·종례 전달사항, 학생 특이사항, 일지에 붙인 캡처). 파일은 비공개 저장소 task-files 의 "본인 ID/" 폴더에만(schema_files.sql). 본인만 봄. 여러 번 실행해도 안전합니다.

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

create table if not exists public.class_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('morning', 'closing', 'notes', 'planner')),
  day date not null,
  note_id uuid references public.class_notes (id) on delete cascade, -- 특이사항 그림이면 그 기록
  path text not null unique,
  name text not null,
  mime text not null default '',
  size int not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.class_images is 'task-keeper';
create index if not exists class_images_day_idx on public.class_images (user_id, kind, day);
create index if not exists class_images_note_idx on public.class_images (note_id);
alter table public.class_images enable row level security;
drop policy if exists owner_all on public.class_images;
create policy owner_all on public.class_images for all
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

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

-- 관리자 이메일 등록 (관리자는 가입 열기/닫기와 사용자별 고급 구글 연동을 관리)
insert into public.allowed_emails (email) values ('minable7@gmail.com'), ('minable17@gmail.com') on conflict do nothing;
