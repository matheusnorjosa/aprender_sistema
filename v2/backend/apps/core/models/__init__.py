"""
AS v2 — Core Models (Modular)

Re-exporta todos os models para manter retrocompatibilidade:
    from apps.core.models import Usuario, Solicitacao, ...

Imports diretos tambem funcionam:
    from apps.core.models.usuario import Usuario

Estrutura:
    models/
    ├── __init__.py          # Este arquivo (re-exports)
    ├── usuario.py           # Usuario
    ├── organizacao.py       # Municipio, Gerencia, EquipeGerencia, ProjetoGeral, Projeto, TipoEvento, Produto
    ├── solicitacao.py       # Solicitacao, Participation
    ├── agenda.py            # AvailabilityBlock
    ├── workflow.py          # Deslocamento, AcaoDAT
    ├── config.py            # Config
    ├── auditoria.py         # AuditLog
    ├── integracao.py        # GoogleOAuthCredential
    ├── gcal_copia.py        # GCalCopiaCursor
    ├── dat_registro.py      # DATRegistro
    ├── dat_coordenador.py   # DATCoordenador, DATArea
    ├── dat_acao.py          # DATAcao
    ├── dat_compra.py        # DATCompra
    ├── dat_cadastro.py      # DATCadastro
    ├── plano_formacoes.py   # PlanoFormacoes
    ├── permissao_funcional.py # PermissaoFuncional
    ├── funcao_setor.py      # FuncaoSetor, FuncoesSetorVersao (LIB-64)
    ├── group_classificacao.py # GroupClassificacao
    ├── formacao.py          # Formacao
    ├── acompanhamento.py    # Acompanhamento
    └── prova.py             # Prova
    ├── acoes_notificacao.py # Acoes/notificacoes internas (32 passos)
    └── relacionamento.py    # CategoriaDemanda, Demanda, EncaminhamentoDemanda, VisitaExpedicao (e etapas, municípios, visitantes)

Type-checked with Pyright (strict mode).
"""

from __future__ import annotations

from apps.core.models.acoes_notificacao import (
    AcaoInstancia,
    AcaoTemplate,
    AcaoTemplateExecutor,
    CicloAcoes,
    FeriadoLocal,
    NotificacaoInterna,
    RegistroAncora,
    RegistroConclusaoAcao,
)
from apps.core.models.acompanhamento import Acompanhamento
from apps.core.models.agenda import AvailabilityBlock
from apps.core.models.auditoria import AuditLog
from apps.core.models.config import Config
from apps.core.models.dat_acao import DATAcao
from apps.core.models.dat_cadastro import DATCadastro
from apps.core.models.dat_compra import DATCompra
from apps.core.models.dat_coordenador import DATArea, DATCoordenador
from apps.core.models.dat_registro import DATRegistro
from apps.core.models.feedback import Feedback
from apps.core.models.formacao import Formacao
from apps.core.models.funcao_setor import FuncaoSetor, FuncoesSetorVersao
from apps.core.models.gcal_copia import GCalCopiaCursor
from apps.core.models.group_classificacao import GroupClassificacao
from apps.core.models.import_job import ImportJob
from apps.core.models.integracao import GoogleOAuthCredential
from apps.core.models.organizacao import (
    EquipeGerencia,
    Gerencia,
    Municipio,
    MunicipioReferencia,
    Produto,
    Projeto,
    ProjetoGeral,
    TipoEvento,
)
from apps.core.models.permissao_funcional import PermissaoFuncional
from apps.core.models.plano_formacoes import PlanoFormacoes
from apps.core.models.prova import Prova
from apps.core.models.relacionamento import (
    CategoriaDemanda,
    Demanda,
    EncaminhamentoDemanda,
    EtapaVisita,
    MunicipioDaVisita,
    VisitaExpedicao,
    VisitanteExpedicao,
)
from apps.core.models.solicitacao import Participation, Solicitacao
from apps.core.models.usuario import Usuario
from apps.core.models.workflow import AcaoDAT, Deslocamento, TipoAcaoDAT

__all__ = [
    # Usuario
    "Usuario",
    # Organizacao
    "Municipio",
    "MunicipioReferencia",
    "Gerencia",
    "EquipeGerencia",
    "ProjetoGeral",
    "Projeto",
    "TipoEvento",
    "Produto",
    # Solicitacao
    "Solicitacao",
    "Participation",
    # Agenda
    "AvailabilityBlock",
    # Workflow
    "Deslocamento",
    "AcaoDAT",
    "TipoAcaoDAT",
    # DAT Registros
    "DATRegistro",
    # DAT Module
    "DATArea",
    "DATCoordenador",
    "DATAcao",
    "DATCompra",
    "DATCadastro",
    # Plano Formacoes (novo modelo estruturado)
    "PlanoFormacoes",
    "PermissaoFuncional",
    # Funções de cada setor (LIB-64)
    "FuncaoSetor",
    "FuncoesSetorVersao",
    "GroupClassificacao",
    "Formacao",
    "Acompanhamento",
    "Prova",
    # Config
    "Config",
    # Auditoria
    "AuditLog",
    # Integracao
    "GoogleOAuthCredential",
    "GCalCopiaCursor",
    # Imports (ASQ-005)
    "ImportJob",
    # Acoes/Notificacoes Internas
    "AcaoTemplate",
    "AcaoTemplateExecutor",
    "CicloAcoes",
    "AcaoInstancia",
    "RegistroAncora",
    "RegistroConclusaoAcao",
    "FeriadoLocal",
    "NotificacaoInterna",
    # Feedback de uso
    "Feedback",
    # Relacionamento
    "CategoriaDemanda",
    "Demanda",
    "EncaminhamentoDemanda",
    "VisitaExpedicao",
    "EtapaVisita",
    "MunicipioDaVisita",
    "VisitanteExpedicao",
]
