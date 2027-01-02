#!/usr/bin/env python3
"""
Guarda estrutural da visibilidade por ano (virada de ano; desenho §4.1): contra o "leitor esquecido".

Toda leitura direta (`Modelo.objects`) de um dos 12 modelos com ano, nas views e nos serviços de leitura para pessoas,
precisa estar COBERTA pelo filtro de `services/visibilidade_ano.py` ou constar na `ALLOWLIST` com rótulo e comentário.
Uma leitura nova fora da lista reprova. Uma entrada da lista sem leitura correspondente também reprova (quem cobre uma
leitura tira a entrada dela), então a lista nunca guarda lixo.

Uso, a partir de `v2/backend` (só biblioteca padrão, sem Django):

    python scripts/check_visibilidade_ano.py [apps/core]

Saída 0 = limpo; 1 = achados (cada um numa linha). O teste `tests/test_visibilidade_ano_guarda.py` roda a mesma
verificação no pytest e prova o mecanismo, mas NÃO basta como trava: a CI só roda os testes que o testmon liga ao
código alterado, e um teste que lê as views com `ast` não executa linha nenhuma delas. Um PR que só acrescenta uma
leitura numa view não seleciona o teste e fica verde. Por isso o script existe: ele roda sem testmon. Ele é o job
`[backend] backend visibilidade por ano` do `ci.yaml`, em todo PR (#2506), e o `[required] backend` exige `success` dele.

Rótulos:
  maquina:  rota de máquina (sincronização, payload e `conferir_agenda` do Google, ponte, Celery, importador). Fica.
  regra:    regra de domínio (choque, compra, aprovação). Fica.
  pendente: leitura para pessoas ainda sem o filtro. Cada PR de leitura (2 a 5) cobre as suas e tira a entrada.
            (O PR 2, dos eventos, cobriu 16 e reclassificou 7 como `regra`; o PR 4, dos painéis, relatórios, mapa e
            telas do Google, cobriu 19; o PR 3, da Grade, dos bloqueios e do deslocamento, cobriu 10; o PR 5a, das compras,
            registros, cadastros, ações e do plano, cobriu 6 e passou a ver a leitura de compras do mapa; o PR 5b, do ciclo e da
            ação internos, do Relacionamento, da taxa de retrabalho e da pendência de compra, cobriu 10 e reclassificou 1 como
            `regra`. Desde o PR 5b NÃO sobra `pendente`: a lista só tem `regra` e `maquina`.)
  (`vaza_aceito` só nasce no PR 7: tela, motivo e data do aceite de Matheus, a "lista escrita das telas que vazam".)

O que conta como COBERTA (por instrução, não por import): a cadeia de queryset da própria leitura recebe uma chamada
da visibilidade (`Solicitacao.objects.filter(q_visivel_solicitacao(user))`); ou a cadeia é argumento direto de uma
função de escopo que aplica o filtro (`scope_solicitacoes(Solicitacao.objects.all(), user)`); ou a leitura é
atribuída a uma variável e uma instrução seguinte da mesma função usa essa variável com a visibilidade. Importar
o módulo, ou usar a visibilidade em outra instrução, não cobre. Uma função de escopo só vale como cobertura se a
definição dela (em `services/solicitacao_scope.py`) usar a visibilidade. Desde o PR 2 `scope_solicitacoes` e
`scope_meus_eventos` aplicam o filtro por dentro, e quem passa por elas está coberto.

A trilha de auditoria é um caso à parte: passar por `scope_auditoria` cobre a LEITURA, mas só as linhas de evento são
filtradas. `TRILHA_DOS_OUTROS_MODELOS_PENDENTE` lista os demais modelos com ano e o PR que fecha cada um (o teste da guarda
a trava contra o escopo).

Escrita não é leitura: a cadeia que termina em create, bulk_create, bulk_update, update, delete, get_or_create ou
update_or_create é ignorada (a escrita sobre histórico tem o teste dela, por ação). `select_for_update` não é escrita:
é o lock do lote de aprovar, que o desenho manda filtrar.

Só os `q_visivel_*` (e as funções de escopo vivas) cobrem: `ano_vigente()`, `casa_tudo()`, `ve_historico()` e os demais
nomes do módulo não filtram nada.

A DECISÃO DE QUEM VÊ O HISTÓRICO É UMA SÓ (F6 do #2504, ajustes B): `ve_historico` (e, por ela, os `q_visivel_*`). Uma função que lê
com um `q_visivel_*` E decide por `is_superuser` ou pela capacidade `manage_admin_registries` no mesmo corpo é o sinal de uma
superfície que passou a decidir por conta própria, sem a chave de reserva: reprova, a menos que conste em `CAPACIDADE_NA_LEITURA` com o
porquê (as três de hoje decidem OUTRA coisa: a autoridade de aprovar e a visão do Home). É heurística por função, e o limite é este:
só vê o nome `is_superuser` (atributo) e a string `"manage_admin_registries"` no corpo da função, não a decisão feita num helper,
numa constante nem em outro arquivo (`user_has_any_perm(user, CAPACIDADE)`); um nome novo para a mesma ideia passa. Controle negativo:
`test_a_regra_da_capacidade_*` no teste da guarda.

Limites declarados: só enxerga `Modelo.objects` (também `_default_manager`, `_base_manager`, apelido de import e
`modulo.Modelo.objects`) e as funções de `LEITORES_INDIRETOS` (`_compras_validas()`, que devolve `DATCompra.objects.filter(...)`
e que o mapa de compras lê), não o manager reverso (`municipio.solicitacoes`, `coordenador.dat_acoes`: o teste de comportamento
protege essa leitura) nem o `apps.get_model`. A regra da variável
não vê o uso ANTES do filtro: em `qs = X.objects.all(); n = qs.count(); qs = qs.filter(q_visivel_...(u))` o `count`
vaza e a leitura passa como coberta. A chave "arquivo::função::Modelo" distingue a 2ª leitura da mesma função com o
sufixo `#2`, `#3`, que é POSICIONAL (a ordem no arquivo): ao reclassificar as entradas de uma função, o rótulo
acompanha a posição da leitura e não a leitura em si. Uma função de escopo vale pelo NOME, na árvore inteira: com o
arquivo declarado em `ESCOPOS_FORA_DO_ARQUIVO` vivo (filtro na definição), um homônimo SEM filtro em outro arquivo seria
tomado como coberto.

PONTOS CEGOS (declarados na revisão independente do #2505 e do #2507; a guarda NÃO acusa nenhum destes, e a revisão humana é quem os pega):
  - `Formacao` ENTROU em `MODELOS_COM_ANO` no PR 5b (o ano dela é o do plano: `plano__ano`), e as 4 leituras dela no plano são `regra`.
  - Função que chama `_compras_validas()` POR DENTRO (`municipios_liberados()`, `par_liberado()`, `projetos_liberados()` em
    `services/compra_elegibilidade.py`): o arquivo da regra não é varrido, e a view que chama uma delas não é acusada. A lista de
    municípios do Relacionamento (`views/relacionamento.py`) lê compras de qualquer ano por aí, de propósito (decisão da #2458).
  - O apelido de import de um leitor indireto (`from ... import _compras_validas as cv; cv()`): só o nome solto e `modulo.nome` valem.
  - Serializer novo lendo `Modelo.objects` (serializers não são varridos) e serviço novo fora de `SERVICOS_DE_LEITURA`.
  - Manager reverso (`municipio.dat_compras.all()`, `municipio.planos_formacoes.all()`, `coordenador.dat_acoes`, `Count("demandas")`).
  - `EncaminhamentoDemanda` (o texto da linha do tempo de uma demanda) NÃO está em `MODELOS_COM_ANO`: uma view que a leia por `.objects`,
    sem filtro, passa. O teste de comportamento do Relacionamento a protege. `NotificacaoInterna` PASSOU a ser lida pela guarda nos ajustes B
    (`MODELOS_LIDOS_ALEM_DOS_COM_ANO`, R2-10 do #2507: tirar o filtro de `NotificacaoInternaViewSet.get_queryset` passava calada); ela
    continua fora de `MODELOS_COM_ANO` porque não tem ano nem linha na trilha, o filtro dela é o do ano da ação.
  - O filtro que NÃO é leitura de modelo: o ano dentro da contagem `compras_do_corrente` da pendência de compra (`views/dat_module.py`), e o
    `q_visivel_solicitacao(None)` de `eventos_do_corrente`. Tirar qualquer um passa pela guarda (ou acusa a leitura errada: a chave `#2` é
    posicional). Quem os protege são os testes de comportamento da pendência (`test_virada_pendencias.py`, `test_virada_b_pendencias_*`).
  - Cada uma das 4 leituras `regra` de `Formacao` (`plano__in=qs`, `plano_formacoes.py`) tem a chave de lista fixa: trocar o `qs` filtrado por
    todos os planos passa. Cada uma é travada por UM caso de teste (`test_virada_dat_leitura.py`, caso `[controle]`).
  - A cobertura vale pelo NOME do `q_visivel_*`, não pelo campo: `q_visivel_ano(user, "id")` (o filtro certo no campo errado) cobre a leitura.
  - Tabela fora de `MODELOS_COM_ANO`: o `AcaoDAT` legado (`views_controle_dat.py`, rota `dat/acoes/`, só quem tem
    `manage_admin_registries`) lê todos os anos pela coluna `data_registro`; sem tela e sem coluna `ano`, não é um dos cinco modelos do
    PR 5a, e a decisão de cobri-lo (ou não) é de Matheus.
"""

from __future__ import annotations

import ast
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import NamedTuple

MODELOS_COM_ANO: tuple[str, ...] = (
    "Solicitacao",
    "AvailabilityBlock",
    "Deslocamento",
    "DATCompra",
    "DATAcao",
    "DATRegistro",
    "DATCadastro",
    "PlanoFormacoes",
    "CicloAcoes",
    "AcaoInstancia",
    "Demanda",
    # A formação não tem ano: vale o do plano dela (`plano__ano`). Entrou na guarda no PR 5b (achado A2 da revisão do #2505): sem
    # ela, uma leitura de `Formacao` sem o filtro (o histórico do município) passava despercebida.
    "Formacao",
)
# A trilha de auditoria traz a justificativa e o retrato do evento: lida para pessoas, só nas views (nos serviços, as leituras
# dela são regra de aprovação, PA-02).
MODELOS_DA_TRILHA: tuple[str, ...] = ("AuditLog",)
# Modelos que a guarda LÊ além dos 12 com ano: `NotificacaoInterna` não tem ano nem linha na trilha (o filtro dela é o do ano da ação:
# `q_visivel_ano(user, "acao_instancia__ciclo__ano")`), então não entra em `MODELOS_COM_ANO`; mas uma leitura dela sem o filtro vaza o texto
# do histórico (R2-10 do #2507), e a guarda passa a acusar.
MODELOS_LIDOS_ALEM_DOS_COM_ANO: tuple[str, ...] = ("NotificacaoInterna",)
# A capacidade que abre o histórico (a mesma de `services/visibilidade_ano.CAPACIDADE_DO_HISTORICO`; o script roda sem Django e não a importa).
CAPACIDADE_DO_HISTORICO = "manage_admin_registries"
# `scope_auditoria` cobre a LEITURA da trilha (a view passa por ele, e a guarda a dá por coberta), mas cada modelo com ano precisa
# ter as suas linhas filtradas lá dentro: as de evento (`model_name="Solicitacao"`), de bloqueio, de deslocamento (PR 3), de
# compra, registro, cadastro, ação e plano (PR 5a) e de ciclo, instância de ação e demanda (PR 5b). Quem acrescentar um modelo com
# ano à lista e esquecer a trilha põe o nome aqui, com o PR que a fecha (o teste reprova a lista e o escopo discordando). Desde o
# PR 5b a lista está VAZIA: todo modelo com ano é filtrado na trilha.
TRILHA_DOS_OUTROS_MODELOS_PENDENTE: dict[str, str] = {}
ROTULOS: frozenset[str] = frozenset({"maquina", "regra", "pendente"})
# Os serviços de leitura para pessoas, além de `views*.py`, `views/**` e `views_gcal/**` (map_metrics,
# dashboard_metrics e formador_metrics moram em `views/metrics/`). Os demais serviços são de máquina ou de regra.
SERVICOS_DE_LEITURA: tuple[str, ...] = (
    "monthly_grid_service.py",
    "solicitacao_anteriores.py",
    "solicitacao_approval.py",  # lotes de aprovar e rejeitar (desenho §4.2)
    "solicitacao_scope.py",  # onde o filtro do evento entra (PR 2)
    "relacionamento_historico.py",  # histórico do município (Diretoria e Relacionamento)
    "horas_formacao.py",  # população da CH e do ranking de formadores (Diretoria e DAT; a Grade passa `para`, desde o PR 3)
)
MODULO_DA_VISIBILIDADE = "visibilidade_ano"
# Só as funções que MONTAM o filtro cobrem uma leitura: `ano_vigente()`, `casa_tudo()` e `ve_historico()` não filtram nada.
PREFIXO_DO_FILTRO = "q_visivel_"
# Funções de escopo que aplicam o filtro por dentro (PR 2): valem como cobertura SÓ quando a definição os usa.
ESCOPOS: frozenset[str] = frozenset({"scope_solicitacoes", "scope_meus_eventos", "scope_auditoria"})
ARQUIVO_DOS_ESCOPOS = "services/solicitacao_scope.py"
# Funções de escopo que moram FORA de `solicitacao_scope.py` (painéis do Google e mapa, PR 4): o filtro entra uma vez
# na definição delas e todo chamador passa por ali. Nome da função -> arquivo (relativo a `apps/core`). Valem como
# cobertura SÓ quando a definição usa a visibilidade, como as de `ESCOPOS`; uma função nova entra aqui só se TODO
# chamador dela passa o queryset de eventos por dentro dela.
ESCOPOS_FORA_DO_ARQUIVO: dict[str, str] = {
    "_filter_events_queryset": "views_gcal/helpers.py",
    "_apply_common_filters": "views_gcal/helpers.py",
    "_apply_filters_to_solicitacoes": "views/metrics/map_metrics.py",
}
# Funções que devolvem o queryset de um modelo com ano (nome da função -> modelo): a chamada vale como `Modelo.objects`, com a mesma
# cadeia, a mesma cobertura e a mesma chave. `_compras_validas()` (a regra da compra, `compra_elegibilidade.py`) é o `DATCompra`
# ativo e com quantidade; a regra a lê de TODOS os anos (arquivo fora da varredura), e o mapa de compras, que é leitura para
# pessoas, lê por ela e cobre com `q_visivel_ano`.
LEITORES_INDIRETOS: dict[str, str] = {"_compras_validas": "DATCompra"}
GERENCIADORES: frozenset[str] = frozenset({"objects", "_default_manager", "_base_manager"})
ESCRITAS: frozenset[str] = frozenset(
    {"create", "bulk_create", "bulk_update", "update", "delete", "get_or_create", "update_or_create"}
)


# Leituras do PR 2 (eventos) que são REGRA e não leitura para pessoas: relêem uma linha, ou um conjunto de ids, que o
# ator JÁ passou pelo filtro de ano (o `get_object` da view; a consulta travada do lote), e o veredito sobre a escrita vem
# do predicado (`solicitacao_historico.exigir_evento_gravavel`). Filtrar a releitura pelo ano trocaria
# a corrida de dois usuários por um `DoesNotExist` e um 500, e não protege nada que a primeira leitura não proteja.
_RELEITURA_SOB_TRAVA = (
    "relê, sob a trava, a linha que a view já achou pelo filtro de ano (`get_object`); a data relida passa por "
    "`exigir_evento_gravavel` (PR 2): filtrar de novo daria DoesNotExist numa corrida"
)
_RELEITURA_DO_ATOR = (
    "relê o mesmo pk que a decisão acabou de travar e já passou pelo filtro de ano e por `exigir_evento_gravavel` (PR 2); "
    "a regra de segregação (PA-02) lê o evento, não o escopo"
)
_RELEITURA_DO_LOTE = (
    "ids que a consulta travada do lote já filtrou por ano (`q_visivel_solicitacao`, PR 2): a regra de autoridade e a "
    "segregação (PA-02) leem esses ids, nunca os que o ator mandou"
)

# Leituras da trilha de auditoria (`AuditLog`) em views que NÃO a servem como lista: leem a trilha de uma regra.
_TRILHA_DE_REGRA = (
    "lê a trilha por pk de evento ou de projeto, dentro de uma regra (PA-04) e não para mostrar linhas a ninguém; "
    "o evento já passou pelo filtro de ano (`get_object`)"
)
_TRILHA_DE_OUTRO_MODELO = "lê a trilha de `Usuario` (redefinição de senha), não a de evento: nada de evento sai daqui"
_FORMACAO_DOS_PLANOS_VISIVEIS = (
    "lê as formações dos planos que a pessoa vê (`plano__in=qs`, em que `qs` sai do `get_queryset` do plano, filtrado por `ano`; PR 5a): "
    "o ano da formação é o do plano, e o filtro já entrou no plano"
)
_RELEITURA_DA_ACAO = (
    "relê, sob a trava, a ação que a view já achou pelo filtro de ano (`get_object`, que filtra pelo ano do ciclo); o ano da linha "
    "lida passa por `exigir_linha_gravavel` (PR 5b): filtrar de novo daria DoesNotExist numa corrida e trancaria o ciclo junto"
)
_EVENTO_QUE_ATENDE_A_COMPRA_DE_HISTORICO = (
    "o evento de QUALQUER ano atende a compra de histórico (a que só o DAT e o superusuário veem, com a chave de reserva ligada): a compra do "
    "corrente só é atendida pelo evento que uma pessoa comum vê (`q_visivel_solicitacao(None)`, a primeira leitura da função; decisão de "
    "Matheus de 28/12/2026). Só roda com o interruptor ligado, e o resultado entra na conta do par, nunca numa lista de eventos"
)

# "arquivo/relativo/a/apps/core::Classe.função::Modelo[#n]": (rótulo, comentário). Semeada de forma mecânica com TODAS as
# leituras da árvore de hoje como `pendente`: classificar cada uma (maquina, regra ou filtrar) é decisão dos PRs 2 a 5.
# F6 (#2504, ajustes B): funções que leem com um `q_visivel_*` e mencionam `is_superuser` ou `"manage_admin_registries"` no corpo, e por quê é
# outra decisão (nunca a de quem vê o histórico, que é só de `ve_historico`). "arquivo::Classe.função": comentário.
_AUTORIDADE_DE_APROVAR = (
    "o `is_superuser` decide a AUTORIDADE de aprovar ou reprovar (PA-01 e PA-02: o evento da própria pessoa, a exceção do superusuário); "
    "quem LÊ o evento já passou pelo `q_visivel_solicitacao` da consulta travada do lote"
)
CAPACIDADE_NA_LEITURA: dict[str, str] = {
    "services/solicitacao_approval.py::batch_approve_solicitacoes": _AUTORIDADE_DE_APROVAR,
    "services/solicitacao_approval.py::batch_reject_solicitacoes": _AUTORIDADE_DE_APROVAR,
    "views/stats.py::HomeStatsView.get": (
        "as capacidades decidem QUAL contador entra no Home (aprovações pendentes, minhas solicitações, próximos eventos: o escopo do papel, "
        "PR 2); o recorte por ano de cada contador é o `q_visivel_solicitacao(user)` da consulta"
    ),
}

ALLOWLIST: dict[str, tuple[str, str]] = {
    "services/solicitacao_approval.py::_autoridades_do_lote::Solicitacao": ("regra", _RELEITURA_DO_LOTE),
    "services/solicitacao_approval.py::_bloquear_decisao_impedida::Solicitacao": ("regra", _RELEITURA_DO_ATOR),
    "services/solicitacao_approval.py::approve_solicitacao::Solicitacao": ("regra", _RELEITURA_SOB_TRAVA),
    "services/solicitacao_approval.py::batch_approve_solicitacoes::Solicitacao": ("regra", _RELEITURA_DO_LOTE),
    "services/solicitacao_approval.py::batch_reject_solicitacoes::Solicitacao": ("regra", _RELEITURA_DO_LOTE),
    "services/solicitacao_approval.py::reject_solicitacao::Solicitacao": ("regra", _RELEITURA_SOB_TRAVA),
    "views/acoes_notificacao.py::AcaoInstanciaViewSet.registrar_ancora::AcaoInstancia": ("regra", _RELEITURA_DA_ACAO),
    "views/dat_module.py::DATCompraViewSet.pendencias::Solicitacao": (
        "regra",
        _EVENTO_QUE_ATENDE_A_COMPRA_DE_HISTORICO,
    ),
    "views/plano_formacoes.py::PlanoFormacoesViewSet.calendario::Formacao": ("regra", _FORMACAO_DOS_PLANOS_VISIVEIS),
    "views/plano_formacoes.py::PlanoFormacoesViewSet.resumo_projeto::Formacao": (
        "regra",
        _FORMACAO_DOS_PLANOS_VISIVEIS,
    ),
    "views/plano_formacoes.py::PlanoFormacoesViewSet.stats::Formacao": ("regra", _FORMACAO_DOS_PLANOS_VISIVEIS),
    "views/plano_formacoes.py::PlanoFormacoesViewSet.stats::Formacao#2": ("regra", _FORMACAO_DOS_PLANOS_VISIVEIS),
    "views_basic.py::_redefinicoes_senha::AuditLog": ("regra", _TRILHA_DE_OUTRO_MODELO),
    "views_solicitacao.py::SolicitacaoViewSet.perform_destroy::Solicitacao": ("regra", _RELEITURA_SOB_TRAVA),
    "views_solicitacao.py::_projeto_saiu_do_super_depois_da_aprovacao::AuditLog": ("regra", _TRILHA_DE_REGRA),
    "views_solicitacao.py::_projeto_saiu_do_super_depois_da_aprovacao::AuditLog#2": ("regra", _TRILHA_DE_REGRA),
}


class _Filtros(NamedTuple):
    nomes: frozenset[str]  # `q_visivel_*` importado por nome (com o apelido): `q_visivel_solicitacao`, `visivel`
    modulos: frozenset[str]  # o módulo importado (com o apelido): `va`, `apps.core.services.visibilidade_ano`


class Achados(NamedTuple):
    fora_da_lista: list[str]  # leitura sem filtro e sem entrada na lista
    obsoletas: list[str]  # entrada da lista sem leitura correspondente
    invalidas: list[str]  # entrada sem rótulo conhecido ou sem comentário
    capacidade: tuple[
        str, ...
    ] = ()  # função que lê com `q_visivel_*` e decide por `is_superuser`/capacidade, fora de CAPACIDADE_NA_LEITURA

    def vazio(self) -> bool:
        return not (self.fora_da_lista or self.obsoletas or self.invalidas or self.capacidade)


# ---------------------------------------------------------------------------------------------------------------
# O scanner
# ---------------------------------------------------------------------------------------------------------------


def _pontilhado(no: ast.AST) -> str | None:
    """`a.b.c` para uma cadeia de Attribute sobre um Name; `None` para o resto."""
    partes: list[str] = []
    while isinstance(no, ast.Attribute):
        partes.append(no.attr)
        no = no.value
    if isinstance(no, ast.Name):
        partes.append(no.id)
        return ".".join(reversed(partes))
    return None


def _importacoes(arvore: ast.AST, lidos: tuple[str, ...] = MODELOS_COM_ANO) -> tuple[_Filtros, dict[str, str]]:
    """(como a visibilidade aparece no arquivo, apelido local -> nome do modelo)."""
    nomes: set[str] = set()
    modulos: set[str] = set()
    modelos = {nome: nome for nome in lidos}
    for no in ast.walk(arvore):
        if isinstance(no, ast.ImportFrom):
            do_modulo = (no.module or "").split(".")[-1] == MODULO_DA_VISIBILIDADE
            for alias in no.names:
                if do_modulo and alias.name.startswith(PREFIXO_DO_FILTRO):  # from ..visibilidade_ano import a as b
                    nomes.add(alias.asname or alias.name)
                elif alias.name == MODULO_DA_VISIBILIDADE:  # from .. import visibilidade_ano as va
                    modulos.add(alias.asname or alias.name)
                elif alias.asname and alias.name in lidos:
                    modelos[alias.asname] = alias.name
        elif isinstance(no, ast.Import):
            for alias in no.names:
                if alias.name.split(".")[-1] == MODULO_DA_VISIBILIDADE:
                    modulos.add(alias.asname or alias.name)
    return _Filtros(frozenset(nomes), frozenset(modulos)), modelos


def _sem_a_negacao(no: ast.AST) -> Iterator[ast.AST]:
    """Como `ast.walk`, mas sem descer em `~x`, `not x` nem nos argumentos de `.exclude(...)`: o que está ali LÊ o histórico
    (a leitura que `exclude(q_visivel_*)` devolve é justamente a que o filtro esconde), então não cobre."""
    pilha: list[ast.AST] = [no]
    while pilha:
        atual = pilha.pop()
        yield atual
        if isinstance(atual, ast.UnaryOp) and isinstance(atual.op, (ast.Invert, ast.Not)):
            continue
        if isinstance(atual, ast.Call) and isinstance(atual.func, ast.Attribute) and atual.func.attr == "exclude":
            pilha.append(atual.func)  # só a cadeia anterior, nunca os argumentos
            continue
        pilha.extend(ast.iter_child_nodes(atual))


def _aplica_o_filtro(no: ast.AST, filtros: _Filtros, escopos: frozenset[str]) -> bool:
    """O trecho chama um `q_visivel_*` (importado por nome, com apelido ou pelo módulo) ou uma função de escopo viva.

    Dentro de `exclude(...)` ou de `~`/`not` não vale: ali o filtro só diz o que NÃO se pode ler."""
    for filho in _sem_a_negacao(no):
        if isinstance(filho, (ast.Name, ast.Attribute)):
            texto = _pontilhado(filho)
            if texto and (
                texto in filtros.nomes or any(texto.startswith(f"{m}.{PREFIXO_DO_FILTRO}") for m in filtros.modulos)
            ):
                return True
            if (filho.id if isinstance(filho, ast.Name) else filho.attr) in escopos:
                return True
    return False


def _modelo_lido(no: ast.AST, modelos: dict[str, str]) -> str | None:
    """`Modelo.objects` (com apelido) ou `modulo.Modelo.objects`: o nome do modelo, ou `None`."""
    if not (isinstance(no, ast.Attribute) and no.attr in GERENCIADORES):
        return None
    if isinstance(no.value, ast.Name):
        return modelos.get(no.value.id)
    if isinstance(no.value, ast.Attribute) and no.value.attr in modelos.values():
        return no.value.attr
    return None


def _modelo_lido_por_funcao(no: ast.AST) -> str | None:
    """`_compras_validas()` (ou `modulo._compras_validas()`): o modelo cujo queryset a função devolve, ou `None`."""
    if not isinstance(no, ast.Call):
        return None
    func = no.func
    nome = func.id if isinstance(func, ast.Name) else func.attr if isinstance(func, ast.Attribute) else None
    return LEITORES_INDIRETOS.get(nome) if nome else None


def _cadeia(no: ast.AST, pais: dict[ast.AST, ast.AST]) -> tuple[ast.AST, set[str]]:
    """Sobe de `Modelo.objects` pela cadeia de métodos: (o topo da cadeia, os nomes dos métodos chamados)."""
    metodos: set[str] = set()
    while (pai := pais.get(no)) is not None:
        if isinstance(pai, ast.Attribute) and pai.value is no:
            metodos.add(pai.attr)
        elif not (
            (isinstance(pai, ast.Subscript) and pai.value is no) or (isinstance(pai, ast.Call) and pai.func is no)
        ):
            break
        no = pai
    return no, metodos


def _cabecalhos(instrucao: ast.stmt) -> list[ast.AST]:
    """A instrução simples inteira, ou só o cabeçalho (`for ... in X`, `if X`, `with X`) da composta."""
    if not hasattr(instrucao, "body"):
        return [instrucao]
    achados: list[ast.AST] = [getattr(instrucao, campo) for campo in ("iter", "test") if hasattr(instrucao, campo)]
    return [*achados, *getattr(instrucao, "items", [])]


def _coberta(
    topo: ast.AST,
    pais: dict[ast.AST, ast.AST],
    funcao: ast.AST,
    filtros: _Filtros,
    escopos: frozenset[str],
) -> bool:
    if _aplica_o_filtro(topo, filtros, escopos):  # a própria cadeia (inclui os argumentos dela)
        return True
    pai = pais.get(topo)
    if isinstance(pai, ast.keyword):
        pai = pais.get(pai)
    if isinstance(pai, ast.Call) and pai.func is not topo and _aplica_o_filtro(pai.func, filtros, escopos):
        return True  # argumento direto de uma função de escopo/visibilidade
    atribuicao = pais.get(topo)
    if isinstance(atribuicao, ast.Assign) and len(atribuicao.targets) == 1:
        alvo: ast.AST = atribuicao.targets[0]
    elif isinstance(atribuicao, (ast.AnnAssign, ast.NamedExpr)):
        alvo = atribuicao.target
    else:
        return False
    if not isinstance(alvo, ast.Name):
        return False
    for instrucao in ast.walk(funcao):  # uma instrução seguinte da mesma função usa a variável COM a visibilidade
        if isinstance(instrucao, ast.stmt) and instrucao.lineno > atribuicao.lineno:
            for parte in _cabecalhos(instrucao):
                if any(isinstance(n, ast.Name) and n.id == alvo.id for n in ast.walk(parte)) and _aplica_o_filtro(
                    parte, filtros, escopos
                ):
                    return True
    return False


def achar_leituras(fonte: str, caminho: str, escopos: frozenset[str] = frozenset()) -> list[str]:
    """Chaves ("caminho::função::Modelo") das leituras `Modelo.objects` que nenhum filtro cobre. Ver o módulo."""
    arvore = ast.parse(fonte)
    lidos = (
        MODELOS_COM_ANO + MODELOS_LIDOS_ALEM_DOS_COM_ANO + (MODELOS_DA_TRILHA if caminho.startswith("views") else ())
    )
    filtros, modelos = _importacoes(arvore, lidos)
    pais = {filho: pai for pai in ast.walk(arvore) for filho in ast.iter_child_nodes(pai)}
    achadas: list[tuple[int, int, str]] = []
    for no in ast.walk(arvore):
        modelo = _modelo_lido(no, modelos) or _modelo_lido_por_funcao(no)
        if modelo is None or not isinstance(no, (ast.Attribute, ast.Call)):
            continue
        topo, metodos = _cadeia(no, pais)
        if metodos & ESCRITAS:
            continue
        donos: list[ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef] = []  # de fora para dentro
        pai = pais.get(no)
        while pai is not None:
            if isinstance(pai, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                donos.insert(0, pai)
            pai = pais.get(pai)
        nomes = [d.name for d in donos]
        escopo: ast.AST = next((d for d in reversed(donos) if not isinstance(d, ast.ClassDef)), arvore)
        atribuicao = pais.get(topo)
        no_corpo_da_classe = bool(donos) and isinstance(donos[-1], ast.ClassDef)
        coberta_pelo_get_queryset = False
        if (  # `queryset = Modelo.objects...` no corpo da classe: o mesmo rótulo do `get_queryset`
            no_corpo_da_classe
            and isinstance(atribuicao, ast.Assign)
            and any(isinstance(a, ast.Name) and a.id == "queryset" for a in atribuicao.targets)
        ):
            nomes.append("get_queryset")
            escopo = donos[-1]
            coberta_pelo_get_queryset = any(
                isinstance(m, ast.FunctionDef) and m.name == "get_queryset" and _aplica_o_filtro(m, filtros, escopos)
                for m in donos[-1].body
            )
        if coberta_pelo_get_queryset or _coberta(topo, pais, escopo, filtros, escopos):
            continue
        achadas.append((no.lineno, no.col_offset, f"{caminho}::{'.'.join(nomes) or '<modulo>'}::{modelo}"))
    vistas: dict[str, int] = {}
    chaves: list[str] = []
    for _, _, chave in sorted(achadas):
        vistas[chave] = vistas.get(chave, 0) + 1
        chaves.append(chave if vistas[chave] == 1 else f"{chave}#{vistas[chave]}")
    return sorted(chaves)


def escopos_que_aplicam_o_filtro(raiz: Path) -> frozenset[str]:
    """As funções de `ESCOPOS` cuja definição usa a visibilidade (desde o PR 2, as duas)."""
    arquivo = raiz / ARQUIVO_DOS_ESCOPOS
    if not arquivo.exists():
        return frozenset()
    arvore = ast.parse(arquivo.read_text(encoding="utf-8"))
    filtros, _ = _importacoes(arvore)
    return frozenset(
        no.name
        for no in ast.walk(arvore)
        if isinstance(no, ast.FunctionDef) and no.name in ESCOPOS and _aplica_o_filtro(no, filtros, frozenset())
    )


def escopos_fora_do_arquivo_que_aplicam_o_filtro(raiz: Path) -> frozenset[str]:
    """As funções de `ESCOPOS_FORA_DO_ARQUIVO` cuja definição (no arquivo indicado) usa a visibilidade."""
    vivos: set[str] = set()
    for arquivo_rel in sorted(set(ESCOPOS_FORA_DO_ARQUIVO.values())):
        arquivo = raiz / arquivo_rel
        if not arquivo.exists():
            continue
        arvore = ast.parse(arquivo.read_text(encoding="utf-8"))
        filtros, _ = _importacoes(arvore)
        nomes = {nome for nome, destino in ESCOPOS_FORA_DO_ARQUIVO.items() if destino == arquivo_rel}
        vivos |= {
            no.name
            for no in ast.walk(arvore)
            if isinstance(no, ast.FunctionDef) and no.name in nomes and _aplica_o_filtro(no, filtros, frozenset())
        }
    return frozenset(vivos)


def arquivos_de_leitura(raiz: Path) -> list[Path]:
    """Views (`views*.py`, `views/**`, `views_gcal/**`) e os serviços de leitura para pessoas."""
    arquivos = set(raiz.glob("views*.py"))
    for pasta in raiz.glob("views*"):
        if pasta.is_dir():
            arquivos |= set(pasta.rglob("*.py"))
    for nome in SERVICOS_DE_LEITURA:
        arquivos |= set(raiz.rglob(nome))
    return sorted(a for a in arquivos if "tests" not in a.relative_to(raiz).parts)


def _decide_por_capacidade(funcao: ast.AST) -> bool:
    """O corpo menciona `is_superuser` (atributo) ou a string `"manage_admin_registries"`."""
    for no in ast.walk(funcao):
        if isinstance(no, ast.Attribute) and no.attr == "is_superuser":
            return True
        if isinstance(no, ast.Constant) and no.value == CAPACIDADE_DO_HISTORICO:
            return True
    return False


def capacidade_na_leitura(fonte: str, caminho: str) -> list[str]:
    """Chaves ("caminho::Classe.função") das funções que leem com um `q_visivel_*` (chamado nelas mesmas) e decidem por superusuário ou
    pela capacidade do DAT no mesmo corpo. Ver o módulo (F6)."""
    arvore = ast.parse(fonte)
    filtros, _ = _importacoes(arvore)
    pais = {filho: pai for pai in ast.walk(arvore) for filho in ast.iter_child_nodes(pai)}
    achadas: list[str] = []
    for no in ast.walk(arvore):
        if not isinstance(no, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        if not (_aplica_o_filtro(no, filtros, frozenset()) and _decide_por_capacidade(no)):
            continue
        nomes: list[str] = []
        dono: ast.AST | None = no
        while dono is not None:
            if isinstance(dono, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                nomes.insert(0, dono.name)
            dono = pais.get(dono)
        achadas.append(f"{caminho}::{'.'.join(nomes)}")
    return achadas


def capacidade_da_arvore(raiz: Path) -> list[str]:
    """As funções (e métodos) dos arquivos de leitura que misturam a leitura filtrada e a decisão por capacidade. Uma função aninhada que
    mistura acusa também a função de fora (cada uma tem a chave dela: "arquivo::Classe.fora" e "arquivo::Classe.fora.dentro"). Só vale o
    `q_visivel_*` chamado de fato no corpo: um escopo vivo (`scope_solicitacoes`, `scope_auditoria`) não conta como leitura filtrada
    nesta regra."""
    return sorted(
        chave
        for arquivo in arquivos_de_leitura(raiz)
        for chave in capacidade_na_leitura(arquivo.read_text(encoding="utf-8"), arquivo.relative_to(raiz).as_posix())
    )


def leituras_da_arvore(raiz: Path) -> list[str]:
    escopos = escopos_que_aplicam_o_filtro(raiz) | escopos_fora_do_arquivo_que_aplicam_o_filtro(raiz)
    return sorted(
        chave
        for arquivo in arquivos_de_leitura(raiz)
        for chave in achar_leituras(arquivo.read_text(encoding="utf-8"), arquivo.relative_to(raiz).as_posix(), escopos)
    )


def entradas_invalidas(allowlist: dict[str, tuple[str, str]]) -> list[str]:
    """Entradas da lista sem rótulo conhecido ou sem comentário (a lista só vale com o porquê escrito)."""
    return sorted(c for c, (rotulo, texto) in allowlist.items() if rotulo not in ROTULOS or not texto.strip())


def verificar(
    raiz: Path, allowlist: dict[str, tuple[str, str]] | None = None, capacidade: dict[str, str] | None = None
) -> Achados:
    lista = ALLOWLIST if allowlist is None else allowlist
    permitidas = CAPACIDADE_NA_LEITURA if capacidade is None else capacidade
    achadas = set(leituras_da_arvore(raiz))
    return Achados(
        fora_da_lista=sorted(achadas - lista.keys()),
        obsoletas=sorted(lista.keys() - achadas),
        invalidas=entradas_invalidas(lista),
        capacidade=tuple(sorted(set(capacidade_da_arvore(raiz)) - permitidas.keys())),
    )


def capacidade_obsoleta(raiz: Path, capacidade: dict[str, str] | None = None) -> list[str]:
    """Entradas de `CAPACIDADE_NA_LEITURA` cuja função já não mistura leitura filtrada e decisão por capacidade (ou não existe mais):
    a lista não guarda lixo. À parte de `verificar` porque só vale para a árvore real."""
    permitidas = CAPACIDADE_NA_LEITURA if capacidade is None else capacidade
    return sorted(permitidas.keys() - set(capacidade_da_arvore(raiz)))


def main(argv: list[str]) -> int:
    raiz = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[1] / "apps" / "core"
    achados = verificar(raiz)
    for chave in achados.fora_da_lista:
        print(f"leitura sem o filtro de visibilidade e fora da lista: {chave}")
    for chave in achados.obsoletas:
        print(f"entrada da lista sem leitura correspondente (cobriu ou apagou a leitura? tire a entrada): {chave}")
    for chave in achados.invalidas:
        print(f"entrada da lista sem rótulo conhecido ou sem comentário: {chave}")
    for chave in achados.capacidade:
        print(
            "função que lê com `q_visivel_*` e também decide por `is_superuser` ou `manage_admin_registries` (quem vê o histórico é só "
            f"`ve_historico`; se é outra decisão, liste em CAPACIDADE_NA_LEITURA com o porquê): {chave}"
        )
    obsoletas_da_capacidade = capacidade_obsoleta(raiz)
    for chave in obsoletas_da_capacidade:
        print(f"entrada de CAPACIDADE_NA_LEITURA sem a mistura correspondente (tire a entrada): {chave}")
    if any(c.rsplit("#", 1)[-1].isdigit() for c in achados.fora_da_lista if "#" in c):
        print(
            "\nA chave com `#2`, `#3` é POSICIONAL (conta só as leituras sem filtro da função): confira as OUTRAS leituras da mesma função "
            "antes de acrescentar o sufixo à lista, porque a leitura quebrada pode ser a que ficou SEM sufixo."
        )
    if achados.vazio() and not obsoletas_da_capacidade:
        print(f"visibilidade por ano: {len(ALLOWLIST)} leituras listadas, nenhuma fora da lista.")
        return 0
    print("\nCubra a leitura com o `Q` de services/visibilidade_ano.py ou liste-a em ALLOWLIST (rótulo e comentário).")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
