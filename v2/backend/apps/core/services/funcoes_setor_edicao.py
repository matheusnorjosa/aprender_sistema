"""
Edição das funções do setor pela tela (LIB-64 PR 3, decisões do dono A1-A11 de 02/12/2026).

Um caminho só para a prévia e o salvar (`editar_funcoes`): numa transação, trava a gerência, tira o retrato do poder
de quem está lotado nela (`snapshot_de_poder`, a mesma conta da API), aplica as capacidades pelo serviço
`funcoes_setor` (o único que grava, lint V004), tira o retrato de novo e compara. Na prévia a transação volta atrás
(os avisos de cache do sinal saem junto). No salvar, o servidor confere a versão e o `hash` da prévia que a tela
mostrou, grava a versão nova e o AuditLog na mesma transação. Assim, o que a prévia mostra é o que se salva.

Dado pessoal: o nome de quem ganha e perde vai só na resposta para a tela (A4). O AuditLog guarda `u<id>`; a versão
não guarda pessoa. Fora de `funcoes_setor.py` porque lê o poder (`rbac_snapshot` → `rbac`), que ele não pode importar.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false
from __future__ import annotations

import hashlib
import json
from typing import Any

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.core.models import (
    AuditLog,
    EquipeGerencia,
    FuncaoSetor,
    FuncoesSetorVersao,
    Gerencia,
    PermissaoFuncional,
    Usuario,
)
from apps.core.services.audit import registrar_auditoria
from apps.core.services.equipe_gerencia_import import gerencia_so_do_superusuario, lotacao_reservada
from apps.core.services.funcoes_setor import (
    CAPACIDADES_DE_EVENTO,
    PAPEIS,
    TIPOS,
    ConflitoDeEdicao,
    EdicaoRecusada,
    aplicar_capacidades,
    estado_canonico,
    gravar_versao_se_mudou,
    itens_da_versao,
    ultima_versao,
)
from apps.core.services.rbac_permissions import grupos_dao_poder
from apps.core.services.rbac_snapshot import diff_snapshots, snapshot_de_poder

LETRAS_MINIMAS_DO_MOTIVO = 10  # A9
_NOME_DO_TIPO = dict(TIPOS)


def congelamento_ativo() -> str | None:
    """A10: a mensagem se hoje (Fortaleza) cai na janela `settings.FUNCOES_SETOR_CONGELAMENTO`; None fora dela."""
    janela = settings.FUNCOES_SETOR_CONGELAMENTO
    if not janela:
        return None
    inicio, fim = janela
    if inicio <= timezone.localdate() <= fim:
        return (
            f"A edição das funções está congelada de {inicio:%d/%m/%Y} a {fim:%d/%m/%Y}, "
            "entre o ensaio e a gravação da carga da virada."
        )
    return None


def motivo_curto(motivo: str) -> bool:
    return sum(ch.isalpha() for ch in motivo) < LETRAS_MINIMAS_DO_MOTIVO


def _sem_capacidades(estado: dict[str, Any]) -> list[dict[str, Any]]:
    """O estado sem as permissões: o que a tela não edita (nome, tipo, padrão, situação, ordem, conjunto)."""
    return [{k: v for k, v in f.items() if k != "capacidades"} for f in estado.get("funcoes", [])]


def _avisos(
    gerencia: Gerencia,
    mudancas: list[dict[str, Any]],
    reservados_antes: set[str],
    gerencia_antes: bool,
    autoalteracao: bool,
) -> list[str]:
    avisos: list[str] = []
    if not mudancas:
        return avisos
    if not gerencia.ativo:
        avisos.append(
            "A gerência está inativa: ninguém ganha nem perde agora. Quem estiver lotado quando ela for reativada "
            "recebe estas permissões."
        )
    hoje = timezone.localdate()
    # A função vale pelo papel do vínculo (`capacidades_sem_cache`): só conta a lotação do papel de uma função que mudou.
    mudadas = FuncaoSetor.objects.filter(pk__in=[m["funcao_id"] for m in mudancas], padrao=True, ativa=True)
    papeis = mudadas.values_list("papel_base", flat=True)
    lotacoes = EquipeGerencia.objects.filter(gerencia=gerencia, papel__in=papeis)
    futuros = lotacoes.filter(ativo=True, valid_from__gt=hoje).count()
    if futuros:
        avisos.append(f"{futuros} lotação(ões) começa(m) depois de hoje e também recebe(m) estas permissões.")
    # Desativar a conta não encerra a lotação: reativada, a pessoa recebe o que a lista acima não mostra.
    inativos = Usuario.objects.filter(
        is_active=False, id__in=EquipeGerencia.vigentes_em().filter(pk__in=lotacoes).values("usuario_id")
    ).count()
    if inativos:
        avisos.append(
            f"{inativos} pessoa(s) inativa(s) lotada(s) aqui recebe(m) estas permissões se for(em) reativada(s)."
        )
    if grupos_dao_poder():
        avisos.append(
            "Modo de emergência ligado (os grupos também dão poder): uma permissão tirada aqui pode continuar "
            "chegando pelo grupo da pessoa."
        )
    if autoalteracao:
        avisos.append("Você está entre quem muda. O seu acesso real não muda: o superusuário passa por cima.")
    reservados_depois = {p for p in PAPEIS if lotacao_reservada(gerencia, p)}
    for papel in PAPEIS:
        tipo = _NOME_DO_TIPO[papel]
        if papel in reservados_depois - reservados_antes:
            avisos.append(
                f"Lotar como {tipo} aqui passa a ser só do superusuário: o DAT e a planilha deixam de lotar, e a "
                "lotação de quem já está nela (mudar, encerrar, reativar a conta) também passa a ser só dele."
            )
        elif papel in reservados_antes - reservados_depois:
            avisos.append(f"Lotar como {tipo} aqui deixa de ser só do superusuário.")
    gerencia_depois = gerencia_so_do_superusuario(gerencia)
    if gerencia_depois and not gerencia_antes:
        avisos.append("Ativar, desativar ou excluir esta gerência passa a ser só do superusuário.")
    elif gerencia_antes and not gerencia_depois:
        avisos.append("Ativar, desativar ou excluir esta gerência deixa de ser só do superusuário.")
    if any(set(m["ganha"]) - CAPACIDADES_DE_EVENTO for m in mudancas):
        avisos.append(
            "A permissão vale no sistema inteiro, não só neste setor: quem a recebe a usa em todas as gerências."
        )
    return avisos


def _pessoas_para_a_tela(diff: dict[str, Any], afetados: list[Usuario]) -> list[dict[str, Any]]:
    """Quem ganha e quem perde capacidade, com o nome (só para a tela do superusuário, A4) e o rótulo da permissão."""
    por_uid = {f"u{u.pk}": u for u in afetados}
    rotulo = dict(PermissaoFuncional.objects.values_list("codename", "label"))
    linhas: list[dict[str, Any]] = []
    for uid, campos in diff["pessoas"].items():
        caps = campos.get("capacidades")
        if not caps:
            continue
        usuario = por_uid[uid]
        linhas.append(
            {
                "uid": uid,
                "nome": usuario.get_full_name() or uid,  # nunca o username: é o CPF
                "superusuario": bool(usuario.is_superuser),
                "ganha": [{"codename": c, "label": rotulo.get(c, c)} for c in caps["ganha"]],
                "perde": [{"codename": c, "label": rotulo.get(c, c)} for c in caps["perde"]],
            }
        )
    return linhas


def editar_funcoes(
    gerencia_id: int,
    *,
    itens: list[dict[str, Any]] | None = None,
    restaura_versao: int | None = None,
    gravar: bool = False,
    autor: Any = None,
    motivo: str = "",
    versao_esperada: int | None = None,
    hash_previa: str | None = None,
) -> dict[str, Any]:
    """Prévia (`gravar=False`, não grava nada) ou salvar. Levanta `EdicaoRecusada` (400) ou `ConflitoDeEdicao` (409)."""
    with transaction.atomic():
        gerencia = Gerencia.objects.select_for_update().get(pk=gerencia_id)
        ultima = ultima_versao(gerencia)
        versao_de = ultima.numero if ultima is not None else None
        # Mudança por fora da versão (A11): a tela não a absorve calada, senão a auditoria diária deixa de acusá-la.
        # A saída pela tela é voltar para a última versão, que desfaz o que entrou por fora (com prévia). Ela só
        # grava permissões: diferença em nome, situação, ordem ou no conjunto de funções não tem conserto pela tela.
        if ultima is None:
            raise ConflitoDeEdicao("As funções deste setor não têm versão registrada. Confira com rbac_diff --auditar.")
        volta_para_a_ultima = restaura_versao == ultima.numero
        agora = estado_canonico(gerencia)
        if ultima.estado != agora:
            if _sem_capacidades(ultima.estado) != _sem_capacidades(agora):
                raise ConflitoDeEdicao(
                    f"As funções deste setor mudaram por fora da versão {ultima.numero}, e a diferença não é de "
                    "permissão (nome, situação, ordem ou função a mais ou a menos). A tela não desfaz isso: o "
                    "conserto é por PR. Confira com rbac_diff --auditar."
                )
            if not volta_para_a_ultima:
                raise ConflitoDeEdicao(
                    f"As funções deste setor mudaram por fora da versão {ultima.numero} (confira com rbac_diff "
                    f"--auditar). Volte para a versão {ultima.numero} pelo histórico antes de editar."
                )
        if gravar:
            congelada = congelamento_ativo()
            # A10: na janela, só voltar para a última versão, que repõe o estado registrado (o que o ensaio mediu).
            if congelada and not volta_para_a_ultima:
                raise ConflitoDeEdicao(congelada)
            if versao_esperada != versao_de:
                raise ConflitoDeEdicao("Outra pessoa salvou as funções deste setor antes. Recarregue e veja de novo.")
        if restaura_versao is not None:
            itens = itens_da_versao(gerencia, restaura_versao)
        afetados = list(
            Usuario.objects.filter(
                is_active=True,
                id__in=EquipeGerencia.vigentes_em().filter(gerencia=gerencia).values("usuario_id"),
            )
        )
        # A mesma regra da trava de lotação: o aviso sai só quando a reserva muda (gerência reservada já era).
        reservados_antes = {p for p in PAPEIS if lotacao_reservada(gerencia, p)}
        consulta = Usuario.objects.filter(pk__in=[u.pk for u in afetados])
        antes = snapshot_de_poder(consulta)
        gerencia_antes = gerencia_so_do_superusuario(gerencia)
        mudancas = aplicar_capacidades(gerencia, itens or [], repoe_registrado=volta_para_a_ultima)
        diff = diff_snapshots(antes, snapshot_de_poder(consulta))
        autoalteracao = f"u{getattr(autor, 'pk', None)}" in diff["pessoas"]
        conta = json.dumps({"mudancas": mudancas, "pessoas": diff["pessoas"]}, sort_keys=True)
        resultado: dict[str, Any] = {
            "hash": hashlib.sha256(conta.encode()).hexdigest(),
            "mudancas": mudancas,
            "pessoas": _pessoas_para_a_tela(diff, afetados),
            "avisos": _avisos(gerencia, mudancas, reservados_antes, gerencia_antes, autoalteracao),
            "autoalteracao": autoalteracao,
        }
        if not gravar:
            transaction.set_rollback(True)
            return resultado
        if not mudancas:
            raise EdicaoRecusada("Nenhuma permissão mudou.")
        if hash_previa != resultado["hash"]:
            raise ConflitoDeEdicao("A prévia mudou (alguém foi lotado ou saiu). Veja de novo quem ganha e quem perde.")
        origem = FuncoesSetorVersao.Origem.TELA if restaura_versao is None else FuncoesSetorVersao.Origem.RESTAURACAO
        # Sempre versão nova, mesmo quando voltar para a última repõe o estado dela (o conserto da mudança por fora).
        gravar_versao_se_mudou(
            gerencia, origem=origem, motivo=motivo, autor=autor, restaura_versao=restaura_versao, forcar=True
        )
        versao_para = ultima_versao(gerencia).numero  # type: ignore[union-attr]
        registrar_auditoria(
            actor=autor,
            action=AuditLog.Action.FUNCOES_SETOR_ALTERADAS,
            model_name="FuncaoSetor",
            details={
                "gerencia_id": gerencia.pk,
                "gerencia_nome": gerencia.nome,
                "versao_de": versao_de,
                "versao_para": versao_para,
                "restaura_versao": restaura_versao,
                "motivo": motivo,
                "fonte": settings.RBAC_FONTE,
                "autoalteracao": autoalteracao,
                "mudancas": mudancas,
                "pessoas": diff["pessoas"],
            },
            imediato=True,  # na mesma transação da versão: não existe versão sem o registro
        )
        return {**resultado, "versao": versao_para}
