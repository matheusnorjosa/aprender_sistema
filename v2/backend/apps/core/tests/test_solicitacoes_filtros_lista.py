"""
Filtros novos de `GET /api/solicitacoes/` para a tela "Todos os Eventos" (decisão de Matheus, 22/12/2026):
`projeto`, `municipio`, `uf`, `tipo_evento`, `formador`, `coordenador`, `gcal` e `online`
(`services/solicitacao_filtros_lista.py`).

O que estes testes seguram:
- cada filtro acha o que a coluna correspondente mostra (projeto nas 3 vagas; coordenador é o responsável
  ou um que acompanha; Google segue as etiquetas da lista) e não repete evento;
- o formato inválido é 400 no formato padrão (`detail`, `code`, `errors`), nunca 500; id que não existe é lista vazia
  (a API não diz se o id existe);
- o escopo vem primeiro: quem não é global, com qualquer filtro novo, vê no máximo o que já via, e o id de outro
  setor nunca aparece; superusuário, DAT e Controle veem tudo;
- a lista não ganha consulta por linha, e as ações que não são a lista ignoram os parâmetros.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import FuncaoSetor, Gerencia, Participation, PermissaoFuncional, Solicitacao
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.services.rbac_permissions import invalidate_user_functional_permissions_cache
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
)

pytestmark = pytest.mark.django_db

LISTA = "/api/solicitacoes/"


class Mundo:
    """Dois setores (A e B), quatro eventos para distinguir cada filtro e as pessoas de cada papel."""

    def __init__(self) -> None:
        self.gerencia_a = GerenciaFactory()
        self.gerencia_b = GerenciaFactory()
        self.projeto_a = ProjetoFactory(gerencia=self.gerencia_a)
        self.projeto_a2 = ProjetoFactory(gerencia=self.gerencia_a)
        self.projeto_b = ProjetoFactory(gerencia=self.gerencia_b)
        self.crato = MunicipioFactory(nome="Crato", uf="CE")
        self.sobral = MunicipioFactory(nome="Sobral", uf="CE")
        self.recife = MunicipioFactory(nome="Recife", uf="PE")
        self.formacao = TipoEventoFactory(nome="Formação")
        self.reuniao = TipoEventoFactory(nome="Reunião")

        self.coord_a = self.pessoa("COORDENADOR", self.gerencia_a)
        self.gerente_a = self.pessoa("GERENTE", self.gerencia_a)
        self.formador_a = self.pessoa("FORMADOR", self.gerencia_a)
        self.apoio_a = self.pessoa("APOIO", self.gerencia_a)
        self.extra_a = self.pessoa("COORDENADOR", self.gerencia_a)
        self.coord_b = self.pessoa("COORDENADOR", self.gerencia_b)
        self.formador_b = self.pessoa("FORMADOR", self.gerencia_b)

        self.dat = UsuarioFactory()
        com_pacote_do_dat(self.dat)
        self.controle = UsuarioFactory()
        com_pacote_do_controle(self.controle)
        self.super = UsuarioFactory(superuser=True)
        # Os outros dois jeitos de ser global para LER (`user_is_solicitacao_global`): a aprovadora por vínculo (GERENTE
        # vigente na Superintendência) e quem tem a capacidade `approve_solicitation` (aqui, pela função de um papel comum).
        superintendencia, _ = Gerencia.objects.get_or_create(
            nome=GERENCIA_APROVADORA_NOME, defaults={"nome_setor": "Super", "ativo": True}
        )
        self.aprovadora = self.pessoa("GERENTE", superintendencia)
        gerencia_c = GerenciaFactory()
        self.com_approve = self.pessoa("COORDENADOR", gerencia_c)
        funcao = FuncaoSetor.objects.get(gerencia=gerencia_c, papel_base="COORDENADOR", padrao=True)
        funcao.capacidades.add(PermissaoFuncional.objects.get(codename="approve_solicitation"))
        invalidate_user_functional_permissions_cache(self.com_approve.pk)
        self._n = 0

        # e1: setor A, Crato/CE, formação, aprovado, no Google, presencial, um formador, responsável coord_a.
        self.e1 = self.evento(
            self.coord_a,
            projeto=self.projeto_a,
            municipio=self.crato,
            tipo_evento=self.formacao,
            coordenador=self.coord_a,
            status="aprovado",
            gcal_status="PUBLISHED",
            participantes=((self.formador_a, "FORMADOR"),),
        )
        # e2: setor A, dois projetos (o 2º na vaga 2), Sobral/CE, reunião, pendente, online, coordenador extra.
        self.e2 = self.evento(
            self.coord_a,
            projeto=self.projeto_a,
            projeto_2=self.projeto_a2,
            municipio=self.sobral,
            tipo_evento=self.reuniao,
            coordenador=self.coord_a,
            status="pendente",
            is_online=True,
            participantes=((self.extra_a, "COORD_ACOMPANHA"),),
        )
        # e3: setor B, Recife/PE, formação, cancelado na agenda (que segue marcado como publicado).
        self.e3 = self.evento(
            self.coord_b,
            projeto=self.projeto_b,
            municipio=self.recife,
            tipo_evento=self.formacao,
            coordenador=self.coord_b,
            status="aprovado",
            gcal_status="PUBLISHED",
            cancelado_na_agenda=True,
            participantes=((self.formador_b, "FORMADOR"),),
        )
        # e4: setor B, Crato/CE, reunião, aprovado, no Google pela planilha, com edição ainda não enviada.
        self.e4 = self.evento(
            self.coord_b,
            projeto=self.projeto_b,
            municipio=self.crato,
            tipo_evento=self.reuniao,
            coordenador=self.coord_b,
            status="aprovado",
            publicado_fora_do_sistema=True,
            gcal_atualizacao_pendente_em=timezone.now(),
            participantes=((self.formador_a, "FORMADOR"), (self.formador_b, "FORMADOR")),
        )

    def pessoa(self, papel: str, gerencia: Any) -> Any:
        user = UsuarioFactory()
        com_papel(user, papel, gerencia=gerencia)
        return user

    def evento(self, criador: Any, *, participantes: tuple[tuple[Any, str], ...] = (), **campos: Any) -> Solicitacao:
        self._n += 1
        inicio = timezone.now() + timedelta(days=self._n)
        evento = SolicitacaoFactory(usuario=criador, inicio=inicio, fim=inicio + timedelta(hours=2), **campos)
        for user, papel in participantes:
            Participation.objects.create(solicitacao=evento, usuario=user, role=papel)
        return evento

    @property
    def todos(self) -> set[int]:
        return {self.e1.pk, self.e2.pk, self.e3.pk, self.e4.pk}


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _cliente(user: Any) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _ids(user: Any, **filtros: Any) -> list[int]:
    resposta = _cliente(user).get(LISTA, {"page_size": 100, **filtros})
    assert resposta.status_code == 200, resposta.content
    return [linha["id"] for linha in resposta.json()["results"]]


def _achados(user: Any, **filtros: Any) -> set[int]:
    ids = _ids(user, **filtros)
    assert len(ids) == len(set(ids)), "evento repetido na lista"
    return set(ids)


# --- cada filtro acha o que a coluna mostra ---------------------------------------------------------------------


def test_sem_filtro_o_dat_ve_os_quatro(mundo: Mundo) -> None:
    assert _achados(mundo.dat) == mundo.todos


# Global para ler: superusuário, DAT, Controle, a aprovadora por vínculo e quem tem `approve_solicitation`.
@pytest.mark.parametrize("ator", ["dat", "super", "controle", "aprovadora", "com_approve"])
def test_quem_e_global_ve_o_sistema_inteiro_com_os_filtros(mundo: Mundo, ator: str) -> None:
    user = getattr(mundo, ator)
    assert _achados(user) == mundo.todos
    assert _achados(user, uf="CE") == {mundo.e1.pk, mundo.e2.pk, mundo.e4.pk}
    assert _achados(user, projeto=mundo.projeto_b.pk) == {mundo.e3.pk, mundo.e4.pk}


def test_projeto_acha_o_evento_em_qualquer_das_vagas(mundo: Mundo) -> None:
    assert _achados(mundo.dat, projeto=mundo.projeto_a.pk) == {mundo.e1.pk, mundo.e2.pk}
    # o 2º projeto do e2 está na vaga 2: a coluna Projeto mostra "A / A2", o filtro tem de achar por ele também
    assert _achados(mundo.dat, projeto=mundo.projeto_a2.pk) == {mundo.e2.pk}
    assert _achados(mundo.dat, projeto=mundo.projeto_b.pk) == {mundo.e3.pk, mundo.e4.pk}


def test_municipio(mundo: Mundo) -> None:
    assert _achados(mundo.dat, municipio=mundo.crato.pk) == {mundo.e1.pk, mundo.e4.pk}
    assert _achados(mundo.dat, municipio=mundo.recife.pk) == {mundo.e3.pk}


def test_uf_ignora_caixa(mundo: Mundo) -> None:
    assert _achados(mundo.dat, uf="PE") == {mundo.e3.pk}
    assert _achados(mundo.dat, uf="pe") == {mundo.e3.pk}
    assert _achados(mundo.dat, uf="CE") == {mundo.e1.pk, mundo.e2.pk, mundo.e4.pk}


def test_tipo_evento(mundo: Mundo) -> None:
    assert _achados(mundo.dat, tipo_evento=mundo.formacao.pk) == {mundo.e1.pk, mundo.e3.pk}
    assert _achados(mundo.dat, tipo_evento=mundo.reuniao.pk) == {mundo.e2.pk, mundo.e4.pk}


def test_formador_e_so_quem_esta_como_formador_sem_repetir_o_evento(mundo: Mundo) -> None:
    assert _achados(mundo.dat, formador=mundo.formador_a.pk) == {mundo.e1.pk, mundo.e4.pk}
    # o e4 tem os dois formadores: aparece uma vez para cada um
    assert _achados(mundo.dat, formador=mundo.formador_b.pk) == {mundo.e3.pk, mundo.e4.pk}
    # quem só acompanha como coordenador não é formador
    assert _achados(mundo.dat, formador=mundo.extra_a.pk) == set()


def test_coordenador_e_o_responsavel_ou_quem_acompanha(mundo: Mundo) -> None:
    assert _achados(mundo.dat, coordenador=mundo.coord_a.pk) == {mundo.e1.pk, mundo.e2.pk}
    # a coluna "Coordenador(es)" mostra os extras: o filtro também os acha
    assert _achados(mundo.dat, coordenador=mundo.extra_a.pk) == {mundo.e2.pk}
    assert _achados(mundo.dat, coordenador=mundo.coord_b.pk) == {mundo.e3.pk, mundo.e4.pk}


def test_coordenador_responsavel_que_tambem_acompanha_nao_repete(mundo: Mundo) -> None:
    Participation.objects.create(solicitacao=mundo.e1, usuario=mundo.coord_a, role="COORD_ACOMPANHA")
    assert _ids(mundo.dat, coordenador=mundo.coord_a.pk).count(mundo.e1.pk) == 1
    resposta = _cliente(mundo.dat).get(LISTA, {"coordenador": mundo.coord_a.pk})
    assert resposta.json()["count"] == 2


def test_online(mundo: Mundo) -> None:
    assert _achados(mundo.dat, online="true") == {mundo.e2.pk}
    assert _achados(mundo.dat, online="false") == {mundo.e1.pk, mundo.e3.pk, mundo.e4.pk}


def test_google_segue_as_etiquetas_da_lista(mundo: Mundo) -> None:
    # sim = "Na agenda": publicado pelo sistema ou pela planilha, e não cancelado
    assert _achados(mundo.dat, gcal="sim") == {mundo.e1.pk, mundo.e4.pk}
    # cancelado = a etiqueta "Cancelado na agenda", que a lista mostra no lugar de "Na agenda"
    assert _achados(mundo.dat, gcal="cancelado") == {mundo.e3.pk}
    # nao = fora do Google (sem publicação e sem cancelamento)
    assert _achados(mundo.dat, gcal="nao") == {mundo.e2.pk}
    # pendente = edição que o Google ainda não mostra (a mesma regra do filtro de Publicar na agenda)
    assert _achados(mundo.dat, gcal="pendente") == {mundo.e4.pk}


@pytest.mark.parametrize("gcal_status", ["NONE", "PENDING", "PUBLISHED", "ERROR"])
def test_google_cada_estado_cai_em_um_so_grupo(mundo: Mundo, gcal_status: str) -> None:
    Solicitacao.objects.filter(pk=mundo.e2.pk).update(gcal_status=gcal_status)
    grupos = [valor for valor in ("sim", "nao", "cancelado") if mundo.e2.pk in _achados(mundo.dat, gcal=valor)]
    assert grupos == (["sim"] if gcal_status == "PUBLISHED" else ["nao"])


def _evento_do_google(mundo: Mundo, *, passado: bool = False, **campos: Any) -> Solicitacao:
    """Evento aprovado do setor A, com os campos do Google dados (e, se `passado`, que já terminou)."""
    inicio = timezone.now() + timedelta(days=-5 if passado else 9)
    campos = {"status": "aprovado", **campos}
    return SolicitacaoFactory(
        usuario=mundo.coord_a,
        projeto=mundo.projeto_a,
        municipio=mundo.crato,
        tipo_evento=mundo.formacao,
        coordenador=mundo.coord_a,
        inicio=inicio,
        fim=inicio + timedelta(hours=2),
        **campos,
    )


@pytest.mark.parametrize("gcal_status", ["NONE", "PENDING", "PUBLISHED", "ERROR"])
@pytest.mark.parametrize("fora_do_sistema", [False, True])
def test_google_cancelado_cai_so_em_cancelado_em_qualquer_estado(
    mundo: Mundo, gcal_status: str, fora_do_sistema: bool
) -> None:
    # O pedido de cancelar grava `cancelado_na_agenda` antes de o Google confirmar: nesse intervalo o status é PENDING (ou
    # ERROR, se falhou), não PUBLISHED. A lista mostra "Cancelando…"/"Erro ao cancelar" no lugar de "Na agenda".
    cancelado = _evento_do_google(
        mundo, cancelado_na_agenda=True, gcal_status=gcal_status, publicado_fora_do_sistema=fora_do_sistema
    )

    grupos = [valor for valor in ("sim", "nao", "cancelado") if cancelado.pk in _achados(mundo.dat, gcal=valor)]

    assert grupos == ["cancelado"]


def test_google_pendente_so_o_que_o_google_ainda_vai_receber(mundo: Mundo) -> None:
    agora = timezone.now()
    esperado = _evento_do_google(mundo, gcal_status="PUBLISHED", gcal_atualizacao_pendente_em=agora)
    # Cada um destes TEM a marca de edição não enviada e, por isso, mostra que a regra olha o resto:
    ja_terminou = _evento_do_google(mundo, passado=True, gcal_status="PUBLISHED", gcal_atualizacao_pendente_em=agora)
    aguardando_aprovacao = _evento_do_google(
        mundo, status="pendente", gcal_status="PUBLISHED", gcal_atualizacao_pendente_em=agora
    )
    reprovado = _evento_do_google(
        mundo, status="reprovado", gcal_status="PUBLISHED", gcal_atualizacao_pendente_em=agora
    )
    cancelado = _evento_do_google(
        mundo, gcal_status="PUBLISHED", cancelado_na_agenda=True, gcal_atualizacao_pendente_em=agora
    )
    sem_a_marca = _evento_do_google(mundo, gcal_status="PUBLISHED")

    achados = _achados(mundo.dat, gcal="pendente")

    assert esperado.pk in achados
    for fora in (ja_terminou, aguardando_aprovacao, reprovado, cancelado, sem_a_marca):
        assert fora.pk not in achados
    # O mesmo que a lista chama de `atualizacao_pendente` em cada linha: o filtro e a etiqueta não divergem.
    linhas = _cliente(mundo.dat).get(LISTA, {"page_size": 100}).json()["results"]
    assert achados == {linha["id"] for linha in linhas if linha["atualizacao_pendente"]}


def test_filtros_se_somam(mundo: Mundo) -> None:
    assert _achados(mundo.dat, uf="CE", tipo_evento=mundo.formacao.pk) == {mundo.e1.pk}
    assert _achados(mundo.dat, municipio=mundo.crato.pk, formador=mundo.formador_a.pk, gcal="sim") == {
        mundo.e1.pk,
        mundo.e4.pk,
    }
    assert _achados(mundo.dat, municipio=mundo.recife.pk, online="true") == set()


def test_soma_com_os_filtros_que_ja_existiam(mundo: Mundo) -> None:
    assert _achados(mundo.dat, uf="CE", status="aprovado") == {mundo.e1.pk, mundo.e4.pk}
    assert _achados(mundo.dat, gerencia_id=mundo.gerencia_b.pk, formador=mundo.formador_a.pk) == {mundo.e4.pk}


def test_parametro_vazio_vale_como_ausente(mundo: Mundo) -> None:
    assert (
        _achados(
            mundo.dat, projeto="", municipio="", uf="", tipo_evento="", formador="", coordenador="", gcal="", online=""
        )
        == mundo.todos
    )


def test_id_que_nao_existe_e_lista_vazia_nao_erro(mundo: Mundo) -> None:
    for chave in ("projeto", "municipio", "tipo_evento", "formador", "coordenador"):
        assert _achados(mundo.dat, **{chave: 999999}) == set()
    assert _achados(mundo.dat, uf="ZZ") == set()


def test_ordenacao_estavel_por_data_e_id(mundo: Mundo) -> None:
    ids = _ids(mundo.dat, ordering="-inicio,id")
    assert ids == [mundo.e4.pk, mundo.e3.pk, mundo.e2.pk, mundo.e1.pk]
    assert _ids(mundo.dat, ordering="inicio,id") == [mundo.e1.pk, mundo.e2.pk, mundo.e3.pk, mundo.e4.pk]


# --- formato inválido é 400, nunca 500 --------------------------------------------------------------------------

INTEIROS = ("projeto", "municipio", "tipo_evento", "formador", "coordenador")
LIXO_INTEIRO = ("abc", "-1", "0", "1.5", "1e3", "²", " 1", "1 ", "99999999999999999999", "2147483648", "٣", "1٣")


@pytest.mark.parametrize("valor", LIXO_INTEIRO)
@pytest.mark.parametrize("chave", INTEIROS)
def test_id_fora_do_formato_e_400_no_formato_padrao(mundo: Mundo, chave: str, valor: str) -> None:
    resposta = _cliente(mundo.dat).get(LISTA, {chave: valor})
    assert resposta.status_code == 400, resposta.content
    corpo = resposta.json()
    assert corpo["code"] == "VALIDATION_ERROR"
    assert chave in corpo["errors"]
    assert chave in corpo["detail"]


@pytest.mark.parametrize(
    "chave,valor",
    [("uf", "CEE"), ("uf", "C"), ("uf", "1A"), ("uf", "Ç"), ("gcal", "talvez"), ("online", "talvez"), ("online", "1")],
)
def test_valor_fora_do_formato_e_400(mundo: Mundo, chave: str, valor: str) -> None:
    resposta = _cliente(mundo.dat).get(LISTA, {chave: valor})
    assert resposta.status_code == 400, resposta.content
    assert resposta.json()["code"] == "VALIDATION_ERROR"
    assert chave in resposta.json()["errors"]


def test_o_maior_id_aceito_e_o_do_inteiro_do_banco(mundo: Mundo) -> None:
    assert _achados(mundo.dat, projeto=2147483647) == set()


# --- o escopo vem primeiro --------------------------------------------------------------------------------------

FILTROS_NOVOS = (
    "projeto",
    "municipio",
    "uf",
    "tipo_evento",
    "formador",
    "coordenador",
    "gcal",
    "online",
)


def _todos_os_filtros_do_evento(mundo: Mundo, evento: Solicitacao) -> list[dict[str, Any]]:
    """Um pedido para cada filtro novo, com o valor que ACHA o evento dado (a pior hora para vazar)."""
    formadores = list(
        Participation.objects.filter(solicitacao=evento, role="FORMADOR").values_list("usuario_id", flat=True)
    )
    pedidos: list[dict[str, Any]] = [
        {"projeto": evento.projeto_id},
        {"municipio": evento.municipio_id},
        {"uf": evento.municipio.uf},
        {"tipo_evento": evento.tipo_evento_id},
        {"coordenador": evento.coordenador_id},
        {"online": "true" if evento.is_online else "false"},
        {"gcal": "sim"},
        {"gcal": "nao"},
        {"gcal": "cancelado"},
        {"gcal": "pendente"},
    ]
    pedidos += [{"formador": pk} for pk in formadores]
    return pedidos


@pytest.mark.parametrize("ator", ["coord_a", "gerente_a", "formador_a", "apoio_a", "coord_b"])
def test_quem_nao_e_global_com_os_filtros_novos_ve_no_maximo_o_que_ja_via(mundo: Mundo, ator: str) -> None:
    user = getattr(mundo, ator)
    antes = _achados(user)
    for evento in (mundo.e1, mundo.e2, mundo.e3, mundo.e4):
        for pedido in _todos_os_filtros_do_evento(mundo, evento):
            assert _achados(user, **pedido) <= antes, f"{ator} {pedido}: o filtro mostrou o que o escopo não mostra"


def test_o_id_de_outro_setor_nunca_aparece_para_a_gerente_do_setor_a(mundo: Mundo) -> None:
    assert mundo.e3.pk not in _achados(mundo.gerente_a)
    # o formador B, o projeto B, o coordenador B, a UF e o município do e3: nenhum traz o evento do setor B
    assert _achados(mundo.gerente_a, formador=mundo.formador_b.pk) == set()
    assert _achados(mundo.gerente_a, projeto=mundo.projeto_b.pk) == set()
    assert _achados(mundo.gerente_a, coordenador=mundo.coord_b.pk) == set()
    assert _achados(mundo.gerente_a, municipio=mundo.recife.pk) == set()
    assert _achados(mundo.gerente_a, uf="PE") == set()
    assert _achados(mundo.gerente_a, gcal="cancelado") == set()


def test_coordenador_so_ve_o_que_ja_via_e_o_filtro_so_restringe(mundo: Mundo) -> None:
    antes = _achados(mundo.coord_a)
    assert antes == {mundo.e1.pk, mundo.e2.pk}
    assert _achados(mundo.coord_a, uf="CE") == {mundo.e1.pk, mundo.e2.pk}
    assert _achados(mundo.coord_a, municipio=mundo.crato.pk) == {mundo.e1.pk}


def test_formador_sem_vinculo_de_gestao_nao_ve_o_evento_em_que_participa_pela_lista_global(mundo: Mundo) -> None:
    # o formador do e1 e do e4 participa, mas `/api/solicitacoes/` só mostra o que criou ou coordena
    assert _achados(mundo.formador_a) == set()
    assert _achados(mundo.formador_a, formador=mundo.formador_a.pk) == set()


# --- sem consulta por linha -------------------------------------------------------------------------------------


def _consultas(user: Any, **filtros: Any) -> int:
    cliente = _cliente(user)
    cliente.get(LISTA, filtros)  # esquenta o cache de permissões
    with CaptureQueriesContext(connection) as capturadas:
        assert cliente.get(LISTA, filtros).status_code == 200
    return len(capturadas)


def test_a_lista_filtrada_nao_ganha_consulta_por_evento(mundo: Mundo) -> None:
    Solicitacao.objects.filter(pk__in=[mundo.e2.pk, mundo.e3.pk, mundo.e4.pk]).delete()
    filtros = {
        "projeto": mundo.projeto_a.pk,
        "municipio": mundo.crato.pk,
        "uf": "CE",
        "tipo_evento": mundo.formacao.pk,
        "formador": mundo.formador_a.pk,
        "coordenador": mundo.coord_a.pk,
        "gcal": "sim",
        "online": "false",
    }
    com_um = _consultas(mundo.dat, **filtros)
    for _ in range(2):
        outro = mundo.evento(
            mundo.coord_a,
            projeto=mundo.projeto_a,
            municipio=mundo.crato,
            tipo_evento=mundo.formacao,
            coordenador=mundo.coord_a,
            status="aprovado",
            gcal_status="PUBLISHED",
            participantes=((mundo.formador_a, "FORMADOR"), (mundo.extra_a, "COORD_ACOMPANHA")),
        )
        assert outro.pk
    resposta = _cliente(mundo.dat).get(LISTA, filtros)
    assert resposta.json()["count"] == 3
    assert _consultas(mundo.dat, **filtros) == com_um


# --- só a lista lê os parâmetros: o resto da API fica como estava -----------------------------------------------


def test_o_detalhe_ignora_os_parametros_de_lista(mundo: Mundo) -> None:
    cliente = _cliente(mundo.dat)
    assert cliente.get(f"{LISTA}{mundo.e1.pk}/", {"projeto": "abc", "uf": "XYZ"}).status_code == 200
    # o filtro de lista não esconde o detalhe de quem o escopo deixa ver
    assert cliente.get(f"{LISTA}{mundo.e1.pk}/", {"municipio": mundo.recife.pk}).status_code == 200


def test_mine_continua_valendo_com_os_filtros(mundo: Mundo) -> None:
    assert _achados(mundo.coord_a, mine="true", uf="CE") == {mundo.e1.pk, mundo.e2.pk}
    assert _achados(mundo.coord_a, mine="true", municipio=mundo.sobral.pk) == {mundo.e2.pk}
    assert _achados(mundo.dat, mine="true", uf="CE") == set()  # o DAT não criou nenhum
