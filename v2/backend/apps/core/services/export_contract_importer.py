"""
Importer dedicado do export-contract (skeleton seguro).

Princípios de segurança:
- **dry-run por padrão** (`apply=False`): só classifica, nunca escreve.
- **`apply=True` exige allowlist** (`allow=(...)`); sem allowlist → `apply_blocked`, nada escrito.
- **modo `create-only`**: na escrita, só insere `would_create`; nunca faz update.
- **never-overwrite de campos protegidos**: se um registro existe e diverge num campo protegido
  (`Solicitacao.status`, `Formacao.data_formacao`, `Acompanhamento.data_acompanhamento/realizado`),
  classifica como `protected_diff` e deixa para decisão humana (nunca sobrescreve).
- **modo `virada`** (carga única, plano de 16/10/2026): o evento existente que ninguém mexeu pela tela
  recebe projeto (só pela disciplina), data e hora, formadores e status da planilha; a exceção ao campo
  protegido é só cancelado → reprovado e a reaprovação (SUPER aprovado com mudança material → pendente).
  Nunca aprova e nunca chama o Google. A adoção do Event ID (`gcal_adocao`) roda à parte, depois do A5,
  e só grava o id que o `conferir_gcal_adocao` conferiu no Google (decisão D63).

Primeira fatia implementada (master, baixo risco): `dat_area`, `municipio`, `projeto_geral`.
Demais entidades → `not_implemented` (contagem reportada, sem processamento).

NÃO importa dados reais por padrão. Sem PII no relatório (só counts/nomes de entidade).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false, reportPrivateUsage=false

from __future__ import annotations

import csv
import json
import os
import re
import unicodedata
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.contrib.auth.models import Group
from django.db import transaction
from django.utils import timezone

from apps.core.constants import ALLOWED_USER_GROUPS
from apps.core.imports.hashing import stable_import_hash
from apps.core.imports.normalization import normalize_cpf_digits
from apps.core.models import (
    Acompanhamento,
    AuditLog,
    AvailabilityBlock,
    DATAcao,
    DATArea,
    DATCadastro,
    DATCompra,
    DATCoordenador,
    DATRegistro,
    Deslocamento,
    EquipeGerencia,
    Formacao,
    Gerencia,
    Municipio,
    Participation,
    PlanoFormacoes,
    Produto,
    Projeto,
    ProjetoGeral,
    Prova,
    Solicitacao,
    TipoEvento,
    Usuario,
)
from apps.core.models.solicitacao import HISTORICO_ATE
from apps.core.rbac.helpers import fluxo_super_fora_da_superintendencia
from apps.core.services.bloqueios_import import _FORMADOR_CUTOFF
from apps.core.services.compra_elegibilidade import par_liberado, produto_cabe_na_compra
from apps.core.services.dat_codigos import recompute_all
from apps.core.services.dat_registro_split import split_dat_registros
from apps.core.services.equipe_gerencia_import import (
    PAPEL_MAPPING,
    _resolve_gerencia_status,
    _resolve_usuario,
    gerencia_reservada,
    motivo_vinculo_bloqueado,
    travar_gerencia,
    vinculo_exige_superusuario,
)
from apps.core.services.evento_de_formacao import eh_tipo_de_formacao, numero_da_formacao
from apps.core.services.evento_sem_projeto import tipo_exige_projeto
from apps.core.services.eventos_import import _compute_external_hash
from apps.core.services.export_contract_projeto_resolver import (
    build_projeto_index,
    projeto_geral_index,
    projetos_do_agrupador,
    resolve_projeto_agenda,
    resolve_projeto_export,
)
from apps.core.services.resolvers import resolve_user_by_email, resolve_user_by_name
from apps.core.services.solicitacao_create import resolve_initial_status
from apps.core.services.solicitacao_projetos import (
    SEPARADOR_DOS_PROJETOS,
    combo_nao_permitido,
    ids_dos_projetos,
    par_de_projetos_invalido,
    projetos_do_evento,
)
from apps.core.utils.cache_utils import invalidate_availability_cache
from apps.core.validators import CPF_ABSENT, CPF_INVALID, classify_cpf, is_valid_cpf

# Campos protegidos por entidade — NUNCA sobrescrever em update (decisão humana).
PROTECTED_FIELDS: dict[str, set[str]] = {
    "solicitacao": {"status"},
    "formacao": {"data_formacao"},
    "acompanhamento": {"data_acompanhamento", "realizado"},
}

# Ordem canônica (master → operacional). IMPLEMENTED = fatia atual.
ENTITY_ORDER = [
    "municipio",
    "projeto_geral",
    "projeto",
    "produto",
    "usuario",
    "gerencia",
    "equipe_gerencia",
    "tipo_evento",
    "dat_area",
    "dat_coordenador",
    "solicitacao",
    "participation",
    "availability_block",
    "deslocamento",
    "dat_registro",
    "dat_cadastro",
    "dat_acao",
    "dat_compra",
    "plano_formacao",
    "formacao",
    "acompanhamento",
    "prova",
]
IMPLEMENTED = {
    "dat_area",
    "municipio",
    "projeto_geral",
    "projeto",
    "produto",
    "usuario",
    "tipo_evento",
    "gerencia",
    "equipe_gerencia",
    "dat_coordenador",
    "dat_acao",
    "plano_formacao",
    "dat_registro",
    "dat_cadastro",
    "dat_compra",
    "solicitacao",
    "participation",
    "formacao",
    "acompanhamento",
    "prova",
    "availability_block",
    "deslocamento",
    # Sem CSV próprio: lê o solicitacao.csv, só no modo `virada`, depois da carga e do A5.
    "gcal_adocao",
}
# Escrivíveis = subconjunto de IMPLEMENTED com apply REAL. `gerencia` classifica mas não tem handler
# (silent-0) → `--allow-entity gerencia` é erro (CR-03), não "applied=0" calado. `produto` grava desde o
# lote E2 (07/11/2026): só o produto real, create-only (`_plano_produto`).
APPLIABLE = IMPLEMENTED - {"gerencia"}

# Papel canonico (PAPEL_MAPPING) -> nome do Django Group (FUNCAO_GROUPS). Fonte do papel no
# import de usuario: equipe_gerencia.papel (primaria, por CPF) -> usuario.cargo (fallback).
# NUNCA default Coordenador — conceder poder de criar solicitacao exige papel explicito.
_PAPEL_TO_GROUP: dict[str, str] = {
    "GERENTE": "Gerente",
    "COORDENADOR": "Coordenador",
    "APOIO": "Apoio de Coordenação",
    "FORMADOR": "Formador",
}
# Papéis canônicos válidos de EquipeGerencia (NK inclui o papel; fora disto = would_reject).
# EQUIPE ("Equipe administrativa", #2094) grava o vínculo e nada mais: fica fora de
# _PAPEL_TO_GROUP, então nunca dá grupo, e não abre escopo (EquipeGerencia.vigentes_com_escopo_em).
_EQUIPE_PAPEIS = frozenset(_PAPEL_TO_GROUP) | {EquipeGerencia.PAPEL_EQUIPE}
# Papéis que põem a pessoa como alvo de bloqueio da carga (#1643): os da tela Bloqueios, G/C/A + FORMADOR.
_PAPEIS_DA_TELA_BLOQUEIOS = EquipeGerencia.PAPEIS_DE_ATUACAO | {"FORMADOR"}

# Rótulo de equipe que não é gerência: a linha não lota ninguém (decisão do dono, 14/10). Comparado
# por `_norm`, então cobre "Outros" e o `gerencia_norm` "OUTROS".
_SETORES_SEM_LOTACAO = frozenset({"OUTROS"})

# Tipos válidos de Acompanhamento (choices do model, sem CheckConstraint no BD → guard no importer).
_ACOMPANHAMENTO_TIPOS = frozenset({"primeiro", "segundo"})

# Guardrail: colunas do CSV que cada handler DE FATO consome. O classify reporta em `ignored_fields`
# o que chega no contrato mas não é lido — pra nenhum dado cair calado (sugestão do sheets.banco).
# Inclui os aliases aceitos na leitura. Entidade sem entrada aqui não reporta ignorados (ainda).
_CONSUMED_FIELDS: dict[str, frozenset[str]] = {
    "equipe_gerencia": frozenset(
        {
            "gerencia",
            "setor",
            "usuario_cpf",
            "cpf",
            "usuario_email",
            "email",
            "usuario_nome",
            "nome",
            "papel",
            "setor_canonico",
        }
    ),
    "projeto": frozenset(
        {"projeto", "nome", "projeto_geral", "fluxo", "codigo", "descricao", "ativo", "setor", "sem_operacao"}
    ),
    "solicitacao": frozenset(
        {
            "municipio",
            "uf",
            "projeto",
            "tipo_evento",
            "data",
            "hora_inicio",
            "hora_fim",
            "segmento",
            "segmento_norm",
            "segmento_norm_confianca",
            "encontro",
            "coord_acompanha",
            "coordenador",
            "coordenador_cpf",
            "solicitante_cpf",
            "solicitante_email",
            "solicitante_procedencia",
            "linha_completa",
            "is_online",
            "evento_id",
            "evento_id_origem",
            "evento_hash_natural",
            "disciplina",
            "cancelado",
            "evento_ids_anteriores",
            # lidos pela marca `publicado_fora_do_sistema` e pela adoção do Event ID (`gcal_adocao`)
            "na_agenda_google",
            "external_event_id",
            "external_event_id_confianca",
            # #2036: evento de dois projetos (array JSON; `_conjunto_da_linha`)
            "projetos",
        }
    ),
    "participation": frozenset(
        {
            "evento_id",
            "evento_hash_natural",
            "usuario",
            "usuario_cpf",
            "usuario_email",
            "email",
            "convidados_emails",
            "match_procedencia",
            "role",
        }
    ),
    "formacao": frozenset(
        {"municipio", "uf", "projeto", "ano", "numero_formacao", "data_formacao", "carga_horaria", "modalidade"}
    ),
    "acompanhamento": frozenset({"municipio", "uf", "projeto", "ano", "tipo", "data_acompanhamento"}),
    "prova": frozenset({"municipio", "uf", "projeto", "ano", "numero_prova", "data_prova", "marcado"}),
    "availability_block": frozenset({"usuario_cpf", "inicio", "fim", "tipo", "motivo"}),
    "deslocamento": frozenset({"usuario_cpf", "origem", "destino", "start_date", "end_date", "observacao"}),
}

# CON-12: colunas sem as quais a carga muda de sentido calada (cada `r.get(col) or ""` vira vazio). Com uma
# delas faltando no cabeçalho, o relatório aponta em `contrato_faltando` e nada é gravado. Coluna a mais não
# é falta (vai para `ignored_fields`).
_COLUNAS_OBRIGATORIAS: dict[str, tuple[str, ...]] = {
    "usuario": ("cpf", "email", "nome_completo"),
    "solicitacao": (
        "evento_id",
        "municipio",
        "uf",
        "projeto",
        "disciplina",
        "tipo_evento",
        "data",
        "hora_inicio",
        "hora_fim",
        "segmento",
        "solicitante_cpf",
        "cancelado",
        "evento_ids_anteriores",
        "linha_completa",
        "na_agenda_google",
        "external_event_id",
        "projetos",
    ),
    "participation": ("evento_id", "role", "usuario_cpf", "match_procedencia", "usuario", "usuario_email"),
}
# O create-only aceita o solicitacao.csv e o participation.csv antigos; só a virada exige as colunas deles.
_OBRIGATORIAS_SO_NA_VIRADA = frozenset({"solicitacao", "participation"})


def _resolve_papel(raw: str | None) -> str:
    """Nome de papel bruto -> canonico (GERENTE/COORDENADOR/APOIO/FORMADOR/EQUIPE) via PAPEL_MAPPING."""
    s = (raw or "").strip()
    return PAPEL_MAPPING.get(s) or PAPEL_MAPPING.get(s.upper()) or ""


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", (s or "").strip())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s).upper()


def _indice_por_nome(linhas: Iterable[tuple[int, str]], prefixo: str, rotulo: str) -> dict[str, int]:
    """Índice norm(nome) → id de um catálogo cujo `nome` é unique byte a byte. Duas grafias com a mesma chave
    ('Formação' e 'Formacao') levantam ValueError com as ids, em vez de o último registro vencer calado (ISS-1658 b)."""
    idx: dict[str, int] = {}
    repetidos: dict[str, list[int]] = {}
    for pk, nome in sorted(linhas):
        key = _norm(nome)
        if key in idx:
            repetidos.setdefault(key, [idx[key]]).append(pk)
        else:
            idx[key] = pk
    if repetidos:
        lista = "; ".join(f"{k} → {', '.join(f'{prefixo}{i}' for i in ids)}" for k, ids in repetidos.items())
        raise ValueError(f"{rotulo} no cadastro: {lista}; junte as cópias antes do import")
    return idx


def _gerencia_da_linha(setor: str) -> tuple[Gerencia | None, str]:
    """Gerência EXISTENTE e ativa da linha, ou (None, motivo). Nunca cria gerência (IMP-1).

    Motivos: `setor_sem_lotacao` ("Outros"), `gerencia_inexistente`, `gerencia_inativa`, `gerencia_ambigua`
    (#1658: duas ou mais casam no mesmo degrau, alguma ativa; nenhuma é escolhida). A resolução é a do upload de equipe
    (`_resolve_gerencia_status`, com o de-para `SETOR_MAPPING`): o catálogo de gerências é semeado, a planilha
    resolve contra ele."""
    if _norm(setor) in _SETORES_SEM_LOTACAO:
        return None, "setor_sem_lotacao"
    status, gerencia = _resolve_gerencia_status(setor)
    if status == "ambiguous":
        return None, "gerencia_ambigua"
    if status == "inactive":
        return None, "gerencia_inativa"
    if gerencia is None:
        return None, "gerencia_inexistente"
    return gerencia, ""


def _norm_codigo(code: str) -> str:
    """SKU comparável p/ casar `produto_codigo` (planilha) com `produto.codigo` (catálogo):
    strip + upper + remove ZERO À ESQUERDA. Normaliza OS DOIS LADOS (#1635): '0402002' e '402002'
    são o mesmo SKU do Protheus; comparar cru×cru perde quem difere só no zero (medido: 99,4%→99,9%).
    Código só de zeros vira '0' (não some). Vazio permanece vazio (não linka)."""
    code = (code or "").strip().upper()
    return code.lstrip("0") or code[:1]


# Lote E2 (decisões do dono de 07/11/2026). Linha do produto.csv com `codigo_erp` é ruído do ERP (fragmento ou kit
# duplicado de um id curto): nunca vira produto e conta em `skip_reasons` pela natureza.
_PRODUTO_REJEITOS = (
    "contrato_sem_codigo_erp",
    "fonte_inconsistente",
    "codigo_vazio",
    "projeto_nao_resolvido",
    "codigo_repetido_no_arquivo",
)
_PRODUTO_PULOS = ("ja_existe", "erp_kit_com_par", "erp_kit_sem_par", "erp_fragmento", "erp_outro")


def _eh_linha_erp(r: dict[str, str]) -> bool:
    return bool((r.get("codigo_erp") or "").strip())


def _motivo_linha_erp(r: dict[str, str]) -> str:
    natureza = (r.get("natureza") or "").strip().casefold()
    if natureza == "fragmento":
        return "erp_fragmento"
    if natureza == "kit":
        return "erp_kit_com_par" if (r.get("id_curto_par") or "").strip() else "erp_kit_sem_par"
    return "erp_outro"


def _traducao_erp(linhas: list[dict[str, str]]) -> tuple[dict[str, str], dict[str, str]]:
    """(id curto normalizado → nome, código ERP normalizado → id curto normalizado), do produto.csv do pacote.

    Só entra o par cujo id curto também está no arquivo: a trava do nome (`_IndiceProduto.resolver`) precisa dele.
    """
    nomes = {
        k: (r.get("nome") or "") for r in linhas if not _eh_linha_erp(r) and (k := _norm_codigo(r.get("codigo") or ""))
    }
    par: dict[str, str] = {}
    for r in linhas:
        curto = _norm_codigo(r.get("id_curto_par") or "")
        if _eh_linha_erp(r) and curto in nomes:
            par[_norm_codigo(r.get("codigo") or "")] = curto
    return nomes, par


@dataclass(frozen=True)
class _IndiceProduto:
    """Produto de uma compra pelo código: o do banco ou, para código do ERP, o id curto do par no produto.csv.

    `banco`: código normalizado → (produto_id, projeto_id), sem os códigos que colidem depois de normalizar
    (#1635, fail-closed). O código que está no banco vence a tradução (F9). A tradução só vale quando o nome do
    id curto no produto.csv é o projeto da compra (F8: pega o par deslocado um livro, relay 54).
    """

    banco: dict[str, tuple[int, int]]
    ambiguos: frozenset[str]
    nomes_curto: dict[str, str]
    par_erp: dict[str, str]

    def resolver(self, codigo: str, projeto_compra: str) -> tuple[tuple[int, int] | None, str]:
        """((produto_id, projeto_id) ou None, motivo de não resolver)."""
        key = _norm_codigo(codigo)
        if not key:
            return None, "sem_codigo"
        if key in self.banco:
            return self.banco[key], ""
        if key in self.ambiguos:
            return None, "codigo_ambiguo"
        curto = self.par_erp.get(key)
        if curto is None:
            return None, "codigo_desconhecido"
        if _norm(self.nomes_curto[curto]) != _norm(projeto_compra):
            return None, "par_erp_divergente"
        if curto in self.banco:
            return self.banco[curto], ""
        return None, "codigo_ambiguo" if curto in self.ambiguos else "id_curto_ausente"


def _cmp(v: Any) -> str:
    """Forma comparável canônica (bool/None/str) para detectar diferença de campo."""
    if isinstance(v, bool):
        return "true" if v else "false"
    if v is None:
        return ""
    return str(v).strip().casefold()


def _to_bool(v: Any) -> bool:
    return str(v).strip().casefold() in {"true", "1", "yes", "sim", "t"}


def _parse_iso_date(v: Any) -> date | None:
    """Parseia data ISO YYYY-MM-DD do export-contract (v3). Vazio/inválido → None."""
    s = str(v or "").strip()
    if not s:
        return None
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


_FORTALEZA_TZ = ZoneInfo("America/Fortaleza")


def _hoje() -> date:
    """Data de hoje em Fortaleza. Ponto único para os testes fixarem o dia (monkeypatch)."""
    return timezone.localdate(timezone=_FORTALEZA_TZ)


def _parse_local_datetime(v: Any) -> datetime | None:
    """Parseia datetime ISO (YYYY-MM-DDTHH:MM:SS) LOCAL de Fortaleza → aware em UTC (RD-06).
    Vazio/inválido → None. Ignora offset já embutido (a fonte emite naive + timezone=Fortaleza)."""
    s = str(v or "").strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = timezone.make_aware(dt, _FORTALEZA_TZ)
    return dt


def _motivo_alvo_bloqueio(usr_id: int, inicio: datetime, ativos: set[int], com_papel: set[int]) -> str | None:
    """Motivo de recusa do alvo de um bloqueio da carga (#1643), ou None se ele pode receber o bloqueio.

    Antes de `_FORMADOR_CUTOFF` (data LOCAL do `inicio`) vale qualquer alvo: é dado histórico (decisão de 14/09).
    A partir dele, fica de fora só quem está inativo ou sem papel vigente (decisão do dono de 07/11/2026)."""
    if inicio.astimezone(_FORTALEZA_TZ).date() < _FORMADOR_CUTOFF:
        return None
    if usr_id not in ativos:
        return "alvo_inativo"
    if usr_id not in com_papel:
        return "alvo_sem_papel"
    return None


def _parse_hora(v: Any) -> time | None:
    """Parseia hora HH:MM (ou HH:MM:SS) do export-contract. Vazio/inválido → None."""
    s = str(v or "").strip()
    if not s:
        return None
    for fmt in ("%H:%M", "%H:%M:%S"):
        try:
            return datetime.strptime(s, fmt).time()
        except ValueError:
            continue
    return None


def _map_participation_role(raw: Any) -> str | None:
    """Papel do participante vindo do CSV (derivado de POSIÇÃO pela planilha), NUNCA do cargo do
    usuário. Tolera rótulos de posição ('Formador 1'..'Formador 5' → FORMADOR). Fora do domínio → None."""
    s = str(raw or "").strip().upper()
    if not s:
        return None
    if s.startswith("COORD") and "ACOMPANH" in s:
        return Participation.Role.COORD_ACOMPANHA
    if s.startswith("COORDENADOR"):
        return Participation.Role.COORDENADOR
    if s.startswith("FORMADOR"):
        return Participation.Role.FORMADOR
    if s.startswith("CONVIDADO"):
        return Participation.Role.CONVIDADO
    return None


_MILHAR_PT_BR = re.compile(r"\d{1,3}(?:\.\d{3})+")


def _parse_int(v: Any) -> int | None:
    """Parseia inteiro de string (o v3 emite quantidades como string). Vazio/inválido → None.

    Milhar pt-BR ("1.000", "4.619") vale mil, não 1,0: a planilha formata quantidade grande com
    ponto e o CSV traz o texto formatado (RELAY-53: prod gravou 1 e 4). Formatos medidos nas 13
    versões do contrato: inteiro puro e milhar com ponto. O caminho por float fica para não mudar
    o sentido de "100.0" para quem já o mandava."""
    s = str(v or "").strip()
    if not s:
        return None
    if _MILHAR_PT_BR.fullmatch(s):
        return int(s.replace(".", ""))
    try:
        return int(float(s))
    except (ValueError, OverflowError):  # "inf"/"1e999" não é número
        return None


def _parse_decimal(v: Any) -> Decimal:
    """Parseia decimal (carga horária). Vazio/inválido → 0.00."""
    s = str(v or "").strip()
    if not s:
        return Decimal("0.00")
    try:
        return Decimal(s)
    except (ArithmeticError, ValueError):
        return Decimal("0.00")


def _parse_json_list(v: Any) -> list[Any]:
    """Parseia array JSON de datas (ex.: '[\"2026-03-27\"]'). Vazio/inválido → []."""
    s = str(v or "").strip()
    if not s:
        return []
    try:
        parsed = json.loads(s)
    except (ValueError, TypeError):
        return []
    return parsed if isinstance(parsed, list) else []


def _projetos_ilegivel(v: Any) -> bool:
    """B9 (02/12/2026): coluna `projetos` preenchida que não é lista JSON (o texto "A / B / C"), ou lista de um
    item só com o separador (["A / B / C"]). A linha entra com um projeto, e o ensaio conta."""
    s = str(v or "").strip()
    if not s:
        return False
    try:
        lista = json.loads(s)
    except ValueError:
        return True
    return not isinstance(lista, list) or (len(lista) == 1 and SEPARADOR_DOS_PROJETOS in str(lista[0]))


def _nomes_da_linha(r: dict[str, str]) -> list[str]:
    """Os nomes da coluna `projetos`, como a planilha escreveu."""
    return [str(n).strip() for n in _parse_json_list(r.get("projetos")) if str(n).strip()]


def _ids_proprios(rows: list[dict[str, str]]) -> set[str]:
    """`evento_id` de todas as linhas do arquivo. Id antigo que também vem como id próprio é entrada
    contraditória: não serve para re-chavear (senão a carga seguinte recriaria o evento antigo)."""
    return {s for s in ((r.get("evento_id") or "").strip() for r in rows) if s}


def _id_antigo_em_prod(
    r: dict[str, str],
    existentes: set[str] | dict[str, Any],
    bloqueados: set[str],
    suspeito: Callable[[str], bool] | None = None,
) -> str | None:
    """Primeiro id de `evento_ids_anteriores` (array JSON do v35) que já é `external_hash` em prod e não
    está em `bloqueados` (ids próprios do arquivo + ids antigos já usados). O id devolvido entra em
    `bloqueados`: cada id antigo re-chaveia uma linha só, no dry-run e no apply. Com `suspeito` (data
    suspeita contra o evento do id), o primeiro id sem data suspeita vence; um suspeito só volta quando
    todos são."""
    elegiveis = [
        s
        for s in (str(a).strip() for a in _parse_json_list(r.get("evento_ids_anteriores")))
        if s and s in existentes and s not in bloqueados
    ]
    if not elegiveis:
        return None
    escolhido = next((s for s in elegiveis if suspeito is None or not suspeito(s)), elegiveis[0])
    bloqueados.add(escolhido)
    return escolhido


# projeto_geral: config de cálculo do contrato v5 → choices do Django.
_TIPO_CALCULO_MAP = {
    "aluno_div_divisor": "por_aluno",
    "professor_x_multiplicador": "por_professor",
}
# Nomes de projeto_geral ambíguos (aliases de outro PG com regra DIFERENTE): NUNCA criar
# via import — decisão humana (CONTRATO-v4 §2). Criar com o default por_professor daria
# nr_codigos errado onde a planilha usa aluno÷20 (ex.: ECS, ED FINANCEIRA).
_AMBIGUOUS_PG_NAMES = {_norm("ESCREVER COMUNICAR E SER"), _norm("EDUCAÇÃO FINANCEIRA")}
# projeto.fluxo autoritativo (SUPER exige aprovação — PA-01). Vazio/inválido → would_reject
# (default NAO_SUPER faria um projeto SUPER auto-aprovar solicitações).
_PROJETO_FLUXOS = {"SUPER", "NAO_SUPER"}


def _pg_calc_fields(r: dict[str, str]) -> dict[str, Any]:
    """Config de cálculo do projeto_geral (v5 → Django); ausentes usam o default do model."""
    fields: dict[str, Any] = {}
    tc = _TIPO_CALCULO_MAP.get((r.get("tipo_calculo_codigos") or "").strip())
    if tc:
        fields["tipo_calculo_codigos"] = tc
    divisor = _parse_int(r.get("divisor_aluno"))
    if divisor:
        fields["divisor_aluno"] = divisor
    mult = (r.get("multiplicador_professor") or "").strip()
    if mult:
        try:
            fields["multiplicador_professor"] = Decimal(mult)
        except (ArithmeticError, ValueError):
            pass
    return fields


# dat_cadastro: etapaN da planilha → (campo status, campo data) do DATCadastro, por plataforma.
# FORMAR tem 4 etapas; AVALIAR tem 3 (a etapa4 do CSV sai como 'na' e não tem campo no model).
_CAD_ETAPAS: dict[str, list[tuple[str, str, str]]] = {
    "FORMAR": [
        ("etapa1", "status_criacao_curso", "data_criacao_curso"),
        ("etapa2", "status_chaves", "data_chaves"),
        ("etapa3", "status_instrucoes", "data_instrucoes"),
        ("etapa4", "status_envio", "data_envio"),
    ],
    "AVALIAR": [
        ("etapa1", "status_recebidos", "data_recebidos"),
        ("etapa2", "status_validados", "data_validados"),
        ("etapa3", "status_importados", "data_importados"),
    ],
}


def _dat_acao_ano(r: dict[str, str]) -> int | None:
    """Ano-cohort da ação DAT (decisão B) = ano da data da reunião (âncora do ciclo), com fallback
    reuniao → entrega → carta → contato. CSV usa `contato_inicial` (= data_contato). None = pendente."""
    for col in ("data_reuniao", "data_entrega", "data_carta", "contato_inicial"):
        d = _parse_iso_date(r.get(col))
        if d:
            return d.year
    return None


def _dat_compra_ano_uso(r: dict[str, str]) -> int | None:
    """Ano de USO da coleção (distinto de `ano_compra`). Contrato v12 renomeou `ano_uso` ->
    `ano_uso_colecao`: prefere o nome novo; cai no antigo p/ contratos <=v11. Vazio = None
    (NÃO_CLASSIFICADO, gravado como pendente — decisão A)."""
    return _parse_int(r.get("ano_uso_colecao") or r.get("ano_uso"))


# Faixa plausível do ano-cohort vindo da coluna `ano`. Fora dela ('26', '1.000', '40000') é digitação:
# vira ano errado sem volta na adoção, ou estoura o smallint de DATCadastro.ano só no apply.
_CAD_ANO_MIN, _CAD_ANO_MAX = 2000, 2100


def _dat_cadastro_ano(r: dict[str, str]) -> int | None:
    """Ano-cohort do cadastro = coluna `ano` do arquivo, quando vem e é um ano plausível (IMP-3). Sem
    ela, ano da 1ª etapa com data (início do ciclo FORMAR/AVALIAR), fallback pelas etapas seguintes.
    Nenhum dos dois → None (pendente)."""
    ano = _parse_int(r.get("ano"))
    if ano is not None and _CAD_ANO_MIN <= ano <= _CAD_ANO_MAX:
        return ano
    for col in ("etapa1_data", "etapa2_data", "etapa3_data", "etapa4_data"):
        d = _parse_iso_date(r.get(col))
        if d:
            return d.year
    return None


# Marca, no mapa de anos do arquivo, a linha de `ano` preenchido e ilegível sem data de etapa: pode ser
# qualquer ano, então não é "linha sem ano" e deixa ambígua a adoção do cadastro sem ano da tripla.
_CAD_ANO_INVALIDO = 0


def _dat_cadastro_ano_invalido(r: dict[str, str]) -> bool:
    """Coluna `ano` preenchida, fora da faixa (ou não numérica), e sem data de etapa que dê o ano. Ano
    digitado errado não é ano ausente: a linha é rejeitada (`ano_invalido`) em vez de virar cadastro sem ano."""
    return bool((r.get("ano") or "").strip()) and _dat_cadastro_ano(r) is None


def _dat_cadastro_anos() -> dict[tuple[int, int, str], set[int | None]]:
    """(municipio_id, projeto_geral_id, plataforma) → anos dos DATCadastro existentes (None = sem ano)."""
    anos: dict[tuple[int, int, str], set[int | None]] = {}
    for mid, pgid, plat, ano in DATCadastro.objects.values_list(
        "municipio_id", "projeto_geral_id", "plataforma", "ano"
    ):
        anos.setdefault((mid, pgid, plat), set()).add(ano)
    return anos


def _dat_cadastro_existente(
    anos: dict[tuple[int, int, str], set[int | None]],
    arquivo: dict[tuple[int, int, str], set[int | None]],
    nk: tuple[Any, ...],
) -> str:
    """Classifica a linha (municipio, projeto_geral, plataforma, ano) contra os anos gravados da tripla, e
    registra em `anos` o que o apply deixa gravado (classify e apply percorrem o arquivo igual). `arquivo`:
    tripla → anos que o arquivo traz para ela (None = linha sem ano; `_CAD_ANO_INVALIDO` = ano ilegível, que
    conta como outro ano).

    - ano já gravado → would_skip_same;
    - o banco tem SÓ o cadastro sem ano da tripla e o arquivo traz um ano só para ela → would_update: esse
      cadastro é esta linha, e o apply preenche só o ano (decisão do dono, 14/10);
    - mesmo caso, mas o arquivo traz dois anos ou mais → would_reject (`sem_ano_ambiguo`): não adota nem
      cria ao lado, porque o cadastro sem ano pode ser qualquer um deles; decide uma pessoa;
    - o arquivo também traz a linha sem ano da tripla: ela é o cadastro sem ano, e o ano é cadastro novo;
    - senão → would_create."""
    tripla, ano = nk[:3], nk[3]
    gravados = anos.setdefault(tripla, set())
    no_arquivo = arquivo.get(tripla, set())
    if ano in gravados:
        return "would_skip_same"
    if ano is not None and gravados == {None} and None not in no_arquivo:
        if no_arquivo != {ano}:
            return "would_reject"
        gravados.discard(None)
        gravados.add(ano)
        return "would_update"
    gravados.add(ano)
    return "would_create"


def _dat_registro_anos() -> dict[tuple[int, int, int], set[int | None]]:
    """(municipio_id, projeto_geral_id, projeto_id) → anos dos DATRegistro existentes (None = sem ano)."""
    anos: dict[tuple[int, int, int], set[int | None]] = {}
    for mid, pgid, pid, ano in DATRegistro.objects.values_list("municipio_id", "projeto_geral_id", "projeto_id", "ano"):
        anos.setdefault((mid, pgid, pid), set()).add(ano)
    return anos


def _dat_registro_flats(
    anos: dict[tuple[int, int, int], set[int | None]],
) -> dict[tuple[int, int, int], tuple[int | None, int | None]]:
    """Tripla cujo único registro no banco é o SEM ano (carga flat antiga) → (aluno_qtde, professor_qtde)
    dele. Chamar antes de `_dat_registro_existente` mexer em `anos`."""
    return {
        (mid, pgid, pid): (aluno, prof)
        for mid, pgid, pid, aluno, prof in DATRegistro.objects.filter(ano__isnull=True).values_list(
            "municipio_id", "projeto_geral_id", "projeto_id", "aluno_qtde", "professor_qtde"
        )
        if anos.get((mid, pgid, pid)) == {None}
    }


def _dat_registro_existente(
    anos: dict[tuple[int, int, int], set[int | None]],
    flats: dict[tuple[int, int, int], tuple[int | None, int | None]],
    nk: tuple[Any, ...],
    qtdes: tuple[int | None, int | None],
) -> str:
    """Classifica a linha (municipio, projeto_geral, projeto, ano) contra os anos já gravados da tripla, e
    registra em `anos` e `flats` o que o apply deixa gravado (classify e apply percorrem o arquivo igual).

    - linha sem ano (CSV antigo): qualquer registro da tripla conta como existente (regra de antes);
    - ano já gravado → would_skip_same;
    - a tripla só tinha no banco o registro SEM ano (carga flat antiga, que o split nunca dividiu) e as
      quantidades `qtdes` da linha são as dele → would_update: esse registro é esta linha, e o apply
      preenche só o ano vazio. Criar outro duplicaria as quantidades. Casar pela quantidade, e não pela
      1ª linha da tripla, deixa o resultado igual em qualquer ordem do arquivo; o flat que não bate com
      nenhuma linha fica sem ano (o classify o conta em `sem_ano_divergente`);
    - senão → would_create."""
    tripla, ano = nk[:3], nk[3]
    gravados = anos.setdefault(tripla, set())
    if ano is None:
        st = "would_skip_same" if gravados else "would_create"
    elif ano in gravados:
        st = "would_skip_same"
    elif tripla in flats and flats[tripla] == qtdes:
        del flats[tripla]  # o flat é desta linha; outro ano da tripla vira registro novo
        st = "would_update"
    else:
        st = "would_create"
    gravados.add(ano)
    return st


def _dat_registro_quantidade_em_outro_ano(
    arquivo: dict[tuple[int, int, int], dict[int, tuple[int | None, int | None]]],
) -> set[tuple[int, int, int]]:
    """Triplas cujo registro COM ano no banco guarda a quantidade da linha de OUTRO ano do arquivo, e não a
    do próprio ano. `arquivo`: tripla → {ano: (aluno_qtde, professor_qtde)} da 1ª linha com ano.

    O split antigo (até o export v37) dava ao flat o ano das compras (2026 se houvesse, senão o maior), não
    o da linha de onde vinham as quantidades. Nessa tripla, criar o ano que falta copiaria a quantidade para
    os dois anos; o classify rejeita todas as linhas da tripla (`quantidade_em_outro_ano`), também a do ano
    que já existe vazio, e o apply não cria, para uma pessoa decidir. O mesmo quando o registro guarda a SOMA
    das linhas da tripla: os exports até o v28 mandavam uma linha só, com 2026 e 2027 somados, e o split
    antigo a deu a um dos anos; criar o outro ano contaria a quantidade dele duas vezes. Registro vazio (o
    ano que o split criou sem quantidade) não conta."""
    triplas: set[tuple[int, int, int]] = set()
    for mid, pgid, pid, ano, aluno, prof in (
        DATRegistro.objects.filter(ano__isnull=False)
        .exclude(aluno_qtde__isnull=True, professor_qtde__isnull=True)
        .values_list("municipio_id", "projeto_geral_id", "projeto_id", "ano", "aluno_qtde", "professor_qtde")
    ):
        linhas = arquivo.get((mid, pgid, pid), {})
        if linhas.get(ano) == (aluno, prof):
            continue
        soma = (sum(a or 0 for a, _ in linhas.values()), sum(p or 0 for _, p in linhas.values()))
        if any(a != ano and q == (aluno, prof) for a, q in linhas.items()) or (
            len(linhas) > 1 and soma == (aluno or 0, prof or 0)
        ):
            triplas.add((mid, pgid, pid))
    return triplas


def _dat_registro_ano_sem_linha_divergente(
    arquivo: dict[tuple[int, int, int], dict[int, tuple[int | None, int | None]]],
) -> int:
    """Registros COM ano de tripla do arquivo cujo ano não tem linha no arquivo e cuja quantidade não é a de
    nenhuma linha da tripla (ex.: o flat que o split antigo moveu para 2026 e a planilha editou depois).
    Só sinal: a linha de outro ano entra (rejeitar barraria export legítimo que traz só o ano corrente), e
    uma pessoa confere se a soma dos anos não duplica. Registro vazio não conta."""
    return sum(
        1
        for mid, pgid, pid, ano, aluno, prof in (
            DATRegistro.objects.filter(ano__isnull=False)
            .exclude(aluno_qtde__isnull=True, professor_qtde__isnull=True)
            .values_list("municipio_id", "projeto_geral_id", "projeto_id", "ano", "aluno_qtde", "professor_qtde")
        )
        if (linhas := arquivo.get((mid, pgid, pid))) and ano not in linhas and (aluno, prof) not in linhas.values()
    )


def diff_and_classify(
    existing: dict[str, Any] | None, export: dict[str, Any], protected: set[str]
) -> tuple[str, list[str]]:
    """
    Classifica um registro comparando o estado existente (ou None) com o do export.

    Returns (status, campos):
      - would_create   : não existe.
      - would_skip_same: existe e idêntico nos campos comparados.
      - protected_diff : existe e diverge em campo protegido (NUNCA sobrescrever).
      - would_update   : existe e diverge só em campos não-protegidos.
    """
    if existing is None:
        return "would_create", []
    diffs = [k for k in export if _cmp(existing.get(k)) != _cmp(export.get(k))]
    if not diffs:
        return "would_skip_same", []
    prot = sorted(k for k in diffs if k in protected)
    if prot:
        return "protected_diff", prot
    return "would_update", sorted(diffs)


# ── Carga da virada (`mode="virada"`, plano de 16/10/2026) ──
# A carga é uma só: evento que ninguém mexeu recebe o estado da planilha do dia; o que foi editado pela
# tela vence. Exceção escrita ao PROTECTED_FIELDS, só neste modo: o status muda por cancelamento
# (→ reprovado) e pela regra da reaprovação (SUPER aprovado com campo material mudado → pendente). A
# carga nunca aprova, nunca tira de reprovado e nunca chama o Google.
ORIGEM_IMPORTER = "import_export_contract"
# Ações que, com ip (texto), são uma pessoa mexendo no evento pela tela. Aprovação e reprovação não
# contam (decisão 6 do dono): a regra da reaprovação cuida do status. PREVIEW_GCAL só lê.
_ACOES_DE_PESSOA = frozenset(
    {
        "UPDATE",
        "PUBLISH_GCAL_REQUESTED",
        "RESYNC_GCAL_REQUESTED",
        "CANCEL_GCAL_REQUESTED",
        "CANCELAR_NA_AGENDA_REQUESTED",
    }
)
# Ações de script que não mudam campo de dado da virada: o status nunca trava (decisão 1), e as do
# ciclo do Google já marcam "publicado pelo sistema" pelos campos gcal_*.
_ACOES_SEM_TRAVA = frozenset(
    {
        "APPROVE",
        "REJECT",
        "CREATE",
        "DELETE",
        "PREVIEW_GCAL",
        "PUBLISH_GCAL",
        "PUBLISH_GCAL_ERROR",
        "CANCEL_GCAL",
        "CANCELAR_NA_AGENDA",
        "CELERY_GCAL_SYNC",
        "GCAL_RETRY_SUCCESS",
        # VIR-17 D: a marca de histórico não é dado da virada; o evento marcado continua `nao_tocado`.
        "MARCAR_HISTORICO",
    }
)
# Campos de dado que a virada atualiza, e o nome com que os scripts os registram no AuditLog.
_CAMPOS_VIRADA = frozenset({"horario", "projeto", "formadores"})
_CAMPO_DO_SCRIPT = {
    "inicio": "horario",
    "fim": "horario",
    "data": "horario",
    "hora_inicio": "horario",
    "hora_fim": "horario",
    "horario": "horario",
    "projeto": "projeto",
    "projeto_id": "projeto",
    "formador_ids": "formadores",
    "formadores": "formadores",
    "formador": "formadores",
    "participacoes": "formadores",
    "participantes": "formadores",
}
_CONTADORES_VIRADA = (
    "evento_atualizado",
    "nao_tocado",
    "tocado_pessoa",
    "tocado_script",
    "publicado_pelo_sistema",
    "cancelado_vira_reprovado",
    "descancelado",
    "super_volta_pendente",
    "projeto_diverge",
    "projeto_sem_compra",
    "remocao_bloqueada",
    "remocao_bloqueada_resolucao",
    "formador_inativo",
    "marca_fora_do_sistema",
    "fim_antes_do_inicio",
    "repetido_no_arquivo",
    # #2036: evento de dois projetos. Criado com os dois, existente que ganhou o 2º, e o SUPER aprovado que
    # ganhou o 2º e continua aprovado (decisão do dono: o 2º recuperado da planilha não volta para aprovação).
    "conjunto_criado",
    "conjunto_preenchido",
    "conjunto_sem_reaprovacao",
    # VIR-17 D PR 2: evento criado já marcado como histórico, e coluna `projetos` que não é lista JSON (B9).
    "historico_criado",
    "projetos_ilegivel",
)
_CONTADORES_VIRADA_POR_CHAVE = (
    "would_update_virada",
    "fora_do_escopo",
    "existente_linha_incompleta",
    "data_suspeita",
    # #2036: `s<id>` que ganhou o 2º apesar da trava de projeto de um script (Petrolina, decisão 5), para o ensaio
    "conjunto_preenchido_sobre_trava",
    # VIR-17 D PR 2, listas do ensaio por `s<id>`: o marcado como histórico que a carga leva para depois de
    # HISTORICO_ATE (B4) e o evento cuja vaga 1 fica diferente do 1º projeto da linha (B6).
    "historico_movido_para_depois_de_2026",
    "vaga_1_difere_da_planilha",
)
# Mudança de data plausível na virada (relay 65, ação 4): salto de até 400 dias (um ano e folga para a
# remarcação) e, para evento com ano entre hoje − 1 e hoje + 2, ano novo também nessa faixa. Fora disso a linha
# quase sempre é de outro evento (Filadélfia: EV002608 com data de 2016) e nada dela entra. A faixa não vale
# para evento histórico: corrigir a data de um evento de 2024 em 2024 não é sinal de outro evento.
_SALTO_MAXIMO_DIAS = 400


def _data_suspeita(atual: date, nova: date, hoje: date) -> bool:
    if nova == atual:
        return False
    if abs((nova - atual).days) > _SALTO_MAXIMO_DIAS:
        return True
    faixa = range(hoje.year - 1, hoje.year + 3)
    return atual.year in faixa and nova.year not in faixa


def _linha_com_data_suspeita(inicio: datetime, r: dict[str, str], hoje: date) -> bool:
    data_ev = _parse_iso_date(r.get("data"))
    return data_ev is not None and _data_suspeita(timezone.localtime(inicio, _FORTALEZA_TZ).date(), data_ev, hoje)


def _contagem_virada() -> dict[str, Any]:
    c: dict[str, Any] = dict.fromkeys(_CONTADORES_VIRADA, 0)
    for k in _CONTADORES_VIRADA_POR_CHAVE:
        c[k] = {}
    return c


def _conta(c: dict[str, Any], chave: str, sub: str | None = None) -> None:
    if sub is None:
        c[chave] += 1
    else:
        c[chave][sub] = c[chave].get(sub, 0) + 1


def _cpf_sem_cadastro(cpf: str, cpf_idx: dict[str, int]) -> bool:
    """CPF válido (dígito verificador, sem placeholder) que não existe no sistema. Decisão do dono (07/11/2026,
    #2035): a pessoa fica de fora, sem cair para e-mail nem nome. CPF inválido não conta: aí vale o e-mail."""
    return cpf not in cpf_idx and is_valid_cpf(cpf)


def _conta_do_cpf_invalido(cpf: str, cpf_idx: dict[str, int]) -> int | None:
    """Conta que tem gravado este CPF de dígito errado (#2035): ele não vence o e-mail, mas a conta não some e
    vale depois dele, só com o CPF igual ao do cadastro. Placeholder (dígito repetido) não liga ninguém."""
    return cpf_idx.get(cpf) if classify_cpf(cpf) == CPF_INVALID else None


def _tem_ip(details: dict[str, Any]) -> bool:
    """ip = texto não vazio. Os scripts gravam a chave com `None` (não é pessoa)."""
    ip = details.get("ip_address")
    return isinstance(ip, str) and bool(ip.strip())


def _sids_do_log(details: dict[str, Any]) -> list[tuple[int, bool]]:
    """(solicitacao_id, veio_de_lista) de um AuditLog. O id vem como número ou texto; o resumo de script
    traz a lista `solicitacoes`."""
    out: list[tuple[int, bool]] = []
    lista = details.get("solicitacoes")
    candidatos: list[tuple[Any, bool]] = [(details.get("solicitacao_id"), False)]
    if isinstance(lista, list):
        candidatos += [(v, True) for v in lista]
    for valor, por_lista in candidatos:
        if isinstance(valor, bool):
            continue
        if isinstance(valor, int):
            out.append((valor, por_lista))
        elif isinstance(valor, str) and valor.strip().isdigit():
            out.append((int(valor.strip()), por_lista))
    return out


def _campos_que_o_script_mudou(details: dict[str, Any]) -> set[str] | None:
    """Campos de dado da virada que o script disse ter mudado (`campo`, `campos`, chaves de `de`/`para`/
    `antes`/`depois`/`changed_fields`). None = o script não diz (trava todos)."""
    nomes: set[str] = set()
    if isinstance(details.get("campo"), str):
        nomes.add(details["campo"])
    if isinstance(details.get("campos"), list):
        nomes |= {str(c) for c in details["campos"]}
    for k in ("de", "para", "antes", "depois", "changed_fields"):
        if isinstance(details.get(k), dict):
            nomes |= {str(c) for c in details[k]}
    if not nomes:
        return None
    return {_CAMPO_DO_SCRIPT[n] for n in nomes if n in _CAMPO_DO_SCRIPT}


def _publicado_pelo_sistema(s: Solicitacao) -> bool:
    """Qualquer rastro de ida ao Google pelo sistema, inclusive o evento que foi e saiu (o cancelamento
    zera `gcal_status` e `external_event_id`, mas deixa `last_sync_action=DELETE`)."""
    return bool(
        s.gcal_status != Solicitacao.GCalStatus.NONE
        or s.external_event_id
        or s.last_sync_action
        or s.last_synced_at
        or s.gcal_last_sync_at
    )


def _tocado(
    s: Solicitacao, logs: list[tuple[str, dict[str, Any], bool]], admin: bool
) -> tuple[str, frozenset[str], bool]:
    """(categoria, campos travados por script, reprovado pela própria carga). Categorias, em ordem:
    `publicado_pelo_sistema`, `pessoa` (AuditLog de edição com ip, ou LogEntry do admin), `script`
    (AuditLog sem ip que não é do importador; trava só os campos que ele mudou) e `nao_tocado`."""
    reprovado_pela_carga = any(
        a == "REJECT" and d.get("origem") == ORIGEM_IMPORTER and d.get("motivo") == "cancelado_na_planilha"
        for a, d, _ in logs
    )
    if _publicado_pelo_sistema(s):
        return "publicado_pelo_sistema", frozenset(), reprovado_pela_carga
    if admin or any(a in _ACOES_DE_PESSOA and _tem_ip(d) and d.get("origem") != ORIGEM_IMPORTER for a, d, _ in logs):
        return "pessoa", frozenset(_CAMPOS_VIRADA), reprovado_pela_carga
    # O resumo em lista que não diz o campo não trava quem já tem o log por evento do mesmo script.
    scripts_por_evento = {d.get("script") for _, d, lista in logs if not lista and d.get("script")}
    script = False
    travados: set[str] = set()
    for a, d, lista in logs:
        if d.get("origem") == ORIGEM_IMPORTER or _tem_ip(d) or a in _ACOES_SEM_TRAVA:
            continue
        campos = _campos_que_o_script_mudou(d)
        if campos is None:
            if lista and d.get("script") in scripts_por_evento:
                continue
            campos = set(_CAMPOS_VIRADA)
        script = True
        travados |= campos
    return ("script" if script else "nao_tocado"), frozenset(travados), reprovado_pela_carga


def _motivo_conjunto(conj: tuple[list[int], str | None] | None, s: Solicitacao, bloqueio: str | None) -> str | None:
    """#2036: por que a carga não deixa o evento existente com os dois projetos da linha (a lista do dono), ou
    None (linha de um projeto, evento já completo ou o 2º entra agora). `bloqueio` é o retorno cedo do plano
    (`data_suspeita`, `publicado`, `pessoa`)."""
    if conj is None:
        return None
    ids, motivo = conj
    if motivo:
        return motivo
    if ids_dos_projetos(s) == frozenset(ids):
        return None
    if bloqueio:
        return f"conjunto_nao_aplicado:{bloqueio}"
    if s.projeto_2_id is not None or s.projeto_id not in ids:
        return "conjunto_nao_aplicado:projeto_fora_do_conjunto"
    return None


def _item_conjunto(evento: str, motivo: str, r: dict[str, str]) -> dict[str, str]:
    """Item das listas do dono. Quando o motivo é da própria linha (fora dos combos), leva o texto dos projetos."""
    item = {"evento": evento, "motivo": motivo}
    if not motivo.startswith("conjunto_nao_aplicado:"):
        item["projetos"] = SEPARADOR_DOS_PROJETOS.join(_nomes_da_linha(r))
    return item


def _lista_conjunto(itens: list[dict[str, str]], *, fora_dos_combos: bool = False) -> list[dict[str, str]]:
    """Uma das duas listas do dono, em ordem fixa (`evento` = `evento_id` do evento novo ou `s<id>` do existente):
    `conjunto_incompleto_eventos` (combo que a carga não completou) ou, com `fora_dos_combos`, a das linhas cujos
    projetos não formam um combo válido."""
    return sorted((i for i in itens if ("projetos" in i) == fora_dos_combos), key=lambda i: (i["evento"], i["motivo"]))


def _apagados_no_sistema() -> tuple[set[str], set[tuple[int, int, datetime]]]:
    """Eventos apagados no sistema (AuditLog DELETE de Solicitacao), que a carga não recria:
    - `evento_id` do retrato da tela (`solicitacao_data.external_hash`) e dos scripts (`evento_id`,
      `backup.external_hash`);
    - (município, projeto, início) do retrato antigo da tela, que não tem a chave `external_hash`. O retrato
      novo com `external_hash` None é de evento que nasceu na tela: não bloqueia a vaga."""
    hashes: set[str] = set()
    vagas: set[tuple[int, int, datetime]] = set()
    for details in AuditLog.objects.filter(model_name="Solicitacao", action=AuditLog.Action.DELETE).values_list(
        "details", flat=True
    ):
        if not isinstance(details, dict):
            continue
        for fonte in (details, details.get("solicitacao_data"), details.get("backup")):
            if isinstance(fonte, dict):
                for chave in ("evento_id", "external_hash"):
                    v = fonte.get(chave)
                    if isinstance(v, str) and v.strip():
                        hashes.add(v.strip())
        retrato = details.get("solicitacao_data")
        if isinstance(retrato, dict) and "external_hash" not in retrato:
            try:
                vagas.add(
                    (
                        int(retrato["municipio_id"]),
                        int(retrato["projeto_id"]),
                        datetime.fromisoformat(retrato["inicio"]),
                    )
                )
            except (KeyError, TypeError, ValueError):
                continue
    return hashes, vagas


def _linha_apagada(
    r: dict[str, str],
    ext_hash: str,
    key: tuple[Any, ...] | None,
    apagados: set[str],
    vagas: set[tuple[int, int, datetime]],
) -> bool:
    """O evento da linha foi apagado no sistema: pelo próprio id, por um id antigo (`evento_ids_anteriores`,
    o evento que a planilha remarcou) ou pela vaga do retrato antigo da tela."""
    antigos = (str(a).strip() for a in _parse_json_list(r.get("evento_ids_anteriores")))
    if ext_hash in apagados or any(a in apagados for a in antigos):
        return True
    return key is not None and _vaga_da_chave(key) in vagas


def _vaga_da_chave(key: tuple[Any, ...]) -> tuple[int, int, datetime]:
    """(município, projeto, início) da linha resolvida, para casar com o retrato antigo do DELETE."""
    return key[0], key[1], timezone.make_aware(datetime.combine(key[3], key[4]), _FORTALEZA_TZ)


_REPR_ADMIN_DATA = re.compile(r"\((\d{2}/\d{2}/\d{4} \d{2}:\d{2})\)$")
# `Participation.__str__` começa pelo id do evento: liga o LogEntry do admin ao evento mesmo depois de a
# participação ser apagada (ou movida para outro evento).
_REPR_ADMIN_PARTICIPACAO = re.compile(r"^(\d+) - ")


def _inicios_apagados_pelo_admin() -> set[str]:
    """Início (UTC, `dd/mm/aaaa HH:MM`) dos eventos apagados pelo admin do Django: o LogEntry não leva o
    `external_hash`, só o `__str__` do evento. Serve só de contador (`possivel_apagado_pelo_admin`)."""
    from django.contrib.admin.models import DELETION, LogEntry
    from django.contrib.contenttypes.models import ContentType

    ct_sol = ContentType.objects.get_for_model(Solicitacao)
    out: set[str] = set()
    for rep in LogEntry.objects.filter(content_type=ct_sol, action_flag=DELETION).values_list("object_repr", flat=True):
        achado = _REPR_ADMIN_DATA.search(rep or "")
        if achado:
            out.add(achado.group(1))
    return out


def _somar_contagem(total: dict[str, Any], parcial: dict[str, Any]) -> None:
    for k, v in parcial.items():
        if isinstance(v, dict):
            for sub, n in v.items():
                total[k][sub] = total[k].get(sub, 0) + n
        else:
            total[k] += v


def _ordem_id(v: int | None) -> tuple[bool, int]:
    """Ordena ids de usuário com o convidado sem cadastro (None) no fim."""
    return (v is None, v or 0)


def _identidade_da_linha(r: dict[str, str]) -> str:
    """`evento_id` (fallback `evento_hash_natural`) sem resolver FK: acha o evento existente mesmo com a
    linha incompleta (plano da virada, item 8)."""
    return (r.get("evento_id") or r.get("evento_hash_natural") or "").strip()


def _motivo_linha_incompleta(r: dict[str, str]) -> str:
    lc = r.get("linha_completa")
    return "linha_incompleta" if lc is not None and not _to_bool(lc) else "chave_sem_par"


# Por que a adoção não grava o Event ID (contados em `gcal_adocao.skip_reasons`).
_MOTIVOS_NAO_ADOTA = (
    "sem_event_id",
    "confianca_media",
    "confianca_colisao",
    "confianca_vazia",
    "cancelado",
    "evento_inexistente",
    "repetido_no_arquivo",
    "nao_aprovado",
    "ja_tem_event_id",
    "publicado_pelo_sistema",
    "sem_marca",
    "id_em_outro_evento",
    "tocado_com_diferenca",
    "diverge_da_planilha",
    # Conferência no Google (`conferir_gcal_adocao`, decisão D63): só com o arquivo `--gcal-verificado`.
    "sem_conferencia_no_google",
    "conferencia_com_outro_id",
    "conferencia_vencida",
    "conferencia_outra_data",
)

# Quanto tempo vale a conferência no Google: o bastante para conferir e adotar no mesmo dia; depois disso o
# evento pode ter sido cancelado ou movido lá, e a conferência tem de rodar de novo.
GCAL_CONFERENCIA_VALIDADE = timedelta(hours=24)


def data_inicio_google(bruto: str) -> date:
    """Data em America/Fortaleza do início que o Google devolveu: `start.date` (dia inteiro) ou
    `start.dateTime` com fuso. ValueError se ilegível ou sem fuso (o fuso do servidor não decide o dia)."""
    try:
        return date.fromisoformat(bruto)
    except ValueError:
        pass
    dt = datetime.fromisoformat(bruto)
    if dt.tzinfo is None:
        raise ValueError("início do Google sem fuso")
    return dt.astimezone(_FORTALEZA_TZ).date()


def _motivo_conferencia(conferido: Any, eid: str, agora: datetime, inicio: datetime) -> str | None:
    """Por que a conferência no Google (entrada do arquivo do `conferir_gcal_adocao`) não libera a adoção
    deste id, ou None. Data da conferência ilegível, sem fuso ou fora da janela conta como vencida. O início
    no Google tem de cair no mesmo dia que o `inicio` do evento lido agora: outra carga pode tê-lo movido
    depois da conferência. Início ausente, ilegível ou sem fuso também não libera."""
    if not isinstance(conferido, dict):
        return "sem_conferencia_no_google"
    if conferido.get("event_id") != eid:
        return "conferencia_com_outro_id"
    try:
        em = datetime.fromisoformat(str(conferido.get("verificado_em")))
    except ValueError:
        return "conferencia_vencida"
    if em.tzinfo is None or not agora - GCAL_CONFERENCIA_VALIDADE <= em <= agora:
        return "conferencia_vencida"
    try:
        dia_google = data_inicio_google(str(conferido.get("inicio_google") or ""))
    except ValueError:
        return "conferencia_outra_data"
    if dia_google != timezone.localtime(inicio, _FORTALEZA_TZ).date():
        return "conferencia_outra_data"
    return None


def _marca_da_linha(r: dict[str, str]) -> bool:
    """A linha diz que o evento está no Google pela planilha (Event ID casado ou `na_agenda_google`)."""
    return bool((r.get("external_event_id") or "").strip()) or _to_bool(r.get("na_agenda_google"))


# SEG-17: chaves do manifest que entram no relatório; o resto (listas com nomes de pessoas) fica de fora.
_MANIFEST_NO_RELATORIO = ("snapshot_date", "generated_at", "extraido_em", "contrato_versao", "contrato_subversao")


class ExportContractImporter:
    """Importer dry-run-first do export-contract. Veja docstring do módulo."""

    def __init__(
        self,
        path: str,
        *,
        mode: str = "create-only",
        apply: bool = False,
        allow: tuple[str, ...] = (),
        actor: Usuario | None = None,
        gcal_verificado: dict[str, Any] | None = None,
    ) -> None:
        self.path = path
        self.mode = mode
        self.apply = apply
        self.allow = tuple(allow)
        self.actor = actor  # created_by no apply de entidades com auditoria (dat_cadastro/dat_registro)
        # Arquivo do `conferir_gcal_adocao` ({solicitacao_id: {event_id, verificado_em, ...}}); sem ele a
        # adoção só classifica.
        self.gcal_verificado = gcal_verificado
        self._pidx = None
        self._dat_uso_projetos: set[str] | None = None
        # IMP-2: previsão do classify de solicitacao (para o de participation) e o que o apply criou.
        self._sol_criaria: dict[str, int] = {}  # external_hash → id do coordenador solicitante
        # Planos que o classify de plano_formacao prevê criar (mun_id, proj_id, ano): a filha desses
        # planos é would_create no dry-run, como no apply (ENTITY_ORDER cria o plano antes).
        self._plano_criaria: set[tuple[int, int, int]] = set()
        # Contas que o classify de equipe_gerencia prevê ganhar papel da tela Bloqueios (#1643): o dry-run de
        # availability_block as conta como alvo com papel, como o apply (ENTITY_ORDER cria o vínculo antes).
        self._papel_criaria: set[int] = set()
        self._sol_existente: set[str] | None = None
        self._sol_passado_novo: set[str] = set()
        self._criadas_nesta_execucao: set[str] = set()
        # #2035: `evento_id` que o apply não criou porque o dono tem CPF válido sem cadastro (lista real do apply).
        self._apply_sem_cadastro_eventos: list[str] = []
        # #2036: evento de mais de um projeto na planilha que o apply deixou com um (as duas listas do dono,
        # separadas na saída por `_lista_conjunto`).
        self._apply_conjunto_incompleto: list[dict[str, str]] = []
        # #2035: pares (u<id> do e-mail, u<id> do CPF) em que a linha de participante aponta duas pessoas.
        self._email_cpf_divergente: set[tuple[int, int]] = set()
        # #2035: CPF válido sem cadastro → ids das contas que o e-mail da linha ligaria (só saem os u<id>).
        self._cpf_sem_cadastro: dict[str, set[int]] = {}
        # Modo virada: o que o apply contou (mesmo formato do classify) e quantos eventos mudou.
        self._virada_aplicada: dict[str, Any] | None = None
        self._virada_atualizadas = 0

    def _projetos_com_dat_uso(self) -> set[str]:
        """norm(nome) dos projetos que aparecem em dat_registro.csv/dat_compra.csv (coluna `projeto`).
        Guard do #1897: um rótulo família-vazia (projeto_geral NULL) é OK, MAS se tem uso DAT a família
        importa para `nr_codigos` → não pode ficar sem — o import barra a criação (would_reject)."""
        if self._dat_uso_projetos is None:
            s: set[str] = set()
            for ent in ("dat_registro", "dat_compra"):
                for r in self._load(ent):
                    nome = (r.get("projeto") or "").strip()
                    if nome:
                        s.add(_norm(nome))
            self._dat_uso_projetos = s
        return self._dat_uso_projetos

    # ── resolver de Projeto (delegação ao módulo mergeado na #1372) ──
    def resolve_projeto(self, raw_name: str) -> int | None:
        if self._pidx is None:
            self._pidx = build_projeto_index()
        res = resolve_projeto_export(raw_name, index=self._pidx)
        return res.projeto.id if res.status == "matched" and res.projeto else None

    def resolve_projeto_agenda(self, raw_name: str, disciplina: str) -> int | None:
        """Projeto de um evento: Superativar/ACerta com disciplina única vai para o projeto da disciplina."""
        if self._pidx is None:
            self._pidx = build_projeto_index()
        res = resolve_projeto_agenda(raw_name, disciplina, index=self._pidx)
        return res.projeto.id if res.status == "matched" and res.projeto else None

    def _conjunto_da_linha(self, r: dict[str, str]) -> tuple[list[int], str | None] | None:
        """#2036: os projetos de uma linha de mais de um projeto. A coluna `projetos` é um array JSON lido com
        `json.loads`, nunca separado por vírgula ("ESCREVER, COMUNICAR E SER" é um nome só), e cada nome resolve
        como o `projeto` da linha (`resolve_projeto_agenda`). None = linha de um projeto (coluna vazia, ilegível
        com um nome ou o mesmo projeto repetido): vale só a coluna `projeto`. Senão `(ids na ordem da planilha, motivo)`, com motivo
        `conjunto_nao_resolve` (nome fora do catálogo) ou `conjunto_invalido` (fora dos combos,
        `combo_nao_permitido`, como na API desde o VIR-17 F, ou par que fere a regra 2). Com motivo o evento fica
        com um projeto e a linha vai para a lista `conjunto_fora_dos_combos`."""
        nomes = _nomes_da_linha(r)
        if len(nomes) < 2:
            return None
        if self._pidx is None:
            self._pidx = build_projeto_index()
        projetos: list[Projeto] = []
        for nome in nomes:
            res = resolve_projeto_agenda(nome, r.get("disciplina") or "", index=self._pidx)
            if res.status != "matched" or res.projeto is None:
                return [], "conjunto_nao_resolve"
            projetos.append(res.projeto)
        projetos = list({p.id: p for p in projetos}.values())
        if len(projetos) == 1:
            return None
        ids = [p.id for p in projetos]
        if combo_nao_permitido(*projetos) or par_de_projetos_invalido(projetos[0], projetos[1]):
            return ids, "conjunto_invalido"
        return ids, None

    def _load(self, name: str) -> list[dict[str, str]]:
        fp = os.path.join(self.path, f"{name}.csv")
        if not os.path.exists(fp):
            return []
        with open(fp, encoding="utf-8-sig") as f:  # CON-12: BOM não come o 1º cabeçalho
            return list(csv.DictReader(f))

    def _read_manifest(self) -> dict[str, Any]:
        fp = os.path.join(self.path, "manifest.json")
        if not os.path.exists(fp):
            return {}
        with open(fp, encoding="utf-8-sig") as f:
            return json.load(f)

    def _cabecalho(self, name: str) -> list[str]:
        """Linha 1 do CSV, sem aparar espaço. Leitura à parte para não mudar a assinatura de `_load`."""
        with open(os.path.join(self.path, f"{name}.csv"), encoding="utf-8-sig") as f:
            return next(csv.reader(f), [])

    def _contrato_faltando(self, manifest: dict[str, Any]) -> dict[str, Any]:
        """CON-12: arquivo e coluna obrigatória que faltam no pacote, só com nomes (nenhum valor de linha).

        Arquivo: o manifest.json, o declarado em `manifest["entities"][*]["file_csv"]`, o da entidade do `--allow-entity`
        (`gcal_adocao` lê o solicitacao.csv) e, na virada, solicitacao.csv e participation.csv. Coluna: as de
        `_COLUNAS_OBRIGATORIAS` que não estão no cabeçalho. O VALOR de `contrato_versao` não é conferido."""
        virada = self.mode == "virada"
        entidades = manifest.get("entities")
        declarados = [e.get("file_csv") for e in entidades.values()] if isinstance(entidades, dict) else []
        exigidos = [f"{'solicitacao' if n == 'gcal_adocao' else n}.csv" for n in self.allow]
        if virada:
            exigidos += ["solicitacao.csv", "participation.csv"]
        # Fila do CON-12 (b): sem o manifest.json (ou com --path errado) o pacote não é reconhecido.
        exigidos.append("manifest.json")
        arquivos = sorted({a for a in declarados + exigidos if a and not os.path.exists(os.path.join(self.path, a))})
        colunas: dict[str, list[str]] = {}
        for name, obrigatorias in _COLUNAS_OBRIGATORIAS.items():
            if name in _OBRIGATORIAS_SO_NA_VIRADA and not virada:
                continue
            if not os.path.exists(os.path.join(self.path, f"{name}.csv")):
                continue  # o arquivo que falta já entrou em `arquivos` quando é exigido
            cabecalho = set(self._cabecalho(name))
            faltam = [c for c in obrigatorias if c not in cabecalho]
            if faltam:
                colunas[name] = faltam
        return {"arquivos": arquivos, "colunas": colunas}

    def _municipio_index(self) -> dict[tuple[str, str], int]:
        """Índice (norm(nome), uf.upper()) → municipio_id, para resolver FK por nome+uf.

        A UniqueConstraint(nome, uf) compara byte a byte, então 'Acaraú'/CE e 'Acarau'/CE convivem no banco.
        Chave repetida levanta ValueError com as ids em vez de escolher uma calada (ISS-1635b, #1658)."""
        idx: dict[tuple[str, str], int] = {}
        repetidos: dict[tuple[str, str], list[int]] = {}
        for mid, n, u in Municipio.objects.values_list("id", "nome", "uf").order_by("id"):
            key = (_norm(n), (u or "").upper())
            if key in idx:
                repetidos.setdefault(key, [idx[key]]).append(mid)
            else:
                idx[key] = mid
        if repetidos:
            lista = "; ".join(
                f"({nome}, {uf}) → {', '.join(f'm{i}' for i in ids)}" for (nome, uf), ids in repetidos.items()
            )
            raise ValueError(f"município repetido no cadastro: {lista}; junte as cópias antes do import")
        return idx

    def _projeto_geral_index(self) -> dict[str, int]:
        """Índice norm(nome) → projeto_geral_id (ProjetoGeral.nome é unique)."""
        return projeto_geral_index()  # com os apelidos de família (decisão do dono, 06/10/2026)

    def _tipo_evento_index(self) -> dict[str, int]:
        """Índice norm(nome) → tipo_evento_id de TODOS os tipos: o do cadastro mestre `tipo_evento`. Quem resolve o tipo
        de um evento da planilha usa `_tipo_evento_de_evento_index`.

        Chave repetida ('Formação' e 'Formacao') levanta ValueError com as ids, como o município (ISS-1658 b)."""
        return _indice_por_nome(TipoEvento.objects.values_list("id", "nome"), "t", "tipo de evento repetido")

    def _tipo_evento_de_evento_index(self) -> dict[str, int]:
        """O índice dos tipos que a carga de EVENTOS aceita (resolver FK de solicitacao por nome do tipo).

        Eventos sem projeto (17/12/2026): tipo que não leva projeto fica fora. A planilha sempre traz projeto, e a linha
        dele viraria evento COM projeto de um tipo que a API trata como sem projeto (e recusaria na edição): ela entra
        como tipo desconhecido (`would_reject`). A formação leva projeto qualquer que seja a flag (`tipo_exige_projeto`).
        """
        fora = {t.id for t in TipoEvento.objects.only("nome", "exige_projeto") if not tipo_exige_projeto(t)}
        return {nome: pk for nome, pk in self._tipo_evento_index().items() if pk not in fora}

    def _tipos_de_formacao(self) -> set[int]:
        """Ids dos tipos de evento de formação (CON-09; a regra é a de `evento_de_formacao`)."""
        return {pk for pk, nome in TipoEvento.objects.values_list("id", "nome") if eh_tipo_de_formacao(nome)}

    def _dat_area_index(self) -> dict[str, int]:
        """Índice norm(nome) → dat_area_id; chave repetida levanta ValueError com as ids (ISS-1658 b)."""
        return _indice_por_nome(DATArea.objects.values_list("id", "nome"), "a", "área do DAT repetida")

    def _resolve_solicitante(self, r: dict[str, str], cpf_idx: dict[str, int]) -> int | None:
        """Pessoa dona do evento (v16.4, RELAY 57), já resolvida pelo sheets em `solicitante_cpf` (cascata
        coluna_n + escada-2-tokens + inferência). Fallback: `solicitante_email` (mesma pessoa) e, por fim,
        `coordenador_cpf` cru (fixtures/legado). Retorna o Usuario.id ou None. É gravada em `usuario` E
        `coordenador` (decisão a). NÃO gateia por cargo/papel.

        CPF válido consulta o índice primeiro (#2035). CPF de dígito errado não vence o e-mail, mas a conta que o
        tem gravado não some: vale depois do e-mail, só igual ao do cadastro (`_conta_do_cpf_invalido`); o
        `coordenador_cpf` segue a mesma regra. O CPF válido sem cadastro segue o fallback aqui para achar o
        dono do evento que JÁ existe, que o create-only não troca; o evento NOVO desse dono não nasce (decisão
        do dono, 07/11/2026): quem recusa é o classify (`reject_reasons.solicitante_cpf_sem_cadastro`) e o
        `_apply_solicitacao`."""
        cpf = normalize_cpf_digits(r.get("solicitante_cpf") or "")
        if is_valid_cpf(cpf) and cpf in cpf_idx:
            return cpf_idx[cpf]
        email = (r.get("solicitante_email") or "").strip()
        if email:
            u = resolve_user_by_email(email)
            if u is not None:
                return u.id
        uid = _conta_do_cpf_invalido(cpf, cpf_idx)
        if uid is not None:
            return uid
        fb = normalize_cpf_digits(r.get("coordenador_cpf") or "")
        return cpf_idx.get(fb) if is_valid_cpf(fb) else _conta_do_cpf_invalido(fb, cpf_idx)

    def _so_falta_o_dono(
        self,
        r: dict[str, str],
        mun_idx: dict[tuple[str, str], int],
        tipo_idx: dict[str, int],
        cpf_idx: dict[str, int],
    ) -> bool:
        """Dono com CPF válido sem cadastro numa linha que, fora o dono, resolve (#2035). Classify e apply usam a
        mesma regra para a linha cuja chave não resolve, e o motivo só conta quando é o motivo real."""
        return _cpf_sem_cadastro(normalize_cpf_digits(r.get("solicitante_cpf") or ""), cpf_idx) and (
            self._resolve_solicitacao_key(r, mun_idx, tipo_idx, cpf_idx, dono=0) is not None
        )

    def _resolve_solicitacao_key(
        self,
        r: dict[str, str],
        mun_idx: dict[tuple[str, str], int],
        tipo_idx: dict[str, int],
        cpf_idx: dict[str, int],
        dono: int | None = None,
    ) -> tuple[int, int, int, date, time, time, str, int, str] | None:
        """Resolve os campos-chave de uma linha de solicitacao (FKs + hora + solicitante).
        Retorna (mun_id, proj_id, tipo_id, data, hora_ini, hora_fim, segmento, coord_id, ext_hash) ou
        None se algum essencial não resolve (would_reject: `linha_completa=false`, FK ausente, hora
        inválida, ou solicitante — `usuario` NOT NULL — não resolvido). Identidade (external_hash) = o
        `evento_id` estável do CSV; fallback `evento_hash_natural` (join intra-entrega) e
        `_compute_external_hash` (ADR-012) quando ausentes. Solicitante (dono) via `_resolve_solicitante`
        (`solicitante_cpf`→`solicitante_email`→`coordenador_cpf`); `dono` dado pula essa resolução (o classify
        usa para saber se só o dono falta na linha)."""
        # v16.2: linha incompleta (sem hora/dados essenciais, `linha_completa=false`) = fora de escopo do
        # import — NÃO inventa hora (RELAY 54). Coluna ausente (fixtures/CSV antigo) → trata como completa.
        lc = r.get("linha_completa")
        if lc is not None and not _to_bool(lc):
            return None
        mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
        proj_id = self.resolve_projeto_agenda(r.get("projeto") or "", r.get("disciplina") or "")
        tipo_id = tipo_idx.get(_norm(r.get("tipo_evento") or ""))
        data_ev = _parse_iso_date(r.get("data"))
        hora_ini = _parse_hora(r.get("hora_inicio"))
        hora_fim = _parse_hora(r.get("hora_fim"))
        coord_id = self._resolve_solicitante(r, cpf_idx) if dono is None else dono
        if mun_id is None or proj_id is None or tipo_id is None or coord_id is None:
            return None
        if data_ev is None or hora_ini is None or hora_fim is None:
            return None
        segmento = (r.get("segmento") or "").strip()
        # Identidade ESTÁVEL = `evento_id` (ledger do sheets.banco, sobrevive a edição da linha). RELAY 52
        # mediu que o `evento_hash_natural` (hash de CONTEÚDO) deriva ~2%/10 dias (44/3.322 mudam de hash),
        # logo NÃO serve de identidade ao longo do tempo — armazená-lo recria o problema do RELAY 50 item 2
        # (a cada carga ~44 eventos viram "novo" + ~44 órfãos). O hash vira fallback (join dentro de UMA
        # entrega) e `_compute_external_hash` (ADR-012) o último fallback (fixtures / CSV sem as colunas).
        ext_hash = (
            (r.get("evento_id") or "").strip()
            or (r.get("evento_hash_natural") or "").strip()
            or _compute_external_hash(mun_id, proj_id, tipo_id, data_ev, hora_ini, hora_fim, segmento)
        )
        return (mun_id, proj_id, tipo_id, data_ev, hora_ini, hora_fim, segmento, coord_id, ext_hash)

    # ── handlers da fatia implementada ──
    def _classify_master(self, name: str) -> dict[str, Any]:
        rows = self._load(name)
        tally: dict[str, Any] = {
            k: 0 for k in ("would_create", "would_update", "would_skip_same", "protected_diff", "would_reject")
        }
        protected = PROTECTED_FIELDS.get(name, set())

        if name == "dat_area":
            # DATArea não tem campo comparável vindo do export (export traz só nome/descricao;
            # 'descricao' não existe no model). → existência decide create vs skip.
            idx = self._dat_area_index()
            for r in rows:
                nome = (r.get("nome") or "").strip()
                if not nome:
                    tally["would_reject"] += 1
                    continue
                existing = {} if _norm(nome) in idx else None
                st, _ = diff_and_classify(existing, {}, protected)
                tally[st] += 1

        elif name == "municipio":
            # Mesmo índice do apply: a grafia sem acento casa o município que já existe. A chave vista neste
            # CSV entra no índice, e a 2ª grafia conta como a 1ª (o apply cria um só).
            mun_idx = self._municipio_index()
            ativo = dict(Municipio.objects.values_list("id", "ativo"))
            vistos_mun: dict[tuple[str, str], dict[str, Any]] = {}
            for r in rows:
                nome = (r.get("nome") or "").strip()
                if not nome:
                    tally["would_reject"] += 1
                    continue
                key = (_norm(nome), (r.get("uf") or "").upper())
                mid = mun_idx.get(key)
                existing = {"ativo": ativo[mid]} if mid is not None else vistos_mun.get(key)
                novo = {"ativo": _to_bool(r.get("ativo"))}
                st, _ = diff_and_classify(existing, novo, protected)
                vistos_mun.setdefault(key, novo)
                tally[st] += 1

        elif name == "projeto_geral":
            # Existência pelo mesmo índice da resolução (nome normalizado + apelidos de família): nome antigo
            # de família juntada casa a coleção nova e não conta como criação.
            pg_idx = self._projeto_geral_index()
            usa = dict(ProjetoGeral.objects.values_list("id", "usa_avaliar"))
            for r in rows:
                nome = (r.get("nome") or "").strip()
                if not nome:
                    tally["would_reject"] += 1
                    continue
                pg_id = pg_idx.get(_norm(nome))
                if pg_id is None and _norm(nome) in _AMBIGUOUS_PG_NAMES:
                    tally["would_reject"] += 1  # alias ambíguo → decisão humana, não criar
                    continue
                existing = None if pg_id is None else {"usa_avaliar": usa[pg_id]}
                st, _ = diff_and_classify(existing, {"usa_avaliar": _to_bool(r.get("usa_avaliar"))}, protected)
                tally[st] += 1

        elif name == "projeto":
            # Master do catálogo de variantes (Onda A). Matching via resolver #1372 (canon-key,
            # detecta ambiguidade); NUNCA nome__iexact (o resolver canoniza & vs E / hífen /
            # prefixo PROJETO). Criar exige fluxo autoritativo (PA-01). projeto_geral resolvível OU,
            # se vazio, rótulo família-vazia sem uso DAT (#1897) → cria NULL; PG declarado-desconhecido
            # ou família-vazia-com-dat = would_reject rotulado.
            if self._pidx is None:
                self._pidx = build_projeto_index()
            pg_idx = self._projeto_geral_index()
            reasons = {
                "nome_vazio": 0,
                "ambiguous": 0,
                "pg_desconhecido": 0,
                "fluxo_ausente": 0,
                "familia_vazia_com_dat": 0,
                "fluxo_super_sem_superintendencia": 0,
                "repetido_no_arquivo": 0,
            }
            # Espelha o dedup do apply por chave canônica: a 2ª grafia da mesma variante não conta como criação.
            vistos_proj: set[str] = set()
            for r in rows:
                nome = (r.get("projeto") or r.get("nome") or "").strip()
                if not nome:
                    tally["would_reject"] += 1
                    reasons["nome_vazio"] += 1
                    continue
                res = resolve_projeto_export(nome, index=self._pidx)
                if res.status == "matched":
                    tally["would_skip_same"] += 1  # já existe (canon-key) → create-only não toca
                    continue
                if res.status == "ambiguous":
                    tally["would_reject"] += 1
                    reasons["ambiguous"] += 1
                    continue
                if res.canonical_key in vistos_proj:
                    tally["would_reject"] += 1
                    reasons["repetido_no_arquivo"] += 1
                    continue
                # unmatched → candidato a create.
                pg_raw = (r.get("projeto_geral") or "").strip()
                if pg_idx.get(_norm(pg_raw or nome)) is None:  # nem declarado nem homônimo resolve
                    if pg_raw:
                        tally["would_reject"] += 1  # PG DECLARADO mas desconhecido
                        reasons["pg_desconhecido"] += 1
                        continue
                    if _norm(nome) in self._projetos_com_dat_uso():  # #1897: família vazia + uso DAT
                        tally["would_reject"] += 1
                        reasons["familia_vazia_com_dat"] += 1
                        continue
                    # else: rótulo família-vazia sem uso DAT → OK criar NULL
                fluxo = (r.get("fluxo") or "").strip().upper()
                if fluxo not in _PROJETO_FLUXOS:
                    tally["would_reject"] += 1
                    reasons["fluxo_ausente"] += 1
                    continue
                # Regra do dono (30/09): SUPER só na gerência Superintendência. O CSV não traz
                # gerência → o projeto nasceria SUPER sem gerência → não cria (cadastro manual em g1).
                if fluxo_super_fora_da_superintendencia(fluxo, None):
                    tally["would_reject"] += 1
                    reasons["fluxo_super_sem_superintendencia"] += 1
                    continue
                vistos_proj.add(res.canonical_key)
                tally["would_create"] += 1
            tally["reject_reasons"] = reasons

        elif name == "produto":
            # Lote E2: a mesma regra do apply (`_plano_produto`). Decide pela existência do código, sem
            # comparar nome: o produto existente nunca é atualizado.
            plano, _novos = self._plano_produto(rows)
            tally.update(plano)

        elif name == "usuario":
            # NK = CPF válido (mod-11), fallback email para dedup. CPF estruturalmente
            # inválido ou placeholder NÃO é NK: rejeita com motivo explícito (não infla
            # would_create). Os três skips ficam distinguíveis em `reject_reasons`:
            #   sem_nk       -> sem CPF e sem email (nada para identificar);
            #   cpf_invalido -> tem CPF, não-placeholder, mas DV/comprimento inválido;
            #   sem_cpf      -> tem email mas CPF ausente/placeholder (username=cpf exige CPF).
            # ("já existe" já aparece como would_skip_same.) PII: só conta, nunca imprime.
            cpfs = {
                normalize_cpf_digits(c)
                for c in Usuario.objects.values_list("cpf", flat=True)
                if normalize_cpf_digits(c)
            }
            emails = {(e or "").lower() for e in Usuario.objects.values_list("email", flat=True) if e}
            reasons = {"sem_nk": 0, "cpf_invalido": 0, "sem_cpf": 0}
            for r in rows:
                cpf = normalize_cpf_digits(r.get("cpf") or "")
                email = (r.get("email") or "").lower().strip()
                cpf_status = classify_cpf(r.get("cpf") or "")
                if cpf_status == CPF_INVALID:
                    tally["would_reject"] += 1
                    reasons["cpf_invalido"] += 1
                    continue
                if cpf_status == CPF_ABSENT:
                    tally["would_reject"] += 1
                    reasons["sem_cpf" if email else "sem_nk"] += 1
                    continue
                existe = (cpf in cpfs) or (email in emails)
                # sem comparação de campo (evita PII); existência decide skip vs create.
                st, _ = diff_and_classify({} if existe else None, {}, protected)
                tally[st] += 1
            tally["reject_reasons"] = reasons

        elif name == "tipo_evento":
            cor_por_id = dict(TipoEvento.objects.values_list("id", "cor"))
            idx = {k: {"cor": (cor_por_id[tid] or "")} for k, tid in self._tipo_evento_index().items()}
            for r in rows:
                nome = (r.get("nome") or "").strip()
                if not nome:
                    tally["would_reject"] += 1
                    continue
                st, _ = diff_and_classify(idx.get(_norm(nome)), {"cor": r.get("cor") or ""}, protected)
                tally[st] += 1

        elif name == "gerencia":
            # Export `nome` é o SETOR ("Vidas"); resolve como a linha de equipe (`_gerencia_da_linha`).
            # Só leitura: o import nunca cria gerência (IMP-1) → o que não resolve é rejeitado com o motivo.
            reasons = {
                "setor_sem_lotacao": 0,
                "gerencia_inexistente": 0,
                "gerencia_inativa": 0,
                "gerencia_ambigua": 0,
            }
            for r in rows:
                nome = (r.get("nome") or "").strip()
                if not nome or nome == "-":
                    tally["would_reject"] += 1
                    continue
                ger, motivo = _gerencia_da_linha(nome)
                if ger is None:
                    tally["would_reject"] += 1
                    reasons[motivo] += 1
                    continue
                tally["would_skip_same"] += 1
            tally["reject_reasons"] = reasons

        elif name == "dat_coordenador":
            # Existence-based UNION (cpf ∪ email/alt ∪ norm(nome)) — ESPELHA a NK do apply, senão o
            # dry-run diverge do apply e fura o gate "dry-run verde". PII: coordenador é pessoa → o
            # `usuario_cpf` só entra na contagem de existência, nunca no relatório.
            emails = {(e or "").lower() for e in DATCoordenador.objects.values_list("email", flat=True) if e} | {
                (e or "").lower() for e in DATCoordenador.objects.values_list("email_alternativo", flat=True) if e
            }
            nomes = {_norm(n) for n in DATCoordenador.objects.values_list("nome", flat=True) if n}
            cpfs = {c for c in DATCoordenador.objects.values_list("cpf", flat=True) if c}
            for r in rows:
                val = (r.get("usuario") or "").strip()
                if not val:
                    tally["would_reject"] += 1
                    continue
                cpf_raw = r.get("usuario_cpf") or r.get("cpf") or ""
                cpf = normalize_cpf_digits(cpf_raw) if is_valid_cpf(cpf_raw) else None
                existe = (
                    (cpf is not None and cpf in cpfs) or ("@" in val and val.lower() in emails) or (_norm(val) in nomes)
                )
                st, _ = diff_and_classify({} if existe else None, {}, protected)
                tally[st] += 1

        elif name == "plano_formacao":
            # NK = (municipio_id, projeto_id, ano); `ano` DECLARADO do workbook (coluna `ano`). Vazio/inválido
            # → reject `ano_ausente` (#906: plano de ano nulo nasceria ao lado do plano com ano do par).
            # `sem_plano` (TOTAL 0 + sem data) = linha reservada → reject VISÍVEL (não é plano; mantém a
            # reconciliação, não some calado). FK não-resolvido → would_reject. Não lê coordenador (PII).
            mun_idx = self._municipio_index()
            existing = set(PlanoFormacoes.objects.values_list("municipio_id", "projeto_id", "ano"))
            reasons = {"ano_ausente": 0}
            self._plano_criaria = set()
            for r in rows:
                if _to_bool(r.get("sem_plano")):
                    tally["would_reject"] += 1
                    continue
                ano = _parse_int(r.get("ano"))
                if ano is None:
                    tally["would_reject"] += 1
                    reasons["ano_ausente"] += 1
                    continue
                mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
                proj_id = self.resolve_projeto(r.get("projeto") or "")
                if mun_id is None or proj_id is None:
                    tally["would_reject"] += 1
                    continue
                nk = (mun_id, proj_id, ano)
                st, _ = diff_and_classify({} if nk in existing else None, {}, protected)
                tally[st] += 1
                if nk not in existing:
                    self._plano_criaria.add(nk)
            tally["reject_reasons"] = reasons

        elif name == "dat_acao":
            # NK = (municipio_id, projeto_id, ano) — decisão B (anual). ano = cohort derivado da data
            # da reunião (fallback entrega→carta→contato; None = pendente). Existence-based (não lê coordenador).
            mun_idx = self._municipio_index()
            existing = set(DATAcao.objects.values_list("municipio_id", "projeto_id", "ano"))
            for r in rows:
                mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
                proj_id = self.resolve_projeto(r.get("projeto") or "")
                if mun_id is None or proj_id is None:
                    tally["would_reject"] += 1
                    continue
                nk = (mun_id, proj_id, _dat_acao_ano(r))
                st, _ = diff_and_classify({} if nk in existing else None, {}, protected)
                tally[st] += 1

        elif name == "dat_registro":
            # NK = (municipio_id, projeto_geral_id, projeto_id, ano), a mesma unicidade do modelo. Município
            # por (norm(nome), uf); projeto_geral por norm(nome); projeto via resolver (#1372). FK
            # não-resolvida → would_reject. O ano é o do arquivo (export v37: a tripla vem em 2026 e em
            # 2027, cada linha com a sua quantidade); a regra de existência é `_dat_registro_existente`.
            mun_idx = self._municipio_index()
            pg_idx = self._projeto_geral_index()
            anos_db = _dat_registro_anos()
            flats_db = _dat_registro_flats(anos_db)
            arquivo_com_ano = self._dat_registro_arquivo_com_ano(rows)
            em_outro_ano = _dat_registro_quantidade_em_outro_ano(arquivo_com_ano)
            triplas_com_ano: set[tuple[int, int, int]] = set()
            vazios_reg = set(
                DATRegistro.objects.filter(aluno_qtde__isnull=True, professor_qtde__isnull=True).values_list(
                    "municipio_id", "projeto_geral_id", "projeto_id", "ano"
                )
            )
            # Linha sem ano (CSV antigo) casa qualquer registro da tripla: só falta quantidade se nenhum a tem.
            cheias_reg = set(
                DATRegistro.objects.exclude(aluno_qtde__isnull=True, professor_qtde__isnull=True).values_list(
                    "municipio_id", "projeto_geral_id", "projeto_id"
                )
            )
            tally["existe_sem_quantidade"] = 0
            # Espelha o apply, que grava só a 1ª linha de cada chave do arquivo: a repetição (inclusive nomes
            # antigos de família que o apelido junta na mesma chave) vira would_reject(repetida_no_arquivo), e
            # a chave cujas linhas trazem dados diferentes é listada em `repetidas_divergentes` (não escolhe
            # em silêncio: o apply fica com a 1ª linha).
            vistas_reg: dict[tuple[Any, ...], tuple[str, ...]] = {}
            divergentes_reg: list[str] = []
            reasons = {"repetida_no_arquivo": 0, "quantidade_em_outro_ano": 0}
            pg_nomes = dict(ProjetoGeral.objects.values_list("id", "nome"))
            for r in rows:
                mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
                pg_id = pg_idx.get(_norm(r.get("projeto_geral") or ""))
                proj_id = self.resolve_projeto(r.get("projeto") or "")
                if mun_id is None or pg_id is None or proj_id is None:
                    tally["would_reject"] += 1
                    continue
                ano = _parse_int(r.get("ano"))
                nk = (mun_id, pg_id, proj_id, ano)
                dados = tuple((r.get(c) or "").strip() for c in ("aluno_qtde", "professor_qtde"))
                if nk in vistas_reg:
                    tally["would_reject"] += 1
                    reasons["repetida_no_arquivo"] += 1
                    rotulo = (
                        f"{_norm(r.get('municipio') or '')}/{(r.get('uf') or '').upper()} | {pg_nomes.get(pg_id)} | "
                        f"{Projeto.objects.filter(pk=proj_id).values_list('nome', flat=True).first()}"
                        + (f" | {ano}" if ano is not None else "")
                    )
                    if vistas_reg[nk] != dados and rotulo not in divergentes_reg:
                        divergentes_reg.append(rotulo)
                    continue
                vistas_reg[nk] = dados
                if ano is not None:
                    triplas_com_ano.add((mun_id, pg_id, proj_id))
                qtdes = (_parse_int(r.get("aluno_qtde")), _parse_int(r.get("professor_qtde")))
                st = _dat_registro_existente(anos_db, flats_db, nk, qtdes)
                if nk[:3] in em_outro_ano:
                    # Toda linha da tripla, também a do ano que o split antigo criou vazio (would_skip_same):
                    # senão ela viraria `existe_sem_quantidade` e preenchê-la duplicaria a quantidade.
                    st = "would_reject"
                    reasons["quantidade_em_outro_ano"] += 1
                tally[st] += 1
                if (
                    st == "would_skip_same"
                    and nk in vazios_reg
                    and any(dados)
                    and (ano is not None or nk[:3] not in cheias_reg)
                ):
                    # O split por ano das compras cria o registro do ano sem quantidade; o create-only não o
                    # preenche. Contado à parte para a quantidade da planilha não sumir calada.
                    tally["existe_sem_quantidade"] += 1
            # Flat antigo sem ano cuja quantidade não é a de nenhuma linha com ano da tripla: fica sem ano ao
            # lado dos registros novos. De que ano ele é, decide uma pessoa.
            tally["sem_ano_divergente"] = len(triplas_com_ano & flats_db.keys())
            tally["ano_sem_linha_divergente"] = _dat_registro_ano_sem_linha_divergente(arquivo_com_ano)
            tally["reject_reasons"] = reasons
            tally["repetidas_divergentes"] = divergentes_reg

        elif name == "dat_cadastro":
            # NK = (municipio_id, projeto_geral_id, plataforma, ano). plataforma faz parte da chave
            # (FORMAR|AVALIAR); valor fora do domínio → would_reject. A existência segue
            # `_dat_cadastro_existente` (adoção do cadastro sem ano, IMP-3).
            mun_idx = self._municipio_index()
            pg_idx = self._projeto_geral_index()
            anos_db = _dat_cadastro_anos()
            arquivo_anos = self._dat_cadastro_arquivo_anos(rows)
            # Mesma regra do dat_registro: a planilha repete o curso por família, e o apelido junta as famílias
            # antigas numa coleção só. A chave vista no arquivo conta uma vez (o apply grava só a 1ª linha); a
            # repetição vira would_reject(repetida_no_arquivo) e etapas diferentes aparecem em
            # `repetidas_divergentes`.
            vistas_cad: dict[tuple[Any, ...], tuple[str, ...]] = {}
            divergentes_cad: list[str] = []
            reasons_cad = {"repetida_no_arquivo": 0, "sem_ano_ambiguo": 0, "ano_invalido": 0}
            pg_nomes_cad = dict(ProjetoGeral.objects.values_list("id", "nome"))
            etapas = [f"etapa{i}_{c}" for i in range(1, 5) for c in ("status", "data")]
            for r in rows:
                mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
                pg_id = pg_idx.get(_norm(r.get("projeto_geral") or ""))
                plataforma = (r.get("plataforma") or "").strip().upper()
                if mun_id is None or pg_id is None or plataforma not in ("FORMAR", "AVALIAR"):
                    tally["would_reject"] += 1
                    continue
                if _dat_cadastro_ano_invalido(r):
                    tally["would_reject"] += 1
                    reasons_cad["ano_invalido"] += 1
                    continue
                nk = (mun_id, pg_id, plataforma, _dat_cadastro_ano(r))
                dados = tuple((r.get(c) or "").strip() for c in etapas)
                if nk in vistas_cad:
                    tally["would_reject"] += 1
                    reasons_cad["repetida_no_arquivo"] += 1
                    rotulo = (
                        f"{_norm(r.get('municipio') or '')}/{(r.get('uf') or '').upper()} | {pg_nomes_cad.get(pg_id)} | "
                        f"{plataforma} | {nk[3]}"
                    )
                    if vistas_cad[nk] != dados and rotulo not in divergentes_cad:
                        divergentes_cad.append(rotulo)
                    continue
                vistas_cad[nk] = dados
                st = _dat_cadastro_existente(anos_db, arquivo_anos, nk)
                if st == "would_reject":
                    reasons_cad["sem_ano_ambiguo"] += 1
                tally[st] += 1
            tally["reject_reasons"] = reasons_cad
            tally["repetidas_divergentes"] = divergentes_cad

        elif name == "dat_compra":
            # NK existence-based por tupla (idioma dos handlers DAT), SEM ano_uso (ver `_dat_compra_nk`).
            # Município por (norm, uf); Projeto via resolver (#1372). FK não-resolvida → would_reject com
            # motivo em `reject_reasons` e o nome bruto em `projetos_nao_resolvidos` (RELAY-53: sumiam
            # calados). Compra existente com outro ano_uso → would_update (o apply create-only não
            # sobrescreve). Espelha o apply, que grava só a 1ª linha de cada NK do arquivo: a repetição
            # vira would_reject(compra_repetida_no_arquivo), e would_create = compras que o apply cria.
            # ano_uso vazio (NÃO_CLASSIFICADO) grava com ano_uso=NULL (pendente de ano — decisão A).
            # Lote E2: produto pela mesma regra do apply (`_produto_da_compra`); compra nova sem produto e sem
            # descrição = `item_vazio`; compra do banco sem produto conta em um de quatro grupos, por linha do
            # banco: would_ligar_produto + ligacao_outro_projeto + ligacao_produto_nao_resolvido +
            # sem_produto_fora_do_csv = compras do banco com produto NULL.
            mun_idx = self._municipio_index()
            if self._pidx is None:
                self._pidx = build_projeto_index()
            indice = self._indice_produto()
            projetos = self._projetos_para_guarda()
            anos_por_nk: dict[tuple[Any, ...], set[int | None]] = {}
            sem_produto_por_nk: dict[tuple[Any, ...], int] = {}
            compras_por_nk: dict[tuple[Any, ...], int] = {}
            for prod_db, *nk_db, ano_db in DATCompra.objects.values_list(
                "produto_id",
                "municipio_id",
                "projeto_id",
                "descricao_produto",
                "tipo",
                "quantidade",
                "data_compra",
                "ano_uso",
            ):
                nk_t = tuple(nk_db)
                anos_por_nk.setdefault(nk_t, set()).add(ano_db)
                compras_por_nk[nk_t] = compras_por_nk.get(nk_t, 0) + 1
                if prod_db is None:
                    sem_produto_por_nk[nk_t] = sem_produto_por_nk.get(nk_t, 0) + 1
            vistas: set[tuple[Any, ...]] = set()
            reasons = {
                "projeto_vazio": 0,
                "projeto_nao_resolvido": 0,
                "projeto_ambiguo": 0,
                "municipio_nao_resolvido": 0,
                "compra_repetida_no_arquivo": 0,
                "item_vazio": 0,
            }
            ligacao: dict[str, int] = dict.fromkeys(
                (
                    "produto_de_outro_projeto",
                    "produto_nao_resolvido",
                    "would_ligar_produto",
                    "ligacao_outro_projeto",
                    "ligacao_produto_nao_resolvido",
                ),
                0,
            )
            motivos_produto: dict[str, int] = {}
            nao_resolvidos: dict[str, int] = {}
            for r in rows:
                projeto = (r.get("projeto") or "").strip()
                res = resolve_projeto_export(projeto, index=self._pidx)
                if res.status != "matched" or res.projeto is None:
                    tally["would_reject"] += 1
                    if not projeto:
                        reasons["projeto_vazio"] += 1
                    else:
                        reasons["projeto_ambiguo" if res.status == "ambiguous" else "projeto_nao_resolvido"] += 1
                        nao_resolvidos[projeto] = nao_resolvidos.get(projeto, 0) + 1
                    continue
                mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
                if mun_id is None:
                    tally["would_reject"] += 1
                    reasons["municipio_nao_resolvido"] += 1
                    continue
                nk = self._dat_compra_nk(r, mun_id, res.projeto.id)
                if nk in vistas:
                    tally["would_reject"] += 1
                    reasons["compra_repetida_no_arquivo"] += 1
                    continue
                pid, motivo = self._produto_da_compra(indice, projetos, r, res.projeto.id)
                anos = anos_por_nk.get(nk)
                if anos is None and pid is None and not nk[2]:
                    tally["would_reject"] += 1  # F12: fora de `vistas`, como no apply
                    reasons["item_vazio"] += 1
                    continue
                vistas.add(nk)
                if anos is None:
                    tally["would_create"] += 1
                    if motivo == "outro_projeto":
                        ligacao["produto_de_outro_projeto"] += 1
                    elif motivo and motivo != "sem_codigo":
                        ligacao["produto_nao_resolvido"] += 1
                        motivos_produto[motivo] = motivos_produto.get(motivo, 0) + 1
                    continue
                if _dat_compra_ano_uso(r) in anos:
                    tally["would_skip_same"] += 1
                else:
                    tally["would_update"] += 1  # mesma compra, outro ano_uso
                n_nulos = sem_produto_por_nk.get(nk, 0)
                if not n_nulos:
                    continue
                if pid is not None:
                    ligacao["would_ligar_produto"] += n_nulos
                elif motivo == "outro_projeto":
                    ligacao["ligacao_outro_projeto"] += n_nulos
                else:
                    ligacao["ligacao_produto_nao_resolvido"] += n_nulos
                    motivos_produto[motivo] = motivos_produto.get(motivo, 0) + n_nulos
            tally["reject_reasons"] = reasons
            tally["projetos_nao_resolvidos"] = nao_resolvidos
            tally.update(ligacao)
            tally["sem_produto_fora_do_csv"] = sum(n for k, n in sem_produto_por_nk.items() if k not in vistas)
            tally["produto_nao_resolvido_motivos"] = motivos_produto
            tally["nk_repetida_no_banco"] = sum(1 for n in compras_por_nk.values() if n > 1)

        elif name == "equipe_gerencia":
            # NK = (gerencia, usuario, papel). Papel fora do domínio ou usuário não-resolvido →
            # would_reject. Gerência não resolvida (`_gerencia_da_linha`: o apply nunca a cria) →
            # would_reject com o motivo. PII: usuário (CPF) só entra na contagem de existência.
            existing = set(EquipeGerencia.objects.values_list("gerencia_id", "usuario_id", "papel"))
            reasons = {
                "vinculo_aprovador_bloqueado": 0,
                "vinculo_com_pacote_bloqueado": 0,
                "setor_sem_lotacao": 0,
                "gerencia_inexistente": 0,
                "gerencia_inativa": 0,
                "gerencia_ambigua": 0,
                "cpf_sem_cadastro": 0,
                "usuario_nao_resolvido": 0,
            }
            perdidas: set[int] = set()
            self._papel_criaria = set()
            for r in rows:
                setor = (r.get("gerencia") or r.get("setor") or "").strip()
                papel = _resolve_papel(r.get("papel"))
                if not setor or papel not in _EQUIPE_PAPEIS:
                    tally["would_reject"] += 1
                    continue
                cpf = r.get("usuario_cpf") or r.get("cpf") or ""
                email = r.get("usuario_email") or r.get("email") or ""
                nome = r.get("usuario_nome") or r.get("nome") or ""
                usuario = _resolve_usuario(cpf, email, nome)
                if usuario is None:
                    tally["would_reject"] += 1
                    # #1658: CPF válido sem cadastro não cai para e-mail nem nome. A conta que eles ligariam pela
                    # regra antiga é quem perde a lotação (`lotacao_perdida_contas`).
                    if is_valid_cpf(normalize_cpf_digits(cpf)):
                        reasons["cpf_sem_cadastro"] += 1
                        antiga = _resolve_usuario("", email, nome)
                        if antiga is not None:
                            perdidas.add(antiga.id)
                    else:
                        reasons["usuario_nao_resolvido"] += 1
                    continue
                ger, motivo = _gerencia_da_linha(setor)
                if ger is None:
                    tally["would_reject"] += 1
                    reasons[motivo] += 1
                    continue
                exists = (ger.id, usuario.id, papel) in existing
                # PR B1 + ADR-020 (anti-escalada): o import nunca cria vínculo que dá poder
                # (aprovador ou EQUIPE/GERENTE em gerência com pacote).
                if not exists and vinculo_exige_superusuario(ger, papel):
                    tally["would_reject"] += 1
                    reasons[motivo_vinculo_bloqueado(ger, papel)] += 1
                    continue
                st, _ = diff_and_classify({} if exists else None, {}, protected)
                tally[st] += 1
                if not exists and papel in _PAPEIS_DA_TELA_BLOQUEIOS:
                    self._papel_criaria.add(usuario.id)
            tally["reject_reasons"] = reasons
            tally["lotacao_perdida_contas"] = [f"u{i}" for i in sorted(perdidas)]

        elif name == "solicitacao":
            # NK = external_hash (= evento_id estável do CSV; fallback hash/recompute). FK/hora/coordenador não resolvidos →
            # would_reject. Existence-based (status/participations ficam para o apply). No modo `virada`, o
            # evento existente passa pelo mesmo plano do apply (`_plano_virada`), e os contadores vão em `virada`.
            virada = self.mode == "virada"
            mun_idx = self._municipio_index()
            tipo_idx = self._tipo_evento_de_evento_index()
            cpf_idx = self._usuario_cpf_index()
            existing = dict(Solicitacao.objects.exclude(external_hash__isnull=True).values_list("external_hash", "id"))
            tally["would_rekey"] = 0  # id antigo (`evento_ids_anteriores`) já em prod: existente, re-chaveia
            tally["would_create_cancelada"] = 0  # linha nova com cancelado=true: nasce reprovada
            # IMP-2 (caso Filadélfia): id antigo que é também id próprio de outra linha e já está em prod. Não
            # re-chaveia (entrada contraditória); o contador só deixa visível para corrigir na planilha.
            tally["rekey_contraditorio"] = 0
            skip_reasons = {"evento_passado_novo": 0, "apagado_no_sistema": 0}
            # `solicitante_cpf_sem_cadastro` (#2035): evento NOVO recusado porque o dono tem CPF válido sem conta
            # (o resto da linha resolve); os `evento_id` vão em `solicitante_cpf_sem_cadastro_eventos`.
            reject_reasons = {"fim_antes_do_inicio": 0, "solicitante_cpf_sem_cadastro": 0}
            sem_cadastro_eventos: list[str] = []
            # #2036: linha de mais de um projeto cujo evento fica com um (listas do dono; as mesmas do apply).
            conjunto_incompleto: list[dict[str, str]] = []
            # CON-09: evento NOVO de formação, não cancelado e de hoje em diante, sem Nº da formação válido. A carga
            # não barra (o evento entra); a lista (só `evento_id`) é para corrigir na planilha antes de gravar.
            tipos_formacao = self._tipos_de_formacao()
            formacao_sem_numero: list[str] = []

            def recusa_dono(ext_hash: str) -> None:
                reject_reasons["solicitante_cpf_sem_cadastro"] += 1
                if ext_hash:
                    sem_cadastro_eventos.append(ext_hash)

            ids_proprios = _ids_proprios(rows)
            bloqueados = set(ids_proprios)
            hoje = _hoje()
            apagados, vagas_apagadas = _apagados_no_sistema()
            apagados_admin = _inicios_apagados_pelo_admin()
            tally["possivel_apagado_pelo_admin"] = 0
            # `atual` evolui linha a linha como o `existing` do apply (re-chave e criação nesta execução;
            # o criado nesta execução fica com id None).
            atual: dict[str, int | None] = dict(existing)
            self._sol_criaria = {}
            self._sol_existente = set(existing)
            self._sol_passado_novo = set()
            contagem = _contagem_virada()
            ctx: dict[str, Any] = {}
            logs_idx: dict[int, list[tuple[str, dict[str, Any], bool]]] = {}
            admin_idx: set[int] = set()
            por_id: dict[int, Solicitacao] = {}
            parts_por_sol: dict[int, list[Participation]] = {}
            vistos: set[int] = set()
            if virada:
                ctx = self._virada_ctx(hoje, cpf_idx)
                logs_idx, admin_idx = self._indice_tocado()
                por_id = {
                    x.id: x for x in Solicitacao.objects.exclude(external_hash__isnull=True).select_related("projeto")
                }
                for part in Participation.objects.filter(solicitacao_id__in=por_id):
                    parts_por_sol.setdefault(part.solicitacao_id, []).append(part)
            for r in rows:
                if _projetos_ilegivel(r.get("projetos")):
                    _conta(contagem, "projetos_ilegivel")
                key = self._resolve_solicitacao_key(r, mun_idx, tipo_idx, cpf_idx)
                ext_hash = key[-1] if key is not None else _identidade_da_linha(r)
                # #2035: dono de CPF válido sem cadastro. O evento existente segue como antes (dono pelo
                # fallback, que o create-only não troca); só o NOVO é recusado, e com esse motivo só quando o
                # resto da linha resolve.
                dono_sem_cadastro = _cpf_sem_cadastro(normalize_cpf_digits(r.get("solicitante_cpf") or ""), cpf_idx)
                so_falta_o_dono = key is None and self._so_falta_o_dono(r, mun_idx, tipo_idx, cpf_idx)
                if key is None and not (virada and ext_hash):
                    tally["would_reject"] += 1
                    if so_falta_o_dono and ext_hash not in atual:
                        recusa_dono(ext_hash)
                    continue
                proprio = (r.get("evento_id") or "").strip()
                if any(
                    s != proprio and s in ids_proprios and s in existing
                    for s in (str(a).strip() for a in _parse_json_list(r.get("evento_ids_anteriores")))
                ):
                    tally["rekey_contraditorio"] += 1
                existe = ext_hash in atual
                antigo = (
                    None
                    if existe
                    else _id_antigo_em_prod(
                        r,
                        atual,
                        bloqueados,
                        (
                            (
                                lambda a: (x := atual[a]) is not None
                                and _linha_com_data_suspeita(
                                    por_id[x].inicio, r, hoje  # pyright: ignore[reportArgumentType]
                                )
                            )
                            if virada
                            else None
                        ),
                    )
                )
                sid_antigo = atual[antigo] if antigo is not None else None
                if (
                    virada
                    and antigo is not None
                    and sid_antigo is not None
                    and _linha_com_data_suspeita(por_id[sid_antigo].inicio, r, hoje)
                ):
                    # Achada pelo id antigo com data suspeita: é de outro evento; não re-chaveia e nada entra,
                    # menos a marca (o plano para na data suspeita). O id antigo volta a ficar livre para a
                    # linha certa do mesmo evento re-chavear.
                    bloqueados.discard(antigo)
                    sol = por_id[sid_antigo]
                    tocado = _tocado(sol, logs_idx.get(sid_antigo, []), sid_antigo in admin_idx)
                    plano = self._plano_virada(sol, r, key, tocado, parts_por_sol.get(sid_antigo, []), [], ctx)
                    _somar_contagem(contagem, plano["c"])
                    if plano["conjunto"]:
                        conjunto_incompleto.append(_item_conjunto(f"s{sid_antigo}", plano["conjunto"], r))
                    if plano["marca"]:
                        sol.publicado_fora_do_sistema = True  # espelha o apply para a linha seguinte do evento
                    tally["would_update" if plano["c"]["evento_atualizado"] else "would_skip_same"] += 1
                    continue
                if antigo is not None:
                    atual[ext_hash] = atual.pop(antigo)
                    existe = True
                    tally["would_rekey"] += 1
                if key is None and not existe:
                    tally["would_reject"] += 1  # linha incompleta só serve para achar o evento existente
                    if so_falta_o_dono:
                        recusa_dono(ext_hash)
                    continue
                if existe:
                    if ext_hash not in self._sol_criaria:
                        self._sol_existente.add(ext_hash)
                    sid = atual[ext_hash]
                    if sid is None:  # criado nesta execução: a linha repetida não entra
                        if virada:
                            _conta(contagem, "repetido_no_arquivo")
                    elif virada:
                        if key is None:
                            _conta(contagem, "existente_linha_incompleta", _motivo_linha_incompleta(r))
                        if sid in vistos:
                            _conta(contagem, "repetido_no_arquivo")
                            tally["would_skip_same"] += 1
                            continue
                        vistos.add(sid)
                        sol = por_id[sid]
                        tocado = _tocado(sol, logs_idx.get(sid, []), sid in admin_idx)
                        parts_csv = ctx["parts_csv"].get(ext_hash, [])
                        plano = self._plano_virada(sol, r, key, tocado, parts_por_sol.get(sid, []), parts_csv, ctx)
                        _somar_contagem(contagem, plano["c"])
                        if plano["conjunto"]:
                            conjunto_incompleto.append(_item_conjunto(f"s{sid}", plano["conjunto"], r))
                        tally["would_update" if plano["c"]["evento_atualizado"] else "would_skip_same"] += 1
                        continue
                elif _linha_apagada(r, ext_hash, key, apagados, vagas_apagadas):
                    # Apagado no sistema (tela ou script): a carga não recria (plano da virada, item 11).
                    tally["would_skip_same"] += 1
                    skip_reasons["apagado_no_sistema"] += 1
                    continue
                elif key is not None and key[3] < hoje and not virada:
                    # Evento novo no passado não nasce (fica para a virada), espelha o apply.
                    tally["would_skip_same"] += 1
                    skip_reasons["evento_passado_novo"] += 1
                    self._sol_passado_novo.add(ext_hash)
                    continue
                elif key is not None and key[5] <= key[4]:
                    # Mesma data e fuso: fim <= inicio, o apply pula (constraint solicitacao_fim_gt_inicio).
                    tally["would_reject"] += 1
                    reject_reasons["fim_antes_do_inicio"] += 1
                    continue
                elif key is not None and dono_sem_cadastro:
                    # Evento novo de dono sem conta não nasce (decisão do dono, 07/11/2026): lista para o ensaio.
                    tally["would_reject"] += 1
                    recusa_dono(ext_hash)
                    continue
                elif key is not None:
                    self._sol_criaria[ext_hash] = key[7]
                    atual[ext_hash] = None
                    if _vaga_da_chave(key)[2].astimezone(ZoneInfo("UTC")).strftime("%d/%m/%Y %H:%M") in apagados_admin:
                        # Mesmo início de um evento apagado pelo admin: só conta, para o dono conferir.
                        tally["possivel_apagado_pelo_admin"] += 1
                    if virada and _marca_da_linha(r):
                        _conta(contagem, "marca_fora_do_sistema")
                    conj = self._conjunto_da_linha(r)
                    if conj is not None and conj[1]:
                        conjunto_incompleto.append(_item_conjunto(ext_hash, conj[1], r))
                    elif conj is not None:
                        _conta(contagem, "conjunto_criado")
                    if virada and key[3] <= HISTORICO_ATE:
                        _conta(contagem, "historico_criado")
                    if (
                        key[2] in tipos_formacao
                        and key[3] >= hoje
                        and not _to_bool(r.get("cancelado"))
                        and numero_da_formacao(r.get("encontro")) is None
                    ):
                        formacao_sem_numero.append(ext_hash)
                st, _ = diff_and_classify({} if existe else None, {}, protected)
                tally[st] += 1
                if st == "would_create" and _to_bool(r.get("cancelado")):
                    tally["would_create_cancelada"] += 1
            tally["skip_reasons"] = skip_reasons
            tally["reject_reasons"] = reject_reasons
            tally["solicitante_cpf_sem_cadastro_eventos"] = sorted(sem_cadastro_eventos)
            tally["conjunto_incompleto_eventos"] = _lista_conjunto(conjunto_incompleto)
            tally["conjunto_fora_dos_combos"] = _lista_conjunto(conjunto_incompleto, fora_dos_combos=True)
            tally["formacao_sem_numero"] = len(formacao_sem_numero)
            tally["formacao_sem_numero_eventos"] = sorted(formacao_sem_numero)
            if virada:
                tally["virada"] = contagem
                # Evento de prod que a planilha não traz mais (nem como id antigo): só conta, por quando ×
                # status × categoria. Quem reprova é o script das sumidas (decisão 8 do dono).
                citados = ids_proprios | {
                    str(a).strip() for r in rows for a in _parse_json_list(r.get("evento_ids_anteriores"))
                }
                fora: dict[str, int] = {}
                for sol in por_id.values():
                    if sol.external_hash in citados:
                        continue
                    quando = "futuro" if timezone.localtime(sol.fim, _FORTALEZA_TZ).date() >= hoje else "passado"
                    cat = _tocado(sol, logs_idx.get(sol.id, []), sol.id in admin_idx)[0]
                    chave = f"{quando}:{sol.status}:{cat}"
                    fora[chave] = fora.get(chave, 0) + 1
                tally["existente_fora_do_csv"] = fora

        elif name == "participation":
            # Liga por evento_id (fallback evento_hash_natural) → solicitacao.external_hash. Papel do CSV (posição), não cargo.
            # IMP-2: espelha o apply, que só vincula a evento criado nesta execução. Usa o que o classify de
            # solicitacao (antes, por ENTITY_ORDER) previu: evento que seria criado → would_create; evento que
            # já existe (ou re-chaveado) ou passado novo → skip com motivo; o resto (órfã) → would_reject.
            # Linha COORDENADOR do próprio solicitante vira skip: o apply de solicitacao já o vinculou.
            # O resto da resolução de usuário/dedup fica para o apply.
            existentes = self._sol_existente
            if existentes is None:  # sem solicitacao.csv: só o que já está no banco
                existentes = set(
                    Solicitacao.objects.exclude(external_hash__isnull=True).values_list("external_hash", flat=True)
                )
            skip_reasons = {"evento_existente": 0, "evento_passado_novo": 0, "coordenador_solicitante": 0}
            # Desde 03/11/2026 o COORD_ACOMPANHA ocupa a agenda e só entra pela tela (gerência e agenda
            # conferidas); o contrato v13 não traz esse papel. Vindo do CSV: recusado com motivo.
            reject_reasons = {"coord_acompanha_do_csv": 0}
            cpf_idx: dict[str, int] | None = None
            for r in rows:
                ehash = (r.get("evento_id") or r.get("evento_hash_natural") or "").strip()
                role = _map_participation_role(r.get("role"))
                if not ehash or role is None:
                    tally["would_reject"] += 1
                elif role == Participation.Role.COORD_ACOMPANHA:
                    tally["would_reject"] += 1
                    reject_reasons["coord_acompanha_do_csv"] += 1
                elif ehash in self._sol_criaria:
                    # Resolve toda linha, como o apply: o dry-run conta as mesmas divergências e CPFs sem
                    # cadastro (#2035) que o apply vai gravar.
                    cpf_idx = self._usuario_cpf_index() if cpf_idx is None else cpf_idx
                    u = self._resolve_participante(r, cpf_idx)
                    if role == Participation.Role.COORDENADOR and u is not None and u.id == self._sol_criaria[ehash]:
                        tally["would_skip_same"] += 1
                        skip_reasons["coordenador_solicitante"] += 1
                        continue
                    tally["would_create"] += 1
                elif ehash in existentes:
                    tally["would_skip_same"] += 1
                    skip_reasons["evento_existente"] += 1
                elif ehash in self._sol_passado_novo:
                    tally["would_skip_same"] += 1
                    skip_reasons["evento_passado_novo"] += 1
                else:
                    tally["would_reject"] += 1
            tally["skip_reasons"] = skip_reasons
            tally["reject_reasons"] = reject_reasons

        elif name == "formacao":
            # Filha de PlanoFormacoes. NK (plano_id, numero_formacao); plano pai resolvido por
            # (municipio, projeto, ano) via `_resolve_plano_id` (coluna `ano`; sem ela, data → par único).
            # Plano/FK ausente ou numero fora de 1..15 (CheckConstraint) → would_reject. Existence-based.
            mun_idx = self._municipio_index()
            existing = set(Formacao.objects.values_list("plano_id", "numero_formacao"))
            reasons = {"ano_ausente": 0, "plano_do_ano_ausente": 0}
            for r in rows:
                plano_id = self._resolve_plano_id(r, mun_idx, "data_formacao")
                numero = _parse_int(r.get("numero_formacao"))
                if (
                    plano_id is None
                    and not (numero is None or not (1 <= numero <= 15))
                    and self._plano_nasce_na_carga(r, mun_idx)
                ):
                    tally["would_create"] += 1
                    continue
                if plano_id is None or numero is None or not (1 <= numero <= 15):
                    tally["would_reject"] += 1
                    motivo = self._motivo_filha_sem_plano(r, mun_idx) if plano_id is None else None
                    if motivo:
                        reasons[motivo] += 1
                    continue
                st, _ = diff_and_classify({} if (plano_id, numero) in existing else None, {}, protected)
                tally[st] += 1
            tally["reject_reasons"] = reasons

        elif name == "acompanhamento":
            # Filha de PlanoFormacoes. NK (plano_id, tipo); tipo ∈ {primeiro, segundo} (choices, sem
            # CheckConstraint no BD → guard aqui p/ não gravar valor fora do domínio). Existence-based.
            mun_idx = self._municipio_index()
            existing = set(Acompanhamento.objects.values_list("plano_id", "tipo"))
            reasons = {"ano_ausente": 0, "plano_do_ano_ausente": 0}
            for r in rows:
                plano_id = self._resolve_plano_id(r, mun_idx, "data_acompanhamento")
                tipo = (r.get("tipo") or "").strip().lower()
                if (
                    plano_id is None
                    and not (tipo not in _ACOMPANHAMENTO_TIPOS)
                    and self._plano_nasce_na_carga(r, mun_idx)
                ):
                    tally["would_create"] += 1
                    continue
                if plano_id is None or tipo not in _ACOMPANHAMENTO_TIPOS:
                    tally["would_reject"] += 1
                    motivo = self._motivo_filha_sem_plano(r, mun_idx) if plano_id is None else None
                    if motivo:
                        reasons[motivo] += 1
                    continue
                st, _ = diff_and_classify({} if (plano_id, tipo) in existing else None, {}, protected)
                tally[st] += 1
            tally["reject_reasons"] = reasons

        elif name == "prova":
            # Filha de PlanoFormacoes. NK (plano_id, numero_prova); numero ∈ 1..3 (CheckConstraint).
            # Existence-based.
            mun_idx = self._municipio_index()
            existing = set(Prova.objects.values_list("plano_id", "numero_prova"))
            reasons = {"ano_ausente": 0, "plano_do_ano_ausente": 0}
            for r in rows:
                plano_id = self._resolve_plano_id(r, mun_idx, "data_prova")
                numero = _parse_int(r.get("numero_prova"))
                if (
                    plano_id is None
                    and not (numero is None or not (1 <= numero <= 3))
                    and self._plano_nasce_na_carga(r, mun_idx)
                ):
                    tally["would_create"] += 1
                    continue
                if plano_id is None or numero is None or not (1 <= numero <= 3):
                    tally["would_reject"] += 1
                    motivo = self._motivo_filha_sem_plano(r, mun_idx) if plano_id is None else None
                    if motivo:
                        reasons[motivo] += 1
                    continue
                st, _ = diff_and_classify({} if (plano_id, numero) in existing else None, {}, protected)
                tally[st] += 1
            tally["reject_reasons"] = reasons

        elif name == "availability_block":
            # Bloco de disponibilidade de formador. usuario por CPF (FK PROTECT NOT NULL → sem match
            # = reject). tipo ∈ {T, P} (CheckConstraint). inicio/fim datetime local → UTC; fim ≤ inicio
            # viola a constraint → reject. NK (usuario, inicio, fim, tipo). Existence-based.
            # A partir do corte, alvo inativo ou sem papel vigente → reject (#1643, `_motivo_alvo_bloqueio`). O papel
            # que a equipe_gerencia do mesmo pacote cria conta (`_papel_criaria`), como no apply.
            cpf_idx = self._usuario_cpf_index()
            ativos, com_papel = self._alvos_de_bloqueio()
            alvos = (ativos, com_papel | self._papel_criaria)
            existing = set(AvailabilityBlock.objects.values_list("usuario_id", "inicio", "fim", "tipo"))
            reasons = {
                "cpf_sem_usuario": 0,
                "tipo_invalido": 0,
                "data_invalida": 0,
                "alvo_inativo": 0,
                "alvo_sem_papel": 0,
            }
            for r in rows:
                usr_id = cpf_idx.get(normalize_cpf_digits(r.get("usuario_cpf") or ""))
                tipo = (r.get("tipo") or "").strip().upper()
                inicio = _parse_local_datetime(r.get("inicio"))
                fim = _parse_local_datetime(r.get("fim"))
                if usr_id is None:
                    motivo = "cpf_sem_usuario"
                elif tipo not in ("T", "P"):
                    motivo = "tipo_invalido"
                elif inicio is None or fim is None or fim <= inicio:
                    motivo = "data_invalida"
                else:
                    motivo = _motivo_alvo_bloqueio(usr_id, inicio, *alvos)
                if motivo:
                    tally["would_reject"] += 1
                    reasons[motivo] += 1
                    continue
                st, _ = diff_and_classify({} if (usr_id, inicio, fim, tipo) in existing else None, {}, protected)
                tally[st] += 1
            tally["reject_reasons"] = reasons

        elif name == "deslocamento":
            # Deslocamento de formador (origem/destino TEXTO, não FK). usuario por CPF (PROTECT NOT
            # NULL → sem match = reject); start/end obrigatórios. NK = external_hash (SHA1 ADR-012)
            # sobre (usuario, start, end, origem, destino, observacao) — observacao ENTRA (RELAY 31:
            # senão ida/volta colapsam). Existence-based por hash.
            cpf_idx = self._usuario_cpf_index()
            existing = set(
                Deslocamento.objects.exclude(external_hash__isnull=True).values_list("external_hash", flat=True)
            )
            for r in rows:
                fields = self._deslocamento_fields(r, cpf_idx)
                if fields is None:
                    tally["would_reject"] += 1
                    continue
                st, _ = diff_and_classify({} if fields[-1] in existing else None, {}, protected)
                tally[st] += 1

        if name in _CONSUMED_FIELDS and rows:
            # Guardrail: colunas presentes no CSV que o handler não lê (aliases já contam como consumidos).
            tally["ignored_fields"] = sorted(set(rows[0].keys()) - _CONSUMED_FIELDS[name])
        if name not in APPLIABLE:
            # produto/gerencia classificam, mas o apply não os grava: o relatório diz isso.
            tally["nota"] = "só leitura, não grava"

        tally["export_rows"] = len(rows)
        return tally

    def _resolve_plano_id(self, r: dict[str, str], mun_idx: dict[tuple[str, str], int], date_field: str) -> int | None:
        """Resolve o PlanoFormacoes pai de uma filha (formacao/acompanhamento/prova) por
        (municipio, projeto, ano).

        `ano` vem da coluna `ano` do CSV da filha — o MESMO dado do pai (contrato v16.7/RELAY 31),
        não derivado. Com a coluna no CSV, vale só o plano daquele ano: vazia/ilegível ou declarada
        sem plano do ano → None (#906/#1832; nunca o plano de outro ano nem o do par único). Só o CSV
        SEM a coluna (contratos antigos/fixtures) usa o fallback: ano derivado de `date_field.year`
        (as datas da fonte vêm DD/MM sem ano → derivação NÃO é confiável para planos de outros anos);
        depois o ÚNICO plano do par (golden 1:1).

        Fail-safe: par (mun, proj) com planos em anos distintos e `ano` desconhecido → ambíguo →
        None (rejeita a filha, não chuta um plano arbitrário). Co-liderança no MESMO (mun, proj,
        ano) = 1 plano com N coordenadores (M2M, #1957): a UniqueConstraint garante 1 plano por
        (mun, proj, ano), então o resolver casa esse plano único e as filhas co-lideradas anexam a ele."""
        mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
        proj_id = self.resolve_projeto(r.get("projeto") or "")
        if mun_id is None or proj_id is None:
            return None
        qs = PlanoFormacoes.objects.filter(municipio_id=mun_id, projeto_id=proj_id)
        if "ano" in r:
            ano_col = _parse_int(r["ano"])
            if ano_col is None:
                return None
            return qs.filter(ano=ano_col).values_list("id", flat=True).first()  # UniqueConstraint → ≤1
        d = _parse_iso_date(r.get(date_field))
        ano = d.year if d is not None else None
        if ano is not None:
            matched = qs.filter(ano=ano).values_list("id", flat=True).first()  # UniqueConstraint → ≤1
            if matched is not None:
                return matched
        ids = list(qs.values_list("id", flat=True)[:2])
        return ids[0] if len(ids) == 1 else None

    def _plano_nasce_na_carga(self, r: dict[str, str], mun_idx: dict[tuple[str, str], int]) -> bool:
        """A filha declara um ano cujo plano o classify de plano_formacao prevê criar no mesmo pacote."""
        if "ano" not in r or not self._plano_criaria:
            return False
        ano = _parse_int(r["ano"])
        mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
        proj_id = self.resolve_projeto(r.get("projeto") or "")
        if ano is None or mun_id is None or proj_id is None:
            return False
        return (mun_id, proj_id, ano) in self._plano_criaria

    def _motivo_filha_sem_plano(self, r: dict[str, str], mun_idx: dict[tuple[str, str], int]) -> str | None:
        """Motivo do reject da filha cujo plano pai não resolveu, quando o CSV tem a coluna `ano`:
        `ano_ausente` (vazia/ilegível) ou `plano_do_ano_ausente` (declarada, FK ok, sem plano do ano nem
        no banco nem no plano_formacao do mesmo pacote). Sem a coluna → None (sem motivo)."""
        if "ano" not in r:
            return None
        if _parse_int(r["ano"]) is None:
            return "ano_ausente"
        mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
        if mun_id is None or self.resolve_projeto(r.get("projeto") or "") is None:
            return None
        return "plano_do_ano_ausente"

    def _deslocamento_fields(
        self, r: dict[str, str], cpf_idx: dict[str, int]
    ) -> tuple[int, str, str, date, date, str, str] | None:
        """Resolve os campos de um deslocamento + o external_hash (ponto único, classify e apply).
        None se usuario (por CPF) ou datas (start/end) não resolvem. origem/destino são texto (não
        FK); observacao ENTRA no hash (RELAY 31: senão ida/volta colapsam)."""
        usr_id = cpf_idx.get(normalize_cpf_digits(r.get("usuario_cpf") or ""))
        start = _parse_iso_date(r.get("start_date"))
        end = _parse_iso_date(r.get("end_date"))
        if usr_id is None or start is None or end is None:
            return None
        origem = (r.get("origem") or "").strip()[:200]
        destino = (r.get("destino") or "").strip()[:200]
        obs = (r.get("observacao") or "").strip()
        h = stable_import_hash(str(usr_id), start.isoformat(), end.isoformat(), origem, destino, obs)
        return (usr_id, origem, destino, start, end, obs, h)

    @staticmethod
    def _dat_compra_nk(r: dict[str, str], mun_id: int | None, proj_id: int | None) -> tuple[Any, ...]:
        """NK existence-based da compra: (mun, proj, descricao, tipo, quantidade, data_compra).

        `data_compra` faz parte da NK (alinhado ao dedupe_key do contrato): duas compras iguais em
        tudo menos a data (ex.: mesmo kit de professor comprado em 15/05 e 25/05) sao DISTINTAS —
        sem a data elas colidiam e a 2a era descartada, causando under-count de nr_codigos.

        `ano_uso` NÃO faz parte da NK (RELAY-53): é atributo da compra, e a planilha o preenche
        depois ("Usará a coleção em 2027"). Com ele na chave, a 2ª carga criou cópia de 42 compras
        em prod. Medido nas 13 versões do dat_compra.csv: tirá-lo não junta nenhuma linha distinta.

        `projeto` FAZ parte da NK: Superativar MAT 5 e PORT 5 são compradas no mesmo município, dia,
        tipo e quantidade (~50 pares na v32), e só a descrição — texto livre, já trocado entre
        Mat/Port em Atibaia e Mucambo — as separaria. Sem o projeto, a 2ª sumiria calada. O custo:
        projeto renomeado entre versões ('TEMA' → 'TEMA 1') vira compra nova (would_create visível
        no dry-run); reconciliar o projeto no banco antes de reimportar (imports.spec.md).
        """
        return (
            mun_id,
            proj_id,
            (r.get("descricao_produto") or "").strip(),
            (r.get("tipo") or "").strip() or None,
            _parse_int(r.get("quantidade")),
            _parse_iso_date(r.get("data_compra")),
        )

    def _indice_produto(self) -> _IndiceProduto:
        """Índice de produto do classify e do apply de dat_compra: o banco mais o par ERP→id curto do produto.csv."""
        banco: dict[str, tuple[int, int]] = {}
        ambiguos: set[str] = set()
        for pid, codigo, proj_id in Produto.objects.values_list("id", "codigo", "projeto_id"):
            key = _norm_codigo(codigo)
            if not key:
                continue
            if key in banco and banco[key][0] != pid:
                ambiguos.add(key)
            banco.setdefault(key, (pid, proj_id))
        for key in ambiguos:
            banco.pop(key, None)
        nomes, par = _traducao_erp(self._load("produto"))
        return _IndiceProduto(banco=banco, ambiguos=frozenset(ambiguos), nomes_curto=nomes, par_erp=par)

    @staticmethod
    def _projetos_para_guarda() -> dict[int, Projeto]:
        """Projetos com o que `produto_cabe_na_compra` lê (id e coleção), numa consulta."""
        return Projeto.objects.only("id", "projeto_geral_id").in_bulk()

    @staticmethod
    def _produto_da_compra(
        indice: _IndiceProduto, projetos: dict[int, Projeto], r: dict[str, str], proj_id: int
    ) -> tuple[int | None, str]:
        """(produto_id, motivo) da linha de compra. Motivo vazio = liga; `outro_projeto` = o produto é de outra
        coleção (guarda #1632, a compra fica sem produto); senão, por que o código não resolve."""
        achado, motivo = indice.resolver(r.get("produto_codigo") or "", r.get("projeto") or "")
        if achado is None:
            return None, motivo
        pid, prod_proj = achado
        if not produto_cabe_na_compra(projetos[prod_proj], projetos[proj_id]):
            return None, "outro_projeto"
        return pid, ""

    def _plano_produto(self, rows: list[dict[str, str]]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        """Regra do produto real (lote E2), a mesma no classify e no apply. Devolve (contagens, produtos a criar).

        Produto real = linha com `codigo_erp` vazio e `fonte=Produtos` (o id curto) cujo código, por `_norm_codigo`,
        ainda não está no banco, com projeto que resolve. Linha com `codigo_erp` é ruído do ERP: skip pela natureza
        (`erp_ja_no_banco` conta a que já está no banco). Sem as colunas `codigo_erp` e `fonte` (contrato antigo),
        tudo é recusado: o export antigo criaria os 585 ruídos do v40. `would_create_codigos` é a lista que o dono
        aprova (catálogo, sem dado pessoal), com o gêmeo no catálogo (mesmo projeto, nome e tipo de outro id curto
        do arquivo) e as compras do pacote que usam o produto, pelo id curto ou pelo par do ERP."""
        tally: dict[str, Any] = {"would_create": 0, "would_skip_same": 0, "would_reject": 0}
        reasons: dict[str, int] = dict.fromkeys(_PRODUTO_REJEITOS, 0)
        pulos: dict[str, int] = dict.fromkeys(_PRODUTO_PULOS, 0)
        novos: list[dict[str, Any]] = []
        extras: dict[str, Any] = {"erp_ja_no_banco": 0, "gemeo_no_catalogo": 0, "produto_projeto_sem_colecao": 0}
        if rows and not {"codigo_erp", "fonte"} <= rows[0].keys():
            reasons["contrato_sem_codigo_erp"] = tally["would_reject"] = len(rows)
            rows = []
        if self._pidx is None:
            self._pidx = build_projeto_index()
        no_banco = {_norm_codigo(c) for c in Produto.objects.values_list("codigo", flat=True)}
        vistos: set[str] = set()
        for r in rows:
            codigo = (r.get("codigo") or "").strip()
            key = _norm_codigo(codigo)
            if not key:
                tally["would_reject"] += 1
                reasons["codigo_vazio"] += 1
            elif _eh_linha_erp(r):
                tally["would_skip_same"] += 1
                pulos[_motivo_linha_erp(r)] += 1
                extras["erp_ja_no_banco"] += key in no_banco
            elif _norm(r.get("fonte") or "") != "PRODUTOS":
                tally["would_reject"] += 1
                reasons["fonte_inconsistente"] += 1
            elif key in no_banco:
                tally["would_skip_same"] += 1
                pulos["ja_existe"] += 1
            else:
                res = resolve_projeto_export(r.get("projeto") or "", index=self._pidx)
                if res.status != "matched" or res.projeto is None:
                    tally["would_reject"] += 1
                    reasons["projeto_nao_resolvido"] += 1
                elif key in vistos:
                    tally["would_reject"] += 1
                    reasons["codigo_repetido_no_arquivo"] += 1
                else:
                    vistos.add(key)
                    novos.append({"key": key, "codigo": codigo, "linha": r, "projeto": res.projeto})
        tally["would_create"] = len(novos)
        tally["reject_reasons"] = reasons
        tally["skip_reasons"] = pulos

        def assinatura(r: dict[str, str]) -> tuple[str, str, str]:
            return (_norm(r.get("projeto") or ""), _norm(r.get("nome") or ""), _norm(r.get("tipo") or ""))

        curtos: dict[tuple[str, str, str], list[str]] = {}
        for r in rows:
            if not _eh_linha_erp(r) and (r.get("codigo") or "").strip():
                curtos.setdefault(assinatura(r), []).append((r.get("codigo") or "").strip())
        _nomes, par = _traducao_erp(rows)
        compras: dict[str, int] = {}
        for c in self._load("dat_compra"):
            k = _norm_codigo(c.get("produto_codigo") or "")
            k = par.get(k, k)
            compras[k] = compras.get(k, 0) + 1
        lista: list[dict[str, Any]] = []
        for n in novos:
            gemeos = [c for c in curtos.get(assinatura(n["linha"]), []) if _norm_codigo(c) != n["key"]]
            extras["gemeo_no_catalogo"] += bool(gemeos)
            extras["produto_projeto_sem_colecao"] += n["projeto"].projeto_geral_id is None
            lista.append(
                {
                    "codigo": n["codigo"],
                    "nome": (n["linha"].get("nome") or "").strip(),
                    "projeto": n["projeto"].nome,
                    "compras_no_pacote": compras.get(n["key"], 0),
                    "gemeo_de": gemeos,
                }
            )
        tally["would_create_codigos"] = lista
        tally.update(extras)
        return tally, novos

    def _zerar_contagem_de_pessoas(self) -> None:
        """Os acumuladores do #2035 valem por rodada: o relatório não carrega contagem de outra."""
        self._email_cpf_divergente = set()
        self._cpf_sem_cadastro = {}

    def run(self) -> dict[str, Any]:
        manifest = self._read_manifest()
        contrato_faltando = self._contrato_faltando(manifest)
        apply_blocked = bool(self.apply) and not self.allow
        self._zerar_contagem_de_pessoas()
        self._apply_sem_cadastro_eventos = []
        self._apply_conjunto_incompleto = []

        por_entidade: dict[str, Any] = {}
        for name in ENTITY_ORDER:
            fp = os.path.join(self.path, f"{name}.csv")
            if not os.path.exists(fp):
                continue
            if name in IMPLEMENTED:
                por_entidade[name] = self._classify_master(name)
            else:
                por_entidade[name] = {"status": "not_implemented", "export_rows": len(self._load(name))}
        if self.mode == "virada" and os.path.exists(os.path.join(self.path, "solicitacao.csv")):
            por_entidade["gcal_adocao"] = self._gcal_adocao(escrever=False)

        # ── escrita (create-only) — só se apply + allowlist; NÃO exercida no skeleton ──
        applied: dict[str, int] = {}
        # CON-12: pacote fora do contrato não grava nada (a trava fica aqui, não só no comando).
        fora_do_contrato = bool(contrato_faltando["arquivos"] or contrato_faltando["colunas"])
        if self.apply and self.allow and self.mode in ("create-only", "virada") and not fora_do_contrato:
            # O relatório do apply conta o que o apply resolveu, não o classify.
            self._zerar_contagem_de_pessoas()
            applied = self._apply_create_only()

        return {
            "phase": "EXPORT_CONTRACT_IMPORTER",
            "mode": self.mode,
            "apply": self.apply,
            "apply_blocked": apply_blocked,
            "allow": list(self.allow),
            # SEG-17: o manifest real traz listas com nomes de pessoas; o relatório (e o --json) leva só metadados.
            "manifest": {k: manifest[k] for k in _MANIFEST_NO_RELATORIO if k in manifest},
            # CON-12: só nomes de arquivo e de coluna; com algo aqui, `applied` fica vazio.
            "contrato_faltando": contrato_faltando,
            "por_entidade": por_entidade,
            "applied": applied,
            # Pares distintos u<id>→u<id> (e-mail × CPF) em que valeu o CPF; só ids internos, sem dado pessoal.
            "participante_email_cpf_divergente": len(self._email_cpf_divergente),
            "participante_email_cpf_divergente_pares": [f"u{a}→u{b}" for a, b in sorted(self._email_cpf_divergente)],
            # CPF válido sem cadastro (a pessoa fica de fora), quantos deles o e-mail da linha resolveria e a quais
            # contas (só u<id>).
            "participante_cpf_sem_cadastro": len(self._cpf_sem_cadastro),
            "participante_cpf_sem_cadastro_email_resolveria": sum(1 for v in self._cpf_sem_cadastro.values() if v),
            "participante_cpf_sem_cadastro_email_contas": [
                f"u{i}" for i in sorted(set[int]().union(*self._cpf_sem_cadastro.values()))
            ],
            # `evento_id` que o apply NÃO criou porque o dono tem CPF válido sem cadastro (vazio sem apply).
            "apply_solicitante_cpf_sem_cadastro_eventos": sorted(self._apply_sem_cadastro_eventos),
            # #2036: combo que o apply não completou, e linha fora dos combos, com o motivo (vazias sem apply).
            "apply_conjunto_incompleto_eventos": _lista_conjunto(self._apply_conjunto_incompleto),
            "apply_conjunto_fora_dos_combos": _lista_conjunto(self._apply_conjunto_incompleto, fora_dos_combos=True),
            "protected_fields": {k: sorted(v) for k, v in PROTECTED_FIELDS.items()},
            **({"virada_aplicada": self._virada_aplicada} if self.mode == "virada" else {}),
        }

    def _apply_create_only(self) -> dict[str, int]:
        """Cria SOMENTE would_create das entidades em allow (create-only). Transacional."""
        applied: dict[str, int] = {}
        with transaction.atomic():
            # Ordena por ENTITY_ORDER (master → operacional): o apply itera `self.allow`, que preserva a
            # ordem de CLI — sem isto, `--allow-entity plano_formacao dat_coordenador` resolveria planos
            # ANTES de criar coordenadores (índice vazio → coordenador_id NULL), sem reparo (create-only).
            for name in sorted(
                self.allow, key=lambda n: ENTITY_ORDER.index(n) if n in ENTITY_ORDER else len(ENTITY_ORDER)
            ):
                if name not in IMPLEMENTED:
                    continue
                if name == "gcal_adocao":
                    if self.mode == "virada":
                        if self.gcal_verificado is None:
                            raise ValueError("gcal_adocao só grava com o arquivo do conferir_gcal_adocao (decisão D63)")
                        applied[name] = self._gcal_adocao(escrever=True)["would_adopt_gcal"]
                    continue
                if name == "usuario":
                    # NK = CPF (nao `nome`); atribui Group -> handler dedicado.
                    applied[name] = self._apply_usuario(self._load(name))
                    continue
                if name == "equipe_gerencia":
                    # NK = (gerencia, usuario, papel); CSV usa `usuario_cpf`/`gerencia` (setor), não
                    # `nome` → handler dedicado (o loop genérico gravaria 0 = silent-gap).
                    applied[name] = self._apply_equipe_gerencia(self._load(name))
                    continue
                if name == "dat_cadastro":
                    created_cad, cad_ano_preenchido = self._apply_dat_cadastro(self._load(name))
                    applied[name] = created_cad
                    if cad_ano_preenchido:
                        applied["dat_cadastro__ano_preenchido"] = cad_ano_preenchido
                    continue
                if name == "dat_registro":
                    created_reg, ano_preenchido = self._apply_dat_registro(self._load(name))
                    applied[name] = created_reg
                    if ano_preenchido:
                        applied["dat_registro__ano_preenchido"] = ano_preenchido
                    continue
                if name == "dat_compra":
                    # Create-only + ligação da compra do banco sem produto (seed-if-empty, lote E2), reportada à
                    # parte como o dat_registro__ano_preenchido.
                    created_dc, ligados, de_outro_projeto = self._apply_dat_compra(self._load(name))
                    applied[name] = created_dc
                    if ligados:
                        applied["dat_compra__produto_ligado"] = ligados
                    if de_outro_projeto:
                        applied["dat_compra__produto_de_outro_projeto"] = de_outro_projeto
                    continue
                if name == "produto":
                    # Lote E2: só o produto real (`_plano_produto`), numa execução própria antes de dat_compra.
                    applied[name] = self._apply_produto(self._load(name))
                    continue
                if name == "dat_coordenador":
                    # Handler dedicado (fecha silent-gap M18-09: CSV usa `usuario`, não `nome` → o loop
                    # genérico gravaria 0). Cria com CPF do master (`usuario_cpf`).
                    applied[name] = self._apply_dat_coordenador(self._load(name))
                    continue
                if name == "projeto":
                    # Handler dedicado (resolver + PG + fluxo); NÃO o loop genérico (nome__iexact).
                    # Create-only + reconcile de setor/sem_operacao em projeto existente (#1897,
                    # reportado à parte — mesmo shape do solicitacao/plano_formacao).
                    created_pr, reconciled_pr = self._apply_projeto(self._load(name))
                    applied[name] = created_pr
                    if reconciled_pr:
                        applied["projeto__reconciled"] = reconciled_pr
                    continue
                if name == "dat_acao":
                    # Handler dedicado (NK com ano; CSV sem coluna `nome` → o loop genérico gravaria 0).
                    applied[name] = self._apply_dat_acao(self._load(name))
                    continue
                if name == "plano_formacao":
                    # Handler dedicado (NK com ano; CSV sem coluna `nome` → o loop genérico gravaria 0 = silent-gap).
                    # Create-only do plano + reconcile do M2M coordenadores em plano existente (reportado à parte).
                    created_pf, reconciled_pf = self._apply_plano_formacao(self._load(name))
                    applied[name] = created_pf
                    if reconciled_pf:
                        applied["plano_formacao__coordenadores_reconciled"] = reconciled_pf
                    continue
                if name == "solicitacao":
                    # Create-only da Solicitacao + reconcile de segmento_norm (autoritativo do import,
                    # reportado à parte — #1896). Mesmo shape do plano_formacao/coordenadores.
                    created_sol, reconciled_sol, canceladas, rechaveadas, passadas = self._apply_solicitacao(
                        self._load(name)
                    )
                    applied[name] = created_sol
                    if reconciled_sol:
                        applied["solicitacao__segmento_norm_reconciled"] = reconciled_sol
                    if canceladas:
                        applied["solicitacao__cancelada_reprovada"] = canceladas
                    if rechaveadas:
                        applied["solicitacao__rechaveada"] = rechaveadas
                    if passadas:
                        applied["solicitacao__pulada_passado"] = passadas
                    if self._virada_atualizadas:
                        applied["solicitacao__virada_atualizada"] = self._virada_atualizadas
                    continue
                if name == "participation":
                    # DEPOIS de solicitacao (ENTITY_ORDER garante): liga só ao evento criado nesta execução.
                    applied[name] = self._apply_participation(self._load(name))
                    continue
                if name == "formacao":
                    # Filha de PlanoFormacoes (DEPOIS de plano_formacao por ENTITY_ORDER). CSV sem `nome`.
                    applied[name] = self._apply_formacao(self._load(name))
                    continue
                if name == "acompanhamento":
                    applied[name] = self._apply_acompanhamento(self._load(name))
                    continue
                if name == "prova":
                    applied[name] = self._apply_prova(self._load(name))
                    continue
                if name == "availability_block":
                    applied[name] = self._apply_availability_block(self._load(name))
                    continue
                if name == "deslocamento":
                    applied[name] = self._apply_deslocamento(self._load(name))
                    continue
                created = 0
                pg_idx = self._projeto_geral_index() if name == "projeto_geral" else {}
                mun_idx = self._municipio_index() if name == "municipio" else {}
                # Existe = mesmo índice do classify (sem acento/caixa): 'Formacao' não recria 'Formação' (ISS-1658 b).
                area_idx = self._dat_area_index() if name == "dat_area" else {}
                tipo_idx = self._tipo_evento_index() if name == "tipo_evento" else {}
                for r in self._load(name):
                    nome = (r.get("nome") or "").strip()
                    if not nome:
                        continue
                    if name == "dat_area" and _norm(nome) not in area_idx:
                        area_idx[_norm(nome)] = DATArea.objects.create(nome=nome).pk
                        created += 1
                    elif name == "municipio":
                        # Existe = mesmo índice do classify (sem acento/caixa): 'Acarau' não recria 'Acaraú'.
                        uf = (r.get("uf") or "").upper()
                        if (_norm(nome), uf) not in mun_idx:
                            novo_mun = Municipio.objects.create(nome=nome, uf=uf, ativo=_to_bool(r.get("ativo")))
                            mun_idx[(_norm(nome), uf)] = novo_mun.pk
                            created += 1
                    elif name == "projeto_geral" and _norm(nome) not in pg_idx:
                        # Existe = mesmo índice da resolução (sem acento/caixa, com os apelidos de família):
                        # o nome antigo de uma família juntada NÃO recria a família.
                        if _norm(nome) in _AMBIGUOUS_PG_NAMES:
                            continue  # alias ambíguo (regra divergente) → decisão humana, não criar
                        novo_pg = ProjetoGeral.objects.create(
                            nome=nome, usa_avaliar=_to_bool(r.get("usa_avaliar")), **_pg_calc_fields(r)
                        )
                        pg_idx[_norm(nome)] = novo_pg.pk
                        created += 1
                    elif name == "tipo_evento" and _norm(nome) not in tipo_idx:
                        tipo_idx[_norm(nome)] = TipoEvento.objects.create(
                            nome=nome,
                            descricao=(r.get("descricao") or ""),
                            cor=(r.get("cor") or ""),
                        ).pk
                        created += 1
                applied[name] = created
            if {"dat_compra", "dat_registro"} & set(self.allow):
                # Split per-year: cada (municipio, projeto) flat vira UM registro por ano de uso
                # das compras. Sem este passo os registros ficam flat (ano=None) e o cálculo de
                # nr_codigos conta o cohort errado (só compras ano_uso=None) — foi o que deixou os
                # códigos zerados em prod. Idempotente + no-op quando não há compras.
                # (o ignore abaixo: @transaction.atomic confunde o pyright sem django-stubs, que
                # acha que a chamada é do decorator; a assinatura real de split não exige args.)
                split_dat_registros()  # pyright: ignore[reportCallIssue]
                # nr_codigos vem das compras: recomputa após aplicar (ordem-independente).
                recompute_all()
        return applied

    def _require_actor(self, entity: str) -> Usuario:
        if self.actor is None:
            raise ValueError(f"apply de {entity} exige um ator (created_by): rode com --as-user <cpf>.")
        return self.actor

    def _apply_equipe_gerencia(self, rows: list[dict[str, str]]) -> int:
        """Create-only de EquipeGerencia. NK (gerencia, usuario, papel); vigência aberta
        (valid_from=hoje, valid_to=None). Gerência pela `_gerencia_da_linha` (nunca cria; não resolvida
        → pula) e usuário pelo `_resolve_usuario` do upload. Popula Gerencia.setor_canonico do row só
        quando está vazio (vocabulário de produto, de-para) — o fio de leitura do #1893. EquipeGerencia
        não audita (sem created_by) → NÃO exige actor. CPF por string (não valida dígito: a linha de
        dígito inválido casa por igualdade); papel/usuário não-resolvido → pula (nunca o substring do #1643)."""
        hoje = timezone.localdate()
        created = 0
        for r in rows:
            setor_raw = (r.get("gerencia") or r.get("setor") or "").strip()
            papel = _resolve_papel(r.get("papel"))
            if not setor_raw or papel not in _EQUIPE_PAPEIS:
                continue
            usuario = _resolve_usuario(
                r.get("usuario_cpf") or r.get("cpf") or "",
                r.get("usuario_email") or r.get("email") or "",
                r.get("usuario_nome") or r.get("nome") or "",
            )
            if usuario is None:
                continue
            gerencia, _ = _gerencia_da_linha(setor_raw)
            if gerencia is None:
                continue
            exists = EquipeGerencia.objects.filter(gerencia=gerencia, usuario=usuario, papel=papel).exists()
            travar_gerencia(gerencia)  # decide com a gerência travada, como `editar_funcoes` (corrida com a A3)
            # PR B1 + ADR-020 (anti-escalada): vínculo que dá poder não nasce por import — a linha
            # não grava nada (classify reporta `reject_reasons.vinculo_aprovador_bloqueado` ou
            # `vinculo_com_pacote_bloqueado`); concessão = superusuário.
            if not exists and vinculo_exige_superusuario(gerencia, papel):
                continue
            setor_canon = (r.get("setor_canonico") or "").strip()
            # setor_canonico é rótulo (desde o PR 9 o escopo é a gerência do projeto): só preenche o vazio, e a
            # linha EQUIPE, inerte, nem isso. Já preenchido não muda pelo import (Avançando Juntos é Vidas e traria outro setor).
            # Gerência reservada (DAT, Controle, Diretoria, SPE) também não: o setor dela é do superusuário.
            if (
                setor_canon
                and papel != EquipeGerencia.PAPEL_EQUIPE
                and not gerencia.setor_canonico
                and not gerencia_reservada(gerencia)
            ):
                gerencia.setor_canonico = setor_canon
                gerencia.save(update_fields=["setor_canonico"])
            if exists:
                continue
            EquipeGerencia.objects.create(
                gerencia=gerencia,
                usuario=usuario,
                papel=papel,
                ativo=True,
                valid_from=hoje,
                valid_to=None,
            )
            created += 1
        return created

    def _apply_dat_cadastro(self, rows: list[dict[str, str]]) -> tuple[int, int]:
        """Create-only de DATCadastro. NK (municipio, projeto_geral, plataforma, ano); a existência segue
        `_dat_cadastro_existente` (a mesma do classify). Status/data já chegam normalizados (enum/ISO) do
        export-contract v3. Única escrita em cadastro existente: o sem ano, quando é o único da tripla e o
        arquivo traz um ano só para ela, recebe esse ano (só o campo `ano`; etapas não mudam). Retorna
        `(created, ano_preenchido)`."""
        actor = self._require_actor("dat_cadastro")
        mun_idx = self._municipio_index()
        pg_idx = self._projeto_geral_index()
        anos_db = _dat_cadastro_anos()
        arquivo_anos = self._dat_cadastro_arquivo_anos(rows)
        created = 0
        ano_preenchido = 0
        for r in rows:
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            pg_id = pg_idx.get(_norm(r.get("projeto_geral") or ""))
            plataforma = (r.get("plataforma") or "").strip().upper()
            if mun_id is None or pg_id is None or plataforma not in _CAD_ETAPAS or _dat_cadastro_ano_invalido(r):
                continue
            ano = _dat_cadastro_ano(r)
            st = _dat_cadastro_existente(anos_db, arquivo_anos, (mun_id, pg_id, plataforma, ano))
            if st == "would_update":
                sem_ano = DATCadastro.objects.get(
                    municipio_id=mun_id, projeto_geral_id=pg_id, plataforma=plataforma, ano__isnull=True
                )
                sem_ano.ano = ano
                sem_ano.save(update_fields=["ano", "updated_at"])
                ano_preenchido += 1
                continue
            if st != "would_create":
                continue  # existe, ou o cadastro sem ano tem dois anos no arquivo (decide uma pessoa)
            campos: dict[str, Any] = {}
            for prefix, status_field, data_field in _CAD_ETAPAS[plataforma]:
                campos[status_field] = (r.get(f"{prefix}_status") or "pendente").strip() or "pendente"
                campos[data_field] = _parse_iso_date(r.get(f"{prefix}_data"))
            DATCadastro.objects.create(
                municipio_id=mun_id,
                projeto_geral_id=pg_id,
                plataforma=plataforma,
                ano=ano,
                created_by=actor,
                **campos,
            )
            created += 1
        return created, ano_preenchido

    def _apply_dat_acao(self, rows: list[dict[str, str]]) -> int:
        """Create-only de DATAcao. NK (municipio, projeto, ano); ano = cohort anual derivado da data
        da reunião (fallback entrega→carta→contato). CSV `contato_inicial` = data_contato; o status de
        cada etapa é derivado da presença da data (tem data → concluido, senão pendente)."""
        actor = self._require_actor("dat_acao")
        mun_idx = self._municipio_index()
        created = 0
        for r in rows:
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            proj_id = self.resolve_projeto(r.get("projeto") or "")
            if mun_id is None or proj_id is None:
                continue  # FK não-resolvida (municipio/projeto)
            ano = _dat_acao_ano(r)
            if DATAcao.objects.filter(municipio_id=mun_id, projeto_id=proj_id, ano=ano).exists():
                continue
            dc = _parse_iso_date(r.get("data_carta"))
            dco = _parse_iso_date(r.get("contato_inicial"))  # CSV `contato_inicial` → model data_contato
            dr = _parse_iso_date(r.get("data_reuniao"))
            de = _parse_iso_date(r.get("data_entrega"))
            DATAcao.objects.create(
                municipio_id=mun_id,
                projeto_id=proj_id,
                ano=ano,
                created_by=actor,
                data_carta=dc,
                status_carta="concluido" if dc else "pendente",
                data_contato=dco,
                status_contato="concluido" if dco else "pendente",
                data_reuniao=dr,
                status_reuniao="concluido" if dr else "pendente",
                data_entrega=de,
                status_entrega="concluido" if de else "pendente",
                observacao_carta=(r.get("observacao") or "")[:500],
            )
            created += 1
        return created

    def _usuario_cpf_index(self) -> dict[str, int]:
        """cpf(11 díg) → Usuario.id. O coordenador do plano é a PESSOA que coordenou (#1849), e
        `Usuario.cpf` é unique no banco → chave inequívoca. Guard falsy OBRIGATÓRIO: só `len==11` (senão
        um cpf vazio/legado mapearia `""→id` e prenderia toda linha de CPF vazio na pessoa errada)."""
        idx: dict[str, int] = {}
        for uid, cpf in Usuario.objects.values_list("id", "cpf"):
            digits = normalize_cpf_digits(cpf)
            if len(digits) == 11:
                idx[digits] = uid
        return idx

    def _apply_dat_coordenador(self, rows: list[dict[str, str]]) -> int:
        """Create-only de DATCoordenador (fecha o silent-gap M18-09). Master v14 =
        `usuario`(NOME, sem email), `usuario_cpf`(raw), `area`. NK existence-based **UNION**
        (cpf OU email OU norm(nome)) — priority-first (cpf) duplicaria a pessoa cuja linha DB
        nasceu no CRUD sem cpf. `cpf` só se `is_valid_cpf`; linha sem nome é rejeitada (create-only
        não conserta nome vazio). Índices atualizados in-memory p/ dedupe intra-CSV."""
        actor = self._require_actor("dat_coordenador")
        existing_cpfs = {c for c in DATCoordenador.objects.values_list("cpf", flat=True) if c}
        existing_names = {_norm(n) for n in DATCoordenador.objects.values_list("nome", flat=True) if n}
        existing_emails = {(e or "").lower() for e in DATCoordenador.objects.values_list("email", flat=True) if e} | {
            (e or "").lower() for e in DATCoordenador.objects.values_list("email_alternativo", flat=True) if e
        }
        created = 0
        for r in rows:
            usuario = (r.get("usuario") or "").strip()
            if not usuario:
                continue  # sem nome → não cria (row inutilizável sob create-only)
            cpf_raw = r.get("usuario_cpf") or r.get("cpf") or ""
            cpf = normalize_cpf_digits(cpf_raw) if is_valid_cpf(cpf_raw) else None
            is_email = "@" in usuario
            exists = (
                (cpf is not None and cpf in existing_cpfs)
                or (is_email and usuario.lower() in existing_emails)
                or (_norm(usuario) in existing_names)
            )
            if exists:
                continue
            DATCoordenador.objects.create(
                nome=usuario[:200],
                email=(usuario.lower()[:254] if is_email else ""),
                area=(r.get("area") or "").strip()[:100],
                cpf=cpf,
                created_by=actor,
            )
            if cpf is not None:
                existing_cpfs.add(cpf)
            existing_names.add(_norm(usuario))
            if is_email:
                existing_emails.add(usuario.lower())
            created += 1
        return created

    def _resolve_coordenador_ids(self, r: dict[str, str], usuario_idx: dict[str, int]) -> list[int]:
        """CPFs dos coordenadores → ids de `Usuario`, em ordem e sem duplicar. Co-liderança N:N (RELAY
        32/34): prefere o array `coordenadores_cpf`; cai para a coluna única `coordenador_cpf` (CSV
        antigo). CPF inválido (mod-11), ausente ou sem match no cadastro é descartado — sem fallback por
        email/nome de cargo (isso atrelaria ao ocupante atual da caixa; a pessoa é chave de CPF, #1849)."""
        raw = _parse_json_list(r.get("coordenadores_cpf"))
        if not raw:
            single = r.get("coordenador_cpf") or ""
            raw = [single] if single else []
        ids: list[int] = []
        for item in raw:
            s = str(item or "")
            cpf = normalize_cpf_digits(s) if is_valid_cpf(s) else None
            uid = usuario_idx.get(cpf) if cpf else None
            if uid is not None and uid not in ids:
                ids.append(uid)
        return ids

    def _apply_plano_formacao(self, rows: list[dict[str, str]]) -> tuple[int, int]:
        """Create-only do PLANO + reconcile do M2M `coordenadores` em plano JÁ existente.

        NK (municipio, projeto, ano); `ano` DECLARADO do workbook (vazio/inválido → pulado, #906);
        `sem_plano` (reserva) é pulado.
        Coordenadores = as PESSOAS que coordenaram, N:N por co-liderança (RELAY 32/34): `coordenadores_cpf`
        (array) com fallback `coordenador_cpf`, cada CPF → `Usuario` (sem fallback email/nome; ausente/
        inválido/sem match é descartado, #1849). `ch_estudo`/`ch_total`/`ch_anual` semeados na criação.

        Plano já existente → reconcilia **só** `coordenadores` (dado AUTORITATIVO do import, read-only na UI:
        não é decisão humana, então mantê-lo em sincronia é seguro), **nunca** outros campos (create-only p/
        o resto — anti-silent-update #1628/#1738). Só reconcilia se o conjunto resolvido for **não-vazio e
        diferente** (array vazio = ausência de sinal → não esvazia). Retorna `(created, reconciled)`."""
        actor = self._require_actor("plano_formacao")
        mun_idx = self._municipio_index()
        usuario_idx = self._usuario_cpf_index()
        created = 0
        reconciled = 0
        for r in rows:
            if _to_bool(r.get("sem_plano")):
                continue  # linha reservada, não é plano
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            proj_id = self.resolve_projeto(r.get("projeto") or "")
            if mun_id is None or proj_id is None:
                continue  # FK não-resolvida (municipio/projeto)
            ano = _parse_int(r.get("ano"))
            if ano is None:
                continue  # ano vazio/inválido → não cria plano de ano nulo nem reconcilia (#906)
            coord_ids = self._resolve_coordenador_ids(r, usuario_idx)
            existing = PlanoFormacoes.objects.filter(municipio_id=mun_id, projeto_id=proj_id, ano=ano).first()
            if existing is not None:
                # reconcile SÓ coordenadores; nunca esvazia (vazio = sem sinal); nunca toca outros campos.
                if coord_ids and set(existing.coordenadores.values_list("id", flat=True)) != set(coord_ids):
                    existing.coordenadores.set(coord_ids)
                    reconciled += 1
                continue
            plano = PlanoFormacoes.objects.create(
                municipio_id=mun_id,
                projeto_id=proj_id,
                ano=ano,
                ch_estudo=_parse_decimal(r.get("ch_estudo")),
                ch_total=_parse_decimal(r.get("ch_total_planilha")),
                ch_anual=_parse_decimal(r.get("ch_anual_planilha")),
                created_by=actor,
            )
            if coord_ids:
                plano.coordenadores.set(coord_ids)
            created += 1
        return created, reconciled

    def _apply_solicitacao(self, rows: list[dict[str, str]]) -> tuple[int, int, int, int, int]:
        """Create-only de Solicitacao + reconcile de `segmento_norm`. NK = external_hash = `evento_id`
        estável do CSV (fallback `evento_hash_natural`, depois `_compute_external_hash`/ADR-012 — ver
        `_resolve_solicitacao_key`). Solicitante (dono) via `_resolve_solicitante`
        (solicitante_cpf→email→coordenador_cpf, v16.4); grava `usuario` E a FK `coordenador` (decisão a —
        a tela lê a FK) + uma Participation(COORDENADOR) e carimba `solicitante_procedencia`. Status via
        `resolve_initial_status` (PA-01: SUPER/desconhecido → pendente). `coordenador_acompanha` = False
        sempre (decisão do dono, 05/10/2026: a coluna `coord_acompanha` da planilha não é confiável). inicio/fim montados de
        data+hora LOCAL (America/Fortaleza), armazenados em UTC. Sem `created_by` no model → não exige actor.

        Agenda do v35 (decisões do dono, 05/10/2026): linha NOVA com `cancelado=true` nasce `reprovado`
        (AuditLog REJECT, `motivo=cancelado_na_planilha`); linha cujo `evento_id` não está em prod mas um
        dos `evento_ids_anteriores` está é o MESMO evento: não cria, re-chaveia o `external_hash` da
        existente para o id novo (AuditLog UPDATE) e segue como existente (só o reconcile abaixo).

        IMP-2 (decisão do dono, 14/10/2026): evento NOVO com data antes de hoje (Fortaleza) não é criado,
        fica para a virada (`passadas`). Evento existente passado segue igual (re-chave e reconcile). Os
        `external_hash` criados aqui vão para `_criadas_nesta_execucao` (só neles a participation vincula).

        Modo `virada`: o passado novo É criado, e o criado com data até `HISTORICO_ATE` nasce marcado como
        histórico (`carga_da_virada`); o evento existente (achado pelo `evento_id` mesmo com a linha
        incompleta) passa por `_aplicar_virada`; toda linha no Google pela planilha liga
        `publicado_fora_do_sistema`. Nos dois modos, evento apagado no sistema não é recriado.

        Retorna `(created, reconciled, canceladas, rechaveadas, passadas)`. `segmento_norm`/`segmento_norm_confianca` são autoritativos do
        import (de-para do sheets, sem entrada-direta — #1896): create-only pula o registro existente por
        external_hash, mas RECONCILIA esse campo — escopado (só norm/confianca), reportado à parte,
        idempotente (só grava se difere), NUNCA esvazia (fonte vazia = ausência de sinal, não remoção)."""
        mun_idx = self._municipio_index()
        tipo_idx = self._tipo_evento_de_evento_index()
        tipos_formacao = self._tipos_de_formacao()
        cpf_idx = self._usuario_cpf_index()
        proj_by_id = {p.id: p for p in Projeto.objects.all()}
        existing: dict[str, tuple[int, str]] = {
            h: (sid, sn)
            for h, sid, sn in Solicitacao.objects.exclude(external_hash__isnull=True).values_list(
                "external_hash", "id", "segmento_norm"
            )
        }
        created = 0
        reconciled = 0
        canceladas = 0
        rechaveadas = 0
        passadas = 0
        hoje = _hoje()
        bloqueados = _ids_proprios(rows)
        apagados, vagas_apagadas = _apagados_no_sistema()
        virada = self.mode == "virada"
        contagem = _contagem_virada()
        ctx = self._virada_ctx(hoje, cpf_idx) if virada else {}
        vistos: set[int] = set()
        atualizadas = 0
        for r in rows:
            if _projetos_ilegivel(r.get("projetos")):
                _conta(contagem, "projetos_ilegivel")
            key = self._resolve_solicitacao_key(r, mun_idx, tipo_idx, cpf_idx)
            if key is None and not (virada and _identidade_da_linha(r)):
                ident = _identidade_da_linha(r)
                if ident and ident not in existing and self._so_falta_o_dono(r, mun_idx, tipo_idx, cpf_idx):
                    self._apply_sem_cadastro_eventos.append(ident)  # #2035: como o classify
                continue  # would_reject (FK/hora/coordenador não resolvido)
            # Linha incompleta, no modo virada: só serve para achar o evento existente (plano, item 8).
            ext_hash = key[-1] if key is not None else _identidade_da_linha(r)
            seg_norm = (r.get("segmento_norm") or "").strip()[:100]
            seg_conf = (r.get("segmento_norm_confianca") or "").strip()[:30]
            antigo = (
                None
                if ext_hash in existing
                else _id_antigo_em_prod(
                    r,
                    existing,
                    bloqueados,
                    (
                        (lambda a: _linha_com_data_suspeita(Solicitacao.objects.get(id=existing[a][0]).inicio, r, hoje))
                        if virada
                        else None
                    ),
                )
            )
            if (
                virada
                and antigo is not None
                and _linha_com_data_suspeita(Solicitacao.objects.get(id=existing[antigo][0]).inicio, r, hoje)
            ):
                # Achada pelo id antigo com data suspeita: é de outro evento; não re-chaveia e nada entra,
                # menos a marca (o plano para na data suspeita). O id antigo volta a ficar livre para a linha
                # certa do mesmo evento re-chavear.
                bloqueados.discard(antigo)
                atualizadas += self._aplicar_virada(existing[antigo][0], r, key, antigo, ctx, contagem)
                continue
            if antigo is not None:
                # Evento que trocou de id na planilha e já está em prod pelo id antigo: é o mesmo evento.
                # Re-chaveia para as próximas cargas acharem; status/data/campos protegidos ficam.
                sid, cur_sn = existing.pop(antigo)
                Solicitacao.objects.filter(id=sid).update(external_hash=ext_hash)
                existing[ext_hash] = (sid, cur_sn)
                AuditLog.objects.create(
                    usuario=self.actor,
                    action=AuditLog.Action.UPDATE,
                    model_name="Solicitacao",
                    details={
                        "solicitacao_id": sid,
                        "origem": "import_export_contract",
                        "campo": "external_hash",
                        "de": antigo,
                        "para": ext_hash,
                    },
                )
                rechaveadas += 1
            if key is None and ext_hash not in existing:
                if self._so_falta_o_dono(r, mun_idx, tipo_idx, cpf_idx):
                    self._apply_sem_cadastro_eventos.append(ext_hash)  # #2035: como o classify
                continue
            if ext_hash in existing:
                sid, cur_sn = existing[ext_hash]
                if (
                    key is not None
                    and seg_norm
                    and seg_norm != cur_sn
                    # Data suspeita: a linha é de outro evento e fica toda de fora, segmento_norm também.
                    and not (virada and _linha_com_data_suspeita(Solicitacao.objects.get(id=sid).inicio, r, hoje))
                ):
                    Solicitacao.objects.filter(id=sid).update(segmento_norm=seg_norm, segmento_norm_confianca=seg_conf)
                    existing[ext_hash] = (sid, seg_norm)
                    reconciled += 1
                if virada and ext_hash not in self._criadas_nesta_execucao:
                    if key is None:
                        _conta(contagem, "existente_linha_incompleta", _motivo_linha_incompleta(r))
                    if sid in vistos:
                        _conta(contagem, "repetido_no_arquivo")
                        continue
                    vistos.add(sid)
                    atualizadas += self._aplicar_virada(sid, r, key, ext_hash, ctx, contagem)
                elif virada:
                    _conta(contagem, "repetido_no_arquivo")  # o criado nesta execução, como o classify
                continue
            assert key is not None
            if _linha_apagada(r, ext_hash, key, apagados, vagas_apagadas):
                continue  # apagado no sistema (tela ou script): a carga não recria
            mun_id, proj_id, tipo_id, data_ev, hora_ini, hora_fim, segmento, coord_id, ext_hash = key
            if data_ev < hoje and not virada:
                passadas += 1
                continue  # passado novo: não nasce pendente/aprovado; fica para a virada
            inicio = timezone.make_aware(datetime.combine(data_ev, hora_ini), _FORTALEZA_TZ)
            fim = timezone.make_aware(datetime.combine(data_ev, hora_fim), _FORTALEZA_TZ)
            if fim <= inicio:
                continue  # constraint solicitacao_fim_gt_inicio: linha inconsistente
            if _cpf_sem_cadastro(normalize_cpf_digits(r.get("solicitante_cpf") or ""), cpf_idx):
                # #2035: evento novo de dono com CPF válido sem cadastro não nasce; vai para a lista do apply.
                self._apply_sem_cadastro_eventos.append(ext_hash)
                continue
            cancelado = _to_bool(r.get("cancelado"))
            marca = virada and _marca_da_linha(r)
            if marca:
                _conta(contagem, "marca_fora_do_sistema")
            # #2036: o combo nasce com as duas vagas, na ordem da planilha; a linha fora dos combos (ou que não
            # resolve) nasce só com o projeto da linha, guarda o texto nas observações e vai para a lista do dono.
            proj_2_id: int | None = None
            observacoes = ""
            conj = self._conjunto_da_linha(r)
            if conj is not None and conj[1]:
                self._apply_conjunto_incompleto.append(_item_conjunto(ext_hash, conj[1], r))
                # 5000: o limite do serializer e da tela (o `create` não valida)
                observacoes = f"Projetos na planilha: {SEPARADOR_DOS_PROJETOS.join(_nomes_da_linha(r))}"[:5000]
            elif conj is not None:
                proj_id, proj_2_id = conj[0]
                _conta(contagem, "conjunto_criado")
            # VIR-17 D (B1): na virada, o criado até HISTORICO_ATE (data local) é histórico, em qualquer status.
            historico = virada and data_ev <= HISTORICO_ATE
            if historico:
                _conta(contagem, "historico_criado")
            # Cancelado na planilha: o modelo não tem "cancelado" e a linha nunca entra pendente/aprovada
            # (decisão do dono, 05/10/2026: nasce reprovada e fica no AuditLog).
            status = (
                Solicitacao.Status.REPROVADO
                if cancelado
                else resolve_initial_status(projeto=proj_by_id.get(proj_id)).status
            )
            encontro = (r.get("encontro") or "").strip() or None
            if tipo_id in tipos_formacao:
                # CON-09: o número do evento de formação entra só com algarismos ("3º" vira "3"); sem número
                # válido, entra como veio (a carga não barra; o ensaio lista em `formacao_sem_numero_eventos`).
                encontro = numero_da_formacao(encontro) or encontro
            sol = Solicitacao.objects.create(
                usuario_id=coord_id,  # solicitante = coordenador (D3)
                municipio_id=mun_id,
                projeto_id=proj_id,
                projeto_2_id=proj_2_id,
                tipo_evento_id=tipo_id,
                coordenador_id=coord_id,  # grava nos DOIS (decisão a)
                inicio=inicio,
                fim=fim,
                segmento=segmento,
                segmento_norm=seg_norm,
                segmento_norm_confianca=seg_conf,
                encontro=encontro,
                # Decisão do dono (05/10/2026): a marca da planilha não é confiável; evento importado
                # = o responsável não acompanha (não ocupa a agenda). A coluna não é mais lida.
                coordenador_acompanha=False,
                is_online=_to_bool(r.get("is_online")),
                status=status,
                external_hash=ext_hash,
                solicitante_procedencia=(r.get("solicitante_procedencia") or "").strip()[:30],
                publicado_fora_do_sistema=marca,
                observacoes=observacoes,
                historico_marcado=historico,
                historico_marcado_em=timezone.now() if historico else None,
                historico_marcado_motivo="carga_da_virada" if historico else "",
            )
            Participation.objects.get_or_create(
                solicitacao=sol, usuario_id=coord_id, role=Participation.Role.COORDENADOR
            )
            if cancelado:
                AuditLog.objects.create(
                    usuario=self.actor,
                    action=AuditLog.Action.REJECT,
                    model_name="Solicitacao",
                    details={
                        "solicitacao_id": sol.id,
                        "origem": "import_export_contract",
                        "motivo": "cancelado_na_planilha",
                    },
                )
                canceladas += 1
            existing[ext_hash] = (sol.id, seg_norm)
            self._criadas_nesta_execucao.add(ext_hash)
            created += 1
        if virada:
            self._virada_aplicada = contagem
            self._virada_atualizadas = atualizadas
            # O sinal de Solicitacao só renova o cache do solicitante e do responsável: data, status e
            # formadores mudados deixariam a Grade velha. Global, uma vez, no commit (como os scripts).
            transaction.on_commit(lambda: invalidate_availability_cache(None))
        return created, reconciled, canceladas, rechaveadas, passadas

    def _aplicar_virada(
        self,
        sid: int,
        r: dict[str, str],
        key: tuple[Any, ...] | None,
        ext_hash: str,
        ctx: dict[str, Any],
        contagem: dict[str, Any],
    ) -> int:
        """Um evento existente, do começo ao fim, com a linha travada: relê o "tocado" (a tela grava o
        AuditLog depois do save; a janela que sobra é de milissegundos e a carga roda sem gente usando),
        monta o plano e grava. Devolve 1 se mudou."""
        s = Solicitacao.objects.select_for_update().get(id=sid)
        parts = list(Participation.objects.filter(solicitacao_id=sid))
        logs, admin = self._tocado_do_evento(sid, [x.id for x in parts])
        plano = self._plano_virada(s, r, key, _tocado(s, logs, admin), parts, ctx["parts_csv"].get(ext_hash, []), ctx)
        _somar_contagem(contagem, plano["c"])
        if plano["conjunto"]:
            self._apply_conjunto_incompleto.append(_item_conjunto(f"s{sid}", plano["conjunto"], r))
        return 1 if self._executar_plano_virada(s, plano) else 0

    # ── carga da virada: um evento existente por vez (classify e apply usam o mesmo plano) ──
    def _virada_ctx(self, hoje: date, cpf_idx: dict[str, int]) -> dict[str, Any]:
        if self._pidx is None:
            self._pidx = build_projeto_index()
        return {
            "hoje": hoje,
            "cpf_idx": cpf_idx,
            "pidx": self._pidx,
            "proj_by_id": {x.id: x for x in Projeto.objects.all()},
            "parts_csv": self._participacoes_csv_por_evento(),
        }

    def _participacoes_csv_por_evento(self) -> dict[str, list[dict[str, str]]]:
        """Linhas do participation.csv por `evento_id` (fallback `evento_hash_natural`)."""
        idx: dict[str, list[dict[str, str]]] = {}
        for r in self._load("participation"):
            ehash = (r.get("evento_id") or r.get("evento_hash_natural") or "").strip()
            if ehash:
                idx.setdefault(ehash, []).append(r)
        return idx

    def _indice_tocado(self) -> tuple[dict[int, list[tuple[str, dict[str, Any], bool]]], set[int]]:
        """Para o classify: AuditLog de Solicitacao por evento e os eventos com LogEntry do admin (no evento
        ou numa participação dele)."""
        from django.contrib.admin.models import LogEntry
        from django.contrib.contenttypes.models import ContentType

        logs: dict[int, list[tuple[str, dict[str, Any], bool]]] = {}
        for action, details in AuditLog.objects.filter(model_name="Solicitacao").values_list("action", "details"):
            if isinstance(details, dict):
                for sid, por_lista in _sids_do_log(details):
                    logs.setdefault(sid, []).append((action, details, por_lista))
        ct_sol = ContentType.objects.get_for_model(Solicitacao)
        ct_part = ContentType.objects.get_for_model(Participation)
        admin = {
            int(o)
            for o in LogEntry.objects.filter(content_type=ct_sol).values_list("object_id", flat=True)
            if o and o.isdigit()
        }
        part_ids: list[int] = []
        for o, rep in LogEntry.objects.filter(content_type=ct_part).values_list("object_id", "object_repr"):
            if o and o.isdigit():
                part_ids.append(int(o))
            achado = _REPR_ADMIN_PARTICIPACAO.match(rep or "")
            if achado:
                admin.add(int(achado.group(1)))  # a participação pode já ter sido apagada
        admin |= set(Participation.objects.filter(id__in=part_ids).values_list("solicitacao_id", flat=True))
        return logs, admin

    @staticmethod
    def _tocado_do_evento(sid: int, part_ids: list[int]) -> tuple[list[tuple[str, dict[str, Any], bool]], bool]:
        """Para o apply, com a linha travada: o mesmo que `_indice_tocado`, só deste evento (relido para
        pegar a edição que a tela gravou depois do classify)."""
        from django.contrib.admin.models import LogEntry
        from django.contrib.contenttypes.models import ContentType
        from django.db.models import Q

        qs = AuditLog.objects.filter(model_name="Solicitacao").filter(
            Q(details__solicitacao_id=sid)
            | Q(details__solicitacao_id=str(sid))
            | Q(details__solicitacoes__contains=[sid])
            | Q(details__solicitacoes__contains=[str(sid)])
        )
        logs = [
            (action, details, por_lista)
            for action, details in qs.values_list("action", "details")
            if isinstance(details, dict)
            for s_id, por_lista in _sids_do_log(details)
            if s_id == sid
        ]
        ct_sol = ContentType.objects.get_for_model(Solicitacao)
        ct_part = ContentType.objects.get_for_model(Participation)
        admin = (
            LogEntry.objects.filter(content_type=ct_sol, object_id=str(sid)).exists()
            or LogEntry.objects.filter(content_type=ct_part)
            .filter(Q(object_id__in=[str(p) for p in part_ids]) | Q(object_repr__startswith=f"{sid} - "))
            .exists()
        )
        return logs, admin

    def _plano_virada(
        self,
        s: Solicitacao,
        r: dict[str, str],
        key: tuple[Any, ...] | None,
        tocado: tuple[str, frozenset[str], bool],
        parts_atuais: list[Participation],
        parts_csv: list[dict[str, str]],
        ctx: dict[str, Any],
    ) -> dict[str, Any]:
        """O que a carga faria no evento existente `s` com a linha `r` (sem escrever). Ordem do plano:
        projeto → data e hora → formadores → status (já com os formadores novos) → marca. `key` é None
        quando a linha está incompleta: aí só muda o que resolve sozinho (cancelado, data e hora,
        projeto pela disciplina, formadores)."""
        c = _contagem_virada()
        p: dict[str, Any] = {
            "c": c,
            "campos": {},
            "sai": [],
            "entra": [],
            "convidados": [],
            "convidados_saem": [],
            "status": None,
            "rejeitar": False,
            "reaprovacao": [],
            "marca": False,
            "conjunto": None,  # #2036: motivo da lista do dono (`_motivo_conjunto`)
            "sem_reaprovacao": False,
        }
        categoria, travados, reprovado_pela_carga = tocado
        conj = self._conjunto_da_linha(r)
        if categoria == "publicado_pelo_sistema":
            # Sem evento vivo do sistema no Google (ERROR ou PENDING sem id, ou já tirado de lá): Publicar ou
            # Resync criaria um segundo evento ao lado do da planilha. A marca só segura isso; o resto fica.
            p["marca"] = (
                _marca_da_linha(r)
                and not s.external_event_id
                and s.gcal_status != Solicitacao.GCalStatus.PUBLISHED
                and not s.publicado_fora_do_sistema
            )
        else:
            p["marca"] = _marca_da_linha(r) and not s.publicado_fora_do_sistema
        if p["marca"]:
            _conta(c, "marca_fora_do_sistema")
        data_ev = _parse_iso_date(r.get("data"))
        if data_ev is not None and _data_suspeita(
            timezone.localtime(s.inicio, _FORTALEZA_TZ).date(), data_ev, ctx["hoje"]
        ):
            _conta(c, "data_suspeita", str(s.id))
            if p["marca"]:
                _conta(c, "evento_atualizado")
            p["conjunto"] = _motivo_conjunto(conj, s, "data_suspeita")
            # a linha toda fica de fora (com a data errada, o resto dela também não é confiável), menos a
            # marca: ela só segura o Publicar contra um segundo evento no Google
            return p
        # B6 (02/12/2026): a vaga 1 do sistema fica, mesmo diferente do 1º projeto da linha. Vale também para o
        # evento que a carga não toca; só o ramo da disciplina, abaixo, troca a vaga 1 e tira o evento da lista.
        nomes = _nomes_da_linha(r)
        primeiro = self.resolve_projeto_agenda(
            nomes[0] if conj is not None else r.get("projeto") or "", r.get("disciplina") or ""
        )
        if primeiro is not None and primeiro != s.projeto_id:
            _conta(c, "vaga_1_difere_da_planilha", f"s{s.id}")
        if categoria == "publicado_pelo_sistema":
            _conta(c, "publicado_pelo_sistema")
            if p["marca"]:
                _conta(c, "evento_atualizado")
            p["conjunto"] = _motivo_conjunto(conj, s, "publicado")
            return p
        if categoria == "pessoa":
            _conta(c, "tocado_pessoa")
            if p["marca"]:
                _conta(c, "evento_atualizado")
            p["conjunto"] = _motivo_conjunto(conj, s, "pessoa")
            return p  # a tela vence; a marca (só contra duplicata no Google) entra assim mesmo
        _conta(c, "tocado_script" if categoria == "script" else "nao_tocado")

        if key is not None:
            mun_id, _proj, tipo_id, _d, _hi, _hf, segmento, coord_id, _h = key
            for campo, atual, novo in (
                ("municipio", s.municipio_id, mun_id),
                ("tipo_evento", s.tipo_evento_id, tipo_id),
                ("solicitante", s.usuario_id, coord_id),
                ("segmento", (s.segmento or "").strip(), segmento),
                ("is_online", s.is_online, _to_bool(r.get("is_online"))),
            ):
                if atual != novo:
                    _conta(c, "fora_do_escopo", campo)

        projeto_id = s.projeto_id
        if conj is not None:
            # #2036, linha de dois projetos: o evento que tem um deles ganha o outro na vaga vazia (a escolha do
            # dono na vaga 1 fica, como em Petrolina). O ramo da disciplina e o `projeto_diverge` não rodam, e o
            # `projeto_2` fica fora de `_CAMPOS_VIRADA`: a trava de projeto de um script não segura o 2º, mas o
            # evento sai por id em `conjunto_preenchido_sobre_trava` para o ensaio.
            p["conjunto"] = _motivo_conjunto(conj, s, None)
            if p["conjunto"] is None and s.projeto_2_id is None:
                outro = next(i for i in conj[0] if i != s.projeto_id)
                p["campos"]["projeto_2_id"] = outro
                _conta(c, "conjunto_preenchido")
                if "projeto" in travados:
                    _conta(c, "conjunto_preenchido_sobre_trava", f"s{s.id}")
        else:
            # projeto: só pela disciplina, dentro do mesmo agrupador (o evento não guarda a disciplina)
            raw_proj = r.get("projeto") or ""
            res = resolve_projeto_agenda(raw_proj, r.get("disciplina") or "", index=ctx["pidx"])
            novo_proj = res.projeto.id if res.status == "matched" and res.projeto is not None else None
            # o projeto da linha já na outra vaga (#2036) não move: as duas vagas ficariam iguais
            if novo_proj is not None and novo_proj not in (s.projeto_id, s.projeto_2_id):
                irmaos = projetos_do_agrupador(raw_proj, index=ctx["pidx"])
                if res.matched_via == "disciplina" and s.projeto_id in irmaos:
                    if "projeto" not in travados:
                        projeto_id = novo_proj
                        p["campos"]["projeto_id"] = novo_proj
                        c["vaga_1_difere_da_planilha"].pop(f"s{s.id}", None)
                        _conta(c, "would_update_virada", "projeto")
                        novo = ctx["proj_by_id"].get(novo_proj)
                        if s.municipio_id is not None and novo is not None and not par_liberado(s.municipio_id, novo):
                            _conta(c, "projeto_sem_compra")
                else:
                    _conta(c, "projeto_diverge")

        # data e hora (local de Fortaleza → UTC, como na criação)
        hora_ini = _parse_hora(r.get("hora_inicio"))
        hora_fim = _parse_hora(r.get("hora_fim"))
        inicio, fim = s.inicio, s.fim
        if data_ev is not None and hora_ini is not None and hora_fim is not None:
            novo_ini = timezone.make_aware(datetime.combine(data_ev, hora_ini), _FORTALEZA_TZ)
            novo_fim = timezone.make_aware(datetime.combine(data_ev, hora_fim), _FORTALEZA_TZ)
            if novo_fim <= novo_ini:
                _conta(c, "fim_antes_do_inicio")
            elif (novo_ini, novo_fim) != (s.inicio, s.fim) and "horario" not in travados:
                inicio, fim = novo_ini, novo_fim
                p["campos"]["inicio"], p["campos"]["fim"] = novo_ini, novo_fim
                _conta(c, "would_update_virada", "horario")
                if s.historico_marcado and data_ev > HISTORICO_ATE:
                    # B4: a marca fica (a carga nunca a tira); o dono decide pela lista.
                    _conta(c, "historico_movido_para_depois_de_2026", f"s{s.id}")

        # formadores: troca com guardas; convidado só acrescenta (salvo o do formador que sai); coordenador e
        # acompanhante não mudam
        form_atuais = [x for x in parts_atuais if x.role == Participation.Role.FORMADOR]
        form_ids_antes: list[int | None] = sorted((x.usuario_id for x in form_atuais), key=_ordem_id)
        form_depois: list[int | None] = list(form_ids_antes)
        if "formadores" not in travados:
            linhas_form = [
                x for x in parts_csv if _map_participation_role(x.get("role")) == Participation.Role.FORMADOR
            ]
            if linhas_form:
                resolvidos: dict[int, Usuario] = {}
                nao_resolve = False
                for linha in linhas_form:
                    u = self._resolve_participante(linha, ctx["cpf_idx"])
                    if u is None:
                        nao_resolve = True
                    else:
                        resolvidos.setdefault(u.id, u)
                atuais_ids = {x.usuario_id for x in form_atuais if x.usuario_id is not None}
                futuro = timezone.localtime(inicio, _FORTALEZA_TZ).date() >= ctx["hoje"]
                for uid, u in resolvidos.items():
                    if uid in atuais_ids:
                        continue
                    if futuro and not u.is_active:
                        _conta(c, "formador_inativo")
                        continue
                    p["entra"].append(uid)
                if nao_resolve:
                    _conta(c, "remocao_bloqueada_resolucao")  # ninguém sai; o nome solto não entra
                else:
                    for x in form_atuais:
                        if x.usuario_id is not None and x.usuario_id in resolvidos:
                            continue
                        if (
                            x.ch_horas is not None
                            or (x.observacao or "").strip()
                            or (x.usuario_id is not None and x.usuario_id == s.formador_avaliado_id)
                        ):
                            _conta(c, "remocao_bloqueada")
                            continue
                        p["sai"].append(x.id)
                if p["entra"] or p["sai"]:
                    _conta(c, "would_update_virada", "formadores")
                    saem = set(p["sai"])
                    form_depois = sorted(
                        [x.usuario_id for x in form_atuais if x.id not in saem] + p["entra"],
                        key=_ordem_id,
                    )
            conv_atuais = {
                (x.usuario_id, "" if x.usuario_id is not None else x.guest_nome)
                for x in parts_atuais
                if x.role == Participation.Role.CONVIDADO
            }
            conv_na_planilha: set[int] = set()
            for linha in parts_csv:
                if _map_participation_role(linha.get("role")) != Participation.Role.CONVIDADO:
                    continue
                u = self._resolve_participante(linha, ctx["cpf_idx"])
                if u is None and _cpf_sem_cadastro(
                    normalize_cpf_digits(linha.get("usuario_cpf") or ""), ctx["cpf_idx"]
                ):
                    continue  # #2035: ninguém entra pela linha de CPF sem cadastro (nem em dobro, como nome solto)
                if u is not None:
                    conv_na_planilha.add(u.id)
                ident = (u.id, "") if u is not None else (None, (linha.get("usuario") or "").strip()[:200])
                if ident == (None, "") or ident in conv_atuais:
                    continue
                conv_atuais.add(ident)
                p["convidados"].append(ident)
            if p["convidados"]:
                _conta(c, "would_update_virada", "convidados")
            # Quem sai de formador sai também dos convidados, senão seguiria no convite do Google (11/12/2026).
            deixam = {x.usuario_id for x in form_atuais if x.id in p["sai"]} - conv_na_planilha - {None}
            convites = [x for x in parts_atuais if x.role == Participation.Role.CONVIDADO and x.usuario_id in deixam]
            if convites:
                p["sai"] += [x.id for x in convites]
                p["convidados_saem"] = sorted((x.usuario_id for x in convites), key=_ordem_id)
                _conta(c, "would_update_virada", "convidados_removidos")
        p["formadores_antes"], p["formadores_depois"] = form_ids_antes, form_depois

        # status: cancelado → reprovado vale por cima da trava de script; senão a regra da reaprovação
        cancelado = _to_bool(r.get("cancelado"))
        if cancelado and s.status in (Solicitacao.Status.PENDENTE, Solicitacao.Status.APROVADO):
            p["status"], p["rejeitar"] = Solicitacao.Status.REPROVADO, True
            _conta(c, "cancelado_vira_reprovado")
        elif not cancelado and s.status == Solicitacao.Status.REPROVADO and reprovado_pela_carga:
            _conta(c, "descancelado")  # o A1 só autoriza cancelado → reprovado
        elif s.status == Solicitacao.Status.APROVADO:
            projeto = ctx["proj_by_id"].get(projeto_id) if projeto_id is not None else None
            if resolve_initial_status(projeto=projeto).status == Solicitacao.Status.PENDENTE:
                mudaram = [
                    campo
                    for campo, antes, depois in (
                        ("projeto", s.projeto_id, projeto_id),
                        ("inicio", s.inicio, inicio),
                        ("fim", s.fim, fim),
                        ("formadores", frozenset(form_ids_antes), frozenset(form_depois)),
                    )
                    if antes != depois
                ]
                if projeto_id is None and "projeto" not in mudaram:
                    mudaram = []  # sem projeto o fluxo é NAO_SUPER (mesma regra da tela)
                if mudaram:
                    p["status"], p["reaprovacao"] = Solicitacao.Status.PENDENTE, mudaram
                    _conta(c, "super_volta_pendente")
                elif "projeto_2_id" in p["campos"]:
                    # #2036 (decisão do dono, como o D4 da cópia do Google): o 2º que a carga recupera da planilha
                    # não volta o evento para aprovação; conta à parte e fica marcado no AuditLog.
                    p["sem_reaprovacao"] = True
                    _conta(c, "conjunto_sem_reaprovacao")

        if p["campos"] or p["entra"] or p["sai"] or p["convidados"] or p["status"] or p["marca"]:
            _conta(c, "evento_atualizado")
        return p

    def _executar_plano_virada(self, s: Solicitacao, p: dict[str, Any]) -> bool:
        """Grava o plano de um evento (linha já travada). AuditLog UPDATE no formato da tela, sem ip (a
        carga seguinte não lê a própria escrita como pessoa) e REJECT `cancelado_na_planilha` no
        cancelamento. Devolve se mudou algo."""
        if not (p["campos"] or p["entra"] or p["sai"] or p["convidados"] or p["status"] or p["marca"]):
            return False
        changed: dict[str, dict[str, Any]] = {}
        status_antes = s.status
        aprovada_como_super = status_antes == Solicitacao.Status.APROVADO and (
            getattr(s.projeto, "fluxo", None) == "SUPER"
        )
        update_fields: list[str] = []
        for campo, novo in p["campos"].items():
            antes = getattr(s, campo)
            setattr(s, campo, novo)
            update_fields.append(campo)
            nome = campo
            if isinstance(novo, datetime):
                changed[nome] = {"old": antes.isoformat(), "new": novo.isoformat()}
            else:
                changed[nome] = {"old": antes, "new": novo}
        if p["status"]:
            s.status = p["status"]
            update_fields.append("status")
            if not p["rejeitar"]:
                changed["status"] = {"old": status_antes, "new": p["status"]}
        if p["marca"]:
            s.publicado_fora_do_sistema = True
            update_fields.append("publicado_fora_do_sistema")
            changed["publicado_fora_do_sistema"] = {"old": False, "new": True}
        if update_fields:
            s.save(update_fields=[*update_fields, "updated_at"])
        if p["sai"]:
            Participation.objects.filter(id__in=p["sai"]).delete()
        for uid in p["entra"]:
            Participation.objects.create(solicitacao=s, usuario_id=uid, role=Participation.Role.FORMADOR)
        for uid, nome in p["convidados"]:
            if uid is not None:
                Participation.objects.create(solicitacao=s, usuario_id=uid, role=Participation.Role.CONVIDADO)
            else:
                Participation.objects.create(solicitacao=s, guest_nome=nome, role=Participation.Role.CONVIDADO)
        if p["entra"] or p["sai"]:
            changed["formador_ids"] = {"old": p["formadores_antes"], "new": p["formadores_depois"]}
        if p["convidados"]:
            changed["convidados_novos"] = {"old": [], "new": [uid or nome for uid, nome in p["convidados"]]}
        if p["convidados_saem"]:
            changed["convidados_removidos"] = {"old": p["convidados_saem"], "new": []}
        if p["rejeitar"]:
            AuditLog.objects.create(
                usuario=self.actor,
                action=AuditLog.Action.REJECT,
                model_name="Solicitacao",
                details={
                    "solicitacao_id": s.id,
                    "origem": ORIGEM_IMPORTER,
                    "modo": "virada",
                    "motivo": "cancelado_na_planilha",
                    "status_anterior": status_antes,
                },
            )
        if changed:
            details: dict[str, Any] = {
                "solicitacao_id": s.id,
                "origem": ORIGEM_IMPORTER,
                "modo": "virada",
                "changed_fields": changed,
            }
            if p["reaprovacao"]:
                details["reaprovacao"] = {"campos": p["reaprovacao"]}
            if aprovada_como_super:
                details["aprovada_como_super"] = True
            if p["sem_reaprovacao"]:
                details["mudou_material_sem_reaprovacao"] = True
            if "projeto_2_id" in p["campos"]:
                # #2036: a marca "sem compra" da lista é a última gravada, e a de antes conferiu só a vaga 1.
                # Esta, com os dois projetos (cada um pela regra da compra), passa a vencer.
                details["sem_compra"] = s.municipio_id is not None and not all(
                    par_liberado(s.municipio_id, projeto) for projeto in projetos_do_evento(s)
                )
            AuditLog.objects.create(
                usuario=self.actor, action=AuditLog.Action.UPDATE, model_name="Solicitacao", details=details
            )
        return True

    # ── adoção do Event ID do Google (`gcal_adocao`, depois da carga e do A5) ──
    def candidatos_gcal_adocao(self) -> list[tuple[int, str, datetime]]:
        """(solicitacao_id, event_id, inicio) que a adoção gravaria hoje, pela mesma regra (dry-run). É o
        que o `conferir_gcal_adocao` confere no Google, com o importer montado sem `gcal_verificado`."""
        candidatos: list[tuple[int, str, datetime]] = []
        self._gcal_adocao(escrever=False, candidatos=candidatos)
        return candidatos

    def _gcal_adocao(
        self,
        *,
        escrever: bool,
        candidatos: list[tuple[int, str, datetime]] | None = None,
    ) -> dict[str, Any]:
        """Classifica (e, com `escrever`, grava) a adoção do Event ID que o sheet2gcal criou, lendo o mesmo
        solicitacao.csv da carga. Só `confianca=alta` (decisão 3 do dono); o resto fica com a marca
        `publicado_fora_do_sistema`, que segura o Publicar. Pode rodar de novo com o mesmo CSV para os
        eventos aprovados depois: o adotado vira `ja_tem_event_id`. Nunca chama o Google.

        Decisão D63 (20/10): só grava o id que o `conferir_gcal_adocao` achou no Google confirmado e na
        mesma data, há menos de `GCAL_CONFERENCIA_VALIDADE`. Com o arquivo (`gcal_verificado`), o evento
        que passa na regra e não bate com ele fica travado: `sem_conferencia_no_google`,
        `conferencia_com_outro_id`, `conferencia_vencida` ou `conferencia_outra_data` (o início conferido
        no Google não cai no dia do evento lido na hora da escrita). Sem o arquivo, o dry-run classifica como
        antes e avisa na `nota`; a escrita sem ele é recusada em `_apply_create_only`."""
        tally: dict[str, Any] = dict.fromkeys(
            ("would_create", "would_update", "would_skip_same", "protected_diff", "would_reject"), 0
        )
        if self.gcal_verificado is None:
            tally["nota"] = "a gravação exige --gcal-verificado (arquivo do conferir_gcal_adocao)"
        motivos: dict[str, int] = dict.fromkeys(_MOTIVOS_NAO_ADOTA, 0)
        agora = timezone.now()
        por_hash = {x.external_hash: x for x in Solicitacao.objects.exclude(external_hash__isnull=True)}
        usados: dict[str, int] = {
            eid: sid
            for sid, eid in Solicitacao.objects.exclude(external_event_id__isnull=True)
            .exclude(external_event_id="")
            .values_list("id", "external_event_id")
        }
        logs_idx, admin_idx = ({}, set()) if escrever else self._indice_tocado()
        parts_csv = self._participacoes_csv_por_evento()
        cpf_idx = self._usuario_cpf_index()
        vistos: set[int] = set()
        adotados = 0
        rows = self._load("solicitacao")
        tally["export_rows"] = len(rows)
        for r in rows:
            eid = (r.get("external_event_id") or "").strip()
            conf = (r.get("external_event_id_confianca") or "").strip().lower()
            motivo = None
            sol = por_hash.get(_identidade_da_linha(r))
            if not eid:
                motivo = "sem_event_id"
            elif conf != "alta":
                motivo = f"confianca_{conf or 'vazia'}"
            elif _to_bool(r.get("cancelado")):
                motivo = "cancelado"
            elif sol is None:
                motivo = "evento_inexistente"
            elif sol.id in vistos:
                motivo = "repetido_no_arquivo"
            if motivo is None and sol is not None:
                vistos.add(sol.id)
                if escrever:
                    sol = Solicitacao.objects.select_for_update().get(id=sol.id)
                    parts = list(Participation.objects.filter(solicitacao_id=sol.id))
                    logs, admin = self._tocado_do_evento(sol.id, [x.id for x in parts])
                else:
                    parts = list(Participation.objects.filter(solicitacao_id=sol.id))
                    logs, admin = logs_idx.get(sol.id, []), sol.id in admin_idx
                motivo = self._motivo_nao_adota(sol, r, eid, usados, (logs, admin), parts, parts_csv, cpf_idx)
                if motivo is None and self.gcal_verificado is not None:
                    motivo = _motivo_conferencia(self.gcal_verificado.get(str(sol.id)), eid, agora, sol.inicio)
            if motivo is not None or sol is None:
                motivos[motivo or "evento_inexistente"] = motivos.get(motivo or "evento_inexistente", 0) + 1
                tally["would_skip_same"] += 1
                continue
            usados[eid] = sol.id
            adotados += 1
            tally["would_update"] += 1
            if candidatos is not None:
                candidatos.append((sol.id, eid, sol.inicio))
            if escrever:
                self._adotar(sol, eid, conf)
        tally["would_adopt_gcal"] = adotados
        tally["skip_reasons"] = motivos
        return tally

    def _motivo_nao_adota(
        self,
        s: Solicitacao,
        r: dict[str, str],
        eid: str,
        usados: dict[str, int],
        tocado: tuple[list[tuple[str, dict[str, Any], bool]], bool],
        parts: list[Participation],
        parts_csv: dict[str, list[dict[str, str]]],
        cpf_idx: dict[str, int],
    ) -> str | None:
        """Por que este evento não é adotado, ou None. Pendente com Event ID seria APAGADO no Google pelo
        próximo sync (não aprovado com id → DELETE); evento em ERROR pode ter deixado um `asv2{id}` lá."""
        if s.status != Solicitacao.Status.APROVADO:
            return "nao_aprovado"
        if s.external_event_id:
            return "ja_tem_event_id"
        if _publicado_pelo_sistema(s):
            return "publicado_pelo_sistema"
        if not s.publicado_fora_do_sistema:
            return "sem_marca"
        if usados.get(eid, s.id) != s.id:
            return "id_em_outro_evento"
        if self._diverge_da_planilha(s, r, parts, parts_csv, cpf_idx):
            # O hash diria "igual ao sistema" e o Reapply pularia, com o Google mostrando outra coisa. Vale
            # também para o não tocado: a carga pode não ter igualado (remoção bloqueada, formador inativo).
            logs, admin = tocado
            return "tocado_com_diferenca" if _tocado(s, logs, admin)[0] != "nao_tocado" else "diverge_da_planilha"
        return None

    def _diverge_da_planilha(
        self,
        s: Solicitacao,
        r: dict[str, str],
        parts: list[Participation],
        parts_csv: dict[str, list[dict[str, str]]],
        cpf_idx: dict[str, int],
    ) -> bool:
        """Data, hora ou formadores do evento diferem dos da linha (o que o sheet2gcal pôs no Google).
        Linha sem formador é ausência de sinal; formador que não resolve conta como diferença."""
        data_ev = _parse_iso_date(r.get("data"))
        hora_ini = _parse_hora(r.get("hora_inicio"))
        hora_fim = _parse_hora(r.get("hora_fim"))
        if data_ev is None or hora_ini is None or hora_fim is None:
            return True
        ini = timezone.make_aware(datetime.combine(data_ev, hora_ini), _FORTALEZA_TZ)
        fim = timezone.make_aware(datetime.combine(data_ev, hora_fim), _FORTALEZA_TZ)
        if (ini, fim) != (s.inicio, s.fim):
            return True
        linhas = [
            x
            for x in parts_csv.get(_identidade_da_linha(r), [])
            if _map_participation_role(x.get("role")) == Participation.Role.FORMADOR
        ]
        if not linhas:
            return False
        planilha: set[int | None] = set()
        for linha in linhas:
            u = self._resolve_participante(linha, cpf_idx)
            if u is None:
                return True
            planilha.add(u.id)
        return planilha != {x.usuario_id for x in parts if x.role == Participation.Role.FORMADOR}

    def _adotar(self, s: Solicitacao, eid: str, conf: str) -> None:
        """Grava a adoção, sem `updated_at`. Sem `gcal_payload_hash`: o Google pode estar com outro horário, e
        o primeiro Reapply depois da virada manda o UPDATE pelo id adotado (decisão do dono de 20/10)."""
        agora = timezone.now()
        s.external_event_id = eid
        s.gcal_status = Solicitacao.GCalStatus.PUBLISHED
        s.last_sync_action = "ADOPT"
        s.last_synced_at = agora
        s.gcal_last_sync_at = agora
        s.publicado_fora_do_sistema = False
        s.gcal_payload_hash = None
        s.save(
            update_fields=[
                "external_event_id",
                "gcal_status",
                "last_sync_action",
                "last_synced_at",
                "gcal_last_sync_at",
                "publicado_fora_do_sistema",
                "gcal_payload_hash",
            ]
        )
        AuditLog.objects.create(
            usuario=self.actor,
            action=AuditLog.Action.UPDATE,
            model_name="Solicitacao",
            details={
                "solicitacao_id": s.id,
                "origem": ORIGEM_IMPORTER,
                "modo": "virada",
                "campo": "external_event_id",
                "de": None,
                "para": eid,
                "confianca": conf,
            },
        )

    def _resolve_participante(self, r: dict[str, str], cpf_idx: dict[str, int]) -> Usuario | None:
        """CPF (`usuario_cpf`) → e-mail (`resolve_user_by_email`, exato, sem filtro is_active —
        inclui inativos, RELAY 50) → nome (escada determinística #1643). Papel/cargo NUNCA gateiam a resolução.

        CPF primeiro (#2035, decisão do dono 07/11/2026): o e-mail de cargo (coordenacaoNN@) troca de dono e
        não identifica a pessoa. Se o e-mail aponta outra conta, vale o CPF e o par entra em
        `_email_cpf_divergente`. CPF válido (dígito verificador) que não existe no sistema devolve None, sem
        cair para e-mail nem nome (#1658, mesma regra do #1849), e entra em `_cpf_sem_cadastro`: na virada o
        FORMADOR vira `remocao_bloqueada_resolucao` e o CONVIDADO não entra; no create, `guest_nome`. CPF
        inválido não vence o e-mail: ordem e-mail → CPF de dígito errado igual ao gravado numa conta
        (`_conta_do_cpf_invalido`; placeholder não liga ninguém) → nome.

        Guarda de relay (v16.4/RELAY 57): se o sheets emite `match_procedencia` e ele vem VAZIO, a fonte
        JÁ tentou CPF/e-mail + escada-2-tokens e se absteve — o resolver-por-nome (Degrau 2, token-subset)
        é sinal mais fraco e casaria a pessoa que SAIU a um homônimo de nome mais longo. Então NÃO resolve
        por nome nesse caso → vira `guest_nome` (preserva quem saiu). Coluna ausente (fixtures/CSV antigo) =
        sem sinal → mantém o fallback por nome; só no create-only, porque na virada a coluna é obrigatória
        (CON-12, `_COLUNAS_OBRIGATORIAS`) e o pacote sem ela não grava."""
        email = (r.get("usuario_email") or r.get("email") or r.get("convidados_emails") or "").strip()
        por_email = resolve_user_by_email(email.replace(";", ",").split(",")[0].strip()) if email else None
        cpf = normalize_cpf_digits(r.get("usuario_cpf") or "")
        uid = cpf_idx.get(cpf) if is_valid_cpf(cpf) else None
        if uid is not None:
            if por_email is not None and por_email.id != uid:
                self._email_cpf_divergente.add((por_email.id, uid))
            return Usuario.objects.filter(id=uid).first()
        if _cpf_sem_cadastro(cpf, cpf_idx):
            contas = self._cpf_sem_cadastro.setdefault(cpf, set())
            if por_email is not None:
                contas.add(por_email.id)
            return None
        if por_email is not None:
            return por_email
        uid = _conta_do_cpf_invalido(cpf, cpf_idx)
        if uid is not None:
            return Usuario.objects.filter(id=uid).first()
        match_proc = r.get("match_procedencia")
        if match_proc is not None and not match_proc.strip():
            return None  # fonte abstém-se → não fuzzy-match por nome → guest_nome
        nome = (r.get("usuario") or "").strip()
        if nome and "@" not in nome:
            return resolve_user_by_name(nome)
        return None

    def _apply_participation(self, rows: list[dict[str, str]]) -> int:
        """Create-only de Participation. Liga por `evento_id` (fallback `evento_hash_natural`) →
        `solicitacao.external_hash`, e SÓ a evento criado nesta execução (IMP-2, decisão do dono 14/10/2026):
        evento que já existia, ou re-chaveado, não ganha nem perde participante (fica para a virada).
        Papel vem do CSV (POSIÇÃO), NUNCA do cargo. Usuário resolvido CPF → e-mail → nome; sem match
        mas com nome → `guest_nome` (preserva quem saiu, MARCA não descarta). Sem solicitacao ou papel
        inválido → pula. Dedup existence-based (por-usuário e nome-only), índices atualizados in-memory."""
        sol_idx = dict(
            Solicitacao.objects.filter(external_hash__in=self._criadas_nesta_execucao).values_list(
                "external_hash", "id"
            )
        )
        cpf_idx = self._usuario_cpf_index()
        existing_user = set(
            Participation.objects.exclude(usuario__isnull=True).values_list("solicitacao_id", "usuario_id", "role")
        )
        existing_nome = set(
            Participation.objects.exclude(guest_nome="").values_list("solicitacao_id", "guest_nome", "role")
        )
        created = 0
        for r in rows:
            ehash = (r.get("evento_id") or r.get("evento_hash_natural") or "").strip()
            sol_id = sol_idx.get(ehash)
            role = _map_participation_role(r.get("role"))
            if sol_id is None or role is None or role == Participation.Role.COORD_ACOMPANHA:
                # evento não criado nesta execução (existente/órfã), papel fora do domínio, ou COORD_ACOMPANHA
                # (ocupa a agenda; só entra pela tela, 03/11/2026 — o classify o conta em `reject_reasons`)
                continue
            usuario = self._resolve_participante(r, cpf_idx)
            if usuario is not None:
                ukey = (sol_id, usuario.id, role)
                if ukey in existing_user:
                    continue
                Participation.objects.create(solicitacao_id=sol_id, usuario=usuario, role=role)
                existing_user.add(ukey)
                created += 1
                continue
            nome = (r.get("usuario") or "").strip()[:200]
            if not nome:
                continue  # sem identidade alguma (nem usuário nem nome) → não cria
            nkey = (sol_id, nome, role)
            if nkey in existing_nome:
                continue
            Participation.objects.create(solicitacao_id=sol_id, guest_nome=nome, role=role)
            existing_nome.add(nkey)
            created += 1
        return created

    def _apply_formacao(self, rows: list[dict[str, str]]) -> int:
        """Create-only de Formacao (filha de PlanoFormacoes). Plano pai via `_resolve_plano_id`
        (municipio, projeto, ano; ver o resolver). NK (plano_id, numero_formacao); numero fora de
        1..15 (CheckConstraint) → skip (não estoura IntegrityError na transação). modalidade fora do
        domínio → default presencial; carga_horaria vazia → default do model. Sem created_by no
        model → não exige actor."""
        mun_idx = self._municipio_index()
        existing = set(Formacao.objects.values_list("plano_id", "numero_formacao"))
        created = 0
        for r in rows:
            plano_id = self._resolve_plano_id(r, mun_idx, "data_formacao")
            numero = _parse_int(r.get("numero_formacao"))
            if plano_id is None or numero is None or not (1 <= numero <= 15):
                continue
            if (plano_id, numero) in existing:
                continue
            modalidade = (r.get("modalidade") or "").strip().lower()
            if modalidade not in ("presencial", "online"):
                modalidade = "presencial"
            ch = _parse_decimal(r.get("carga_horaria"))
            Formacao.objects.create(
                plano_id=plano_id,
                numero_formacao=numero,
                data_formacao=_parse_iso_date(r.get("data_formacao")),
                carga_horaria=ch if ch is not None else Decimal("4.00"),
                modalidade=modalidade,
            )
            existing.add((plano_id, numero))
            created += 1
        return created

    def _apply_acompanhamento(self, rows: list[dict[str, str]]) -> int:
        """Create-only de Acompanhamento (filha de PlanoFormacoes). Plano pai via `_resolve_plano_id`
        (municipio, projeto, ano; ver o resolver). NK (plano_id, tipo); tipo fora de
        {primeiro, segundo} → skip (choices, sem CheckConstraint no BD). `realizado` = default False
        (o contrato não traz sinal de realizado). Sem created_by no model → não exige actor."""
        mun_idx = self._municipio_index()
        existing = set(Acompanhamento.objects.values_list("plano_id", "tipo"))
        created = 0
        for r in rows:
            plano_id = self._resolve_plano_id(r, mun_idx, "data_acompanhamento")
            tipo = (r.get("tipo") or "").strip().lower()
            if plano_id is None or tipo not in _ACOMPANHAMENTO_TIPOS:
                continue
            if (plano_id, tipo) in existing:
                continue
            Acompanhamento.objects.create(
                plano_id=plano_id,
                tipo=tipo,
                data_acompanhamento=_parse_iso_date(r.get("data_acompanhamento")),
            )
            existing.add((plano_id, tipo))
            created += 1
        return created

    def _apply_prova(self, rows: list[dict[str, str]]) -> int:
        """Create-only de Prova (filha de PlanoFormacoes). Plano pai via `_resolve_plano_id`
        (municipio, projeto, ano; ver o resolver). NK (plano_id, numero_prova); numero fora de 1..3
        (CheckConstraint) → skip. `realizada` fica no default False: o `marcado` (X na célula) significa
        **não se aplica** (o projeto não faz prova — RELAY 33), NÃO realizado; a fonte não tem coluna de
        "aconteceu" em nenhuma aba, então `marcado` é lido e deliberadamente descartado (mesmo padrão do
        `motivo` no availability_block). data_prova vazia é comum (nullable). Sem created_by → sem actor."""
        mun_idx = self._municipio_index()
        existing = set(Prova.objects.values_list("plano_id", "numero_prova"))
        created = 0
        for r in rows:
            plano_id = self._resolve_plano_id(r, mun_idx, "data_prova")
            numero = _parse_int(r.get("numero_prova"))
            if plano_id is None or numero is None or not (1 <= numero <= 3):
                continue
            if (plano_id, numero) in existing:
                continue
            Prova.objects.create(
                plano_id=plano_id,
                numero_prova=numero,
                data_prova=_parse_iso_date(r.get("data_prova")),
            )
            existing.add((plano_id, numero))
            created += 1
        return created

    def _apply_availability_block(self, rows: list[dict[str, str]]) -> int:
        """Create-only de AvailabilityBlock (bloco de disponibilidade de formador). usuario por CPF
        (FK PROTECT NOT NULL → sem match = skip). inicio/fim datetime LOCAL Fortaleza → UTC (RD-06);
        fim ≤ inicio viola a CheckConstraint → skip. tipo ∈ {T, P} → skip fora disso. `motivo` sem
        origem na planilha → ''. status default 'aprovado' (save auto-aprova). created_by = actor.
        NK existence-based (usuario, inicio, fim, tipo).

        #1643: a partir do corte, alvo inativo ou sem papel vigente → skip (`_motivo_alvo_bloqueio`). Os índices
        de CPF e de alvo são montados AQUI, depois de usuario/equipe_gerencia da mesma execução (ENTITY_ORDER):
        a pessoa criada nesta carga recebe o bloqueio. Cada bloqueio criado grava o AuditLog
        DELEGATE_BLOCK_CREATE da rota delegada (sem `motivo`), com origem=ORIGEM_IMPORTER; a linha que já
        existe não cria nem audita de novo."""
        actor = self._require_actor("availability_block")
        cpf_idx = self._usuario_cpf_index()
        alvos = self._alvos_de_bloqueio()
        existing = set(AvailabilityBlock.objects.values_list("usuario_id", "inicio", "fim", "tipo"))
        created = 0
        for r in rows:
            usr_id = cpf_idx.get(normalize_cpf_digits(r.get("usuario_cpf") or ""))
            tipo = (r.get("tipo") or "").strip().upper()
            inicio = _parse_local_datetime(r.get("inicio"))
            fim = _parse_local_datetime(r.get("fim"))
            if usr_id is None or tipo not in ("T", "P") or inicio is None or fim is None or fim <= inicio:
                continue
            if _motivo_alvo_bloqueio(usr_id, inicio, *alvos):
                continue
            nk = (usr_id, inicio, fim, tipo)
            if nk in existing:
                continue
            block = AvailabilityBlock.objects.create(
                usuario_id=usr_id,
                inicio=inicio,
                fim=fim,
                tipo=tipo,
                motivo=(r.get("motivo") or "").strip()[:255],
                created_by=actor,
            )
            AuditLog.objects.create(
                usuario=actor,
                action=AuditLog.Action.DELEGATE_BLOCK_CREATE,
                model_name="AvailabilityBlock",
                details={
                    "delegate_user_id": actor.pk,
                    "target_formador_id": usr_id,
                    "block_id": block.pk,
                    "inicio": block.inicio.isoformat(),
                    "fim": block.fim.isoformat(),
                    "origem": ORIGEM_IMPORTER,
                },
            )
            existing.add(nk)
            created += 1
        return created

    def _alvos_de_bloqueio(self) -> tuple[set[int], set[int]]:
        """(ids ativos, ids com papel vigente em gerência ativa que usa a tela Bloqueios) para o `_motivo_alvo_bloqueio`.

        Papéis = os da tela Bloqueios (G/C/A + FORMADOR, `access_availability_blocks`): decisão do dono de
        07/11/2026, coordenadora ou apoio que não é formadora também entra. EQUIPE não conta (só diz onde trabalha).
        """
        ativos = set(Usuario.objects.filter(is_active=True).values_list("id", flat=True))
        com_papel = set(
            EquipeGerencia.vigentes_em()
            .filter(papel__in=_PAPEIS_DA_TELA_BLOQUEIOS, gerencia__ativo=True)
            .values_list("usuario_id", flat=True)
        )
        return ativos, com_papel

    def _apply_deslocamento(self, rows: list[dict[str, str]]) -> int:
        """Create-only de Deslocamento (formador entre municípios, origem/destino TEXTO). usuario por
        CPF (FK PROTECT NOT NULL → sem match = skip); start/end obrigatórios. Idempotência por
        `external_hash` (SHA1 ADR-012) sobre (usuario, start, end, origem, destino, observacao) —
        observacao ENTRA (RELAY 31). Sem created_by no model → não exige actor."""
        cpf_idx = self._usuario_cpf_index()
        existing = set(Deslocamento.objects.exclude(external_hash__isnull=True).values_list("external_hash", flat=True))
        created = 0
        for r in rows:
            fields = self._deslocamento_fields(r, cpf_idx)
            if fields is None:
                continue
            usr_id, origem, destino, start, end, obs, h = fields
            if h in existing:
                continue
            Deslocamento.objects.create(
                usuario_id=usr_id,
                origem=origem,
                destino=destino,
                start_date=start,
                end_date=end,
                observacao=obs,
                external_hash=h,
            )
            existing.add(h)
            created += 1
        return created

    def _apply_dat_registro(self, rows: list[dict[str, str]]) -> tuple[int, int]:
        """Create-only de DATRegistro. NK (municipio, projeto_geral, projeto, ano), com o ano do arquivo;
        a existência segue `_dat_registro_existente` (a mesma do classify). DATRegistro.save() recalcula
        nr_codigos + espelha usa_avaliar; nr_codigos_planilha guarda o valor cru da planilha para
        reconciliação. Única escrita em registro existente: o flat sem ano de carga antiga recebe o ano da
        linha com as mesmas quantidades (seed-if-empty, só o campo `ano`). Tripla com registro que guarda a
        quantidade de outro ano não ganha registro (`_dat_registro_quantidade_em_outro_ano`). Retorna
        `(created, ano_preenchido)`."""
        actor = self._require_actor("dat_registro")
        mun_idx = self._municipio_index()
        pg_idx = self._projeto_geral_index()
        anos_db = _dat_registro_anos()
        flats_db = _dat_registro_flats(anos_db)
        em_outro_ano = _dat_registro_quantidade_em_outro_ano(self._dat_registro_arquivo_com_ano(rows))
        created = 0
        ano_preenchido = 0
        for r in rows:
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            pg_id = pg_idx.get(_norm(r.get("projeto_geral") or ""))
            proj_id = self.resolve_projeto(r.get("projeto") or "")
            aluno_qtde = _parse_int(r.get("aluno_qtde"))
            if mun_id is None or pg_id is None or proj_id is None:
                continue  # FK não-resolvida (aluno_qtde é opcional: registros professor-only)
            ano = _parse_int(r.get("ano"))
            qtdes = (aluno_qtde, _parse_int(r.get("professor_qtde")))
            st = _dat_registro_existente(anos_db, flats_db, (mun_id, pg_id, proj_id, ano), qtdes)
            if st == "would_update":
                flat = DATRegistro.objects.get(
                    municipio_id=mun_id, projeto_geral_id=pg_id, projeto_id=proj_id, ano__isnull=True
                )
                flat.ano = ano
                flat.save(update_fields=["ano", "nr_codigos", "updated_at"])  # save() recalcula nr_codigos do ano
                ano_preenchido += 1
                continue
            if st != "would_create" or (mun_id, pg_id, proj_id) in em_outro_ano:
                continue  # existe, ou a tripla tem registro com a quantidade de outro ano (decide uma pessoa)
            reg = DATRegistro(
                municipio_id=mun_id,
                projeto_geral_id=pg_id,
                projeto_id=proj_id,
                ano=ano,
                created_by=actor,
                aluno_qtde=aluno_qtde,
                professor_qtde=_parse_int(r.get("professor_qtde")),
                nr_codigos_planilha=_parse_int(r.get("nr_codigos_planilha")),
                reuniao_dat=_parse_iso_date(r.get("reuniao_dat")),
                turma_formar_id=_parse_int(r.get("turma_formar_id")),
                turma_formar_status=(r.get("turma_formar_status") or "pendente").strip() or "pendente",
                chaves_inscricao_status=(r.get("chaves_inscricao_status") or "pendente").strip() or "pendente",
                chaves_inscricao_data=_parse_iso_date(r.get("chaves_inscricao_data")),
                instrucoes_status=(r.get("instrucoes_status") or "pendente").strip() or "pendente",
                instrucoes_data=_parse_iso_date(r.get("instrucoes_data")),
                envio_codigos_status=(r.get("envio_codigos_status") or "pendente").strip() or "pendente",
                envio_codigos_data=_parse_iso_date(r.get("envio_codigos_data")),
                obs_formar=(r.get("obs_formar") or "")[:1000],
                alunos_recebidos_status=(r.get("alunos_recebidos_status") or "nao_aplicavel").strip()
                or "nao_aplicavel",
                alunos_recebidos_datas=_parse_json_list(r.get("alunos_recebidos_datas")),
                alunos_validados_status=(r.get("alunos_validados_status") or "nao_aplicavel").strip()
                or "nao_aplicavel",
                alunos_validados_datas=_parse_json_list(r.get("alunos_validados_datas")),
                alunos_importados_status=(r.get("alunos_importados_status") or "nao_aplicavel").strip()
                or "nao_aplicavel",
                alunos_importados_datas=_parse_json_list(r.get("alunos_importados_datas")),
                obs_avaliar=(r.get("obs_avaliar") or "")[:1000],
            )
            reg.save()  # calcula nr_codigos + espelha usa_avaliar do projeto_geral
            created += 1
        return created, ano_preenchido

    def _apply_produto(self, rows: list[dict[str, str]]) -> int:
        """Create-only do produto real (lote E2), pela regra do classify (`_plano_produto`). Nunca atualiza produto
        existente (os do banco mantêm o nome). Sem actor: Produto não tem `created_by`."""
        _plano, novos = self._plano_produto(rows)
        for n in novos:
            r = n["linha"]
            Produto.objects.create(
                codigo=n["codigo"],
                nome=(r.get("nome") or "").strip()[:200],
                descricao=(r.get("descricao") or "").strip(),
                projeto=n["projeto"],
                ativo=True,
            )
        return len(novos)

    def _apply_dat_compra(self, rows: list[dict[str, str]]) -> tuple[int, int, int]:
        """Create-only de DATCompra. NK existence-based por tupla; `tipo`/`conta_para_codigos`
        alimentam o cálculo de nr_codigos (recomputado ao fim do apply). status_uso é derivado no save().

        Produto (lote E2, a mesma regra do classify): pelo código no banco ou pelo par ERP→id curto do produto.csv
        (`_IndiceProduto`), com a guarda da coleção (`produto_cabe_na_compra`): o produto de outra coleção fica de
        fora e a compra nova entra sem produto. Compra nova sem produto e sem descrição (`item_vazio`) não entra.
        Compra do banco sem produto, na 1ª linha da NK no arquivo, recebe o produto (seed-if-empty: o filtro
        `produto__isnull=True` nunca sobrescreve), com `updated_by`/`updated_at` e um AuditLog `UPDATE` por compra.
        A NK não é única no banco (sem UniqueConstraint): todas as compras da NK sem produto ligam.
        Retorna `(created, ligados, de_outro_projeto)`."""
        actor = self._require_actor("dat_compra")
        mun_idx = self._municipio_index()
        indice = self._indice_produto()
        projetos = self._projetos_para_guarda()
        existing: dict[tuple[Any, ...], list[tuple[int, int | None]]] = {}
        for cid, prod_db, *nk_db in DATCompra.objects.values_list(
            "id", "produto_id", "municipio_id", "projeto_id", "descricao_produto", "tipo", "quantidade", "data_compra"
        ):
            existing.setdefault(tuple(nk_db), []).append((cid, prod_db))
        vistas: set[tuple[Any, ...]] = set()  # F4: separado do banco, como no classify
        created = ligados = de_outro_projeto = 0
        for r in rows:
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            proj_id = self.resolve_projeto(r.get("projeto") or "")
            nk = self._dat_compra_nk(r, mun_id, proj_id)
            if mun_id is None or proj_id is None:
                continue  # FK não-resolvida: o classify conta e dá o motivo (reject_reasons)
            if nk in vistas:
                continue  # repetida no arquivo: o classify espelha (compra_repetida_no_arquivo)
            pid, motivo = self._produto_da_compra(indice, projetos, r, proj_id)
            if nk in existing:
                vistas.add(nk)  # já existe (mesmo com outro ano_uso): create-only não cria nem sobrescreve
                if pid is not None:
                    ligados += self._ligar_produto([cid for cid, p in existing[nk] if p is None], pid, actor)
                continue
            if pid is None and not nk[2]:
                continue  # item_vazio: fora de `vistas`, como no classify
            vistas.add(nk)
            DATCompra.objects.create(
                municipio_id=mun_id,
                projeto_id=proj_id,
                produto_id=pid,
                descricao_produto=nk[2],
                tipo=nk[3],
                conta_para_codigos=_to_bool(r.get("conta_para_codigos")),
                quantidade=nk[4] or 0,
                ano_uso=_dat_compra_ano_uso(r),  # vazio grava como pendente, ano_uso=NULL
                data_compra=nk[5],
                created_by=actor,
            )
            created += 1
            de_outro_projeto += motivo == "outro_projeto"
        return created, ligados, de_outro_projeto

    @staticmethod
    def _ligar_produto(ids: list[int], produto_id: int, actor: Usuario) -> int:
        """Liga `produto_id` às compras sem produto (nunca sobrescreve) e grava um AuditLog por compra ligada."""
        ligados = 0
        for cid in ids:
            n = DATCompra.objects.filter(pk=cid, produto__isnull=True).update(
                produto_id=produto_id, updated_by=actor, updated_at=timezone.now()
            )
            if n:
                AuditLog.objects.create(
                    usuario=actor,
                    action=AuditLog.Action.UPDATE,
                    model_name="DATCompra",
                    details={
                        "dat_compra_id": cid,
                        "origem": ORIGEM_IMPORTER,
                        "campo": "produto_id",
                        "de": None,
                        "para": produto_id,
                    },
                )
                ligados += n
        return ligados

    def _apply_projeto(self, rows: list[dict[str, str]]) -> tuple[int, int]:
        """Create-only do master `projeto` (catálogo de variantes — Onda A) + reconcile de
        setor/sem_operacao (#1897). Matching via resolver #1372 (canon-key): cria SÓ unmatched, COM
        projeto_geral resolvível + fluxo válido (PA-01), já com setor + sem_operacao. NÃO usa actor
        (Projeto não tem created_by). PG/fluxo ausente → pula (would_reject no dry-run). Dedup intra-CSV
        por canon-key: o índice do resolver é cacheado antes do loop, então sem dedup 2 grafias da mesma
        variante quebrariam o unique de `nome`. Invalida o índice ao fim para que resolves posteriores
        (na mesma instância) vejam os novos. Retorna `(created, reconciled)` — ver
        `_reconcile_projeto_fields`."""
        if self._pidx is None:
            self._pidx = build_projeto_index()
        pg_idx = self._projeto_geral_index()
        seen: set[str] = set()
        seen_codigos: set[str] = set()
        created = 0
        for r in rows:
            nome = (r.get("projeto") or r.get("nome") or "").strip()
            if not nome:
                continue
            res = resolve_projeto_export(nome, index=self._pidx)
            if res.status != "unmatched":
                continue  # matched (já existe) ou ambiguous (decisão humana) → não cria
            if Projeto.objects.filter(nome=nome).exists():
                # #1993: create-only — o `nome` cru já existe (o resolver não casou por família,
                # ex.: projeto_geral virou NULL). INSERT quebraria core_projeto_nome_key → pula.
                continue
            if res.canonical_key in seen:
                continue  # mesma variante canônica repetida na run
            fluxo = (r.get("fluxo") or "").strip().upper()
            if fluxo not in _PROJETO_FLUXOS:
                continue  # fluxo ausente → não cria (PA-01: default NAO_SUPER faria SUPER auto-aprovar)
            if fluxo_super_fora_da_superintendencia(fluxo, None):
                continue  # regra do dono (30/09): SUPER só em g1, e o CSV não traz gerência → não cria
            pg_raw = (r.get("projeto_geral") or "").strip()
            pg_id = pg_idx.get(_norm(pg_raw or nome))  # declarado, ou homônimo se vazio
            if pg_id is None:
                if pg_raw:
                    continue  # PG DECLARADO mas desconhecido → não cria (nunca família errada)
                # #1897: projeto_geral vazio = rótulo família-vazia intencional → cria NULL, SALVO se
                # o projeto tem dat_registro/dat_compra (aí a família importa p/ nr_codigos → barra).
                if _norm(nome) in self._projetos_com_dat_uso():
                    continue  # would_reject (familia_vazia_com_dat)
                # pg_id fica None → Projeto.projeto_geral NULL (rótulo)
            codigo = (r.get("codigo") or "").strip()[:50]
            if codigo and codigo in seen_codigos:
                codigo = ""  # codigo repetido na run quebraria o unique parcial → grava vazio
            Projeto.objects.create(
                nome=nome,
                codigo=codigo,
                fluxo=fluxo,
                descricao=(r.get("descricao") or ""),
                ativo=(_to_bool(r.get("ativo")) if (r.get("ativo") or "").strip() else True),
                projeto_geral_id=pg_id,
                # Série no nascimento: família DECLARADA, existente, e nome diferente do dela. Nome
                # igual ao da família (ou sem família) = projeto-família/rótulo. Só no create: em
                # projeto existente vale a marca, editável na tela (o reconcile não a toca).
                eh_serie=bool(pg_raw) and pg_id is not None and _norm(nome) != _norm(pg_raw),
                setor=(r.get("setor") or "").strip()[:100],  # #1897: setor de-para v15
                sem_operacao=_to_bool(r.get("sem_operacao")),
            )
            seen.add(res.canonical_key)
            if codigo:
                seen_codigos.add(codigo)
            created += 1
        if created:
            self._pidx = None  # invalida cache: resolves posteriores veem os recém-criados
        reconciled = self._reconcile_projeto_fields(rows)
        return created, reconciled

    def _reconcile_projeto_fields(self, rows: list[dict[str, str]]) -> int:
        """Reconcilia `setor` e `sem_operacao` (#1897) em projetos JÁ existentes — o create-only pula
        o matched, então sem isto o import seria no-op no catálogo já povoado. Guard-rails do #1960:
        - `setor`: SEED-if-empty (é editável na UI/conferência #1934 → NUNCA clobber decisão humana);
        - `sem_operacao`: if-differ (autoritativo do import, sem entrada-direta);
        - escopado (só esses 2 campos), idempotente (só grava se muda), nunca esvazia o setor.
        Conta 1 por projeto efetivamente atualizado (re-consulta a cada linha → grafias repetidas da
        mesma variante não recontam)."""
        reconciled = 0
        for r in rows:
            nome = (r.get("projeto") or r.get("nome") or "").strip()
            if not nome:
                continue
            pid = self.resolve_projeto(nome)
            if pid is None:
                continue  # unmatched (já criado acima) ou ambíguo (decisão humana) → não reconcilia
            cur = Projeto.objects.filter(id=pid).values("setor", "sem_operacao").first()
            if cur is None:
                continue
            updates: dict[str, Any] = {}
            setor = (r.get("setor") or "").strip()[:100]
            if setor and not cur["setor"]:  # seed-if-empty: nunca sobrescreve valor humano
                updates["setor"] = setor
            if (r.get("sem_operacao") or "").strip():  # coluna presente = sinal do import
                sem_op = _to_bool(r.get("sem_operacao"))
                if cur["sem_operacao"] != sem_op:
                    updates["sem_operacao"] = sem_op
            if updates:
                Projeto.objects.filter(id=pid).update(**updates)
                reconciled += 1
        return reconciled

    def _dat_cadastro_arquivo_anos(self, rows: list[dict[str, str]]) -> dict[tuple[int, int, str], set[int | None]]:
        """(municipio, projeto_geral, plataforma) → anos que o arquivo traz para a tripla (None = sem ano)."""
        mun_idx = self._municipio_index()
        pg_idx = self._projeto_geral_index()
        arquivo: dict[tuple[int, int, str], set[int | None]] = {}
        for r in rows:
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            pg_id = pg_idx.get(_norm(r.get("projeto_geral") or ""))
            plataforma = (r.get("plataforma") or "").strip().upper()
            if mun_id is None or pg_id is None or plataforma not in _CAD_ETAPAS:
                continue
            ano = _CAD_ANO_INVALIDO if _dat_cadastro_ano_invalido(r) else _dat_cadastro_ano(r)
            arquivo.setdefault((mun_id, pg_id, plataforma), set()).add(ano)
        return arquivo

    def _dat_registro_arquivo_com_ano(
        self, rows: list[dict[str, str]]
    ) -> dict[tuple[int, int, int], dict[int, tuple[int | None, int | None]]]:
        """Tripla → {ano: (aluno_qtde, professor_qtde)} das linhas com ano do arquivo (1ª de cada chave)."""
        mun_idx = self._municipio_index()
        pg_idx = self._projeto_geral_index()
        arquivo: dict[tuple[int, int, int], dict[int, tuple[int | None, int | None]]] = {}
        for r in rows:
            mun_id = mun_idx.get((_norm(r.get("municipio") or ""), (r.get("uf") or "").upper()))
            pg_id = pg_idx.get(_norm(r.get("projeto_geral") or ""))
            proj_id = self.resolve_projeto(r.get("projeto") or "")
            ano = _parse_int(r.get("ano"))
            if mun_id is None or pg_id is None or proj_id is None or ano is None:
                continue
            qtdes = (_parse_int(r.get("aluno_qtde")), _parse_int(r.get("professor_qtde")))
            arquivo.setdefault((mun_id, pg_id, proj_id), {}).setdefault(ano, qtdes)
        return arquivo

    def _papel_index_from_equipe(self) -> dict[str, str]:
        """Mapa cpf(11 dig) -> papel canonico, de equipe_gerencia.csv (fonte primaria do papel).

        Pessoa em varias linhas: o papel de funcao (GERENTE/COORDENADOR/APOIO/FORMADOR) vence EQUIPE, em
        qualquer ordem; EQUIPE so vale quando e o unico papel. Entre duas funcoes diferentes vale a 1a
        linha (sem regra de precedencia entre funcoes). So conta a linha que o `equipe_gerencia` aceita:
        a sem gerencia ou com gerencia nao resolvida, com papel fora do dominio ou com o vinculo que exige
        superusuario (PR B1 + ADR-020, anti-escalada) nao da papel, senao o grupo de funcao nasceria de uma linha barrada. O CPF so com
        linhas barradas fica no mapa com papel "" (sem grupo): estar no export de equipe tira o `cargo` do
        fallback, como antes."""
        idx: dict[str, str] = {}
        for r in self._load("equipe_gerencia"):
            cpf = normalize_cpf_digits(r.get("usuario_cpf") or "")
            setor = (r.get("gerencia") or r.get("setor") or "").strip()
            papel = _resolve_papel(r.get("papel"))
            if len(cpf) != 11 or not papel:
                continue
            idx.setdefault(cpf, "")
            if not setor or papel not in _EQUIPE_PAPEIS:
                continue
            # Gerencia nao resolvida ("Outros", inexistente, inativa): o apply nao grava o vinculo, entao
            # a linha nao da papel (IMP-1; antes uma gerencia falsa abria o grupo da funcao).
            ger, _ = _gerencia_da_linha(setor)
            if ger is None or vinculo_exige_superusuario(ger, papel):
                continue
            if idx[cpf] in ("", EquipeGerencia.PAPEL_EQUIPE):
                idx[cpf] = papel
        return idx

    def _apply_usuario(self, rows: list[dict[str, Any]]) -> int:
        """Cria usuarios (create-only) + atribui Django Group por papel. NK = CPF (fallback email).

        Papel: equipe_gerencia.papel (primario, por CPF) -> usuario.cargo (fallback). NUNCA
        default Coordenador. Sem papel ou grupo inexistente -> cria sem grupo. Senha
        inutilizavel (login real via OAuth Google). NK exige CPF valido por mod-11
        (is_valid_cpf): placeholder/DV-invalido NAO cria — o dry-run reporta o motivo.
        """
        papel_by_cpf = self._papel_index_from_equipe()
        existing_cpfs = {
            normalize_cpf_digits(c) for c in Usuario.objects.values_list("cpf", flat=True) if normalize_cpf_digits(c)
        }
        existing_emails = {(e or "").lower() for e in Usuario.objects.values_list("email", flat=True) if e}
        created = 0
        for r in rows:
            cpf = normalize_cpf_digits(r.get("cpf") or "")
            email = (r.get("email") or "").strip().lower()
            # NK exige CPF estruturalmente valido (mod-11). Placeholder/DV-invalido NAO
            # cria (username=cpf); nunca escreve CPF bogus (evita usuario fantasma e
            # colisao de unique). O dry-run ja reporta sem_nk/cpf_invalido/sem_cpf.
            if not is_valid_cpf(r.get("cpf") or ""):
                continue
            if (cpf in existing_cpfs) or (email and email in existing_emails):
                continue  # ja existe -> skip (create-only)
            nome = (r.get("nome_completo") or "").strip()
            first, _, last = nome.partition(" ")
            usuario = Usuario(
                username=cpf,
                cpf=cpf,
                email=email,
                first_name=first[:150],
                last_name=last[:150],
                telefone=(r.get("telefone") or "").strip()[:20],
                cargo=(r.get("cargo") or "").strip()[:100],
                is_active=True,
            )
            usuario.set_unusable_password()
            usuario.save()
            existing_cpfs.add(cpf)
            if email:
                existing_emails.add(email)
            papel = papel_by_cpf[cpf] if cpf in papel_by_cpf else _resolve_papel(r.get("cargo"))
            group_name = _PAPEL_TO_GROUP.get(papel)
            if group_name and group_name in ALLOWED_USER_GROUPS:
                grupo = Group.objects.filter(name__iexact=group_name).first()
                if grupo:
                    usuario.groups.add(grupo)
            created += 1
        return created
