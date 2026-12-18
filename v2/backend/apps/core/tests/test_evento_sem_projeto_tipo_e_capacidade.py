"""
Eventos sem projeto (contrato de 17/12/2026): o TIPO, a CAPACIDADE e o que a tela lê.

- `TipoEvento.exige_projeto` (padrão True): tipo de formação nunca fica sem projeto (modelo e admin) e a flag só muda
  em tipo sem evento.
- Capacidade `create_solicitation_without_project`: nasce sem grupo e fora de todo pacote; é capacidade de EVENTO (não
  pode virar poder administrativo nem travar a lotação); policy pública de mesmo nome.
- `/api/me/`: `lotacoes` ([{id, rotulo}], os setores onde a função do vínculo vigente, em gerência ativa, tem a
  capacidade: o servidor só deixa criar neles; EQUIPE incluída).
- `/api/lookup/tipos-evento/`: `exige_projeto` em cada tipo.
- A carga da virada cria tipo com `exige_projeto=True`.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import json
from datetime import timedelta
from importlib import import_module

from django.apps import apps as django_apps
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.admin import TipoEventoAdminForm
from apps.core.models import PermissaoFuncional, TipoEvento
from apps.core.rbac.policies import PUBLIC_POLICY_KEYS, user_has_policy
from apps.core.services.export_contract_importer import ExportContractImporter
from apps.core.services.funcoes_setor import CAPACIDADES_DE_EVENTO, funcao_da_poder_administrativo
from apps.core.services.functional_permissions_seed import FUNCTIONAL_PERMISSIONS_SEED
from apps.core.tests.factories import (
    GerenciaFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
    liga_evento_sem_projeto,
    quem_cria_sem_projeto,
)

pytestmark = pytest.mark.django_db

CAPACIDADE = "create_solicitation_without_project"


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


class TestTipoEvento:
    def test_todo_tipo_de_hoje_continua_exigindo_projeto(self):
        assert TipoEvento.objects.create(nome="Tipo qualquer").exige_projeto is True
        assert TipoEventoFactory(nome="Outro tipo").exige_projeto is True

    def test_o_banco_tambem_assume_exige_projeto(self):
        from django.db import connection

        with connection.cursor() as cursor:
            cursor.execute("INSERT INTO core_tipo_evento (nome, descricao, cor) VALUES ('Tipo por SQL', '', '')")
        assert TipoEvento.objects.get(nome="Tipo por SQL").exige_projeto is True

    @pytest.mark.parametrize("nome", ["Presencial", "Online", "Workshop", " online ", "WORKSHOP"])
    def test_tipo_de_formacao_nao_fica_sem_projeto_no_modelo(self, nome):
        tipo = TipoEvento(nome=nome, exige_projeto=False)

        with pytest.raises(ValidationError) as erro:
            tipo.full_clean()

        assert "exige_projeto" in erro.value.message_dict

    def test_tipo_que_nao_e_de_formacao_pode_nao_exigir(self):
        TipoEvento(nome="Visita comercial", exige_projeto=False).full_clean()

    @pytest.mark.parametrize("nome", ["Presencial", "Online"])
    def test_admin_recusa_formacao_sem_projeto(self, nome):
        form = TipoEventoAdminForm(data={"nome": nome, "descricao": "", "cor": "", "exige_projeto": False})

        assert not form.is_valid()
        assert "exige_projeto" in form.errors

    def test_admin_aceita_tipo_novo_sem_projeto(self):
        form = TipoEventoAdminForm(
            data={"nome": "Visita comercial", "descricao": "", "cor": "", "exige_projeto": False}
        )

        assert form.is_valid(), form.errors

    def test_admin_nao_troca_a_flag_de_tipo_com_evento(self):
        tipo = TipoEventoFactory(nome="Reuniao com evento")
        SolicitacaoFactory(tipo_evento=tipo)

        form = TipoEventoAdminForm(
            data={"nome": tipo.nome, "descricao": "", "cor": "", "exige_projeto": False}, instance=tipo
        )

        assert not form.is_valid()
        assert "exige_projeto" in form.errors

    def test_admin_troca_a_flag_de_tipo_sem_evento(self):
        tipo = TipoEventoFactory(nome="Reuniao sem evento")

        form = TipoEventoAdminForm(
            data={"nome": tipo.nome, "descricao": "", "cor": "", "exige_projeto": False}, instance=tipo
        )

        assert form.is_valid(), form.errors

    def test_admin_nao_renomeia_tipo_sem_projeto_para_formacao(self):
        tipo = TipoEventoFactory(nome="Visita comercial", exige_projeto=False)

        form = TipoEventoAdminForm(
            data={"nome": "Presencial", "descricao": "", "cor": "", "exige_projeto": False}, instance=tipo
        )

        assert not form.is_valid()

    def test_lookup_de_tipos_traz_exige_projeto(self):
        TipoEventoFactory(nome="Visita comercial", exige_projeto=False)
        TipoEventoFactory(nome="Reuniao pedagogica")
        TipoEventoFactory(nome="Presencial")

        itens = _client(UsuarioFactory()).get("/api/lookup/tipos-evento/").json()

        por_nome = {i["label"]: i for i in itens}
        assert por_nome["Visita comercial"]["exige_projeto"] is False
        assert por_nome["Reuniao pedagogica"]["exige_projeto"] is True
        assert por_nome["Presencial"]["exige_projeto"] is True
        assert set(por_nome["Presencial"]) >= {"id", "label", "kind", "de_formacao", "exige_projeto"}

    def test_a_carga_da_virada_cria_tipo_que_exige_projeto(self, tmp_path):
        pasta = tmp_path / "export"
        pasta.mkdir()
        (pasta / "tipo_evento.csv").write_text("nome,cor\nTipo da Carga,#333333\n", encoding="utf-8")
        (pasta / "manifest.json").write_text(
            json.dumps(
                {
                    "generated_at": "2026-12-01",
                    "snapshot_date": "2026-12-01",
                    "entities": {"tipo_evento": {"file_csv": "tipo_evento.csv", "rows": 1}},
                }
            ),
            encoding="utf-8",
        )

        ExportContractImporter(path=str(pasta), apply=True, allow=("tipo_evento",)).run()

        assert TipoEvento.objects.get(nome="Tipo da Carga").exige_projeto is True


class TestModeloDoEvento:
    def test_gerencia_so_com_projeto_nulo(self):
        gerencia = GerenciaFactory()
        projeto = ProjetoFactory()

        with pytest.raises(IntegrityError), transaction.atomic():
            SolicitacaoFactory(projeto=projeto, gerencia=gerencia)

    def test_o_legado_sem_gerencia_passa_nas_duas_formas(self):
        com_projeto = SolicitacaoFactory(projeto=ProjetoFactory())
        sem_nada = SolicitacaoFactory(projeto=None)

        assert (com_projeto.gerencia_id, sem_nada.gerencia_id) == (None, None)

    def test_gerencia_em_uso_nao_se_apaga(self):
        gerencia = GerenciaFactory()
        SolicitacaoFactory(
            projeto=None, gerencia=gerencia, tipo_evento=TipoEventoFactory(nome="Visita", exige_projeto=False)
        )

        from django.db.models import ProtectedError

        with pytest.raises(ProtectedError):
            gerencia.delete()


class TestCapacidade:
    def test_esta_no_seed_sem_grupo_e_no_padrao_de_rotulo(self):
        item = next(i for i in FUNCTIONAL_PERMISSIONS_SEED if i.codename == CAPACIDADE)

        assert item.group_names == ()
        assert item.label == "Criar evento sem projeto"
        assert item.category == "solicitacao"
        assert PermissaoFuncional.objects.filter(codename=CAPACIDADE).exists()
        assert not PermissaoFuncional.objects.get(codename=CAPACIDADE).groups.exists()

    def test_e_capacidade_de_evento_e_nao_poder_administrativo(self):
        gerencia = GerenciaFactory()
        liga_evento_sem_projeto(gerencia, "EQUIPE")

        assert CAPACIDADE in CAPACIDADES_DE_EVENTO
        assert funcao_da_poder_administrativo(gerencia, "EQUIPE") is False

    def test_nenhuma_funcao_padrao_nasce_com_ela(self):
        gerencia = GerenciaFactory()

        assert not gerencia.funcoes_setor.filter(capacidades__codename=CAPACIDADE).exists()

    def test_policy_publica_so_para_quem_tem(self):
        gerencia = GerenciaFactory()
        com_a = quem_cria_sem_projeto(gerencia, "EQUIPE")
        sem = UsuarioFactory()
        com_papel(sem, "COORDENADOR", gerencia)
        su = UsuarioFactory(superuser=True)

        assert CAPACIDADE in PUBLIC_POLICY_KEYS
        assert user_has_policy(com_a, CAPACIDADE) is True
        assert user_has_policy(sem, CAPACIDADE) is False
        assert user_has_policy(su, CAPACIDADE) is True
        assert CAPACIDADE in _client(com_a).get("/api/me/policies/").json()
        assert CAPACIDADE not in _client(sem).get("/api/me/policies/").json()

    def test_a_migracao_de_dados_cria_a_capacidade_sem_grupo_e_e_idempotente(self):
        migracao = import_module("apps.core.migrations.0150_seed_create_solicitation_without_project_capability")
        PermissaoFuncional.objects.filter(codename=CAPACIDADE).delete()

        migracao.forwards(django_apps, None)
        migracao.forwards(django_apps, None)

        permissao = PermissaoFuncional.objects.get(codename=CAPACIDADE)
        assert (permissao.label, permissao.category, permissao.is_system) == (
            "Criar evento sem projeto",
            "solicitacao",
            True,
        )
        assert not permissao.groups.exists() and not permissao.funcoes_setor.exists()
        migracao.backwards(django_apps, None)
        assert not PermissaoFuncional.objects.filter(codename=CAPACIDADE).exists()


class TestLotacoesNoMe:
    def _me(self, user) -> dict:
        resposta = _client(user).get("/api/me/")
        assert resposta.status_code == 200
        return resposta.json()

    def test_so_os_vinculos_vigentes_em_gerencia_ativa_cuja_funcao_tem_a_capacidade(self):
        usuario = UsuarioFactory()
        a = GerenciaFactory(nome_setor="Zeta Setor")
        b = GerenciaFactory(nome_setor="Alfa Setor", nome_exibicao="Setor Alfa")
        sem_a_capacidade = GerenciaFactory(nome_setor="Setor Sem Capacidade")
        inativa = GerenciaFactory(nome_setor="Setor Inativo", ativo=False)
        encerrada = GerenciaFactory(nome_setor="Setor Encerrado")
        com_papel(usuario, "EQUIPE", a)
        com_papel(usuario, "COORDENADOR", a)  # dois papéis na mesma gerência: um item só
        com_papel(usuario, "APOIO", b)
        com_papel(usuario, "EQUIPE", sem_a_capacidade)
        com_papel(usuario, "FORMADOR", inativa)
        com_papel(usuario, "GERENTE", encerrada, valid_to=timezone.localdate() - timedelta(days=1))
        for gerencia, papel in (
            (a, "EQUIPE"),
            (a, "COORDENADOR"),
            (b, "APOIO"),
            (inativa, "FORMADOR"),
            (encerrada, "GERENTE"),
        ):
            liga_evento_sem_projeto(gerencia, papel)

        lotacoes = self._me(usuario)["lotacoes"]

        assert lotacoes == [{"id": b.pk, "rotulo": "Setor Alfa"}, {"id": a.pk, "rotulo": "Zeta Setor"}]

    def test_o_superusuario_recebe_os_vinculos_dele(self):
        su = UsuarioFactory(superuser=True)
        a = GerenciaFactory(nome_setor="Setor Do Vinculo")
        com_papel(su, "FORMADOR", a)

        assert self._me(su)["lotacoes"] == [{"id": a.pk, "rotulo": a.rotulo}]

    def test_sem_vinculo_vem_vazio(self):
        assert self._me(UsuarioFactory())["lotacoes"] == []

    def test_as_chaves_de_hoje_seguem_no_me(self):
        usuario = UsuarioFactory()
        com_papel(usuario, "EQUIPE", GerenciaFactory())

        corpo = self._me(usuario)

        assert {"gerencias", "setores_da_lotacao", "permissions", "is_superuser", "can_approve_super"} <= set(corpo)
