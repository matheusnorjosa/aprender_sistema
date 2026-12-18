"""
AS v2 — ICA: a carteira (ICA-3a, 18/12/2026).

Única porta de escrita de `CarteiraVinculo`: `vincular`, `encerrar` e, para ler, `vigentes_em`. Não há exclusão
(decisão 57: encerra-se, nunca se apaga) e não há cálculo aqui (é o ICA-7).

Regras de `vincular` (janela = `valid_from` a `valid_to`, as duas pontas inclusivas; `valid_to` vazio = aberto):
- o mesmo coordenador não pode ter duas janelas que se cruzam no mesmo município e projeto;
- outro coordenador na mesma janela só entra com `co_lideranca=True`; o vínculo que já existia não é mexido (a marca
  vale para quem chega: quem lê a co-liderança de um par olha os vínculos vigentes dele).

Toda escrita grava o `AuditLog` na mesma transação, só com ids (`u<id>` para pessoa): sem registro, a escrita não vale.
Spec: `docs/specs/backend/integra-ica.spec.md`.
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date

from django.db import IntegrityError, transaction
from django.db.models import Q, QuerySet
from django.utils import timezone

from apps.core.models import AuditLog, CarteiraVinculo, Municipio, Projeto, Usuario
from apps.core.services.audit import registrar_auditoria

MODELO = "CarteiraVinculo"


class CarteiraRecusada(Exception):
    """A regra da carteira recusou o pedido. A mensagem vai para a tela: nunca cita pessoa."""


def vigentes_em(data: date | None = None) -> QuerySet[CarteiraVinculo]:
    """Vínculos vigentes em `data` (padrão: hoje em Fortaleza, resolvido aqui e não no default do parâmetro)."""
    dia = data or timezone.localdate()
    return CarteiraVinculo.objects.filter(valid_from__lte=dia).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=dia))


def _cruzam(municipio_id: int, projeto_id: int, inicio: date, fim: date | None) -> QuerySet[CarteiraVinculo]:
    """Os vínculos do município e projeto cuja janela encosta na de `inicio` a `fim` (vazio = aberto)."""
    cruzam = CarteiraVinculo.objects.filter(municipio_id=municipio_id, projeto_id=projeto_id).filter(
        Q(valid_to__isnull=True) | Q(valid_to__gte=inicio)
    )
    return cruzam if fim is None else cruzam.filter(valid_from__lte=fim)


def vincular(
    *,
    por: Usuario,
    coordenador: Usuario,
    municipio: Municipio,
    projeto: Projeto,
    valid_from: date | None = None,
    valid_to: date | None = None,
    co_lideranca: bool = False,
) -> CarteiraVinculo:
    """Põe `coordenador` na carteira do município e projeto. Levanta `CarteiraRecusada` se a regra recusar."""
    inicio = valid_from or timezone.localdate()
    if valid_to is not None and valid_to < inicio:
        raise CarteiraRecusada("O fim não pode ser antes do início.")
    try:
        with transaction.atomic():
            # Serializa quem escreve neste município: o lock de linha sobre um conjunto vazio não trava nada, e dois
            # pedidos ao mesmo tempo passariam juntos pela conferência abaixo.
            Municipio.objects.select_for_update().get(pk=municipio.pk)
            cruzam = _cruzam(municipio.pk, projeto.pk, inicio, valid_to)
            if cruzam.filter(coordenador=coordenador).exists():
                raise CarteiraRecusada("Esse coordenador já tem este município e projeto na carteira nesse período.")
            if cruzam.exists() and not co_lideranca:
                raise CarteiraRecusada(
                    "Outro coordenador já cuida deste município e projeto nesse período. Para dividir, marque co-liderança."
                )
            vinculo = CarteiraVinculo.objects.create(
                coordenador=coordenador,
                municipio=municipio,
                projeto=projeto,
                valid_from=inicio,
                valid_to=valid_to,
                co_lideranca=co_lideranca,
                criado_por=por,
            )
            registrar_auditoria(
                actor=por,
                action=AuditLog.Action.CREATE,
                model_name=MODELO,
                details={
                    "vinculo_id": vinculo.pk,
                    "coordenador": f"u{coordenador.pk}",
                    "municipio_id": municipio.pk,
                    "projeto_id": projeto.pk,
                    "valid_from": inicio.isoformat(),
                    "valid_to": valid_to.isoformat() if valid_to else None,
                    "co_lideranca": co_lideranca,
                },
                imediato=True,
            )
    except IntegrityError as erro:
        # A corrida que a conferência não viu: quem segura é o índice do banco, e a resposta é a mesma recusa.
        if "carteira_vinculo_aberto_unico" not in str(erro):
            raise
        raise CarteiraRecusada("Esse coordenador já tem este município e projeto na carteira nesse período.") from None
    return vinculo


def encerrar(vinculo: CarteiraVinculo, *, por: Usuario, data: date | None = None) -> CarteiraVinculo:
    """Grava o fim (padrão: hoje) e quem encerrou. Nunca apaga. Só encerra vínculo aberto."""
    with transaction.atomic():
        atual = CarteiraVinculo.objects.select_for_update().get(pk=vinculo.pk)
        if atual.valid_to is not None:
            raise CarteiraRecusada("Este vínculo já está encerrado.")
        fim = data or timezone.localdate()
        if fim < atual.valid_from:
            raise CarteiraRecusada(
                "O fim não pode ser antes do início. Para cancelar um vínculo que ainda não começou, encerre na data do início."
            )
        atual.valid_to = fim
        atual.encerrado_por = por
        atual.save(update_fields=["valid_to", "encerrado_por", "updated_at"])
        registrar_auditoria(
            actor=por,
            action=AuditLog.Action.UPDATE,
            model_name=MODELO,
            details={
                "vinculo_id": atual.pk,
                "campos": ["valid_to"],
                "antes": {"valid_to": None},
                "depois": {"valid_to": fim.isoformat()},
            },
            imediato=True,
        )
    return atual
