-- God in World - tabelas do aplicativo desktop (sincronizadas com o Supabase)
-- site_chats: conversas do app por usuario/sessao
-- app_memories: memorias do app desktop (escopo "desktop")

create table if not exists public.site_chats (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  session_id text not null,
  title text not null default '',
  created_at bigint not null,
  updated_at bigint not null,
  unique (user_id, session_id)
);

create index if not exists site_chats_user_idx on public.site_chats (user_id, updated_at desc);

create table if not exists public.app_memories (
  id text primary key,
  scope text not null default 'desktop',
  content text not null,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists app_memories_scope_idx on public.app_memories (scope, updated_at desc);

alter table public.site_chats enable row level security;
alter table public.app_memories enable row level security;

revoke all on table public.site_chats from anon, authenticated;
revoke all on table public.app_memories from anon, authenticated;

grant all on table public.site_chats to service_role;
grant all on table public.app_memories to service_role;
