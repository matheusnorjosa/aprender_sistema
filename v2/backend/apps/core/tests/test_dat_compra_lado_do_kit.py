"""DEF-02 (1ª entrega): o lado do kit (Aluno ou Professor) na compra lançada pela API.

Sem o lado, a compra conta 0 códigos (`codigos_da_compra`). O servidor recusa compra NOVA
sem lado e não deixa apagar o lado de uma que já tem; compra antiga sem lado continua
editável nos outros campos (mesmo critério da tela, P#32).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import uuid
from decimal import Decimal

from rest_framework import status

from apps.core.models import AuditLog, DATCompra, DATRegistro, ProjetoGeral
from apps.core.tests.factories import ProjetoFactory
from apps.core.tests.test_dat_module import DATModuleAPITestCase

COMPRAS_URL = "/api/dat/compras-materiais/"


def _errs(response):
    """A API embrulha a validação em {code, detail, errors: {...}}."""
    data = response.data
    if isinstance(data, dict) and isinstance(data.get("errors"), dict):
        return data["errors"]
    return data


class DATCompraLadoDoKitTests(DATModuleAPITestCase):
    def _payload(self, **overrides):
        base = {
            "municipio": self.municipio.id,
            "projeto": self.projeto.id,
            "descricao_produto": "Kit Pedagógico",
            "quantidade": 10,
            "valor_unitario": "5.00",
            "ano_uso": 2026,
            "data_compra": "2026-03-10",
        }
        base.update(overrides)
        return base

    def _compra(self, tipo):
        return DATCompra.objects.create(
            municipio=self.municipio,
            projeto=self.projeto,
            descricao_produto="Kit da carga",
            tipo=tipo,
            quantidade=10,
            ano_uso=2026,
            created_by=self.dat_user,
        )

    def test_post_sem_lado_retorna_400(self):
        self.client.force_authenticate(user=self.dat_user)
        r = self.client.post(COMPRAS_URL, self._payload(), format="json")
        assert r.status_code == status.HTTP_400_BAD_REQUEST, f"aceito com {r.status_code}"
        assert "tipo" in _errs(r)

    def test_post_com_lado_vazio_retorna_400(self):
        self.client.force_authenticate(user=self.dat_user)
        r = self.client.post(COMPRAS_URL, self._payload(tipo=""), format="json")
        assert r.status_code == status.HTTP_400_BAD_REQUEST, f"aceito com {r.status_code}"
        assert "tipo" in _errs(r)

    def test_patch_nao_apaga_o_lado(self):
        compra = self._compra("Aluno")
        self.client.force_authenticate(user=self.dat_user)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"tipo": None}, format="json")
        assert r.status_code == status.HTTP_400_BAD_REQUEST, f"aceito com {r.status_code}"
        assert "tipo" in _errs(r)
        compra.refresh_from_db()
        assert compra.tipo == "Aluno"

    def test_patch_de_compra_antiga_sem_lado_continua_passando(self):
        compra = self._compra(None)
        self.client.force_authenticate(user=self.dat_user)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"quantidade": 20}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.status_code} {r.data}"
        compra.refresh_from_db()
        assert compra.quantidade == 20

    def test_lado_enviado_pela_api_conta_codigos(self):
        """Professor numa coleção por professor: ceil(20 × 1,1) = 22. Aluno por aluno: ceil(40 / 20) = 2.

        O recálculo só atualiza registro que já existe, do mesmo ano de uso da compra.
        """
        uid = uuid.uuid4().hex[:6]
        casos = [
            ("por_professor", "Professor", 20, 22),
            ("por_aluno", "Aluno", 40, 2),
        ]
        self.client.force_authenticate(user=self.dat_user)
        for regra, lado, quantidade, esperado in casos:
            with self.subTest(regra=regra):
                pg = ProjetoGeral.objects.create(
                    nome=f"PG {regra} {uid}",
                    usa_avaliar=False,
                    tipo_calculo_codigos=regra,
                    divisor_aluno=20,
                    multiplicador_professor=Decimal("1.1"),
                )
                projeto = ProjetoFactory(
                    nome=f"Proj {regra} {uid}", codigo=f"{regra[4:7]}{uid[:4]}", fluxo="NAO_SUPER", projeto_geral=pg
                )
                registro = DATRegistro.objects.create(
                    municipio=self.municipio, projeto_geral=pg, projeto=projeto, ano=2026, created_by=self.dat_user
                )
                r = self.client.post(
                    COMPRAS_URL,
                    self._payload(projeto=projeto.id, tipo=lado, quantidade=quantidade),
                    format="json",
                )
                assert r.status_code == status.HTTP_201_CREATED, f"recusou: {r.data}"
                registro.refresh_from_db()
                assert registro.nr_codigos == esperado

    def test_troca_do_lado_pela_tela_grava_auditlog(self):
        """Trocar o lado muda o nr_codigos do par: fica no AuditLog quem trocou, de e para."""
        compra = self._compra("Aluno")
        self.client.force_authenticate(user=self.dat_user)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"tipo": "Professor"}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.status_code} {r.data}"
        logs = list(AuditLog.objects.filter(model_name="DATCompra", action=AuditLog.Action.UPDATE))
        assert [(log.usuario_id, log.details) for log in logs] == [
            (
                self.dat_user.pk,
                {
                    "dat_compra_id": compra.id,
                    "origem": "tela_compras",
                    "ano_uso": 2026,
                    "campo": "tipo",
                    "de": "Aluno",
                    "para": "Professor",
                },
            )
        ]

    def test_edicao_sem_trocar_o_lado_nao_grava_auditlog(self):
        compra = self._compra("Aluno")
        self.client.force_authenticate(user=self.dat_user)
        r = self.client.patch(f"{COMPRAS_URL}{compra.id}/", {"tipo": "Aluno", "quantidade": 20}, format="json")
        assert r.status_code == status.HTTP_200_OK, f"recusou: {r.status_code} {r.data}"
        assert not AuditLog.objects.filter(model_name="DATCompra").exists()
