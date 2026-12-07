-- Apartamento 72: banco de dados no Supabase
-- Cole tudo isto no SQL Editor do Supabase e clique em "Run".
-- Antes, troque os dois e-mails no fim do arquivo pelos e-mails do Léo e da Vitória.

-- Todos os dados do app ficam numa tabela só: col = coleção (compras, gastos...), id = item, data = conteúdo.
create table if not exists public.docs (
  col        text not null,
  id         text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (col, id)
);

-- Quem pode usar o app (só os e-mails desta lista).
create table if not exists public.membros (
  email text primary key
);

create or replace function public.eh_membro()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.membros where email = lower(auth.jwt() ->> 'email'));
$$;
revoke all on function public.eh_membro() from public, anon;
grant execute on function public.eh_membro() to authenticated;

create or replace function public.docs_carimbo()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists docs_carimbo on public.docs;
create trigger docs_carimbo before insert or update on public.docs
  for each row execute function public.docs_carimbo();

-- Segurança: ninguém de fora lê ou escreve nada.
alter table public.docs    enable row level security;
alter table public.membros enable row level security;
revoke all on public.docs, public.membros from anon;
grant select, insert, update, delete on public.docs to authenticated;

drop policy if exists "membros leem"    on public.docs;
drop policy if exists "membros criam"   on public.docs;
drop policy if exists "membros editam"  on public.docs;
drop policy if exists "membros apagam"  on public.docs;
create policy "membros leem"   on public.docs for select to authenticated using (public.eh_membro());
create policy "membros criam"  on public.docs for insert to authenticated with check (public.eh_membro());
create policy "membros editam" on public.docs for update to authenticated using (public.eh_membro()) with check (public.eh_membro());
create policy "membros apagam" on public.docs for delete to authenticated using (public.eh_membro());

-- Tempo real: avisa o celular do outro quando algo muda.
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- Configuração inicial da casa.
insert into public.docs (col, id, data) values
  ('config', 'casa', '{"a":"Léo","b":"Vitória","pa":50}')
on conflict (col, id) do nothing;

-- >>> TROQUE pelos e-mails de vocês dois (em minúsculas) <<<
insert into public.membros (email) values
  (lower('EMAIL_DO_LEO@exemplo.com')),
  (lower('EMAIL_DA_VITORIA@exemplo.com'))
on conflict do nothing;

-- Quem é quem no app: 'a' = primeira pessoa (Léo), 'b' = segunda (Vitória).
alter table public.membros add column if not exists pessoa text check (pessoa in ('a','b'));
create or replace function public.minha_pessoa()
returns text language sql stable security definer set search_path = ''
as $$ select pessoa from public.membros where email = lower(auth.jwt() ->> 'email'); $$;
-- Ex.: insert into public.membros (email, pessoa) values ('email@exemplo.com','a') on conflict (email) do update set pessoa = excluded.pessoa;

-- Contas fixas pessoais (col 'contas' com data.dono = 'a' ou 'b'): os dois veem,
-- mas só o dono cria, edita ou apaga. Contas sem dono são da casa (os dois mexem).
create or replace function public.pode_mexer_conta(col text, data jsonb)
returns boolean language sql stable set search_path = ''
as $$
  select col <> 'contas'
      or coalesce(data->>'dono','') = ''
      or data->>'dono' = public.minha_pessoa();
$$;
revoke all on function public.pode_mexer_conta(text, jsonb) from public, anon;
grant execute on function public.pode_mexer_conta(text, jsonb) to authenticated;
drop policy if exists "contas pessoais: so o dono cria"  on public.docs;
drop policy if exists "contas pessoais: so o dono edita" on public.docs;
drop policy if exists "contas pessoais: so o dono apaga" on public.docs;
create policy "contas pessoais: so o dono cria" on public.docs as restrictive
  for insert to authenticated with check (public.pode_mexer_conta(col, data));
create policy "contas pessoais: so o dono edita" on public.docs as restrictive
  for update to authenticated using (public.pode_mexer_conta(col, data)) with check (public.pode_mexer_conta(col, data));
create policy "contas pessoais: so o dono apaga" on public.docs as restrictive
  for delete to authenticated using (public.pode_mexer_conta(col, data));

-- Arquivos PDF das notas (contratos e documentos). Bucket privado "documentos":
-- só PDF, até 10 MB por arquivo, e só os membros do app leem, enviam ou apagam.
-- Os arquivos ficam em notas/<id da nota>/...; a nota guarda a lista em data.arquivos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "documentos: membros leem"  on storage.objects;
drop policy if exists "documentos: membros enviam" on storage.objects;
drop policy if exists "documentos: membros apagam" on storage.objects;
create policy "documentos: membros leem"   on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.eh_membro());
create policy "documentos: membros enviam" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and public.eh_membro());
create policy "documentos: membros apagam" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and public.eh_membro());
