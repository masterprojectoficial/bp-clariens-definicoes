-- BP & Clariens | Definições de negócio — estrutura do banco (Supabase)
-- Cole no SQL Editor do projeto e clique em Run.

-- 1) Quem pode acessar: só e-mails desta lista leem e gravam dados.
create table if not exists public.bp_allowed (
  email text primary key check (email = lower(email)),
  name  text,
  added_at timestamptz not null default now()
);

create or replace function public.bp_is_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.bp_allowed
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.bp_is_allowed() from public;
grant execute on function public.bp_is_allowed() to authenticated;

-- 2) Estado atual (áreas, descritivos, ações, documentos, lixeira) em um registro.
create table if not exists public.bp_state (
  id text primary key default 'main',
  json text not null,
  rev text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

-- 3) Histórico de alterações, em blocos por sessão de edição.
create table if not exists public.bp_audit (
  id text primary key,
  events jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

alter table public.bp_allowed enable row level security;
alter table public.bp_state   enable row level security;
alter table public.bp_audit   enable row level security;

drop policy if exists "bp_allowed: ver o próprio acesso" on public.bp_allowed;
create policy "bp_allowed: ver o próprio acesso" on public.bp_allowed
  for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists "bp_state: ler" on public.bp_state;
create policy "bp_state: ler" on public.bp_state
  for select to authenticated using (public.bp_is_allowed());
drop policy if exists "bp_state: criar" on public.bp_state;
create policy "bp_state: criar" on public.bp_state
  for insert to authenticated with check (public.bp_is_allowed());
drop policy if exists "bp_state: alterar" on public.bp_state;
create policy "bp_state: alterar" on public.bp_state
  for update to authenticated using (public.bp_is_allowed()) with check (public.bp_is_allowed());

drop policy if exists "bp_audit: ler" on public.bp_audit;
create policy "bp_audit: ler" on public.bp_audit
  for select to authenticated using (public.bp_is_allowed());
drop policy if exists "bp_audit: criar" on public.bp_audit;
create policy "bp_audit: criar" on public.bp_audit
  for insert to authenticated with check (public.bp_is_allowed());
drop policy if exists "bp_audit: alterar" on public.bp_audit;
create policy "bp_audit: alterar" on public.bp_audit
  for update to authenticated using (public.bp_is_allowed()) with check (public.bp_is_allowed());

-- 4) Atualização em tempo real entre usuários.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'bp_state') then
    alter publication supabase_realtime add table public.bp_state;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'bp_audit') then
    alter publication supabase_realtime add table public.bp_audit;
  end if;
end $$;

-- 5) Anexos (arquivos até 50 MB) em um bucket privado.
insert into storage.buckets (id, name, public, file_size_limit)
values ('bp-docs', 'bp-docs', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "bp-docs: ler" on storage.objects;
create policy "bp-docs: ler" on storage.objects
  for select to authenticated using (bucket_id = 'bp-docs' and public.bp_is_allowed());
drop policy if exists "bp-docs: enviar" on storage.objects;
create policy "bp-docs: enviar" on storage.objects
  for insert to authenticated with check (bucket_id = 'bp-docs' and public.bp_is_allowed());

-- 6) Libere os e-mails de quem vai usar (minúsculas). Exemplo:
-- insert into public.bp_allowed (email, name) values
--   ('pessoa@empresa.com.br', 'Nome da pessoa');
