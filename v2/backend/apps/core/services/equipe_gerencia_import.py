"""
Service para importacao de EquipeGerencia via upload.

Padrao: dry_run + (gerencia, usuario, papel) para idempotencia.

Colunas esperadas (flexiveis):
- setor / gerencia (obrigatorio): nome do setor
- papel / funcao (obrigatorio): GERENTE, COORDENADOR, APOIO, FORMADOR, EQUIPE (Equipe administrativa)
- usuario_cpf / cpf (opcional)
- usuario_email / email (opcional)
- usuario_nome / nome (opcional)
- coordenador_supervisor (opcional, obrigatorio apenas para papel APOIO)
- ativo (opcional): se a atribuicao esta ativa (default: True)

Anti-escalada (PR B1): GERENTE vigente na gerencia `GERENCIA_APROVADORA_NOME` aprova
solicitacoes. O import NUNCA cria nem reativa esse vinculo (pendencia
`vinculo_aprovador_bloqueado`); desativar continua permitido. Conceder = formulario de
usuario (superuser, auditado).

Lotacao com pacote (ADR-020, PR A): EQUIPE ou GERENTE numa gerencia cujo perfil tem pacote
nao vazio dara as capacidades do pacote (PR B). O import tambem nunca cria nem reativa esse
vinculo (pendencia `vinculo_com_pacote_bloqueado`). SSOT: `vinculo_exige_superusuario`. O nome
reservado (`PERFIL_PERMITIDO`) trava mesmo antes de o perfil ser gravado, e na SPE todo papel trava.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

import pandas as pd

from apps.core.imports.normalization import norm_text, normalize_active_flag, normalize_blank, normalize_cpf_digits
from apps.core.imports.row_errors import registrar_erro_import
from apps.core.models import EquipeGerencia, Gerencia, Usuario
from apps.core.pii import redact_cpf, redact_login_identifier
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.services.funcoes_setor import funcao_da_poder_administrativo, funcoes_com_poder_administrativo
from apps.core.services.rbac_pacotes import PACOTE, PAPEIS_COM_PACOTE, PERFIL_PERMITIDO
from apps.core.services.resolvers import resolve_user_by_email, resolve_user_by_name
from apps.core.validators import is_valid_cpf

logger = logging.getLogger(__name__)

# Mapeamento de nomes de setor -> nome_setor canonico
SETOR_MAPPING = {
    "Superintendência": "Superintendência",
    "Super": "Superintendência",
    "SUPER": "Superintendência",
    "Brincando e Aprendendo": "Brincando e Aprendendo",
    "Brincando": "Brincando e Aprendendo",
    "ACerta": "ACerta",
    "Acerta": "ACerta",
    "ACERTA": "ACerta",
    "Fluir das Emoções": "Fluir",
    "Fluir": "Fluir",
    "FLUIR": "Fluir",
    "Vidas": "Vidas",
    "VIDAS": "Vidas",
    # Vidas L/M/C e Avançando Juntos são equipes da gerência Vidas (decisão do dono, 14/10).
    "Vidas L": "Vidas",
    "Vidas M": "Vidas",
    "Vidas C": "Vidas",
    "Avançando Juntos": "Vidas",
    "A Cor da Gente": "A Cor da Gente",
    "Sou da Paz": "Sou da Paz",
    "Educação Financeira": "Educação Financeira",
    "Ed Financeira": "Educação Financeira",
    "Ler, Ouvir e Contar": "Ler, Ouvir e Contar",
    "Ler Ouvir e Contar": "Ler, Ouvir e Contar",
    "IDEB10": "IDEB10",
    "My Companion": "My Companion",
}
# O mesmo de-para sem maiúscula nem acento: "VIDAS L", "Avancando juntos" e "brincando" não podem cair
# nas gerências antigas inativas que o catálogo guarda com o rótulo cru ("Vidas L", "Brincando").
_SETOR_MAPPING_NORM = {norm_text(k): v for k, v in SETOR_MAPPING.items()}

# Mapeamento de nome de papel -> papel canonico
PAPEL_MAPPING = {
    "Gerentes": "GERENTE",
    "Gerente": "GERENTE",
    "GERENTE": "GERENTE",
    "Coordenadores": "COORDENADOR",
    "Coordenador": "COORDENADOR",
    "COORDENADOR": "COORDENADOR",
    "Apoio de Coordenação": "APOIO",
    "Apoio": "APOIO",
    "APOIO": "APOIO",
    "Formadores": "FORMADOR",
    "Formador": "FORMADOR",
    "FORMADOR": "FORMADOR",
    "Equipe administrativa": "EQUIPE",
    "EQUIPE ADMINISTRATIVA": "EQUIPE",
    "Equipe": "EQUIPE",
    "EQUIPE": "EQUIPE",
}


def import_equipe_gerencia_from_file(*, path: str, dry_run: bool = True) -> dict[str, Any]:
    """
    Importa equipe/gerencia de CSV/XLSX.

    Returns:
        {
            "stats": {"created": N, "updated": N, "unchanged": N, "skipped": {...},
                      "gerencias_created": N, "gerencias_existing": N},
            "pendencias": {"setor_missing": [...], "papel_missing": [...], "usuario_not_found": [...],
                           "apoio_supervisor_missing": [...], "outros": [...]},
            "dry_run": bool,
            "file": str
        }
    """
    stats: dict[str, Any] = {
        "created": 0,
        "updated": 0,
        "unchanged": 0,
        "skipped": {
            "setor_missing": 0,
            "papel_missing": 0,
            "usuario_not_found": 0,
            "apoio_supervisor_missing": 0,
            "vinculo_aprovador_bloqueado": 0,
            "vinculo_com_pacote_bloqueado": 0,
            "other": 0,
        },
        "gerencias_created": 0,
        "gerencias_existing": 0,
    }
    pendencias: dict[str, list[dict[str, Any]]] = {
        "setor_missing": [],
        "papel_missing": [],
        "usuario_not_found": [],
        "apoio_supervisor_missing": [],
        "vinculo_aprovador_bloqueado": [],
        "vinculo_com_pacote_bloqueado": [],
        "outros": [],
    }

    rows = _load_file(path)

    # ASQ-016: savepoint-per-row. Outer atomic still owns the dry-run
    # rollback; inner atomic isolates one bad row from the rest.
    with transaction.atomic():
        for idx, row in enumerate(rows, start=1):
            try:
                with transaction.atomic():  # savepoint
                    _process_row(row, idx, stats, pendencias)
            except Exception:
                stats["skipped"]["other"] += 1
                pendencias["outros"].append(
                    {
                        "linha": idx,
                        "erro": registrar_erro_import(importer="equipe_gerencia", linha=idx),
                        "row": redact_cpf(str(row)),
                    }
                )

        if dry_run:
            transaction.set_rollback(True)

    return {
        "stats": stats,
        "pendencias": pendencias,
        "dry_run": dry_run,
        "file": path,
    }


def _load_file(path: str) -> list[dict[str, Any]]:
    """Carrega CSV ou XLSX com headers flexiveis."""
    file_path = Path(path)

    if not file_path.exists():
        raise FileNotFoundError(f"Arquivo nao encontrado: {file_path}")

    suffix = file_path.suffix.lower()

    if suffix == ".csv":
        df = pd.read_csv(file_path, dtype=str, encoding="utf-8-sig")
    else:
        df = pd.read_excel(file_path, dtype=str)

    df = df.fillna("")
    df = df.dropna(how="all")

    rows = []
    for _, row in df.iterrows():
        normalized = _normalize_row(row)
        rows.append(normalized)

    return rows


def _normalize_row(row: Any) -> dict[str, Any]:
    """Normaliza headers do arquivo para padrao interno."""
    normalized: dict[str, Any] = {}

    row_dict = row.to_dict()
    lower_map = {str(k).strip().lower(): v for k, v in row_dict.items()}

    # Setor / Gerencia
    for key in ["setor", "gerencia", "gerência", "nome_setor", "setor_nome"]:
        if key in lower_map:
            normalized["setor"] = normalize_blank(lower_map[key])
            break
    else:
        normalized["setor"] = ""

    # Papel / Funcao
    for key in ["papel", "funcao", "função", "role", "cargo"]:
        if key in lower_map:
            normalized["papel"] = normalize_blank(lower_map[key])
            break
    else:
        normalized["papel"] = ""

    # Usuario identificadores
    for key in ["usuario_cpf", "cpf", "documento", "doc"]:
        if key in lower_map:
            normalized["usuario_cpf"] = normalize_blank(lower_map[key])
            break
    else:
        normalized["usuario_cpf"] = ""

    for key in ["usuario_email", "email", "e-mail"]:
        if key in lower_map:
            normalized["usuario_email"] = normalize_blank(lower_map[key])
            break
    else:
        normalized["usuario_email"] = ""

    for key in ["usuario_nome", "nome", "nome_completo", "usuario"]:
        if key in lower_map:
            normalized["usuario_nome"] = normalize_blank(lower_map[key])
            break
    else:
        normalized["usuario_nome"] = ""

    # Coordenador supervisor (apenas para APOIO)
    for key in ["coordenador_supervisor", "supervisor", "coordenador"]:
        if key in lower_map:
            normalized["coordenador_supervisor"] = normalize_blank(lower_map[key])
            break
    else:
        normalized["coordenador_supervisor"] = ""

    # Status ativo
    for key in ["ativo", "is_active", "active", "status"]:
        if key in lower_map:
            normalized["is_active"] = normalize_active_flag(lower_map[key])
            break
    else:
        normalized["is_active"] = True

    return normalized


def _generate_gerencia_nome(nome_setor: str) -> str:
    """Gera nome de gerencia baseado no setor."""
    mapping = {
        "Superintendência": "SUPERINTENDENCIA",
        "Brincando e Aprendendo": "GERENCIA BRINCANDO",
        "ACerta": "GERENCIA ACERTA",
        "Fluir": "GERENCIA FLUIR",
        "Vidas": "GERENCIA VIDAS",
        "A Cor da Gente": "GERENCIA A COR DA GENTE",
        "Sou da Paz": "GERENCIA SOU DA PAZ",
        "Educação Financeira": "GERENCIA ED FINANCEIRA",
        "Ler, Ouvir e Contar": "GERENCIA LER OUVIR E CONTAR",
        "Avançando Juntos": "GERENCIA AVANCANDO JUNTOS",
        "IDEB10": "GERENCIA IDEB10",
        "My Companion": "GERENCIA MY COMPANION",
    }
    return mapping.get(nome_setor, f"GERENCIA {nome_setor.upper()}")


def _resolve_gerencia_status(nome_setor: str) -> tuple[str, Gerencia | None]:
    """Resolve uma Gerencia EXISTENTE pelo setor/nome, com o status. NÃO cria (fail-closed, #1615).

    Ordem de match: nome_setor canônico → nome == setor → nome == nome-gerado → nome_setor == rótulo
    cru (o catálogo guarda "Brincando", que o de-para leva a "Brincando e Aprendendo"; o de-para vem
    antes para "Avançando Juntos" ir à Vidas). O de-para ignora maiúscula e acento. O catálogo de gerências
    é SSOT semeado; a planilha resolve contra ele, não provisiona unidade nova por rótulo.

    A cadeia para no primeiro degrau em que alguma gerência casa, ativa ou inativa, como o `.first()` antigo
    (#1658). Lotação dá poder, então a regra só pode reduzir o que a antiga ligava: a ativa sozinha no degrau =
    `matched`; só inativas = `inactive` (com a gerência quando é uma só); 2 ou mais com alguma ativa =
    `ambiguous`, sem escolher nenhuma. A ativa de um degrau posterior nunca vence a inativa de um anterior.
    Nada casa = `none`.
    """
    rotulo = nome_setor
    nome_setor = _SETOR_MAPPING_NORM.get(norm_text(nome_setor), nome_setor)
    degraus = (
        Q(nome_setor__iexact=nome_setor),
        Q(nome__iexact=nome_setor),
        Q(nome__iexact=_generate_gerencia_nome(nome_setor)),
        Q(nome_setor__iexact=rotulo),
    )
    for degrau in degraus:
        candidatas = list(Gerencia.objects.filter(degrau).order_by("-ativo", "pk")[:2])
        if not candidatas:
            continue
        if len(candidatas) == 1:
            return ("matched" if candidatas[0].ativo else "inactive"), candidatas[0]
        if not any(g.ativo for g in candidatas):
            return "inactive", None
        logger.warning("Gerencia ambigua no catalogo: %s", sorted(f"g{g.pk}" for g in candidatas))
        return "ambiguous", None
    return "none", None


def _resolve_gerencia(nome_setor: str) -> Gerencia | None:
    """Gerência de `_resolve_gerencia_status`: a ativa única ou a inativa única; ambígua ou miss = None, para o
    chamador tratar como pendência."""
    return _resolve_gerencia_status(nome_setor)[1]


def is_vinculo_aprovador(gerencia: Gerencia, papel: str) -> bool:
    """True se (gerencia, papel) confere poder de aprovar solicitacoes (PR B1)."""
    return papel == "GERENTE" and gerencia.nome == GERENCIA_APROVADORA_NOME


# PR 2-b da Integra (24/11/2026): na SPE nenhum papel entra por import. Ela nao tem projeto nem formador, e o
# papel de campo traria os direitos de evento e as telas de escopo do papel; lotar nela, em qualquer papel, e so
# do superusuario, como na tela (`gerencia_reservada`). Nas outras gerencias com pacote vale o D3.
_PERFIS_SEM_IMPORT: frozenset[str] = frozenset({"SPE"})


def _perfil_da_trava(gerencia: Gerencia) -> str:
    """Perfil que a trava dos importadores considera: o gravado ou, com PADRAO, o que o nome reservado vai
    receber (`PERFIL_PERMITIDO`). Sem isso, o vinculo importado antes do perfil ganharia o pacote depois."""
    perfil = str(gerencia.perfil)
    if perfil == Gerencia.Perfil.PADRAO:
        return PERFIL_PERMITIDO.get(gerencia.nome, perfil)
    return perfil


def vinculo_exige_superusuario(gerencia: Gerencia, papel: str) -> bool:
    """True se (gerencia, papel) da poder: aprovador (PR B1) ou pacote do perfil (ADR-020, D3).

    Cobre o que da poder: FORMADOR, COORDENADOR e APOIO nao recebem pacote, e perfil de pacote vazio
    (PADRAO, APROVACAO) nao trava ninguem. O perfil vale pelo nome reservado mesmo antes de gravado
    (`_perfil_da_trava`), e na SPE todo papel trava (`_PERFIS_SEM_IMPORT`). Os importadores nunca criam
    nem reativam esse vinculo; quem concede e o superusuario.

    LIB-64 PR 3 (D3 como dado, decisao A3 de 02/12/2026): tambem a funcao do papel nesta gerencia com poder
    administrativo (`funcao_da_poder_administrativo`), mesmo em gerencia comum. So aperta.
    """
    perfil = _perfil_da_trava(gerencia)
    return (
        is_vinculo_aprovador(gerencia, papel)
        or perfil in _PERFIS_SEM_IMPORT
        or (papel in PAPEIS_COM_PACOTE and bool(PACOTE.get(perfil)))
        or funcao_da_poder_administrativo(gerencia, papel)
    )


def gerencia_reservada(gerencia: Gerencia) -> bool:
    """True se lotar nesta gerência, em qualquer papel, é só do superusuário (decisão do dono de 17/10/2026).

    Perfil diferente de PADRAO e APROVACAO (DAT, Controle, Diretoria) ou nome em `PERFIL_PERMITIDO` (vale
    para a gerência que vai ganhar perfil, mesmo antes de ganhá-lo).
    """
    return str(gerencia.perfil) not in ("PADRAO", "APROVACAO") or gerencia.nome in PERFIL_PERMITIDO


def gerencia_so_do_superusuario(gerencia: Gerencia) -> bool:
    """True se ativar, desativar ou excluir a gerência é só do superusuário (LIB-64 PR 2, decisões do dono de
    30/11 e 01/12/2026): as reservadas (`gerencia_reservada`) e a aprovadora (Superintendência). Desde o LIB-64 PR 3,
    também a que tem função com poder administrativo: reativá-la daria esse poder a quem está lotado nela."""
    return (
        gerencia_reservada(gerencia)
        or gerencia.nome == GERENCIA_APROVADORA_NOME
        or funcao_da_poder_administrativo(gerencia)
    )


def lotacao_reservada(gerencia: Gerencia, papel: str) -> bool:
    """True se o vínculo (gerencia, papel) só o superusuário grava: gerência reservada ou GERENTE na aprovadora.

    O DAT (`manage_lotacao_comum`) lota em todo o resto pela tela de Usuários. Desde o LIB-64 PR 3, também a função
    do papel com poder administrativo (D3 como dado).
    """
    return (
        gerencia_reservada(gerencia)
        or is_vinculo_aprovador(gerencia, papel)
        or funcao_da_poder_administrativo(gerencia, papel)
    )


def travar_gerencia(gerencia: Gerencia) -> None:
    """Trava a linha da gerência até o fim da transação. Quem grava vínculo chama antes de decidir se ele é reservado:
    `editar_funcoes` trava a mesma linha, então a decisão espera a edição das funções confirmar e lê o poder já
    gravado (corrida com a A3). Exige transação aberta."""
    Gerencia.objects.select_for_update().get(pk=gerencia.pk)


def travar_gerencias_de(usuario: Any, *outras: Gerencia) -> None:
    """`travar_gerencia` para as gerências dos vínculos vigentes de `usuario` e as `outras` (o destino), numa consulta
    em ordem de id (duas transações não se travam em ordem trocada). Quem muda, encerra ou reativa a lotação chama antes
    de decidir de novo. Exige transação aberta."""
    ids = set(EquipeGerencia.vigentes_em().filter(usuario=usuario).values_list("gerencia_id", flat=True))
    list(Gerencia.objects.select_for_update().filter(pk__in=ids | {g.pk for g in outras}).order_by("pk"))


def tem_lotacao_reservada(usuario: Any) -> bool:
    """True se `usuario` tem vínculo VIGENTE reservado: a lotação dele (inclusive encerrar) é só do superusuário."""
    vigentes = EquipeGerencia.vigentes_em().filter(usuario=usuario).select_related("gerencia")
    if any(gerencia_reservada(v.gerencia) or is_vinculo_aprovador(v.gerencia, v.papel) for v in vigentes):
        return True
    # Função com poder: uma consulta por pessoa, não uma por vínculo (a lista de Usuários chama isto por linha).
    funcao = funcoes_com_poder_administrativo().filter(
        gerencia_id=OuterRef("gerencia_id"), papel_base=OuterRef("papel")
    )
    return vigentes.filter(Exists(funcao)).exists()


def reativar_e_so_do_superusuario(usuario: Any, *, travar: bool = False) -> bool:
    """True se a conta inativa tem vínculo VIGENTE numa função com poder administrativo de gerência comum (A3).

    Desativar a conta não encerra a lotação: reativá-la dá esse poder, que só o superusuário concede, e a prévia das
    funções não mostrou a pessoa (filtra ativos). As contas reservadas pelo perfil ou aprovadoras o DAT reativa (S4,
    decisão do dono de 16/10/2026). Só a reativação chama isto: uma consulta por vínculo basta.

    `travar=True` (quem grava, dentro da transação): decide com as gerências travadas (`travar_gerencias_de`), a
    mesma linha que `editar_funcoes` trava, para não reativar quem está numa função que acabou de ganhar poder.
    """
    if travar:
        travar_gerencias_de(usuario)
    vigentes = EquipeGerencia.vigentes_em().filter(usuario=usuario).select_related("gerencia")
    return any(
        not gerencia_reservada(v.gerencia) and funcao_da_poder_administrativo(v.gerencia, v.papel) for v in vigentes
    )


def motivo_vinculo_bloqueado(gerencia: Gerencia, papel: str) -> str:
    """Chave da pendencia/reject_reason de um vinculo que `vinculo_exige_superusuario` recusa."""
    return "vinculo_aprovador_bloqueado" if is_vinculo_aprovador(gerencia, papel) else "vinculo_com_pacote_bloqueado"


def _resolve_usuario(cpf: str, email: str, nome: str) -> Usuario | None:
    """Resolve usuario por CPF > email > nome.

    CPF válido (dígito verificador) sem cadastro devolve None, sem cair para e-mail nem nome (#1658, decisão do
    dono de 07/11/2026, a mesma regra do #2035 na participação): lotação dá poder e o homônimo não herda a linha.
    CPF de dígito errado continua caindo para e-mail e nome."""
    cpf_norm = normalize_cpf_digits(cpf)
    if cpf_norm:
        user = Usuario.objects.filter(cpf=cpf_norm).first()
        if user:
            return user
        if is_valid_cpf(cpf_norm):
            return None

    if email:
        user = resolve_user_by_email(email)
        if user:
            return user

    if nome:
        user = resolve_user_by_name(nome)
        if user:
            return user

    return None


def _resolve_usuario_from_value(value: str) -> Usuario | None:
    """Resolve usuario a partir de um unico valor (cpf/email/nome)."""
    if not value:
        return None

    value = value.strip()
    if not value:
        return None

    if "@" in value:
        return resolve_user_by_email(value)

    digits = normalize_cpf_digits(value)
    if len(digits) >= 11:
        user = Usuario.objects.filter(cpf=digits).first()
        if user:
            return user

    return resolve_user_by_name(value)


def _resolve_papel(raw: str) -> str:
    if not raw:
        return ""
    if raw in PAPEL_MAPPING:
        return PAPEL_MAPPING[raw]
    # Normalizar por upper
    upper = raw.upper()
    if upper in PAPEL_MAPPING:
        return PAPEL_MAPPING[upper]
    return upper


def _process_row(
    row: dict[str, Any],
    linha_num: int,
    stats: dict[str, Any],
    pendencias: dict[str, list[dict[str, Any]]],
) -> None:
    """Processa um registro de equipe/gerencia."""
    setor_raw = row.get("setor", "").strip()
    papel_raw = row.get("papel", "").strip()

    if not setor_raw:
        stats["skipped"]["setor_missing"] += 1
        pendencias["setor_missing"].append({"linha": linha_num, "erro": "Setor/gerencia ausente"})
        return

    if not papel_raw:
        stats["skipped"]["papel_missing"] += 1
        pendencias["papel_missing"].append({"linha": linha_num, "erro": "Papel/funcao ausente"})
        return

    setor = SETOR_MAPPING.get(setor_raw) or setor_raw
    papel = _resolve_papel(papel_raw)

    if papel not in {"GERENTE", "COORDENADOR", "APOIO", "FORMADOR", "EQUIPE"}:
        stats["skipped"]["papel_missing"] += 1
        pendencias["papel_missing"].append(
            {"linha": linha_num, "erro": f"Papel invalido: {papel_raw}", "papel": papel_raw}
        )
        return

    # #1615: resolve-only. O import NÃO cria Gerencia por rótulo (catálogo é SSOT semeado);
    # miss → pendência para decisão humana (cadastrar a unidade OU corrigir a grafia da planilha).
    gerencia = _resolve_gerencia(setor)
    if not gerencia:
        stats["skipped"]["setor_missing"] += 1
        pendencias["setor_missing"].append(
            {"linha": linha_num, "erro": "Gerencia nao encontrada no catalogo (nao criada por rotulo)", "setor": setor}
        )
        return
    stats["gerencias_existing"] += 1

    usuario = _resolve_usuario(
        row.get("usuario_cpf", "").strip(),
        row.get("usuario_email", "").strip(),
        row.get("usuario_nome", "").strip(),
    )
    if not usuario:
        stats["skipped"]["usuario_not_found"] += 1
        pendencias["usuario_not_found"].append(
            {
                "linha": linha_num,
                "setor": setor,
                "papel": papel,
                # D15: a tela imprime o ensaio; sem CPF em nenhuma grafia, nem no e-mail de reserva.
                "usuario_nome": redact_cpf(row.get("usuario_nome", "").strip()),
                "usuario_email": redact_cpf(row.get("usuario_email", "").strip()),
                "usuario_cpf": redact_login_identifier(row.get("usuario_cpf", "").strip()),
            }
        )
        return

    supervisor: Usuario | None = None
    if papel == "APOIO":
        supervisor_val = row.get("coordenador_supervisor", "").strip()
        supervisor = _resolve_usuario_from_value(supervisor_val) if supervisor_val else None
        if not supervisor:
            stats["skipped"]["apoio_supervisor_missing"] += 1
            pendencias["apoio_supervisor_missing"].append(
                {
                    "linha": linha_num,
                    "setor": setor,
                    "usuario_nome": redact_cpf(row.get("usuario_nome", "").strip()),
                    "erro": "APOIO requer coordenador_supervisor valido",
                }
            )
            return

    is_active = bool(row.get("is_active", True))
    hoje = timezone.localdate()

    existing = EquipeGerencia.objects.filter(gerencia=gerencia, usuario=usuario, papel=papel).first()

    # PR B1 + ADR-020 (anti-escalada): criar ou reativar vinculo que da poder fica fora do import.
    travar_gerencia(gerencia)
    if is_active and vinculo_exige_superusuario(gerencia, papel) and not (existing and existing.ativo):
        motivo = motivo_vinculo_bloqueado(gerencia, papel)
        stats["skipped"][motivo] += 1
        pendencias[motivo].append(
            {
                "linha": linha_num,
                "setor": setor,
                "papel": papel,
                "erro": (
                    "Vinculo que da poder de aprovar so e concedido pelo cadastro de usuario (superuser)."
                    if motivo == "vinculo_aprovador_bloqueado"
                    else "Vinculo nesta gerencia (pacote do setor) so e concedido pelo superusuario."
                ),
            }
        )
        return

    if existing:
        updated = False
        update_fields = []

        if papel == "APOIO" and supervisor and existing.coordenador_supervisor_id != supervisor.id:
            existing.coordenador_supervisor = supervisor
            updated = True
            update_fields.append("coordenador_supervisor")

        if existing.ativo != is_active:
            existing.ativo = is_active
            # Vigência (janela única): inativar fecha em `hoje`; reativar reabre
            # a MESMA linha (valid_to=None). `valid_from` (a entrada) fica intocado.
            existing.valid_to = None if is_active else hoje
            updated = True
            update_fields.append("ativo")
            update_fields.append("valid_to")  # senão o save(update_fields=) não grava

        if updated:
            existing.save(update_fields=update_fields)
            stats["updated"] += 1
        else:
            stats["unchanged"] += 1
        return

    EquipeGerencia.objects.create(
        gerencia=gerencia,
        usuario=usuario,
        papel=papel,
        coordenador_supervisor=supervisor,
        ativo=is_active,
        valid_from=hoje,
        valid_to=None if is_active else hoje,
    )
    stats["created"] += 1
