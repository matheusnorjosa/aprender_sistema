"""Compras e chaves (decisões de Matheus, 18/12/2026): a compra nova leva data, sugere o tipo e cria o
registro de chaves que falta, marcado como "números da compra".

- `data_compra` é obrigatória na compra NOVA (mesmo critério do `tipo`); a compra antiga sem data continua editável.
- `GET compras-materiais/sugestao-tipo/` conta as DATAS distintas anteriores de compras ativas da mesma
  coleção (ou do mesmo projeto, se não houver coleção), do mesmo município e ano de uso.
- Criar/editar compra pela API cria o `DATRegistro` do par (município × projeto × ano) quando falta, com
  `numeros_da_compra=True`; alunos e professores desse registro são a soma das compras ativas.
- Registro sem a marca nunca muda nesses dois campos. Apagar a compra não apaga o registro.
- `AuditLog` CREATE/DELETE da compra só com ids e números (LGPD).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import importlib
import uuid
from datetime import date
from decimal import Decimal

from django.db import connection, models
from django.db.migrations import AddField, RunPython
from django.db.models import Q
from rest_framework import status

import pytest

from apps.core.models import AuditLog, DATCompra, DATRegistro, ProjetoGeral
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, UsuarioFactory, com_pacote_do_controle
from apps.core.tests.test_dat_module import DATModuleAPITestCase

COMPRAS_URL = "/api/dat/compras-materiais/"
SUGESTAO_URL = "/api/dat/compras-materiais/sugestao-tipo/"
REGISTROS_URL = "/api/dat/registros/"


def _errs(response):
    """A API embrulha a validação em {code, detail, errors: {...}}."""
    data = response.data
    if isinstance(data, dict) and isinstance(data.get("errors"), dict):
        return data["errors"]
    return data


class _Base(DATModuleAPITestCase):
    def setUp(self):
        uid = uuid.uuid4().hex[:6]
        self.pg = ProjetoGeral.objects.create(
            nome=f"PG chaves {uid}",
            usa_avaliar=False,
            tipo_calculo_codigos="por_aluno",
            divisor_aluno=20,
        )
        self.proj = ProjetoFactory(nome=f"Proj chaves {uid}", codigo=f"CH{uid[:4]}", projeto_geral=self.pg)
        self.proj_irmao = ProjetoFactory(nome=f"Proj irmão {uid}", codigo=f"IR{uid[:4]}", projeto_geral=self.pg)
        self.client.force_authenticate(user=self.dat_user)

    def _payload(self, **overrides):
        base = {
            "municipio": self.municipio.id,
            "projeto": self.proj.id,
            "descricao_produto": "Kit Pedagógico",
            "tipo": "Aluno",
            "quantidade": 40,
            "ano_uso": 2026,
            "data_compra": "2026-03-10",
            "tipo_compra": "primeira",
        }
        base.update(overrides)
        return base

    def _compra(self, **kw):
        dados = {
            "municipio": self.municipio,
            "projeto": self.proj,
            "descricao_produto": "Kit da carga",
            "tipo": "Aluno",
            "quantidade": 10,
            "ano_uso": 2026,
            "data_compra": date(2026, 3, 10),
            "created_by": self.dat_user,
        }
        dados.update(kw)
        return DATCompra.objects.create(**dados)

    def _registros(self, **filtros):
        return DATRegistro.objects.filter(municipio=self.municipio, projeto=self.proj, **filtros)


class DataDaCompraObrigatoriaTests(_Base):
    def test_post_sem_data_retorna_400_no_campo(self):
        r = self.client.post(COMPRAS_URL, self._payload(data_compra=None), format="json")
        assert r.status_code == status.HTTP_400_BAD_REQUEST, f"aceito com {r.status_code}"
        assert "data_compra" in _errs(r)
        assert DATCompra.objects.count() == 0

    def test_post_sem_a_chave_data_retorna_400(self):
        payload = self._payload()
        del payload["data_compra"]
        r = self.client.post(COMPRAS_URL, payload, format="json")
        assert r.status_code == status.HTTP_400_BAD_REQUEST
        assert "data_compra" in _errs(r)

    def test_post_com_data_cria(self):
        r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        assert DATCompra.objects.get(pk=r.data["id"]).data_compra == date(2026, 3, 10)

    def test_patch_de_compra_antiga_sem_data_continua_200(self):
        compra = self._compra(data_compra=None)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"quantidade": 20}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.status_code} {r.data}"
        compra.refresh_from_db()
        assert compra.quantidade == 20
        assert compra.data_compra is None

    def test_patch_nao_apaga_a_data_de_quem_ja_tem(self):
        compra = self._compra()
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"data_compra": None}, format="json")
        assert r.status_code == status.HTTP_400_BAD_REQUEST
        assert "data_compra" in _errs(r)
        compra.refresh_from_db()
        assert compra.data_compra == date(2026, 3, 10)


class SugestaoDoTipoTests(_Base):
    def _sugere(self, data="2026-06-01", **params):
        q = {"municipio": self.municipio.id, "projeto": self.proj.id, "ano_uso": 2026, "data_compra": data}
        q.update(params)
        return self.client.get(SUGESTAO_URL, q)

    def _tipo(self, **kw):
        r = self._sugere(**kw)
        assert r.status_code == status.HTTP_200_OK, f"{r.status_code} {r.data}"
        return r.data["tipo_compra"]

    def test_sem_compra_anterior_e_primeira(self):
        assert self._tipo() == "primeira"

    def test_compra_na_mesma_data_nao_conta(self):
        """Linhas da mesma nota, no mesmo dia, não contam umas às outras: a data é estritamente anterior."""
        self._compra(data_compra=date(2026, 6, 1))
        assert self._tipo(data="2026-06-01") == "primeira"

    def test_uma_data_anterior_e_adicional_1(self):
        self._compra(data_compra=date(2026, 3, 10))
        assert self._tipo() == "adicional_1"

    def test_linhas_da_mesma_nota_contam_uma_data_so(self):
        self._compra(data_compra=date(2026, 3, 10), tipo="Aluno")
        self._compra(data_compra=date(2026, 3, 10), tipo="Professor")
        self._compra(data_compra=date(2026, 3, 10), projeto=self.proj_irmao)
        assert self._tipo() == "adicional_1"

    def test_duas_datas_anteriores_e_adicional_2(self):
        self._compra(data_compra=date(2026, 3, 10))
        self._compra(data_compra=date(2026, 4, 10))
        assert self._tipo() == "adicional_2"

    def test_tres_ou_mais_datas_anteriores_e_adicional_3(self):
        for dia in (date(2026, 3, 10), date(2026, 4, 10), date(2026, 5, 10)):
            self._compra(data_compra=dia)
        assert self._tipo() == "adicional_3"
        self._compra(data_compra=date(2026, 5, 20))
        assert self._tipo() == "adicional_3"

    def test_compra_da_mesma_colecao_em_outro_projeto_conta(self):
        self._compra(projeto=self.proj_irmao, data_compra=date(2026, 3, 10))
        assert self._tipo() == "adicional_1"

    def test_outro_municipio_nao_conta(self):
        self._compra(municipio=self.municipio2, data_compra=date(2026, 3, 10))
        assert self._tipo() == "primeira"

    def test_outra_colecao_nao_conta(self):
        outra = ProjetoGeral.objects.create(nome=f"Outra PG {uuid.uuid4().hex[:6]}", usa_avaliar=False)
        projeto_de_outra = ProjetoFactory(nome=f"Proj outra {uuid.uuid4().hex[:6]}", codigo="OT01", projeto_geral=outra)
        self._compra(projeto=projeto_de_outra, data_compra=date(2026, 3, 10))
        assert self._tipo() == "primeira"

    def test_outro_ano_de_uso_nao_conta(self):
        self._compra(ano_uso=2027, data_compra=date(2026, 3, 10))
        assert self._tipo() == "primeira"

    def test_compra_inativa_nao_conta(self):
        self._compra(ativo=False, data_compra=date(2026, 3, 10))
        assert self._tipo() == "primeira"

    def test_compra_sem_data_nao_conta(self):
        self._compra(data_compra=None)
        assert self._tipo() == "primeira"

    def test_data_posterior_nao_conta(self):
        self._compra(data_compra=date(2026, 9, 1))
        assert self._tipo(data="2026-06-01") == "primeira"

    def test_projeto_sem_colecao_conta_so_o_mesmo_projeto(self):
        """Armadilha do NULL: a compra de OUTRO projeto sem coleção não pode contar."""
        solto = ProjetoFactory(nome=f"Solto {uuid.uuid4().hex[:6]}", codigo="SO01")
        outro_solto = ProjetoFactory(nome=f"Outro solto {uuid.uuid4().hex[:6]}", codigo="SO02")
        assert solto.projeto_geral_id is None
        self._compra(projeto=outro_solto, data_compra=date(2026, 3, 10))
        assert self._tipo(projeto=solto.id) == "primeira"
        self._compra(projeto=solto, data_compra=date(2026, 3, 11))
        assert self._tipo(projeto=solto.id) == "adicional_1"

    def test_parametro_faltando_ou_invalido_retorna_400(self):
        for params in (
            {"municipio": ""},
            {"projeto": ""},
            {"ano_uso": ""},
            {"data_compra": ""},
            {"data_compra": "10/03/2026"},
            {"ano_uso": "abc"},
        ):
            with self.subTest(params=params):
                r = self._sugere(**params)
                assert r.status_code == status.HTTP_400_BAD_REQUEST, f"{params}: {r.status_code}"

    def test_projeto_inexistente_retorna_400(self):
        assert self._sugere(projeto=999999999).status_code == status.HTTP_400_BAD_REQUEST

    def test_usuario_sem_a_policy_recebe_403(self):
        self.client.force_authenticate(user=self.regular_user)
        assert self._sugere().status_code == status.HTTP_403_FORBIDDEN

    def test_sem_login_recebe_401(self):
        self.client.force_authenticate(user=None)
        assert self._sugere().status_code in (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN)


class CompraCriaORegistroDasChavesTests(_Base):
    def test_compra_em_par_sem_registro_cria_registro_marcado_com_a_soma(self):
        assert not self._registros().exists()
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        reg = self._registros().get()
        assert reg.numeros_da_compra is True
        assert reg.ano == 2026
        assert reg.projeto_geral_id == self.pg.id
        assert reg.created_by_id == self.dat_user.id
        assert (reg.aluno_qtde, reg.professor_qtde) == (40, 0)
        assert reg.nr_codigos == 2  # ceil(40 / 20)

    def test_segunda_compra_soma_e_nao_duplica_o_registro(self):
        self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        self.client.post(
            COMPRAS_URL, self._payload(tipo="Professor", quantidade=15, data_compra="2026-04-01"), format="json"
        )
        self.client.post(
            COMPRAS_URL, self._payload(tipo="Aluno", quantidade=20, data_compra="2026-05-01"), format="json"
        )
        reg = self._registros().get()  # um só
        assert (reg.aluno_qtde, reg.professor_qtde) == (60, 15)

    def test_apagar_a_compra_baixa_a_soma_e_o_registro_fica(self):
        r1 = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        r2 = self.client.post(
            COMPRAS_URL, self._payload(tipo="Aluno", quantidade=20, data_compra="2026-05-01"), format="json"
        )
        reg_id = self._registros().get().id
        self.client.force_authenticate(user=self.super_user)
        assert self.client.delete(f"{COMPRAS_URL}{r2.data['id']}/").status_code == status.HTTP_204_NO_CONTENT
        reg = DATRegistro.objects.get(pk=reg_id)
        assert reg.aluno_qtde == 40
        assert self.client.delete(f"{COMPRAS_URL}{r1.data['id']}/").status_code == status.HTTP_204_NO_CONTENT
        reg.refresh_from_db()  # nunca apagado
        assert (reg.aluno_qtde, reg.professor_qtde) == (0, 0)

    def test_registro_antigo_sem_marca_nao_muda_e_nao_duplica(self):
        antigo = DATRegistro.objects.create(
            municipio=self.municipio,
            projeto_geral=self.pg,
            projeto=self.proj,
            ano=2026,
            aluno_qtde=7,
            professor_qtde=3,
            created_by=self.dat_user,
        )
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        assert r.status_code == status.HTTP_201_CREATED
        antigo.refresh_from_db()
        assert antigo.numeros_da_compra is False
        assert (antigo.aluno_qtde, antigo.professor_qtde) == (7, 3)
        assert antigo.nr_codigos == 2  # os códigos seguem recalculados
        assert self._registros().count() == 1

    def test_registro_do_par_com_outra_colecao_nao_e_duplicado(self):
        """A existência se procura SEM o projeto_geral: o par com coleção diferente já tem o seu registro."""
        outra = ProjetoGeral.objects.create(nome=f"PG divergente {uuid.uuid4().hex[:6]}", usa_avaliar=False)
        existente = DATRegistro.objects.create(
            municipio=self.municipio, projeto_geral=outra, projeto=self.proj, ano=2026, created_by=self.dat_user
        )
        r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        assert r.status_code == status.HTTP_201_CREATED
        assert list(self._registros().values_list("id", flat=True)) == [existente.id]

    def test_projeto_sem_colecao_nao_cria_registro(self):
        solto = ProjetoFactory(nome=f"Solto {uuid.uuid4().hex[:6]}", codigo="SO09")
        r = self.client.post(COMPRAS_URL, self._payload(projeto=solto.id), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        assert not DATRegistro.objects.filter(projeto=solto).exists()
        log = AuditLog.objects.get(model_name="DATCompra", action=AuditLog.Action.CREATE)
        assert "registro_criado_id" not in log.details

    def test_editar_a_compra_para_outro_ano_cria_o_registro_do_ano_novo_e_baixa_o_antigo(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        r = self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"ano_uso": 2027}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.data}"
        antigo = self._registros(ano=2026).get()
        novo = self._registros(ano=2027).get()
        assert (antigo.aluno_qtde, antigo.numeros_da_compra) == (0, True)
        assert (novo.aluno_qtde, novo.numeros_da_compra) == (40, True)

    def test_compra_gravada_pelo_orm_nao_cria_registro(self):
        """Só a tela (API) e o comando criam; a compra gravada pelo ORM/carga não ganha registro sozinha."""
        self._compra()
        assert not self._registros().exists()

    def test_falha_no_recalculo_desfaz_compra_registro_e_trilha(self):
        from unittest.mock import patch

        self.client.raise_request_exception = False
        with patch("apps.core.views.dat_module.recompute_registros", side_effect=RuntimeError("boom")):
            r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        assert r.status_code == status.HTTP_500_INTERNAL_SERVER_ERROR
        assert DATCompra.objects.count() == 0
        assert not self._registros().exists()
        assert not AuditLog.objects.filter(model_name="DATCompra").exists()

    def _outra_requisicao_cria_o_registro_depois_da_conferencia(self):
        """FC-07: a outra requisição grava o registro do mesmo par entre o `.exists()` e o `create` desta."""
        from unittest.mock import patch

        from django.db.models import QuerySet

        exists_real = QuerySet.exists
        criado = []

        def exists_com_corrida(qs):
            resultado = exists_real(qs)
            if qs.model is DATRegistro and not criado and not resultado:
                criado.append(
                    DATRegistro.objects.create(
                        municipio=self.municipio,
                        projeto_geral=self.pg,
                        projeto=self.proj,
                        ano=2026,
                        numeros_da_compra=True,
                        created_by=self.dat_user,
                    )
                )
            return resultado

        return patch.object(QuerySet, "exists", exists_com_corrida), criado

    def test_registro_criado_por_outra_requisicao_no_meio_nao_derruba_a_compra(self):
        corrida, criado = self._outra_requisicao_cria_o_registro_depois_da_conferencia()
        with corrida:
            r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        assert criado, "a corrida não aconteceu: o teste não exercitou o IntegrityError"
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        assert DATCompra.objects.count() == 1
        reg = self._registros().get()  # o da outra requisição; nenhum duplicado
        assert reg.pk == criado[0].pk
        assert (reg.aluno_qtde, reg.professor_qtde) == (40, 0)  # a soma desta compra entrou

    def test_registro_criado_no_meio_nao_vira_registro_criado_id_da_trilha(self):
        corrida, _ = self._outra_requisicao_cria_o_registro_depois_da_conferencia()
        with corrida:
            self.client.post(COMPRAS_URL, self._payload(), format="json")
        trilha = AuditLog.objects.get(model_name="DATCompra", action=AuditLog.Action.CREATE)
        assert trilha.details.get("registro_criado_id") is None


class GarantirRegistroOutroErroTests(_Base):
    def test_integrity_error_sem_registro_do_par_nao_e_engolido(self):
        """FC-07: só a corrida do mesmo par é absorvida; outro IntegrityError sobe."""
        from unittest.mock import patch

        from django.db import IntegrityError

        from apps.core.services.dat_codigos import garantir_registro

        compra = self._compra()
        with patch.object(DATRegistro.objects, "create", side_effect=IntegrityError("outra coisa")):
            with pytest.raises(IntegrityError):
                garantir_registro(compra, self.dat_user)


class TrilhaDaCompraTests(_Base):
    def test_criar_grava_auditlog_create_so_com_ids_e_numeros(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        compra_id = r.data["id"]
        registro = self._registros().get()
        log = AuditLog.objects.get(model_name="DATCompra", action=AuditLog.Action.CREATE)
        assert log.usuario_id == self.dat_user.id
        assert log.details == {
            "dat_compra_id": compra_id,
            "origem": "tela_compras",
            "municipio_id": self.municipio.id,
            "projeto_id": self.proj.id,
            "quantidade": 40,
            "tipo": "Aluno",
            "conta_para_codigos": True,
            "registro_criado_id": registro.id,
        }

    def test_segunda_compra_do_par_nao_leva_registro_criado_id(self):
        self.client.post(COMPRAS_URL, self._payload(), format="json")
        r = self.client.post(COMPRAS_URL, self._payload(data_compra="2026-04-01", quantidade=5), format="json")
        log = AuditLog.objects.get(
            model_name="DATCompra", action=AuditLog.Action.CREATE, details__dat_compra_id=r.data["id"]
        )
        assert "registro_criado_id" not in log.details
        assert log.details["quantidade"] == 5

    def test_a_consulta_da_spec_acha_o_create_do_registro_criado_pelo_post(self):
        """O POST grava só o log da compra (com `registro_criado_id`); a consulta da dat.spec une as três origens."""
        self.client.post(COMPRAS_URL, self._payload(), format="json")
        registro = self._registros().get()
        achados = AuditLog.objects.filter(action=AuditLog.Action.CREATE).filter(
            Q(model_name="DATRegistro", details__registro_id=registro.id)
            | Q(model_name="DATCompra", details__registro_criado_id=registro.id)
        )
        assert [log.model_name for log in achados] == ["DATCompra"]
        assert not AuditLog.objects.filter(model_name="DATRegistro").exists()  # nenhum segundo log

    def test_apagar_grava_auditlog_delete_com_ids_da_compra_apagada(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Professor", quantidade=12), format="json")
        compra_id = r.data["id"]
        self.client.force_authenticate(user=self.super_user)
        assert self.client.delete(f"{COMPRAS_URL}{compra_id}/").status_code == status.HTTP_204_NO_CONTENT
        log = AuditLog.objects.get(model_name="DATCompra", action=AuditLog.Action.DELETE)
        assert log.usuario_id == self.super_user.id
        assert log.details == {
            "dat_compra_id": compra_id,
            "origem": "tela_compras",
            "municipio_id": self.municipio.id,
            "projeto_id": self.proj.id,
            "quantidade": 12,
            "tipo": "Professor",
            "conta_para_codigos": True,
        }


class RegistroMarcadoNaoSeDigitaTests(_Base):
    def _registro_marcado(self):
        self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        self.client.post(
            COMPRAS_URL, self._payload(tipo="Professor", quantidade=15, data_compra="2026-04-01"), format="json"
        )
        return self._registros().get()

    def test_patch_com_aluno_999_continua_a_soma(self):
        reg = self._registro_marcado()
        r = self.client.patch(
            f"{REGISTROS_URL}{reg.id}/", {"aluno_qtde": 999, "professor_qtde": 888, "obs_formar": "ok"}, format="json"
        )
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.status_code} {r.data}"
        reg.refresh_from_db()
        assert (reg.aluno_qtde, reg.professor_qtde) == (40, 15)
        assert reg.obs_formar == "ok"  # o resto do registro segue editável

    def test_patch_em_registro_marcado_sem_professor_nao_exige_professor(self):
        """Coleção por professor: a exigência de professor_qtde não vale, o número vem da compra."""
        pg_prof = ProjetoGeral.objects.create(
            nome=f"PG prof {uuid.uuid4().hex[:6]}",
            usa_avaliar=False,
            tipo_calculo_codigos="por_professor",
            multiplicador_professor=Decimal("1.1"),
        )
        proj = ProjetoFactory(nome=f"Proj prof {uuid.uuid4().hex[:6]}", codigo="PR01", projeto_geral=pg_prof)
        self.client.post(COMPRAS_URL, self._payload(projeto=proj.id, tipo="Aluno", quantidade=30), format="json")
        reg = DATRegistro.objects.get(municipio=self.municipio, projeto=proj)
        assert reg.professor_qtde == 0
        r = self.client.patch(f"{REGISTROS_URL}{reg.id}/", {"obs_formar": "sem professor"}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.status_code} {r.data}"

    def test_a_marca_nao_se_edita_pela_api(self):
        reg = self._registro_marcado()
        self.client.patch(f"{REGISTROS_URL}{reg.id}/", {"numeros_da_compra": False}, format="json")
        reg.refresh_from_db()
        assert reg.numeros_da_compra is True

    def test_post_de_registro_nao_nasce_marcado(self):
        outro = ProjetoFactory(nome=f"Outro {uuid.uuid4().hex[:6]}", codigo="OU01", projeto_geral=self.pg)
        r = self.client.post(
            REGISTROS_URL,
            {
                "municipio": self.municipio.id,
                "projeto_geral": self.pg.id,
                "projeto": outro.id,
                "ano": 2026,
                "aluno_qtde": 12,
                "numeros_da_compra": True,
            },
            format="json",
        )
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.status_code} {r.data}"
        reg = DATRegistro.objects.get(pk=r.data["id"])
        assert (reg.numeros_da_compra, reg.aluno_qtde) == (False, 12)

    def test_registro_sem_marca_segue_editavel(self):
        livre = DATRegistro.objects.create(
            municipio=self.municipio,
            projeto_geral=self.pg,
            projeto=self.proj_irmao,
            ano=2026,
            aluno_qtde=5,
            created_by=self.dat_user,
        )
        r = self.client.patch(f"{REGISTROS_URL}{livre.id}/", {"aluno_qtde": 999}, format="json")
        assert r.status_code == status.HTTP_200_OK
        livre.refresh_from_db()
        assert livre.aluno_qtde == 999

    def test_detalhe_expoe_a_marca(self):
        reg = self._registro_marcado()
        r = self.client.get(f"{REGISTROS_URL}{reg.id}/")
        assert r.status_code == status.HTTP_200_OK
        assert r.data["numeros_da_compra"] is True

    def test_recompute_all_atualiza_so_os_marcados(self):
        from apps.core.services.dat_codigos import recompute_all

        marcado = self._registro_marcado()
        livre = DATRegistro.objects.create(
            municipio=self.municipio2,
            projeto_geral=self.pg,
            projeto=self.proj,
            ano=2026,
            aluno_qtde=7,
            professor_qtde=3,
            created_by=self.dat_user,
        )
        self._compra(municipio=self.municipio2, quantidade=500)  # compra gravada fora da API
        DATRegistro.objects.filter(pk=marcado.pk).update(aluno_qtde=0, professor_qtde=0)  # simula defasagem
        recompute_all()
        marcado.refresh_from_db()
        livre.refresh_from_db()
        assert (marcado.aluno_qtde, marcado.professor_qtde) == (40, 15)
        assert (livre.aluno_qtde, livre.professor_qtde) == (7, 3)


class TrilhaDoRegistroCriadoPelaEdicaoTests(_Base):
    def test_editar_a_compra_para_par_sem_registro_grava_auditlog_create_do_registro(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        compra_id = r.data["id"]
        antes = AuditLog.objects.filter(model_name="DATRegistro").count()
        r = self.client.patch(f"{COMPRAS_URL}{compra_id}/", {"ano_uso": 2027}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.data}"
        novo = self._registros(ano=2027).get()
        assert AuditLog.objects.filter(model_name="DATRegistro").count() == antes + 1
        log = AuditLog.objects.get(model_name="DATRegistro", action=AuditLog.Action.CREATE)
        assert log.usuario_id == self.dat_user.id
        assert log.details == {
            "registro_id": novo.id,
            "dat_compra_id": compra_id,
            "municipio_id": self.municipio.id,
            "projeto_id": self.proj.id,
            "ano": 2027,
            "origem": "tela_compras",
        }

    def test_editar_so_a_quantidade_de_compra_do_orm_cria_o_registro_e_grava_a_trilha(self):
        """A compra veio da carga (sem registro do par): qualquer edição pela tela cria o registro, mesmo só a quantidade."""
        compra = self._compra(quantidade=30)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"quantidade": 31}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.data}"
        reg = self._registros().get()
        assert (reg.numeros_da_compra, reg.aluno_qtde, reg.created_by_id) == (True, 31, self.dat_user.id)
        log = AuditLog.objects.get(model_name="DATRegistro", action=AuditLog.Action.CREATE)
        assert log.usuario_id == self.dat_user.id
        assert log.details == {
            "registro_id": reg.id,
            "dat_compra_id": compra.id,
            "municipio_id": self.municipio.id,
            "projeto_id": self.proj.id,
            "ano": 2026,
            "origem": "tela_compras",
        }

    def test_editar_a_compra_sem_criar_registro_nao_grava_trilha_de_registro(self):
        r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"quantidade": 41}, format="json")
        assert not AuditLog.objects.filter(model_name="DATRegistro").exists()


class ControleCriaORegistroPelaCompraTests(_Base):
    """A tela de Compras é do Controle: o pacote CONTROLE cria o registro pela compra (efeito do desenho,
    decisão registrada em dat.spec), embora a API de registros (`manage_admin_registries`) o negue."""

    def setUp(self):
        super().setUp()
        self.controle = UsuarioFactory(username=f"ctl_{uuid.uuid4().hex[:6]}", cpf=f"55{uuid.uuid4().int % 10**9:09d}")
        com_pacote_do_controle(self.controle)
        self.client.force_authenticate(user=self.controle)

    def test_usuario_do_controle_cria_compra_e_o_registro_marcado(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.status_code} {r.data}"
        reg = self._registros().get()
        assert (reg.numeros_da_compra, reg.aluno_qtde, reg.created_by_id) == (True, 40, self.controle.id)

    def test_o_mesmo_usuario_continua_sem_criar_registro_direto_pela_api_de_registros(self):
        r = self.client.post(
            REGISTROS_URL,
            {"municipio": self.municipio.id, "projeto_geral": self.pg.id, "projeto": self.proj.id, "ano": 2026},
            format="json",
        )
        assert r.status_code == status.HTTP_403_FORBIDDEN
        assert not self._registros().exists()


class MarcaContaParaCodigosTests(_Base):
    """FC-05 (Matheus, 18/12/2026): a marca "Conta para códigos" vem da tela da Nova Compra. Compra com a marca
    desligada (kit que não gera chave de inscrição na Formar) não entra no `nr_codigos`; sem a marca no payload,
    a compra nasce contando."""

    def test_post_sem_a_marca_grava_true_e_conta(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        assert DATCompra.objects.get(pk=r.data["id"]).conta_para_codigos is True
        assert self._registros().get().nr_codigos == 2  # ceil(40 / 20)

    def test_post_com_a_marca_desligada_grava_false_e_nao_entra_no_nr_codigos(self):
        r = self.client.post(
            COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40, conta_para_codigos=False), format="json"
        )
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        assert r.data["conta_para_codigos"] is False
        assert DATCompra.objects.get(pk=r.data["id"]).conta_para_codigos is False
        assert self._registros().get().nr_codigos == 0

    def test_so_a_compra_com_a_marca_ligada_entra_no_nr_codigos(self):
        self.client.post(
            COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40, conta_para_codigos=False), format="json"
        )
        self.client.post(
            COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40, data_compra="2026-04-01"), format="json"
        )
        assert self._registros().get().nr_codigos == 2  # só a segunda: ceil(40 / 20), e não 4

    def test_patch_da_marca_recalcula_o_nr_codigos(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        reg = self._registros().get()
        assert reg.nr_codigos == 2
        desligou = self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"conta_para_codigos": False}, format="json")
        assert desligou.status_code == status.HTTP_200_OK, f"recusou: {desligou.data}"
        reg.refresh_from_db()
        assert reg.nr_codigos == 0
        religou = self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"conta_para_codigos": True}, format="json")
        assert religou.status_code == status.HTTP_200_OK, f"recusou: {religou.data}"
        reg.refresh_from_db()
        assert reg.nr_codigos == 2

    def test_criar_com_a_marca_desligada_fica_na_trilha(self):
        r = self.client.post(COMPRAS_URL, self._payload(conta_para_codigos=False), format="json")
        log = AuditLog.objects.get(model_name="DATCompra", action=AuditLog.Action.CREATE)
        assert log.details["dat_compra_id"] == r.data["id"]
        assert log.details["conta_para_codigos"] is False

    def test_virar_a_marca_grava_de_para_na_trilha(self):
        r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"conta_para_codigos": False}, format="json")
        self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"conta_para_codigos": True}, format="json")
        trocas = AuditLog.objects.filter(
            model_name="DATCompra", action=AuditLog.Action.UPDATE, details__campo="conta_para_codigos"
        ).order_by("id")
        assert [(t.details["de"], t.details["para"]) for t in trocas] == [(True, False), (False, True)]
        assert all(t.usuario_id == self.dat_user.id and t.details["dat_compra_id"] == r.data["id"] for t in trocas)

    def test_editar_sem_virar_a_marca_nao_grava_troca(self):
        r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"quantidade": 7}, format="json")
        assert not AuditLog.objects.filter(model_name="DATCompra", action=AuditLog.Action.UPDATE).exists()

    def test_a_lista_devolve_a_marca_que_o_modal_de_edicao_usa(self):
        self.client.post(COMPRAS_URL, self._payload(conta_para_codigos=False), format="json")
        r = self.client.get(COMPRAS_URL)
        assert r.status_code == status.HTTP_200_OK
        itens = r.data["results"] if isinstance(r.data, dict) else r.data
        assert [item["conta_para_codigos"] for item in itens] == [False]


class BordasDaCompraTests(_Base):
    def test_compra_desativada_nao_entra_na_soma_nem_cria_registro(self):
        r = self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        r2 = self.client.post(
            COMPRAS_URL,
            self._payload(tipo="Aluno", quantidade=20, data_compra="2026-04-01", ativo=False),
            format="json",
        )
        assert r2.status_code == status.HTTP_201_CREATED, f"recusou: {r2.data}"
        reg = self._registros().get()
        assert reg.aluno_qtde == 40  # a desativada não soma
        self.client.patch(f"{COMPRAS_URL}{r2.data['id']}/", {"ativo": True}, format="json")
        reg.refresh_from_db()
        assert reg.aluno_qtde == 60
        self.client.patch(f"{COMPRAS_URL}{r.data['id']}/", {"ativo": False}, format="json")
        reg.refresh_from_db()
        assert reg.aluno_qtde == 20

    def test_compra_desativada_em_par_sem_registro_nao_cria_registro(self):
        r = self.client.post(COMPRAS_URL, self._payload(ativo=False), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        assert not self._registros().exists()
        log = AuditLog.objects.get(model_name="DATCompra", action=AuditLog.Action.CREATE)
        assert "registro_criado_id" not in log.details

    def test_editar_compra_desativada_nao_cria_registro(self):
        compra = self._compra(ativo=False)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"quantidade": 11}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.data}"
        assert not self._registros().exists()

    def test_ano_de_uso_vazio_cria_registro_sem_ano_e_a_segunda_compra_o_reaproveita(self):
        r = self.client.post(COMPRAS_URL, self._payload(ano_uso=None, quantidade=40), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        reg = self._registros().get()
        assert (reg.ano, reg.numeros_da_compra, reg.aluno_qtde) == (None, True, 40)
        self.client.post(
            COMPRAS_URL, self._payload(ano_uso=None, quantidade=10, data_compra="2026-04-01"), format="json"
        )
        reg = self._registros().get()  # o mesmo, não um segundo
        assert reg.aluno_qtde == 50
        outro_ano = self.client.post(COMPRAS_URL, self._payload(ano_uso=2026, quantidade=7), format="json")
        assert outro_ano.status_code == status.HTTP_201_CREATED
        assert self._registros(ano=2026).get().aluno_qtde == 7  # compra com ano não cai no balde sem ano

    def test_quantidade_zero_cria_registro_zerado(self):
        r = self.client.post(COMPRAS_URL, self._payload(quantidade=0), format="json")
        assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
        reg = self._registros().get()
        assert (reg.numeros_da_compra, reg.aluno_qtde, reg.professor_qtde, reg.nr_codigos) == (True, 0, 0, 0)

    def test_compra_antiga_sem_lado_cria_registro_zerado_ao_ser_editada(self):
        compra = self._compra(tipo=None, quantidade=30)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"quantidade": 31}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.data}"
        reg = self._registros().get()
        assert (reg.numeros_da_compra, reg.aluno_qtde, reg.professor_qtde) == (True, 0, 0)

    def test_trocar_o_ano_de_registro_marcado_recalcula_pelo_ano_novo(self):
        """O gancho do `save()`: sem ele o registro de 2027 ficaria com as quantidades de 2026."""
        self.client.post(COMPRAS_URL, self._payload(tipo="Aluno", quantidade=40), format="json")
        reg = self._registros().get()
        r = self.client.patch(f"{REGISTROS_URL}{reg.id}/", {"ano": 2027}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.data}"
        reg.refresh_from_db()
        assert (reg.ano, reg.aluno_qtde, reg.professor_qtde) == (2027, 0, 0)

    def test_data_impossivel_na_sugestao_retorna_400(self):
        r = self.client.get(
            SUGESTAO_URL,
            {"municipio": self.municipio.id, "projeto": self.proj.id, "ano_uso": 2026, "data_compra": "2026-02-30"},
        )
        assert r.status_code == status.HTTP_400_BAD_REQUEST


def test_garantir_registro_ignora_compra_desativada():
    from apps.core.services.dat_codigos import garantir_registro

    class _Compra:  # só o que a função lê
        ativo = False

    assert garantir_registro(_Compra(), None) is None  # type: ignore[arg-type]


@pytest.mark.migrations
def test_migracao_0148_so_schema_com_db_default():
    """Só AddField com `db_default`: a versão anterior do código segue gravando durante a troca."""
    migracao = importlib.import_module("apps.core.migrations.0148_datregistro_numeros_da_compra").Migration
    ops = migracao.operations

    assert not any(isinstance(op, RunPython) for op in ops)
    assert all(isinstance(op, AddField) for op in ops)
    por_nome = {op.name: op.field for op in ops}
    assert sorted(por_nome) == ["numeros_da_compra"]
    assert por_nome["numeros_da_compra"].default is False
    assert por_nome["numeros_da_compra"].db_default is False
    assert DATRegistro._meta.get_field("numeros_da_compra").db_default is False
    assert DATRegistro._meta.get_field("numeros_da_compra").db_default is not models.NOT_PROVIDED


@pytest.mark.django_db
def test_insert_sem_a_coluna_numeros_da_compra_nasce_falso_pelo_default_do_banco():
    """Deploy: a migration roda antes da troca do container; o código antigo não conhece a coluna.

    O INSERT dele (sem `numeros_da_compra`) precisa passar pelo DEFAULT do banco (`db_default`), senão falha
    com NOT NULL ao criar `DATRegistro` (tela, carga e `split_dat_registros`) durante o deploy ou num rollback.
    """
    autor = UsuarioFactory(username=f"autor_{uuid.uuid4().hex[:6]}", cpf=f"66{uuid.uuid4().int % 10**9:09d}")
    pg = ProjetoGeral.objects.create(nome=f"PG db_default {uuid.uuid4().hex[:6]}", usa_avaliar=False)
    projeto = ProjetoFactory(nome=f"Proj db_default {uuid.uuid4().hex[:6]}", codigo="DB01", projeto_geral=pg)
    base = DATRegistro.objects.create(
        municipio=MunicipioFactory(nome=f"Mun db_default {uuid.uuid4().hex[:6]}", uf="CE"),
        projeto_geral=pg,
        projeto=projeto,
        ano=2026,
        created_by=autor,
    )
    with connection.cursor() as cursor:
        colunas = [
            c.name
            for c in connection.introspection.get_table_description(cursor, DATRegistro._meta.db_table)
            if c.name not in {"id", "numeros_da_compra", "external_hash", "ano"}
        ]
        lista = ", ".join(connection.ops.quote_name(c) for c in colunas)
        tabela = connection.ops.quote_name(DATRegistro._meta.db_table)
        cursor.execute(
            f"INSERT INTO {tabela} ({lista}, ano) SELECT {lista}, 2099 FROM {tabela} WHERE id = %s RETURNING id",  # noqa: S608  # nosec B608 (nomes da introspecção; valor parametrizado)
            [base.pk],
        )
        linha = cursor.fetchone()
    assert linha is not None
    assert DATRegistro.objects.get(pk=linha[0]).numeros_da_compra is False
