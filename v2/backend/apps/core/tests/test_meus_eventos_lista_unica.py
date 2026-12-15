"""
Meus Eventos numa lista só (decisões de Matheus, 14/12/2026): `GET /api/me/events/`.

Quem vê o quê, sem repetir evento:
- o que a pessoa criou, em qualquer status; o em que é a coordenadora responsável (FK `coordenador`), em
  qualquer status, mesmo criado por outra pessoa (o Apoio cria em nome do coordenador), se ela coordena a
  gerência do projeto e pode editar; quem foi só nomeada vê o APROVADO, sem ações;
- o em que participa (formador, coordenador a mais, convidado), só aprovado;
- GERENTE: os da gerência dela, em qualquer status; APOIO: os aprovados da gerência, com ou sem a
  permissão de publicar (só aqui: `/api/solicitacoes/` segue pedindo a permissão);
- quem é global (superusuário, Controle, DAT) vê aqui só os dele, não o sistema inteiro.

Publicar, editar e excluir não mudam. `acoes` só vem no que a pessoa criou ou é responsável, e
`pode_editar`/`pode_excluir` repetem o que o PATCH e o DELETE fazem.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import FuncaoSetor, Participation, PermissaoFuncional, Solicitacao
from apps.core.services.rbac_permissions import invalidate_user_functional_permissions_cache
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
)

pytestmark = pytest.mark.django_db

STATUS = ("pendente", "aprovado", "reprovado")


class Mundo:
    """Duas gerências (A e B) com as pessoas de A, e uma fábrica de eventos com início distinto."""

    def __init__(self) -> None:
        self.gerencia_a = GerenciaFactory()
        self.gerencia_b = GerenciaFactory()
        self.projeto_a = ProjetoFactory(gerencia=self.gerencia_a)
        self.projeto_b = ProjetoFactory(gerencia=self.gerencia_b)
        self.coord = self.pessoa("COORDENADOR")
        self.outro_coord = self.pessoa("COORDENADOR")
        self.apoio = self.pessoa("APOIO")
        self.gerente = self.pessoa("GERENTE")
        self.formador = self.pessoa("FORMADOR")
        self._n = 0

    def pessoa(self, papel: str | None = None) -> Any:
        user = UsuarioFactory()
        if papel:
            com_papel(user, papel, gerencia=self.gerencia_a)
        return user

    def evento(
        self,
        criador: Any,
        *,
        status: str = "aprovado",
        responsavel: Any = None,
        projeto: Any = None,
        participantes: tuple[tuple[Any, str], ...] = (),
        **extra: Any,
    ) -> Solicitacao:
        self._n += 1
        inicio = timezone.now() + timedelta(days=self._n)
        evento = SolicitacaoFactory(
            usuario=criador,
            coordenador=responsavel,
            projeto=projeto or self.projeto_a,
            status=status,
            inicio=inicio,
            fim=inicio + timedelta(hours=2),
            **extra,
        )
        for user, papel in participantes:
            Participation.objects.create(solicitacao=evento, usuario=user, role=papel)
        return evento


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _cliente(user: Any) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _linhas(user: Any, **filtros: str) -> dict[int, dict[str, Any]]:
    resposta = _cliente(user).get(reverse("core:me-events"), {"page_size": 100, **filtros})
    assert resposta.status_code == 200, resposta.content
    linhas = resposta.json()["results"]
    por_id = {linha["id"]: linha for linha in linhas}
    assert len(por_id) == len(linhas), "evento repetido na lista"
    return por_id


def _ver(user: Any, evento: Solicitacao) -> int:
    return _cliente(user).get(f"/api/solicitacoes/{evento.pk}/").status_code


def _editar(user: Any, evento: Solicitacao) -> int:
    return _cliente(user).patch(f"/api/solicitacoes/{evento.pk}/", {"observacoes": "x"}, format="json").status_code


def _excluir(user: Any, evento: Solicitacao) -> int:
    return _cliente(user).delete(f"/api/solicitacoes/{evento.pk}/").status_code


# ---------------------------------------------------------------- coordenador responsável


def test_responsavel_ve_em_qualquer_status_o_que_o_apoio_criou_em_nome_dele(mundo):
    proprios = [mundo.evento(mundo.apoio, responsavel=mundo.coord, status=s) for s in STATUS]

    linhas = _linhas(mundo.coord)

    assert set(linhas) == {e.pk for e in proprios}
    assert {linha["meu_papel"] for linha in linhas.values()} == {"responsavel"}


def test_outro_coordenador_da_mesma_gerencia_nao_ve_o_evento_em_nome_de_outro(mundo):
    alheios = [mundo.evento(mundo.apoio, responsavel=mundo.coord, status=s) for s in STATUS]
    alheios += [mundo.evento(mundo.coord, responsavel=mundo.coord, status=s) for s in STATUS]

    assert _linhas(mundo.outro_coord) == {}
    assert [_ver(mundo.outro_coord, e) for e in alheios] == [404] * 6


# ---------------------------------------------------------------- participação


def test_participante_so_ve_o_aprovado_dos_outros(mundo):
    aprovados = []
    for papel in ("FORMADOR", "COORD_ACOMPANHA", "CONVIDADO"):
        for s in STATUS:
            evento = mundo.evento(mundo.coord, status=s, participantes=((mundo.formador, papel),))
            if s == "aprovado":
                aprovados.append(evento)
    mundo.evento(mundo.coord)  # da mesma gerência, sem a pessoa: o formador não vê o setor

    linhas = _linhas(mundo.formador)

    assert set(linhas) == {e.pk for e in aprovados}
    assert {linha["meu_papel"] for linha in linhas.values()} == {"participo"}
    assert {linha["acoes"] for linha in linhas.values()} == {None}


def test_quem_cria_participa_e_responde_ve_o_evento_uma_vez(mundo):
    evento = mundo.evento(
        mundo.coord,
        responsavel=mundo.coord,
        participantes=((mundo.coord, "COORDENADOR"), (mundo.coord, "FORMADOR"), (mundo.formador, "FORMADOR")),
    )

    assert list(_linhas(mundo.coord)) == [evento.pk]


# ---------------------------------------------------------------- "Meu papel"


def test_meu_papel(mundo):
    eu = mundo.coord
    esperado = {
        mundo.evento(eu, responsavel=mundo.outro_coord).pk: "criei",
        mundo.evento(eu, responsavel=eu, participantes=((eu, "COORDENADOR"),)).pk: "criei",
        mundo.evento(eu, participantes=((eu, "FORMADOR"),)).pk: "criei_participo",
        mundo.evento(eu, responsavel=eu, coordenador_acompanha=True).pk: "criei_participo",
        mundo.evento(eu, coordenador_acompanha=True).pk: "criei_participo",  # sem FK: quem criou responde
        mundo.evento(mundo.apoio, responsavel=eu, participantes=((eu, "FORMADOR"),)).pk: "responsavel",
        mundo.evento(mundo.apoio, participantes=((eu, "CONVIDADO"),)).pk: "participo",
    }

    assert {pk: linha["meu_papel"] for pk, linha in _linhas(eu).items()} == esperado


# ---------------------------------------------------------------- busca e status


def test_busca_e_status_valem_para_a_lista_toda_sem_alargar(mundo):
    def em(nome):
        return MunicipioFactory(nome=nome)

    eu = mundo.coord
    criado = mundo.evento(eu, status="pendente", municipio=em("Vila Busca"))
    pelo_apoio = mundo.evento(mundo.apoio, responsavel=eu, status="pendente", municipio=em("Serra Busca"))
    participo = mundo.evento(mundo.outro_coord, participantes=((eu, "FORMADOR"),), municipio=em("Porto Busca"))
    mundo.evento(mundo.outro_coord, status="pendente", municipio=em("Lagoa Busca"))  # de outro: não entra

    assert set(_linhas(eu, q="busca")) == {criado.pk, pelo_apoio.pk, participo.pk}
    assert set(_linhas(eu, status="pendente")) == {criado.pk, pelo_apoio.pk}
    assert set(_linhas(eu, q="serra", status="pendente")) == {pelo_apoio.pk}
    assert _linhas(eu, q="busca", status="reprovado") == {}


def test_busca_alcanca_o_setor_de_quem_acompanha(mundo):
    do_setor = mundo.evento(mundo.coord, municipio=MunicipioFactory(nome="Campo Busca"))
    mundo.evento(mundo.coord, projeto=mundo.projeto_b, municipio=MunicipioFactory(nome="Campo de Outro Setor"))
    mundo.evento(mundo.coord, municipio=MunicipioFactory(nome="Outro Lugar"))

    assert set(_linhas(mundo.apoio, q="campo")) == {do_setor.pk}
    assert set(_linhas(mundo.gerente, q="campo")) == {do_setor.pk}


def test_a_busca_nas_observacoes_vale_so_no_que_e_da_pessoa(mundo):
    """A linha de quem só participa não mostra as observações: a busca não pode revelá-las."""
    meu = mundo.evento(mundo.coord, observacoes="levar o projetor")
    pelo_apoio = mundo.evento(mundo.apoio, responsavel=mundo.coord, observacoes="levar o projetor")
    mundo.evento(mundo.outro_coord, observacoes="levar o projetor", participantes=((mundo.coord, "FORMADOR"),))

    assert set(_linhas(mundo.coord, q="projetor")) == {meu.pk, pelo_apoio.pk}


# ---------------------------------------------------------------- setor


def _ids_da_api(user: Any) -> set[int]:
    resposta = _cliente(user).get("/api/solicitacoes/", {"page_size": 100})
    assert resposta.status_code == 200, resposta.content
    return {linha["id"] for linha in resposta.json()["results"]}


def test_apoio_sem_permissao_de_publicar_ve_so_os_aprovados_do_setor(mundo):
    """Meus Eventos mostra o aprovado do setor mesmo sem "publicar"; /api/solicitacoes/ continua pedindo a permissão.

    A diferença é deliberada: `scope_solicitacoes` é o escopo de TODA a API de solicitações (lista, detalhe e
    busca nas observações), e desmarcar "publicar" na função do Apoio tem de continuar escondendo a leitura
    completa do aprovado dos outros.
    """
    capacidade = PermissaoFuncional.objects.get(codename="publish_setor_solicitacao")
    funcao = FuncaoSetor.objects.get(gerencia=mundo.gerencia_a, papel_base="APOIO", padrao=True)
    funcao.capacidades.remove(capacidade)
    invalidate_user_functional_permissions_cache(mundo.apoio.pk)
    aprovado = mundo.evento(mundo.coord, responsavel=mundo.coord)
    pendente = mundo.evento(mundo.coord, responsavel=mundo.coord, status="pendente")
    reprovado = mundo.evento(mundo.coord, responsavel=mundo.coord, status="reprovado")
    de_outro_setor = mundo.evento(mundo.coord, projeto=mundo.projeto_b)

    linhas = _linhas(mundo.apoio)

    assert set(linhas) == {aprovado.pk}
    assert (linhas[aprovado.pk]["meu_papel"], linhas[aprovado.pk]["acoes"]) == ("setor", None)
    # Fora de Meus Eventos ela não lê nenhum: nem o aprovado do setor, na lista ou no detalhe.
    assert [_ver(mundo.apoio, e) for e in (aprovado, pendente, reprovado, de_outro_setor)] == [404] * 4
    assert _ids_da_api(mundo.apoio) == set()
    # Publicar, editar e excluir seguem barrados: publicar pela permissão (403); editar e excluir, porque o
    # evento nem existe para ela na API (404).
    publicar = _cliente(mundo.apoio).post(f"/api/solicitacoes/{aprovado.pk}/publish/", {}, format="json")
    assert (publicar.status_code, _editar(mundo.apoio, aprovado), _excluir(mundo.apoio, aprovado)) == (403, 404, 404)

    # Controle positivo: com "publicar" de volta, a API lê o aprovado do setor (e só ele).
    funcao.capacidades.add(capacidade)
    invalidate_user_functional_permissions_cache(mundo.apoio.pk)
    assert _ids_da_api(mundo.apoio) == {aprovado.pk}
    assert [_ver(mundo.apoio, e) for e in (aprovado, pendente, reprovado, de_outro_setor)] == [200, 404, 404, 404]


def test_gerente_ve_o_setor_dela_em_qualquer_status_e_nenhum_outro(mundo):
    do_setor = [mundo.evento(mundo.coord, status=s) for s in STATUS]
    mundo.evento(mundo.coord, projeto=mundo.projeto_b)

    linhas = _linhas(mundo.gerente)

    assert set(linhas) == {e.pk for e in do_setor}
    assert {linha["meu_papel"] for linha in linhas.values()} == {"setor"}
    # Editar e excluir nesta tela só no que criou ou responde, mesmo que ela possa pela API.
    assert {linha["acoes"] for linha in linhas.values()} == {None}


@pytest.mark.parametrize("quem", ["superusuario", "controle", "dat"])
def test_quem_ve_o_sistema_inteiro_ve_aqui_so_os_dele(mundo, quem):
    user = UsuarioFactory(is_superuser=quem == "superusuario")
    if quem == "controle":
        com_pacote_do_controle(user)
    if quem == "dat":
        com_pacote_do_dat(user)
    proprio = mundo.evento(user, status="pendente")
    alheios = [mundo.evento(mundo.coord, status=s) for s in STATUS]
    assert _ver(user, alheios[0]) == 200  # pela API ela alcança tudo; a lista "Meus Eventos" não

    assert set(_linhas(user)) == {proprio.pk}


# ---------------------------------------------------------------- ações


def test_responsavel_do_evento_do_apoio_recebe_editar_e_excluir(mundo):
    """O responsável edita e exclui o evento criado em nome dele (#2375): a linha traz as ações e o servidor as cumpre."""
    evento = mundo.evento(mundo.apoio, responsavel=mundo.coord, status="pendente")

    acoes = _linhas(mundo.coord)[evento.pk]["acoes"]

    assert (acoes["pode_editar"], acoes["pode_excluir"]) == (True, True)
    assert (_ver(mundo.coord, evento), _editar(mundo.coord, evento), _excluir(mundo.coord, evento)) == (200, 200, 204)


def test_responsavel_de_projeto_de_gerencia_que_nao_coordena_ve_a_linha_sem_ações(mundo):
    """O aprovado aparece em Meus Eventos (é a FK `coordenador`), mas a escrita é da gerência que ele coordena."""
    evento = mundo.evento(mundo.apoio, responsavel=mundo.coord, projeto=mundo.projeto_b, status="aprovado")

    linha = _linhas(mundo.coord)[evento.pk]

    assert linha["meu_papel"] == "responsavel"
    assert (linha["acoes"]["pode_editar"], linha["acoes"]["pode_excluir"]) == (False, False)
    assert (_editar(mundo.coord, evento), _excluir(mundo.coord, evento)) == (404, 404)


def _nomeado(mundo, situacao):
    """(pessoa, projeto) de quem só foi NOMEADO responsável: quem cria com alcance global nomeia qualquer um."""
    if situacao == "outra_gerencia":  # coordena a gerência A; o projeto é da B
        return mundo.coord, mundo.projeto_b
    if situacao == "so_formador":  # sem vínculo de coordenação
        return mundo.formador, mundo.projeto_a
    encerrado = UsuarioFactory()  # coordenou a gerência A, e o vínculo acabou
    com_papel(encerrado, "COORDENADOR", gerencia=mundo.gerencia_a, valid_to=timezone.localdate() - timedelta(days=1))
    return encerrado, mundo.projeto_a


@pytest.mark.parametrize("situacao", ["outra_gerencia", "so_formador", "vinculo_encerrado"])
def test_nomeado_sem_poder_ve_so_o_aprovado_e_sem_acoes(mundo, situacao):
    """Ser nomeado responsável não abre o pendente nem o reprovado: só o aprovado, como quem acompanha."""
    pessoa, projeto = _nomeado(mundo, situacao)
    pendente = mundo.evento(mundo.apoio, responsavel=pessoa, projeto=projeto, status="pendente")
    reprovado = mundo.evento(mundo.apoio, responsavel=pessoa, projeto=projeto, status="reprovado")
    aprovado = mundo.evento(mundo.apoio, responsavel=pessoa, projeto=projeto, status="aprovado")

    linhas = _linhas(pessoa)

    assert set(linhas) == {aprovado.pk}
    assert linhas[aprovado.pk]["meu_papel"] == "responsavel"
    assert (linhas[aprovado.pk]["acoes"]["pode_editar"], linhas[aprovado.pk]["acoes"]["pode_excluir"]) == (False, False)
    assert _linhas(pessoa, status="pendente") == {}
    assert [_ver(pessoa, e) for e in (pendente, reprovado)] == [404, 404]


def test_a_busca_nas_observacoes_nao_vira_oraculo_para_quem_so_foi_nomeado(mundo):
    """A linha do nomeado sem poder não mostra as observações: procurar nelas não pode revelá-las."""
    texto = "combinado-na-reuniao"
    nomeado = mundo.formador
    mundo.evento(mundo.apoio, responsavel=nomeado, status="pendente", observacoes=texto)
    aprovado = mundo.evento(
        mundo.apoio, responsavel=nomeado, observacoes=texto, municipio=MunicipioFactory(nome="Vila Oraculo")
    )
    da_coordenadora = mundo.evento(mundo.apoio, responsavel=mundo.coord, status="pendente", observacoes=texto)

    assert _linhas(nomeado, q=texto) == {}
    assert set(_linhas(nomeado, q="oraculo")) == {aprovado.pk}  # a linha está na lista; só as observações não valem
    assert set(_linhas(mundo.coord, q=texto)) == {da_coordenadora.pk}  # com vínculo vigente, acha


@pytest.mark.parametrize("quem_cria", ["coord", "apoio"])
def test_acoes_repetem_o_que_o_servidor_faz_com_patch_e_delete(mundo, quem_cria):
    """Vale para quem criou e para quem só responde: a tela não decide permissão.

    Compara com o que o servidor faz, sem fixar quem pode: a escrita do responsável é outra mudança.
    """
    evento = mundo.evento(getattr(mundo, quem_cria), responsavel=mundo.coord, status="pendente")

    acoes = _linhas(mundo.coord)[evento.pk]["acoes"]

    assert acoes["pode_editar"] is (_editar(mundo.coord, evento) == 200)
    assert acoes["pode_excluir"] is (_excluir(mundo.coord, evento) == 204)


# ---------------------------------------------------------------- consultas e ordem dos nomes


def _consultas(user: Any) -> int:
    with CaptureQueriesContext(connection) as capturadas:
        resposta = _cliente(user).get(reverse("core:me-events"), {"page_size": 100})
    assert resposta.status_code == 200, resposta.content
    return len(capturadas)


@pytest.mark.parametrize("quem", ["gerente", "coord"])
def test_o_numero_de_consultas_nao_cresce_com_as_linhas(mundo, quem):
    """Formadores e participantes saem do `prefetch` da view: a página não paga 2 consultas por linha."""

    def acrescentar(n: int) -> None:
        for _ in range(n):
            mundo.evento(mundo.coord, participantes=((UsuarioFactory(), "FORMADOR"), (UsuarioFactory(), "CONVIDADO")))

    user = getattr(mundo, quem)
    acrescentar(2)
    _consultas(user)  # aquece os caches de permissão, que não dependem do número de linhas
    com_2 = _consultas(user)
    acrescentar(6)

    assert len(_linhas(user)) == 8
    assert _consultas(user) == com_2


def test_formadores_e_participantes_saem_na_ordem_do_banco(mundo):
    """O papel vem antes do nome, e quem não tem usuário (convidado de fora) por último dentro do papel."""

    def pessoa(nome: str, sobrenome: str) -> Any:
        return UsuarioFactory(first_name=nome, last_name=sobrenome)

    evento = mundo.evento(
        mundo.coord,
        participantes=(
            (pessoa("Carlos", "Dias"), "FORMADOR"),
            (pessoa("Bruno", "Zeta"), "FORMADOR"),
            (pessoa("Bruno", "Alves"), "FORMADOR"),
            (pessoa("Dora", "Lima"), "CONVIDADO"),
        ),
    )
    Participation.objects.create(solicitacao=evento, guest_nome="Zelia Visitante", role="CONVIDADO")

    linha = _linhas(mundo.gerente)[evento.pk]

    assert linha["formadores"] == ["Bruno Alves", "Bruno Zeta", "Carlos Dias"]
    assert [(p["role"], p["nome"]) for p in linha["participantes"]] == [
        ("CONVIDADO", "Dora Lima"),
        ("CONVIDADO", "Zelia Visitante"),
        ("FORMADOR", "Bruno Alves"),
        ("FORMADOR", "Bruno Zeta"),
        ("FORMADOR", "Carlos Dias"),
    ]
