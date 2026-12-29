"""
Apoio dos testes do DAT na virada de ano (PR 5a de 7): o "mundo" de compras, registros, cadastros, ações e planos de
2025 a 2028 (e sem ano) e as pessoas que os leem e escrevem.

Não é arquivo de teste. Cada tabela tem uma linha por ano (a chave natural de todas leva o `ano`, então o mesmo
município e o mesmo projeto servem a todos os anos). Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são
histórico para quem não é do histórico (o DAT e o superusuário, quando a chave de reserva está LIGADA, `historico_liberada=True` explícito; com
ela desligada, nem eles: `test_virada_dat_historico_fechado.py`); o ano sem ano (nulo) e 2027 em diante são do corrente.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any, NamedTuple

from rest_framework.test import APIClient

from apps.core.models import (
    DATAcao,
    DATCadastro,
    DATCompra,
    DATCoordenador,
    DATRegistro,
    Formacao,
    Municipio,
    PermissaoFuncional,
    PlanoFormacoes,
    Projeto,
    ProjetoGeral,
    Usuario,
)
from apps.core.tests.factories import (
    MunicipioFactory,
    ProjetoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
    com_pacote_do_controle,
    com_pacote_do_dat,
)

ANOS = (2025, 2026, 2027, 2028, None)
# O que é histórico e o que é do corrente em 15/02/2027 (corte padrão 01/02) e em 15/01/2027 (carência: 2026 ainda vale).
HISTORICO_EM_FEVEREIRO = {2025, 2026}
CORRENTE_EM_FEVEREIRO = {2027, 2028, None}
CORRENTE_EM_JANEIRO = {2026, 2027, 2028, None}
TODOS = set(ANOS)

URL_COMPRAS = "/api/dat/compras-materiais/"
URL_REGISTROS = "/api/dat/registros/"
URL_CADASTROS = "/api/dat/cadastros/"
URL_ACOES = "/api/dat/acoes-ciclo/"
URL_PLANOS = "/api/dat/plano-formacoes/"
URL_COORDENADORES = "/api/dat/coordenadores/"
URL_AUDITORIA = "/api/audit-logs/"
URL_MAPA = "/api/metrics/map/"

CODIGO_HISTORICO_FECHADO = "historico_so_o_dat_grava"


class Pessoas(NamedTuple):
    superusuario: Usuario
    dat: Usuario
    controle: Usuario
    diretoria: Usuario


def cliente(usuario: Usuario) -> APIClient:
    api = APIClient()
    api.force_authenticate(user=usuario)
    return api


def pessoas() -> Pessoas:
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    controle = UsuarioFactory()
    com_pacote_do_controle(controle)
    diretoria = UsuarioFactory()
    com_pacote_da_diretoria(diretoria)
    return Pessoas(UsuarioFactory(superuser=True), dat, controle, diretoria)


def com_capacidade(usuario: Usuario, capacidade: str, papel: str = "EQUIPE") -> Usuario:
    """Dá `capacidade` à função padrão do vínculo da pessoa no Controle (o que a tela Funções faz), sem lhe dar o pacote do DAT."""
    from apps.core.models import FuncaoSetor
    from apps.core.services.rbac_permissions import bump_functional_permissions_cache_version

    funcao = FuncaoSetor.objects.get(gerencia__nome="CONTROLE", papel_base=papel, padrao=True)
    funcao.capacidades.add(PermissaoFuncional.objects.get(codename=capacidade))
    bump_functional_permissions_cache_version()
    return usuario


class Mundo:
    """Uma linha de cada tabela por ano de `ANOS`, todas do mesmo município e do mesmo projeto."""

    def __init__(self, criador: Usuario) -> None:
        self.criador = criador
        self.municipio: Municipio = MunicipioFactory(uf="CE")
        self.colecao: ProjetoGeral = ProjetoGeral.objects.create(
            nome="COLECAO DO MUNDO", usa_avaliar=False, tipo_calculo_codigos="por_aluno", divisor_aluno=1
        )
        self.projeto: Projeto = ProjetoFactory(projeto_geral=self.colecao)
        self.coordenador = DATCoordenador.objects.create(nome="Coordenadora do Mundo", area="DAT", created_by=criador)
        self.compras: dict[int | None, DATCompra] = {}
        self.registros: dict[int | None, DATRegistro] = {}
        self.cadastros: dict[int | None, DATCadastro] = {}
        self.acoes: dict[int | None, DATAcao] = {}
        self.planos: dict[int | None, PlanoFormacoes] = {}
        for ano in ANOS:
            self.compras[ano] = self.compra(ano)
            self.registros[ano] = DATRegistro.objects.create(
                municipio=self.municipio, projeto_geral=self.colecao, projeto=self.projeto, ano=ano, created_by=criador
            )
            self.cadastros[ano] = DATCadastro.objects.create(
                municipio=self.municipio,
                projeto_geral=self.colecao,
                plataforma="FORMAR",
                ano=ano,
                created_by=criador,
            )
            self.acoes[ano] = DATAcao.objects.create(
                municipio=self.municipio,
                projeto=self.projeto,
                coordenador=self.coordenador,
                ano=ano,
                created_by=criador,
            )
            self.planos[ano] = PlanoFormacoes.objects.create(
                municipio=self.municipio, projeto=self.projeto, ano=ano, created_by=criador
            )
            Formacao.objects.create(
                plano=self.planos[ano],
                numero_formacao=1,
                carga_horaria=Decimal("4.00"),
                data_formacao=date(ano or 2027, 3, 10),
                realizada=True,
            )

    def compra(self, ano: int | None, **extra: Any) -> DATCompra:
        dados: dict[str, Any] = {
            "municipio": self.municipio,
            "projeto": self.projeto,
            "descricao_produto": f"Kit {ano}",
            "quantidade": 10,
            "valor_unitario": Decimal("5.00"),
            "ano_uso": ano,
            "data_compra": date(2026, 11, 20),
            "tipo": "Aluno",
            "created_by": self.criador,
        }
        dados.update(extra)
        return DATCompra.objects.create(**dados)

    @staticmethod
    def ids(linhas: dict[int | None, Any], anos: set[int | None]) -> set[int]:
        return {linhas[a].pk for a in anos}

    def corpo_da_compra(self, ano: int | None, **extra: Any) -> dict[str, Any]:
        corpo: dict[str, Any] = {
            "municipio": self.municipio.pk,
            "projeto": self.projeto.pk,
            "descricao_produto": "Kit novo",
            "quantidade": 3,
            "valor_unitario": "2.00",
            "ano_uso": ano,
            "data_compra": "2027-02-10",
            "tipo": "Aluno",
        }
        corpo.update(extra)
        return corpo
