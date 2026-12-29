"""
Histórico de um município no Relacionamento (18/12/2026): demandas, compras, formações e eventos, e a linha do
tempo que mistura os quatro. Só leitura. Spec: `docs/specs/backend/relacionamento.spec.md`.

Devolve instâncias, não texto: o serializer escolhe o que sai. Cada seção é uma consulta; o que a linha precisa de
outras tabelas vem junto (`select_related` e um `Prefetch` dos formadores), então o número de consultas não cresce
com o número de linhas.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import date
from typing import Any

from django.db.models import Count, F, Prefetch, Q, QuerySet
from django.db.models.functions import Lower
from django.utils import timezone

from apps.core.models import CategoriaDemanda, DATCompra, Demanda, Formacao, Municipio, Participation, Solicitacao
from apps.core.services.availability_service import cancelado_confirmado_q
from apps.core.services.solicitacao_projetos import rotulo_dos_projetos
from apps.core.services.visibilidade_ano import (
    UsuarioOuNulo,
    janela_visivel,
    q_visivel_ano,
    q_visivel_demanda,
    q_visivel_solicitacao,
)

SEM_CATEGORIA = "Sem categoria"


def categorias_com_total(user: UsuarioOuNulo) -> QuerySet[CategoriaDemanda]:
    """As categorias com o total de demandas que `user` VÊ (virada de ano: o número sai do mesmo recorte da lista).

    Quem vê tudo, e o interruptor desligado, recebem a contagem de sempre (`Count("demandas")`, o mesmo SQL de antes); quem não vê tudo
    conta só as demandas visíveis (subconsulta).
    """
    if janela_visivel(user) is None:
        total = Count("demandas")
    else:
        visiveis = Demanda.objects.filter(q_visivel_demanda(user)).values("pk")
        total = Count("demandas", filter=Q(demandas__in=visiveis))
    return CategoriaDemanda.objects.annotate(total_demandas=total).order_by(Lower("nome"))


def titulo_do_evento(evento: Solicitacao) -> str:
    """A Solicitacao não tem título: "Tipo do evento · Projeto A / Projeto B"."""
    return " · ".join(p for p in (evento.tipo_evento.nome, rotulo_dos_projetos(evento)) if p)


def nome_do_produto(compra: DATCompra) -> str:
    """O produto cadastrado, ou a descrição escrita quando ele não está cadastrado."""
    return compra.produto.nome if compra.produto else compra.descricao_produto


def _ano_decrescente(ano: int | None) -> tuple[bool, int]:
    return (ano is None, -(ano or 0))  # o mais novo primeiro; "sem ano" por último


def _compras_por_ano(compras: list[DATCompra]) -> list[dict[str, Any]]:
    """Os totais saem das linhas já lidas: nenhuma consulta a mais. Sem valor em dinheiro: a compra não o registra desde 18/12/2026."""
    anos: dict[int | None, dict[str, Any]] = {}
    for compra in compras:
        ano = anos.setdefault(compra.ano_uso, {"ano": compra.ano_uso, "itens": 0, "quantidade": 0})
        ano["itens"] += 1
        ano["quantidade"] += compra.quantidade
    return sorted(anos.values(), key=lambda a: _ano_decrescente(a["ano"]))


def _formacoes_por_ano(formacoes: list[Formacao]) -> list[dict[str, Any]]:
    """Como o resumo por projeto do DAT: só conta a formação que tem data (sem data, é "não agendada")."""
    anos: dict[int | None, dict[str, Any]] = {}
    for formacao in formacoes:
        ano = anos.setdefault(formacao.plano.ano, {"ano": formacao.plano.ano, "previstas": 0, "realizadas": 0})
        if formacao.data_formacao is not None:
            ano["previstas"] += 1
            ano["realizadas"] += formacao.realizada
    return sorted(anos.values(), key=lambda a: _ano_decrescente(a["ano"]))


def _titulo_da_formacao(formacao: Formacao) -> str:
    """Com a situação só quando ela diz algo: a carga deixa tudo em "agendada", mesmo o que já aconteceu."""
    partes = [f"Formação {formacao.numero_formacao}", formacao.plano.projeto.nome]
    if formacao.realizada:
        partes.append("Realizada")
    elif formacao.status != "agendada" or (formacao.data_formacao and formacao.data_formacao >= timezone.localdate()):
        partes.append(formacao.get_status_display())
    return " · ".join(partes)


def _linha_do_tempo(
    demandas: list[Demanda], compras: list[DATCompra], formacoes: list[Formacao], eventos: list[Solicitacao]
) -> list[dict[str, Any]]:
    """Do mais novo ao mais antigo. Fica de fora a formação sem data e a compra sem data e sem ano de uso."""
    itens: list[tuple[date, str, int, str]] = []
    for d in demandas:
        categoria = d.categoria.nome if d.categoria else SEM_CATEGORIA
        itens.append((d.data_contato, "demanda", d.pk, f"Demanda nº {d.pk}: {d.get_tipo_display()}, {categoria}"))
    for c in compras:
        # Ano de uso fora de 1..9999 (erro de digitação) não vira data: sem isso a página inteira dava 500.
        dia = c.data_compra or (date(c.ano_uso, 1, 1) if c.ano_uso and 1 <= c.ano_uso <= 9999 else None)
        if dia is not None:
            sem_data = "" if c.data_compra else f" (sem data; ano de uso {c.ano_uso})"
            itens.append((dia, "compra", c.pk, f"Compra de {nome_do_produto(c)}{sem_data}"))
    for f in formacoes:
        if f.data_formacao is not None:
            itens.append((f.data_formacao, "formacao", f.pk, _titulo_da_formacao(f)))
    for e in eventos:
        # O dia de Fortaleza (RD-06): 01:30 UTC ainda é o dia anterior.
        itens.append((timezone.localtime(e.inicio).date(), "evento", e.pk, titulo_do_evento(e)))
    return [{"data": d, "tipo": t, "titulo": titulo} for d, t, _, titulo in sorted(itens, reverse=True)]


def historico_do_municipio(municipio: Municipio, user: UsuarioOuNulo) -> dict[str, Any]:
    """O que o município viveu, para `user`: com a virada de ano ligada, o que é de histórico fica fora (só o DAT e o superusuário
    o veem, e só com a chave de reserva ligada): o evento (pelo início), a demanda concluída (pelo contato; a aberta fica), a
    compra (pelo ano de uso) e a formação (pelo ano do plano). A linha do tempo e os totais por ano nascem das listas já filtradas.
    """
    demandas = list(
        Demanda.objects.filter(q_visivel_demanda(user), municipio=municipio).select_related(
            "municipio", "categoria", "colecao", "registrada_por"
        )
    )
    compras = list(
        DATCompra.objects.filter(q_visivel_ano(user, "ano_uso"), municipio=municipio, ativo=True)
        .select_related("projeto__projeto_geral", "produto")
        .order_by(F("ano_uso").desc(nulls_last=True), F("data_compra").desc(nulls_last=True), "-id")
    )
    formacoes = list(
        Formacao.objects.filter(q_visivel_ano(user, "plano__ano"), plano__municipio=municipio, plano__ativo=True)
        .select_related("plano__projeto")
        .order_by(F("plano__ano").desc(nulls_last=True), "plano__projeto__nome", "numero_formacao")
    )
    # Aprovado e não cancelado na agenda (o Cancelar ainda por terminar segue valendo, como nas outras telas).
    eventos = list(
        Solicitacao.objects.filter(q_visivel_solicitacao(user), municipio=municipio, status=Solicitacao.Status.APROVADO)
        .exclude(cancelado_confirmado_q())
        .select_related("tipo_evento", "projeto", "projeto_2", "projeto_3", "coordenador", "usuario")
        .prefetch_related(
            Prefetch(
                "participations",
                queryset=Participation.objects.filter(role=Participation.Role.FORMADOR, usuario__isnull=False)
                .select_related("usuario")
                .order_by("id"),
            )
        )
        .order_by("-inicio", "-id")
    )
    return {
        "municipio": municipio,
        "demandas": demandas,
        "compras": compras,
        "compras_por_ano": _compras_por_ano(compras),
        "formacoes": formacoes,
        "formacoes_por_ano": _formacoes_por_ano(formacoes),
        "eventos": eventos,
        "linha_do_tempo": _linha_do_tempo(demandas, compras, formacoes, eventos),
    }
