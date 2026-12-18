"""
Command: conferência diária "sistema x agenda do Google". Só lê e só avisa.

Uso (quem roda é uma pessoa; não há tarefa agendada):
    python manage.py conferir_agenda --operador <id> [--saida /tmp/conferencia.json]

Nunca corrige, nunca grava no Google (só GET) e nunca grava no banco. Lê, na agenda da organização
(`GCAL_OAUTH_CALENDAR_ID`, que precisa ser uma agenda de grupo; vazio ou 'primary' é erro), toda linha com Event ID
que termina de hoje (America/Fortaleza) em diante, de qualquer situação. Cada linha lida tem um motivo de leitura:
`horario_igual` (compara só início e fim, em UTC e até o segundo; `tentative` conta como confirmado),
`horario_diferente`, `horario_nao_confiavel` (`dateTime` sem fuso ou dia inteiro), `ausente_no_google` (404 ou 410),
`cancelado_no_google`, `fora_da_agenda` (o organizador é outra agenda) ou `erro_de_leitura`. Na linha não aprovada só
importa se o evento está vivo: `vivo_no_google_sem_aprovacao`, ou `nao_aprovado_fora_do_google` (o esperado).

Somam-se, e a mesma linha pode estar em mais de um motivo: `marca_cancelado_diferente` (o título tem a marca de
cancelado que o sistema e o DFF leem, `titulo_ja_marcado`, e a linha não, ou o contrário), `id_duplicado` (mesmo Event
ID em mais de uma linha; não é lido), `publicado_sem_event_id`, `sincronizacao_com_erro` e `sincronizacao_pendente`
(aprovadas, com ou sem Event ID) e `aprovado_futuro_sem_publicar` (só informativo). O horário diferente de um evento
editado no sistema que ainda espera quem publica reenviar ao Google (`gcal_atualizacao_pendente_em`) sai como
`atualizacao_pendente`, também só informativo: é o esperado até o reenvio, não uma divergência.

Código de saída: 0 = nenhuma diferença; 1 = achou diferença; 2 = não deu para conferir (erro de leitura, sincronização
pendente, nenhum evento lido ou falha geral). Com os dois, vale o 2. Sem a linha "conferir_agenda: conferidos=" na
saída, a conferência não rodou. O resumo traz a contagem por motivo e, por motivo, até 50 ids s<id>. O `--saida`
(.json) recebe o relatório inteiro, sem corte; o antigo é apagado antes de tudo e o novo é gravado de uma vez (como no
`conferir_gcal_adocao`). A saída só traz contagens por motivo e s<id>: nada de título, nome, e-mail, CPF, descrição ou
link; no log, só s<id> e o tipo do erro.

Lacunas conhecidas: não compara o título inteiro nem os convidados; não procura no Google evento sem par no sistema
(o adaptador não lista por janela de tempo). A linha cancelada na agenda cujo evento já saiu do Google aparece como
ausente ou cancelada no Google até ser excluída.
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
from django.db.models import Count, Q, QuerySet
from django.utils import timezone

from apps.core.management.commands.conferir_gcal_adocao import _gravar
from apps.core.models import Solicitacao, Usuario
from apps.core.services.gcal.client import CalendarClientAdapter
from apps.core.services.gcal.copia import _erro_curto, _instante
from apps.core.services.gcal.sync import titulo_ja_marcado
from apps.core.services.gcal_client_factory import get_oauth_client_for_user

logger = logging.getLogger(__name__)

_FORTALEZA = ZoneInfo("America/Fortaleza")
# Qualquer um destes faz o código 1.
DIFERENCAS = (
    "horario_diferente",
    "horario_nao_confiavel",
    "ausente_no_google",
    "cancelado_no_google",
    "fora_da_agenda",
    "marca_cancelado_diferente",
    "vivo_no_google_sem_aprovacao",
    "id_duplicado",
    "publicado_sem_event_id",
    "sincronizacao_com_erro",
)
# Qualquer um destes faz o código 2 (e o 2 vence o 1).
NAO_CONCLUSIVOS = ("erro_de_leitura", "sincronizacao_pendente")
INFORMATIVO = "aprovado_futuro_sem_publicar"
# Editado no sistema e ainda não reenviado ao Google por quem publica: horário diferente esperado, só informativo.
ATUALIZACAO_PENDENTE = "atualizacao_pendente"
INFORMATIVOS = (INFORMATIVO, ATUALIZACAO_PENDENTE)
MOTIVOS = ("horario_igual", *DIFERENCAS, "nao_aprovado_fora_do_google", *NAO_CONCLUSIVOS, *INFORMATIVOS)
MAX_IDS = 50


def _agora() -> datetime:
    return timezone.now()


def _nao_deu(mensagem: str) -> CommandError:
    """Falha geral: o código 2 é o de "não deu para conferir"; o 1 é o de "achou diferença"."""
    return CommandError(mensagem, returncode=2)


def _ids(consulta: QuerySet[Solicitacao]) -> list[str]:
    return [f"s{pk}" for pk in consulta.order_by("pk").values_list("pk", flat=True)]


def _ler(client: CalendarClientAdapter, agenda: str, event_id: str) -> dict[str, Any] | None:
    """GET do evento; None se ele não existe: 404 (o cliente já devolve None) ou 410 (apagado direto no Google)."""
    try:
        return client.get(agenda, event_id)
    except Exception as e:
        if str(getattr(getattr(e, "resp", None), "status", "")) == "410":
            return None
        raise


def _organizador_de_fora(evento: dict[str, Any], agenda: str) -> bool:
    """O evento é de outra agenda: `organizer.email` vem, não é o id desta e `organizer.self` não é verdadeiro."""
    organizador = evento.get("organizer") or {}
    email = str(organizador.get("email") or "")
    return bool(email) and organizador.get("self") is not True and email.casefold() != agenda.casefold()


def _horario(evento: dict[str, Any], inicio: datetime, fim: datetime) -> str:
    """Compara início e fim (instantes em UTC, até o segundo; o banco guarda microssegundos, o Google não)."""
    google_inicio, google_fim = _instante(evento.get("start")), _instante(evento.get("end"))
    if google_inicio is None or google_fim is None:  # sem `dateTime`, sem fuso, ou evento de dia inteiro
        return "horario_nao_confiavel"
    google = (google_inicio.replace(microsecond=0), google_fim.replace(microsecond=0))
    iguais = google == (inicio.replace(microsecond=0), fim.replace(microsecond=0))
    return "horario_igual" if iguais else "horario_diferente"


def _motivos(evento: dict[str, Any] | None, linha: dict[str, Any], agenda: str) -> list[str]:
    """Os motivos de uma linha lida: o 1º é o da leitura; a marca "(CANCELADO)" vem junto, se diferir."""
    vivo = evento is not None and evento.get("status") != "cancelled"
    if linha["status"] != Solicitacao.Status.APROVADO:
        return ["vivo_no_google_sem_aprovacao" if vivo else "nao_aprovado_fora_do_google"]
    if evento is None:
        return ["ausente_no_google"]
    if not vivo:
        return ["cancelado_no_google"]
    if _organizador_de_fora(evento, agenda):
        return ["fora_da_agenda"]
    horario = _horario(evento, linha["inicio"], linha["fim"])
    if horario == "horario_diferente" and linha.get("gcal_atualizacao_pendente_em") is not None:
        horario = ATUALIZACAO_PENDENTE
    motivos = [horario]
    # A mesma definição de título cancelado do sistema e do DFF (no começo ou no fim), não só o nosso prefixo.
    if titulo_ja_marcado(evento.get("summary")) != linha["cancelado_na_agenda"]:
        motivos.append("marca_cancelado_diferente")
    return motivos


class Command(BaseCommand):
    help = (
        "Confere (só GET) se os eventos com Event ID que terminam de hoje em diante estão na agenda do Google como o "
        "sistema diz: horário de início e fim, marca (CANCELADO) no título, agenda dona do evento e situação (aprovado "
        "ou não). Não compara o título inteiro nem os convidados. Uma linha pode aparecer em mais de um motivo. Só "
        "avisa: nunca corrige, nunca grava no Google nem no banco. Saída 0 = nenhuma diferença, 1 = achou diferença, "
        "2 = não deu para conferir. Montar o cliente pode renovar o token do operador (grava a credencial e um AuditLog "
        "GOOGLE_REFRESH_TOKEN e, no invalid_grant, desconecta a conta Google dele), como no uso normal."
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
        # Pelo fim: o evento de vários dias que começou ontem e termina hoje também se confere.
        de_hoje = Solicitacao.objects.filter(fim__gte=inicio_do_dia)
        aprovadas = de_hoje.filter(status=Solicitacao.Status.APROVADO)
        sem_id = Q(external_event_id__isnull=True) | Q(external_event_id="")
        ids: dict[str, list[str]] = {m: [] for m in MOTIVOS}
        ids["publicado_sem_event_id"] = _ids(aprovadas.filter(sem_id, gcal_status=Solicitacao.GCalStatus.PUBLISHED))
        ids["sincronizacao_com_erro"] = _ids(aprovadas.filter(gcal_status=Solicitacao.GCalStatus.ERROR))
        ids["sincronizacao_pendente"] = _ids(aprovadas.filter(gcal_status=Solicitacao.GCalStatus.PENDING))
        ids[INFORMATIVO] = _ids(
            aprovadas.filter(
                gcal_status=Solicitacao.GCalStatus.NONE, publicado_fora_do_sistema=False, cancelado_na_agenda=False
            )
        )
        # O mesmo Event ID em mais de uma linha (de qualquer status) é defeito: um evento do Google, dois do sistema.
        repetidos = set(
            Solicitacao.objects.exclude(sem_id)
            .order_by()
            .values("external_event_id")
            .annotate(n=Count("pk"))
            .filter(n__gt=1)
            .values_list("external_event_id", flat=True)
        )
        # Toda linha com Event ID, de qualquer situação: listar aqui os valores de `gcal_status` deixaria um de fora.
        a_conferir = de_hoje.exclude(sem_id).order_by("pk")
        conferidos = 0
        for linha in a_conferir.values(
            "pk", "external_event_id", "status", "inicio", "fim", "cancelado_na_agenda", "gcal_atualizacao_pendente_em"
        ):
            pk, event_id = linha["pk"], linha["external_event_id"]
            if event_id in repetidos:
                ids["id_duplicado"].append(f"s{pk}")
                continue
            conferidos += 1
            try:
                motivos = _motivos(_ler(client, agenda, event_id), linha, agenda)
            except Exception as e:  # noqa: BLE001  # falha fechada: não lido não é igual nem diferente
                logger.warning("conferir_agenda: s%s não lido (%s)", pk, _erro_curto(e))
                motivos = ["erro_de_leitura"]
            for motivo in motivos:
                ids[motivo].append(f"s{pk}")

        inconclusiva = conferidos == 0 or any(ids[m] for m in NAO_CONCLUSIVOS)
        codigo = 2 if inconclusiva else int(any(ids[m] for m in DIFERENCAS))
        if saida is not None:
            _gravar(
                saida,
                {
                    "gerado_em": _agora().isoformat(),
                    "codigo_de_saida": codigo,
                    "conferidos": conferidos,
                    "contagens": {m: len(ids[m]) for m in MOTIVOS},
                    "ids": ids,
                },
            )

        out = self.stdout
        out.write(f"conferir_agenda: conferidos={conferidos} codigo={codigo}" + (f" saida={saida}" if saida else ""))
        for motivo in MOTIVOS:
            lista = ids[motivo]
            linha_do_resumo = f"  {motivo}: {len(lista)}"
            if lista:
                linha_do_resumo += f" [{' '.join(lista[:MAX_IDS])}]"
                if len(lista) > MAX_IDS:
                    linha_do_resumo += f" e mais {len(lista) - MAX_IDS}"
            if motivo in INFORMATIVOS:
                linha_do_resumo += " (informativo)"
            out.write(linha_do_resumo)
        if conferidos == 0:
            out.write('  nenhum evento lido no Google: não havia nada a conferir (isso não é "tudo igual")')
        if codigo == 2:
            raise _nao_deu("a conferência não é conclusiva (resumo acima)")
        if codigo == 1:
            raise CommandError("o sistema e a agenda do Google estão diferentes (resumo acima)", returncode=1)
