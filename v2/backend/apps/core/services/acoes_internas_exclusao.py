"""
AS v2 — Virada de ano (ajustes B, itens 11 e 12 da rodada 2 do #2507): apagar o CICLO e a AÇÃO interna num serviço só, para a API e
para o admin do Django.

`NotificacaoInterna.acao_instancia` é `SET_NULL` e a notificação sem ação nunca some da caixa (`NotificacaoInternaViewSet`): apagar o ciclo
(que leva as ações em cascata) devolveria os avisos dele a quem não vê o histórico, sem ação e com o texto (município e projeto de um ciclo que
a pessoa já não abre). A limpeza vivia só no `perform_destroy` da API (achado A5 do #2507), e o admin do Django a pulava (R2-3 da rodada 2).

- **Os avisos saem junto só quando o ciclo é de HISTÓRICO e o interruptor está ligado** (`historico_so_leitura(None, ano)`: o dado de
  histórico visto por uma pessoa comum). Ciclo do corrente, ou com o interruptor desligado: os avisos ficam sem ação, como sempre (é o que a
  `main` faz, e não muda).
- **O filtro dos avisos é `acao_instancia__ciclo=<este ciclo>`, nunca por ano:** dois ciclos do mesmo ano (outro semestre, outro município)
  não perdem os avisos um do outro.
- **Rastro.** Apagar o ciclo grava UMA linha de auditoria (`AuditLog.Action.DELETE`, `model_name="CicloAcoes"`): quem, quando (a data da
  linha), qual ciclo (ids do projeto e do município, semestre e ano) e quantas ações e avisos saíram. Só ids e números, nenhum dado pessoal. O
  retrato leva `ciclo_id` e `ano`, que é o que o filtro de ano da trilha (`filtrar_linhas_do_dat`) lê quando a linha viva já não existe: a linha
  de um ciclo de histórico só aparece a quem vê o histórico, a do corrente aparece ao Controle e ao DAT. Grava com o interruptor ligado ou
  desligado ("registrar tudo"). Apagar a AÇÃO sozinha (só o admin) não grava linha própria: o `LogEntry` do admin já a guarda.
- Cada função abre o próprio `atomic()`: os avisos, o rastro e a exclusão entram ou saem juntos.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from typing import Any, Literal, NamedTuple

from django.db import transaction

from apps.core.models import AcaoInstancia, AuditLog, CicloAcoes, NotificacaoInterna
from apps.core.services.audit import registrar_auditoria
from apps.core.services.visibilidade_ano import UsuarioOuNulo, historico_so_leitura

type Origem = Literal["api", "django_admin"]


class Removidos(NamedTuple):
    acoes: int
    avisos: int


def _avisos_saem_junto(ano: int | None) -> bool:
    """O ciclo (ou a ação, que vale o ano do ciclo) é de histórico para uma pessoa comum, com o interruptor ligado."""
    return historico_so_leitura(None, ano)


def apagar_ciclo(ciclo: CicloAcoes, *, ator: UsuarioOuNulo, origem: Origem = "api") -> Removidos:
    """Apaga o ciclo (e as ações dele, em cascata), os avisos dele se for de histórico, e grava a linha de auditoria."""
    with transaction.atomic():
        ciclo_id, ano = ciclo.pk, ciclo.ano
        detalhes: dict[str, Any] = {
            "ciclo_id": ciclo_id,
            "projeto_id": ciclo.projeto_id,
            "municipio_id": ciclo.municipio_id,
            "semestre": ciclo.semestre,
            "ano": ano,
            "via": origem,
        }
        acoes = AcaoInstancia.objects.filter(ciclo=ciclo).count()
        avisos = 0
        if _avisos_saem_junto(ano):
            do_ciclo = NotificacaoInterna.objects.filter(acao_instancia__ciclo=ciclo)
            avisos = do_ciclo.count()
            do_ciclo.delete()
        registrar_auditoria(
            actor=ator,
            action=AuditLog.Action.DELETE,
            model_name="CicloAcoes",
            details={**detalhes, "acoes_removidas": acoes, "avisos_removidos": avisos},
            imediato=True,
        )
        ciclo.delete()
    return Removidos(acoes, avisos)


def apagar_acao(acao: AcaoInstancia) -> int:
    """Apaga a ação interna e, se o ciclo dela é de histórico, os avisos dela. Devolve quantos avisos saíram."""
    with transaction.atomic():
        avisos = 0
        if _avisos_saem_junto(acao.ciclo.ano):
            da_acao = NotificacaoInterna.objects.filter(acao_instancia=acao)
            avisos = da_acao.count()
            da_acao.delete()
        acao.delete()
    return avisos
