"""
LIB-64 PR 2: a conta do acesso passa a ler as funções do setor, com resultado de 0 a 0.

Universo: gerências de todo perfil, ativas e inativas (mais a Superintendência); uma pessoa por gerência ×
papel × situação do vínculo (vigente, vencido, futuro, desligado); pessoas com 2 e 3 vínculos; grupos sem
vínculo; superusuário; pessoa sem nada; contas inativas.

A conta antiga é a cópia congelada `rbac_snapshot.capacidades_pelo_perfil`. Nas duas fontes ("lotacao" e
"uniao") o retrato antigo × novo dá 0 ganhos, e a única perda é a decidida pelo dono em 30/11 ("gerência
inativa não dá poder"): o pacote de EQUIPE/GERENTE vigente em gerência INATIVA com perfil. Em produção não há
gerência inativa (medição de 30/11), então lá é 0 a 0.

Cache: gravar função ou capacidade derruba o cache depois do commit; o rollback não mexe nele.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import random
from datetime import timedelta
from io import StringIO
from typing import Any

from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.db import transaction
from django.utils import timezone

import pytest

from apps.core.models import EquipeGerencia, FuncaoSetor, Gerencia, PermissaoFuncional, Usuario
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.rbac.matrix import ACTOR_GROUPS, SUPERUSER
from apps.core.services.funcoes_setor import PAPEIS
from apps.core.services.rbac_pacotes import DIREITOS_PAPEL, PACOTE, PAPEIS_COM_PACOTE
from apps.core.services.rbac_permissions import FONTES, capacidades_sem_cache, get_user_functional_permissions
from apps.core.services.rbac_snapshot import capacidades_pelo_perfil, diff_snapshots, snapshot_de_poder
from apps.core.tests.factories import UsuarioFactory, com_perfil

pytestmark = pytest.mark.django_db


def _vincula(usuario: Usuario, gerencia: Gerencia, papel: str, situacao: str = "vigente") -> None:
    hoje = timezone.localdate()
    janela: dict[str, Any] = {
        "vigente": {"valid_from": hoje - timedelta(days=10)},
        "vencido": {"valid_from": hoje - timedelta(days=30), "valid_to": hoje - timedelta(days=1)},
        "futuro": {"valid_from": hoje + timedelta(days=1)},
        "desligado": {"valid_from": hoje - timedelta(days=10), "ativo": False},
    }[situacao]
    EquipeGerencia.objects.create(usuario=usuario, gerencia=gerencia, papel=papel, **janela)


def _universo() -> dict[str, set[str]]:
    """Monta o universo e devolve a perda esperada por `u<id>` (só a regra da gerência inativa)."""
    gerencias: list[Gerencia] = []
    for perfil in Gerencia.Perfil.values:
        for ativo in (True, False):
            g = Gerencia.objects.create(nome=f"G PAR {perfil} {ativo}", nome_setor=f"Par {perfil} {ativo}", ativo=ativo)
            gerencias.append(com_perfil(g, perfil))
    g1, _ = Gerencia.objects.get_or_create(nome=GERENCIA_APROVADORA_NOME, defaults={"nome_setor": "Super"})
    gerencias.append(g1)

    perde: dict[str, set[str]] = {}
    for g in gerencias:
        for papel in PAPEIS:
            for situacao in ("vigente", "vencido", "futuro", "desligado"):
                pessoa = UsuarioFactory()
                _vincula(pessoa, g, papel, situacao)
                if situacao == "vigente" and not g.ativo and papel in PAPEIS_COM_PACOTE and PACOTE[g.perfil]:
                    perde[f"u{pessoa.pk}"] = set(PACOTE[g.perfil])

    # 2 e 3 vínculos vigentes, só em gerência ativa: nada muda.
    ativas = [g for g in gerencias if g.ativo]
    sorteio = random.Random(64)
    for n in (2, 3) * 10:
        pessoa = UsuarioFactory()
        for g, papel in sorteio.sample([(g, p) for g in ativas for p in PAPEIS], n):
            _vincula(pessoa, g, papel)

    # Inativa com pacote + ativa: perde só o que a ativa não cobre.
    misto = UsuarioFactory()
    dat_inativa = next(g for g in gerencias if g.perfil == "ADMIN_OPERACIONAL" and not g.ativo)
    padrao_ativa = next(g for g in gerencias if g.perfil == "PADRAO" and g.ativo)
    _vincula(misto, dat_inativa, "EQUIPE")
    _vincula(misto, padrao_ativa, "GERENTE")
    perde[f"u{misto.pk}"] = set(PACOTE["ADMIN_OPERACIONAL"]) - DIREITOS_PAPEL["GERENTE"]

    for ator, grupos in ACTOR_GROUPS.items():
        if ator != SUPERUSER:
            UsuarioFactory(groups=grupos, groups__vinculo=False)
    UsuarioFactory(is_superuser=True)
    UsuarioFactory()
    return perde


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.mark.parametrize("fonte", FONTES)
def test_paridade_antiga_nova(fonte, record_property):  # DIAGNOSTICO TEMPORARIO (#2370)
    import time as _t
    from django.db import connection as _c
    from django.test.utils import CaptureQueriesContext as _Q

    _t0 = _t.monotonic()
    perde = _universo()
    if fonte == "lotacao":  # metade dos casos com estatísticas, para comparar
        with _c.cursor() as _cur:
            _cur.execute("ANALYZE")
    _t1 = _t.monotonic()
    with _Q(_c) as _qa:
        antiga = snapshot_de_poder(capacidades_de=lambda u: capacidades_pelo_perfil(u.id, fonte=fonte), fonte=fonte)
    _t2 = _t.monotonic()
    with _Q(_c) as _qn:
        nova = snapshot_de_poder(fonte=fonte)
    _t3 = _t.monotonic()
    record_property("usuarios_ativos", Usuario.objects.filter(is_active=True).count())
    record_property("snapshot", len(antiga))
    record_property("t_universo", round(_t1 - _t0, 2))
    record_property("t_antiga", round(_t2 - _t1, 2))
    record_property("t_nova", round(_t3 - _t2, 2))
    record_property("q_antiga", len(_qa.captured_queries))
    record_property("q_nova", len(_qn.captured_queries))
    assert len(antiga) > 280

    diff = diff_snapshots(antiga, nova)
    assert diff["resumo"]["ganhos"] == 0, diff["pessoas"]
    assert set(diff["pessoas"]) == set(perde)
    for chave, mudancas in diff["pessoas"].items():
        assert set(mudancas) <= {"capacidades", "policies"}, (chave, mudancas)
        assert set(mudancas["capacidades"]["perde"]) == perde[chave], chave


@pytest.mark.parametrize("fonte", FONTES)
def test_paridade_das_contas_inativas(fonte):
    """O retrato só lê pessoa ativa: a conta inativa é comparada direto pela conta."""
    for perfil in Gerencia.Perfil.values:
        g = com_perfil(Gerencia.objects.create(nome=f"G PAR INATIVA {perfil}", nome_setor=f"Pi {perfil}"), perfil)
        for papel in PAPEIS:
            pessoa = UsuarioFactory(is_active=False)
            _vincula(pessoa, g, papel)
            assert capacidades_sem_cache(pessoa.pk, fonte=fonte) == capacidades_pelo_perfil(pessoa.pk, fonte=fonte)


class TestCache:
    def _dat(self) -> tuple[Usuario, FuncaoSetor]:
        g = com_perfil(Gerencia.objects.create(nome="G PAR CACHE", nome_setor="Par Cache"), "ADMIN_OPERACIONAL")
        pessoa = UsuarioFactory()
        _vincula(pessoa, g, "EQUIPE")
        return pessoa, FuncaoSetor.objects.get(gerencia=g, papel_base="EQUIPE", padrao=True)

    def test_commit_derruba_o_cache(self, django_capture_on_commit_callbacks):
        pessoa, funcao = self._dat()
        assert get_user_functional_permissions(pessoa) == set(PACOTE["ADMIN_OPERACIONAL"])  # cache quente
        extra = PermissaoFuncional.objects.get(codename="view_overview_dashboard")

        with django_capture_on_commit_callbacks(execute=True):
            funcao.capacidades.add(extra)
        assert "view_overview_dashboard" in get_user_functional_permissions(pessoa)

        with django_capture_on_commit_callbacks(execute=True):
            funcao.ativa = False
            funcao.save()
        assert get_user_functional_permissions(pessoa) == set()

        with django_capture_on_commit_callbacks(execute=True):
            funcao.delete()
        assert get_user_functional_permissions(pessoa) == set()

    def test_rollback_nao_mexe_no_cache(self, django_capture_on_commit_callbacks):
        pessoa, funcao = self._dat()
        assert get_user_functional_permissions(pessoa) == set(PACOTE["ADMIN_OPERACIONAL"])
        with django_capture_on_commit_callbacks(execute=True) as callbacks:
            try:
                with transaction.atomic():
                    funcao.capacidades.clear()
                    raise RuntimeError("ensaio")
            except RuntimeError:
                pass
        assert callbacks == []
        assert get_user_functional_permissions(pessoa) == set(PACOTE["ADMIN_OPERACIONAL"])

    def test_gerencia_inativa_nao_da_poder(self):
        pessoa, funcao = self._dat()
        gerente = UsuarioFactory()
        _vincula(gerente, funcao.gerencia, "GERENTE")
        Gerencia.objects.filter(pk=funcao.gerencia_id).update(ativo=False)
        assert capacidades_sem_cache(pessoa.pk) == set()
        assert capacidades_sem_cache(gerente.pk) == set()


class TestAuditar:
    """`rbac_diff --auditar` ganha as funções do setor; `--paridade` mostra a conta antiga × nova."""

    def _auditar(self) -> str:
        out = StringIO()
        call_command("rbac_diff", "--auditar", stdout=out)
        return out.getvalue()

    def _dat(self) -> Gerencia:
        g, _ = Gerencia.objects.get_or_create(nome="GERENCIA DAT", defaults={"nome_setor": "DAT"})
        return com_perfil(g, "ADMIN_OPERACIONAL")

    def test_zero_depois_da_carga(self):
        self._dat()
        com_perfil(Gerencia.objects.create(nome="CONTROLE", nome_setor="Controle"), "CONTROLE")
        Gerencia.objects.create(nome="G AUD PADRAO", nome_setor="Aud")
        assert "rbac_diff --auditar: 0 divergência(s)" in self._auditar()

    def test_capacidade_gravada_sem_versao(self):
        g = Gerencia.objects.create(nome="G AUD POR FORA", nome_setor="Aud fora")
        funcao = FuncaoSetor.objects.get(gerencia=g, papel_base="FORMADOR")
        funcao.capacidades.add(PermissaoFuncional.objects.get(codename="view_map_metrics"))
        with pytest.raises(CommandError, match="divergência"):
            self._auditar()

    def test_import_spreadsheet_numa_funcao(self):
        g = self._dat()
        funcao = FuncaoSetor.objects.get(gerencia=g, papel_base="EQUIPE")
        funcao.capacidades.add(PermissaoFuncional.objects.get(codename="import_spreadsheet"))
        from apps.core.services.funcoes_setor import gravar_versao_se_mudou

        gravar_versao_se_mudou(g, origem="tela")  # com versão: só a trava acusa
        out = StringIO()
        with pytest.raises(CommandError, match="divergência"):
            call_command("rbac_diff", "--auditar", stdout=out)
        assert "capacidade técnica em função do setor" in out.getvalue()

    @pytest.mark.parametrize("nome,papel", [("G AUD OUTRA", "EQUIPE"), ("GERENCIA DAT", "COORDENADOR")])
    def test_aprovar_fora_do_dat_e_do_controle(self, nome, papel):
        g = self._dat() if nome == "GERENCIA DAT" else Gerencia.objects.create(nome=nome, nome_setor="Aud aprovar")
        funcao = FuncaoSetor.objects.get(gerencia=g, papel_base=papel)
        funcao.capacidades.add(PermissaoFuncional.objects.get(codename="approve_solicitation"))
        from apps.core.services.funcoes_setor import gravar_versao_se_mudou

        gravar_versao_se_mudou(g, origem="tela")
        out = StringIO()
        with pytest.raises(CommandError, match="divergência"):
            call_command("rbac_diff", "--auditar", stdout=out)
        assert "aprovar fora de EQUIPE/GERENTE do DAT e do Controle" in out.getvalue()

    def test_gerencia_sem_funcao_padrao(self):
        g = Gerencia.objects.create(nome="G AUD FALTA", nome_setor="Aud falta")
        FuncaoSetor.objects.filter(gerencia=g, papel_base="APOIO").delete()
        out = StringIO()
        with pytest.raises(CommandError):
            call_command("rbac_diff", "--auditar", stdout=out)
        assert "gerência sem função padrão: G AUD FALTA / APOIO" in out.getvalue()

    def test_paridade_zero_a_zero_sem_gerencia_inativa(self):
        g = self._dat()
        pessoa = UsuarioFactory()
        _vincula(pessoa, g, "EQUIPE")
        out = StringIO()
        call_command("rbac_diff", "--paridade", stdout=out)
        assert out.getvalue().count("rbac_diff: 0 ganhos, 0 perdas") == len(FONTES)
