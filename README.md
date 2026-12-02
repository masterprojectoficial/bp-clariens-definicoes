# BP & Clariens | Definições de negócio

Página única (`index.html`) + API (`api/bp.js`) para publicar na **Vercel**, com dados no MySQL do RDS da Master Project (banco `bp_clariens`).

## Como funciona
- Acesso aberto: quem tem o link lê e edita, sem login. Na primeira visita a página pede o nome da pessoa, que aparece no histórico.
- Dados: `bp_state` (estado atual, com controle de revisão para ninguém sobrescrever o outro), `bp_audit` (histórico) e `bp_files` (anexos até 4 MB).
- A página verifica alterações de outras pessoas a cada 8 segundos.
- Estrutura e comandos de administração: `db/schema.sql`.

## Variáveis de ambiente (Vercel → Settings → Environment Variables)
`BP_DB_HOST`, `BP_DB_PORT`, `BP_DB_USER`, `BP_DB_PASS`, `BP_DB_NAME`.
Os valores ficam fora do repositório.

Solução paliativa enquanto a base definitiva não é criada no ambiente da Clariens.
