"""Ponte CON-11: a rota só de leitura da agenda para o projeto.planilha.

Contrato em `v2/docs/specs/backend/ponte-planilha.spec.md`. Sai CPF para outro sistema, então os testes são
adversariais: quem não tem a senha de máquina não lê nada, e a resposta é conferida por chaves exatas.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportOperatorIssue=false, reportIndexIssue=false

from __future__ import annotations

import json
from datetime import datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core import views_ponte
from apps.core.models import AuditLog, Gerencia, Participation, Solicitacao
from apps.core.tests.factories import (
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    garantir_seed_rbac,
)
from apps.core.views_ponte import LimiteDaPonte

pytestmark = pytest.mark.django_db

URL = "/api/ponte-planilha/agenda/"
SENHA = "senha-de-maquina-so-de-teste-0123456789"
FORTALEZA = ZoneInfo("America/Fortaleza")

GERENCIA_DA_ABA = {
    "Super": "SUPERINTENDENCIA",
    "Vidas": "GERENCIA 2",
    "Fluir": "GERENCIA 3",
    "ACerta": "GERENCIA 4",
    "Brincando": "GERENCIA BRINCANDO",
    "Outros": "GERENCIA 6",
}

_FORMADORES = {f"Formador {n}" for n in range(1, 6)} | {f"CPF Formador {n}" for n in range(1, 6)}
_COMUNS = {"município", "encontro", "tipo", "data", "hora início", "hora fim", "projeto", "segmento", "ID Sistema"}
_PADRAO = _COMUNS | _FORMADORES | {"Coordenador", "CPF Coordenador"}
CHAVES = {
    "Super": _PADRAO,
    "ACerta": _PADRAO,
    "Outros": _PADRAO,
    "Vidas": (_PADRAO - {"encontro"}) | {"Encontro"},
    "Brincando": (_PADRAO - {"Coordenador", "CPF Coordenador"}) | {"Gerente", "CPF Gerente"},
    "Fluir": (_PADRAO - {"município", "Coordenador", "CPF Coordenador"})
    | {"Municípios", "Coordenador 1", "CPF Coordenador 1", "Coordenador 2", "CPF Coordenador 2"},
}


@pytest.fixture(autouse=True)
def senha_configurada(settings):
    settings.PONTE_PLANILHA_TOKEN = SENHA
    cache.clear()  # o limite de chamadas mora no cache


def gerencia(aba: str) -> Gerencia:
    garantir_seed_rbac()
    obj, _ = Gerencia.objects.get_or_create(nome=GERENCIA_DA_ABA[aba], defaults={"nome_setor": aba})
    return obj


def quando(dia: str, hora: str = "08:00") -> datetime:
    return datetime.fromisoformat(f"{dia}T{hora}").replace(tzinfo=FORTALEZA)


def pessoa(nome: str, sobrenome: str, cpf: str, **extra):
    return UsuarioFactory(first_name=nome, last_name=sobrenome, cpf=cpf, **extra)


def evento(aba: str = "Super", dia: str = "2027-03-10", formadores=(), tipo: str = "Presencial", **extra):
    inicio = extra.pop("inicio", None) or quando(dia)
    extra.setdefault("projeto", ProjetoFactory(gerencia=gerencia(aba)))
    extra.setdefault("status", Solicitacao.Status.APROVADO)
    s = SolicitacaoFactory(
        inicio=inicio,
        fim=extra.pop("fim", None) or inicio + timedelta(hours=4),
        tipo_evento=TipoEventoFactory(nome=tipo),
        **extra,
    )
    for usuario in formadores:
        Participation.objects.create(solicitacao=s, usuario=usuario, role="FORMADOR")
    return s


def ler(aba: str = "Super", senha: str | None = SENHA, **params):
    cabecalhos = {} if senha is None else {"HTTP_AUTHORIZATION": f"Bearer {senha}"}
    return APIClient().get(URL, {"sheet": aba, **params}, **cabecalhos)


def ids(resposta) -> set[str]:
    assert resposta.status_code == 200, resposta.content
    return {linha["ID Sistema"] for linha in resposta.json()}


def resumo(resposta) -> dict:
    return json.loads(resposta["X-Ponte-Resumo"])


# ── Quem não tem a senha ────────────────────────────────────────────────────


@pytest.mark.parametrize("cabecalho", [None, "Bearer ", "Bearer", f"Bearer {SENHA}"])
@pytest.mark.parametrize("configurada", ["", None])
def test_sem_senha_configurada_a_rota_nao_existe(settings, configurada, cabecalho):
    if configurada is None:
        del settings.PONTE_PLANILHA_TOKEN
    else:
        settings.PONTE_PLANILHA_TOKEN = configurada
    evento()
    cliente = APIClient()
    cliente.force_login(UsuarioFactory(superuser=True))
    extra = {} if cabecalho is None else {"HTTP_AUTHORIZATION": cabecalho}

    for resposta in (cliente.get(URL, {"sheet": "Super"}, **extra), cliente.post(URL, **extra), cliente.options(URL)):
        assert resposta.status_code == 404
        assert "Allow" not in resposta  # o 404 comum do Django, sem sinal de que há uma rota ali
    assert not AuditLog.objects.filter(model_name="PontePlanilha").exists()


@pytest.mark.parametrize(
    "cabecalho",
    [None, "", "Bearer ", "Bearer errada", SENHA, f"Token {SENHA}", f"Bearer {SENHA}x", "Bearer senhá"],
)
def test_sem_a_senha_certa_e_recusado(cabecalho):
    evento(formadores=[pessoa("Ana", "Teste", "52998224725")])
    extra = {} if cabecalho is None else {"HTTP_AUTHORIZATION": cabecalho}

    resposta = APIClient().get(URL, {"sheet": "Super"}, **extra)

    assert resposta.status_code == 403
    assert "52998224725" not in resposta.content.decode()
    assert not AuditLog.objects.filter(model_name="PontePlanilha").exists()


def test_superusuario_logado_sem_a_senha_e_recusado():
    cliente = APIClient()
    cliente.force_login(UsuarioFactory(superuser=True))

    assert cliente.get(URL, {"sheet": "Super"}).status_code == 403


def test_a_rota_so_le():
    cliente = APIClient()
    for metodo in (cliente.post, cliente.put, cliente.patch, cliente.delete):
        assert metodo(URL, HTTP_AUTHORIZATION=f"Bearer {SENHA}").status_code == 405


def test_limite_de_chamadas(monkeypatch):
    monkeypatch.setattr(LimiteDaPonte, "rate", "2/hour", raising=False)

    respostas = [ler() for _ in range(3)]

    assert [r.status_code for r in respostas] == [200, 200, 429]
    assert int(respostas[-1]["Retry-After"]) > 0


def test_senha_errada_tem_limite_e_nao_gasta_o_da_maquina(monkeypatch):
    monkeypatch.setattr(LimiteDaPonte, "rate", "2/hour", raising=False)

    assert [ler(senha="errada").status_code for _ in range(3)] == [403, 403, 429]
    assert ler().status_code == 200


def test_x_forwarded_for_forjado_nao_gasta_o_limite_da_maquina(monkeypatch):
    """Com 2 proxies, o `get_ident` do DRF lê a 2ª entrada da direita, que quem chama pode escolher."""
    monkeypatch.setattr(LimiteDaPonte, "rate", "2/hour", raising=False)
    forjado = {"HTTP_AUTHORIZATION": "Bearer errada", "HTTP_X_FORWARDED_FOR": "maquina, 203.0.113.9"}

    assert [APIClient().get(URL, {"sheet": "Super"}, **forjado).status_code for _ in range(3)] == [403, 403, 429]
    assert ler().status_code == 200


@pytest.mark.parametrize("curta", ["segredo-curto", "q7" * 15 + "z"])  # 13 e 31 caracteres
def test_senha_curta_deixa_a_rota_desligada_e_avisa_sem_mostrar_o_valor(settings, curta):
    settings.PONTE_PLANILHA_TOKEN = curta

    with patch.object(views_ponte.logger, "warning") as aviso:
        resposta = ler(senha=curta)

    assert resposta.status_code == 404
    aviso.assert_called_once()
    assert curta not in str(aviso.call_args)


def test_senha_de_32_caracteres_liga_a_rota(settings):
    settings.PONTE_PLANILHA_TOKEN = "q7" * 16

    assert ler(senha="q7" * 16).status_code == 200


def test_rota_desligada_de_proposito_nao_avisa(settings):
    settings.PONTE_PLANILHA_TOKEN = ""

    with patch.object(views_ponte.logger, "warning") as aviso:
        assert ler().status_code == 404

    aviso.assert_not_called()


# ── O que sai ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("aba", list(GERENCIA_DA_ABA))
def test_chaves_exatas_e_so_texto_em_cada_aba(aba):
    coordenadora = pessoa("Carla", "Coordena", "11144477735")
    s = evento(aba, formadores=[pessoa("Ana", "Teste", "52998224725")], coordenador=coordenadora)

    linhas = ler(aba).json()

    assert [linha["ID Sistema"] for linha in linhas] == [str(s.pk)]
    assert set(linhas[0]) == CHAVES[aba]
    assert all(isinstance(valor, str) for valor in linhas[0].values())


def test_formatos_que_o_consumidor_espera():
    coordenadora = pessoa("Carla", "Coordena", "11144477735")
    ana = pessoa("Ana", "Teste", "52998224725")
    s = evento(
        formadores=[ana],
        coordenador=coordenadora,
        municipio=MunicipioFactory(nome="São Gonçalo do Amarante", uf="CE"),
        projeto=ProjetoFactory(nome="Novo Lendo", gerencia=gerencia("Super")),
        inicio=quando("2027-03-05", "08:05"),
        fim=quando("2027-03-05", "17:00"),
        encontro="2",
        segmento="EF",
    )

    [linha] = ler().json()

    assert linha == {
        "município": "SÃO GONÇALO DO AMARANTE - CE",
        "encontro": "2",
        "tipo": "Presencial",
        "data": "05/03/2027",
        "hora início": "08:05",
        "hora fim": "17:00",
        "projeto": "Novo Lendo",
        "segmento": "EF",
        "Coordenador": "Carla Coordena",
        "CPF Coordenador": "11144477735",
        "Formador 1": "Ana Teste",
        "CPF Formador 1": "52998224725",
        **{f"Formador {n}": "" for n in range(2, 6)},
        **{f"CPF Formador {n}": "" for n in range(2, 6)},
        "ID Sistema": str(s.pk),
    }


def test_campo_vazio_sai_como_texto_vazio():
    evento(municipio=None, projeto=None, encontro=None, segmento=None)

    [linha] = ler("Outros").json()

    assert [linha[c] for c in ("município", "projeto", "encontro", "segmento", "Formador 1")] == [""] * 5


def test_sem_coordenador_gravado_o_responsavel_e_quem_criou():
    evento(coordenador=None, usuario=pessoa("Quem", "Criou", "11144477735"))

    [linha] = ler().json()

    assert (linha["Coordenador"], linha["CPF Coordenador"]) == ("Quem Criou", "11144477735")


def test_nada_de_sensivel_na_resposta():
    """E-mail, telefone, observações, local, link, login e e-mail de convidado não saem em campo nenhum."""
    sigilos = {
        "username": "login-sigiloso",
        "email": "pessoal@sigilo.example",
        "telefone": "85999990000",
        "cargo": "cargo-sigiloso",
    }
    coordenadora = pessoa("Carla", "Coordena", "11144477735", **sigilos)
    sem_nome = UsuarioFactory(
        username="12345678909", cpf="52998224725", first_name="", last_name="", email="x@sigilo.example"
    )
    s = evento(
        formadores=[sem_nome],
        coordenador=coordenadora,
        observacoes="observacao-sigilosa",
        local="local-sigiloso",
        meet_link="https://meet.google.com/sigiloso",
    )
    Participation.objects.create(solicitacao=s, guest_email="convidado@sigilo.example", role="FORMADOR")
    Participation.objects.create(solicitacao=s, guest_nome="outro@sigilo.example", role="FORMADOR")

    corpo = ler().content.decode()

    for proibido in ("sigil", "85999990000", "12345678909", "@"):
        assert proibido not in corpo


def test_convidado_sem_conta_vai_pelo_nome_e_sem_cpf():
    s = evento()
    Participation.objects.create(solicitacao=s, guest_nome="Fulana de Fora", role="FORMADOR")
    Participation.objects.create(solicitacao=s, guest_email="so@email.example", role="FORMADOR")

    [linha] = ler().json()

    assert (linha["Formador 1"], linha["CPF Formador 1"]) == ("Fulana de Fora", "")
    assert (linha["Formador 2"], linha["CPF Formador 2"]) == ("(convidado sem nome)", "")


def test_so_formador_vira_formador():
    acompanha = pessoa("Bia", "Acompanha", "11144477735")
    s = evento()
    for papel in ("COORD_ACOMPANHA", "CONVIDADO", "COORDENADOR"):
        Participation.objects.create(solicitacao=s, usuario=acompanha, role=papel)

    [linha] = ler().json()

    assert linha["Formador 1"] == ""


def equipe_de(quantos: int) -> list:
    return [pessoa(f"F{n}", "Teste", str(90000000000 + n)) for n in range(1, quantos + 1)]


@pytest.mark.parametrize("quantos,linhas_esperadas", [(5, 1), (6, 2), (10, 2), (11, 3)])
def test_do_sexto_formador_em_diante_o_evento_se_repete_em_outra_linha(quantos, linhas_esperadas):
    equipe = equipe_de(quantos)
    s = evento(formadores=equipe, coordenador=pessoa("Carla", "Coordena", "11144477735"))

    resposta = ler()
    linhas = resposta.json()

    assert len(linhas) == linhas_esperadas
    assert all(set(linha) == CHAVES["Super"] for linha in linhas)  # o consumidor só lê Formador 1..5
    colunas = [(f"Formador {n}", f"CPF Formador {n}") for n in range(1, 6)]
    lidos = [(linha[nome], linha[cpf]) for linha in linhas for nome, cpf in colunas]
    vazios = [("", "")] * (5 * linhas_esperadas - quantos)
    assert lidos == [(str(u), u.cpf) for u in equipe] + vazios
    de_formador = {coluna for par in colunas for coluna in par}
    do_evento = [{k: v for k, v in linha.items() if k not in de_formador} for linha in linhas]
    assert do_evento == [do_evento[0]] * linhas_esperadas  # mesmos dados e mesmo "ID Sistema"
    assert do_evento[0]["ID Sistema"] == str(s.pk)
    assert resumo(resposta) == {
        "eventos": 1,
        "linhas": linhas_esperadas,
        "sem_municipio": 0,
        "sem_projeto": 0,
        "sem_formador": 0,
        "tipo_fora_da_lista": 0,
        "mais_de_5_formadores": int(quantos > 5),
    }


def test_na_palestra_a_linha_extra_nao_paga_de_novo_quem_coordena():
    """Na palestra do Fluir o consumidor paga também quem está em Coordenador 1 e 2, uma vez por linha."""
    carla = pessoa("Carla", "Coordena", "11144477735")
    s = evento("Fluir", tipo="Palestra", formadores=[*equipe_de(6), carla], coordenador=carla)
    Participation.objects.create(solicitacao=s, usuario=pessoa("Bia", "Segunda", "52998224725"), role="COORD_ACOMPANHA")

    primeira, segunda = ler("Fluir").json()

    assert (primeira["Coordenador 1"], primeira["Coordenador 2"]) == ("Carla Coordena", "Bia Segunda")
    colunas = ("Coordenador 1", "CPF Coordenador 1", "Coordenador 2", "CPF Coordenador 2")
    assert [segunda[c] for c in colunas] == [""] * 4
    assert [segunda[f"Formador {n}"] for n in range(1, 6)] == ["F6 Teste", "", "", "", ""]


# ── Quais eventos ───────────────────────────────────────────────────────────


def test_pendente_e_aprovado_entram_reprovado_e_cancelado_saem():
    aprovado = evento()
    pendente = evento(status=Solicitacao.Status.PENDENTE)
    historico = evento(historico_marcado=True)  # outubro e a semana de teste são todos marcados
    evento(status=Solicitacao.Status.REPROVADO)
    evento(cancelado_na_agenda=True, gcal_status="PUBLISHED")

    assert ids(ler()) == {str(s.pk) for s in (aprovado, pendente, historico)}


def test_por_padrao_comeca_na_virada_pelo_dia_de_fortaleza():
    evento(inicio=quando("2027-01-01", "23:30"))  # já é 02/01 em UTC
    primeiro = evento(inicio=quando("2027-01-02", "00:00"))

    assert ids(ler()) == {str(primeiro.pk)}


def test_de_e_ate_incluem_os_dois_dias():
    evento(inicio=quando("2026-09-30", "23:30"))
    dia_1 = evento(inicio=quando("2026-10-01", "00:00"))
    dia_31 = evento(inicio=quando("2026-10-31", "23:00"))
    evento(inicio=quando("2026-11-01", "00:00"))
    evento(dia="2027-03-10")

    assert ids(ler(de="2026-10-01", ate="2026-10-31")) == {str(dia_1.pk), str(dia_31.pk)}


@pytest.mark.parametrize(
    "params",
    [
        {"sheet": ""},
        {"sheet": "Todos"},
        {"sheet": "super"},
        {"sheet": "Super", "de": "01/10/2026"},
        {"sheet": "Super", "ate": "abc"},
        {"sheet": "Super", "de": "2026-10-31", "ate": "2026-10-01"},
        {"sheet": "Super", "de": "2026-09-30"},  # o piso: o consumidor só precisa de outubro/2026 em diante
        {"sheet": "Super", "de": "2000-01-01", "ate": "2027-12-31"},
    ],
)
def test_parametro_invalido(params):
    resposta = APIClient().get(URL, params, HTTP_AUTHORIZATION=f"Bearer {SENHA}")

    assert resposta.status_code == 400


def test_cada_evento_vai_na_aba_da_gerencia_do_projeto():
    criados = {aba: str(evento(aba).pk) for aba in GERENCIA_DA_ABA}
    sem_gerencia = evento(projeto=ProjetoFactory(gerencia=None))
    sem_projeto = evento(projeto=None)

    lidos = {aba: ids(ler(aba)) for aba in GERENCIA_DA_ABA}

    esperado = {aba: {pk} for aba, pk in criados.items()}
    esperado["Outros"] |= {str(sem_gerencia.pk), str(sem_projeto.pk)}
    assert lidos == esperado


def test_evento_de_mais_de_um_projeto_e_uma_linha_so():
    nomes = ("Uni Duni Tê", "Cataventos", "Miudezas")
    a, b, c = (ProjetoFactory(nome=nome, gerencia=gerencia("Super")) for nome in nomes)
    evento(projeto=a, projeto_2=b, projeto_3=c)

    assert [linha["projeto"] for linha in ler().json()] == ["Uni Duni Tê / Cataventos / Miudezas"]


@pytest.mark.parametrize("gerencia_do_projeto", ["GERENCIA IDEB 10", "INDIVIDUAL - GESTÃO ESCOLAR"])  # prod e seed
@pytest.mark.parametrize("nome", ["Gestão Escolar", "GESTÃO ESCOLAR"])
def test_gestao_escolar_sai_como_ideb10_na_aba_outros(nome, gerencia_do_projeto):
    """O painel paga as horas exatas ao projeto que contém "ideb10" (decisão do dono, 10/12/2026)."""
    garantir_seed_rbac()
    propria, _ = Gerencia.objects.get_or_create(nome=gerencia_do_projeto, defaults={"nome_setor": "Gestão Escolar"})
    evento(projeto=ProjetoFactory(nome=nome, gerencia=propria))

    assert [linha["projeto"] for linha in ler("Outros").json()] == ["IDEB10"]


def test_no_combo_so_a_parte_gestao_escolar_vira_ideb10():
    nomes = ("A Cor da Gente", "Gestão Escolar", "Sou da Paz")
    a, b, c = (ProjetoFactory(nome=nome, gerencia=gerencia("Outros")) for nome in nomes)
    evento(projeto=a, projeto_2=b, projeto_3=c)

    assert [linha["projeto"] for linha in ler("Outros").json()] == ["A Cor da Gente / IDEB10 / Sou da Paz"]


@pytest.mark.parametrize("nome", ["Gestão Escolar 4", "Gestão Escolar e Liderança"])
def test_so_o_projeto_gestao_escolar_muda_de_nome(nome):
    evento("Outros", projeto=ProjetoFactory(nome=nome, gerencia=gerencia("Outros")))

    assert [linha["projeto"] for linha in ler("Outros").json()] == [nome]


# ── Tipos de evento: lista fechada ──────────────────────────────────────────


@pytest.mark.parametrize(
    "tipo",
    [
        "Presencial",
        "Online",
        "Acompanhamento",
        "Estudo",
        "Reunião",
        "Workshop",
        "Aulão",
        "Seminário",
        "Curadoria",
        "curadoria",
    ],
)
def test_tipo_da_lista_sai_como_esta(tipo):
    evento(tipo=tipo)

    resposta = ler()

    assert resposta.json()[0]["tipo"] == tipo
    assert resumo(resposta)["tipo_fora_da_lista"] == 0


@pytest.mark.parametrize("tipo", ["Formação", "Oficina Online", "Palestra"])
def test_tipo_fora_da_lista_aparece_marcado_sem_perder_o_nome(tipo):
    evento(tipo=tipo)

    resposta = ler()

    assert resposta.json()[0]["tipo"] == f"TIPO FORA DA LISTA: {tipo}"
    assert resumo(resposta)["tipo_fora_da_lista"] == 1


@pytest.mark.parametrize(
    "tipo,na_lista",
    [
        ("Estudo", True),
        ("Online", True),
        ("FluirCast", True),
        ("Presencial", True),
        ("Workshop", True),
        ("Palestra", True),
        ("Reunião", False),  # no Fluir o valor sai do texto: fora destes seis paga R$ 0
        ("Acompanhamento", False),
    ],
)
def test_no_fluir_a_lista_e_a_dos_tipos_que_tem_valor(tipo, na_lista):
    evento("Fluir", tipo=tipo)

    [linha] = ler("Fluir").json()

    assert linha["tipo"] == (tipo if na_lista else f"TIPO FORA DA LISTA: {tipo}")


@pytest.mark.parametrize("tipo,preenchido", [("Palestra", True), ("Presencial", False)])
def test_coordenador_2_do_fluir_so_na_palestra(tipo, preenchido):
    s = evento("Fluir", tipo=tipo, coordenador=pessoa("Carla", "Coordena", "11144477735"))
    Participation.objects.create(solicitacao=s, usuario=pessoa("Bia", "Segunda", "52998224725"), role="COORD_ACOMPANHA")

    [linha] = ler("Fluir").json()

    assert linha["Coordenador 1"] == "Carla Coordena"
    assert (linha["Coordenador 2"], linha["CPF Coordenador 2"]) == (
        ("Bia Segunda", "52998224725") if preenchido else ("", "")
    )


# ── Resumo e registro ───────────────────────────────────────────────────────


def test_o_resumo_conta_o_que_o_consumidor_vai_descartar():
    evento(formadores=[pessoa("Ana", "Teste", "52998224725")])
    evento("Outros", municipio=None)
    evento("Outros", projeto=None)

    assert resumo(ler("Outros")) == {
        "eventos": 2,
        "linhas": 2,
        "sem_municipio": 1,
        "sem_projeto": 1,
        "sem_formador": 2,
        "tipo_fora_da_lista": 0,
        "mais_de_5_formadores": 0,
    }


def test_cada_leitura_fica_registrada_sem_dado_pessoal():
    evento(formadores=[pessoa("Ana", "Teste", "52998224725")], coordenador=pessoa("Carla", "Coordena", "11144477735"))

    resposta = ler(de="2027-01-02", ate="2027-12-31")

    [registro] = AuditLog.objects.filter(model_name="PontePlanilha")
    assert registro.action == AuditLog.Action.PONTE_PLANILHA_LEITURA
    assert registro.usuario is None
    assert registro.details == {
        "quem": "projeto.planilha",
        "ip_address": "127.0.0.1",
        "aba": "Super",
        "de": "2027-01-02",
        "ate": "2027-12-31",
        **resumo(resposta),
    }
    assert resposta["Cache-Control"] == "no-store"
