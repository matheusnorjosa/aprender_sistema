"""
Self-verification do gate que confere quais gates sao gates (Fase E.3 do plano).

O PROBLEMA. Dezenove jobs carregam `[required]` no proprio nome; o ruleset da
`main` exige dez. Nove estao rotulados como obrigatorios sem serem — entre eles
`backend rbac-lint`, `backend typecheck (pyright)`, `backend tests (runner)` e
`docker parity (backend)`. Quem le o nome no PR conclui que aquilo trava o merge.
Nao trava. E um rotulo que informa errado sobre a propria protecao do repo.

DUAS DIVERGENCIAS, CALIBRAGEM OPOSTA — e a diferenca e quem consegue consertar:

1. **Exigido pelo ruleset, mas nenhum job produz.** BLOQUEIA.
   Um context exigido que ninguem emite deixa o PR «Expected» para sempre e
   trava merge — foi o trap que `pr-guardrails.yml` documenta em comentario. E
   preciso, e raro (hoje: zero), e conserta-se DENTRO do PR: alguem renomeou um
   job. Bloquear sobre baseline limpo e barato.

2. **Declara `[required]` no nome, mas o ruleset nao exige.** AVISA.
   Corrigir isso e acao de admin no ruleset, nao mudanca de codigo. Bloquear um
   PR por algo que o autor nao pode consertar e a receita para o gate ser
   desligado. Vai para o job summary, que e onde a pessoa ja olha (E.1).

NAO PODER MEDIR NAO E APROVAR. Se a API nao responde, o script avisa alto e sai
0 — fazer o CI depender da disponibilidade da API do GitHub seria pior. Mas um
conjunto exigido VAZIO nao e tratado como «nada exigido»: e tratado como falha
de leitura, porque a diferenca entre «medi e nao ha» e «nao consegui medir» e
exatamente o que este plano existe para nao confundir.

Verifica que:
1. Baseline limpo passa.
2. Context exigido sem job correspondente BLOQUEIA e nomeia o context.
3. Job que declara [required] sem o ruleset exigir apenas AVISA.
4. Nome de job com matriz/expressao nao vira fantasma.
5. Conjunto exigido vazio e lido como falha de medida, nao como aprovacao.
6. Sem acesso a API, avisa e sai 0.
7. Workflow ilegivel nao derruba o gate.
8. A saida nomeia o arquivo do workflow, para dar onde agir.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportMissingTypeStubs=false

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys

BACKEND_ROOT = pathlib.Path(__file__).resolve().parents[3]
SCRIPT = BACKEND_ROOT / "scripts" / "check_required_checks.py"


def _monta(raiz: pathlib.Path, workflows: dict[str, str]) -> None:
    d = raiz / ".github" / "workflows"
    d.mkdir(parents=True, exist_ok=True)
    for nome, conteudo in workflows.items():
        (d / nome).write_text(conteudo, encoding="utf-8")


def _run(raiz: pathlib.Path, exigidos: list[str] | None):
    args = [sys.executable, str(SCRIPT), "--repo-root", str(raiz)]
    if exigidos is not None:
        f = raiz / "_exigidos.json"
        f.write_text(json.dumps(exigidos), encoding="utf-8")
        args += ["--enforced-from", str(f)]
    return subprocess.run(args, capture_output=True, text=True, check=False, encoding="utf-8")


WF = """\
name: CI
on: [pull_request]
jobs:
  lint:
    name: "[required] lint"
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
  info:
    name: "[info] telemetria"
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
"""


def test_baseline_limpo_passa(tmp_path):
    """Sem isto o gate nasce vermelho e alguem o desliga."""
    _monta(tmp_path, {"ci.yml": WF})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 0, f"baseline limpo reprovou:\n{r.stdout}\n{r.stderr}"


def test_context_exigido_sem_job_bloqueia(tmp_path):
    """Trava merge para sempre: o PR fica «Expected» e ninguem emite o status."""
    _monta(tmp_path, {"ci.yml": WF})
    r = _run(tmp_path, ["[required] lint", "[required] job-que-foi-renomeado"])
    assert r.returncode != 0, f"context fantasma passou:\n{r.stdout}"
    assert "job-que-foi-renomeado" in r.stdout


def test_rotulo_falso_apenas_avisa(tmp_path):
    """Corrigir e acao de admin no ruleset — o autor do PR nao consegue."""
    _monta(tmp_path, {"ci.yml": WF})
    r = _run(tmp_path, ["[info] telemetria"])
    assert r.returncode == 0, f"rotulo falso deveria avisar, nao bloquear:\n{r.stdout}"
    assert "[required] lint" in r.stdout, "o aviso deveria nomear o job mal rotulado"


def test_saida_nomeia_o_arquivo_do_workflow(tmp_path):
    _monta(tmp_path, {"ci.yml": WF})
    r = _run(tmp_path, ["[info] telemetria"])
    assert "ci.yml" in r.stdout, f"sem o arquivo, nao ha onde agir:\n{r.stdout}"


def test_job_sem_name_usa_o_id(tmp_path):
    """O GitHub usa o id do job como context quando `name:` esta ausente."""
    _monta(
        tmp_path,
        {
            "x.yml": "name: X\non: [pull_request]\njobs:\n  meu-job:\n"
            "    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n"
        },
    )
    r = _run(tmp_path, ["meu-job"])
    assert r.returncode == 0, f"job sem name deveria casar pelo id:\n{r.stdout}"


def test_conjunto_exigido_vazio_e_falha_de_medida(tmp_path):
    """«Medi e nao ha» != «nao consegui medir» — a confusao que este plano combate.

    Um ruleset que devolve zero contexts quase sempre significa leitura falhada
    (token sem escopo, repo errado). Tratar como «nada exigido» faria o gate
    aprovar em silencio justamente quando esta cego.
    """
    _monta(tmp_path, {"ci.yml": WF})
    r = _run(tmp_path, [])
    saida = (r.stdout + r.stderr).lower()
    assert (
        "nao consegui" in saida or "vazio" in saida or "falha de medida" in saida
    ), f"conjunto vazio foi lido como aprovacao:\n{r.stdout}\n{r.stderr}"


def test_conjunto_exigido_vazio_reprova_com_falhar_sem_leitura(tmp_path):
    """Na CI, zero contexts exigidos e o gate cego: tem de reprovar, como o ruleset ilegivel."""
    _monta(tmp_path, {"ci.yml": WF})
    f = tmp_path / "_exigidos.json"
    f.write_text("[]", encoding="utf-8")
    r = subprocess.run(
        [sys.executable, str(SCRIPT), "--repo-root", str(tmp_path), "--enforced-from", str(f), "--falhar-sem-leitura"],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
    )
    assert r.returncode == 1, f"conjunto vazio passou na CI:\n{r.stdout}\n{r.stderr}"
    assert "zero contexts exigidos" in r.stderr


def test_sem_acesso_a_api_avisa_e_sai_zero(tmp_path):
    """Fora da CI, sem a API do GitHub, so avisa."""
    _monta(tmp_path, {"ci.yml": WF})
    # PATH vazio: sem `gh`. Sem isto o teste lia o ruleset real quando o gh estava logado e caia.
    r = subprocess.run(
        [sys.executable, str(SCRIPT), "--repo-root", str(tmp_path)],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
        env={**os.environ, "PATH": ""},
    )
    assert r.returncode == 0, f"falta de API derrubou o build:\n{r.stdout}\n{r.stderr}"
    assert "AVISO" in (r.stdout + r.stderr), "o skip precisa ser barulhento"


def test_falhar_sem_leitura_reprova_quando_nao_le_o_ruleset(tmp_path):
    """Na CI (`--falhar-sem-leitura`), nao ler o ruleset reprova: passar calado
    esconderia o defeito que este gate vigia (ex.: token sem permissao no privado)."""
    _monta(tmp_path, {"ci.yml": WF})
    # PATH vazio: sem `gh`, a leitura do ruleset falha em qualquer maquina.
    r = subprocess.run(
        [sys.executable, str(SCRIPT), "--repo-root", str(tmp_path), "--falhar-sem-leitura"],
        capture_output=True,
        text=True,
        check=False,
        encoding="utf-8",
        env={**os.environ, "PATH": ""},
    )
    assert r.returncode == 1, f"sem leitura do ruleset, o gate passou: {r.stdout} | {r.stderr}"
    assert "--falhar-sem-leitura" in r.stderr


def test_workflow_ilegivel_nao_derruba(tmp_path):
    _monta(tmp_path, {"ci.yml": WF, "quebrado.yml": "isto: [nao\n  fecha\n"})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 0, f"YAML quebrado derrubou o gate:\n{r.stdout}\n{r.stderr}"
    assert "quebrado.yml" in r.stdout, "o arquivo ilegivel deveria ser reportado"


# FER-56 (13/11/2026): o nome literal do job nao e o context que o GitHub publica em tres casos.
# Um nome exigido que cai num deles da "OK" aqui e deixa todo PR "Expected" para sempre.

WF_MATRIX = """\
name: CI
on: [pull_request]
jobs:
  unit:
    name: "[required] unit"
    strategy:
      matrix:
        shard: [1, 2]
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
"""

WF_USES = """\
name: CI
on: [pull_request]
jobs:
  tests:
    name: "[required] tests"
    uses: ./.github/workflows/reutilizavel.yml
"""

WF_PATHS = """\
name: CI
on:
  pull_request:
    paths: ["v2/frontend/**"]
jobs:
  lint:
    name: "[required] lint"
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
"""


def test_nome_exigido_em_job_com_matrix_bloqueia(tmp_path):
    """Com matrix, o GitHub publica `nome (valor)`; o nome puro nunca chega."""
    _monta(tmp_path, {"ci.yml": WF_MATRIX})
    r = _run(tmp_path, ["[required] unit"])
    assert r.returncode == 1, f"nome exigido em job com matrix passou:\n{r.stdout}"
    assert "existe em ci.yml (matrix:" in r.stdout, r.stdout


def test_nome_exigido_em_job_com_uses_bloqueia(tmp_path):
    """Workflow reutilizavel publica `caller / callee`; o nome do caller sozinho nunca chega."""
    _monta(tmp_path, {"ci.yml": WF_USES})
    r = _run(tmp_path, ["[required] tests"])
    assert r.returncode == 1, f"nome exigido em job com uses passou:\n{r.stdout}"
    assert "existe em ci.yml (uses:" in r.stdout, r.stdout


def test_nome_exigido_em_workflow_com_paths_bloqueia(tmp_path):
    """Workflow pulado por `paths` deixa o check pendente: o PR que nao toca o caminho trava."""
    _monta(tmp_path, {"ci.yml": WF_PATHS})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 1, f"nome exigido em workflow com paths passou:\n{r.stdout}"
    assert "existe em ci.yml (paths no pull_request:" in r.stdout, r.stdout


def test_matrix_uses_e_paths_fora_do_exigido_nao_bloqueiam(tmp_path):
    """Partes com matrix e workflows filtrados que o ruleset nao exige sao o caso normal (agregador)."""
    _monta(tmp_path, {"ci.yml": WF, "m.yml": WF_MATRIX, "u.yml": WF_USES, "p.yml": WF_PATHS.replace("lint", "outro")})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 0, f"job fora do exigido bloqueou:\n{r.stdout}"


def test_paths_so_no_push_nao_bloqueia(tmp_path):
    """O filtro que trava o check exigido e o do pull_request; o do push nao afeta o PR."""
    wf = WF.replace("on: [pull_request]", 'on:\n  pull_request:\n  push:\n    paths: ["v2/**"]')
    _monta(tmp_path, {"ci.yml": wf})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 0, f"paths so no push bloqueou:\n{r.stdout}"


def test_nome_exigido_em_workflow_com_paths_ignore_bloqueia(tmp_path):
    _monta(tmp_path, {"ci.yml": WF_PATHS.replace("paths:", "paths-ignore:")})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 1, f"nome exigido em workflow com paths-ignore passou:\n{r.stdout}"
    assert "existe em ci.yml (paths no pull_request:" in r.stdout, r.stdout


def test_on_entre_aspas_com_paths_bloqueia(tmp_path):
    """`"on":` entre aspas chega como a string 'on'; sem aspas, o PyYAML le o booleano True."""
    _monta(tmp_path, {"ci.yml": WF_PATHS.replace("\non:", '\n"on":')})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 1, f"on entre aspas escapou:\n{r.stdout}"


def test_nome_exigido_em_workflow_chamado_bloqueia(tmp_path):
    """O job de um workflow `workflow_call` publica `caller / callee`, nunca o nome puro."""
    reuse = WF.replace("on: [pull_request]", "on: workflow_call").replace("[required] lint", "[required] tests")
    _monta(tmp_path, {"ci.yml": WF_USES, "reutilizavel.yml": reuse})
    r = _run(tmp_path, ["[required] tests"])
    assert r.returncode == 1, f"job de workflow_call deu OK:\n{r.stdout}"
    assert "existe em reutilizavel.yml (sem gatilho pull_request:" in r.stdout, r.stdout


def test_nome_exigido_em_workflow_so_de_push_bloqueia(tmp_path):
    """Workflow que so roda no push da main nao publica nada no commit do PR."""
    _monta(tmp_path, {"ci.yml": WF.replace("on: [pull_request]", "on:\n  push:\n    branches: [main]")})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 1, f"job so de push deu OK:\n{r.stdout}"
    assert "existe em ci.yml (sem gatilho pull_request:" in r.stdout, r.stdout


def test_workflow_com_push_e_pull_request_nao_bloqueia(tmp_path):
    _monta(tmp_path, {"ci.yml": WF.replace("on: [pull_request]", "on: [push, pull_request]")})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 0, f"push + pull_request bloqueou:\n{r.stdout}"


def test_rotulo_falso_em_job_com_matrix_avisa(tmp_path):
    """O aviso de rotulo [required] falso tambem cobre as partes com matrix, sem bloquear."""
    _monta(tmp_path, {"ci.yml": WF, "m.yml": WF_MATRIX})
    r = _run(tmp_path, ["[required] lint"])
    assert r.returncode == 0, r.stdout
    aviso = r.stdout.split("AVISO", 1)[1] if "AVISO" in r.stdout else ""
    assert "[required] unit" in aviso, f"a parte com matrix sumiu do aviso:\n{r.stdout}"
