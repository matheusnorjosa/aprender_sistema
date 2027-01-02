"""
Apoio dos testes do PR 5b da virada de ano: o "mundo" de ciclos e ações (2025 a 2028), de demandas do Relacionamento e as
pessoas que os leem e escrevem.

Não é arquivo de teste. Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico para quem não é do
histórico; 2027 em diante é do corrente. A demanda ABERTA nunca é histórico (D6): só a concluída segue o ano do contato.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date
from typing import Any, NamedTuple

from rest_framework.test import APIClient

from apps.core.models import (
    AcaoInstancia,
    AcaoTemplate,
    CategoriaDemanda,
    CicloAcoes,
    Demanda,
    FuncaoSetor,
    Gerencia,
    Municipio,
    NotificacaoInterna,
    PermissaoFuncional,
    Projeto,
    Usuario,
)
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
    com_pacote_do_controle,
    com_papel,
)
from apps.core.tests.virada_dat_apoio import com_capacidade

ANOS_DO_CICLO = (2025, 2026, 2027, 2028)
HISTORICO_EM_FEVEREIRO = (2025, 2026)
CORRENTE_EM_FEVEREIRO = (2027, 2028)
CORRENTE_EM_JANEIRO = (2026, 2027, 2028)

URL_CICLOS = "/api/ciclos-acoes/"
URL_ACOES = "/api/acoes-instancia/"
URL_NOTIFICACOES = "/api/notificacoes-internas/"
URL_DEMANDAS = "/api/relacionamento/demandas/"
URL_CATEGORIAS = "/api/relacionamento/categorias/"
URL_MUNICIPIOS = "/api/relacionamento/municipios/"
URL_QUALIDADE = "/api/metrics/team/quality/"
URL_AUDITORIA = "/api/audit-logs/"

CODIGO_HISTORICO_FECHADO = "historico_so_o_dat_grava"


def cliente(usuario: Usuario) -> APIClient:
    api = APIClient()
    api.force_authenticate(user=usuario)
    return api


class Pessoas(NamedTuple):
    superusuario: Usuario
    # Controle com `manage_internal_actions`: abre as telas de ações internas, mas NÃO é do histórico.
    acoes: Usuario
    # Controle com `manage_internal_actions` E `manage_admin_registries` (a capacidade do DAT): é do histórico com a chave ligada.
    acoes_e_dat: Usuario
    relacionamento: Usuario
    diretoria: Usuario


def pessoas() -> Pessoas:
    # Primeiro os vínculos (cada `com_pacote_do_controle` refaz as funções padrão do perfil), depois as capacidades. A capacidade
    # vai para a FUNÇÃO padrão do papel, que todos os vínculos dele compartilham: EQUIPE para quem não é do histórico e GERENTE para
    # quem é, senão a capacidade do DAT chegaria às duas pessoas.
    acoes = UsuarioFactory()
    com_pacote_do_controle(acoes)
    acoes_e_dat = UsuarioFactory()
    com_pacote_do_controle(acoes_e_dat, "GERENTE")
    com_capacidade(acoes, "manage_internal_actions", "EQUIPE")
    com_capacidade(acoes_e_dat, "manage_internal_actions", "GERENTE")
    com_capacidade(acoes_e_dat, "manage_admin_registries", "GERENTE")
    diretoria = UsuarioFactory()
    com_pacote_da_diretoria(diretoria)
    return Pessoas(UsuarioFactory(superuser=True), acoes, acoes_e_dat, quem_registra_demanda(), diretoria)


def quem_registra_demanda() -> Usuario:
    """A pessoa do Relacionamento como fica depois do deploy: a função EQUIPE da gerência dela tem a capacidade."""
    usuario = UsuarioFactory()
    gerencia = Gerencia.objects.filter(nome="RELACIONAMENTO").first() or GerenciaFactory(
        nome="RELACIONAMENTO", nome_setor="Relacionamento"
    )
    funcao = FuncaoSetor.objects.get(gerencia=gerencia, papel_base="EQUIPE", padrao=True)
    funcao.capacidades.add(PermissaoFuncional.objects.get(codename="create_demanda_municipio"))
    com_papel(usuario, "EQUIPE", gerencia)
    return usuario


class MundoDasAcoes:
    """Um ciclo por ano de `ANOS_DO_CICLO` (o mesmo projeto e município), com uma ação e uma notificação cada."""

    def __init__(self, criador: Usuario, destinatario: Usuario) -> None:
        self.projeto: Projeto = ProjetoFactory()
        self.municipio: Municipio = MunicipioFactory(uf="CE")
        self.template = AcaoTemplate.objects.create(
            ordem=901,
            nome="Acao do mundo",
            descricao_prazo="Teste",
            tipo_ancora="EVENTO_EXTERNO",
            ref_evento_externo="EVENTO_DO_MUNDO",
            dias_prazo_uteis=1,
        )
        self.ciclos: dict[int, CicloAcoes] = {}
        self.acoes: dict[int, AcaoInstancia] = {}
        self.notificacoes: dict[int, NotificacaoInterna] = {}
        for ano in ANOS_DO_CICLO:
            self.ciclos[ano] = CicloAcoes.objects.create(
                projeto=self.projeto, municipio=self.municipio, semestre="1S", ano=ano, created_by=criador
            )
            self.acoes[ano] = AcaoInstancia.objects.create(
                ciclo=self.ciclos[ano], template=self.template, ordem=901, estado="EM_ANDAMENTO"
            )
            self.notificacoes[ano] = NotificacaoInterna.objects.create(
                destinatario=destinatario,
                acao_instancia=self.acoes[ano],
                titulo=f"Aviso {ano}",
                mensagem="Mensagem",
                tipo="LEMBRETE",
                nivel="RESPONSAVEL",
                fase_disparo="D0",
            )

    @staticmethod
    def ids(linhas: dict[int, Any], anos: tuple[int, ...] | set[int]) -> set[int]:
        return {linhas[a].pk for a in anos}


class MundoDasDemandas:
    """Demandas do mesmo município do `Mundo` do DAT, uma por situação e ano de contato.

    Visíveis em 15/02/2027: as abertas (qualquer ano: D6) e a concluída de 2027. Histórico: as concluídas de 2025 e 2026.
    """

    def __init__(self, municipio: Municipio, autor: Usuario) -> None:
        self.municipio = municipio
        self.categoria = CategoriaDemanda.objects.create(nome="Material do mundo")
        self.autor = autor
        self.concluida_2025 = self.demanda(date(2025, 6, 10), "CONCLUIDA")
        self.concluida_2026 = self.demanda(date(2026, 11, 20), "CONCLUIDA")
        self.aberta_2025 = self.demanda(date(2025, 3, 3), "ABERTA")
        self.aberta_2026 = self.demanda(date(2026, 12, 10), "EM_ANDAMENTO")
        self.concluida_2027 = self.demanda(date(2027, 2, 10), "CONCLUIDA")
        self.aberta_2027 = self.demanda(date(2027, 2, 12), "ABERTA")

    def demanda(self, contato: date, situacao: str, **extra: Any) -> Demanda:
        dados: dict[str, Any] = {
            "municipio": self.municipio,
            "data_contato": contato,
            "tipo": "DUVIDA",
            "categoria": self.categoria,
            "descricao": f"Demanda de {contato.isoformat()}",
            "contato_cargo": "Secretária",
            "situacao": situacao,
            "registrada_por": self.autor,
        }
        dados.update(extra)
        return Demanda.objects.create(**dados)

    @property
    def visiveis(self) -> set[int]:
        return {d.pk for d in (self.aberta_2025, self.aberta_2026, self.concluida_2027, self.aberta_2027)}

    @property
    def historico(self) -> set[int]:
        return {d.pk for d in (self.concluida_2025, self.concluida_2026)}

    @property
    def todas(self) -> set[int]:
        return self.visiveis | self.historico


def _cabecalhos(resposta: Any) -> dict[str, str]:
    """Os cabeçalhos da resposta, sem o `X-Request-ID` (um por pedido, de propósito)."""
    return {nome: valor for nome, valor in resposta.headers.items() if nome.lower() != "x-request-id"}


def mesma_resposta(a: Any, b: Any) -> None:
    """As duas respostas são a mesma: status, corpo e cabeçalhos (o 404 de um id de histórico é o de um id que não existe)."""
    assert a.status_code == b.status_code
    assert a.content == b.content
    assert _cabecalhos(a) == _cabecalhos(b)


def itens(resposta: Any) -> Any:
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return corpo["results"] if isinstance(corpo, dict) and "results" in corpo else corpo


def ids(resposta: Any) -> set[int]:
    return {item["id"] for item in itens(resposta)}
