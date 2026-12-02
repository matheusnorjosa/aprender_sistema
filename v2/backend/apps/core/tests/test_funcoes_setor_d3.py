"""
LIB-64 PR 3, D3 como dado (decisão A3 do dono de 02/12/2026, regra estrita): a função com qualquer capacidade além
de criar, editar e publicar evento passa a ser lotada só pelo superusuário. O DAT (tela de Usuários e Gerências) e
os importadores deixam de lotar nela; tirar a capacidade libera de novo.

Paridade na carga: com as funções padrão de cada perfil, a trava nova não reserva nada que a antiga não reservava.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import EquipeGerencia, FuncaoSetor, FuncoesSetorVersao, Gerencia, PermissaoFuncional, Usuario
from apps.core.services.equipe_gerencia_import import (
    gerencia_so_do_superusuario,
    import_equipe_gerencia_from_file,
    lotacao_reservada,
    tem_lotacao_reservada,
    vinculo_exige_superusuario,
)
from apps.core.services.funcoes_setor import PAPEIS, funcao_da_poder_administrativo, gravar_versao_se_mudou
from apps.core.services.rbac_pacotes import PACOTE, PAPEIS_COM_PACOTE
from apps.core.services.usuarios_import import import_usuarios_from_file
from apps.core.tests.factories import GroupFactory, UsuarioFactory, com_pacote_do_dat, com_papel, com_perfil

pytestmark = pytest.mark.django_db


def _da(g: Gerencia, papel: str, codename: str) -> None:
    FuncaoSetor.objects.get(gerencia=g, papel_base=papel, padrao=True).capacidades.add(
        PermissaoFuncional.objects.get(codename=codename)
    )


def _tira(g: Gerencia, papel: str, codename: str) -> None:
    FuncaoSetor.objects.get(gerencia=g, papel_base=papel, padrao=True).capacidades.remove(
        PermissaoFuncional.objects.get(codename=codename)
    )


@pytest.mark.parametrize("perfil", sorted(PACOTE))
def test_paridade_na_carga(perfil):
    g = com_perfil(Gerencia.objects.create(nome=f"G D3 {perfil}", nome_setor=f"D3 {perfil}"), perfil)
    for papel in PAPEIS:
        pacote_antigo = papel in PAPEIS_COM_PACOTE and bool(PACOTE[perfil])
        assert funcao_da_poder_administrativo(g, papel) == pacote_antigo, (perfil, papel)


@pytest.mark.parametrize("codename", ["create_solicitation", "publish_setor_solicitacao"])
def test_capacidade_de_evento_nao_e_poder_administrativo(codename):
    g = Gerencia.objects.create(nome="G D3 EVENTO", nome_setor="D3 evento")
    _da(g, "FORMADOR", codename)
    assert not funcao_da_poder_administrativo(g, "FORMADOR")


def test_funcao_comum_com_poder_trava_lotacao_e_gerencia_e_tirar_libera():
    g = Gerencia.objects.create(nome="G D3 COMUM", nome_setor="D3 comum")
    assert not (vinculo_exige_superusuario(g, "COORDENADOR") or lotacao_reservada(g, "COORDENADOR"))
    assert not gerencia_so_do_superusuario(g)

    _da(g, "COORDENADOR", "view_map_metrics")  # regra estrita: painel só de leitura também conta

    assert vinculo_exige_superusuario(g, "COORDENADOR")
    assert lotacao_reservada(g, "COORDENADOR")
    assert not lotacao_reservada(g, "FORMADOR")
    assert gerencia_so_do_superusuario(g)
    pessoa = UsuarioFactory()
    com_papel(pessoa, "COORDENADOR", g)
    assert tem_lotacao_reservada(pessoa)

    _tira(g, "COORDENADOR", "view_map_metrics")

    assert not vinculo_exige_superusuario(g, "COORDENADOR")
    assert not gerencia_so_do_superusuario(g)
    assert not tem_lotacao_reservada(pessoa)


def test_dat_nao_lota_na_funcao_com_poder_nem_desativa_a_gerencia():
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    g = Gerencia.objects.create(nome="G D3 TELA", nome_setor="D3 tela")
    _da(g, "COORDENADOR", "manage_admin_registries")
    alvo = UsuarioFactory()
    client = APIClient()
    client.force_authenticate(dat)

    lotar = client.patch(
        f"/api/usuarios-admin/{alvo.pk}/",
        {"group_ids": [GroupFactory(name="Coordenador").pk], "gerencia_id": g.pk},
        format="json",
    )
    desativar = client.patch(f"/api/gerencias/{g.pk}/", {"ativo": False}, format="json")

    assert lotar.status_code == 400, lotar.content
    assert desativar.status_code == 400, desativar.content
    assert client.delete(f"/api/gerencias/{g.pk}/").status_code == 403


def _dat_e_cliente() -> APIClient:
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    client = APIClient()
    client.force_authenticate(dat)
    return client


def test_dat_decide_de_novo_com_a_gerencia_travada(monkeypatch):
    """Corrida com `editar_funcoes`: a função ganha poder depois da validação do DAT e antes de gravar. O salvar
    decide de novo, com a gerência travada (a mesma linha que a edição trava), e não grava o vínculo."""
    from apps.core.serializers.usuario import UsuarioAdminSerializer

    g = Gerencia.objects.create(nome="G D3 CORRIDA", nome_setor="D3 corrida")
    alvo = UsuarioFactory()
    original = UsuarioAdminSerializer._valida_lotacao_comum

    def valida_e_o_superusuario_salva_no_meio(self, attrs):
        ok = original(self, attrs)
        _da(g, "COORDENADOR", "view_all_availability")
        return ok

    monkeypatch.setattr(UsuarioAdminSerializer, "_valida_lotacao_comum", valida_e_o_superusuario_salva_no_meio)

    resp = _dat_e_cliente().patch(
        f"/api/usuarios-admin/{alvo.pk}/",
        {"group_ids": [GroupFactory(name="Coordenador").pk], "gerencia_id": g.pk},
        format="json",
    )

    assert resp.status_code == 400, resp.content
    assert not EquipeGerencia.objects.filter(usuario=alvo).exists()


def test_dat_reativa_decide_de_novo_com_a_gerencia_travada(monkeypatch):
    """Corrida com `editar_funcoes` ao reativar: a função da gerência inativa ganha poder depois da validação do DAT
    e antes de gravar. O salvar decide de novo, com a gerência travada, e a gerência continua inativa."""
    from apps.core.serializers.organizacao import GerenciaSerializer

    g = Gerencia.objects.create(nome="G D3 REATIVA", nome_setor="D3 reativa", ativo=False)
    original = GerenciaSerializer.validate_ativo

    def valida_e_o_superusuario_salva_no_meio(self, value):
        ok = original(self, value)
        _da(g, "COORDENADOR", "view_all_availability")
        return ok

    monkeypatch.setattr(GerenciaSerializer, "validate_ativo", valida_e_o_superusuario_salva_no_meio)

    resp = _dat_e_cliente().patch(f"/api/gerencias/{g.pk}/", {"ativo": True}, format="json")

    assert resp.status_code == 400, resp.content
    g.refresh_from_db()
    assert g.ativo is False


@pytest.mark.parametrize("muda", [False, True])
def test_dat_encerra_ou_muda_a_lotacao_decide_de_novo_com_a_gerencia_travada(monkeypatch, muda):
    """Corrida com `editar_funcoes` ao tirar alguém da função: ela ganha poder depois da validação do DAT e antes de
    gravar. O salvar trava as gerências de antes (não só a de destino), decide de novo e o vínculo continua."""
    from apps.core.serializers.usuario import UsuarioAdminSerializer

    origem = Gerencia.objects.create(nome="G D3 ORIGEM", nome_setor="D3 origem")
    alvo = UsuarioFactory()
    vinculo = com_papel(alvo, "COORDENADOR", origem)
    corpo: dict[str, object] = {"group_ids": []}
    if muda:
        destino = Gerencia.objects.create(nome="G D3 DESTINO", nome_setor="D3 destino")
        corpo = {"group_ids": [alvo.groups.get(name="Coordenador").pk], "gerencia_id": destino.pk}
    original = UsuarioAdminSerializer._valida_lotacao_comum

    def valida_e_o_superusuario_salva_no_meio(self, attrs):
        ok = original(self, attrs)
        _da(origem, "COORDENADOR", "view_all_availability")
        return ok

    monkeypatch.setattr(UsuarioAdminSerializer, "_valida_lotacao_comum", valida_e_o_superusuario_salva_no_meio)

    resp = _dat_e_cliente().patch(f"/api/usuarios-admin/{alvo.pk}/", corpo, format="json")

    assert resp.status_code == 400, resp.content
    assert EquipeGerencia.vigentes_em().filter(pk=vinculo.pk).exists()


def test_dat_reativa_a_conta_decide_de_novo_com_a_gerencia_travada(monkeypatch):
    """Corrida com `editar_funcoes` ao reativar a conta: a função ganha poder depois da validação do DAT e antes de
    gravar. O salvar trava as gerências da pessoa e decide de novo; a conta continua inativa."""
    import apps.core.serializers.usuario as modulo

    g, pessoa = _inativo_lotado(False)
    original = modulo.reativar_e_so_do_superusuario

    def decide_e_o_superusuario_salva_no_meio(usuario, **kwargs):
        so_do_superusuario = original(usuario, **kwargs)
        _da(g, "COORDENADOR", "view_all_availability")
        return so_do_superusuario

    monkeypatch.setattr(modulo, "reativar_e_so_do_superusuario", decide_e_o_superusuario_salva_no_meio)
    client = _dat_e_cliente()

    with CaptureQueriesContext(connection) as consultas:
        resp = client.patch(f"/api/usuarios-admin/{pessoa.pk}/", {"is_active": True}, format="json")

    assert resp.status_code == 400, resp.content
    pessoa.refresh_from_db()
    assert pessoa.is_active is False
    assert any('FROM "core_gerencia"' in q["sql"] and "FOR UPDATE" in q["sql"] for q in consultas.captured_queries)


def test_import_de_usuarios_trava_a_gerencia_antes_de_decidir_a_reativacao(tmp_path):
    _, pessoa = _inativo_lotado(False)
    ator = UsuarioFactory()
    com_pacote_do_dat(ator)
    arquivo = tmp_path / "usuarios.csv"
    arquivo.write_text(f"cpf,nome,email,ativo\n{pessoa.cpf},Fulano De Tal,x@test.com,sim\n", encoding="utf-8")

    with CaptureQueriesContext(connection) as consultas:
        import_usuarios_from_file(path=str(arquivo), dry_run=False, actor=ator)

    pessoa.refresh_from_db()
    assert pessoa.is_active is True
    assert any('FROM "core_gerencia"' in q["sql"] and "FOR UPDATE" in q["sql"] for q in consultas.captured_queries)


def test_dat_nao_exclui_gerencia_com_funcoes_editadas_pela_tela():
    """A exclusão leva as versões junto (CASCADE): a edição feita pela tela (A8, só do superusuário) não some pelo
    DAT, mesmo quando a mudança não é poder administrativo."""
    g = Gerencia.objects.create(nome="G D3 HISTORICO", nome_setor="D3 historico")
    _da(g, "FORMADOR", "create_solicitation")
    gravar_versao_se_mudou(g, origem=FuncoesSetorVersao.Origem.TELA, motivo="ajuste pedido pela coordenação")
    assert not gerencia_so_do_superusuario(g)

    resp = _dat_e_cliente().delete(f"/api/gerencias/{g.pk}/")

    assert resp.status_code == 403, resp.content
    assert FuncoesSetorVersao.objects.filter(gerencia=g).count() == 2


def test_dat_trava_a_gerencia_antes_de_excluir():
    g = Gerencia.objects.create(nome="G D3 EXCLUI", nome_setor="D3 exclui")

    with CaptureQueriesContext(connection) as consultas:
        resp = _dat_e_cliente().delete(f"/api/gerencias/{g.pk}/")

    assert resp.status_code == 204, resp.content
    assert any('FROM "core_gerencia"' in q["sql"] and "FOR UPDATE" in q["sql"] for q in consultas.captured_queries)


def test_dat_trava_a_gerencia_antes_de_lotar():
    g = Gerencia.objects.create(nome="G D3 TRAVA", nome_setor="D3 trava")
    alvo = UsuarioFactory()

    with CaptureQueriesContext(connection) as consultas:
        resp = _dat_e_cliente().patch(
            f"/api/usuarios-admin/{alvo.pk}/",
            {"group_ids": [GroupFactory(name="Coordenador").pk], "gerencia_id": g.pk},
            format="json",
        )

    assert resp.status_code == 200, resp.content
    assert any('FROM "core_gerencia"' in q["sql"] and "FOR UPDATE" in q["sql"] for q in consultas.captured_queries)


def test_import_de_equipe_trava_a_gerencia_antes_de_decidir(tmp_path):
    g = Gerencia.objects.create(nome="G D3 IMPORT", nome_setor="D3 import")
    alvo = UsuarioFactory()
    arquivo = tmp_path / "equipe.csv"
    arquivo.write_text(f"setor,papel,usuario_cpf,ativo\n{g.nome_setor},COORDENADOR,{alvo.cpf},true\n", encoding="utf-8")

    with CaptureQueriesContext(connection) as consultas:
        resultado = import_equipe_gerencia_from_file(path=str(arquivo), dry_run=False)

    assert resultado["stats"]["created"] == 1, resultado
    assert any('FROM "core_gerencia"' in q["sql"] and "FOR UPDATE" in q["sql"] for q in consultas.captured_queries)


def _inativo_lotado(com_poder: bool) -> tuple[Gerencia, Usuario]:
    """Desativar a conta não encerra a lotação: o vínculo COORDENADOR continua vigente."""
    g = Gerencia.objects.create(nome="G D3 INATIVO", nome_setor="D3 inativo")
    pessoa = UsuarioFactory(is_active=False, cpf="10000005673")
    com_papel(pessoa, "COORDENADOR", g)
    if com_poder:
        _da(g, "COORDENADOR", "manage_admin_registries")
    return g, pessoa


@pytest.mark.parametrize(("com_poder", "esperado"), [(True, 400), (False, 200)])
def test_dat_nao_reativa_quem_esta_lotado_em_funcao_com_poder(com_poder, esperado):
    """Reativar daria o poder que só o superusuário concede (A3), sem a prévia ter mostrado a pessoa (A4)."""
    _, pessoa = _inativo_lotado(com_poder)

    resp = _dat_e_cliente().patch(f"/api/usuarios-admin/{pessoa.pk}/", {"is_active": True}, format="json")

    assert resp.status_code == esperado, resp.content
    pessoa.refresh_from_db()
    assert pessoa.is_active is (not com_poder)


def test_superusuario_reativa_quem_esta_lotado_em_funcao_com_poder():
    _, pessoa = _inativo_lotado(True)
    client = APIClient()
    client.force_authenticate(UsuarioFactory(superuser=True))

    resp = client.patch(f"/api/usuarios-admin/{pessoa.pk}/", {"is_active": True}, format="json")

    assert resp.status_code == 200, resp.content


@pytest.mark.parametrize(("superusuario", "reativa"), [(False, False), (True, True)])
def test_import_de_usuarios_so_reativa_lotado_com_poder_pelo_superusuario(tmp_path, superusuario, reativa):
    _, pessoa = _inativo_lotado(True)
    ator = UsuarioFactory(superuser=superusuario)
    if not superusuario:
        com_pacote_do_dat(ator)
    arquivo = tmp_path / "usuarios.csv"
    arquivo.write_text(f"cpf,nome,email,ativo\n{pessoa.cpf},Fulano De Tal,x@test.com,sim\n", encoding="utf-8")

    resultado = import_usuarios_from_file(path=str(arquivo), dry_run=False, actor=ator)

    pessoa.refresh_from_db()
    assert pessoa.is_active is reativa
    assert bool(resultado["pendencias"]["reativacao_bloqueada"]) is (not reativa)
