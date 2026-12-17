"""
Testes para edição e exclusão de solicitações.

Edição (PATCH /api/solicitacoes/{id}/):
1. Owner pode editar sua própria solicitação
2. Usuário privilegiado (Superintendência/DAT) pode editar qualquer solicitação
3. Usuário comum NÃO pode editar solicitação de outro usuário
4. NÃO pode editar solicitação publicada no GCal (gcal_status=PUBLISHED)
5. NÃO pode editar solicitação reprovada (status=reprovado)
6. Edição gera AuditLog com campos alterados

Exclusão (DELETE /api/solicitacoes/{id}/):
Regras por fluxo do projeto:
- SUPER: Pode excluir apenas se status=pendente E não publicado no GCal
- NAO_SUPER: Pode excluir se não publicado no GCal (independente do status)

Testes:
1. Owner pode excluir sua solicitação SUPER pendente
2. Usuário privilegiado pode excluir qualquer solicitação (dentro das regras)
3. Usuário comum NÃO pode excluir solicitação de outro
4. NÃO pode excluir solicitação publicada no GCal sem poder tirá-la do Google
5. NÃO pode excluir solicitação SUPER aprovada ou reprovada
6. PODE excluir solicitação NAO_SUPER aprovada ou reprovada
7. Exclusão gera AuditLog antes de deletar
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Participation, Solicitacao
from apps.core.tests.factories import (
    GerenciaFactory,
    GroupFactory,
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


# ============================================================================
# FIXTURES
# ============================================================================


@pytest.fixture
def grupo_superintendencia():
    """Grupo Superintendência para testes."""
    group = GroupFactory(name="Superintendência")
    return group


@pytest.fixture
def grupo_dat():
    """Grupo DAT para testes."""
    group = GroupFactory(name="DAT")
    return group


@pytest.fixture
def gerencia():
    """Gerência dos projetos: PR 9 só aceita dono e formadores com papel na gerência do projeto."""
    return GerenciaFactory()


@pytest.fixture
def usuario_owner(gerencia):
    """Usuário dono da solicitação (Coordenador da gerência dos projetos)."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"owner_{uuid4().hex[:8]}",
        email=f"owner_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        is_active=True,
    )
    com_papel(user, "COORDENADOR", gerencia)
    return user


@pytest.fixture
def usuario_outro():
    """Outro usuário comum (não é owner nem privilegiado)."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"outro_{uuid4().hex[:8]}",
        email=f"outro_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        is_active=True,
    )
    com_papel(user, "COORDENADOR")
    return user


@pytest.fixture
def usuario_superintendencia(grupo_superintendencia):
    """Issue #1222 (Epic 1): para preservar tests legacy de 'privileged'
    edit/delete, fixture adiciona grupo Gerente que tem
    `edit_solicitation_as_owner_or_privileged` no seed realinhado."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"super_{uuid4().hex[:8]}",
        email=f"super_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        is_active=True,
    )
    user.groups.add(grupo_superintendencia)
    com_papel(user, "GERENTE")
    com_pacote_do_controle(user)  # PR 11: aprova pelo vínculo no Controle (o par de grupos não aprova)
    return user


@pytest.fixture
def usuario_dat(grupo_dat):
    """Issue #1222 (Epic 1): fixture adiciona grupo Gerente para preservar
    tests legacy de 'privileged' edit/delete."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"dat_{uuid4().hex[:8]}",
        email=f"dat_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        is_active=True,
    )
    user.groups.add(grupo_dat)
    com_pacote_do_dat(user)
    com_papel(user, "GERENTE")
    return user


@pytest.fixture
def municipio():
    """Município para testes."""
    return MunicipioFactory(
        nome=f"Município {uuid4().hex[:8]}",
        uf="CE",
    )


@pytest.fixture
def projeto(gerencia):
    """Projeto para testes (SUPER para evitar auto-aprovação)."""
    return ProjetoFactory(
        nome=f"Projeto {uuid4().hex[:8]}",
        fluxo="SUPER",
        gerencia=gerencia,
    )


@pytest.fixture
def projeto_nao_super(gerencia):
    """Projeto NAO_SUPER para testes (auto-aprovação)."""
    return ProjetoFactory(
        nome=f"Projeto NAO_SUPER {uuid4().hex[:8]}",
        fluxo="NAO_SUPER",
        gerencia=gerencia,
    )


@pytest.fixture
def tipo_evento():
    """Tipo de evento para testes."""
    return TipoEventoFactory(
        nome=f"Tipo {uuid4().hex[:8]}",
    )


@pytest.fixture
def solicitacao_editavel(usuario_owner, municipio, projeto, tipo_evento):
    """Solicitação editável (pendente ou aprovada, não publicada)."""
    return SolicitacaoFactory(
        usuario=usuario_owner,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.now() + timedelta(days=7),
        fim=timezone.now() + timedelta(days=7, hours=2),
        status="pendente",
        gcal_status="NONE",
        local="Local Original",
        observacoes="Observações originais",
    )


@pytest.fixture
def solicitacao_publicada(usuario_owner, municipio, projeto, tipo_evento):
    """Solicitação já publicada no GCal (não editável)."""
    return SolicitacaoFactory(
        usuario=usuario_owner,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.now() + timedelta(days=14),
        fim=timezone.now() + timedelta(days=14, hours=2),
        status="aprovado",
        gcal_status="PUBLISHED",
        external_event_id="gcal_event_123",
        local="Local Publicado",
    )


@pytest.fixture
def solicitacao_reprovada(usuario_owner, municipio, projeto, tipo_evento):
    """Solicitação reprovada (não editável)."""
    return SolicitacaoFactory(
        usuario=usuario_owner,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.now() + timedelta(days=21),
        fim=timezone.now() + timedelta(days=21, hours=2),
        status="reprovado",
        gcal_status="NONE",
        local="Local Reprovado",
    )


@pytest.fixture
def api_client():
    """Cliente API para testes."""
    return APIClient()


# ============================================================================
# TESTES DE PERMISSÃO
# ============================================================================


class TestSolicitacaoEditPermissions:
    """Testes de permissão para edição de solicitações."""

    def test_owner_can_edit_own_solicitacao(self, api_client, usuario_owner, solicitacao_editavel):
        """Owner pode editar sua própria solicitação."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Novo Local"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Novo Local"

    def test_superintendencia_can_edit_any_solicitacao(
        self, api_client, usuario_superintendencia, solicitacao_editavel
    ):
        """Superintendência pode editar qualquer solicitação."""
        api_client.force_authenticate(user=usuario_superintendencia)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Local editado por Super"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Local editado por Super"

    def test_dat_can_edit_any_solicitacao(self, api_client, usuario_dat, solicitacao_editavel):
        """DAT pode editar qualquer solicitação."""
        api_client.force_authenticate(user=usuario_dat)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Local editado por DAT"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Local editado por DAT"

    def test_other_user_cannot_edit_solicitacao(self, api_client, usuario_outro, solicitacao_editavel):
        """Usuário comum NÃO pode editar solicitação de outro usuário.

        Nota: O sistema retorna 404 (Not Found) porque o get_queryset filtra
        para mostrar apenas solicitações do próprio usuário. Isso é seguro
        pois não vaza informação sobre existência de solicitações.
        """
        api_client.force_authenticate(user=usuario_outro)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Tentativa de edição"},
            format="json",
        )

        # 404 porque get_queryset filtra por usuário (não privilegiado não vê)
        assert response.status_code == status.HTTP_404_NOT_FOUND
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Local Original"

    def test_unauthenticated_cannot_edit(self, api_client, solicitacao_editavel):
        """Usuário não autenticado não pode editar."""
        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Tentativa anônima"},
            format="json",
        )

        # DRF retorna 403 para não autenticados (configuração padrão)
        assert response.status_code == status.HTTP_403_FORBIDDEN


# ============================================================================
# TESTES DE REGRAS DE NEGÓCIO
# ============================================================================


class TestSolicitacaoEditBusinessRules:
    """Testes de regras de negócio para edição."""

    def test_cannot_edit_published_solicitacao(self, api_client, usuario_owner, solicitacao_publicada):
        """NÃO pode editar solicitação já publicada no GCal."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_publicada.id}/",
            {"local": "Tentativa de edição"},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        # D25: quem pediu não cancela o evento; o caminho é quem publica tirar só do Google (14/12: o Apoio só
        # publica no Fluir e na Gestão Escolar).
        assert (
            "peça a quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação) "
            "que tire o evento só do Google" in str(response.data)
        )
        assert "Cancele o evento" not in str(response.data)
        solicitacao_publicada.refresh_from_db()
        assert solicitacao_publicada.local == "Local Publicado"

    def test_cannot_edit_rejected_solicitacao(self, api_client, usuario_superintendencia, solicitacao_reprovada):
        """NÃO pode editar solicitação reprovada.

        Nota: Usamos usuário da Superintendência porque usuários comuns
        não veem solicitações de outros (get_queryset filtra).
        """
        api_client.force_authenticate(user=usuario_superintendencia)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_reprovada.id}/",
            {"local": "Tentativa de edição"},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "reprovada" in str(response.data)
        solicitacao_reprovada.refresh_from_db()
        assert solicitacao_reprovada.local == "Local Reprovado"

    def test_can_edit_approved_not_published_solicitacao(self, api_client, usuario_owner, solicitacao_editavel):
        """Pode editar solicitação aprovada mas ainda não publicada."""
        # Aprovar a solicitação
        solicitacao_editavel.status = "aprovado"
        solicitacao_editavel.save()

        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Editado após aprovação"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Editado após aprovação"


# ============================================================================
# TESTES DE AUDIT LOG
# ============================================================================


class TestSolicitacaoEditAuditLog:
    """Testes de audit log para edições."""

    def test_edit_creates_audit_log(self, api_client, usuario_owner, solicitacao_editavel):
        """Edição cria registro no AuditLog com campos alterados (action UPDATE).

        O AuditLog é criado no perform_update() do ViewSet quando há campos
        alterados, com details.changed_fields (old/new), ip_address e user_agent.
        """
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {
                "local": "Novo Local para Audit",
                "observacoes": "Novas observações para Audit",
            },
            format="json",
            REMOTE_ADDR="203.0.113.7",
            HTTP_USER_AGENT="pytest-edit-agent",
        )

        assert response.status_code == status.HTTP_200_OK

        # Verificar que o campo foi atualizado
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Novo Local para Audit"

        # AuditLog de UPDATE escopado por esta solicitação (rollback por teste
        # garante isolamento, então esperamos exatamente 1).
        logs = AuditLog.objects.filter(
            action="UPDATE",
            model_name="Solicitacao",
            details__solicitacao_id=solicitacao_editavel.id,
        )
        assert logs.count() == 1, "Deveria haver exatamente 1 AuditLog de UPDATE"

        log = logs.first()
        assert log is not None
        assert log.action == "UPDATE"
        assert log.usuario == usuario_owner
        assert log.details["solicitacao_id"] == solicitacao_editavel.id
        assert log.details["ip_address"] == "203.0.113.7"
        assert log.details["user_agent"] == "pytest-edit-agent"
        assert "local" in log.details["changed_fields"]
        assert "observacoes" in log.details["changed_fields"]
        assert log.details["changed_fields"]["local"] == {
            "old": "Local Original",
            "new": "Novo Local para Audit",
        }

    def test_no_audit_log_when_no_changes(self, api_client, usuario_owner, solicitacao_editavel):
        """Não cria AuditLog quando não há mudanças."""
        api_client.force_authenticate(user=usuario_owner)

        # Limpar logs anteriores
        AuditLog.objects.filter(model_name="Solicitacao").delete()

        # Enviar mesmos valores
        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {
                "local": "Local Original",  # Mesmo valor
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        # Não deve criar log
        logs = AuditLog.objects.filter(
            action="UPDATE",
            model_name="Solicitacao",
        )
        assert logs.count() == 0


# ============================================================================
# TESTES DE CAMPOS
# ============================================================================


class TestSolicitacaoEditFields:
    """Testes de edição de campos específicos."""

    def test_can_edit_local(self, api_client, usuario_owner, solicitacao_editavel):
        """Pode editar campo local."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"local": "Novo Endereço"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.local == "Novo Endereço"

    def test_can_edit_observacoes(self, api_client, usuario_owner, solicitacao_editavel):
        """Pode editar campo observações."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"observacoes": "Novas observações detalhadas"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.observacoes == "Novas observações detalhadas"

    def test_can_edit_is_online(self, api_client, usuario_owner, solicitacao_editavel):
        """Pode editar campo is_online."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"is_online": True},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.is_online is True

    def test_cannot_edit_status(self, api_client, usuario_owner, solicitacao_editavel):
        """NÃO pode editar status diretamente (deve usar approve/reject).

        O status é read_only no serializer, então a tentativa de alteração
        via PATCH será silenciosamente ignorada.
        """
        api_client.force_authenticate(user=usuario_owner)

        # Verificar status inicial
        solicitacao_editavel.refresh_from_db()
        initial_status = solicitacao_editavel.status

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"status": "reprovado", "local": "Local alterado"},  # status deve ser ignorado
            format="json",
        )

        # Status é read_only, então será ignorado (não erro)
        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        # Status NÃO deve ter mudado
        assert solicitacao_editavel.status == initial_status
        # Local deve ter mudado
        assert solicitacao_editavel.local == "Local alterado"

    def test_cannot_edit_gcal_fields(self, api_client, usuario_owner, solicitacao_editavel):
        """NÃO pode editar campos GCal (são read_only)."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {
                "external_event_id": "fake_id",
                "meet_link": "https://fake.meet.link",
                "gcal_status": "PUBLISHED",
            },
            format="json",
        )

        # Campos são read_only, então serão ignorados
        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.external_event_id is None
        assert solicitacao_editavel.meet_link is None
        assert solicitacao_editavel.gcal_status == "NONE"


# ============================================================================
# TESTES DE EDIÇÃO DE FORMADORES
# ============================================================================


@pytest.fixture
def formador_1(gerencia):
    """Formador 1 para testes."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"formador1_{uuid4().hex[:8]}",
        email=f"formador1_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        first_name="Formador",
        last_name="Um",
        is_active=True,
    )
    com_papel(user, "FORMADOR", gerencia)
    return user


@pytest.fixture
def formador_2(gerencia):
    """Formador 2 para testes."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"formador2_{uuid4().hex[:8]}",
        email=f"formador2_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        first_name="Formador",
        last_name="Dois",
        is_active=True,
    )
    com_papel(user, "FORMADOR", gerencia)
    return user


@pytest.fixture
def formador_3(gerencia):
    """Formador 3 para testes."""
    cpf = str(uuid4().int % 10**11).zfill(11)
    user = UsuarioFactory(
        username=f"formador3_{uuid4().hex[:8]}",
        email=f"formador3_{uuid4().hex[:8]}@test.com",
        password="testpass123",
        cpf=cpf,
        first_name="Formador",
        last_name="Tres",
        is_active=True,
    )
    com_papel(user, "FORMADOR", gerencia)
    return user


@pytest.fixture
def solicitacao_com_formador(usuario_owner, municipio, projeto, tipo_evento, formador_1):
    """Solicitação com um formador já associado."""
    sol = SolicitacaoFactory(
        usuario=usuario_owner,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo_evento,
        inicio=timezone.now() + timedelta(days=7),
        fim=timezone.now() + timedelta(days=7, hours=2),
        status="pendente",
        gcal_status="NONE",
    )
    # Adicionar formador_1 como participante
    Participation.objects.create(
        solicitacao=sol,
        usuario=formador_1,
        role="FORMADOR",
    )
    return sol


class TestSolicitacaoEditFormadores:
    """Testes de edição de formadores em solicitações."""

    def test_add_formador_to_solicitacao(self, api_client, usuario_owner, solicitacao_editavel, formador_1):
        """Pode adicionar formador a uma solicitação."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {
                # 05/10/2026: com formador avaliável a pergunta de avaliar passa a valer e é obrigatória.
                "pretende_avaliar_formador": False,
                "extra_participants": {
                    "formador_ids": [formador_1.id],
                },
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        # Verificar que o formador foi adicionado
        participations = Participation.objects.filter(solicitacao=solicitacao_editavel, role="FORMADOR")
        assert participations.count() == 1
        assert participations.first().usuario == formador_1

    def test_replace_formador_in_solicitacao(
        self, api_client, usuario_owner, solicitacao_com_formador, formador_1, formador_2
    ):
        """Pode substituir formador existente por outro."""
        api_client.force_authenticate(user=usuario_owner)

        # Verificar estado inicial
        assert Participation.objects.filter(
            solicitacao=solicitacao_com_formador, usuario=formador_1, role="FORMADOR"
        ).exists()

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_com_formador.id}/",
            {
                "extra_participants": {
                    "formador_ids": [formador_2.id],  # Substitui formador_1 por formador_2
                }
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        # Verificar que formador_1 foi removido
        assert not Participation.objects.filter(
            solicitacao=solicitacao_com_formador, usuario=formador_1, role="FORMADOR"
        ).exists()

        # Verificar que formador_2 foi adicionado
        assert Participation.objects.filter(
            solicitacao=solicitacao_com_formador, usuario=formador_2, role="FORMADOR"
        ).exists()

    def test_add_multiple_formadores(
        self, api_client, usuario_owner, solicitacao_editavel, formador_1, formador_2, formador_3
    ):
        """Pode adicionar múltiplos formadores."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {
                # 05/10/2026: com formador avaliável a pergunta de avaliar passa a valer e é obrigatória.
                "pretende_avaliar_formador": False,
                "extra_participants": {
                    "formador_ids": [formador_1.id, formador_2.id, formador_3.id],
                },
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        participations = Participation.objects.filter(solicitacao=solicitacao_editavel, role="FORMADOR")
        assert participations.count() == 3

    def test_remove_formador_by_not_including(
        self, api_client, usuario_owner, solicitacao_com_formador, formador_1, formador_2
    ):
        """Remove formador ao não incluí-lo na nova lista."""
        api_client.force_authenticate(user=usuario_owner)

        # Adicionar formador_2 também
        Participation.objects.create(
            solicitacao=solicitacao_com_formador,
            usuario=formador_2,
            role="FORMADOR",
        )

        # Enviar apenas formador_2 (remove formador_1)
        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_com_formador.id}/",
            {
                "extra_participants": {
                    "formador_ids": [formador_2.id],
                }
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        # formador_1 removido
        assert not Participation.objects.filter(
            solicitacao=solicitacao_com_formador, usuario=formador_1, role="FORMADOR"
        ).exists()

        # formador_2 mantido
        assert Participation.objects.filter(
            solicitacao=solicitacao_com_formador, usuario=formador_2, role="FORMADOR"
        ).exists()

    def test_formadores_change_logged_in_audit(
        self, api_client, usuario_owner, solicitacao_com_formador, formador_1, formador_2
    ):
        """Alteração de formadores é registrada no AuditLog."""
        api_client.force_authenticate(user=usuario_owner)

        # Contar logs antes
        logs_before = AuditLog.objects.filter(model_name="Solicitacao", action="UPDATE").count()

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_com_formador.id}/",
            {
                "extra_participants": {
                    "formador_ids": [formador_2.id],
                }
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        # Verificar que um novo log foi criado
        logs_after = AuditLog.objects.filter(model_name="Solicitacao", action="UPDATE").count()
        assert logs_after == logs_before + 1

        # Verificar conteúdo do log
        latest_log = AuditLog.objects.filter(model_name="Solicitacao", action="UPDATE").latest("created_at")
        assert "formador_ids" in latest_log.details.get("changed_fields", {})

    def test_empty_formador_list_removes_all(self, api_client, usuario_owner, solicitacao_com_formador, formador_1):
        """Lista vazia de formadores remove todos."""
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_com_formador.id}/",
            {
                "extra_participants": {
                    "formador_ids": [],
                }
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK

        # Todos os formadores removidos
        assert not Participation.objects.filter(solicitacao=solicitacao_com_formador, role="FORMADOR").exists()


# ============================================================================
# TESTES DE EXCLUSÃO DE SOLICITAÇÕES
# ============================================================================


class TestSolicitacaoDelete:
    """
    Testes de exclusão de solicitações (DELETE /api/solicitacoes/{id}/).

    Regras por fluxo:
    - SUPER: Pode excluir apenas se status=pendente E não publicado no GCal
    - NAO_SUPER: Pode excluir se não publicado no GCal (independente do status)
    """

    def test_owner_can_delete_own_solicitacao_super_pendente(self, api_client, usuario_owner, solicitacao_editavel):
        """Owner pode excluir sua solicitação SUPER enquanto pendente."""
        api_client.force_authenticate(user=usuario_owner)
        sol_id = solicitacao_editavel.id

        # Confirmar que é SUPER e pendente
        assert solicitacao_editavel.projeto.fluxo == "SUPER"
        assert solicitacao_editavel.status == "pendente"

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not Solicitacao.objects.filter(id=sol_id).exists()

    def test_superintendencia_can_delete_any_solicitacao(
        self, api_client, usuario_superintendencia, solicitacao_editavel
    ):
        """Superintendência pode excluir qualquer solicitação pendente."""
        api_client.force_authenticate(user=usuario_superintendencia)
        sol_id = solicitacao_editavel.id

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not Solicitacao.objects.filter(id=sol_id).exists()

    def test_dat_can_delete_any_solicitacao(self, api_client, usuario_dat, solicitacao_editavel):
        """DAT pode excluir qualquer solicitação pendente."""
        api_client.force_authenticate(user=usuario_dat)
        sol_id = solicitacao_editavel.id

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not Solicitacao.objects.filter(id=sol_id).exists()

    def test_other_user_cannot_delete_solicitacao(self, api_client, usuario_outro, solicitacao_editavel):
        """Usuário comum NÃO pode excluir solicitação de outro usuário."""
        api_client.force_authenticate(user=usuario_outro)
        sol_id = solicitacao_editavel.id

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        # 404 porque get_queryset filtra por usuário (não privilegiado não vê)
        assert response.status_code == status.HTTP_404_NOT_FOUND
        # Solicitação ainda existe
        assert Solicitacao.objects.filter(id=sol_id).exists()

    def test_cannot_delete_published_solicitacao(
        self, api_client, usuario_owner, solicitacao_publicada, projeto_nao_super
    ):
        """Quem não pode tirar do Google (dono Coordenador, sem `can_publish_solicitacao`) não exclui o
        evento publicado. Quem pode exclui dos dois lados: `test_excluir_sai_do_google.py`.

        NAO_SUPER: a SUPER aprovada já para antes, na regra do fluxo SUPER."""
        solicitacao_publicada.projeto = projeto_nao_super
        solicitacao_publicada.save(update_fields=["projeto"])
        api_client.force_authenticate(user=usuario_owner)
        sol_id = solicitacao_publicada.id

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        # D25: o caminho é pedir a quem pode excluir dos dois lados; "Cancele o evento" não existe para o dono.
        assert "peça ao Controle ou ao DAT (no Fluir e na Gestão Escolar, também ao Apoio de Coordenação)" in str(
            response.data
        )
        assert "Cancele o evento" not in str(response.data)
        # Solicitação ainda existe
        assert Solicitacao.objects.filter(id=sol_id).exists()

    def test_cannot_delete_approved_super_solicitacao(self, api_client, usuario_superintendencia, solicitacao_editavel):
        """NÃO pode excluir solicitação SUPER após aprovação."""
        # Aprovar a solicitação SUPER
        solicitacao_editavel.status = "aprovado"
        solicitacao_editavel.save()

        api_client.force_authenticate(user=usuario_superintendencia)
        sol_id = solicitacao_editavel.id

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "SUPER" in str(response.data) or "pendente" in str(response.data)
        # Solicitação ainda existe
        assert Solicitacao.objects.filter(id=sol_id).exists()

    def test_cannot_delete_rejected_super_solicitacao(
        self, api_client, usuario_superintendencia, solicitacao_reprovada
    ):
        """NÃO pode excluir solicitação SUPER reprovada (não está pendente)."""
        api_client.force_authenticate(user=usuario_superintendencia)
        sol_id = solicitacao_reprovada.id

        # Confirmar que é SUPER
        assert solicitacao_reprovada.projeto.fluxo == "SUPER"
        assert solicitacao_reprovada.status == "reprovado"

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        # Solicitação ainda existe
        assert Solicitacao.objects.filter(id=sol_id).exists()

    def test_can_delete_approved_nao_super_solicitacao(
        self, api_client, usuario_owner, municipio, projeto_nao_super, tipo_evento
    ):
        """Pode excluir solicitação NAO_SUPER aprovada (se não publicada)."""
        # Criar solicitação NAO_SUPER já aprovada para validar regra de exclusão.
        sol = SolicitacaoFactory(
            usuario=usuario_owner,
            municipio=municipio,
            projeto=projeto_nao_super,
            tipo_evento=tipo_evento,
            inicio=timezone.now() + timedelta(days=7),
            fim=timezone.now() + timedelta(days=7, hours=2),
            status="aprovado",
            gcal_status="NONE",
        )
        assert sol.status == "aprovado"
        assert sol.projeto.fluxo == "NAO_SUPER"

        api_client.force_authenticate(user=usuario_owner)

        response = api_client.delete(f"/api/solicitacoes/{sol.id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not Solicitacao.objects.filter(id=sol.id).exists()

    def test_can_delete_rejected_nao_super_solicitacao(
        self, api_client, usuario_owner, municipio, projeto_nao_super, tipo_evento
    ):
        """Pode excluir solicitação NAO_SUPER reprovada (se não publicada)."""
        # Criar e reprovar solicitação NAO_SUPER.
        sol = SolicitacaoFactory(
            usuario=usuario_owner,
            municipio=municipio,
            projeto=projeto_nao_super,
            tipo_evento=tipo_evento,
            inicio=timezone.now() + timedelta(days=7),
            fim=timezone.now() + timedelta(days=7, hours=2),
            status="aprovado",
            gcal_status="NONE",
        )
        sol.status = "reprovado"
        sol.save()

        api_client.force_authenticate(user=usuario_owner)

        response = api_client.delete(f"/api/solicitacoes/{sol.id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not Solicitacao.objects.filter(id=sol.id).exists()

    def test_delete_creates_audit_log(self, api_client, usuario_owner, solicitacao_editavel):
        """Exclusão cria registro no AuditLog com dados da solicitação."""
        api_client.force_authenticate(user=usuario_owner)
        sol_id = solicitacao_editavel.id

        # Limpar logs anteriores
        AuditLog.objects.filter(model_name="Solicitacao", action="DELETE").delete()

        response = api_client.delete(f"/api/solicitacoes/{sol_id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT

        # Verificar AuditLog
        logs = AuditLog.objects.filter(
            action="DELETE",
            model_name="Solicitacao",
        )
        assert logs.count() == 1

        log = logs.first()
        assert log.usuario == usuario_owner
        assert log.details["solicitacao_data"]["id"] == sol_id

    def test_delete_guarda_o_external_hash(self, api_client, usuario_owner, solicitacao_editavel):
        """Virada: o retrato do DELETE leva o `external_hash`, para a carga não recriar o evento apagado."""
        solicitacao_editavel.external_hash = "EV777001"
        solicitacao_editavel.save(update_fields=["external_hash"])
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.delete(f"/api/solicitacoes/{solicitacao_editavel.id}/")

        assert response.status_code == status.HTTP_204_NO_CONTENT
        log = AuditLog.objects.get(action="DELETE", model_name="Solicitacao")
        assert log.details["solicitacao_data"]["external_hash"] == "EV777001"

    def test_unauthenticated_cannot_delete(self, api_client, solicitacao_editavel):
        """Usuário não autenticado não pode excluir."""
        response = api_client.delete(f"/api/solicitacoes/{solicitacao_editavel.id}/")

        # DRF retorna 403 para não autenticados (configuração padrão)
        assert response.status_code == status.HTTP_403_FORBIDDEN


# ============================================================================
# TESTES DE ELEGIBILIDADE DE COMPRA NA EDIÇÃO (#1738)
# ============================================================================


class TestSolicitacaoEditCompraEligibility:
    """
    #1738: a validação de elegibilidade de compra (Regra 4 do serializer) era
    create-only — um PATCH que (re)atribuía município/projeto para um par sem
    Compra contornava a regra. Estes testes garantem que a checagem roda também
    no update quando o par é alterado, e SOMENTE quando é alterado (não quebra
    a edição de solicitações antigas cujo par não tem Compra registrada).
    Desde 03/11/2026 o par sem compra não é recusado: o evento fica marcado `sem_compra` e
    vai para aprovação (`test_sem_compra_com_aprovacao.py`).
    """

    def _make_compra(self, municipio, projeto):
        return liberar_par(municipio, projeto)

    def test_patch_changing_projeto_to_pair_without_compra_is_flagged(
        self, api_client, usuario_owner, solicitacao_editavel
    ):
        """PATCH que troca o projeto para um par município+projeto SEM Compra: aceito, marcado, pendente."""
        api_client.force_authenticate(user=usuario_owner)
        projeto_sem_compra = ProjetoFactory(
            nome=f"Projeto sem compra {uuid4().hex[:8]}", fluxo="SUPER", gerencia=solicitacao_editavel.projeto.gerencia
        )
        liberar_par(
            MunicipioFactory(nome=f"Município {uuid4().hex[:8]}", uf="CE"), projeto_sem_compra
        )  # compra em outro município: não "em espera" (que segue recusado)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"projeto": projeto_sem_compra.id},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, response.data
        assert response.data["sem_compra"] is True
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.projeto_id == projeto_sem_compra.id
        assert solicitacao_editavel.status == "pendente"

    def test_patch_changing_projeto_to_pair_with_compra_is_allowed(
        self, api_client, usuario_owner, solicitacao_editavel, municipio
    ):
        """PATCH que troca o projeto para um par COM Compra registrada é permitido (200)."""
        api_client.force_authenticate(user=usuario_owner)
        projeto_com_compra = ProjetoFactory(
            nome=f"Projeto com compra {uuid4().hex[:8]}", fluxo="SUPER", gerencia=solicitacao_editavel.projeto.gerencia
        )
        self._make_compra(municipio, projeto_com_compra)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"projeto": projeto_com_compra.id},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.projeto_id == projeto_com_compra.id

    def test_patch_unrelated_field_does_not_require_compra(self, api_client, usuario_owner, solicitacao_editavel):
        """
        Editar um campo que não é o par (ex.: observacoes) NÃO dispara a checagem de
        compra — preserva a edição de solicitações antigas cujo par não tem Compra.
        """
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{solicitacao_editavel.id}/",
            {"observacoes": "editado sem mexer no par"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK
        solicitacao_editavel.refresh_from_db()
        assert solicitacao_editavel.observacoes == "editado sem mexer no par"

    # ------------------------------------------------------------------
    # Mapa de acesso 02/10 (P3): a tela de edição manda `municipio` e `projeto`
    # em TODO salvamento. A conferência de compra tem de olhar o VALOR do par,
    # não a presença das chaves no payload.
    # ------------------------------------------------------------------

    def _solicitacao_com_data_fixa(self, usuario_owner, municipio, projeto, tipo_evento):
        """Data fixa (quarta, 09h-11h em Fortaleza) para a agenda não interferir no resultado."""
        from datetime import datetime
        from datetime import timezone as dt_timezone

        return SolicitacaoFactory(
            usuario=usuario_owner,
            municipio=municipio,
            projeto=projeto,
            tipo_evento=tipo_evento,
            inicio=datetime(2027, 3, 10, 12, 0, tzinfo=dt_timezone.utc),
            fim=datetime(2027, 3, 10, 14, 0, tzinfo=dt_timezone.utc),
            status="pendente",
            gcal_status="NONE",
            local="Local Original",
            observacoes="Observações originais",
        )

    def _formador_livre(self, gerencia):
        """Formador da gerência do projeto e sem agenda: nunca gera conflito de disponibilidade."""
        user = UsuarioFactory(
            username=f"formador_{uuid4().hex[:8]}",
            email=f"formador_{uuid4().hex[:8]}@test.com",
            cpf=str(uuid4().int % 10**11).zfill(11),
            is_active=True,
        )
        com_papel(user, "FORMADOR", gerencia)
        return user

    def _payload_da_tela(self, sol, formador, **troca):
        """O payload COMPLETO que o EditSolicitacaoPage envia por PATCH (novo horário: 10h-12h)."""
        payload = {
            "municipio": sol.municipio_id,
            "projeto": sol.projeto_id,
            "tipo_evento": sol.tipo_evento_id,
            "inicio": "2027-03-10T13:00:00Z",
            "fim": "2027-03-10T15:00:00Z",
            "encontro": None,
            "segmento": None,
            "observacoes": "",
            "is_online": False,
            "extra_participants": {"formador_ids": [formador.id]},
            # A tela manda a resposta: com formador avaliável a pergunta passa a valer (05/10/2026).
            "pretende_avaliar_formador": False,
        }
        payload.update(troca)
        return payload

    def test_patch_com_payload_da_tela_sem_trocar_o_par_nao_exige_compra(
        self, api_client, usuario_owner, municipio, projeto, tipo_evento
    ):
        """Mudar só o horário pela tela (par igual, sem Compra) salva: 200."""
        sol = self._solicitacao_com_data_fixa(usuario_owner, municipio, projeto, tipo_evento)
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{sol.id}/",
            self._payload_da_tela(sol, self._formador_livre(projeto.gerencia)),
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, response.data
        sol.refresh_from_db()
        assert sol.inicio.isoformat() == "2027-03-10T13:00:00+00:00"
        assert sol.fim.isoformat() == "2027-03-10T15:00:00+00:00"

    def test_patch_da_tela_sem_a_chave_tipo_preserva_o_valor_antigo(
        self, api_client, usuario_owner, municipio, projeto, tipo_evento
    ):
        """O campo livre `tipo` saiu da tela (17/12/2026), mas a coluna e os dados antigos ficam: o PATCH da
        edição não manda a chave, e o servidor não a apaga nem a muda (PATCH parcial)."""
        sol = self._solicitacao_com_data_fixa(usuario_owner, municipio, projeto, tipo_evento)
        sol.tipo = "Formação presencial"
        sol.save(update_fields=["tipo"])
        api_client.force_authenticate(user=usuario_owner)

        payload = self._payload_da_tela(sol, self._formador_livre(projeto.gerencia))
        assert "tipo" not in payload  # o payload é o que a tela manda hoje
        response = api_client.patch(f"/api/solicitacoes/{sol.id}/", payload, format="json")

        assert response.status_code == status.HTTP_200_OK, response.data
        assert response.data["tipo"] == "Formação presencial"
        sol.refresh_from_db()
        assert sol.tipo == "Formação presencial"
        assert sol.inicio.isoformat() == "2027-03-10T13:00:00+00:00"  # a edição valeu: só o `tipo` ficou

    def test_patch_da_tela_sem_a_chave_local_preserva_o_valor_antigo(
        self, api_client, usuario_owner, municipio, projeto, tipo_evento
    ):
        """O campo livre `local` ("Local do Evento") também saiu da tela (17/12/2026), com a coluna e os dados
        antigos no lugar: o PATCH da edição não manda a chave, e o servidor não a apaga nem a muda."""
        sol = self._solicitacao_com_data_fixa(usuario_owner, municipio, projeto, tipo_evento)
        sol.local = "Escola Municipal X, Sala 5"
        sol.save(update_fields=["local"])
        api_client.force_authenticate(user=usuario_owner)

        payload = self._payload_da_tela(sol, self._formador_livre(projeto.gerencia))
        assert "local" not in payload  # o payload é o que a tela manda hoje
        response = api_client.patch(f"/api/solicitacoes/{sol.id}/", payload, format="json")

        assert response.status_code == status.HTTP_200_OK, response.data
        assert response.data["local"] == "Escola Municipal X, Sala 5"
        sol.refresh_from_db()
        assert sol.local == "Escola Municipal X, Sala 5"
        assert sol.inicio.isoformat() == "2027-03-10T13:00:00+00:00"  # a edição valeu: só o `local` ficou

    def test_put_com_o_mesmo_par_nao_exige_compra(self, api_client, usuario_owner, municipio, projeto, tipo_evento):
        """O mesmo vale para PUT: par igual não é reatribuição."""
        sol = self._solicitacao_com_data_fixa(usuario_owner, municipio, projeto, tipo_evento)
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.put(
            f"/api/solicitacoes/{sol.id}/",
            self._payload_da_tela(sol, self._formador_livre(projeto.gerencia)),
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, response.data

    def test_patch_payload_da_tela_trocando_municipio_para_par_sem_compra_e_marcado(
        self, api_client, usuario_owner, municipio, projeto, tipo_evento
    ):
        """Guarda: o payload completo trocando o MUNICÍPIO para par sem Compra é conferido e marcado."""
        sol = self._solicitacao_com_data_fixa(usuario_owner, municipio, projeto, tipo_evento)
        outro_municipio = MunicipioFactory(nome=f"Município {uuid4().hex[:8]}", uf="CE")
        self._make_compra(municipio, projeto)  # o projeto tem compra no par de hoje: não "em espera"
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{sol.id}/",
            self._payload_da_tela(sol, self._formador_livre(projeto.gerencia), municipio=outro_municipio.id),
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, response.data
        assert response.data["sem_compra"] is True
        sol.refresh_from_db()
        assert sol.municipio_id == outro_municipio.id

    def test_patch_payload_da_tela_trocando_so_o_projeto_para_par_sem_compra_e_marcado(
        self, api_client, usuario_owner, municipio, projeto, tipo_evento
    ):
        """Guarda: o payload completo trocando só o PROJETO para par sem Compra é conferido e marcado."""
        sol = self._solicitacao_com_data_fixa(usuario_owner, municipio, projeto, tipo_evento)
        outro_projeto = ProjetoFactory(
            nome=f"Projeto sem compra {uuid4().hex[:8]}", fluxo="SUPER", gerencia=projeto.gerencia
        )
        liberar_par(
            MunicipioFactory(nome=f"Município {uuid4().hex[:8]}", uf="CE"), outro_projeto
        )  # compra em outro município: não "em espera" (que segue recusado)
        api_client.force_authenticate(user=usuario_owner)

        response = api_client.patch(
            f"/api/solicitacoes/{sol.id}/",
            self._payload_da_tela(sol, self._formador_livre(projeto.gerencia), projeto=outro_projeto.id),
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, response.data
        assert response.data["sem_compra"] is True
        sol.refresh_from_db()
        assert sol.projeto_id == outro_projeto.id
