"""
Testes integrados para API /availability/monthly.

Valida:
- Códigos E/2/P/T/X por dia/pessoa
- CH mês/ano corretos (horas decimais)
- Sem ranking de pessoas (o produto não trabalha com posição no mês)
- Cache Redis 5 minutos
- Details_index para toda célula com código
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import datetime

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AvailabilityBlock, Participation
from apps.core.tests.factories import (
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client():
    """Cliente API autenticado."""
    return APIClient()


@pytest.fixture
def user_auth():
    """
    Usuário autenticado privilegiado (superuser) para requisições.

    Estes tests focam em cache e validação de parâmetros — não em RBAC.
    Pós D8 (issue #1287, 2026-04-28), `MonthlyAvailabilityView` exige
    `view_all_availability` OU `EquipeGerencia` ativa quando `gerencia_id`
    é omitido. Superuser bypassa, mantendo o foco do test.
    """
    user = UsuarioFactory(superuser=True)
    return user


@pytest.fixture
def setup_data():
    """
    Cria dados de teste:
    - 2 usuários (Ana, Bruno) como FORMADOR
    - Projeto Gestão Escolar
    - Município Fortaleza
    - TipoEvento Formação
    - Eventos aprovados:
        - 2025-10-03 08:00-12:00 (Ana, 4h)
        - 2025-10-08 08:00-10:00 (Ana, 2h)
        - 2025-10-08 14:00-16:00 (Ana, 2h)
        - 2025-10-01 08:00-12:00 (Bruno, 4h)
        - 2025-10-20 08:00-12:00 (Ana, 4h) - evento dia 20
    - Bloqueios aprovados:
        - Ana: dia 05 (tipo=P, 08:00-12:00)
        - Ana: dia 20 (tipo=T, 14:00-18:00)
    """
    tz = timezone.get_current_timezone()

    # Usuários
    ana = UsuarioFactory(
        username="ana",
        email="ana@example.com",
        password="test123",
        cpf="11111111111",
        first_name="Ana",
        last_name="Silva",
    )
    bruno = UsuarioFactory(
        username="bruno",
        email="bruno@example.com",
        password="test123",
        cpf="22222222222",
        first_name="Bruno",
        last_name="Costa",
    )

    # Dependências
    municipio = MunicipioFactory(nome="Fortaleza", uf="CE", ativo=True)
    # #1541: super=True (fluxo=SUPER) — sem isto as Solicitações não populam a grade
    # e os testes de códigos/CH ficavam vazios (parte do motivo do skip 'TEMP').
    projeto = ProjetoFactory(nome="Gestão Escolar", ativo=True, super=True)
    tipo_evento = TipoEventoFactory(nome="Formação")

    # Eventos aprovados
    # 2025-10-03 (Ana, 4h)
    sol1 = SolicitacaoFactory(
        usuario=ana,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.make_aware(datetime(2025, 10, 3, 8, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 3, 12, 0), tz),
        status="aprovado",
    )
    Participation.objects.get_or_create(solicitacao=sol1, usuario=ana, role="FORMADOR")

    # 2025-10-08 08:00-10:00 (Ana, 2h)
    sol2 = SolicitacaoFactory(
        usuario=ana,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.make_aware(datetime(2025, 10, 8, 8, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 8, 10, 0), tz),
        status="aprovado",
    )
    Participation.objects.get_or_create(solicitacao=sol2, usuario=ana, role="FORMADOR")

    # 2025-10-08 14:00-16:00 (Ana, 2h)
    sol3 = SolicitacaoFactory(
        usuario=ana,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.make_aware(datetime(2025, 10, 8, 14, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 8, 16, 0), tz),
        status="aprovado",
    )
    Participation.objects.get_or_create(solicitacao=sol3, usuario=ana, role="FORMADOR")

    # 2025-10-01 (Bruno, 4h)
    sol4 = SolicitacaoFactory(
        usuario=bruno,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.make_aware(datetime(2025, 10, 1, 8, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 1, 12, 0), tz),
        status="aprovado",
    )
    Participation.objects.get_or_create(solicitacao=sol4, usuario=bruno, role="FORMADOR")

    # 2025-10-20 08:00-12:00 (Ana, 4h) - para gerar X
    sol5 = SolicitacaoFactory(
        usuario=ana,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.make_aware(datetime(2025, 10, 20, 8, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 20, 12, 0), tz),
        status="aprovado",
    )
    Participation.objects.get_or_create(solicitacao=sol5, usuario=ana, role="FORMADOR")

    # Bloqueios aprovados
    # Ana: dia 05 (tipo=P)
    AvailabilityBlock.objects.create(
        usuario=ana,
        inicio=timezone.make_aware(datetime(2025, 10, 5, 8, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 5, 12, 0), tz),
        tipo="P",
        status="aprovado",
    )

    # Ana: dia 20 (tipo=T, mas tem evento, então gera X)
    AvailabilityBlock.objects.create(
        usuario=ana,
        inicio=timezone.make_aware(datetime(2025, 10, 20, 14, 0), tz),
        fim=timezone.make_aware(datetime(2025, 10, 20, 18, 0), tz),
        tipo="T",
        status="aprovado",
    )

    return {
        "ana": ana,
        "bruno": bruno,
        "municipio": municipio,
        "projeto": projeto,
        "tipo_evento": tipo_evento,
    }


def test_monthly_availability_codes(api_client, user_auth, setup_data):
    """
    Testa códigos E/2/P/X para grade mensal.

    Valida:
    - Ana: 03/out "E"; 08/out "2"; 05/out "P"; 20/out "X"
    - Bruno: 01/out "E"
    - details_index contém E/2/X e também P (bloqueio)
    """
    # Debug: verificar se Participations foram criadas
    from apps.core.models import Participation

    part_count = Participation.objects.filter(role="FORMADOR").count()
    print(f"\n[DEBUG] Total Participations com role=FORMADOR: {part_count}")

    ana = setup_data["ana"]
    bruno = setup_data["bruno"]
    ana_parts = Participation.objects.filter(usuario=ana, role="FORMADOR").count()
    bruno_parts = Participation.objects.filter(usuario=bruno, role="FORMADOR").count()
    print(f"[DEBUG] Ana participations: {ana_parts}, Bruno participations: {bruno_parts}")

    api_client.force_authenticate(user=user_auth)

    response = api_client.get(
        "/api/availability/monthly/",
        {
            "year": 2025,
            "month": 10,
            "role": "FORMADOR",
            "sector": "Gestão Escolar",
        },
    )

    assert response.status_code == 200
    data = response.json()

    # Validar estrutura
    assert data["days"] == list(range(1, 32))  # [1, 2, 3, ..., 31]
    assert "legend" in data
    assert "people" in data
    assert "cells" in data
    assert "details_index" in data

    # Validar pessoas
    people = data["people"]
    print(f"[DEBUG] People returned: {len(people)} - {[p['email'] for p in people]}")
    assert len(people) == 2

    # Encontrar row index por email (ordenação alfabética: Ana = row 0, Bruno = row 1)
    # People está ordenado por nome: ["Ana Silva", "Bruno Costa"]
    assert people[0]["email"] == "ana@example.com"
    assert people[1]["email"] == "bruno@example.com"

    ana_row = 0
    bruno_row = 1

    # Validar cells (matriz 2D: cells[row][col] onde col = day-1)
    cells = data["cells"]
    assert len(cells) == 2  # 2 pessoas (rows)
    assert len(cells[ana_row]) == 31  # 31 dias (cols)

    # Ana: dia 3 (col 2), dia 8 (col 7), dia 5 (col 4), dia 20 (col 19)
    assert cells[ana_row][2] == "E"  # 03/out: 1 evento
    assert cells[ana_row][7] == "2"  # 08/out: 2 eventos
    assert cells[ana_row][4] == "P"  # 05/out: bloqueio parcial
    assert cells[ana_row][19] == "X"  # 20/out: evento + bloqueio

    # Bruno: dia 1 (col 0)
    assert cells[bruno_row][0] == "E"  # 01/out: 1 evento

    # Validar details_index (chave "row:col" 0-based)
    details_index = data["details_index"]
    assert "0:2" in details_index  # Ana, dia 03 (col 2)
    assert "0:7" in details_index  # Ana, dia 08 (col 7)
    assert "0:19" in details_index  # Ana, dia 20 (col 19)
    assert len(details_index["0:7"]) == 2  # 2 eventos no dia 8
    # Grade enxuta (27/11/2026): o P também abre detalhe, o bloqueio sem o motivo.
    assert [item["tipo_item"] for item in details_index["0:4"]] == ["bloqueio"]
    assert [item["tipo_item"] for item in details_index["0:19"]] == ["evento", "bloqueio"]

    # Validar formato de detalhe
    detail = details_index["0:2"][0]
    assert "id" in detail
    assert detail["municipio"] == "Fortaleza"
    assert detail["data"] == "2025-10-03"
    assert detail["inicio"] == "08:00"
    assert detail["fim"] == "12:00"
    assert detail["tipo"] == "Formação"
    assert detail["tipo_item"] == "evento"


def test_monthly_availability_ch_sem_ranking(api_client, user_auth, setup_data):
    """
    Testa CH mês/ano e que a resposta NÃO traz ranking de pessoas (`position_month`).

    Ana: 4h (dia 3) + 2h + 2h (dia 8) + 4h (dia 20) = 12h mês
    Bruno: 4h (dia 1) = 4h mês
    """
    api_client.force_authenticate(user=user_auth)

    response = api_client.get(
        "/api/availability/monthly/",
        {"year": 2025, "month": 10, "role": "FORMADOR"},
    )

    assert response.status_code == 200
    data = response.json()

    people = data["people"]

    # Buscar por email (ordenação alfabética: Ana=row 0, Bruno=row 1)
    assert len(people) == 2
    ana_data = people[0]  # Ana Silva (alfabeticamente primeiro)
    bruno_data = people[1]  # Bruno Costa (alfabeticamente segundo)

    # Validar emails
    assert ana_data["email"] == "ana@example.com"
    assert bruno_data["email"] == "bruno@example.com"

    # Validar CH mês e ano (os eventos são todos de outubro de 2025)
    assert ana_data["ch_month"] == 12.0
    assert bruno_data["ch_month"] == 4.0
    assert ana_data["ch_year"] == 12.0
    assert bruno_data["ch_year"] == 4.0

    # Sem ranking: a pessoa traz só estes campos
    for pessoa in people:
        assert set(pessoa) == {"id", "name", "email", "ch_month", "ch_year"}


def test_monthly_availability_cache(api_client, user_auth, setup_data):
    """
    Testa cache Redis (5 minutos).

    Faz 2 requisições e valida que retornam o mesmo payload.
    """
    cache.clear()
    api_client.force_authenticate(user=user_auth)

    # Primeira requisição
    response1 = api_client.get(
        "/api/availability/monthly/",
        {"year": 2025, "month": 10, "role": "FORMADOR"},
    )
    assert response1.status_code == 200
    data1 = response1.json()

    # Segunda requisição (deve vir do cache)
    response2 = api_client.get(
        "/api/availability/monthly/",
        {"year": 2025, "month": 10, "role": "FORMADOR"},
    )
    assert response2.status_code == 200
    data2 = response2.json()

    # Validar igualdade
    assert data1 == data2


def test_monthly_availability_invalid_params(api_client, user_auth):
    """
    Testa validação de parâmetros inválidos.
    """
    api_client.force_authenticate(user=user_auth)

    # Year inválido
    response = api_client.get(
        "/api/availability/monthly/",
        {"year": "invalid", "month": 10, "role": "FORMADOR"},
    )
    assert response.status_code == 400

    # Month inválido
    response = api_client.get(
        "/api/availability/monthly/",
        {"year": 2025, "month": 13, "role": "FORMADOR"},
    )
    assert response.status_code == 400

    # Role inválido
    response = api_client.get(
        "/api/availability/monthly/",
        {"year": 2025, "month": 10, "role": "INVALID"},
    )
    assert response.status_code == 400


def test_f8_sector_asterisco_nao_envenena_a_grade_sem_filtro(api_client, user_auth, setup_data):
    """F8 (scan 16/10/2026): `sector=*` tinha a mesma chave de cache que a grade sem filtro.

    A grade com `sector=*` filtra por projeto chamado "*" (nenhum evento); quem pedia sem filtro
    depois recebia essa grade vazia do cache.
    """
    params = {"year": 2025, "month": 10, "role": "FORMADOR"}
    api_client.force_authenticate(user=user_auth)

    cache.clear()
    esperado = api_client.get("/api/availability/monthly/", params).json()

    cache.clear()
    assert api_client.get("/api/availability/monthly/", {**params, "sector": "*"}).status_code == 200
    depois = api_client.get("/api/availability/monthly/", params).json()

    assert depois == esperado


def test_f8_chave_nao_colide_por_dois_pontos_nem_por_setor_ausente():
    from apps.core.views_availability_monthly import chave_cache_grade

    base = {
        "monthly_ver": 0,
        "year": 2026,
        "month": 11,
        "role": "FORMADOR",
        "escopo": "gerencia:1",
        "teto": 8,
        "visibilidade": "historico:2026:fechado",
        "mes_visivel": True,
    }
    assert chave_cache_grade(**base, sector=None, q=None) != chave_cache_grade(**base, sector="*", q=None)
    assert chave_cache_grade(**base, sector="a:b", q="c") != chave_cache_grade(**base, sector="a", q="b:c")
    # Normalização que a própria grade faz (setor com espaço sobrando; busca sem caixa) não muda a chave.
    assert chave_cache_grade(**base, sector=" ACerta ", q=" Ana ") == chave_cache_grade(
        **base, sector="ACerta", q="ana"
    )
    assert chave_cache_grade(**base, sector="", q="") == chave_cache_grade(**base, sector=None, q=None)


def test_grade_guardada_na_chave_antiga_nao_e_lida(api_client, user_auth):
    """A grade guardada antes do deploy não pode ser servida por até 5 min. Hoje (21/12/2026) a
    chave antiga é a v12, que ainda leva a posição no mês de cada pessoa (a v11 saiu antes: sem a marca do evento
    pendente na Superintendência; a v10, sem o Gerente/Apoio formador nos Coordenadores da Superintendência)."""
    from unittest.mock import patch

    api_client.force_authenticate(user=user_auth)
    lidas: list[str] = []

    def get_com_chave_antiga_povoada(key, *args, **kwargs):
        lidas.append(key)
        return {"grade": "ANTIGA"} if key.startswith(("monthly:v10:", "monthly:v11:", "monthly:v12:")) else None

    with patch("apps.core.views_availability_monthly.cache") as cache_mock:
        cache_mock.get.side_effect = get_com_chave_antiga_povoada
        resposta = api_client.get("/api/availability/monthly/", {"year": 2026, "month": 12, "role": "COORDENADOR"})

    assert resposta.status_code == 200
    assert resposta.json() != {"grade": "ANTIGA"}
    assert lidas and not any(key.startswith(("monthly:v10:", "monthly:v11:", "monthly:v12:")) for key in lidas)


def test_item38_bloqueio_de_ana_aparece_e_some_na_hora_na_grade_vista_por_outra_pessoa(user_auth, setup_data):
    """Item 38 (ensaio r2): a grade em cache levava a versão de QUEM OLHA (`monthly_ver:<quem olha>`),
    e o bloqueio de Ana só subia a versão dela. Quem olhava a agenda de Ana via a grade velha por
    até ~5 min. Agora toda mudança de bloqueio/evento/participação invalida a grade de todos.
    """
    cache.clear()
    ana = setup_data["ana"]
    params = {"year": 2025, "month": 10, "role": "FORMADOR"}
    quem_olha = APIClient()
    quem_olha.force_authenticate(user=user_auth)
    cliente_ana = APIClient()
    cliente_ana.force_authenticate(user=ana)

    def dia_12_de_ana() -> str:
        data = quem_olha.get("/api/availability/monthly/", params).json()
        linha = [p["email"] for p in data["people"]].index("ana@example.com")
        return data["cells"][linha][11]

    antes = dia_12_de_ana()  # a grade fica em cache para quem olha
    assert antes != "T"

    criado = cliente_ana.post(
        "/api/availability-blocks/",
        {"inicio": "2025-10-12T08:00:00-03:00", "fim": "2025-10-12T18:00:00-03:00", "tipo": "T"},
        format="json",
    )
    assert criado.status_code == 201, criado.content
    assert dia_12_de_ana() == "T"

    assert cliente_ana.delete(f"/api/availability-blocks/{criado.json()['id']}/").status_code == 204
    assert dia_12_de_ana() == antes


@pytest.mark.parametrize("q", ["Ana Silva", "  ana   SILVA ", "Silva Ana", "An Silv"])
def test_item38_buscar_nome_completo_acha_a_pessoa(user_auth, setup_data, q):
    """Item 38 (ensaio r2): "Buscar nome" com nome e sobrenome não achava ninguém, porque o termo
    inteiro era comparado com `first_name` OU `last_name`. Cada palavra casa num dos dois."""
    cache.clear()
    cliente = APIClient()
    cliente.force_authenticate(user=user_auth)
    data = cliente.get("/api/availability/monthly/", {"year": 2025, "month": 10, "role": "FORMADOR", "q": q}).json()
    assert [p["email"] for p in data["people"]] == ["ana@example.com"]


@pytest.mark.parametrize("q", ["Ana Costa", "Ana 11111111111", "Ana example"])
def test_item38_nome_completo_nao_mistura_pessoas_nem_busca_cpf_ou_email(user_auth, setup_data, q):
    """Toda palavra precisa casar no nome da MESMA pessoa; o CPF e o e-mail não entram por palavra."""
    cache.clear()
    cliente = APIClient()
    cliente.force_authenticate(user=user_auth)
    data = cliente.get("/api/availability/monthly/", {"year": 2025, "month": 10, "role": "FORMADOR", "q": q}).json()
    assert data["people"] == []
