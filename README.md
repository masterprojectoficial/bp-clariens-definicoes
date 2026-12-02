# BP & Clariens | Definições de negócio

Página única (`index.html`) + API (`api/bp.js`) para publicar na **Vercel**, com dados no MySQL do RDS da Master Project (banco `bp_clariens`).

## Como funciona
- Login por e-mail e senha. Só entra quem está na tabela `bp_users`; no primeiro acesso a pessoa clica em **Criar senha**.
- Dados: `bp_state` (estado atual, com controle de revisão para ninguém sobrescrever o outro), `bp_audit` (histórico) e `bp_files` (anexos até 4 MB).
- A página verifica alterações de outras pessoas a cada 8 segundos.
- Estrutura e comandos de administração: `db/schema.sql`.

## Variáveis de ambiente (Vercel → Settings → Environment Variables)
`BP_DB_HOST`, `BP_DB_PORT`, `BP_DB_USER`, `BP_DB_PASS`, `BP_DB_NAME`, `BP_JWT_SECRET`.
Os valores ficam fora do repositório.

Solução paliativa enquanto a base definitiva não é criada no ambiente da Clariens.
