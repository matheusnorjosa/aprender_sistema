"""
Command: conferência diária "sistema x agenda do Google". Só lê e só avisa.

Uso (quem roda é uma pessoa; não há tarefa agendada):
    python manage.py conferir_agenda --operador <id> [--saida /tmp/conferencia.json]

Nunca corrige nada, nunca grava no Google (só GET) e nunca grava no banco. Para cada evento do sistema aprovado,
publicado (`gcal_status=PUBLISHED`) e com Event ID, com início de hoje (America/Fortaleza) em diante, lê o evento
na agenda da organização (`GCAL_OAUTH_CALENDAR_ID`; vazio ou 'primary' é erro) e compara início e fim em UTC:
`igual`, `ausente_no_google`, `cancelado_no_google`, `horario_diferente` e `horario_nao_confiavel` (`dateTime` sem
fuso ou evento de dia inteiro: nunca é `igual`). O mesmo Event ID em mais de uma linha, de qualquer status, é
`id_duplicado` e não é lido (como na cópia Google -> sistema). Só dentro do sistema, sem Google: `publicado_sem_event_id`
(diferença) e `aprovado_futuro_sem_publicar` (só informativo: aprovado de hoje em diante, `NONE`, que não é da planilha
nem foi cancelado na agenda). `erro_de_leitura` não é diferença: é "não deu para conferir".

Código de saída: 0 = tudo igual; 1 = achou diferença; 2 = não deu para conferir (erro de leitura em algum item ou
falha geral). Com diferença e erro de leitura juntos, vale o 2 (a conferência ficou incompleta; o resumo mostra os
dois). O resumo traz a contagem por motivo e, por motivo, até 50 ids s<id>. O `--saida` (.json) recebe
o relatório inteiro, sem corte, inclusive quando o código é 1 ou 2 por item; o antigo é apagado antes de tudo e o novo é
gravado de uma vez (como no `conferir_gcal_adocao`). A saída só traz contagens por motivo e s<id>: nada de título,
nome, e-mail, CPF, descrição ou link; no log, só s<id> e o tipo do erro.

Lacuna conhecida: não procura no Google evento sem par no sistema (o adaptador não lista por janela de tempo).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportPrivateUsage=false

from __future__ import annotations

import logging
import os
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser, SystemCheckError
from django.db.models import Count, Q
from django.utils import timezone

from apps.core.management.commands.conferir_gcal_adocao import _gravar
from apps.core.models import Solicitacao, Usuario
from apps.core.services.gcal.copia import _erro_curto, _instante
from apps.core.services.gcal_client_factory import get_oauth_client_for_user

logger = logging.getLogger(__name__)

_FORTALEZA = ZoneInfo("America/Fortaleza")
IGUAL = "igual"
NAO_LIDO = "erro_de_leitura"
INFORMATIVO = "aprovado_futuro_sem_publicar"
# Qualquer um destes faz o código 1.
DIFERENCAS = (
    "ausente_no_google",
    "cancelado_no_google",
    "horario_diferente",
    "horario_nao_confiavel",
    "id_duplicado",
    "publicado_sem_event_id",
)
MOTIVOS = (IGUAL, *DIFERENCAS, NAO_LIDO, INFORMATIVO)
MAX_IDS = 50


def _agora() -> datetime:
    return timezone.now()


def _nao_deu(mensagem: str) -> CommandError:
    """Falha geral: o código 2 é o de "não deu para conferir"; o 1 é o de "achou diferença"."""
    return CommandError(mensagem, returncode=2)


def _motivo(evento: dict[str, Any] | None, inicio: datetime, fim: datetime) -> str:
    """O motivo de um evento do sistema (`inicio`/`fim` em UTC) contra o que o Google devolveu."""
    if evento is None:
        return "ausente_no_google"
    if evento.get("status") == "cancelled":
        return "cancelado_no_google"
    google_inicio, google_fim = _instante(evento.get("start")), _instante(evento.get("end"))
    if google_inicio is None or google_fim is None:  # sem `dateTime`, sem fuso, ou evento de dia inteiro
        return "horario_nao_confiavel"
    return IGUAL if (google_inicio, google_fim) == (inicio, fim) else "horario_diferente"


class Command(BaseCommand):
    help = (
        "Confere (só GET) se os eventos aprovados e publicados de hoje em diante estão na agenda do Google com o "
        "mesmo horário. Só avisa: nunca corrige, nunca grava no Google nem no banco. Saída 0 = tudo igual, "
        "1 = achou diferença, 2 = não deu para conferir. Montar o cliente pode renovar o token do operador (grava "
        "a credencial e um AuditLog GOOGLE_REFRESH_TOKEN e, no invalid_grant, desconecta a conta Google dele), "
        "como no uso normal."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--operador", type=int, required=True, help="Id do usuário cuja conta Google lê.")
        parser.add_argument(
            "--saida", default=None, help="Arquivo .json a gravar com o relatório inteiro (o antigo é apagado)."
        )

    def execute(self, *args: Any, **options: Any) -> Any:
        try:
            return super().execute(*args, **options)
        except SystemCheckError as e:  # sairia com 1, e aqui o 1 é "achou diferença"
            raise _nao_deu(str(e)) from e

    def handle(self, *args: Any, **options: Any) -> None:
        try:
            self._conferir(options["operador"], options["saida"])
        except CommandError:
            raise
        except Exception as e:  # noqa: BLE001
            # O traceback do Python sai com 1, e aqui o 1 quer dizer "achou diferença": bug ou queda é "não deu".
            raise _nao_deu(f"falha geral na conferência: {_erro_curto(e)}") from e

    def _conferir(self, operador_id: int, saida: str | None) -> None:
        if saida is not None:
            # Só apaga o que pode ser saída da conferência: um erro de digitação não leva outro arquivo.
            if not saida.endswith(".json"):
                raise _nao_deu("--saida precisa terminar em .json")
            # O relatório de ontem não pode passar pelo de hoje se a conferência de hoje nem chegou a rodar.
            if os.path.exists(saida):
                os.remove(saida)
        agenda = str(getattr(settings, "GCAL_OAUTH_CALENDAR_ID", "") or "")
        if not agenda or agenda == "primary":
            raise _nao_deu("GCAL_OAUTH_CALENDAR_ID vazio ou 'primary': a conferência só lê a agenda da organização")
        operador = Usuario.objects.filter(pk=operador_id).first()
        if operador is None:
            raise _nao_deu(f"Operador u{operador_id} não existe")
        try:
            client, _ = get_oauth_client_for_user(operador)
        except Exception as e:  # noqa: BLE001
            raise _nao_deu(f"Sem cliente Google para u{operador_id}: {_erro_curto(e)}") from e
        if not client.calendar_accessible(agenda):
            raise _nao_deu(f"A conta Google de u{operador_id} não enxerga a agenda da organização")

        inicio_do_dia = _agora().astimezone(_FORTALEZA).replace(hour=0, minute=0, second=0, microsecond=0)
        de_hoje = Solicitacao.objects.filter(status=Solicitacao.Status.APROVADO, inicio__gte=inicio_do_dia)
        publicadas = de_hoje.filter(gcal_status=Solicitacao.GCalStatus.PUBLISHED)
        sem_id = Q(external_event_id__isnull=True) | Q(external_event_id="")
        ids: dict[str, list[str]] = {m: [] for m in MOTIVOS}
        ids["publicado_sem_event_id"] = [
            f"s{pk}" for pk in publicadas.filter(sem_id).order_by("pk").values_list("pk", flat=True)
        ]
        ids[INFORMATIVO] = [
            f"s{pk}"
            for pk in de_hoje.filter(
                gcal_status=Solicitacao.GCalStatus.NONE, publicado_fora_do_sistema=False, cancelado_na_agenda=False
            )
            .order_by("pk")
            .values_list("pk", flat=True)
        ]
        # O mesmo Event ID em mais de uma linha (de qualquer status) é defeito: um evento do Google, dois do sistema.
        repetidos = set(
            Solicitacao.objects.exclude(sem_id)
            .order_by()
            .values("external_event_id")
            .annotate(n=Count("pk"))
            .filter(n__gt=1)
            .values_list("external_event_id", flat=True)
        )
        a_conferir = list(
            publicadas.exclude(sem_id).order_by("pk").values_list("pk", "external_event_id", "inicio", "fim")
        )
        for pk, event_id, inicio, fim in a_conferir:
            if event_id in repetidos:
                motivo = "id_duplicado"
            else:
                try:
                    motivo = _motivo(client.get(agenda, event_id), inicio, fim)
                except Exception as e:  # noqa: BLE001  # falha fechada: não lido não é igual nem diferente
                    logger.warning("conferir_agenda: s%s não lido (%s)", pk, _erro_curto(e))
                    motivo = NAO_LIDO
            ids[motivo].append(f"s{pk}")

        codigo = 2 if ids[NAO_LIDO] else int(any(ids[m] for m in DIFERENCAS))
        if saida is not None:
            _gravar(
                saida,
                {
                    "gerado_em": _agora().isoformat(),
                    "codigo_de_saida": codigo,
                    "contagens": {m: len(ids[m]) for m in MOTIVOS},
                    "ids": ids,
                },
            )

        out = self.stdout
        out.write(
            f"conferir_agenda: conferidos={len(a_conferir)} codigo={codigo}" + (f" saida={saida}" if saida else "")
        )
        for motivo in MOTIVOS:
            lista = ids[motivo]
            linha = f"  {motivo}: {len(lista)}"
            if lista:
                linha += f" [{' '.join(lista[:MAX_IDS])}]"
                if len(lista) > MAX_IDS:
                    linha += f" e mais {len(lista) - MAX_IDS}"
            if motivo == INFORMATIVO:
                linha += " (informativo)"
            out.write(linha)
        if codigo == 2:
            raise _nao_deu(f"{len(ids[NAO_LIDO])} evento(s) não puderam ser lidos no Google (resumo acima)")
        if codigo == 1:
            raise CommandError("o sistema e a agenda do Google estão diferentes (resumo acima)", returncode=1)
