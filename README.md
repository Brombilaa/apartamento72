# Apartamento 72

App da casa do Léo e da Vitória: compras, gastos, contas, tarefas, metas e notas.
Site estático na **Vercel**, dados no **Supabase** (login por e-mail e senha, só vocês dois têm acesso, sincroniza em tempo real). Pode ser instalado no celular como app (PWA).

## Como funciona
- `index.html`: o app. É gerado a partir da versão do app no Claude por `scripts/sincronizar.py` (não edite à mão as linhas entre `<!-- ap72:vercel -->`).
- `supabase-db.js`: liga o app ao Supabase, com tela de login, cache local e tempo real.
- `config.js`: URL e chave pública (anon) do projeto Supabase.
- `supabase/schema.sql`: tabelas e regras de segurança. Rode uma vez no SQL Editor do Supabase.
- `vendor/supabase.js`: biblioteca oficial supabase-js 2.120.0 (cópia local, sem depender de CDN).
- `manifest.webmanifest`, `sw.js`, `icons/`: instalação no celular.

## Dados
Tudo fica na tabela `public.docs` (`col`, `id`, `data` em JSON). Para fazer backup: Supabase > Table Editor > docs > Export to CSV.
Quem pode entrar: e-mails na tabela `public.membros` e usuários criados em Authentication > Users.
