# Cláusulas Pétreas (CP)

Regras imutáveis do sistema que não podem ser alteradas.

!!! info "SSOT técnica"
    O contrato detalhado — qual arquivo faz cumprir cada CP, o que é convenção sem gate de CI,
    e as divergências vivas entre a cláusula e o código — está em
    [`v2/docs/specs/domain/clausulas-petreas.spec.md`](https://github.com/matheusnorjosa/aprender_sistema/blob/main/v2/docs/specs/domain/clausulas-petreas.spec.md).
    Esta página é o resumo legível. Em caso de conflito, a spec vence.

## CP-01: REQUIRE_DOCKER=1

- **v2 DEVE rodar APENAS em Docker**
- Validação obrigatória em `config/settings.py`
- v1 pode rodar local (legacy), mas v2 = Docker obrigatório

## CP-02: Política de Aprovação Manual

Ver [Política de Aprovação (PA)](politica-aprovacao.md).

- Sem auto-aprovação para fluxo SUPER
- Aprovam: o superuser, a **Gerente da Superintendência** (vínculo) e quem trabalha no **DAT ou no
  Controle** como Equipe ou Gerente (pacote do perfil da gerência; decisões do dono de 02/10, nº 16, e de
  06/10, D1; PR 10 e PR 11) (PA-02). Nenhum grupo dá o poder de aprovar
- Ninguém decide a própria solicitação nem a de pessoa cuja conta alterou nos últimos 30 dias
  (o superuser só como break-glass registrado)
- Integrações só executam após aprovação

!!! success "Autoridade imutável pelo import (#1610, resolvido)"
    O import de usuários só concede grupo pelo superusuário, e o vínculo que dá a aprovação
    (GERENTE na Superintendência, EQUIPE/GERENTE na gerência DAT) só nasce pelo superusuário.
    Detalhe em [PA-02](politica-aprovacao.md#pa-02-perfil-exigido).

## CP-03: Regras de Disponibilidade

Ver [Regras de Disponibilidade (RD)](regras-disponibilidade.md).

- Não-sobreposição de eventos, salvo o choque de horário que **avisa e salva com confirmação**
  (online no fluxo SUPER; presencial na mesma cidade com projetos diferentes)
- Bloqueios totais (T) e parciais (P)
- Buffer de deslocamento (D)
- Decisão do dono de 02/12/2026: "mesma pessoa, mesmo horário, mesmo município, projetos
  diferentes: o sistema avisa ('isto parece um combo; confirma?') e deixa salvar"
- Decisão do dono de 07/12/2026, sobre o online: "no fluxo SUPER, ele avisa e deixa seguir para
  ser aprovado ou não pela gerência. no fluxo NÃO_SUPER não deixa acontecer quando forem no mesmo
  horarios no mesmo dia"; um online e um presencial: "para fluxo SUPER, avisa e vai para
  aprovação. Para fluxo NAO_SUPER, barra"; alcance: "Para projetos diferentes e projetos iguais";
  NAO_SUPER presencial confirmado: "Aprovado, com marca"
- Não há limite de horas por dia na agenda: desde 05/10/2026 o RD-05 é só o teto por evento da
  contagem de horas de formação e o motor não emite mais o conflito M

## CP-04: Workflow de Sub-Agents

Ordem obrigatória para agentes autônomos:

1. **Entender** → Ler código, docs, issues
2. **Planejar** → Escrever plano passo a passo
3. **Implementar** → PRs pequenos e atômicos
4. **Testar** → Testes unitários/integração/E2E
5. **Infra** → Docker/CI/CD
6. **ETL** → Importação de dados
7. **UI/UX** → Templates/views

## CP-05: Nunca Tocar v1 Sem Aprovação

- v1 está congelado (tag: `v1-freeze`)
- Mudanças exigem branch específico e aprovação

## CP-06: Padrões de Commit e PR

**Commits**: `<type>(<scope>): <message>`

- Types: `feat`, `fix`, `chore`, `docs`, `test`, `refactor`

**Branches**: `<type>/<nome>`

**PRs**: Require 1+ approval, CI verde

## CP-07: Nunca Push Direto na main

- **Push direto na `main` é proibido** — sempre via branch + Pull Request
- Merge por **squash-merge** após CI verde
- Enforced por hook local `PreToolUse` (`.claude/settings.json` → `.claude/hooks/guardrails.py`, guarda `g1_push_main`) que bloqueia `git push origin main`
- O hook é versionado (desde a D3 de 2026-08-25, `.gitignore` abre exceção para `.claude/settings.json` e `.claude/hooks/`), então um clone novo o herda; ele só age dentro do harness do agente. O backstop autoritativo é o **ruleset de branch protection** da `main` no GitHub (PR obrigatório)

## CP-08: dev_tools Desabilitado em Produção

- **`apps.dev_tools` (seeds/backfills/cleanup) NÃO deve rodar em produção**
- Mecanismo: `config/settings.py` lê `INCLUDE_DEV_TOOLS` (default `"true"`) e só acrescenta `apps.dev_tools` ao `INSTALLED_APPS` quando ele resulta em `True` (bloco `if INCLUDE_DEV_TOOLS:`)
- **Default é `true`** (conveniência de dev), mas desde o #1466 há guard rígido em
  `config/settings.py` (bloco logo após a leitura da variável): quando `ENVIRONMENT == "production"`, `INCLUDE_DEV_TOOLS` é
  forçado a `False` **independentemente** da env var. Pedir `true` em produção emite warning e
  é ignorado — omitir a variável no `stack.env` deixou de violar a CP-08
- ⚠️ O guard casa `ENVIRONMENT` com a string exata `"production"`; um ambiente rotulado de
  outra forma volta a herdar o default `true`
