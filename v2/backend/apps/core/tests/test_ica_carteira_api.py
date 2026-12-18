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
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, CarteiraVinculo, Municipio, Projeto, ProjetoGeral, Usuario
from apps.core.services import ica_carteira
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


# ----------------------------------------------------------------------------
# Leitura
# ----------------------------------------------------------------------------


def test_carteira_vazia_devolve_200_e_lista_vazia(cliente):
    resposta = cliente.get(URL)

    assert resposta.status_code == 200
    assert resposta.json() == []


def test_sem_data_vale_hoje_e_so_entra_o_que_esta_vigente(cliente, par):
    aberto = _vinculo(par, valid_from=_dia(-10))
    _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(-30), valid_to=_dia(-1), co_lideranca=True)
    _vinculo(par, coordenador=UsuarioFactory(), valid_from=_dia(1), co_lideranca=True)

    assert _ids(cliente.get(URL)) == [aberto.pk]


@pytest.mark.parametrize(
    ("data", "esperado"),
    [
        (_dia(-31), []),  # antes de tudo
        (_dia(-30), ["janela"]),  # primeiro dia (inclusive)
        (_dia(-1), ["janela"]),
        (_dia(0), ["janela"]),  # último dia (inclusive)
        (_dia(1), []),  # um dia depois do fim
    ],
)
def test_a_data_consultada_vale_nas_duas_bordas(cliente, par, data, esperado):
    janela = _vinculo(par, valid_from=_dia(-30), valid_to=_dia(0))

    assert _ids(cliente.get(URL, {"data": data.isoformat()})) == ([janela.pk] if esperado else [])


def test_data_futura_mostra_o_que_ja_esta_agendado(cliente, par):
    agendado = _vinculo(par, valid_from=_dia(60))

    assert _ids(cliente.get(URL, {"data": _dia(60).isoformat()})) == [agendado.pk]
    assert _ids(cliente.get(URL, {"data": _dia(59).isoformat()})) == []


@pytest.mark.parametrize("data", ["ontem", "2027-13-01", "2027-02-30", "27/12/2026", "2027-1-1x"])
def test_data_invalida_da_400(cliente, data):
    resposta = cliente.get(URL, {"data": data})

    assert resposta.status_code == 400
    assert not AuditLog.objects.filter(action=ACAO_LEITURA).exists()  # não leu nada: não registra leitura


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


def test_toda_resposta_vai_sem_cache(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-5))

    respostas = [
        cliente.get(URL),
        cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk, co_lideranca=True), format="json"),
        cliente.post(f"{URL}{vinculo.pk}/encerrar/", {}, format="json"),
        cliente.get(URL, {"data": "ontem"}),  # o 400 também
    ]

    assert [r.status_code for r in respostas] == [200, 201, 200, 400]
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
    assert (vinculo.valid_from, vinculo.valid_to, vinculo.co_lideranca) == (_dia(), None, False)
    assert (vinculo.criado_por, vinculo.encerrado_por) == (gestora, None)
    assert resposta.json()["id"] == vinculo.pk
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

    assert cliente.post(URL, corpo, format="json").status_code == 400
    assert not CarteiraVinculo.objects.exists()


@pytest.mark.parametrize("campo", ["coordenador", "municipio", "projeto"])
def test_campo_obrigatorio_ou_inexistente_da_400(cliente, par, campo):
    sem = {k: v for k, v in _corpo(par).items() if k != campo}
    inexistente = {**_corpo(par), campo: 987654321}

    assert cliente.post(URL, sem, format="json").status_code == 400
    assert cliente.post(URL, inexistente, format="json").status_code == 400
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
    if not recusa:  # co-liderança não é a saída para o mesmo coordenador
        assert CarteiraVinculo.objects.filter(co_lideranca=True).count() == 0


def test_co_lideranca_nao_libera_o_mesmo_coordenador(cliente, par):
    _vinculo(par, valid_from=_dia(-10))

    resposta = cliente.post(URL, _corpo(par, co_lideranca=True), format="json")

    assert resposta.status_code == 400
    assert CarteiraVinculo.objects.count() == 1


def test_outro_coordenador_no_mesmo_par_so_com_co_lideranca(cliente, par):
    primeiro = _vinculo(par, valid_from=_dia(-10))
    outro = UsuarioFactory()

    sem_marca = cliente.post(URL, _corpo(par, coordenador=outro.pk), format="json")
    com_marca = cliente.post(URL, _corpo(par, coordenador=outro.pk, co_lideranca=True), format="json")

    assert sem_marca.status_code == 400
    assert com_marca.status_code == 201, com_marca.content
    assert com_marca.json()["co_lideranca"] is True
    primeiro.refresh_from_db()
    assert primeiro.co_lideranca is False  # o vínculo que já existia não é mexido
    marcas = {linha["coordenador"]: linha["co_lideranca"] for linha in cliente.get(URL).json()}
    assert marcas == {par["coordenador"].pk: False, outro.pk: True}  # a marca volta na leitura


def test_outro_coordenador_fora_da_janela_nao_precisa_de_co_lideranca(cliente, par):
    _vinculo(par, valid_from=_dia(-30), valid_to=_dia(-1))  # passou o bastão

    resposta = cliente.post(URL, _corpo(par, coordenador=UsuarioFactory().pk), format="json")

    assert resposta.status_code == 201, resposta.content
    assert CarteiraVinculo.objects.filter(co_lideranca=True).count() == 0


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

    assert cliente.post(URL, _corpo(par), format="json").status_code == 400

    assert (CarteiraVinculo.objects.count(), AuditLog.objects.count()) == (1, antes)


def test_corrida_no_mesmo_vinculo_aberto_vira_400_e_nao_500(cliente, par, monkeypatch):
    """Dois POST iguais ao mesmo tempo passam juntos pela conferência: quem segura é o índice do banco."""
    _vinculo(par, valid_from=_dia(-10))
    monkeypatch.setattr(ica_carteira, "_cruzam", lambda *args, **kwargs: CarteiraVinculo.objects.none())

    resposta = cliente.post(URL, _corpo(par), format="json")

    assert resposta.status_code == 400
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

    assert resposta.status_code == 400
    vinculo.refresh_from_db()
    assert (vinculo.valid_to, vinculo.encerrado_por) == (_dia(-3), gestora)


def test_encerrar_antes_do_inicio_da_400(cliente, par):
    vinculo = _vinculo(par, valid_from=_dia(-3))

    resposta = cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(-4).isoformat()}, format="json")

    assert resposta.status_code == 400
    assert CarteiraVinculo.objects.get().valid_to is None


def test_encerrar_vinculo_que_ainda_nao_comecou_pede_a_data(cliente, par):
    """Sem data, o fim é hoje, antes do início: a recusa diz o que fazer, e a data do início cancela o vínculo."""
    vinculo = _vinculo(par, valid_from=_dia(30))

    assert cliente.post(f"{URL}{vinculo.pk}/encerrar/", {}, format="json").status_code == 400
    assert (
        cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": _dia(30).isoformat()}, format="json").status_code == 200
    )


@pytest.mark.parametrize("data", ["ontem", "2027-02-30", "27/12/2026"])
def test_encerrar_com_data_invalida_da_400(cliente, par, data):
    vinculo = _vinculo(par, valid_from=_dia(-10))

    assert cliente.post(f"{URL}{vinculo.pk}/encerrar/", {"data": data}, format="json").status_code == 400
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
        {"rota": "integra/ica/carteira/", "data": _dia().isoformat()},
        {"rota": "integra/ica/carteira/", "data": "2027-01-04"},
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


def test_o_indice_so_vale_para_o_aberto(par):
    _vinculo(par, valid_from=_dia(-10), valid_to=_dia(-5))
    _vinculo(par, valid_from=_dia(-4), valid_to=_dia(-2))
    _vinculo(par, valid_from=_dia(-1))

    assert CarteiraVinculo.objects.count() == 3


@pytest.mark.parametrize("alvo", ["coordenador", "municipio", "projeto", "criado_por"])
def test_apagar_o_que_a_carteira_usa_falha_e_nao_apaga_nada(par, alvo):
    vinculo = _vinculo(par, valid_from=_dia(-10))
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
