"""
Eventos sem projeto (contrato de 17/12/2026): o ADMIN do Django não dá 500 no evento sem projeto.

`Solicitacao.gerencia` é `editable=False`, então o formulário do admin não a enxerga e o Django não confere o CHECK
`gerencia IS NULL OR projeto IS NULL`: pôr projeto no evento sem projeto estourava IntegrityError (500). A troca de
tipo cruzando a fronteira (leva projeto x não leva) também não pode passar por aqui: a API a recusa, o admin também.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.test import Client, RequestFactory
from django.urls import reverse

import pytest

from apps.core.admin import SolicitacaoAdminForm
from apps.core.admin_site import admin_site
from apps.core.models import Solicitacao
from apps.core.services.evento_sem_projeto import (
    MSG_CRIAR_SEM_PROJETO_NO_ADMIN,
    MSG_EVENTO_SEM_PROJETO_NO_ADMIN,
    MSG_TROCA_DE_TIPO,
)
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
)

pytestmark = pytest.mark.django_db

INICIO = datetime(2027, 4, 12, 12, 0, tzinfo=dt_timezone.utc)
FIM = datetime(2027, 4, 12, 15, 0, tzinfo=dt_timezone.utc)


@pytest.fixture
def evento_sem_projeto():
    return SolicitacaoFactory(
        projeto=None,
        gerencia=GerenciaFactory(nome_setor="Setor do Admin"),
        tipo_evento=TipoEventoFactory(nome="Visita comercial", exige_projeto=False),
        municipio=MunicipioFactory(nome="Sobral", uf="CE"),
        inicio=INICIO,
        fim=FIM,
        status="aprovado",
    )


def _dados_do_admin(evento: Solicitacao, **troca: Any) -> dict[str, Any]:
    """O POST que a tela de edição do admin manda: os campos do formulário DO ADMIN (data e hora em dois campos) como
    estão no evento, com `troca` por cima."""
    pedido = RequestFactory().get("/")
    pedido.user = UsuarioFactory(superuser=True, is_staff=True)
    form = admin_site._registry[Solicitacao].get_form(pedido, evento)(instance=evento)
    dados: dict[str, Any] = {}
    for nome, campo in form.fields.items():
        valor = troca.get(nome, form[nome].value())
        if hasattr(campo.widget, "decompress"):
            for i, parte in enumerate(campo.widget.decompress(valor)):
                dados[f"{nome}_{i}"] = parte if parte is not None else ""
        elif valor is None:
            dados[nome] = ""
        elif valor is not False:
            dados[nome] = valor
    return dados


class TestFormularioDoAdmin:
    def test_projeto_no_evento_sem_projeto_e_erro_de_campo(self, evento_sem_projeto):
        projeto = ProjetoFactory()

        form = SolicitacaoAdminForm(data={"projeto": projeto.pk}, instance=evento_sem_projeto)

        assert not form.is_valid()
        assert form.errors["projeto"] == [MSG_EVENTO_SEM_PROJETO_NO_ADMIN]

    def test_trocar_para_tipo_que_exige_projeto_e_erro_de_campo(self, evento_sem_projeto):
        exige = TipoEventoFactory(nome="Reuniao pedagogica")

        form = SolicitacaoAdminForm(data={"tipo_evento": exige.pk}, instance=evento_sem_projeto)

        assert not form.is_valid()
        assert form.errors["tipo_evento"] == [MSG_TROCA_DE_TIPO]

    def test_trocar_para_outro_tipo_sem_projeto_pode(self, evento_sem_projeto):
        outro = TipoEventoFactory(nome="Reuniao interna", exige_projeto=False)

        form = SolicitacaoAdminForm(data={"tipo_evento": outro.pk}, instance=evento_sem_projeto)

        assert "tipo_evento" not in form.errors and "projeto" not in form.errors

    def test_o_evento_com_projeto_troca_de_projeto_como_sempre(self):
        gerencia = GerenciaFactory()
        evento = SolicitacaoFactory(projeto=ProjetoFactory(gerencia=gerencia), inicio=INICIO, fim=FIM)
        outro = ProjetoFactory(gerencia=gerencia)

        form = SolicitacaoAdminForm(data={"projeto": outro.pk}, instance=evento)

        assert "projeto" not in form.errors

    def test_o_evento_com_projeto_nao_vira_tipo_que_nao_leva_projeto(self):
        evento = SolicitacaoFactory(projeto=ProjetoFactory(), inicio=INICIO, fim=FIM)
        sem = TipoEventoFactory(nome="Visita comercial", exige_projeto=False)

        form = SolicitacaoAdminForm(data={"tipo_evento": sem.pk}, instance=evento)

        assert form.errors["tipo_evento"] == [MSG_TROCA_DE_TIPO]


class TestPostNoAdmin:
    """A tela de verdade: 200 com o erro, nunca 500."""

    @pytest.fixture
    def admin(self):
        cliente = Client()
        cliente.force_login(UsuarioFactory(superuser=True, is_staff=True))
        return cliente

    def test_projeto_no_evento_sem_projeto_devolve_a_tela_com_o_erro(self, admin, evento_sem_projeto):
        projeto = ProjetoFactory()
        url = reverse("admin:core_solicitacao_change", args=[evento_sem_projeto.pk])

        resposta = admin.post(url, _dados_do_admin(evento_sem_projeto, projeto=projeto.pk))

        assert resposta.status_code == 200
        assert MSG_EVENTO_SEM_PROJETO_NO_ADMIN in resposta.content.decode()
        evento_sem_projeto.refresh_from_db()
        assert evento_sem_projeto.projeto_id is None

    def test_salvar_o_evento_sem_projeto_sem_mexer_no_projeto_funciona(self, admin, evento_sem_projeto):
        url = reverse("admin:core_solicitacao_change", args=[evento_sem_projeto.pk])

        resposta = admin.post(url, _dados_do_admin(evento_sem_projeto, observacoes="ajustada no admin"))

        assert resposta.status_code == 302, resposta.content.decode()[:2000]
        evento_sem_projeto.refresh_from_db()
        assert (evento_sem_projeto.observacoes, evento_sem_projeto.projeto_id) == ("ajustada no admin", None)

    @pytest.mark.parametrize("com_projeto", [True, False])
    def test_adicionar_evento_de_tipo_sem_projeto_nao_grava(self, admin, com_projeto):
        """A tela "adicionar": com projeto seria o evento que a API recusa; sem projeto, um evento sem setor."""
        modelo = SolicitacaoFactory(projeto=ProjetoFactory(), inicio=INICIO, fim=FIM)
        sem = TipoEventoFactory(nome="Visita comercial", exige_projeto=False)
        dados = _dados_do_admin(modelo, tipo_evento=sem.pk, **({} if com_projeto else {"projeto": None}))

        resposta = admin.post(reverse("admin:core_solicitacao_add"), dados)

        assert resposta.status_code == 200
        assert MSG_CRIAR_SEM_PROJETO_NO_ADMIN in resposta.content.decode()
        assert list(Solicitacao.objects.values_list("pk", flat=True)) == [modelo.pk]

    def test_adicionar_evento_com_projeto_segue_como_sempre(self, admin):
        modelo = SolicitacaoFactory(projeto=ProjetoFactory(), inicio=INICIO, fim=FIM)

        resposta = admin.post(reverse("admin:core_solicitacao_add"), _dados_do_admin(modelo))

        assert resposta.status_code == 302, resposta.content.decode()[:2000]
        assert Solicitacao.objects.count() == 2
