"""
`incluir_inativos=true` nos lookups de projetos e de usuários (22/12/2026, tela "Todos os Eventos").

A tela promete "todos os eventos de todos os setores e projetos". O evento antigo de um projeto que já foi inativado ou de
uma pessoa que se desligou só se acha pela tela se o filtro OFERECER esse projeto e essa pessoa. Os lookups só traziam os
ativos (`Projeto.ativo`, `Usuario.is_active`), então ganharam um parâmetro opcional:

- vale só para quem administra cadastros (`manage_admin_registries`: o DAT) e para o superusuário. Para os demais é ignorado,
  sem erro e sem mudar a resposta (teste de identidade: a resposta é a mesma com e sem o parâmetro);
- o inativo vem marcado no rótulo, "(inativo)" no projeto e "(desligado)" na pessoa;
- a série (kit de coleção, `eh_serie`) continua fora do lookup de projetos, ativa ou não: a regra do lookup não muda;
- sem o parâmetro, a resposta é a de hoje; o que cada item devolve não muda (nem CPF, e-mail ou telefone).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportUnusedFunction=false

from __future__ import annotations

from typing import Any

from rest_framework.test import APIClient

import pytest

from apps.core.tests.factories import GerenciaFactory, ProjetoFactory, UsuarioFactory, com_pacote_do_dat, com_papel

pytestmark = pytest.mark.django_db

CHAVES_DO_PROJETO = {"id", "label", "kind", "fluxo", "pergunta_avaliar_formador", "responsavel_padrao"}
CHAVES_DA_PESSOA = {"id", "label", "kind", "avaliavel"}


class Mundo:
    def __init__(self) -> None:
        self.gerencia = GerenciaFactory()
        self.ativo = ProjetoFactory(nome="Alfa Ativo", gerencia=self.gerencia)
        self.inativo = ProjetoFactory(nome="Beta Inativo", gerencia=self.gerencia, ativo=False)
        self.serie_ativa = ProjetoFactory(nome="Gama Série Ativa", gerencia=self.gerencia, eh_serie=True)
        self.serie_inativa = ProjetoFactory(
            nome="Delta Série Inativa", gerencia=self.gerencia, eh_serie=True, ativo=False
        )

        self.ana = UsuarioFactory(first_name="Ana", last_name="Ativa", telefone="85988887777")
        self.bia = UsuarioFactory(first_name="Bia", last_name="Desligada", telefone="85999990000")
        for pessoa in (self.ana, self.bia):
            com_papel(pessoa, "FORMADOR", self.gerencia)
        self.bia.is_active = False
        self.bia.save(update_fields=["is_active"])

        self.dat = UsuarioFactory()
        com_pacote_do_dat(self.dat)
        self.super = UsuarioFactory(superuser=True)
        self.coord = UsuarioFactory()
        com_papel(self.coord, "COORDENADOR", self.gerencia)
        self.gerente = UsuarioFactory()
        com_papel(self.gerente, "GERENTE", self.gerencia)
        self.sem_papel = UsuarioFactory()


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _resposta(user: Any, rota: str, **params: Any) -> list[dict[str, Any]]:
    cliente = APIClient()
    cliente.force_authenticate(user=user)
    resposta = cliente.get(f"/api/lookup/{rota}/", params)
    assert resposta.status_code == 200, resposta.content
    return resposta.json()


def _rotulos(user: Any, rota: str, **params: Any) -> list[str]:
    return [item["label"] for item in _resposta(user, rota, **params)]


PRIVILEGIADOS = ["dat", "super"]
SEM_PRIVILEGIO = ["coord", "gerente"]


# --- projetos -------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("ator", PRIVILEGIADOS)
def test_projetos_sem_o_parametro_so_os_ativos(mundo: Mundo, ator: str) -> None:
    rotulos = _rotulos(getattr(mundo, ator), "projetos")
    assert "Alfa Ativo" in rotulos
    assert not any("Beta Inativo" in r for r in rotulos)


@pytest.mark.parametrize("ator", PRIVILEGIADOS)
@pytest.mark.parametrize("valor", ["true", "1", "True"])
def test_projetos_com_o_parametro_o_privilegiado_ve_o_inativo_marcado(mundo: Mundo, ator: str, valor: str) -> None:
    rotulos = _rotulos(getattr(mundo, ator), "projetos", incluir_inativos=valor)

    assert "Alfa Ativo" in rotulos  # o ativo não ganha marca
    assert "Beta Inativo (inativo)" in rotulos
    # A série segue fora, ativa ou não: a regra do lookup não muda.
    assert not any("Série" in r for r in rotulos)


@pytest.mark.parametrize("valor", ["false", "0", "", "talvez"])
def test_projetos_valor_que_nao_e_sim_nao_inclui_inativo(mundo: Mundo, valor: str) -> None:
    assert not any("Beta Inativo" in r for r in _rotulos(mundo.dat, "projetos", incluir_inativos=valor))


@pytest.mark.parametrize("ator", SEM_PRIVILEGIO + ["sem_papel"])
def test_projetos_sem_privilegio_o_parametro_nao_muda_a_resposta(mundo: Mundo, ator: str) -> None:
    user = getattr(mundo, ator)
    sem = _resposta(user, "projetos")
    com = _resposta(user, "projetos", incluir_inativos="true")

    assert com == sem  # identidade: a mesma resposta, item por item
    assert not any("Beta Inativo" in item["label"] for item in com)


def test_projetos_com_o_parametro_o_teto_de_200_nao_esconde_projeto(mundo: Mundo) -> None:
    for n in range(202):
        ProjetoFactory(nome=f"Legado {n:03d}", gerencia=mundo.gerencia, ativo=False)

    rotulos = _rotulos(mundo.dat, "projetos", incluir_inativos="true")

    assert sum(r.startswith("Legado ") for r in rotulos) == 202
    # Sem o parâmetro, o teto e a lista de sempre.
    assert not any(r.startswith("Legado ") for r in _rotulos(mundo.dat, "projetos"))


def test_projetos_o_que_cada_item_devolve_nao_muda(mundo: Mundo) -> None:
    for item in _resposta(mundo.dat, "projetos", incluir_inativos="true"):
        assert set(item) == CHAVES_DO_PROJETO


def test_projetos_a_busca_acha_o_inativo_so_com_o_parametro(mundo: Mundo) -> None:
    assert _rotulos(mundo.dat, "projetos", q="beta") == []
    assert _rotulos(mundo.dat, "projetos", q="beta", incluir_inativos="true") == ["Beta Inativo (inativo)"]


# --- usuários -------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("ator", PRIVILEGIADOS)
def test_usuarios_sem_o_parametro_so_os_ativos(mundo: Mundo, ator: str) -> None:
    rotulos = _rotulos(getattr(mundo, ator), "usuarios")
    assert "Ana Ativa" in rotulos
    assert not any("Desligada" in r for r in rotulos)
    assert _rotulos(getattr(mundo, ator), "usuarios", q="Desligada") == []


@pytest.mark.parametrize("ator", PRIVILEGIADOS)
def test_usuarios_com_o_parametro_o_privilegiado_ve_a_pessoa_desligada_marcada(mundo: Mundo, ator: str) -> None:
    user = getattr(mundo, ator)

    assert "Ana Ativa" in _rotulos(user, "usuarios", incluir_inativos="true")  # a ativa não ganha marca
    assert "Bia Desligada (desligado)" in _rotulos(user, "usuarios", incluir_inativos="true")
    assert _rotulos(user, "usuarios", q="Desligada", incluir_inativos="true") == ["Bia Desligada (desligado)"]


@pytest.mark.parametrize("valor", ["false", "0", "", "talvez"])
def test_usuarios_valor_que_nao_e_sim_nao_inclui_desligado(mundo: Mundo, valor: str) -> None:
    assert not any("Desligada" in r for r in _rotulos(mundo.dat, "usuarios", incluir_inativos=valor))


@pytest.mark.parametrize("ator", SEM_PRIVILEGIO)
def test_usuarios_sem_privilegio_o_parametro_nao_muda_a_resposta(mundo: Mundo, ator: str) -> None:
    user = getattr(mundo, ator)
    sem = _resposta(user, "usuarios")
    com = _resposta(user, "usuarios", incluir_inativos="true")

    assert com == sem
    assert not any("Desligada" in item["label"] for item in com)
    assert _resposta(user, "usuarios", q="Desligada", incluir_inativos="true") == []


def test_usuarios_o_que_cada_item_devolve_nao_muda_e_nao_tem_dado_pessoal(mundo: Mundo) -> None:
    itens = _resposta(mundo.dat, "usuarios", incluir_inativos="true")
    cliente = APIClient()
    cliente.force_authenticate(user=mundo.dat)
    texto = cliente.get("/api/lookup/usuarios/", {"incluir_inativos": "true"}).content.decode()

    assert {item["label"] for item in itens} >= {"Ana Ativa", "Bia Desligada (desligado)"}
    for item in itens:
        assert set(item) == CHAVES_DA_PESSOA
    # CPF, login, e-mail e telefone de quem está na lista (inclusive a desligada) nunca saem.
    for pessoa in (mundo.ana, mundo.bia):
        for dado in (pessoa.cpf, pessoa.username, pessoa.email, pessoa.telefone):
            assert dado and dado not in texto
