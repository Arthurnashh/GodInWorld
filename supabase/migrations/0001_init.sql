-- God in World - web platform schema (Supabase / PostgreSQL)
-- Authentication, admin panel, web chat and memories.

create extension if not exists pgcrypto;

create table if not exists public.users (
  id text primary key,
  name text not null,
  email text not null unique,
  password_hash text not null,
  salt text not null,
  role text not null default 'user' check (role in ('admin', 'user')),
  plan text not null default 'free' check (plan in ('free', 'pro', 'team')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  notes text not null default '',
  created_at bigint not null,
  updated_at bigint not null,
  last_login_at bigint
);

create index if not exists users_created_at_idx on public.users (created_at desc);

create table if not exists public.sessions (
  token_hash text primary key,
  user_id text not null references public.users(id) on delete cascade,
  created_at bigint not null,
  expires_at bigint not null,
  last_seen_at bigint not null,
  user_agent text not null default '',
  ip text not null default ''
);

create index if not exists sessions_user_idx on public.sessions (user_id);
create index if not exists sessions_expires_idx on public.sessions (expires_at);

create table if not exists public.audit (
  id bigserial primary key,
  actor_id text,
  actor_email text not null default '',
  action text not null,
  target_id text,
  detail text not null default '',
  created_at bigint not null
);

create index if not exists audit_created_idx on public.audit (created_at desc);

create table if not exists public.chats (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  title text not null default 'Novo chat',
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists chats_user_idx on public.chats (user_id, updated_at desc);

create table if not exists public.messages (
  id text primary key,
  chat_id text not null references public.chats(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null default '',
  reasoning text not null default '',
  sources text not null default '[]',
  error text not null default '',
  created_at bigint not null
);

create index if not exists messages_chat_idx on public.messages (chat_id, created_at, id);

create table if not exists public.memories (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  content text not null,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists memories_user_idx on public.memories (user_id, updated_at desc);

-- Only the server (service_role) touches these tables. No public/anon access.
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.audit enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.memories enable row level security;

revoke all on table public.users from anon, authenticated;
revoke all on table public.sessions from anon, authenticated;
revoke all on table public.audit from anon, authenticated;
revoke all on table public.chats from anon, authenticated;
revoke all on table public.messages from anon, authenticated;
revoke all on table public.memories from anon, authenticated;
revoke all on sequence public.audit_id_seq from anon, authenticated;

grant all on table public.users to service_role;
grant all on table public.sessions to service_role;
grant all on table public.audit to service_role;
grant all on table public.chats to service_role;
grant all on table public.messages to service_role;
grant all on table public.memories to service_role;
grant all on sequence public.audit_id_seq to service_role;
