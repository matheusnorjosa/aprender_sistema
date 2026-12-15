#!/usr/bin/env python3
"""Regression harness for .claude/hooks.

Run:  py -3 .claude/hooks/test_hooks.py

Pipes representative JSON (clean UTF-8, as Claude Code delivers it) to each hook
and asserts exit code and/or output substring. Exits 1 if any case fails. This is
the piece whose absence let two hooks silently die (env-var stdin + exit-1 block).
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HOOKS = Path(__file__).resolve().parent
PY = sys.executable

results: list[tuple[str, bool, str]] = []
skipped: list[str] = []


def _run(cmd: list[str], payload: dict) -> tuple[int, str]:
    proc = subprocess.run(
        cmd,
        input=json.dumps(payload).encode("utf-8"),
        capture_output=True,
    )
    return proc.returncode, (proc.stdout + proc.stderr).decode("utf-8", "replace")


def run_py(hook: str, payload: dict) -> tuple[int, str]:
    return _run([PY, str(HOOKS / hook)], payload)


# `powershell` e o nome do binario so no Windows. O ubuntu-latest do GitHub tem
# PowerShell Core como `pwsh`, entao os 4 casos .ps1 rodam la tambem: medido,
# 51/51 no runner (41 desde o FER-74). O fallback serve para runner sem nenhum dos dois — ai eles sao
# pulados COM AVISO, e o piso MINIMO no fim do arquivo impede que a ausencia
# passe por aprovacao. Chamar `powershell` direto foi o que quebrou o CI do #1853.
POWERSHELL = shutil.which("powershell") or shutil.which("pwsh")


def run_ps(hook: str, payload: dict) -> tuple[int, str]:
    assert POWERSHELL, "run_ps sem PowerShell: o bloco .ps1 deveria ter sido pulado"
    return _run([POWERSHELL, "-ExecutionPolicy", "Bypass", "-File", str(HOOKS / hook)], payload)


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, ok, detail))


def bash(command: str) -> dict:
    return {"tool_name": "Bash", "tool_input": {"command": command}}


def edit(file_path: str, new_string: str) -> dict:
    return {"tool_name": "Edit", "tool_input": {"file_path": file_path, "new_string": new_string}}


def write(file_path: str, content: str) -> dict:
    return {"tool_name": "Write", "tool_input": {"file_path": file_path, "content": content}}


# --------------------------------------------------------------------------
# guardrails.py -- exit-code based (2 = block, 0 = allow)
# --------------------------------------------------------------------------
GUARDRAILS_CASES = [
    ("G1 push main", bash("git push origin main"), 2),
    ("G1 push main-v1 (CP-05)", bash("git push origin main-v1"), 0),
    # False-positive regression: feature push chained with a PR whose --base is main.
    ("G1 push feature + gh pr --base main", bash("git push -u origin fix/x && gh pr create --base main"), 0),
    ("G1 gh pr --base main only (no push)", bash("gh pr create --base main --title x"), 0),
    ("G1 push feature then checkout main", bash("git push origin feat/y && git checkout main"), 0),
    ("G1 push main piped", bash("git push origin main | cat"), 2),
    ("G2 docker daemon pelado", bash("systemctl restart docker"), 2),
    ("G2 docker+kesl seq", bash("systemctl restart kesl && sleep 10 && systemctl restart docker"), 0),
    ("G2 compose restart", bash("docker compose restart web"), 0),
    ("G3 git add .env", bash("git add .env"), 2),
    ("G3 git add .env.example", bash("git add .env.example"), 0),
    ("G3 git add .env.production", bash("git add v2/.env.production"), 0),
    ("G3 git add sa.json", bash("git add secrets/sa.json"), 2),
    ("G4 co-author trailer", bash('git commit -m x --trailer "Co-Authored-By: Claude <noreply@anthropic.com>"'), 2),
    ("G4 gh pr generated-with", bash('gh pr create --body "Generated with Claude Code"'), 2),
    ("normal commit", bash('git commit -m "feat(backend): x"'), 0),
    ("git status", bash("git status"), 0),
    ("G5 vite manualChunks", write("v2/frontend/vite.config.ts", "manualChunks: {}"), 2),
    ("G5 vite clean", write("v2/frontend/vite.config.ts", "export default {}"), 0),
    ("G5 MultiEdit manualChunks", {"tool_name": "MultiEdit", "tool_input": {"file_path": "v2/frontend/vite.config.ts", "edits": [{"new_string": "manualChunks: ()=>{}"}]}}, 2),
    ("edit models/solicitacao.py normal", edit("apps/core/models/solicitacao.py", "x"), 0),
]
for name, payload, expected in GUARDRAILS_CASES:
    rc, _ = run_py("guardrails.py", payload)
    check(f"guardrails: {name}", rc == expected, f"exit={rc} exp={expected}")


# --------------------------------------------------------------------------
# intent-detector.py
# --------------------------------------------------------------------------
INTENT_CASES = [
    ("PR intent", {"prompt": "preciso abrir pr disso"}, "Pre-PR", True),
    ("deploy intent", {"prompt": "vamos fazer deploy em producao"}, "Deploy", True),
    ("security intent", {"prompt": "tem um xss aqui"}, "Security", True),
    ("noise", {"prompt": "oi tudo bem"}, "auto-detected", False),
]
for name, payload, sub, want in INTENT_CASES:
    _, out = run_py("intent-detector.py", payload)
    check(f"intent-detector: {name}", (sub in out) == want, f"'{sub}' found={sub in out} want={want}")


# --------------------------------------------------------------------------
# PowerShell hooks -- smoke
# --------------------------------------------------------------------------
if not POWERSHELL:
    skipped.append("hooks .ps1 (powershell ausente)")
else:
    _, out = run_ps("tools-reminder.ps1", {"prompt": "x"})
    check("tools-reminder: emits reminder", "skill/command/agent" in out)

    # 1.B: graphify-reminder deve SEMPRE emitir JSON valido + exit 0 (nunca stdout
    # vazio, que o Claude Code le como "invalid JSON" e BLOQUEIA a tool). Quatro casos:
    # stdin vazio, comando nao-search (ls), rg SEM e COM graphify-out/graph.json.
    _gr = str(HOOKS / "graphify-reminder.ps1")

    def _ps_out(payload: dict, cwd: str) -> tuple[int, str]:
        assert POWERSHELL, "_ps_out sem PowerShell: bloco .ps1 deveria ter sido pulado"
        proc = subprocess.run(
            [POWERSHELL, "-ExecutionPolicy", "Bypass", "-File", _gr],
            input=json.dumps(payload).encode("utf-8"), capture_output=True, cwd=cwd,
        )
        return proc.returncode, proc.stdout.decode("utf-8", "replace").strip()

    def _is_json(s: str) -> bool:
        try:
            json.loads(s)
            return True
        except Exception:
            return False

    with tempfile.TemporaryDirectory() as _gd:
        for _cn, _pl in [
            ("stdin vazio", {}),
            ("comando ls (nao-search)", bash("ls -la")),
            ("rg SEM graph.json", bash("rg foo src/")),
        ]:
            _rc, _o = _ps_out(_pl, _gd)
            check(f"graphify-reminder: {_cn} -> JSON valido + exit 0",
                  _rc == 0 and _is_json(_o), f"exit={_rc} out={_o[:50]!r}")
        os.makedirs(os.path.join(_gd, "graphify-out"), exist_ok=True)
        Path(os.path.join(_gd, "graphify-out", "graph.json")).write_text("{}", encoding="utf-8")
        _rc, _o = _ps_out(bash("rg foo src/"), _gd)
        check("graphify-reminder: rg COM graph.json -> JSON valido + exit 0",
              _rc == 0 and _is_json(_o), f"exit={_rc} out={_o[:50]!r}")

    rc, _ = run_ps("auto-format-python.ps1", write("src/foo.ts", "x"))
    check("auto-format: no-op on .ts", rc == 0, f"exit={rc}")

    # O container se escolhe pelo mount de /app, nunca por nome fixo: editar num worktree
    # nao pode formatar o arquivo homonimo de outro checkout. `docker` falso no PATH.
    def _formatados(montado: str, editado: str) -> tuple[int, str]:
        assert POWERSHELL, "_formatados sem PowerShell: bloco .ps1 deveria ter sido pulado"
        with tempfile.TemporaryDirectory() as _fd:
            base = Path(_fd)
            log = base / "exec.log"
            (base / "mounts.json").write_text(
                json.dumps([{"Source": montado, "Destination": "/app"}]), encoding="utf-8"
            )
            if os.name == "nt":
                (base / "docker.cmd").write_text(
                    "@echo off\r\n"
                    'if "%1"=="ps" echo abc123\r\n'
                    'if "%1"=="inspect" type "%~dp0mounts.json"\r\n'
                    'if "%1"=="exec" echo %*>>"%~dp0exec.log"\r\n',
                    encoding="ascii",
                )
            else:
                shim = base / "docker"
                shim.write_text(
                    "#!/bin/sh\n"
                    'd="$(dirname "$0")"\n'
                    'case "$1" in\n'
                    "  ps) echo abc123 ;;\n"
                    '  inspect) cat "$d/mounts.json" ;;\n'
                    '  exec) echo "$@" >> "$d/exec.log" ;;\n'
                    "esac\n",
                    encoding="ascii",
                )
                shim.chmod(0o755)
            proc = subprocess.run(
                [POWERSHELL, "-ExecutionPolicy", "Bypass", "-File", str(HOOKS / "auto-format-python.ps1")],
                input=json.dumps(write(editado, "x")).encode("utf-8"),
                capture_output=True,
                env={**os.environ, "PATH": f"{base}{os.pathsep}{os.environ['PATH']}"},
            )
            return proc.returncode, log.read_text(encoding="utf-8", errors="replace") if log.exists() else ""

    _arquivo = "/repo/wt/v2/backend/apps/core/x.py"
    rc, feito = _formatados("/repo/wt/v2/backend", _arquivo)
    check(
        "auto-format: formata no container que monta o checkout editado",
        rc == 0 and "abc123 black --quiet apps/core/x.py" in feito,
        f"exit={rc} exec={feito[:80]!r}",
    )
    rc, feito = _formatados("/repo/principal/v2/backend", _arquivo)
    check("auto-format: nao toca outro checkout", rc == 0 and feito == "", f"exit={rc} exec={feito[:80]!r}")

    rc, _ = run_ps("graphify-sync.ps1", {"hook_event_name": "Stop"})
    check("graphify-sync: exit 0", rc == 0, f"exit={rc}")


# --------------------------------------------------------------------------
# WIRING -- roda cada hook EXATAMENTE como esta no settings.json, de um cwd
# NAO-RAIZ. Pega regressao de path relativo: um comando como
# `py -3 .claude/hooks/guardrails.py` (relativo) nao acha o script quando o cwd
# nao e a raiz do repo -> python sai com exit 2 -> guardrails BLOQUEIA por engano.
# (Foi exatamente o bug que mordeu em 2026-06-26.) Testa a integracao, nao so a unidade.
# --------------------------------------------------------------------------
SETTINGS = HOOKS.parent / "settings.json"   # .claude/settings.json
NONROOT = tempfile.gettempdir()             # garantidamente != raiz do repo

# Hooks NOSSOS (exclui plugins externos thedotmack/song) que precisam de path ABSOLUTO.
HOOK_SCRIPTS = (
    "guardrails.py", "intent-detector.py", "post-compact-reminder.sh",
    "tools-reminder.ps1", "graphify-reminder.ps1", "auto-format-python.ps1", "graphify-sync.ps1",
)


def _wired_command(substr: str) -> str | None:
    """Acha no settings.json o comando wired que referencia `substr`."""
    try:
        cfg = json.loads(SETTINGS.read_text(encoding="utf-8"))
    except Exception:
        return None
    for event in cfg.get("hooks", {}).values():
        for group in event:
            for h in group.get("hooks", []):
                if substr in h.get("command", ""):
                    return h["command"]
    return None


def _script_path(command: str, scriptname: str) -> str | None:
    """Extrai o path do script de dentro do comando wired."""
    for tok in command.split():
        if scriptname in tok:
            return tok.strip('"')
    m = re.search(r'-File\s+"([^"]+)"', command)
    return m.group(1) if m else None


PROJECT_DIR = str(HOOKS.parent.parent)


def _ancorado(p: str | None) -> bool:
    """O path do hook precisa resolver a partir da RAIZ, nao do cwd.

    Duas formas valem: path absoluto, ou `$CLAUDE_PROJECT_DIR/...`. A segunda passou
    a ser a forma exigida quando `.claude/` virou versionado (decisao D3, 2026-08-25):
    `v2/backend/scripts/check_agent_instructions.py` PROIBE caminho de maquina nos
    arquivos rastreados, entao `os.path.isabs()` sozinho reprovaria justamente a
    correcao prescrita. O que continua reprovado e o path RELATIVO (.claude/hooks/...),
    que false-bloqueia quando o cwd nao e a raiz.
    """
    return bool(p) and (os.path.isabs(p) or p.startswith("$CLAUDE_PROJECT_DIR"))


def _resolve(p: str) -> str:
    return p.replace("$CLAUDE_PROJECT_DIR", PROJECT_DIR).replace("\\", os.sep)


# (1) Estatico (deterministico): todo hook nosso usa path ancorado na raiz.
for _script in HOOK_SCRIPTS:
    _cmd = _wired_command(_script)
    if _cmd is None:
        continue  # hook nao wired -- ok
    _p = _script_path(_cmd, _script)
    check(f"wiring: {_script} ancorado na raiz no settings.json", _ancorado(_p), f"path={_p!r}")

# (2) Runtime: o guardrails resolve + decide de um cwd NAO-RAIZ (via PY, sem ambiguidade de shell).
_gcmd = _wired_command("guardrails.py")
_gpath = _script_path(_gcmd, "guardrails.py") if _gcmd else None
if not (_gpath and _ancorado(_gpath)):
    # Sem else, estes dois casos sumiam em silencio e o harness ficava verde por
    # vacuidade -- foi assim que o #1847 quebrou os guards sem ninguem ver.
    check("wiring: guardrails testavel em runtime", False, f"nao wired/ancorado: path={_gpath!r}")
else:
    _gpath = _resolve(_gpath)
    _rc = subprocess.run([PY, _gpath], input=json.dumps(bash("git push origin main")).encode("utf-8"), capture_output=True, cwd=NONROOT).returncode
    check("wiring: guardrails BLOQUEIA de cwd nao-raiz (exit 2)", _rc == 2, f"exit={_rc}")
    _rc = subprocess.run([PY, _gpath], input=json.dumps(bash("git status")).encode("utf-8"), capture_output=True, cwd=NONROOT).returncode
    check("wiring: guardrails LIBERA benigno de cwd nao-raiz (exit 0)", _rc == 0, f"exit={_rc}")


# --------------------------------------------------------------------------
# report
# --------------------------------------------------------------------------
# Piso anti-vacuidade: um harness que roda pouco passa por nao testar sem ninguem
# perceber. 41 casos com PowerShell presente (Windows e o runner do CI, que tem
# `pwsh`), 34 sem. Abaixo de 30, algo sumiu — e sumir em silencio e o defeito que
# este arquivo existe para pegar. Era 45 (57/50 casos) ate o FER-74, que tirou o
# context-injector.py e os 16 casos dele: o hook nunca chegava ao modelo.
MINIMO = 30

fails = [r for r in results if not r[1]]
for name, ok, detail in results:
    line = f"{'PASS' if ok else 'FAIL'}  {name}"
    if not ok and detail:
        line += f"  [{detail}]"
    print(line)
for motivo in skipped:
    print(f"SKIP  {motivo}")
print()
print(f"{len(results) - len(fails)}/{len(results)} passed")

if len(results) < MINIMO:
    print(f"ERRO: so {len(results)} casos rodaram (minimo {MINIMO}). Verde por vacuidade.")
    sys.exit(1)
sys.exit(1 if fails else 0)
