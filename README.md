# God in World - Web (Landing + Chat + Painel Admin)

Site oficial do **God in World** hospedado na **Vercel** com banco de dados **Supabase**.

## O que esta online

| Rota | Descricao |
|---|---|
| `/` | Landing page oficial (HTML/CSS/JS estatico) |
| `/chat/` | Chat web com IA, historico e memorias por conta |
| `/admin/` | Painel administrativo de contas, planos, sessoes e auditoria |
| `/__auth/*` | API de autenticacao (cadastro, login, logout, perfil) |
| `/__admin/*` | API administrativa (estatisticas, contas, auditoria) |
| `/__site/*` | API do chat (conversas, mensagens, memorias) |
| `/health` | Verificacao de saude do servico e do banco |

As rotas `/__auth`, `/__admin` e `/__site` sao reescritas pela Vercel para a funcao serverless `api/[...route].js`.

## Banco de dados (Supabase)

As migracoes ficam em `supabase/migrations/`. Tabelas criadas:

- `users` - contas, senha com scrypt, papel, plano, status e notas internas
- `sessions` - sessoes por cookie `inf_session` (token em hash SHA-256)
- `audit` - trilha de auditoria das acoes administrativas e de conta
- `chats` - conversas do chat web por usuario
- `messages` - mensagens das conversas
- `memories` - memorias do usuario usadas como contexto pela IA

RLS esta habilitado em todas as tabelas e o acesso publico (`anon`, `authenticated`) foi revogado. A API acessa o PostgREST usando `SUPABASE_SERVICE_ROLE_KEY`, sempre no servidor.

### Aplicar as migracoes

```bash
supabase link --project-ref <PROJECT_REF>
supabase db push
```

## Variaveis de ambiente na Vercel

| Nome | Descricao |
|---|---|
| `SUPABASE_URL` | URL do projeto Supabase (`https://<ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave `service_role` (secreta, somente servidor) |
| `GIWWEB_MODEL_NAME` | Opcional. Nome exibido do modelo (padrao `GodCoded 6.1`) |
| `GIWWEB_AI_ENDPOINT` | Opcional. Endpoint compativel com OpenAI (padrao Pollinations) |
| `GIWWEB_AI_MODEL` | Opcional. Modelo do provedor de IA |

## Desenvolvimento local

```bash
npm run dev
```

O `scripts/dev-server.mjs` carrega as variaveis de ambiente e simula os rewrites da Vercel na porta local.

## Estrutura

```
public/               landing, chat e admin (arquivos estaticos)
api/                  funcoes serverless (auth, admin, site e health)
lib/api-core.mjs      nucleo da API (auth, admin, chat, Supabase REST)
supabase/migrations/  schema SQL versionado
scripts/              servidor local e smoke test
vercel.json           rewrites, headers e funcoes
```
