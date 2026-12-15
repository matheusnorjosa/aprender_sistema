"""
Self-verification do gate que mantem a documentacao viva (Fase C do plano).

Problema medido na auditoria de 2026-08-24, reconferido em 2026-08-25 contra o
HEAD d8e64714: **92,9% dos commits `fix(...)` nao tocam um unico `.md`** (8 de
113 desde 2026-06-01). O arbitro de defeitos ficou 74 commits sem atualizacao, 27
deles fixes. A regra ja estava escrita, em negrito, dentro do proprio arbitro — o
modo de falha nao e ignorancia, e ausencia de gate.

Este gate tem TRES detectores, com calibragem diferente porque a precisao deles e
diferente:

1. **Issue resolvida -> doc que a cita.** Preciso e raro. BLOQUEIA.
   Um commit que diz `Closes #1610` resolve algo; se a doc viva descreve #1610
   como defeito aberto, ela passou a mentir naquele instante.

2. **Codigo alterado -> spec que o declara.** Amplo. AVISA.
   Toda spec declara `sources_of_truth` com os arquivos que descreve. Se o PR
   toca um deles, aquela spec ficou suspeita por construcao. Medido: dispara em
   60% dos commits, media de 2,6 specs. Bloquear nisso trava o repo.

3. **`sources_of_truth` encolhendo.** Preciso. BLOQUEIA sem justificativa.
   (Fase B.4.) As 21 specs que declaram fontes estao 21/21 em drift; as unicas
   verdes eram as que nao declaravam nada. A saida barata, entao, e apagar linhas
   da lista: o drift some sem que uma linha de doc fique correta. Encolher pode
   ser legitimo — por isso exige justificativa, nao proibicao.

Por que nao ancorar so na issue: `Closes #N` aparece em apenas **27,7%** dos
commits de fix, e as citacoes `Mxx-yy` cairam a zero quando a frente de trabalho
virou frontend. Gate ancorado so ai fica verde por vacuidade.

Verifica que:
1. Baseline limpo passa (sem isso o gate nasce vermelho e e desligado).
2. Issue resolvida cujo doc a cita como aberta BLOQUEIA.
3. Doc alterado no mesmo PR satisfaz o gate.
4. Waiver no corpo do PR satisfaz, e exige justificativa.
5. Codigo que uma spec declara gera AVISO, nunca bloqueio.
6. Referencia a issue sem verbo de resolucao gera aviso, nao bloqueio.
7. `_archive/` e ignorado (historico nao se corrige).
8. A saida nomeia o doc e diz por que ele foi apontado.
9. Waiver escondido em comentario HTML nao vale.
10. Placeholder nao passa por justificativa.
11. `status: historical` fora de `_archive/` tambem e poupado.
12. ID de achado citado em commit que nao e fix nao bloqueia.
13. Achado nao e rotulado com `#` — issue tem numero, achado tem ID.
14. `sources_of_truth` que encolhe bloqueia; com justificativa, passa.
15. Crescer, reordenar ou criar spec nova nao bloqueia (detector 3).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportMissingTypeStubs=false

from __future__ import annotations

import pathlib
import subprocess
import sys

import pytest

BACKEND_ROOT = pathlib.Path(__file__).resolve().parents[3]
SCRIPT = BACKEND_ROOT / "scripts" / "check_doc_impact.py"


def _monta(base: pathlib.Path, arquivos: dict[str, str]) -> None:
    for rel, conteudo in arquivos.items():
        p = base / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(conteudo, encoding="utf-8")


def _run(
    raiz: pathlib.Path,
    alterados: list[str],
    commits: str = "",
    corpo_pr: str = "",
) -> subprocess.CompletedProcess[str]:
    (raiz / "_alterados.txt").write_text("\n".join(alterados), encoding="utf-8")
    (raiz / "_commits.txt").write_text(commits, encoding="utf-8")
    (raiz / "_corpo.txt").write_text(corpo_pr, encoding="utf-8")
    return subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--repo-root",
            str(raiz),
            "--changed-files-from",
            str(raiz / "_alterados.txt"),
            "--commit-messages-from",
            str(raiz / "_commits.txt"),
            "--pr-body-file",
            str(raiz / "_corpo.txt"),
        ],
        capture_output=True,
        text=True,
        check=False,
    )


SPEC = """---
status: canonical
last_verified: 2026-08-01
sources_of_truth:
  - v2/backend/apps/core/services/pagamento.py
  - v2/backend/apps/core/models/pagamento.py
---

# Pagamento

O defeito #1610 continua **aberto**: o calculo ignora desconto.
"""


def test_script_existe():
    assert SCRIPT.exists(), f"check_doc_impact.py nao encontrado em {SCRIPT}"


def test_baseline_limpo_passa(tmp_path):
    """PR que nao toca codigo declarado nem resolve issue citada."""
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(tmp_path, ["README.md"], commits="docs: ajusta readme")
    assert r.returncode == 0, f"baseline limpo reprovou:\n{r.stdout}\n{r.stderr}"


def test_issue_resolvida_com_doc_desatualizado_bloqueia(tmp_path):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix(pagamento): aplica desconto no calculo\n\nCloses #1610",
    )
    assert r.returncode != 0, f"issue resolvida nao bloqueou:\n{r.stdout}"
    assert "pagamento.spec.md" in r.stdout
    assert "1610" in r.stdout


def test_doc_alterado_no_mesmo_pr_satisfaz(tmp_path):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        [
            "v2/backend/apps/core/services/pagamento.py",
            "v2/docs/specs/backend/pagamento.spec.md",
        ],
        commits="fix(pagamento): aplica desconto\n\nCloses #1610",
    )
    assert r.returncode == 0, f"doc atualizado no PR deveria satisfazer:\n{r.stdout}"


def test_waiver_com_justificativa_satisfaz(tmp_path):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix(pagamento): aplica desconto\n\nCloses #1610",
        corpo_pr=(
            "doc-nao-afetada: v2/docs/specs/backend/pagamento.spec.md — "
            "o #1610 citado na spec e outro defeito, de nomenclatura"
        ),
    )
    assert r.returncode == 0, f"waiver justificado deveria satisfazer:\n{r.stdout}"


def test_waiver_sem_justificativa_nao_satisfaz(tmp_path):
    """Sem esta regra o waiver vira 'ok' e o gate morre por erosao."""
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix(pagamento): aplica desconto\n\nCloses #1610",
        corpo_pr="doc-nao-afetada: v2/docs/specs/backend/pagamento.spec.md",
    )
    assert r.returncode != 0, "waiver sem justificativa foi aceito"


def test_codigo_declarado_so_avisa(tmp_path):
    """Dispara em 60% dos commits: bloquear trava o repo."""
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/models/pagamento.py"],
        commits="refactor(pagamento): extrai helper",
    )
    assert r.returncode == 0, f"indice reverso deveria avisar, nao bloquear:\n{r.stdout}"
    assert "pagamento.spec.md" in r.stdout, "o aviso deveria nomear a spec"


def test_issue_sem_verbo_de_resolucao_so_avisa(tmp_path):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="refactor(pagamento): prepara terreno para #1610",
    )
    assert r.returncode == 0, f"mencao sem verbo deveria so avisar:\n{r.stdout}"


@pytest.mark.parametrize("verbo", ["Closes", "Fixes", "Resolves", "closes", "fix"])
def test_verbos_de_resolucao_reconhecidos(tmp_path, verbo):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits=f"fix(pagamento): x\n\n{verbo} #1610",
    )
    assert r.returncode != 0, f"verbo '{verbo}' nao foi reconhecido"


def test_archive_e_ignorado(tmp_path):
    """ADR-017 item 5: historico e imutavel e nao se corrige."""
    _monta(tmp_path, {"v2/docs/_archive/antigo.md": "O #1610 esta aberto.\n"})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix: x\n\nCloses #1610",
    )
    assert r.returncode == 0, f"_archive nao deveria ser apontado:\n{r.stdout}"


def test_waiver_dentro_de_comentario_html_nao_conta(tmp_path):
    """A razao de existir do waiver e ser revisavel. Escondido, nao e.

    Tambem impede que o texto-exemplo do pull_request_template.md — que vive
    dentro de <!-- --> — vire waiver automatico em todo PR.
    """
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix(pagamento): x\n\nCloses #1610",
        corpo_pr=(
            "<!-- doc-nao-afetada: v2/docs/specs/backend/pagamento.spec.md — "
            "justificativa escondida no comentario -->"
        ),
    )
    assert r.returncode != 0, "waiver dentro de comentario HTML foi aceito"


@pytest.mark.parametrize(
    "motivo",
    ["por que nao afeta", "...", "xxx", "<motivo>"],
)
def test_placeholder_nao_conta_como_justificativa(tmp_path, motivo):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix(pagamento): x\n\nCloses #1610",
        corpo_pr=f"doc-nao-afetada: v2/docs/specs/backend/pagamento.spec.md — {motivo}",
    )
    assert r.returncode != 0, f"placeholder '{motivo}' foi aceito como justificativa"


def test_doc_marcado_historical_nao_e_apontado(tmp_path):
    """ADR-017 item 5: historico nao se corrige — e vale fora de _archive.

    Caso real: v2/docs/audits/2026-07-17-system-module-audit.md mora em audits/,
    declara `status: historical` e abre com "Registro historico — nao e a fila de
    trabalho". A primeira versao deste gate o apontou; era falso positivo.
    """
    _monta(
        tmp_path,
        {"v2/docs/audits/antiga.md": "---\nstatus: historical\n---\nO #1610 esta aberto.\n"},
    )
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix: x\n\nCloses #1610",
    )
    assert r.returncode == 0, f"doc historical foi apontado:\n{r.stdout}"


def test_achado_citado_sem_ser_fix_nao_bloqueia(tmp_path):
    """Commits citam ID de achado como contexto, nao so ao resolver.

    Caso real: ac418a50 citava M17-09, M18-09, M19-10 e M22-06 sem resolver
    nenhum, e a primeira versao deste gate bloqueou.
    """
    _monta(
        tmp_path,
        {"v2/docs/specs/backend/x.spec.md": "---\nstatus: canonical\n---\nM17-09 segue aberto.\n"},
    )
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/x.py"],
        commits="feat(import): coordenador por CPF\n\n- guard herdado de M17-09",
    )
    assert r.returncode == 0, f"mencao de achado em commit de feat bloqueou:\n{r.stdout}"


def test_saida_explica_o_porque(tmp_path):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/pagamento.py"],
        commits="fix(pagamento): x\n\nCloses #1610",
    )
    saida = r.stdout + r.stderr
    assert "doc-nao-afetada" in saida, "a saida deve ensinar como declarar o waiver"


def test_id_de_achado_nao_e_rotulado_como_issue(tmp_path):
    """`#M26-03` nao existe. Achado tem ID proprio; issue tem numero.

    A saida deste gate e lida por gente e colada em PR. Rotular achado com `#`
    fabrica uma referencia que nao resolve em lugar nenhum.
    """
    _monta(
        tmp_path,
        {"v2/docs/specs/infra/deploy.spec.md": ("---\nstatus: canonical\n---\nM26-03 segue aberto.\n")},
    )
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/services/x.py"],
        commits="refactor(deploy): contexto de M26-03",
    )
    saida = r.stdout + r.stderr
    assert "M26-03" in saida, f"o aviso deveria citar o achado:\n{saida}"
    assert "#M26-03" not in saida, "achado foi rotulado como issue"


# ==========================================================================
# B.4 — sources_of_truth encolhendo
#
# O INCENTIVO PERVERSO que a Fase B criaria se ninguem olhasse: as 21 specs que
# declaram `sources_of_truth` estao 21/21 em drift, e as unicas verdes eram as
# que nao declaravam nada. A saida barata e apagar linhas da lista — o drift some
# sem que uma linha de doc fique correta.
#
# Estes casos usam repositorio git de verdade porque o detector le a versao
# anterior da spec com `git show <base>:<caminho>`. Simular isso testaria o mock.
# ==========================================================================

from apps.core.tests.repo_git import commita, cria_repo, escreve  # noqa: E402
from apps.core.tests.repo_git import spec as monta_spec  # noqa: E402

FONTES = [
    "v2/backend/apps/core/services/pagamento.py",
    "v2/backend/apps/core/models/pagamento.py",
]
SPEC_REL = "v2/docs/specs/backend/pagamento.spec.md"


def _repo_com_spec(tmp_path, fontes=None):
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    escreve(raiz, SPEC_REL, monta_spec(None, fontes or FONTES))
    base = commita(raiz, "chore: base")
    return raiz, base


def _run_range(raiz, base, corpo_pr=""):
    corpo = raiz / "_corpo.txt"
    corpo.write_text(corpo_pr, encoding="utf-8")
    return subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--repo-root",
            str(raiz),
            "--range",
            f"{base}...HEAD",
            "--pr-body-file",
            str(corpo),
        ],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
    )


def test_sot_encolhendo_reprova(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES[:1]))
    commita(raiz, "docs(pagamento): enxuga spec")

    r = _run_range(raiz, base)
    assert r.returncode != 0, f"lista encolhida passou sem justificativa:\n{r.stdout}"
    assert "pagamento.spec.md" in r.stdout
    assert "models/pagamento.py" in r.stdout, "a saida deve nomear o item que sumiu"


def test_sot_encolhendo_com_waiver_passa(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES[:1]))
    commita(raiz, "docs(pagamento): enxuga spec")

    # Sem o waiver tem que bloquear. Sem esta linha o teste passa mesmo com o
    # detector desligado, e ai nao prova que o waiver faz alguma coisa.
    assert _run_range(raiz, base).returncode != 0, "o cenario nem estava bloqueando"

    r = _run_range(
        raiz,
        base,
        f"doc-nao-afetada: {SPEC_REL} — models/pagamento.py foi movido para "
        "apps/financeiro no #1900 e a spec de la passou a declara-lo",
    )
    assert r.returncode == 0, f"waiver justificado deveria satisfazer:\n{r.stdout}"


def test_cabecalho_quebrado_no_pr_reprova_nomeando_a_spec(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, "---\nstatus: [quebrado\n---\n\n# Pagamento\n")
    commita(raiz, "docs(pagamento): cabecalho quebrado")

    r = _run_range(raiz, base)
    assert r.returncode != 0, f"cabecalho quebrado passou:\n{r.stdout}"
    assert "pagamento.spec.md" in r.stdout + r.stderr, "a saida deve nomear a spec quebrada"


def test_pr_que_conserta_cabecalho_quebrado_da_base_passa(tmp_path):
    """A versao da base so serve de comparacao: se ela nao le, o PR que a conserta nao pode travar."""
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    escreve(raiz, SPEC_REL, "---\nstatus: [quebrado\n---\n\n# Pagamento\n")
    base = commita(raiz, "chore: base quebrada")
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES))
    commita(raiz, "docs(pagamento): conserta cabecalho")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"consertar o cabecalho reprovou:\n{r.stdout}\n{r.stderr}"


def test_consertar_cabecalho_da_base_nao_esconde_a_spec_de_graca(tmp_path):
    """Base ilegivel nao vira 'sem status': rebaixar para historical no mesmo PR exige justificativa."""
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    escreve(raiz, SPEC_REL, "---\nstatus: canonical\nstatus: canonical\n---\n\n# Pagamento\n")
    base = commita(raiz, "chore: base com chave repetida")
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES, status="historical"))
    commita(raiz, "docs(pagamento): conserta e rebaixa")

    r = _run_range(raiz, base)
    assert r.returncode != 0, f"rebaixamento com base ilegivel passou sem justificativa:\n{r.stdout}"


def test_sot_crescendo_nao_reprova(tmp_path):
    """Declarar mais fontes e o comportamento que se quer premiar."""
    raiz, base = _repo_com_spec(tmp_path, fontes=FONTES[:1])
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES))
    commita(raiz, "docs(pagamento): declara mais fontes")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"crescer a lista reprovou:\n{r.stdout}"


def test_sot_reordenado_nao_reprova(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, monta_spec(None, list(reversed(FONTES))))
    commita(raiz, "docs(pagamento): reordena")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"reordenar reprovou; a comparacao e de conjunto:\n{r.stdout}"


def test_spec_nova_no_pr_nao_reprova(tmp_path):
    """Nao ha versao anterior da qual encolher."""
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    base = commita(raiz, "chore: base")
    escreve(raiz, "v2/docs/specs/backend/nova.spec.md", monta_spec(None, FONTES))
    commita(raiz, "docs: spec nova")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"spec nova reprovou:\n{r.stdout}"


def test_spec_intocada_nao_e_avaliada_por_encolhimento(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, FONTES[0], "x = 2\n")
    commita(raiz, "refactor(pagamento): mexe no codigo")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"spec nao tocada foi avaliada por encolhimento:\n{r.stdout}"


# ==========================================================================
# E.2 — auditar o uso do contorno
#
# O waiver e necessario (sem saida de escape o gate vira imposto e e contornado)
# E e o ponto de erosao. A contagem por PR entra no job summary porque, se subir
# de forma sustentada, quem esta errado e o GATE, nao a pessoa. Metrica sem lugar
# onde alguem olhe e decoracao — foi assim que o aviso de 180 dias morreu.
# ==========================================================================


def test_summary_conta_waivers_deste_pr(tmp_path):
    destino = tmp_path / "summary.md"
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--repo-root",
            str(tmp_path),
            "--changed-files-from",
            str(tmp_path / "_a.txt"),
            "--commit-messages-from",
            str(tmp_path / "_c.txt"),
            "--pr-body-file",
            str(tmp_path / "_b.txt"),
            "--summary-file",
            str(destino),
        ],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
        env=_env_com_arquivos(
            tmp_path,
            ["v2/backend/apps/core/services/pagamento.py"],
            "fix(pagamento): x\n\nCloses #1610",
            "doc-nao-afetada: v2/docs/specs/backend/pagamento.spec.md — "
            "o #1610 citado na spec e outro defeito, de nomenclatura",
        ),
    )
    assert r.returncode == 0, r.stdout
    md = destino.read_text(encoding="utf-8")
    assert "waiver" in md.lower(), f"o summary deveria contar o uso do contorno:\n{md}"
    assert "pagamento.spec.md" in md, "e nomear qual doc foi dispensado"


def _env_com_arquivos(raiz, alterados, commits, corpo):
    import os

    (raiz / "_a.txt").write_text("\n".join(alterados), encoding="utf-8")
    (raiz / "_c.txt").write_text(commits, encoding="utf-8")
    (raiz / "_b.txt").write_text(corpo, encoding="utf-8")
    return dict(os.environ)


def test_summary_sem_waiver_nao_inventa_secao(tmp_path):
    """Aviso sem ação é ruído, e ruído treina a ignorar o gate."""
    destino = tmp_path / "summary.md"
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--repo-root",
            str(tmp_path),
            "--changed-files-from",
            str(tmp_path / "_a.txt"),
            "--commit-messages-from",
            str(tmp_path / "_c.txt"),
            "--pr-body-file",
            str(tmp_path / "_b.txt"),
            "--summary-file",
            str(destino),
        ],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
        env=_env_com_arquivos(tmp_path, ["README.md"], "docs: nada", ""),
    )
    assert r.returncode == 0, r.stdout
    md = destino.read_text(encoding="utf-8") if destino.exists() else ""
    assert "waiver" not in md.lower(), f"sem waiver nao deveria haver secao:\n{md}"


# ==========================================================================
# C.3 — CHECKBOX VERIFICADO POR MAQUINA
#
# O `pull_request_template.md` tinha 13 checkboxes e a palavra «doc» nao
# aparecia uma vez. O unico checkbox verificado por maquina neste repositorio tem
# 100% de adesao em 25 de 25 PRs — com o gate fora do ruleset. Formato, nao
# bloqueio, e o que faz um gate pegar aqui.
#
# ONDE ELE ENCAIXA: o detector 2 AVISA em ~60% dos PRs, e aviso sem acao
# associada e exatamente como o limiar de 180 dias virou decoracao. O checkbox e
# a acao — custa um clique, e converte o aviso em decisao registrada.
#
# Por isso a exigencia e CONDICIONAL: so vale quando o detector 2 aponta algo.
# Exigir em todo PR seria pedir que se marque «revisei a spec» em PR que nao toca
# spec nenhuma — atrito sem informacao, que treina a marcar sem ler.
# ==========================================================================

CHECK_SPEC = "- [x] Se o PR toca arquivo listado em `sources_of_truth` de uma spec, a spec foi"


def test_aviso_sem_checkbox_NAO_bloqueia(tmp_path):
    """A primeira versao disto BLOQUEAVA, e os testes antigos pegaram o erro.

    Exigir o checkbox sempre que o detector 2 avisa converte o detector de AVISO
    em BLOQUEIO em ~60% dos PRs — exatamente o que a analise do plano rejeitou.
    Um checkbox verificado nao pode contrabandear a calibragem que o detector
    abaixo dele recusou. Vira nudge no job summary.
    """
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/models/pagamento.py"],
        commits="refactor(pagamento): extrai helper",
        corpo_pr="- [ ] Se o PR toca arquivo listado em `sources_of_truth` de uma spec, a spec foi",
    )
    assert r.returncode == 0, f"checkbox nao pode virar bloqueio disfarcado:\n{r.stdout}"
    assert "pagamento.spec.md" in r.stdout, "o aviso do detector 2 continua saindo"


def test_aviso_do_detector_2_com_checkbox_passa(tmp_path):
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/models/pagamento.py"],
        commits="refactor(pagamento): extrai helper",
        corpo_pr=CHECK_SPEC,
    )
    assert r.returncode == 0, f"checkbox marcado deveria satisfazer:\n{r.stdout}"


def test_sem_aviso_o_checkbox_nao_e_exigido(tmp_path):
    """Exigir em PR que nao toca spec e atrito sem informacao — treina a marcar sem ler."""
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(tmp_path, ["README.md"], commits="docs: ajusta readme", corpo_pr="")
    assert r.returncode == 0, f"PR sem aviso nao deveria exigir checkbox:\n{r.stdout}"


def test_checkbox_dentro_de_comentario_html_nao_conta(tmp_path):
    """Mesma disciplina do waiver: escondido nao e revisavel."""
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        ["v2/backend/apps/core/models/pagamento.py"],
        commits="refactor(pagamento): extrai helper",
        corpo_pr=f"<!-- {CHECK_SPEC} -->",
    )
    assert r.returncode == 0, "nao bloqueia — o checkbox e nudge, nao portao"


def test_spec_atualizada_no_mesmo_pr_dispensa_o_checkbox(tmp_path):
    """Quem ja atualizou a spec nao precisa declarar que a revisou."""
    _monta(tmp_path, {"v2/docs/specs/backend/pagamento.spec.md": SPEC})
    r = _run(
        tmp_path,
        [
            "v2/backend/apps/core/models/pagamento.py",
            "v2/docs/specs/backend/pagamento.spec.md",
        ],
        commits="refactor(pagamento): extrai helper",
        corpo_pr="",
    )
    assert r.returncode == 0, f"spec tocada no PR deveria dispensar o checkbox:\n{r.stdout}"


# ==========================================================================
# DETECTOR 4 — REBAIXAMENTO DE STATUS (evasao, nao drift)
#
# O MESMO INCENTIVO PERVERSO DA B.4, num campo que ela nao cobria. Tres gates
# pulam um doc quando o `status` esta em {historical, stale, superseded,
# deprecated}: doc_drift_report, check_issue_drift e o detector 1. Trocar UMA
# palavra faz a spec sumir dos tres.
#
# Medido em 2026-08-26 com rbac.spec.md: o achado do check_issue_drift some
# (54 -> 53), o doc_drift_report para de ve-la, e o ratchet responde OK e ainda
# SUGERE APERTAR O PISO. Evasao total, lida como progresso — pior que encolher
# `sources_of_truth`, porque la a contagem ficava igual e aqui ela melhora.
#
# CALIBRAGEM: BLOQUEIA sobre baseline limpo. Zero rebaixamentos nos ultimos 60
# commits da main, entao sem allowlist. Rebaixar pode ser legitimo — exige
# justificativa, nao proibicao.
# ==========================================================================


def _spec_status(status: str) -> str:
    return monta_spec(None, FONTES).replace("status: canonical", f"status: {status}", 1)


def test_rebaixar_status_para_historical_bloqueia(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, _spec_status("historical"))
    commita(raiz, "docs(pagamento): marca spec como historica")

    r = _run_range(raiz, base)
    assert r.returncode != 0, f"rebaixamento de status passou:\n{r.stdout}"
    assert "pagamento.spec.md" in r.stdout
    assert "canonical" in r.stdout and "historical" in r.stdout, f"a saida deve mostrar o antes e o depois:\n{r.stdout}"


@pytest.mark.parametrize("destino", ["stale", "superseded", "deprecated"])
def test_todos_os_status_que_escondem_bloqueiam(tmp_path, destino):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, _spec_status(destino))
    commita(raiz, f"docs: marca como {destino}")

    r = _run_range(raiz, base)
    assert r.returncode != 0, f"rebaixamento para {destino} passou:\n{r.stdout}"


def test_rebaixamento_com_waiver_passa(tmp_path):
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, _spec_status("historical"))
    commita(raiz, "docs(pagamento): marca spec como historica")

    assert _run_range(raiz, base).returncode != 0, "o cenario nem estava bloqueando"

    r = _run_range(
        raiz,
        base,
        f"doc-nao-afetada: {SPEC_REL} — o modulo de pagamento foi removido no "
        "#1900 e a spec vira registro historico, nao contrato vigente",
    )
    assert r.returncode == 0, f"waiver justificado deveria satisfazer:\n{r.stdout}"


def test_promover_status_nao_bloqueia(tmp_path):
    """historical -> canonical e o movimento que se quer premiar."""
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    escreve(raiz, SPEC_REL, _spec_status("historical"))
    base = commita(raiz, "chore: base historica")
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES))
    commita(raiz, "docs(pagamento): spec volta a ser canonica")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"promocao de status reprovou:\n{r.stdout}"


def test_spec_que_ja_nasce_historica_nao_bloqueia(tmp_path):
    """Nao ha rebaixamento: nao existia versao anterior."""
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    base = commita(raiz, "chore: base")
    escreve(raiz, "v2/docs/specs/backend/nova.spec.md", _spec_status("historical"))
    commita(raiz, "docs: registro historico novo")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"doc que nasce historico reprovou:\n{r.stdout}"


def test_troca_entre_status_vivos_nao_bloqueia(tmp_path):
    """canonical -> draft continua visivel aos gates; nao e evasao."""
    raiz, base = _repo_com_spec(tmp_path)
    escreve(raiz, SPEC_REL, _spec_status("draft"))
    commita(raiz, "docs(pagamento): rebaixa para draft enquanto revisa")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"troca entre status vivos reprovou:\n{r.stdout}"


def test_editar_doc_ja_historico_nao_bloqueia(tmp_path):
    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    escreve(raiz, SPEC_REL, _spec_status("historical"))
    base = commita(raiz, "chore: base")
    escreve(raiz, SPEC_REL, _spec_status("historical").replace("Conteudo.", "Outro texto."))
    commita(raiz, "docs: edita doc historico")

    r = _run_range(raiz, base)
    assert r.returncode == 0, f"editar doc ja historico reprovou:\n{r.stdout}"


def test_acento_no_doc_nao_cega_os_detectores(tmp_path):
    """`_git` sem `encoding` devolvia None no Windows e o detector calava.

    O `git show` de um doc com acento estourava UnicodeDecodeError na thread
    leitora; `r.stdout` virava None, e como todo chamador faz `if not antes`, o
    detector desligava EM SILENCIO com o gate reportando OK. O detector 3 (B.4)
    esteve cego assim desde que subiu — o CI (Linux/UTF-8) o exercitava, a
    maquina de quem escreve, nao.
    """
    raiz, base = _repo_com_spec(tmp_path)
    com_acento = _spec_status("historical").replace("Conteudo.", "Conteúdo com acentuação, çedilha e travessão —.")
    escreve(raiz, SPEC_REL, com_acento)
    commita(raiz, "docs: rebaixa spec com acento")

    r = _run_range(raiz, base)
    assert r.returncode != 0, f"acento no doc cegou o detector:\n{r.stdout}\n{r.stderr}"


# ==========================================================================
# `--range A...B` (#2064, parte 2): no `git log`, `A...B` e a diferenca
# simetrica, nao "a partir do merge-base". Commit que entrou na main depois do
# branch contava como se fosse do PR (13 avisos falsos no #1656), e um "Closes #N"
# dele podia ate bloquear. A base do B.4 tambem era a ponta da main, nao o
# merge-base que o comentario prometia.
# ==========================================================================


def _run_intervalo(raiz, intervalo, corpo_pr=""):
    corpo = raiz / "_corpo.txt"
    corpo.write_text(corpo_pr, encoding="utf-8")
    return subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--repo-root",
            str(raiz),
            "--range",
            intervalo,
            "--pr-body-file",
            str(corpo),
        ],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
    )


def test_closes_de_commit_da_main_depois_do_branch_nao_conta(tmp_path):
    from apps.core.tests.repo_git import git

    raiz = cria_repo(tmp_path)
    escreve(raiz, SPEC_REL, SPEC)
    commita(raiz, "chore: base")
    git(raiz, "checkout", "-q", "-b", "pr")
    escreve(raiz, "README.md", "leia-me\n")
    commita(raiz, "docs: readme")
    git(raiz, "checkout", "-q", "main")
    escreve(raiz, "v2/backend/apps/core/services/pagamento.py", "x = 2\n")
    commita(raiz, "fix(pagamento): aplica desconto\n\nCloses #1610")
    git(raiz, "checkout", "-q", "pr")  # na CI, a pasta de trabalho e o PR

    r = _run_intervalo(raiz, "main...pr")
    assert r.returncode == 0, f"commit da main (Closes #1610) contou como do PR:\n{r.stdout}"
    assert "1610" not in r.stdout, f"o PR respondeu por issue fechada na main:\n{r.stdout}"


def test_b4_compara_com_o_merge_base_e_nao_com_a_ponta_da_main(tmp_path):
    from apps.core.tests.repo_git import git

    raiz = cria_repo(tmp_path)
    for f in FONTES:
        escreve(raiz, f, "x = 1\n")
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES[:1]))
    commita(raiz, "chore: base")
    git(raiz, "checkout", "-q", "-b", "pr")
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES[:1], corpo="Texto revisto."))
    commita(raiz, "docs(pagamento): revisa o texto")
    git(raiz, "checkout", "-q", "main")
    escreve(raiz, SPEC_REL, monta_spec(None, FONTES))
    commita(raiz, "docs(pagamento): declara o model")
    git(raiz, "checkout", "-q", "pr")  # na CI, a pasta de trabalho e o PR

    r = _run_intervalo(raiz, "main...pr")
    assert r.returncode == 0, f"lista que o PR nao encolheu reprovou:\n{r.stdout}"
