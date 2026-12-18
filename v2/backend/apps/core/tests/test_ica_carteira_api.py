"""
ICA-3a (18/12/2026), a carteira nova: o que a API e o serviço fazem.

A carteira é uma tabela nova e nasce vazia (nada vem de importação). Só dado fictício: as fábricas dão CPF, e-mail e
login de teste, e o corpo da resposta não pode trazer nenhum deles. Quem abre cada rota: `test_ica_carteira_rbac.py`.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false, reportOptionalMemberAccess=false, reportUnknownLambdaType=false, reportCallIssue=false

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from django.core.cache import cache
from django.db import IntegrityError, connection, transaction
from django.db.models import ProtectedError
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, CarteiraVinculo, Municipio, Projeto, ProjetoGeral, Usuario
from apps.core.services import ica_carteira
from apps.core.services.anonimizacao import anonimizar_usuario
from apps.core.services.lgpd_export_service import build_lgpd_export_data, export_counts
from apps.core.services.projeto_merge import merge_projeto_duplicates
from apps.core.tests.factories import CarteiraVinculoFactory, MunicipioFactory, ProjetoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

URL = "/api/integra/ica/carteira/"
ACAO_LEITURA = "ICA_CARTEIRA_LEITURA"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _dia(deslocamento: int = 0) -> date:
    return timezone.localdate() + timedelta(days=deslocamento)


@pytest.fixture
def gestora() -> Usuario:
    return UsuarioFactory(superuser=True, first_name="Gestora", last_name="Ficticia")


@pytest.fixture
def cliente(gestora: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=gestora)
    return client


@pytest.fixture
def par() -> dict[str, Any]:
    """Um coordenador, um município e um projeto, para os testes que só mudam as datas."""
    return {
        "coordenador": UsuarioFactory(first_name="Pessoa", last_name="Ficticia"),
        "municipio": MunicipioFactory(),
        "projeto": ProjetoFactory(),
    }


def _corpo(par: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {
        "coordenador": par["coordenador"].pk,
        "municipio": par["municipio"].pk,
        "projeto": par["projeto"].pk,
        **extra,
    }


def _vinculo(par: dict[str, Any], **extra: Any) -> CarteiraVinculo:
    return CarteiraVinculoFactory(
        coordenador=extra.pop("coordenador", par["coordenador"]),
        municipio=par["municipio"],
        projeto=par["projeto"],
        **extra,
    )


def _ids(resposta) -> list[int]:
    return sorted(linha["id"] for linha in resposta.json())


def _br(dia: date) -> str:
    return dia.strftime("%d/%m/%Y")


def _marcas() -> dict[int, bool]:
    """`{id: co_lideranca}` de todos os vínculos, com a marca calculada."""
    return dict(ica_carteira.com_co_lideranca(CarteiraVinculo.objects.all()).values_list("pk", "co_lideranca"))


def _recusa(resposta) -> str:
    """O texto da recusa de regra (400 em `non_field_errors`)."""
    assert resposta.status_code == 400, resposta.content
    corpo = resposta.json()
    assert (corpo["code"], list(corpo["errors"])) == ("INVALID", ["non_field_errors"])
    return corpo["detail"]


def _encerrar(cliente: APIClient, vinculo: CarteiraVinculo, dia: date | None = None):
    return cliente.post(f"{URL}{vinculo.pk}/encerrar/", {} if dia is None else {"data": dia.isoformat()}, format="json")


def _anular(cliente: APIClient, vinculo: CarteiraVinculo):
    return cliente.post(f"{URL}{vinculo.pk}/anular/", {}, format="json")


# ----------------------------------------------------------------------------
# Leitura
# ----------------------------------------------------------------------------


def test_carteira_vazia_devolve_200_e_lista_vazia(cliente):
    resposta = cliente.get(URL)

    assert resposta.status_code == 200
    assert resposta.json() == []


def test_sem_data_vale_hoje_e_so_entra_o_que_esta_vigente(cliente, par):
    aberto = _vinculo(par, valid_from=_dia(-10))
    _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-30), valid_to=_dia(-1))
    _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(1))

    assert _ids(cliente.get(URL)) == [aberto.pk]


@pytest.mark.parametrize(
    ("deslocamento", "esperado"),
    [
        (-31, False),  # antes de tudo
        (-30, True),  # primeiro dia (inclusive)
        (-1, True),
        (0, True),  # último dia (inclusive)
        (1, False),  # um dia depois do fim
    ],
)
def test_a_data_consultada_vale_nas_duas_bordas(cliente, par, deslocamento, esperado):
    janela = _vinculo(par, valid_from=_dia(-30), valid_to=_dia(0))

    assert _ids(cliente.get(URL, {"data": _dia(deslocamento).isoformat()})) == ([janela.pk] if esperado else [])


def test_data_futura_mostra_o_que_ja_esta_agendado(cliente, par):
    agendado = _vinculo(par, valid_from=_dia(60))

    assert _ids(cliente.get(URL, {"data": _dia(60).isoformat()})) == [agendado.pk]
    assert _ids(cliente.get(URL, {"data": _dia(59).isoformat()})) == []


@pytest.mark.parametrize("data", ["ontem", "2027-13-01", "2027-02-30", "27/12/2026", "2027-1-1x"])
def test_data_invalida_da_400(cliente, data):
    resposta = cliente.get(URL, {"data": data})

    assert (resposta.status_code, resposta.json()["code"]) == (400, "INVALID")
    assert list(resposta.json()["errors"]) == ["data"]
    assert resposta.json()["errors"]["data"][0].startswith("Formato de data inválido.")
    assert not AuditLog.objects.filter(action=ACAO_LEITURA).exists()  # não leu nada: não registra leitura


def test_a_lista_vem_ordenada_por_municipio_projeto_e_id(cliente):
    norte, sul = MunicipioFactory(nome="AAA FICTICIO"), MunicipioFactory(nome="ZZZ FICTICIO")
    alfa, beta = ProjetoFactory(nome="ALFA ORDEM"), ProjetoFactory(nome="BETA ORDEM")
    # criados fora de ordem: a lista não pode sair na ordem de criação nem só por id
    d = CarteiraVinculoFactory(municipio=sul, projeto=alfa)
    c = CarteiraVinculoFactory(municipio=norte, projeto=beta)
    a = CarteiraVinculoFactory(municipio=norte, projeto=alfa)
    b = CarteiraVinculoFactory(municipio=norte, projeto=alfa)

    assert [linha["id"] for linha in cliente.get(URL).json()] == [a.pk, b.pk, c.pk, d.pk]


def test_vigentes_em_do_servico_tem_as_mesmas_bordas(par):
    aberto = _vinculo(par, valid_from=_dia(-10))
    encerrado = _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-30), valid_to=_dia(-1))
    futuro = _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(1))

    def ids(data=None):
        return set(ica_carteira.vigentes_em(data).values_list("pk", flat=True))

    assert ids() == {aberto.pk}  # padrão: hoje (dia de Fortaleza)
    assert ids(_dia(-1)) == {aberto.pk, encerrado.pk}
    assert ids(_dia(1)) == {aberto.pk, futuro.pk}


def test_a_resposta_traz_so_ids_e_o_nome_exibido(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-5), criado_por=UsuarioFactory())

    (linha,) = cliente.get(URL).json()

    assert linha["id"] == vinculo.pk
    assert linha["coordenador"] == par["coordenador"].pk
    assert linha["coordenador_nome"] == "Pessoa Ficticia"
    assert (linha["municipio"], linha["projeto"]) == (par["municipio"].pk, par["projeto"].pk)
    assert linha["municipio_rotulo"] == f"{par['municipio'].nome} · CE"
    assert linha["projeto_nome"] == par["projeto"].nome
    assert (linha["colecao"], linha["colecao_nome"]) == (None, None)  # projeto sem coleção
    assert (linha["valid_from"], linha["valid_to"], linha["co_lideranca"]) == (_dia(-5).isoformat(), None, False)
    assert (linha["criado_por"], linha["encerrado_por"]) == (vinculo.criado_por_id, None)
    assert (linha["coordenador_ativo"], linha["anulado_em"], linha["anulado_por"]) == (True, None, None)


def test_a_colecao_vem_do_projeto(cliente, par):
    colecao = ProjetoGeral.objects.create(nome="COLECAO FICTICIA")
    Projeto.objects.filter(pk=par["projeto"].pk).update(projeto_geral=colecao)
    _vinculo(par, valid_from=_dia(-5))

    (linha,) = cliente.get(URL).json()

    assert (linha["colecao"], linha["colecao_nome"]) == (colecao.pk, "COLECAO FICTICIA")


def test_nenhum_dado_de_login_sai_na_resposta(cliente, par):
    coordenador = par["coordenador"]
    _vinculo(par, valid_from=_dia(-5))
    corpo = cliente.get(URL).content.decode()
    criado = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk, co_lideranca=True), format="json")

    for resposta in (corpo, criado.content.decode()):
        for segredo in (coordenador.cpf, coordenador.username, coordenador.email):
            assert segredo not in resposta
        for chave in ("cpf", "username", "email", "password"):
            assert f'"{chave}"' not in resposta


def test_sem_nome_o_login_que_e_o_cpf_nao_aparece_em_lugar_nenhum(cliente):
    """Conta sem nome e com login igual ao CPF (importados): o nome exibido é `Usuario #id`."""
    sem_nome = UsuarioFactory(first_name="", last_name="")
    Usuario.objects.filter(pk=sem_nome.pk).update(username=sem_nome.cpf, email="")
    sem_nome.refresh_from_db()
    par = {"coordenador": sem_nome, "municipio": MunicipioFactory(), "projeto": ProjetoFactory()}

    criado = cliente.post(URL, _corpo(par, valid_from=_dia(-5).isoformat()), format="json")
    vinculo = CarteiraVinculo.objects.get()
    respostas = [criado, cliente.get(URL), _encerrar(cliente, vinculo), _anular(cliente, vinculo)]

    assert [r.status_code for r in respostas] == [201, 200, 200, 200]
    assert criado.json()["coordenador_nome"] == f"Usuario #{sem_nome.pk}"
    for resposta in respostas:
        assert sem_nome.cpf not in resposta.content.decode()
    assert AuditLog.objects.filter(model_name="CarteiraVinculo").count() == 4  # criar, ler, encerrar, anular
    for log in AuditLog.objects.all():
        assert sem_nome.cpf not in str(log.details)


def test_toda_resposta_vai_sem_cache(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-5))

    respostas = [
        cliente.get(URL),
        cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk, co_lideranca=True), format="json"),
        cliente.post(f"{URL}{vinculo.pk}/encerrar/", {}, format="json"),
        _anular(cliente, vinculo),
        cliente.get(URL, {"data": "ontem"}),  # o 400 também
    ]

    assert [r.status_code for r in respostas] == [200, 201, 200, 200, 400]
    for resposta in respostas:
        assert "no-store" in resposta["Cache-Control"]


# ----------------------------------------------------------------------------
# Criar
# ----------------------------------------------------------------------------


def test_criar_grava_o_vinculo_com_o_autor_e_a_data_de_hoje(cliente, gestora, par):
    resposta = cliente.post(URL, _corpo(par), format="json")

    assert resposta.status_code == 201, resposta.content
    vinculo = CarteiraVinculo.objects.get()
    assert (vinculo.coordenador, vinculo.municipio, vinculo.projeto) == (
        par["coordenador"],
        par["municipio"],
        par["projeto"],
    )
    assert (vinculo.valid_from, vinculo.valid_to, vinculo.anulado_em) == (_dia(), None, None)
    assert resposta.json()["co_lideranca"] is False
    assert (vinculo.criado_por, vinculo.encerrado_por) == (gestora, None)
    assert (resposta.json()["id"], resposta.json()["aviso"]) == (vinculo.pk, None)
    assert _ids(cliente.get(URL)) == [vinculo.pk]


def test_criar_com_inicio_e_fim_digitados(cliente, par):
    corpo = _corpo(par, valid_from=_dia(-90).isoformat(), valid_to=_dia(-60).isoformat())

    assert cliente.post(URL, corpo, format="json").status_code == 201
    vinculo = CarteiraVinculo.objects.get()
    assert (vinculo.valid_from, vinculo.valid_to) == (_dia(-90), _dia(-60))
    assert vinculo.encerrado_por is None  # nasceu com o fim: ninguém "encerrou"
    assert ica_carteira.vigentes_em(_dia()).count() == 0


def test_fim_antes_do_inicio_da_400(cliente, par):
    corpo = _corpo(par, valid_from=_dia(0).isoformat(), valid_to=_dia(-1).isoformat())

    assert _recusa(cliente.post(URL, corpo, format="json")) == "O fim não pode ser antes do início."
    assert not CarteiraVinculo.objects.exists()


@pytest.mark.parametrize("campo", ["coordenador", "municipio", "projeto"])
def test_campo_obrigatorio_ou_inexistente_da_400(cliente, par, campo):
    sem = {k: v for k, v in _corpo(par).items() if k != campo}
    inexistente = {**_corpo(par), campo: 987654321}

    for corpo in (sem, inexistente):
        resposta = cliente.post(URL, corpo, format="json")
        assert (resposta.status_code, resposta.json()["code"]) == (400, "INVALID")
        rotulo = {"coordenador": "coordenador", "municipio": "município", "projeto": "projeto"}[campo]
        assert resposta.json()["errors"] == {campo: [f"Escolha o {rotulo}."]}
    assert not CarteiraVinculo.objects.exists()


def test_autor_e_encerramento_nao_vem_do_corpo(cliente, gestora, par):
    outro = UsuarioFactory()

    resposta = cliente.post(URL, _corpo(par, criado_por=outro.pk, encerrado_por=outro.pk), format="json")

    assert resposta.status_code == 201
    vinculo = CarteiraVinculo.objects.get()
    assert (vinculo.criado_por, vinculo.encerrado_por) == (gestora, None)


@pytest.mark.parametrize(
    ("existente", "novo", "recusa"),
    [
        ((-10, None), (0, None), True),  # os dois abertos
        ((-10, 10), (5, 20), True),  # cruza o fim
        ((-10, 10), (-20, -5), True),  # cruza o começo
        ((-10, 10), (-5, 5), True),  # por dentro
        ((-10, 10), (-20, 20), True),  # por fora
        ((-10, 10), (10, None), True),  # divide o último dia (as duas pontas são inclusivas)
        ((-10, 10), (-20, -10), True),  # divide o primeiro dia
        ((-10, 10), (11, None), False),  # o dia seguinte ao fim
        ((-10, 10), (-30, -11), False),  # termina antes do começo
        ((-10, -5), (0, None), False),  # volta depois de um intervalo
    ],
)
def test_o_mesmo_coordenador_no_mesmo_par_nao_sobrepoe_janelas(cliente, par, existente, novo, recusa):
    de, ate = existente
    _vinculo(par, valid_from=_dia(de), valid_to=None if ate is None else _dia(ate))
    inicio, fim = novo
    corpo = _corpo(par, valid_from=_dia(inicio).isoformat(), valid_to=None if fim is None else _dia(fim).isoformat())

    resposta = cliente.post(URL, corpo, format="json")

    assert resposta.status_code == (400 if recusa else 201), resposta.content
    assert CarteiraVinculo.objects.count() == (1 if recusa else 2)
    if recusa:
        assert _recusa(resposta).startswith("Esse coordenador já tem este município e projeto na carteira (")
    assert not any(_marcas().values())  # o mesmo coordenador não é co-líder de si


def test_co_lideranca_nao_libera_o_mesmo_coordenador(cliente, par):
    _vinculo(par, valid_from=_dia(-10))

    resposta = cliente.post(URL, _corpo(par, co_lideranca=True), format="json")

    assert _recusa(resposta).startswith("Esse coordenador já tem")
    assert CarteiraVinculo.objects.count() == 1


def test_outro_coordenador_so_entra_com_co_lideranca_e_a_marca_vale_para_os_dois(cliente, par):
    primeiro = _vinculo(par, valid_from=_dia(-10))
    outro = UsuarioFactory()

    sem_marca = cliente.post(URL, _corpo(par, coordenador=outro.pk), format="json")
    com_marca = cliente.post(URL, _corpo(par, coordenador=outro.pk, co_lideranca=True), format="json")

    assert "Para dividir, marque co-liderança." in _recusa(sem_marca)
    assert com_marca.status_code == 201, com_marca.content
    assert (com_marca.json()["co_lideranca"], com_marca.json()["aviso"]) == (True, None)
    assert _marcas() == {primeiro.pk: True, com_marca.json()["id"]: True}
    marcas = {linha["coordenador"]: linha["co_lideranca"] for linha in cliente.get(URL).json()}
    assert marcas == {par["coordenador"].pk: True, outro.pk: True}  # a marca volta na leitura, nos dois


def test_janela_fechada_de_outro_coordenador_que_cruza_pede_co_lideranca(cliente, par):
    fechada = _vinculo(par, valid_from=_dia(-30), valid_to=_dia(-10))
    corpo = _corpo(par, coordenador=UsuarioFactory().pk, valid_from=_dia(-20).isoformat())

    sem_marca = cliente.post(URL, corpo, format="json")
    com_marca = cliente.post(URL, {**corpo, "co_lideranca": True}, format="json")

    assert "Outro coordenador já cuida deste município e projeto" in _recusa(sem_marca)
    assert com_marca.status_code == 201, com_marca.content
    assert _marcas() == {fechada.pk: True, com_marca.json()["id"]: True}


def test_a_marca_vale_so_para_as_janelas_que_se_cruzam(cliente, par):
    antigo = _vinculo(par, valid_from=_dia(-40), valid_to=_dia(-30))
    aberto = _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-10))
    corpo = _corpo(
        par,
        coordenador=UsuarioFactory().pk,
        valid_from=_dia(-20).isoformat(),
        valid_to=_dia(-5).isoformat(),
        co_lideranca=True,
    )

    novo = cliente.post(URL, corpo, format="json")

    assert novo.status_code == 201, novo.content
    assert _marcas() == {antigo.pk: False, aberto.pk: True, novo.json()["id"]: True}


@pytest.mark.parametrize("outro", [None, (-30, -11)], ids=["ninguem", "janela_que_nao_cruza"])
def test_co_lideranca_sem_cruzamento_real_e_recusada(cliente, par, outro):
    if outro:
        _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(outro[0]), valid_to=_dia(outro[1]))
    antes = CarteiraVinculo.objects.count()

    resposta = cliente.post(URL, _corpo(par, co_lideranca=True), format="json")

    assert _recusa(resposta) == (
        "Nenhum outro coordenador cuida deste município e projeto nesse período: desmarque a co-liderança."
    )
    assert CarteiraVinculo.objects.count() == antes


def test_anular_um_co_lider_tira_a_marca_do_outro(cliente, par):
    fica = _vinculo(par, valid_from=_dia(-10))
    sai = _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-10))
    assert _marcas() == {fica.pk: True, sai.pk: True}

    resposta = _anular(cliente, sai)

    assert resposta.json()["co_lideranca"] is False
    assert _marcas() == {fica.pk: False, sai.pk: False}


def test_outro_coordenador_fora_da_janela_nao_precisa_de_co_lideranca(cliente, par):
    _vinculo(par, valid_from=_dia(-30), valid_to=_dia(-1))  # passou o bastão

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json")

    assert resposta.status_code == 201, resposta.content
    assert not any(_marcas().values())


def test_o_mesmo_coordenador_em_outro_municipio_ou_projeto_nao_conflita(cliente, par):
    _vinculo(par, valid_from=_dia(-10))

    outro_municipio = {**_corpo(par), "municipio": MunicipioFactory().pk}
    outro_projeto = {**_corpo(par), "projeto": ProjetoFactory().pk}

    assert cliente.post(URL, outro_municipio, format="json").status_code == 201
    assert cliente.post(URL, outro_projeto, format="json").status_code == 201


def test_municipio_suspenso_continua_na_carteira(cliente, par):
    """Suspenso não pesa no cálculo (ICA-7), mas continua na carteira: aqui não há filtro por `ativo`."""
    Municipio.objects.filter(pk=par["municipio"].pk).update(ativo=False)

    assert cliente.post(URL, _corpo(par), format="json").status_code == 201
    assert len(cliente.get(URL).json()) == 1


def test_recusa_nao_grava_nem_no_registro_de_auditoria(cliente, par):
    _vinculo(par, valid_from=_dia(-10))
    antes = AuditLog.objects.count()

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert _recusa(resposta).startswith("Esse coordenador já tem este município e projeto na carteira (")
    assert (CarteiraVinculo.objects.count(), AuditLog.objects.count()) == (1, antes)


def test_corrida_no_mesmo_vinculo_aberto_vira_400_e_nao_500(cliente, par, monkeypatch):
    """Dois POST iguais ao mesmo tempo passam juntos pela conferência: quem segura é o índice do banco."""
    _vinculo(par, valid_from=_dia(-10))
    monkeypatch.setattr(ica_carteira, "_cruzam", lambda *args, **kwargs: CarteiraVinculo.objects.none())

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert _recusa(resposta) == "Esse coordenador já tem este município e projeto na carteira nesse período."
    assert CarteiraVinculo.objects.count() == 1


# ----------------------------------------------------------------------------
# Encerrar
# ----------------------------------------------------------------------------


def test_encerrar_grava_o_fim_e_quem_encerrou_e_nao_apaga(cliente, gestora, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    resposta = cliente.post(f"{URL}{vinculo.pk}/encerrar/", {}, format="json")

    assert resposta.status_code == 200, resposta.content
    vinculo.refresh_from_db()
    assert (vinculo.valid_to, vinculo.encerrado_por) == (_dia(), gestora)
    assert CarteiraVinculo.objects.count() == 1
    assert resposta.json()["valid_to"] == _dia().isoformat()
    assert resposta.json()["encerrado_por"] == gestora.pk
    assert _ids(cliente.get(URL, {"data": _dia(1).isoformat()})) == []  # amanhã já não está
    assert _ids(cliente.get(URL, {"data": _dia(-1).isoformat()})) == [vinculo.pk]  # o passado continua lá


def test_encerrar_com_a_data_digitada(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    resposta = cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-3).isoformat()}, format="json")

    assert resposta.status_code == 200
    vinculo.refresh_from_db()
    assert vinculo.valid_to == _dia(-3)


def test_encerrar_no_proprio_dia_do_inicio_vale(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-3))

    assert (
        cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-3).isoformat()}, format="json").status_code == 200
    )


def test_encerrar_duas_vezes_da_400_e_nao_muda_o_primeiro_fim(cliente, gestora, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))
    cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-3).isoformat()}, format="json")
    outra = UsuarioFactory(superuser=True)
    outro_cliente = APIClient()
    outro_cliente.force_authenticate(user=outra)

    resposta = outro_cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-1).isoformat()}, format="json")

    assert _recusa(resposta) == (
        f"Este vínculo já termina em {_br(_dia(-3))}. Encerrar só antecipa o fim: informe uma data anterior."
    )
    vinculo.refresh_from_db()
    assert (vinculo.valid_to, vinculo.encerrado_por) == (_dia(-3), gestora)


def test_encerrar_antes_do_inicio_da_400(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-3))

    resposta = cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-4).isoformat()}, format="json")

    assert _recusa(resposta) == (
        "O fim não pode ser antes do início. Se o vínculo foi digitado errado ou não vai começar, anule-o."
    )
    assert CarteiraVinculo.objects.get().valid_to is None


def test_vinculo_criado_com_fim_pode_ser_encerrado_antes(cliente, gestora, par):
    vinculo = _vinculo(par, valid_from=_dia(-10), valid_to=_dia(30))

    resposta = _encerrar(cliente, vinculo, _dia(-2))

    assert resposta.status_code == 200, resposta.content
    vinculo.refresh_from_db()
    assert (vinculo.valid_to, vinculo.encerrado_por) == (_dia(-2), gestora)
    log = AuditLog.objects.get(action=AuditLog.Action.UPDATE, model_name="CarteiraVinculo")
    assert (log.details["antes"], log.details["depois"]) == (
        {"valid_to": _dia(30).isoformat()},
        {"valid_to": _dia(-2).isoformat()},
    )


@pytest.mark.parametrize("deslocamento", [30, 31], ids=["a_mesma_data", "uma_data_depois"])
def test_encerrar_nunca_estica_o_fim(cliente, par, deslocamento):
    vinculo = _vinculo(par, valid_from=_dia(-10), valid_to=_dia(30))

    resposta = _encerrar(cliente, vinculo, _dia(deslocamento))

    assert _recusa(resposta).startswith(f"Este vínculo já termina em {_br(_dia(30))}.")
    vinculo.refresh_from_db()
    assert (vinculo.valid_to, vinculo.encerrado_por) == (_dia(30), None)


def test_vinculo_que_ainda_nao_comecou_se_anula(cliente, par):
    """Sem data, o fim seria hoje, antes do início: a recusa manda anular (encerrar o deixaria valendo um dia)."""
    vinculo = _vinculo(par, valid_from=_dia(30))

    assert "anule-o." in _recusa(_encerrar(cliente, vinculo))
    assert _anular(cliente, vinculo).status_code == 200
    assert _ids(cliente.get(URL, {"data": _dia(30).isoformat()})) == []


@pytest.mark.parametrize("data", ["ontem", "2027-02-30", "27/12/2026"])
def test_encerrar_com_data_invalida_da_400(cliente, par, data):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    resposta = cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": data}, format="json")

    assert (resposta.status_code, resposta.json()["code"]) == (400, "INVALID")
    assert resposta.json()["errors"]["data"][0].startswith("Formato de data inválido.")
    assert CarteiraVinculo.objects.get().valid_to is None


def test_encerrar_id_inexistente_da_404(cliente):
    assert cliente.post(f"{URL}987654321/encerrar/", {}, format="json").status_code == 404


def test_encerrar_libera_o_par_para_outro_coordenador_sem_co_lideranca(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))
    cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-1).isoformat()}, format="json")

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json")

    assert resposta.status_code == 201, resposta.content
    assert CarteiraVinculo.objects.count() == 2


# ----------------------------------------------------------------------------
# Passagem do bastão (o fim é inclusive: quem sai no dia em que o outro entra termina na véspera)
# ----------------------------------------------------------------------------


@pytest.mark.parametrize("deslocamento", [None, 0, 5], ids=["sem_data", "hoje", "daqui_a_cinco_dias"])
def test_encerrar_em_d_e_vincular_outro_a_partir_de_d_passa_o_bastao(cliente, gestora, par, deslocamento):
    anterior = _vinculo(par, valid_from=_dia(-10))
    dia = _dia(deslocamento or 0)
    assert _encerrar(cliente, anterior, None if deslocamento is None else dia).status_code == 200
    corpo = _corpo(par, coordenador=UsuarioFactory().pk)
    if deslocamento is not None:
        corpo["valid_from"] = dia.isoformat()

    resposta = cliente.post(URL, corpo, format="json")

    assert resposta.status_code == 201, resposta.content
    vespera = dia - timedelta(days=1)
    anterior.refresh_from_db()
    assert (anterior.valid_to, anterior.encerrado_por) == (vespera, gestora)
    assert resposta.json()["aviso"] == (
        f"O vínculo anterior (nº {anterior.pk}) passou a terminar em {_br(vespera)}, a véspera: "
        f"o fim é inclusive e o novo começa em {_br(dia)}."
    )
    assert resposta.json()["co_lideranca"] is False
    assert not any(_marcas().values())
    assert _ids(cliente.get(URL, {"data": dia.isoformat()})) == [resposta.json()["id"]]
    assert _ids(cliente.get(URL, {"data": vespera.isoformat()})) == [anterior.pk]
    mudanca = AuditLog.objects.filter(action=AuditLog.Action.UPDATE, model_name="CarteiraVinculo").order_by("pk").last()
    assert mudanca.details == {
        "vinculo_id": anterior.pk,
        "campos": ["valid_to"],
        "antes": {"valid_to": dia.isoformat()},
        "depois": {"valid_to": vespera.isoformat()},
    }


def test_o_bastao_de_dois_co_lideres_leva_os_dois_para_a_vespera(cliente, par):
    anteriores = [
        _vinculo(par, valid_from=_dia(-10)),
        _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-10)),
    ]
    for anterior in anteriores:
        assert _encerrar(cliente, anterior).status_code == 200

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json")

    assert resposta.status_code == 201, resposta.content
    for anterior in anteriores:
        anterior.refresh_from_db()
        assert anterior.valid_to == _dia(-1)
        assert f"{anterior.pk}" in resposta.json()["aviso"]


def test_com_o_anterior_aberto_a_recusa_diz_a_vespera(cliente, par):
    anterior = _vinculo(par, valid_from=_dia(-10))
    corpo = _corpo(par, coordenador=UsuarioFactory().pk, valid_from=_dia(3).isoformat())

    texto = _recusa(cliente.post(URL, corpo, format="json"))

    assert texto == (
        f"Outro coordenador já cuida deste município e projeto (de {_br(_dia(-10))} em diante). "
        f"Para dividir, marque co-liderança. Para passar a carteira em {_br(_dia(3))}, encerre o vínculo anterior "
        f"na véspera, {_br(_dia(2))} (o fim é inclusive)."
    )
    anterior.refresh_from_db()
    assert anterior.valid_to is None


@pytest.mark.parametrize("fim", [0, 3], ids=["fim_planejado_em_d", "fim_planejado_depois_de_d"])
def test_fim_planejado_nao_se_mexe_sozinho_mas_pode_ser_antecipado(cliente, par, fim):
    """Criado já com data de fim (ninguém o encerrou): a passagem é recusada com a véspera e o fim se antecipa."""
    anterior = _vinculo(par, valid_from=_dia(-10), valid_to=_dia(fim))
    corpo = _corpo(par, coordenador=UsuarioFactory().pk, valid_from=_dia(0).isoformat())

    texto = _recusa(cliente.post(URL, corpo, format="json"))
    anterior.refresh_from_db()
    assert (anterior.valid_to, anterior.encerrado_por) == (_dia(fim), None)
    assert f"encerre o vínculo anterior na véspera, {_br(_dia(-1))}" in texto

    assert _encerrar(cliente, anterior, _dia(-1)).status_code == 200
    resposta = cliente.post(URL, corpo, format="json")
    assert (resposta.status_code, resposta.json()["aviso"]) == (201, None)


def test_encerrado_depois_de_d_nao_e_passagem_de_bastao(cliente, par):
    anterior = _vinculo(par, valid_from=_dia(-10))
    _encerrar(cliente, anterior, _dia(3))

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json")

    assert f"na véspera, {_br(_dia(-1))}" in _recusa(resposta)
    anterior.refresh_from_db()
    assert anterior.valid_to == _dia(3)


def test_quem_comecou_e_terminou_no_proprio_dia_nao_vai_para_a_vespera(cliente, par):
    anterior = _vinculo(par, valid_from=_dia(0))
    assert _encerrar(cliente, anterior).status_code == 200

    texto = _recusa(cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json"))

    assert "Se aquele vínculo está errado, anule-o." in texto
    assert _anular(cliente, anterior).status_code == 200
    assert cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json").status_code == 201


def test_se_sobra_um_cruzamento_que_nao_e_passagem_ninguem_e_mexido(cliente, par):
    encerrado = _vinculo(par, valid_from=_dia(-10))
    continua = _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-10))  # co-líder que continua
    _encerrar(cliente, encerrado)

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json")

    _recusa(resposta)
    encerrado.refresh_from_db()
    continua.refresh_from_db()
    assert (encerrado.valid_to, continua.valid_to) == (_dia(0), None)


def test_dividir_com_co_lideranca_nao_mexe_no_anterior(cliente, par):
    anterior = _vinculo(par, valid_from=_dia(-10))
    _encerrar(cliente, anterior)

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk, co_lideranca=True), format="json")

    assert (resposta.status_code, resposta.json()["aviso"]) == (201, None)
    anterior.refresh_from_db()
    assert anterior.valid_to == _dia(0)
    assert _marcas() == {anterior.pk: True, resposta.json()["id"]: True}


def test_falha_no_meio_da_passagem_desfaz_a_passagem(cliente, gestora, par, monkeypatch):
    anterior = _vinculo(par, valid_from=_dia(-10))
    _encerrar(cliente, anterior)
    real = ica_carteira.registrar_auditoria

    def quebra_no_criar(**kwargs):
        if kwargs["action"] == AuditLog.Action.CREATE:
            raise RuntimeError("auditoria fora do ar")
        real(**kwargs)

    monkeypatch.setattr(ica_carteira, "registrar_auditoria", quebra_no_criar)
    with pytest.raises(RuntimeError):
        ica_carteira.vincular(
            por=gestora, coordenador=UsuarioFactory(), municipio=par["municipio"], projeto=par["projeto"]
        )

    anterior.refresh_from_db()
    assert anterior.valid_to == _dia(0)
    assert CarteiraVinculo.objects.count() == 1


# ----------------------------------------------------------------------------
# Anular (digitado errado): fica gravado, com quem e quando, e não conta em nada
# ----------------------------------------------------------------------------


def test_anular_marca_quem_e_quando_sem_apagar(cliente, gestora, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))
    antes = timezone.now()

    resposta = _anular(cliente, vinculo)

    assert resposta.status_code == 200, resposta.content
    vinculo.refresh_from_db()
    assert vinculo.anulado_por == gestora
    assert vinculo.anulado_em is not None
    assert antes <= vinculo.anulado_em <= timezone.now()
    assert (vinculo.valid_from, vinculo.valid_to, vinculo.encerrado_por) == (_dia(-10), None, None)
    assert resposta.json()["anulado_por"] == gestora.pk
    assert resposta.json()["anulado_em"] is not None
    assert CarteiraVinculo.objects.count() == 1
    assert cliente.get(URL).json() == []
    assert cliente.get(URL, {"data": _dia(-5).isoformat()}).json() == []  # nem no passado
    assert not ica_carteira.vigentes_em().exists()
    log = AuditLog.objects.get(action=AuditLog.Action.UPDATE, model_name="CarteiraVinculo")
    assert log.usuario == gestora
    assert log.details == {
        "vinculo_id": vinculo.pk,
        "campos": ["anulado_em"],
        "antes": {"anulado_em": None},
        "depois": {"anulado_em": vinculo.anulado_em.isoformat()},
    }


@pytest.mark.parametrize(("inicio", "fim"), [(30, None), (-30, -20)], ids=["futuro", "encerrado_no_passado"])
def test_anular_vale_para_o_futuro_e_para_o_que_ja_acabou(cliente, par, inicio, fim):
    vinculo = _vinculo(par, valid_from=_dia(inicio), valid_to=None if fim is None else _dia(fim))

    assert _anular(cliente, vinculo).status_code == 200
    assert cliente.get(URL, {"data": _dia(inicio).isoformat()}).json() == []


def test_depois_de_anular_o_mesmo_vinculo_pode_ser_digitado_de_novo(cliente, par):
    """O índice parcial também ignora o anulado: senão o conserto do erro de digitação esbarraria nele."""
    errado = _vinculo(par, valid_from=_dia(-10))
    _anular(cliente, errado)

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert resposta.status_code == 201, resposta.content
    assert _ids(cliente.get(URL)) == [resposta.json()["id"]]


def test_anulado_de_outro_coordenador_nao_pede_co_lideranca(cliente, par):
    errado = _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-10))
    _anular(cliente, errado)

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert resposta.status_code == 201, resposta.content
    assert resposta.json()["co_lideranca"] is False


def test_anulado_nao_se_anula_nem_se_encerra_de_novo(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))
    _anular(cliente, vinculo)
    vinculo.refresh_from_db()
    quando = vinculo.anulado_em

    assert _recusa(_anular(cliente, vinculo)) == "Este vínculo já foi anulado."
    assert _recusa(_encerrar(cliente, vinculo)) == "Este vínculo foi anulado."
    vinculo.refresh_from_db()
    assert (vinculo.anulado_em, vinculo.valid_to) == (quando, None)


def test_anular_id_inexistente_da_404(cliente):
    assert cliente.post(f"{URL}987654321/anular/", {}, format="json").status_code == 404


def test_falha_da_auditoria_desfaz_a_anulacao(gestora, par, monkeypatch):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    def quebra(**kwargs):
        raise RuntimeError("auditoria fora do ar")

    monkeypatch.setattr(ica_carteira, "registrar_auditoria", quebra)
    with pytest.raises(RuntimeError):
        ica_carteira.anular(vinculo, por=gestora)

    vinculo.refresh_from_db()
    assert vinculo.anulado_em is None


# ----------------------------------------------------------------------------
# Datas de 2000 a 2100 (ano digitado errado)
# ----------------------------------------------------------------------------

FORA = "A data deve estar entre 01/01/2000 e 31/12/2100."


@pytest.mark.parametrize(
    "extra",
    [
        {"valid_from": "1999-12-31"},
        {"valid_from": "0207-03-01"},
        {"valid_from": "2101-01-01"},
        {"valid_from": "2027-01-01", "valid_to": "2101-01-01"},
    ],
)
def test_criar_com_data_fora_do_intervalo_da_400(cliente, par, extra):
    assert _recusa(cliente.post(URL, _corpo(par, **extra), format="json")) == FORA
    assert not CarteiraVinculo.objects.exists()


def test_as_bordas_2000_e_2100_valem(cliente, par):
    corpo = _corpo(par, valid_from="2000-01-01", valid_to="2100-12-31")

    assert cliente.post(URL, corpo, format="json").status_code == 201
    assert len(cliente.get(URL, {"data": "2000-01-01"}).json()) == 1
    assert len(cliente.get(URL, {"data": "2100-12-31"}).json()) == 1


@pytest.mark.parametrize("data", ["1999-12-31", "2101-01-01"])
def test_ler_e_encerrar_com_data_fora_do_intervalo_da_400(cliente, par, data):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    leitura = cliente.get(URL, {"data": data})
    encerramento = cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": data}, format="json")

    for resposta in (leitura, encerramento):
        assert (resposta.status_code, resposta.json()["code"]) == (400, "INVALID")
        assert resposta.json()["errors"] == {"data": [FORA]}
    vinculo.refresh_from_db()
    assert vinculo.valid_to is None


# ----------------------------------------------------------------------------
# Conta desativada e projeto inativo
# ----------------------------------------------------------------------------


def _desativar(usuario: Usuario) -> None:
    Usuario.objects.filter(pk=usuario.pk).update(is_active=False)


def _anonimizar(usuario: Usuario) -> None:
    assert anonimizar_usuario(usuario=Usuario.objects.get(pk=usuario.pk), actor=None)


@pytest.mark.parametrize("como", [_desativar, _anonimizar], ids=["desativado", "anonimizado"])
def test_coordenador_sem_conta_ativa_nao_entra_na_carteira(cliente, par, como):
    como(par["coordenador"])

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert _recusa(resposta) == ("A conta desse coordenador está desativada ou anonimizada: ele não entra na carteira.")
    assert not CarteiraVinculo.objects.exists()


def test_projeto_inativo_nao_entra_na_carteira(cliente, par):
    Projeto.objects.filter(pk=par["projeto"].pk).update(ativo=False)

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert _recusa(resposta) == "Esse projeto está inativo: ele não entra na carteira."
    assert not CarteiraVinculo.objects.exists()


@pytest.mark.parametrize("como", [_desativar, _anonimizar], ids=["desativado", "anonimizado"])
def test_desativar_a_pessoa_nao_encerra_e_a_leitura_mostra_a_conta(cliente, par, como):
    vinculo = _vinculo(par, valid_from=_dia(-10))
    como(par["coordenador"])

    (linha,) = cliente.get(URL).json()

    assert (linha["id"], linha["valid_to"], linha["coordenador_ativo"]) == (vinculo.pk, None, False)
    # alguém precisa conseguir fechar à mão
    assert _encerrar(cliente, vinculo).status_code == 200
    assert _anular(cliente, vinculo).status_code == 200


# ----------------------------------------------------------------------------
# Travas de linha: o que serializa dois pedidos ao mesmo tempo
# ----------------------------------------------------------------------------


def _travas(consultas: CaptureQueriesContext, tabela: str) -> list[str]:
    return [c["sql"] for c in consultas.captured_queries if "FOR UPDATE" in c["sql"] and f'FROM "{tabela}"' in c["sql"]]


def test_vincular_trava_o_municipio_antes_de_conferir(gestora, par):
    with CaptureQueriesContext(connection) as consultas:
        ica_carteira.vincular(
            por=gestora, coordenador=par["coordenador"], municipio=par["municipio"], projeto=par["projeto"]
        )

    travas = _travas(consultas, "core_municipio")
    assert travas
    sqls = [c["sql"] for c in consultas.captured_queries]
    conferencia = next(i for i, sql in enumerate(sqls) if 'FROM "core_carteiravinculo"' in sql)
    assert sqls.index(travas[0]) < conferencia


def test_vincular_trava_os_vinculos_que_cruzam(gestora, par):
    _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-10))

    with CaptureQueriesContext(connection) as consultas:
        ica_carteira.vincular(
            por=gestora,
            coordenador=par["coordenador"],
            municipio=par["municipio"],
            projeto=par["projeto"],
            co_lideranca=True,
        )

    assert _travas(consultas, "core_carteiravinculo")


@pytest.mark.parametrize("operacao", ["encerrar", "anular"])
def test_encerrar_e_anular_travam_o_vinculo(gestora, par, operacao):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    with CaptureQueriesContext(connection) as consultas:
        getattr(ica_carteira, operacao)(vinculo, por=gestora)

    assert _travas(consultas, "core_carteiravinculo")


# ----------------------------------------------------------------------------
# Registro de tudo (AuditLog só com ids)
# ----------------------------------------------------------------------------


def _sem_dado_pessoal(log: AuditLog, *pessoas: Usuario) -> None:
    texto = str(log.details)
    for pessoa in pessoas:
        for segredo in (pessoa.cpf, pessoa.username, pessoa.email, pessoa.get_full_name()):
            assert segredo and segredo not in texto


def test_criar_registra_so_ids(cliente, gestora, par):
    cliente.post(URL, _corpo(par, valid_from=_dia(-5).isoformat()), format="json")

    log = AuditLog.objects.get(action=AuditLog.Action.CREATE, model_name="CarteiraVinculo")
    vinculo = CarteiraVinculo.objects.get()
    assert log.usuario == gestora
    assert log.details == {
        "vinculo_id": vinculo.pk,
        "coordenador": f"u{par['coordenador'].pk}",
        "municipio_id": par["municipio"].pk,
        "projeto_id": par["projeto"].pk,
        "valid_from": _dia(-5).isoformat(),
        "valid_to": None,
        "co_lideranca": False,
    }
    _sem_dado_pessoal(log, par["coordenador"], gestora)


def test_encerrar_registra_o_valor_anterior(cliente, gestora, par):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-2).isoformat()}, format="json")

    log = AuditLog.objects.get(action=AuditLog.Action.UPDATE, model_name="CarteiraVinculo")
    assert log.usuario == gestora
    assert log.details == {
        "vinculo_id": vinculo.pk,
        "campos": ["valid_to"],
        "antes": {"valid_to": None},
        "depois": {"valid_to": _dia(-2).isoformat()},
    }
    _sem_dado_pessoal(log, par["coordenador"], gestora)


def test_leitura_registra_quem_leu_a_data_e_a_rota(cliente, gestora, par):
    _vinculo(par, valid_from=_dia(-10))

    cliente.get(URL)
    cliente.get(URL, {"data": "2027-01-04"})

    logs = list(AuditLog.objects.filter(action=ACAO_LEITURA).order_by("pk"))
    assert [log.details for log in logs] == [
        {"rota": "integra/ica/carteira/", "data": _dia().isoformat(), "quantidade": 1},
        {"rota": "integra/ica/carteira/", "data": "2027-01-04", "quantidade": 1},
    ]
    assert {log.usuario for log in logs} == {gestora}
    assert {log.model_name for log in logs} == {"CarteiraVinculo"}
    _sem_dado_pessoal(logs[0], par["coordenador"], gestora)


def test_leitura_de_carteira_vazia_tambem_e_registrada(cliente):
    cliente.get(URL)

    assert AuditLog.objects.filter(action=ACAO_LEITURA).count() == 1


def test_falha_da_auditoria_de_leitura_nao_derruba_a_leitura(cliente, par, monkeypatch, caplog):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    def quebra(**kwargs):
        raise RuntimeError("auditoria fora do ar")

    monkeypatch.setattr("apps.core.views.ica_carteira.registrar_auditoria", quebra)
    with caplog.at_level(logging.ERROR, logger="apps.core.views.ica_carteira"):
        resposta = cliente.get(URL)

    assert resposta.status_code == 200
    assert _ids(resposta) == [vinculo.pk]
    assert any(r.levelno == logging.ERROR and r.name == "apps.core.views.ica_carteira" for r in caplog.records)
    assert CarteiraVinculo.objects.count() == 1  # a conexão segue usável


def test_falha_da_auditoria_de_escrita_desfaz_a_escrita(gestora, par, monkeypatch):
    """Escrita sem registro não vale: o registro entra na mesma transação."""

    def quebra(**kwargs):
        raise RuntimeError("auditoria fora do ar")

    monkeypatch.setattr("apps.core.services.ica_carteira.registrar_auditoria", quebra)

    with pytest.raises(RuntimeError):
        ica_carteira.vincular(
            por=gestora, coordenador=par["coordenador"], municipio=par["municipio"], projeto=par["projeto"]
        )

    assert not CarteiraVinculo.objects.exists()


# ----------------------------------------------------------------------------
# Banco: constraints e proteção
# ----------------------------------------------------------------------------


def test_o_banco_recusa_janela_invertida(par):
    with pytest.raises(IntegrityError), transaction.atomic():
        _vinculo(par, valid_from=_dia(0), valid_to=_dia(-1))


def test_o_banco_recusa_dois_vinculos_abertos_do_mesmo_coordenador_no_mesmo_par(par):
    _vinculo(par, valid_from=_dia(-10))

    with pytest.raises(IntegrityError), transaction.atomic():
        _vinculo(par, valid_from=_dia(-5))


def test_o_indice_ignora_o_anulado(par, gestora):
    _vinculo(par, valid_from=_dia(-10), anulado_em=timezone.now(), anulado_por=gestora)
    _vinculo(par, valid_from=_dia(-5))

    assert CarteiraVinculo.objects.count() == 2


def test_o_indice_so_vale_para_o_aberto(par):
    _vinculo(par, valid_from=_dia(-10), valid_to=_dia(-5))
    _vinculo(par, valid_from=_dia(-4), valid_to=_dia(-2))
    _vinculo(par, valid_from=_dia(-1))

    assert CarteiraVinculo.objects.count() == 3


@pytest.mark.parametrize("alvo", ["coordenador", "municipio", "projeto", "criado_por", "encerrado_por", "anulado_por"])
def test_apagar_o_que_a_carteira_usa_falha_e_nao_apaga_nada(par, alvo):
    vinculo = _vinculo(
        par,
        valid_from=_dia(-10),
        valid_to=_dia(-1),
        encerrado_por=UsuarioFactory(),
        anulado_em=timezone.now(),
        anulado_por=UsuarioFactory(),
    )
    objeto = getattr(vinculo, alvo)

    with pytest.raises(ProtectedError), transaction.atomic():
        objeto.delete()

    assert CarteiraVinculo.objects.filter(pk=vinculo.pk).exists()
    assert type(objeto).objects.filter(pk=objeto.pk).exists()


def test_apagar_pela_api_responde_409_e_nao_apaga(cliente, par):
    _vinculo(par, valid_from=_dia(-10))

    resposta = cliente.delete(f"/api/municipios/{par['municipio'].pk}/")

    assert resposta.status_code == 409
    assert "Vínculos da carteira" in str(resposta.data["detail"])
    assert Municipio.objects.filter(pk=par["municipio"].pk).exists()


# ----------------------------------------------------------------------------
# Fusão de projetos
# ----------------------------------------------------------------------------


def _duplicados() -> tuple[Projeto, Projeto]:
    sobrevivente = ProjetoFactory(nome="CANONICO CARTEIRA", codigo="CANON_CARTEIRA")
    duplicata = ProjetoFactory(nome="Canonico & Carteira", codigo="dup_carteira")
    return sobrevivente, duplicata


def test_a_fusao_repassa_a_carteira_para_o_projeto_que_sobra():
    sobrevivente, duplicata = _duplicados()
    vinculo = CarteiraVinculoFactory(projeto=duplicata)

    relatorio = merge_projeto_duplicates(pairs=[("CANONICO CARTEIRA", "Canonico & Carteira")], apply=True)

    assert relatorio["pairs"][0]["reparented"]["CarteiraVinculo"] == 1
    vinculo.refresh_from_db()
    assert vinculo.projeto == sobrevivente
    assert not Projeto.objects.filter(pk=duplicata.pk).exists()


def test_a_fusao_com_o_mesmo_vinculo_aberto_nos_dois_falha_alto_sem_gravar_nada():
    sobrevivente, duplicata = _duplicados()
    coordenador, municipio = UsuarioFactory(), MunicipioFactory()
    CarteiraVinculoFactory(coordenador=coordenador, municipio=municipio, projeto=sobrevivente)
    na_duplicata = CarteiraVinculoFactory(coordenador=coordenador, municipio=municipio, projeto=duplicata)

    with pytest.raises(IntegrityError), transaction.atomic():
        merge_projeto_duplicates(pairs=[("CANONICO CARTEIRA", "Canonico & Carteira")], apply=True)

    na_duplicata.refresh_from_db()
    assert na_duplicata.projeto == duplicata
    assert Projeto.objects.filter(pk=duplicata.pk).exists()


def test_a_fusao_nao_confere_as_regras_da_carteira_nem_registra():
    """O que fica quebrado depois de uma fusão (registrado na spec): a fusão troca o projeto direto no banco."""
    sobrevivente, duplicata = _duplicados()
    mesma_pessoa, municipio, outro_municipio = UsuarioFactory(), MunicipioFactory(), MunicipioFactory()
    for projeto in (sobrevivente, duplicata):
        CarteiraVinculoFactory(
            coordenador=mesma_pessoa, municipio=municipio, projeto=projeto, valid_from=_dia(-30), valid_to=_dia(-10)
        )
    dupla = [
        CarteiraVinculoFactory(municipio=outro_municipio, projeto=projeto) for projeto in (sobrevivente, duplicata)
    ]

    merge_projeto_duplicates(pairs=[("CANONICO CARTEIRA", "Canonico & Carteira")], apply=True)

    # 1) o mesmo coordenador fica com duas janelas que se cruzam no mesmo par, o que `vincular` recusa
    assert (
        CarteiraVinculo.objects.filter(coordenador=mesma_pessoa, municipio=municipio, projeto=sobrevivente).count() == 2
    )
    # 2) dois coordenadores passam a aparecer em co-liderança sem ninguém ter confirmado
    assert [_marcas()[v.pk] for v in dupla] == [True, True]
    # 3) nenhum registro na trilha da carteira
    assert not AuditLog.objects.filter(model_name="CarteiraVinculo").exists()


# ----------------------------------------------------------------------------
# Dossiê LGPD do titular
# ----------------------------------------------------------------------------


def test_o_dossie_do_titular_traz_a_carteira_dele_e_so_a_dele(gestora, par):
    titular = par["coordenador"]
    aberto = _vinculo(par, valid_from=_dia(-10), criado_por=gestora)
    errado = CarteiraVinculoFactory(
        coordenador=titular, anulado_em=timezone.now(), anulado_por=gestora, criado_por=gestora
    )
    CarteiraVinculoFactory()  # de outra pessoa

    dossie = build_lgpd_export_data(titular, include_audit=False)

    linhas = {linha["id"]: linha for linha in dossie["carteira_vinculos"]}
    assert set(linhas) == {aberto.pk, errado.pk}
    assert set(linhas[aberto.pk]) == {
        "id",
        "municipio__nome",
        "municipio__uf",
        "projeto__nome",
        "valid_from",
        "valid_to",
        "anulado_em",
        "created_at",
    }
    assert linhas[aberto.pk]["valid_from"] == _dia(-10).isoformat()
    assert linhas[errado.pk]["anulado_em"] is not None
    assert export_counts(dossie)["carteira_vinculos"] == 2
