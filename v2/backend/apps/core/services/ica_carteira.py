"""
AS v2 — ICA: a carteira (ICA-3a, 18/12/2026).

Única porta de escrita de `CarteiraVinculo`: `vincular`, `encerrar` e `anular`; para ler, `vigentes_em` e
`com_co_lideranca`. Não há exclusão (decisão 57: encerra-se ou anula-se, nunca se apaga) e não há cálculo aqui (é o
ICA-7).

Janela = `valid_from` a `valid_to`, as duas pontas inclusivas; `valid_to` vazio = aberto. Datas de 2000 a 2100.
Vínculo anulado (digitado errado) não conta em nada.

Regras de `vincular`:
- coordenador com a conta ativa e projeto ativo (desativar depois não encerra o que já existe);
- o mesmo coordenador não pode ter duas janelas que se cruzam no mesmo município e projeto;
- outro coordenador na mesma janela só entra com `co_lideranca=True`, e `co_lideranca=True` sem esse cruzamento é
  recusado. A marca não é coluna: `com_co_lideranca` a calcula pelo cruzamento, então vale para os dois vínculos e some
  quando um deles é anulado ou antecipado;
- passagem do bastão: quem foi encerrado (por `encerrar`) com fim em D, quando o novo começa em D, passa a terminar na
  véspera, porque o fim é inclusive.

`encerrar` só antecipa o fim: nunca estica nem reabre.

Toda escrita grava o `AuditLog` na mesma transação, só com ids (`u<id>` para pessoa): sem registro, a escrita não vale.
Spec: `docs/specs/backend/integra-ica.spec.md`.
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import BooleanField, Exists, ExpressionWrapper, OuterRef, Q, QuerySet, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.core.models import AuditLog, CarteiraVinculo, Municipio, Projeto, Usuario
from apps.core.services.audit import registrar_auditoria

MODELO = "CarteiraVinculo"
PRIMEIRO_DIA, ULTIMO_DIA = date(2000, 1, 1), date(2100, 12, 31)
FORA_DO_INTERVALO = f"A data deve estar entre {PRIMEIRO_DIA:%d/%m/%Y} e {ULTIMO_DIA:%d/%m/%Y}."


class CarteiraRecusada(Exception):
    """A regra da carteira recusou o pedido. A mensagem vai para a tela: nunca cita pessoa."""


def no_intervalo(dia: date) -> bool:
    """Ano digitado errado (207, 2207) não entra na carteira."""
    return PRIMEIRO_DIA <= dia <= ULTIMO_DIA


def _validos() -> QuerySet[CarteiraVinculo]:
    """Os vínculos que contam: o anulado fica gravado e não entra em conta nenhuma."""
    return CarteiraVinculo.objects.filter(anulado_em__isnull=True)


def vigentes_em(data: date | None = None) -> QuerySet[CarteiraVinculo]:
    """Vínculos vigentes em `data` (padrão: hoje em Fortaleza, resolvido aqui e não no default do parâmetro)."""
    dia = data or timezone.localdate()
    return _validos().filter(valid_from__lte=dia).filter(Q(valid_to__isnull=True) | Q(valid_to__gte=dia))


def com_co_lideranca(vinculos: QuerySet[CarteiraVinculo]) -> QuerySet[CarteiraVinculo]:
    """Anota `co_lideranca`: há outro coordenador, no mesmo município e projeto, com janela que cruza a deste."""
    outro = (
        _validos()
        .filter(municipio=OuterRef("municipio"), projeto=OuterRef("projeto"))
        .exclude(coordenador=OuterRef("coordenador"))
        .filter(
            Q(valid_to__isnull=True) | Q(valid_to__gte=OuterRef("valid_from")),
            valid_from__lte=Coalesce(OuterRef("valid_to"), Value(ULTIMO_DIA)),
        )
    )
    marca = ExpressionWrapper(Q(Exists(outro), anulado_em__isnull=True), output_field=BooleanField())
    return vinculos.annotate(co_lideranca=marca)


def _cruzam(municipio_id: int, projeto_id: int, inicio: date, fim: date | None) -> QuerySet[CarteiraVinculo]:
    """Os vínculos do município e projeto cuja janela encosta na de `inicio` a `fim` (vazio = aberto)."""
    cruzam = (
        _validos()
        .filter(municipio_id=municipio_id, projeto_id=projeto_id)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=inicio))
    )
    return cruzam if fim is None else cruzam.filter(valid_from__lte=fim)


def _periodo(vinculo: CarteiraVinculo) -> str:
    """Para quem digita achar o vínculo que impede (um futuro não aparece na lista de hoje)."""
    fim = f"a {vinculo.valid_to:%d/%m/%Y}" if vinculo.valid_to else "em diante"
    return f"de {vinculo.valid_from:%d/%m/%Y} {fim}"


def _registrar(por: Usuario, action: str, details: dict[str, Any]) -> None:
    registrar_auditoria(actor=por, action=action, model_name=MODELO, details=details, imediato=True)


def _mudar_fim(vinculo: CarteiraVinculo, fim: date, *, por: Usuario) -> None:
    """Grava o fim e quem o gravou, com o valor anterior na trilha. Quem chama já travou a linha."""
    antes = vinculo.valid_to
    vinculo.valid_to = fim
    vinculo.encerrado_por = por
    vinculo.save(update_fields=["valid_to", "encerrado_por", "updated_at"])
    _registrar(
        por,
        AuditLog.Action.UPDATE,
        {
            "vinculo_id": vinculo.pk,
            "campos": ["valid_to"],
            "antes": {"valid_to": antes.isoformat() if antes else None},
            "depois": {"valid_to": fim.isoformat()},
        },
    )


def _passar_o_bastao(anteriores: list[CarteiraVinculo], inicio: date, *, por: Usuario) -> None:
    """Outro coordenador na janela e sem co-liderança: só passa se todos foram encerrados com fim no dia `inicio`.

    Como o fim é inclusive, eles passam a terminar na véspera. Vale só para quem foi encerrado por `encerrar`: um fim
    planejado na criação, um vínculo aberto ou um que começa no próprio dia são recusados, sem mexer em ninguém.
    """
    vespera = inicio - timedelta(days=1)
    if all(v.valid_to == inicio and v.encerrado_por_id and v.valid_from <= vespera for v in anteriores):
        for anterior in anteriores:
            _mudar_fim(anterior, vespera, por=por)
        return
    texto = (
        f"Outro coordenador já cuida deste município e projeto ({_periodo(anteriores[0])})."
        + " Para dividir, marque co-liderança."
    )
    if all(v.valid_from < inicio for v in anteriores):
        raise CarteiraRecusada(
            f"{texto} Para passar a carteira em {inicio:%d/%m/%Y}, encerre o vínculo anterior na véspera, "
            + f"{vespera:%d/%m/%Y} (o fim é inclusive)."
        )
    raise CarteiraRecusada(f"{texto} Se aquele vínculo está errado, anule-o.")


def vincular(
    *,
    por: Usuario,
    coordenador: Usuario,
    municipio: Municipio,
    projeto: Projeto,
    valid_from: date | None = None,
    valid_to: date | None = None,
    co_lideranca: bool = False,
) -> tuple[CarteiraVinculo, list[CarteiraVinculo]]:
    """Põe `coordenador` na carteira do município e projeto. Levanta `CarteiraRecusada` se a regra recusar.

    Devolve o vínculo e os anteriores que passaram a terminar na véspera (passagem do bastão; em geral, nenhum).
    """
    inicio = valid_from or timezone.localdate()
    if not all(no_intervalo(dia) for dia in (inicio, valid_to) if dia):
        raise CarteiraRecusada(FORA_DO_INTERVALO)
    if valid_to is not None and valid_to < inicio:
        raise CarteiraRecusada("O fim não pode ser antes do início.")
    if not coordenador.is_active:
        raise CarteiraRecusada("A conta desse coordenador está desativada ou anonimizada: ele não entra na carteira.")
    if not projeto.ativo:
        raise CarteiraRecusada("Esse projeto está inativo: ele não entra na carteira.")
    try:
        with transaction.atomic():
            # Serializa quem escreve neste município: o lock de linha sobre um conjunto vazio não trava nada, e dois
            # pedidos ao mesmo tempo passariam juntos pela conferência abaixo.
            Municipio.objects.select_for_update().get(pk=municipio.pk)
            # Os que cruzam também são travados: um `encerrar` no meio não pode ser sobrescrito pela passagem.
            cruzam = list(
                _cruzam(municipio.pk, projeto.pk, inicio, valid_to).select_for_update().order_by("valid_from", "pk")
            )
            do_mesmo = [v for v in cruzam if v.coordenador_id == coordenador.pk]
            if do_mesmo:
                raise CarteiraRecusada(
                    f"Esse coordenador já tem este município e projeto na carteira ({_periodo(do_mesmo[0])})."
                    + " Se aquele vínculo está errado, anule-o."
                )
            if co_lideranca and not cruzam:
                raise CarteiraRecusada(
                    "Nenhum outro coordenador cuida deste município e projeto nesse período: desmarque a co-liderança."
                )
            anteriores = [] if co_lideranca else cruzam
            if anteriores:
                _passar_o_bastao(anteriores, inicio, por=por)
            vinculo = CarteiraVinculo.objects.create(
                coordenador=coordenador,
                municipio=municipio,
                projeto=projeto,
                valid_from=inicio,
                valid_to=valid_to,
                criado_por=por,
            )
            _registrar(
                por,
                AuditLog.Action.CREATE,
                {
                    "vinculo_id": vinculo.pk,
                    "coordenador": f"u{coordenador.pk}",
                    "municipio_id": municipio.pk,
                    "projeto_id": projeto.pk,
                    "valid_from": inicio.isoformat(),
                    "valid_to": valid_to.isoformat() if valid_to else None,
                    "co_lideranca": co_lideranca,
                },
            )
    except IntegrityError as erro:
        # A corrida que a conferência não viu: quem segura é o índice do banco, e a resposta é a mesma recusa.
        if "carteira_vinculo_aberto_unico" not in str(erro):
            raise
        raise CarteiraRecusada("Esse coordenador já tem este município e projeto na carteira nesse período.") from None
    return vinculo, anteriores


def encerrar(vinculo: CarteiraVinculo, *, por: Usuario, data: date | None = None) -> CarteiraVinculo:
    """Grava o fim (padrão: hoje) e quem encerrou. Só antecipa: vínculo com fim só aceita uma data anterior."""
    fim = data or timezone.localdate()
    with transaction.atomic():
        atual = CarteiraVinculo.objects.select_for_update().get(pk=vinculo.pk)
        if atual.anulado_em:
            raise CarteiraRecusada("Este vínculo foi anulado.")
        if atual.valid_to is not None and fim >= atual.valid_to:
            raise CarteiraRecusada(
                f"Este vínculo já termina em {atual.valid_to:%d/%m/%Y}."
                + " Encerrar só antecipa o fim: informe uma data anterior."
            )
        if fim < atual.valid_from:
            raise CarteiraRecusada(
                "O fim não pode ser antes do início. Se o vínculo foi digitado errado ou não vai começar, anule-o."
            )
        if not no_intervalo(fim):
            raise CarteiraRecusada(FORA_DO_INTERVALO)
        _mudar_fim(atual, fim, por=por)
    return atual


def anular(vinculo: CarteiraVinculo, *, por: Usuario) -> CarteiraVinculo:
    """Marca o vínculo digitado errado, com quem e quando. Nunca apaga, e não há como desanular (digite de novo)."""
    with transaction.atomic():
        atual = CarteiraVinculo.objects.select_for_update().get(pk=vinculo.pk)
        if atual.anulado_em:
            raise CarteiraRecusada("Este vínculo já foi anulado.")
        atual.anulado_em = timezone.now()
        atual.anulado_por = por
        atual.save(update_fields=["anulado_em", "anulado_por", "updated_at"])
        _registrar(
            por,
            AuditLog.Action.UPDATE,
            {
                "vinculo_id": atual.pk,
                "campos": ["anulado_em"],
                "antes": {"anulado_em": None},
                "depois": {"anulado_em": atual.anulado_em.isoformat()},
            },
        )
    return atual
