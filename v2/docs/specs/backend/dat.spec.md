---
title: Módulo DAT
status: canonical
last_verified: 2026-12-18
verified_at_commit: 75d0efa3350f8887c6f1b4ed1d0d69d4f010ff29
sources_of_truth:
  - v2/backend/apps/core/services/controle_acoes_import.py
  - v2/backend/apps/core/models/dat_acao.py
  - v2/backend/apps/core/models/dat_cadastro.py
  - v2/backend/apps/core/models/dat_compra.py
  - v2/backend/apps/core/serializers/dat_module/dat_compra.py
  - v2/backend/apps/core/models/dat_coordenador.py
  - v2/backend/apps/core/models/dat_registro.py
  - v2/backend/apps/core/serializers/dat_registro.py
  - v2/backend/apps/core/management/commands/criar_registros_das_compras.py
  - v2/backend/apps/core/models/workflow.py
  - v2/backend/apps/core/views/dat_module.py
  - v2/backend/apps/core/views/dat.py
  - v2/backend/apps/core/views_controle_dat.py
  - v2/backend/apps/core/urls.py
  - v2/backend/apps/core/services/dat_cadastros_import.py
  - v2/backend/apps/core/services/dat_codigos.py
  - v2/backend/apps/core/services/dat_registro_split.py
  - v2/backend/apps/core/rbac/matrix.py
  - v2/backend/apps/core/rbac/policies.py
  - v2/backend/apps/core/views/feedback.py
  - v2/backend/apps/core/models/feedback.py
owner: backend
supersedes:
  - v2/docs/_archive/SPEC_DAT_REGISTROS.md
related:
  - v2/docs/specs/backend/rbac.spec.md
  - v2/docs/API_REFERENCE.md
  - v2/docs/RBAC_NAMING.md
---

# Módulo DAT

## Propósito

O módulo DAT (Departamento de Apoio Técnico/Tecnologia) gerencia o ciclo operacional de implantação dos projetos nos municípios: o acompanhamento da chegada do projeto (ações em 4 etapas), o cadastro de turmas/cursos nas plataformas externas **FORMAR** e **AVALIAR**, as formações/treinamentos dados aos professores, as compras de materiais e o cadastro dos coordenadores responsáveis. É o "back-office" transversal que dá suporte a todos os setores de produto.

No código convivem **dois conjuntos de models** com a mesma origem de dados (planilha DAT), mas finalidades diferentes — o que segue a distinção legacy×operacional do projeto:

- **Operacional (UI/CRUD via DRF):** `DATAcao`, `DATCadastro`, `DATCompra`, `DATCoordenador`/`DATArea`, `DATRegistro` (tabelas `core_dat_*`). É o que esta spec governa. (`DATFormacao` foi REMOVIDO — dead-code, ver #1978/deleção 2026-09-14; formação real vive em `PlanoFormacoes`.)
- **Legacy (histórico de import ETL):** `AcaoDAT` em [`workflow.py`](../../../backend/apps/core/models/workflow.py) (tabela `core_acao_dat`), com o enum de choices `TipoAcaoDAT` (`workflow.py`, `models.TextChoices` — **não é model**). Alimentado por importação por `external_hash`; não é o caminho de edição da UI nova. **`AcaoControle` foi REMOVIDO na Onda 1** (o import de ações — `POST /api/controle/import-acoes/` — grava em `DATAcao`): a tabela `core_acao_controle`, o endpoint legacy `/controle/acoes/`, o serializer e o admin foram apagados (ver [`docs/plans/PLANO_IMPORTS_ORFAOS.md`](../../plans/PLANO_IMPORTS_ORFAOS.md)).

## Fonte de verdade no código

Models operacionais (um arquivo por entidade):

- [`models/dat_acao.py`](../../../backend/apps/core/models/dat_acao.py) — `DATAcao` (ciclo de 4 etapas).
- [`models/dat_cadastro.py`](../../../backend/apps/core/models/dat_cadastro.py) — `DATCadastro` (FORMAR/AVALIAR).
- [`models/dat_compra.py`](../../../backend/apps/core/models/dat_compra.py) — `DATCompra` (materiais/estoque).
- [`models/dat_coordenador.py`](../../../backend/apps/core/models/dat_coordenador.py) — `DATArea` (referência) + `DATCoordenador`.
- [`models/dat_registro.py`](../../../backend/apps/core/models/dat_registro.py) — `DATRegistro` (acompanhamento de turmas FORMAR/AVALIAR; depende de `ProjetoGeral`).

Model legacy:

- [`models/workflow.py`](../../../backend/apps/core/models/workflow.py) — `AcaoDAT` + o enum `TipoAcaoDAT`.

ViewSets / Views:

- [`views/dat_module.py`](../../../backend/apps/core/views/dat_module.py) — `DATArea/DATCoordenador/DATAcao/DATCompra/DATCadastro` ViewSets.
- [`views/dat.py`](../../../backend/apps/core/views/dat.py) — `DATRegistroViewSet` + `ProjetoGeralViewSet`.
- [`views_controle_dat.py`](../../../backend/apps/core/views_controle_dat.py) — `DATAcoesListCreateView` (legacy `AcaoDAT`).

Roteamento: [`urls.py`](../../../backend/apps/core/urls.py). Serviço de import legacy: [`services/dat_cadastros_import.py`](../../../backend/apps/core/services/dat_cadastros_import.py).

## Contratos e invariantes

- **Unicidade (constraints de BD, não podem ser violadas):**
  - `DATAcao`: único por `(municipio, projeto, ano)` — `unique_dat_acao_municipio_projeto_ano`, `nulls_distinct=False` (migration 0092): um ciclo de ação por **ano** (cohort anual, decisão B). O `ano` é derivado da data da reunião no import (fallback entrega→carta→contato); `ano=NULL` = pendente (um só por par).
  - `DATCadastro`: único por `(municipio, projeto_geral, plataforma, ano)` — `unique_dat_cadastro_mun_proj_plat_ano`, `nulls_distinct=False` (migration 0093): um cadastro por plataforma/**ano**. O `ano` é derivado da 1ª etapa com data no import (fallback etapa1→4); `ano=NULL` = pendente.
  - `DATRegistro`: único por `(municipio, projeto_geral, projeto, ano)` — `unique_dat_registro_municipio_projeto_ano`, `nulls_distinct=False` (Postgres `NULLS NOT DISTINCT`, migration 0091): um registro por par/**ano de uso**, e **um só pendente** (`ano=NULL`) por par. `external_hash` é unique (idempotência de import).
  - `AcaoDAT` (legacy): `external_hash` unique = `SHA1(municipio_id|projeto_id|tipo_acao|responsavel_id)`.
- **Campos derivados em `DATRegistro.save()`:** `usa_avaliar` espelha `projeto_geral.usa_avaliar`; se `usa_avaliar=False`, os 3 status AVALIAR viram `nao_aplicavel`. UI/import nunca devem gravar esses campos manualmente.
- **`nr_codigos` = SOMA por linha de compra, por ano de uso (cohort anual)** (contrato v5, `services/dat_codigos.py`): das `DATCompra` do par `(municipio, projeto)` com `conta_para_codigos=True` **e `ano_uso = registro.ano`** — cada ano tem seu número (não soma 2026 + 2027 + sem-ano no mesmo balde); `registro.ano=None` é o **bucket pendente**, conta só as compras `ano_uso IS NULL` (NÃO_CLASSIFICADO). `ceil` **por compra** em Decimal, por kit (`tipo=Aluno` → `ceil(qtde/divisor_aluno)`, `tipo=Professor` → `ceil(qtde*multiplicador)`); `nao_aplicavel`/sem PG → `None`. Difere do agregado quando uma variante tem 2+ compras de professor (~29 códigos, by-design). Recalculado no `save()` do registro, nos `perform_*` do `DATCompraViewSet`, na passada final do importer (`recompute_all`) e pelo command `recalcular_nr_codigos_dat`. `nr_codigos_planilha` guarda o valor cru da planilha para reconciliação (não é autoridade). `DATCompra.tipo`/`conta_para_codigos` (migration 0087) são a base do cálculo, resolvidos pelo Tipo do SKU no export-contract; `DATCompra.ano_uso` (nullable, migration 0090) é o ano de uso da coleção — `NULL` grava como pendente/NÃO_CLASSIFICADO.
  - O `tipo` (lado do kit, `Aluno`/`Professor`) também é gravado pela tela de Compras (DEF-02, 02/12/2026): o `DATCompraSerializer.validate` recusa compra nova sem `tipo` (nulo ou `""`) e recusa apagar o `tipo` de uma compra que já tem, com 400 no campo `tipo`; a compra antiga sem lado continua editável nos outros campos. `conta_para_codigos` vai pela tela de Compras desde o FC-05 (18/12/2026): nasce `True` quando o payload não o traz, e a compra com `False` fica fora do `nr_codigos`; a soma de alunos e professores do registro (`quantidades_compradas`) não olha a marca, de propósito (decisão de Matheus, 18/12/2026: "não conta" tira só do `nr_codigos`). O recálculo (`recompute_registros`) só atualiza o `DATRegistro` que já existe, do mesmo `ano` que o `ano_uso` da compra; quem cria o registro que falta é a Nova Compra (item seguinte). A troca do lado pela API (`perform_update`) grava `AuditLog` `UPDATE` (`model_name=DATCompra`, `details` = `dat_compra_id`, `origem=tela_compras`, `campo=tipo`, `de`, `para`) no mesmo `atomic()` do recálculo; editar sem trocar o lado não grava. Virar a marca `conta_para_codigos` grava o mesmo `UPDATE` com `campo=conta_para_codigos`, e a trilha da compra criada ou apagada leva a marca (`test_dat_compra_registro_das_chaves.py`). Compra lançada ou corrigida pela tela pode virar cópia na carga da virada e contar códigos em dobro: o ensaio conta essas compras antes do `--apply` de `dat_compra` ([imports.spec](./imports.spec.md), "Carga da virada"). Teste: `test_dat_compra_lado_do_kit.py`.
- **Nova Compra: data, tipo sugerido e registro de chaves (decisões de Matheus, 18/12/2026).** A marca "Conta para códigos" (FC-05) entra no POST e no PATCH da compra (`MarcaContaParaCodigosTests`). Testes: `test_dat_compra_registro_das_chaves.py`, `test_criar_registros_das_compras.py`.
  - A tela não tem mais o campo "Valor Unitário (R$)" (`ComprasPage.tsx`, o payload não o leva); o modelo, a API e o banco seguem como estavam, e a compra lançada pela tela nasce com `valor_unitario=0.00`.
  - `data_compra` é obrigatória na compra **nova** (`DATCompraSerializer.validate`, mesmo critério do `tipo`): sem ela, 400 no campo `data_compra`; a compra antiga sem data continua editável e não se apaga a data de quem já tem.
  - `GET dat/compras-materiais/sugestao-tipo/?municipio=&projeto=&ano_uso=&data_compra=AAAA-MM-DD` (`@action sugestao_tipo`, policy `CanViewComprasStats`) devolve `{"tipo_compra"}`: conta as **datas distintas estritamente anteriores** a `data_compra` das compras ativas do mesmo município e `ano_uso`, da mesma coleção do projeto (sem coleção: só o mesmo projeto, nunca `IS NULL`, mesma armadilha de [`compra_elegibilidade`](../../../backend/apps/core/services/compra_elegibilidade.py)); 0 → `primeira`, 1 → `adicional_1`, 2 → `adicional_2`, 3 ou mais → `adicional_3` (`dat_codigos.tipo_de_compra_sugerido`). Parâmetro faltando ou inválido (número, data AAAA-MM-DD, projeto inexistente) → 400; o `municipio` não é conferido (id inexistente devolve `primeira`). A tela só chama na criação, com os quatro campos preenchidos, e só preenche o `tipo_compra` se a pessoa ainda não mexeu nele ("Sugerido pelo sistema; confira.").
  - **Registro de chaves criado pela compra.** `DATRegistro.numeros_da_compra` (migration 0148, só `AddField` com `db_default=False` para o código antigo seguir gravando durante a troca; read-only na API) marca o registro cujos `aluno_qtde`/`professor_qtde` são a **soma de `quantidade` das compras ativas** do mesmo município, projeto e `ano_uso = registro.ano`, por `tipo` Aluno/Professor (`dat_codigos.quantidades_compradas`; `ano=None` casa com `ano_uso IS NULL`). Recalculado no `save()` do registro, em `recompute_registros` e em `recompute_all`; o registro **sem a marca** (digitado ou da carga) nunca muda nesses dois campos. `DATCompraViewSet.perform_create`/`perform_update` chamam `dat_codigos.garantir_registro` antes do recálculo: se a compra está ativa, o projeto tem coleção e **não existe** registro do par (município, projeto, ano), criam um marcado (`created_by` = quem lançou); a edição de **qualquer** compra num par sem registro (mesmo só a quantidade) também o cria e grava `AuditLog` `CREATE` do registro (`model_name=DATRegistro`, `details` = `registro_id`, `dat_compra_id`, `municipio_id`, `projeto_id`, `ano`, `origem=tela_compras`); a existência é procurada **sem** a coleção, para não duplicar o registro de um par cuja coleção difere; projeto sem coleção não cria nada. Apagar a compra baixa a soma e **o registro fica**. Tudo no mesmo `atomic()` da compra. No registro marcado o PATCH ignora `aluno_qtde`/`professor_qtde` e não exige `professor_qtde`; a tela os mostra desabilitados ("Vem das compras"). A compra com `ano_uso` vazio gera registro com `ano=NULL` (o pendente).
  - **Trilha:** `perform_create` e `perform_destroy` gravam `AuditLog` `CREATE`/`DELETE` (`model_name=DATCompra`, `details` = `dat_compra_id`, `origem=tela_compras`, `municipio_id`, `projeto_id`, `quantidade`, `tipo` e, quando criou registro, `registro_criado_id`; só ids e números, sem nome, CPF ou e-mail), ao lado do `UPDATE` do lado do kit e do `CREATE` do registro criado pela edição (acima).
  - **Compras que já estão no banco:** `python manage.py criar_registros_das_compras` (dry-run por padrão). Roda **depois do passo 5 da carga da virada e do split dela** ([imports.spec](./imports.spec.md), "Depois da carga"), com **backup do alvo de menos de 24 h** e o **OK de Matheus** sobre o dry-run. Por município+projeto+ano de compra ativa: (a) **cria**, pela mesma `garantir_registro`, o registro marcado que falta (`AuditLog` `CREATE`, `model_name=DATRegistro`, só ids, `origem=criar_registros_das_compras`); (b) **preenche** o registro vazio que o split deixou (sem a marca, `aluno_qtde` e `professor_qtde` nulos, sem turma e com etapas, datas e observações no estado inicial: `dat_codigos.registro_vazio_a_preencher`), marcando-o e gravando a soma das compras (`AuditLog` `UPDATE`); o registro com qualquer número, turma, etapa, data ou observação **não muda**; (c) ignora o projeto sem coleção. O dry-run imprime só números, sem nome de município nem de pessoa: o total de município+projeto+ano com compra ativa; sem coleção; já existiam; vazios a preencher; sem registro (e, destes, por ano, com "sem ano" à parte); do que será gravado, quantos têm soma 0, compra de lado vazio, só compras que não contam para códigos e coleção sem cálculo de códigos (`nao_aplicavel`); "Com registro sem ano ao lado" (o split parece não ter rodado: avisa, não aborta) e "A gravar (criar + preencher)". `--apply --as-user <cpf> --esperado N` só grava se o "A gravar" recalculado for N (senão aborta sem gravar, com uma mensagem só de números), tudo na mesma transação; idempotente (rodar de novo grava 0). A olhar no dry-run antes do OK: compra sem `ano_uso` vira registro com `ano=NULL`, que não vira o do ano quando a compra recebe o ano; soma 0 (quantidade 0 ou lado vazio) vira registro marcado 0/0, que a tela não corrige (corrige-se editando a compra); todo registro novo nasce com as três etapas "pendente".
- **Fatiamento por ano** (`services/dat_registro_split.py`, command `split_dat_registros_por_ano`): converte um `DATRegistro` "plano" (herdado do domínio pré-`ano`) nas linhas por ano das compras do par — reatribui o registro **sem ano**, quando é o único do par, ao ano primário (2026 se houver, senão o maior ano real), cria os anos que faltam e o pendente (`ano=NULL`). Registro que já tem ano (o import grava o ano da planilha desde o export v37) nunca muda de ano, nem o sem ano ao lado dele; o ano de compra sem registro nasce vazio ao lado dele ([`imports.spec.md`](./imports.spec.md)). Idempotente; reporta `compras_sem_registro` (par de compra sem registro correspondente — nunca inventa registro).
- **Auto-status em `DATCompra.save()`** (`dat_compra.py`): `status_uso` é derivado das quantidades (`quantidade_utilizada >= quantidade` → `esgotado`; `> 0` → `em_uso`; senão `disponivel`) — sobrescrito **a cada save**, então o choice `DEVOLVIDO` (`StatusUso.DEVOLVIDO`) nunca é produzido por este caminho. `disponivel` **não é campo**: é a `@property` `DATCompra.disponivel` (`max(0, quantidade - quantidade_utilizada)`) e portanto não é filtrável/ordenável no ORM.
- **Workflow de 4 etapas (`DATAcao`):** Carta → Contato → Reunião → Entrega. Cada etapa tem status `pendente|em_andamento|concluido|cancelado`. `progresso` e `etapa_atual` são derivados (primeira não concluída).
- **Auditoria obrigatória:** todos os models gravam `created_by` (PROTECT) e `updated_by` via `perform_create`/`perform_update`; FKs para `Municipio`/`Projeto`/`ProjetoGeral` são `PROTECT` (não deletar mestre com dependentes).
- **Produto em compra não se exclui (decisão do dono, 06/11/2026; migração 0133):** `DATCompra.produto` é `PROTECT` (era `SET_NULL`, que soltava o produto da compra em silêncio). `DELETE /api/produtos/{id}/` com compra vinculada responde 409 "Este registro não pode ser excluído porque está em uso (Compras DAT)." e produto e compra ficam como estavam; a tela de Produtos oferece "Desativar" ([pages.spec](../frontend/pages.spec.md)). O campo segue opcional (`null=True`): compra sem produto continua valendo. Teste: `test_excluir_em_uso_409.py`.
- **Produto da mesma coleção na compra (#1632, 07/11/2026):** o `produto` de uma `DATCompra` pode ser do mesmo projeto ou de outro projeto da **mesma coleção** (`projeto_geral`), porque o código do produto é da coleção e o import liga o produto só pelo código (em produção, 1.902 das 2.041 compras com produto estão assim). Produto de outra coleção, ou de outro projeto quando nenhum dos dois tem coleção, continua 400 no campo `produto`. A regra vive em `compra_elegibilidade.produto_cabe_na_compra` e vale no POST e no PATCH (que valida o estado efetivo da linha). Teste: `test_dat_compra_invariantes.py::DATCompraProdutoDaMesmaColecaoTests`.
- **`projeto_geral_nome` (read-only) nos serializers de `DATAcao` e `DATCompra`** (#1932): campo derivado via `source="projeto.projeto_geral.nome"` (presente tanto no List quanto no Full — `serializers/dat_module/dat_acao.py`, `.../dat_compra.py`), para exibir a família na UI sem lookup extra.
- **`DATCompra` libera par para criar evento (regra da compra, 14/10/2026)**: a `DATCompra` ativa com `quantidade > 0` é a lista que a regra única lê ([`services/compra_elegibilidade.py`](../../../backend/apps/core/services/compra_elegibilidade.py); detalhe em [solicitacao-approval](./solicitacao-approval.spec.md)). Gravar, desativar ou zerar uma linha pelo `DATCompraViewSet` (policy `view_compras_stats`) ou pelo import por script muda em que par quem não é isento cria evento sem aprovação (desde 03/11/2026 o par sem compra também cria, mas vai para aprovação). As pendências do painel de Compras (`@action pendencias`) partem da mesma lista: o par (município, projeto) da `DATCompra` ativa com `quantidade > 0`, com os filtros do `dashboard` (`DATCompraFilter`: uf, projeto_id, produto_id, ano_uso, tipo_compra), e `ultima_compra` = maior `data_compra` (pode vir nula). O par tem evento quando há solicitação pendente ou aprovada no município cujo projeto a compra libera: o mesmo projeto, a mesma coleção, o projeto de nome geral da mesma gerência ou a coleção que o combo da compra libera (`COMBOS`) (`test_dat_module.py::DATCompraAPITests::test_pendencias_*`). No evento de dois projetos (#2036), qualquer um dos dois atende (`q_tem_projeto`; `test_solicitacao_dois_projetos_leituras.py`). O Mapa (`GET /api/metrics/map/`, `views/metrics/map_metrics.py`, `_pares_de_compra`) conta na coluna Compras (por município, por UF e no total) os pares município × projeto da mesma lista (decisão do dono, 05/11/2026). Com o filtro de projeto, conta a compra de qualquer projeto que o libere pela regra da compra, e o par passa a ser município × projeto filtrado. As datas filtram por `data_compra`, e a compra sem data só sai quando há filtro de datas (`test_metrics_map_compras.py`). A lista legada `Compra` não entra em nenhum dos dois.
- **Coleção = família (`ProjetoGeral`)** (decisão do dono, P1, 05/10/2026; 06/10/2026 na tela): coleção é a obra. Na tela e nas mensagens a família se chama "Coleção" (`ProjetoGeral.verbose_name`, migração 0119, sem SQL; o erro de validação do registro diz "não pertence à coleção" e a exportação CSV dos registros chama a coluna de "Coleção"); model, campos e URLs da API seguem `projeto_geral`/`projetos-gerais`. O cadastro `Colecao` e a FK `Produto.colecao`, vazios em produção, saíram (migração 0118). No `dashboard` de compras, `kpis.colecoes_diferentes` e `por_colecao` agrupam pela família do projeto da compra (`projeto__projeto_geral`); compra de projeto sem família cai em "Sem coleção".
- **SEC-007:** export CSV de `DATRegistro` passa por `sanitize_csv_value` (anti CSV-injection) — no `@action export` de `DATRegistroViewSet` (`views/dat.py`). Não remover. (Esta cláusula **não** é a CP-08: CP-08 é `INCLUDE_DEV_TOOLS=false` em produção — ver `docs/business-rules/clausulas-petreas.md` e [dev-tools.spec](./dev-tools.spec.md).)
- **Disciplina de import (CP / memória do projeto):** o caminho de import real é via `import_export_contract` (dry-run por padrão; `--apply` exige allowlist). Re-import cego sobrescreveria data-fixes manuais — **não importar dados reais sem dry-run verde + autorização**.

## API / Interface

Rotas DRF (prefixo `/api/`, registradas em [`urls.py`](../../../backend/apps/core/urls.py)). Detalhe consolidado: [`API_REFERENCE.md`](../../API_REFERENCE.md).

| Recurso | Rota | ViewSet/View | Extras |
|---|---|---|---|
| Áreas (ref.) | `dat/areas/` | `DATAreaViewSet` (ReadOnly) | `?minimal=true` |
| Coordenadores | `dat/coordenadores/` | `DATCoordenadorViewSet` | `@action alocacoes` |
| Ações (ciclo) | `dat/acoes-ciclo/` | `DATAcaoViewSet` | `@action stats` |
| Compras/materiais | `dat/compras-materiais/` | `DATCompraViewSet` | `@action stats / dashboard / pendencias / sugestao-tipo` |
| Cadastros FORMAR/AVALIAR | `dat/cadastros/` | `DATCadastroViewSet` | `@action stats / etapa`; filtro `status_etapa` (`concluido` = todas as etapas da plataforma concluídas, `pendente` = todas pendentes, `em_andamento` = o resto); `etapa` recusa com 400 (`detail`) a etapa inválida, o status fora de `DATCadastro.StatusEtapa` e a data que não é AAAA-MM-DD |
| Registros (turmas) | `dat/registros/` | `DATRegistroViewSet` | `@action export(CSV) / stats`; filtro por `ano` + ordenação por `ano`/`municipio__nome`/`projeto__nome` (default `["municipio__nome","projeto__nome","ano"]`, #1996) |
| Projetos Gerais | `projetos-gerais/` | `ProjetoGeralViewSet` | `@action projetos`; `projetos_count` (ativos) só na leitura: a escrita trava a linha (`LockOnWriteMixin`) e o PostgreSQL recusa FOR UPDATE com GROUP BY |
| Ações DAT (legacy) | `dat/acoes/` | `DATAcoesListCreateView` | model `AcaoDAT` |
| Feedback de uso | `feedback/` | `FeedbackViewSet` (`views/feedback.py`) | `POST` de qualquer pessoa logada; `GET` (lista) e `@action exportar` (CSV) do superusuário e do DAT |

**RBAC (idioma `permission_classes=[HasPerm("codename")]`; ver [rbac.spec](rbac.spec.md)):**

**O gate NÃO é uniforme entre os ViewSets.** Estado real (`views/dat_module.py` e `views/dat.py`):

| ViewSet | Gate padrão | `destroy` | Prova |
|---|---|---|---|
| `DATAreaViewSet` (ReadOnly) | `IsAuthenticated` — **sem capability** | — | `DATAreaViewSet.permission_classes` (`dat_module.py`) |
| `DATCoordenadorViewSet` | `manage_admin_registries \| run_daily_operations` | `execute_restricted_operations` | `DATCoordenadorViewSet.get_permissions` (`dat_module.py`) |
| `DATAcaoViewSet` | idem | idem | `DATAcaoViewSet.get_permissions` (`dat_module.py`) |
| `DATCompraViewSet` | **`CanViewComprasStats`** para tudo (list/retrieve/create/update/stats/sugestao-tipo), e create/update também criam o `DATRegistro` marcado do par, inclusive pelo pacote CONTROLE (nota abaixo); `dashboard` → `CanViewComprasDashboard`; `pendencias` → `CanViewComprasPendencias` | `execute_restricted_operations` | `DATCompraViewSet.get_permissions` (`dat_module.py`) |
| `DATCadastroViewSet` | só `manage_admin_registries` | `execute_restricted_operations` | `DATCadastroViewSet.get_permissions` (`dat_module.py`) |
| `DATRegistroViewSet` | só `manage_admin_registries` | `execute_restricted_operations` | `DATRegistroViewSet.get_permissions` (`dat.py`) |
| `ProjetoGeralViewSet` | `list`/`retrieve`/`projetos` → `IsAuthenticated`; resto → `manage_admin_registries` | `execute_restricted_operations` | `ProjetoGeralViewSet.get_permissions` (`dat.py`) |
| `FeedbackViewSet` | `create` → `IsAuthenticated`; `list`/`exportar` → `manage_admin_registries` | — (sem update nem destroy) | `FeedbackViewSet.get_permissions` (`feedback.py`) |

Notas: a composition OR do #1220 vale só para Coordenador/Ação. Em Compras, a Policy `CanViewComprasStats` (#1233) governa o **CRUD inteiro**, não apenas a action `stats` — mantém paridade de capabilities com a OR anterior, mas o nome sugere escopo menor do que o real. Ver [`rbac/policies.py`](../../../backend/apps/core/rbac/policies.py) e [`rbac/matrix.py`](../../../backend/apps/core/rbac/matrix.py). **Criar o `DATRegistro` pela compra (18/12/2026):** quem lança ou edita compra pela tela cria o registro marcado (`garantir_registro`) com a permissão da compra, inclusive o pacote CONTROLE (tem `view_compras_stats`, não tem `manage_admin_registries`): a tela de Compras é a do Controle, e é o desenho. A API de registros segue negando a ele o `POST dat/registros/` (403). Teste: `ControleCriaORegistroPelaCompraTests` em `test_dat_compra_registro_das_chaves.py`.

**Feedback de uso (pedido do dono, 11/11/2026).** `Feedback` (`models/feedback.py`, migration `0135`) guarda quem enviou (`usuario`, FK `SET_NULL`), `nota` (1 a 5, `CheckConstraint` no banco), `tipo` (`ELOGIO`, `PROBLEMA`, `SUGESTAO`, `DUVIDA`), `comentario` (opcional, até 2.000 caracteres no serializer), `pagina` (a rota da tela: tem de começar por `/`, perde query string e âncora e é cortada em 200) e `created_at`. Não guarda user-agent, IP nem e-mail. O `POST /api/feedback/` grava `usuario=request.user` (o do corpo é ignorado), com throttle `feedback` por pessoa (120/h em produção). A lista (`GET /api/feedback/`, paginada, mais recentes primeiro) e o CSV (`GET /api/feedback/exportar/`, BOM UTF-8, `sanitize_csv_value`, throttle `export`) aceitam `tipo`, `nota`, `desde` e `ate` (dias de Fortaleza, inclusivos) e são só de quem tem `manage_admin_registries` (o superusuário e o DAT, pelo pacote `ADMIN_OPERACIONAL`; o Controle não). A pessoa aparece pelo nome (`str(usuario)`, nunca CPF nem login; "Usuário removido" se a conta saiu). Matriz viva: recurso `feedback_leitura` (D31 em [`rbac_authorization_matrix.md`](../../rbac_authorization_matrix.md)). Tela: `/dat/admin/feedbacks` ([pages.spec.md](../frontend/pages.spec.md)).

## Fluxos principais

**Ação DAT (ciclo de implantação):** cria-se `DATAcao` para `(municipio, projeto)` → preenche as 4 etapas (status + data + observação) → `progresso`/`etapa_atual` refletem o avanço → `stats` agrega por etapa/projeto/coordenador. A constraint impede duplicar a mesma dupla município/projeto. A `DATAcao` pode ser criada pela UI **ou** pelo import de ações (`POST /api/controle/import-acoes/`, dry-run por padrão) — que faz upsert pela chave natural `(municipio, projeto)`, mapeia o coordenador da origem para `DATCoordenador` com **guard de ambiguidade** (email/nome que aponte p/ 2+ ids → `null`, nunca `.first()` — email é chave de CARGO que migra de dono, #1837) e **deriva o status de cada etapa da presença da data** (tem data → concluído; senão pendente). Ver Onda 1 em [`docs/plans/PLANO_IMPORTS_ORFAOS.md`](../../plans/PLANO_IMPORTS_ORFAOS.md).

**Cadastro de plataforma:** cria-se `DATCadastro` para `(municipio, projeto_geral, plataforma)` → workflow FORMAR (Criação Curso → Chaves → Instruções → Envio) ou AVALIAR (Recebimento → Validação → Importação) → `POST {id}/etapa/` atualiza uma etapa específica (`etapa` inválida → **400**) → `progresso` por plataforma.

**Registro de turma:** cria-se `DATRegistro` → `save()` deriva `usa_avaliar`/`nr_codigos` → seções FORMAR e (condicionalmente) AVALIAR → `status_geral` = `completo | pendente_formar | pendente_avaliar` → `export/` gera CSV sanitizado.

**Erros relevantes:** sem permissão → **403**; etapa/parâmetro inválido → **400**; violação de unicidade → **IntegrityError** (400/409).

## Decisões relacionadas (ADRs)

- Issue #1220 — Controle edita ações/formações/coordenadores DAT via `run_daily_operations` (composition OR).
- Issues #1222/#1233 (Epic 4.2.b1) — `pendencias` é operacional; `dashboard` agregado fica restrito (Diretoria); cada action mapeada para Policy nomeada de Compras.
- PR #1361 — `stats_qs = qs.order_by()` antes de `values_list().annotate(Count())` para evitar fragmentação de GROUP BY (aplicado a todos os `stats` do módulo).
- Pipeline export-contract — `dat_acao` + `plano_formacao` no importer com handler de apply dedicado (NK `(municipio, projeto, ano)`; ano DECLARADO no plano_formacao, derivado de data no dat_acao); ver [export-contract](../../../backend/apps/core/services/export_contract_importer.py).

## Testes que cobrem

- [`tests/test_dat_module.py`](../../../backend/apps/core/tests/test_dat_module.py) — models + serializers + ViewSets das 6 entidades operacionais.
- [`tests/test_dat_compra_registro_das_chaves.py`](../../../backend/apps/core/tests/test_dat_compra_registro_das_chaves.py) — Nova Compra: data obrigatória, `sugestao-tipo`, registro criado pela compra (`numeros_da_compra`), trilha `AuditLog` e PATCH em registro marcado.
- [`tests/test_criar_registros_das_compras.py`](../../../backend/apps/core/tests/test_criar_registros_das_compras.py) — comando `criar_registros_das_compras` (dry-run, apply, idempotência, trilha, saída só com números).
- [`tests/test_dat_registros.py`](../../../backend/apps/core/tests/test_dat_registros.py) — `DATRegistro`/`ProjetoGeral` (cálculo de códigos, `usa_avaliar`, stats, export).
- [`tests/test_controle_dat_api.py`](../../../backend/apps/core/tests/test_controle_dat_api.py) — RBAC e filtros de `/api/dat/acoes/` (legacy `AcaoDAT`).
- [`tests/test_dat_tipo_acao_choices.py`](../../../backend/apps/core/tests/test_dat_tipo_acao_choices.py) — choices/normalização de `TipoAcaoDAT` + data migration `0057`.
- [`tests/test_etl_dat_cadastros.py`](../../../backend/apps/core/tests/test_etl_dat_cadastros.py) — import legacy idempotente.
- [`tests/test_feedback.py`](../../../backend/apps/core/tests/test_feedback.py) — feedback de uso: envio, validação, quem lê, filtros e CSV sem CPF.
- [`tests/test_imports_pela_tela_so_superusuario.py`](../../../backend/apps/core/tests/test_imports_pela_tela_so_superusuario.py) — import pela tela só para superusuário (o DAT recebe 403).

## Pontos de atenção / dívidas conhecidas

> ⚠️ **Drift FE↔BE** (`ACHADOS_REAIS.md`, épicos #1655 e #1654). Parte dos itens abaixo já foi **corrigida** (marcada *corrigido em #NNNN*); os demais descrevem o comportamento **real** ainda vivo em produção, não o pretendido.

- **Datas do formulário de Registros — corrigido em #1638 (`M16-07`).** Havia duas falhas: no *FORMAR*, `handleSave` formatava **apenas** `reuniao_dat` e os demais `DatePicker` caíam no spread `...values` como Dayjs (datetime ISO completo → **400** no `DateField`); no *AVALIAR*, o form usava nomes **no singular** (`alunos_recebidos_data`…) que o DRF descartava em silêncio. Hoje `buildDATRegistroPayload` (`DATRegistrosPage.tsx`) formata os **4 campos FORMAR** via `toISODate` (`YYYY-MM-DD`) e os **3 AVALIAR** via `toISODateArray` + `<DatePicker multiple>`, batendo com o `DateField`/`JSONField` de lista do model/serializer (`models/dat_registro.py`). O serializer nunca foi a causa — os 7 campos sempre estiveram corretos em `serializers/dat_registro.py` (`DATRegistroListSerializer`/`Create`/`Update`).
- **Choices de status UI↔backend — corrigido em #1712 (`M16-08`, issue #1639).** O front tinha um único `STATUS_OPTIONS` (3 valores) usado inclusive em `turma_formar_status`, o que violava os choices do backend. Hoje esse conjunto foi partido em dois em `DATRegistros/constants.tsx`: `TURMA_STATUS_OPTIONS` (3 — `criada, pendente, erro`, casa `TURMA_STATUS_CHOICES`) e `ETAPA_STATUS_OPTIONS` (5 — `concluido, pendente, em_andamento, nao_aplicavel, erro`, casa `STATUS_CHOICES`). O campo `turma_formar_status` usa `TURMA_STATUS_OPTIONS` e as etapas FORMAR/AVALIAR usam `ETAPA_STATUS_OPTIONS` (`DATRegistrosPage.tsx`); o contrato é travado pelo teste `statusOptionsContract.test.ts`.
- **Editar pelo modal apaga as datas** (`M17-02`, issue #1641; causa raiz "list-serializer como fonte de detalhe", épico #1654). Os serializers de LIST de `DATCadastro` e `DATAcao` **não incluem** os campos `data_*` (`serializers/dat_module/dat_cadastro.py`, `.../dat_acao.py`), e `get_serializer_class` só devolve o Full fora do `list` (`DATCadastroViewSet.get_serializer_class` e `DATAcaoViewSet.get_serializer_class` em `views/dat_module.py`). O modal é populado a partir do registro da LIST (`handleEdit` em `CadastrosPage.tsx`/`AcoesPage.tsx`), então as datas chegam `undefined` — e o `handleSave` envia **`null` explícito** para cada uma (`CadastrosPage.tsx`, `AcoesPage.tsx`). É PATCH (`updateCadastro`/`updateAcao` em `api/datModule.ts`), mas com `null` explícito o backend grava NULL. Resultado: uma edição de status zera as 7 datas do cadastro / 4 datas da ação.
- **O card "Importar CADASTROS DAT" alimenta o model legacy** (`M17-01`, issue #1640). `POST /api/dat/import-cadastros/` (`urls.py`, view `DATImportCadastrosView` em `views_imports.py`) chama `services/dat_cadastros_import.py`, que grava `AcaoDAT` (em `_process_row` → tabela `core_acao_dat`), **não** `DATCadastro`. Quem lê `AcaoDAT` é apenas `GET /api/dat/acoes/` (`DATAcoesListCreateView` em `views_controle_dat.py`); o caller órfão que o expunha no front (`api/ops.ts`) já foi **removido** como dead-code (#1723). A tela operacional "Cadastros" usa `/dat/cadastros/` (`DATCadastro`). Ou seja: o import não alimenta a tela que o operador espera.
- **Dois `DATAcao`/`AcaoDAT` coexistentes:** operacional (`core_dat_acao`, `dat/acoes-ciclo/`) vs legacy (`core_acao_dat`, `dat/acoes/`). Não confundir ao escrever queries/migrações; ver memória "Legacy vs Operational models". Docstrings dos ViewSets ainda citam as rotas antigas `/api/dat/acoes/` e `/api/dat/compras/` (docstring do módulo e das classes `DATAcaoViewSet`/`DATCompraViewSet` em `views/dat_module.py`) — as reais são `acoes-ciclo/` e `compras-materiais/`.
- **`DATCoordenador.area` é `CharField` livre**, não FK para `DATArea` (a tabela de referência existe mas não é amarrada). Divergência de grafia silenciosa é possível.
- **REGIAO_UFS duplicado:** o mapa em [`views/dat.py`](../../../backend/apps/core/views/dat.py) deve casar com `REGIAO_UFS` do frontend (`DATModule/DATRegistros/constants.tsx`); divergência quebra o filtro `regiao`.
- **Doc detalhado arquivado:** `SPEC_DAT_REGISTROS.md` está em `v2/docs/_archive/` (não atualizado com o estado atual); esta spec passa a ser o índice canônico do módulo, mas o detalhe de Registros ainda referencia o arquivo arquivado.
- **`DAT-01..DAT-04` não são IDs formais** de RD/PA/CP no código — são rótulos descritivos do escopo (workflow / registros / cadastros FORMAR-AVALIAR / coordenadores-áreas). Não citar como cláusula imutável.
