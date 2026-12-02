# BP & Clariens | Definições de negócio

Página única (`index.html`) publicada no GitHub Pages, com dados num projeto Supabase.

- Login por e-mail e senha (Supabase Auth). Só e-mails cadastrados na tabela `bp_allowed` leem e gravam dados.
- Dados: `bp_state` (estado atual), `bp_audit` (histórico) e bucket privado `bp-docs` (anexos).
- Estrutura do banco: `supabase/01_schema.sql`.
- A URL do projeto e a chave publicável (anon) ficam no `index.html`. Essas duas são públicas por natureza; a proteção vem das regras de acesso (RLS) do banco.

Solução paliativa enquanto a base definitiva não é criada no ambiente da Clariens.
