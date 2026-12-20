"""
"Carregar de um evento que já aconteceu" (Nova Solicitação, decisões de 17/12/2026).

GET /api/solicitacoes/eventos-anteriores/?municipio_id=&projeto_id=[&projeto_2_id=]

Consulta de LEITURA com escopo próprio (não passa pelo `scope_solicitacoes`, que é o da lista):
- só evento aprovado, já realizado, daquele município e daquele projeto em qualquer vaga, sem o cancelado
  na agenda; o histórico entra com a marca;
- só dos projetos em que a pessoa pode CRIAR (a mesma regra do salvar), e fora disso a lista vem vazia;
- as pessoas que voltam são as que o salvar aceita; quem ficou de fora vem com o motivo e o nome (nunca login, CPF nem e-mail);
- nenhum CPF, login nem e-mail na resposta.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import itertools
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import EquipeGerencia, Gerencia, Participation, Solicitacao, Usuario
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
    liberar_par,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/eventos-anteriores/"
_N = itertools.count(1)


def _pessoa(papel: str | None, gerencia: Gerencia | None, **extra) -> Usuario:
    """Pessoa com login-CPF e e-mail próprios (para provar que nenhum dos dois sai na resposta)."""
    n = next(_N)
    user = UsuarioFactory(
        username=f"{70000000000 + n}",
        email=f"pessoa.sigilo.{n}@example.invalid",
        first_name=f"Nome{n}",
        last_name="Teste",
        **extra,
    )
    if papel is not None:
        com_papel(user, papel, gerencia)
    return user


def _cliente(user: Usuario) -> APIClient:
    c = APIClient()
    c.force_authenticate(user)
    return c


def _dias_atras(n: int) -> datetime:
    return timezone.now() - timedelta(days=n)


@pytest.fixture
def mundo():
    vidas = GerenciaFactory(nome="G-ANT-VIDAS", nome_setor="Vidas", pergunta_avaliar_formador=False)
    fluir = GerenciaFactory(nome="G-ANT-FLUIR", nome_setor="Fluir", pergunta_avaliar_formador=False)
    municipio = MunicipioFactory(nome="Cidade Anterior", uf="CE")
    outro_municipio = MunicipioFactory(nome="Outra Cidade Anterior", uf="CE")
    projeto = ProjetoFactory(nome="Projeto Anterior A", gerencia=vidas)
    projeto_b = ProjetoFactory(nome="Projeto Anterior B", gerencia=vidas)
    projeto_fluir = ProjetoFactory(nome="Projeto Anterior Fluir", gerencia=fluir)
    for m in (municipio, outro_municipio):
        for p in (projeto, projeto_b, projeto_fluir):
            liberar_par(m, p)
    return {
        "vidas": vidas,
        "fluir": fluir,
        "municipio": municipio,
        "outro_municipio": outro_municipio,
        "projeto": projeto,
        "projeto_b": projeto_b,
        "projeto_fluir": projeto_fluir,
        "tipo": TipoEventoFactory(nome="Presencial"),
        "coord": _pessoa("COORDENADOR", vidas),
        "formador": _pessoa("FORMADOR", vidas),
        "outro_formador": _pessoa("FORMADOR", vidas),
        "formador_fluir": _pessoa("FORMADOR", fluir),
    }


def _evento(m, *, formadores=(), coordenador=None, extras=(), **kw) -> Solicitacao:
    """Evento aprovado e já realizado (há 30 dias) do projeto A em `municipio`; `kw` sobrescreve."""
    inicio = kw.pop("inicio", _dias_atras(30))
    dados = {
        "usuario": m["coord"],
        "coordenador": coordenador or m["coord"],
        "tipo_evento": m["tipo"],
        "municipio": m["municipio"],
        "projeto": m["projeto"],
        "inicio": inicio,
        "fim": inicio + timedelta(hours=3),
        "status": Solicitacao.Status.APROVADO,
        "encontro": "3",
        "segmento": "Fundamental I",
        "local": "Escola Municipal X",
        **kw,
    }
    s = SolicitacaoFactory(**dados)
    for f in formadores:
        Participation.objects.create(solicitacao=s, usuario=f, role="FORMADOR")
    for c in extras:
        Participation.objects.create(solicitacao=s, usuario=c, role="COORD_ACOMPANHA")
    return s


def _get(user, m, **params):
    base = {"municipio_id": m["municipio"].id, "projeto_id": m["projeto"].id}
    return _cliente(user).get(URL, {**base, **params})


def _ids(resp) -> list[int]:
    assert resp.status_code == 200, resp.content
    return [e["id"] for e in resp.data["eventos"]]


# ---------------------------------------------------------------- o que entra na lista


def test_lista_so_o_que_pode_ser_repetido_do_mais_novo_ao_mais_antigo(mundo):
    m = mundo
    velho = _evento(m, inicio=_dias_atras(90))
    novo = _evento(m, inicio=_dias_atras(10))
    historico = _evento(m, inicio=_dias_atras(400), historico_marcado=True)
    # fora, um motivo por evento:
    _evento(m, status=Solicitacao.Status.PENDENTE)
    _evento(m, status=Solicitacao.Status.REPROVADO)
    _evento(m, inicio=timezone.now() + timedelta(days=5))  # ainda vai acontecer
    _evento(m, cancelado_na_agenda=True)
    _evento(m, municipio=m["outro_municipio"])
    _evento(m, projeto=m["projeto_b"])

    resp = _get(m["coord"], m)

    assert _ids(resp) == [novo.id, velho.id, historico.id]
    marcas = {e["id"]: e["historico"] for e in resp.data["eventos"]}
    assert marcas == {novo.id: False, velho.id: False, historico.id: True}
    assert resp.data["tem_mais"] is False


def test_evento_em_andamento_ainda_nao_aconteceu(mundo):
    m = mundo
    agora = timezone.now()
    _evento(m, inicio=agora - timedelta(hours=1), fim=agora + timedelta(hours=2))
    assert _ids(_get(m["coord"], m)) == []


def test_o_projeto_pode_estar_em_qualquer_vaga_e_o_combo_aparece_nos_dois(mundo):
    m = mundo
    combo = _evento(m, projeto=m["projeto_b"], projeto_2=m["projeto"])
    so_b = _evento(m, projeto=m["projeto_b"], inicio=_dias_atras(40))

    assert _ids(_get(m["coord"], m)) == [combo.id]  # projeto A: está na 2ª vaga
    assert _ids(_get(m["coord"], m, projeto_id=m["projeto_b"].id)) == [combo.id, so_b.id]
    # quem escolheu o combo A + B vê os eventos de qualquer um dos dois
    resp = _get(m["coord"], m, projeto_2_id=m["projeto_b"].id)
    assert _ids(resp) == [combo.id, so_b.id]
    projetos = {p["nome"] for p in resp.data["eventos"][0]["projetos"]}
    assert projetos == {"Projeto Anterior A", "Projeto Anterior B"}


def test_a_lista_tem_teto_e_avisa_quando_ha_mais(mundo, monkeypatch):
    from apps.core.services import solicitacao_anteriores

    monkeypatch.setattr(solicitacao_anteriores, "LIMITE", 2)
    m = mundo
    recentes = [_evento(m, inicio=_dias_atras(d)) for d in (10, 20, 30)]

    resp = _get(m["coord"], m)

    assert _ids(resp) == [recentes[0].id, recentes[1].id]
    assert resp.data["tem_mais"] is True


def test_o_que_a_tela_precisa_para_preencher(mundo):
    m = mundo
    s = _evento(m, formadores=[m["formador"]], is_online=True, encontro="03º")

    e = _get(m["coord"], m).data["eventos"][0]

    assert e["id"] == s.id
    assert datetime.fromisoformat(e["inicio"]) == s.inicio
    assert e["encontro"] == "03º"  # o texto como foi digitado
    assert e["tipo_evento"] == {"id": m["tipo"].id, "nome": "Presencial", "de_formacao": True}
    assert (e["segmento"], e["local"], e["is_online"]) == ("Fundamental I", "Escola Municipal X", True)
    assert e["projetos"] == [{"id": m["projeto"].id, "nome": "Projeto Anterior A"}]
    assert e["formadores"] == [{"id": m["formador"].id, "nome": m["formador"].get_full_name(), "avaliavel": True}]
    assert e["coordenadores"] == [{"id": m["coord"].id, "nome": m["coord"].get_full_name()}]
    assert (e["quantidade_formadores"], e["quantidade_coordenadores"], e["fora"]) == (1, 1, [])


def test_a_resposta_nao_sugere_o_numero_da_formacao(mundo):
    """Decisão de 17/12/2026: o Nº da formação a pessoa sempre digita; a resposta é só a lista e o `tem_mais`."""
    m = mundo
    _evento(m, encontro="3")
    _evento(m, encontro="4", status=Solicitacao.Status.PENDENTE, inicio=timezone.now() + timedelta(days=20))

    resp = _get(m["coord"], m)

    assert resp.status_code == 200, resp.content
    assert set(resp.data) == {"eventos", "tem_mais"}
    assert [e["encontro"] for e in resp.data["eventos"]] == ["3"]


def test_quem_nao_pode_criar_no_projeto_recebe_so_a_lista_vazia(mundo):
    m = mundo
    _evento(m, encontro="3")
    coord_fluir = _pessoa("COORDENADOR", m["fluir"])
    assert dict(_get(coord_fluir, m).data) == {"eventos": [], "tem_mais": False}


# ---------------------------------------------------------------- quem pode consultar


def test_quem_nao_cria_solicitacao_nao_consulta(mundo):
    m = mundo
    _evento(m)
    controle = _pessoa(None, None)
    com_pacote_do_controle(controle)
    for quem in (m["formador"], controle):
        assert _get(quem, m).status_code == 403
    assert APIClient().get(URL, {"municipio_id": m["municipio"].id, "projeto_id": m["projeto"].id}).status_code in (
        401,
        403,
    )


def test_cada_setor_ve_so_os_projetos_do_proprio_setor(mundo):
    m = mundo
    do_a = _evento(m)
    do_fluir = _evento(
        m, projeto=m["projeto_fluir"], usuario=m["formador_fluir"], coordenador=_pessoa("COORDENADOR", m["fluir"])
    )
    coord_fluir = _pessoa("COORDENADOR", m["fluir"])

    # a coordenadora de Fluir pergunta pelo projeto de Vidas: nada, sem erro (não é oráculo do que existe)
    assert _ids(_get(coord_fluir, m)) == []
    assert _ids(_get(coord_fluir, m, projeto_id=m["projeto_fluir"].id)) == [do_fluir.id]
    # e quem é de Vidas não vê o de Fluir, nem pedindo os dois juntos
    assert _ids(_get(m["coord"], m, projeto_id=m["projeto_fluir"].id)) == []
    assert _ids(_get(m["coord"], m, projeto_2_id=m["projeto_fluir"].id)) == [do_a.id]


def test_gerente_apoio_e_quem_tem_alcance_global_veem(mundo):
    m = mundo
    s = _evento(m)
    gerente = _pessoa("GERENTE", m["vidas"])
    apoio = _pessoa("APOIO", m["vidas"])
    dat = _pessoa(None, None)
    com_pacote_do_dat(dat)
    superusuario = UsuarioFactory(superuser=True)
    for quem in (gerente, apoio, dat, superusuario):
        assert _ids(_get(quem, m)) == [s.id], quem


def test_vinculo_vencido_nao_consulta(mundo):
    m = mundo
    _evento(m)
    ex = _pessoa("COORDENADOR", m["vidas"])
    EquipeGerencia.objects.filter(usuario=ex).update(valid_to=timezone.localdate() - timedelta(days=1))
    assert _get(ex, m).status_code == 403


def test_aprovadora_da_superintendencia_so_no_alcance_dela(mundo):
    m = mundo
    g1, _ = Gerencia.objects.get_or_create(nome="SUPERINTENDENCIA", defaults={"nome_setor": "Super", "ativo": True})
    projeto_super = ProjetoFactory(nome="Projeto Anterior Super", fluxo="SUPER", gerencia=g1)
    liberar_par(m["municipio"], projeto_super)
    aprovadora = _pessoa("GERENTE", g1)
    do_super = _evento(m, projeto=projeto_super)
    _evento(m)  # projeto de Vidas (NAO_SUPER): ela vê o evento na lista, mas não cria nele

    assert _ids(_get(aprovadora, m, projeto_id=projeto_super.id)) == [do_super.id]
    assert _ids(_get(aprovadora, m)) == []


# ---------------------------------------------------------------- parâmetros


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"municipio_id": "x", "projeto_id": "1"},
        {"municipio_id": "1"},
        {"projeto_id": "1"},
        {"municipio_id": "1", "projeto_id": "1", "projeto_2_id": "abc"},
    ],
)
def test_parametro_ausente_ou_invalido_e_400(mundo, params):
    assert _cliente(mundo["coord"]).get(URL, params).status_code == 400


def test_projeto_que_nao_existe_vem_vazio(mundo):
    assert _ids(_get(mundo["coord"], mundo, projeto_id=999999)) == []


# ---------------------------------------------------------------- quem volta e quem fica de fora


def test_quem_ficou_de_fora_vem_com_o_motivo_e_o_nome(mundo):
    m = mundo
    inativo = _pessoa("FORMADOR", m["vidas"], is_active=False)
    s = _evento(m, formadores=[m["formador"], inativo, m["formador_fluir"]])
    Participation.objects.create(solicitacao=s, guest_email="convidado.sigilo@example.invalid", role="FORMADOR")

    e = _get(m["coord"], m).data["eventos"][0]

    assert [f["id"] for f in e["formadores"]] == [m["formador"].id]
    de_fora = [x for x in e["fora"] if x["papel"] == "formador"]
    assert {x["motivo"]: x.get("nome") for x in de_fora} == {
        "inativo": inativo.get_full_name(),
        "fora_do_setor": m["formador_fluir"].get_full_name(),
        "convidado": None,
    }
    assert e["quantidade_formadores"] == 4
    # o nome é o único dado da pessoa: nem id, nem login, nem e-mail (do convidado também)
    assert all(set(x) <= {"papel", "motivo", "nome"} for x in e["fora"])
    assert "nome" not in next(x for x in de_fora if x["motivo"] == "convidado")
    assert "convidado.sigilo" not in str(e)


def test_convidado_sem_cadastro_vem_com_o_nome_que_tem_e_nunca_com_e_mail_ou_cpf(mundo):
    """Decisão de Matheus (17/12/2026): quem ficou de fora vem com o NOME. O nome livre do convidado é o dele."""
    m = mundo
    s = _evento(m)
    for dados in (
        {"guest_nome": "Convidada Sem Conta", "role": "FORMADOR"},
        {"guest_email": "so.email.sigilo@example.invalid", "role": "FORMADOR"},  # sem nome: só e-mail
        {"guest_nome": "nome.sigilo@example.invalid", "role": "FORMADOR"},  # "nome" que é e-mail
        {"guest_nome": "Beltrano 00000000000", "role": "FORMADOR"},  # CPF dentro do nome
        {"guest_nome": "Acompanhante Sem Conta", "role": "COORD_ACOMPANHA"},
    ):
        Participation.objects.create(solicitacao=s, **dados)

    e = _get(m["coord"], m).data["eventos"][0]

    assert e["fora"] == [
        {"papel": "formador", "motivo": "convidado", "nome": "Convidada Sem Conta"},
        {"papel": "formador", "motivo": "convidado"},
        {"papel": "formador", "motivo": "convidado"},
        {"papel": "formador", "motivo": "convidado", "nome": "Beltrano <cpf>"},
        {"papel": "coordenador", "motivo": "convidado", "nome": "Acompanhante Sem Conta"},
    ]
    texto = str(e)
    assert "sigilo" not in texto and "00000000000" not in texto and "@" not in texto


def test_nome_de_quem_nao_tem_nome_cadastrado_nao_vira_o_login(mundo):
    """Sem nome, o "nome de exibição" é "Usuario #id" (o `__str__` do usuário): nunca o login, que é o CPF."""
    m = mundo
    sem_nome = UsuarioFactory(username="55566677788", email="sem.nome@example.invalid", is_active=False)
    com_papel(sem_nome, "FORMADOR", m["vidas"])
    _evento(m, formadores=[sem_nome])

    e = _get(m["coord"], m).data["eventos"][0]

    assert e["fora"] == [{"papel": "formador", "motivo": "inativo", "nome": f"Usuario #{sem_nome.id}"}]
    assert "55566677788" not in str(e)


def test_responsavel_que_ficou_de_fora_nao_passa_o_posto_a_outro_coordenador(mundo):
    m = mundo
    saiu = _pessoa("COORDENADOR", m["vidas"])
    EquipeGerencia.objects.filter(usuario=saiu).update(ativo=False)
    _evento(m, coordenador=saiu, extras=[m["coord"]])

    e = _get(m["coord"], m).data["eventos"][0]

    assert e["coordenadores"] == []
    assert {x["motivo"]: x["nome"] for x in e["fora"] if x["papel"] == "coordenador"} == {
        "fora_do_setor": saiu.get_full_name(),
        "sem_responsavel": m["coord"].get_full_name(),
    }
    assert e["quantidade_coordenadores"] == 2


def test_ativo_que_nao_e_coordenador_nao_vira_fora_do_setor(mundo):
    """Apoio e DAT estão em algum setor: a tela não pode dizer, com o nome deles, que "não são mais do setor".
    Só quem não tem vínculo vigente em lugar nenhum saiu do setor; o inativo tem o motivo dele."""
    m = mundo
    apoio = _pessoa("APOIO", m["vidas"])
    dat = _pessoa(None, None)
    com_pacote_do_dat(dat)
    saiu = _pessoa("COORDENADOR", m["vidas"])
    EquipeGerencia.objects.filter(usuario=saiu).update(ativo=False)
    inativo = _pessoa("COORDENADOR", m["vidas"], is_active=False)
    esperado = {
        apoio: "nao_e_coordenador",
        dat: "nao_e_coordenador",
        saiu: "fora_do_setor",
        inativo: "inativo",
    }
    eventos = {pessoa: _evento(m, coordenador=pessoa, inicio=_dias_atras(10 + i)) for i, pessoa in enumerate(esperado)}
    consulta_global = _pessoa(None, None)
    com_pacote_do_dat(consulta_global)

    # o motivo é o mesmo para quem tem escopo de gerência e para quem é global
    for quem in (m["coord"], consulta_global):
        por_evento = {e["id"]: e for e in _get(quem, m).data["eventos"]}
        for pessoa, motivo in esperado.items():
            e = por_evento[eventos[pessoa].id]
            assert e["coordenadores"] == []
            assert e["fora"] == [{"papel": "coordenador", "motivo": motivo, "nome": pessoa.get_full_name()}], quem


def test_gerente_da_gerencia_do_projeto_volta_como_responsavel_e_so_como_responsavel(mundo):
    """O salvar aceita o gerente da gerência do projeto como responsável (17/12/2026), não como coordenador a mais."""
    m = mundo
    gerente = _pessoa("GERENTE", m["vidas"])
    como_responsavel = _evento(m, coordenador=gerente, inicio=_dias_atras(10))
    como_extra = _evento(m, extras=[gerente], inicio=_dias_atras(11))
    gerente_de_fora = _pessoa("GERENTE", m["fluir"])
    de_outra_gerencia = _evento(m, coordenador=gerente_de_fora, inicio=_dias_atras(12))
    consulta_global = _pessoa(None, None)
    com_pacote_do_dat(consulta_global)

    for quem in (m["coord"], consulta_global):
        por_evento = {e["id"]: e for e in _get(quem, m).data["eventos"]}
        e = por_evento[como_responsavel.id]
        assert e["coordenadores"] == [{"id": gerente.id, "nome": gerente.get_full_name()}], quem
        assert e["fora"] == []
        assert e["quantidade_coordenadores"] == 1
        e = por_evento[como_extra.id]
        assert [c["id"] for c in e["coordenadores"]] == [m["coord"].id], quem
        assert e["fora"] == [{"papel": "coordenador", "motivo": "nao_e_coordenador", "nome": gerente.get_full_name()}]
        assert e["quantidade_coordenadores"] == 2

    # o gerente de outra gerência não volta para quem tem escopo de gerência (o alcance global não filtra por gerência)
    e = {x["id"]: x for x in _get(m["coord"], m).data["eventos"]}[de_outra_gerencia.id]
    assert e["coordenadores"] == []
    assert e["fora"] == [
        {"papel": "coordenador", "motivo": "nao_e_coordenador", "nome": gerente_de_fora.get_full_name()}
    ]


def test_responsavel_vem_primeiro_e_sem_repetir(mundo):
    m = mundo
    outro = _pessoa("COORDENADOR", m["vidas"])
    _evento(m, extras=[outro, m["coord"]])  # o responsável repetido entre os demais não duplica

    e = _get(m["coord"], m).data["eventos"][0]

    assert [c["id"] for c in e["coordenadores"]] == [m["coord"].id, outro.id]
    assert e["quantidade_coordenadores"] == 2


def test_evento_sem_responsavel_gravado_usa_quem_criou(mundo):
    m = mundo
    s = _evento(m)
    Solicitacao.objects.filter(pk=s.pk).update(coordenador=None)
    e = _get(m["coord"], m).data["eventos"][0]
    assert [c["id"] for c in e["coordenadores"]] == [m["coord"].id]


def test_avaliavel_vem_do_lookup_e_coordenador_como_formador_nao_e_avaliavel(mundo):
    m = mundo
    _evento(m, formadores=[m["formador"], m["coord"]])
    por_id = {f["id"]: f["avaliavel"] for f in _get(m["coord"], m).data["eventos"][0]["formadores"]}
    assert por_id == {m["formador"].id: True, m["coord"].id: False}


def test_nada_de_cpf_login_ou_email_na_resposta(mundo):
    """Nem de quem volta, nem de quem ficou de fora (que agora vem com o nome): só o nome de exibição."""
    m = mundo
    inativo = _pessoa("FORMADOR", m["vidas"], is_active=False)
    saiu = _pessoa("COORDENADOR", m["vidas"])
    EquipeGerencia.objects.filter(usuario=saiu).update(ativo=False)
    s = _evento(
        m,
        formadores=[m["formador"], m["outro_formador"], inativo, m["formador_fluir"]],
        coordenador=saiu,
        extras=[_pessoa("COORDENADOR", m["vidas"])],
    )
    Participation.objects.create(solicitacao=s, guest_email="convidado.sigilo@example.invalid", role="FORMADOR")
    resp = _get(m["coord"], m)
    assert resp.status_code == 200
    texto = resp.content.decode()
    assert inativo.get_full_name() in texto and saiu.get_full_name() in texto  # os nomes de quem ficou de fora vêm
    for user in Usuario.objects.all():
        assert user.username not in texto
        assert user.email not in texto
        assert user.cpf not in texto
    assert "@" not in texto


# ---------------------------------------------------------------- a tela não leva ao 400


def test_o_que_volta_e_aceito_no_salvar(mundo):
    """Os formadores e coordenadores devolvidos vão no lote como a tela os manda e o servidor cria."""
    m = mundo
    extra = _pessoa("COORDENADOR", m["vidas"])
    inativo = _pessoa("FORMADOR", m["vidas"], is_active=False)
    _evento(m, formadores=[m["formador"], m["outro_formador"], inativo, m["formador_fluir"]], extras=[extra])
    e = _get(m["coord"], m).data["eventos"][0]
    assert {x["motivo"] for x in e["fora"]} == {"inativo", "fora_do_setor"}

    inicio = datetime(2031, 5, 5, 12, tzinfo=dt_timezone.utc)
    resp = _cliente(m["coord"]).post(
        "/api/solicitacoes/lote/",
        {
            "eventos": [
                {
                    "municipio": m["municipio"].id,
                    "projeto": m["projeto"].id,
                    "tipo_evento": e["tipo_evento"]["id"],
                    "inicio": inicio.isoformat(),
                    "fim": (inicio + timedelta(hours=3)).isoformat(),
                    "encontro": "4",
                    "segmento": e["segmento"],
                    "local": e["local"],
                    "is_online": e["is_online"],
                    "coordenador": e["coordenadores"][0]["id"],
                    "coordenador_acompanha": False,
                    "extra_participants": {
                        "formador_ids": [f["id"] for f in e["formadores"]],
                        "coord_acompanha_ids": [c["id"] for c in e["coordenadores"][1:]],
                    },
                }
            ]
        },
        format="json",
    )

    assert resp.status_code == 201, resp.content
    criado = Solicitacao.objects.get(pk=resp.data["eventos"][0]["id"])
    assert {p.usuario_id for p in criado.participations.filter(role="FORMADOR")} == {
        m["formador"].id,
        m["outro_formador"].id,
    }
    assert {p.usuario_id for p in criado.participations.filter(role="COORD_ACOMPANHA")} == {extra.id}


# ---------------------------------------------------------------- custo


def test_consultas_nao_crescem_com_o_numero_de_eventos(mundo):
    m = mundo

    def consultas() -> int:
        with CaptureQueriesContext(connection) as ctx:
            assert _get(m["coord"], m).status_code == 200
        return len(ctx)

    _evento(m, formadores=[m["formador"]], inicio=_dias_atras(5))
    consultas()  # a primeira chamada enche o cache das permissões
    com_um = consultas()
    for d in range(10, 20):
        _evento(m, formadores=[m["formador"], m["outro_formador"]], inicio=_dias_atras(d))
    assert consultas() == com_um
