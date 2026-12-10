# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false
"""Vigia de threads do gunicorn (v2/infra/gunicorn.conf.py): incidente de 09/12/2026.

Em produção, um dos 4 workers (gthread, 2 threads) ficou mudo por ~20 min: aceitava conexões e não
respondia a nenhuma, sem erro no log, e o teste de saúde do contêiner passou o tempo todo (batia em
outro worker). Duas conexões que mandam só metade do pedido bastam para reproduzir; o `timeout` do
gunicorn não pega, porque no gthread só a thread principal bate o "coração".

Aqui: a lógica do vigia (relógio falso), o contrato com o gunicorn instalado (a troca de versão
quebra a CI, não a produção) e o servidor de verdade num subprocesso.
"""

from __future__ import annotations

import inspect
import os
import re
import runpy
import signal
import socket
import subprocess
import sys
import time

import pytest

from apps.core.tests.ambiente_repo import exige_raiz_do_repo


def _conf():
    return exige_raiz_do_repo() / "v2" / "infra" / "gunicorn.conf.py"


class _Relogio:
    def __init__(self):
        self.agora = 0.0

    def __call__(self):
        return self.agora


# ── lógica pura ─────────────────────────────────────────────────────────────


@pytest.fixture
def vigia():
    relogio = _Relogio()
    return runpy.run_path(str(_conf()))["VigiaDeThreads"](relogio), relogio


def test_conexao_sem_cabecalho_e_fechada_uma_vez_e_depois_mata(vigia):
    v, relogio = vigia
    v.entrou("conn")
    assert v.vencidas(10, 120, 10) == []
    relogio.agora = 11
    assert v.vencidas(10, 120, 10) == [("fechar", "conn", 11, "cabecalho")]
    relogio.agora = 15  # já fechada, dentro da carência: nada a fazer
    assert v.vencidas(10, 120, 10) == []
    relogio.agora = 22  # fechada há 11 s e a thread segue presa
    assert v.vencidas(10, 120, 10) == [("matar", "conn", 22, "cabecalho")]


def test_depois_do_cabecalho_vale_o_prazo_do_pedido(vigia):
    v, relogio = vigia
    v.entrou("conn")
    v.leu_cabecalho()
    relogio.agora = 60  # passou do prazo do cabeçalho, mas o pedido está dentro do dele
    assert v.vencidas(10, 120, 10) == []
    relogio.agora = 121
    assert v.vencidas(10, 120, 10) == [("fechar", "conn", 121, "pedido")]


def test_thread_que_sai_some_da_lista(vigia):
    v, relogio = vigia
    v.entrou("conn")
    v.saiu()
    relogio.agora = 999
    assert v.vencidas(10, 120, 10) == []


# ── contrato com o gunicorn instalado ───────────────────────────────────────


def test_o_gunicorn_instalado_ainda_tem_o_gancho_que_o_vigia_usa():
    """O vigia troca `worker.handle`; a fila de threads precisa resolver `self.handle` a cada pedido."""
    from gunicorn.workers import gthread

    assert list(inspect.signature(gthread.ThreadWorker.handle).parameters) == ["self", "conn"]
    assert "self.handle" in inspect.getsource(gthread.ThreadWorker.enqueue_req)
    assert "pre_request" in inspect.getsource(gthread.ThreadWorker.handle_request)


# ── servidor de verdade ─────────────────────────────────────────────────────

_APP = """
import time
def app(environ, start_response):
    if environ["PATH_INFO"] == "/travar":
        time.sleep(3600)
    start_response("200 OK", [("Content-Type", "text/plain")])
    return [b"ok"]
"""


def _porta_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def servidor(tmp_path):
    """gunicorn com a config de produção: 1 worker, 2 threads e prazos curtos. Devolve (porta, ler_log)."""
    (tmp_path / "app.py").write_text(_APP, encoding="utf-8")
    porta, log = _porta_livre(), tmp_path / "gunicorn.log"
    env = {
        **os.environ,
        "PYTHONPATH": str(tmp_path),
        "ENVIRONMENT": "development",
        "GUNICORN_WORKERS": "1",
        "GUNICORN_THREADS": "2",
        "GUNICORN_BIND": f"127.0.0.1:{porta}",
        "GUNICORN_VIGIA_CABECALHO": "1",
        "GUNICORN_VIGIA_PEDIDO": "1",
        "GUNICORN_VIGIA_CARENCIA": "1",
        "GUNICORN_VIGIA_INTERVALO": "0.5",
    }
    with log.open("wb") as saida:
        proc = subprocess.Popen(
            [sys.executable, "-m", "gunicorn", "-c", str(_conf()), "app:app"],
            cwd=tmp_path,
            env=env,
            stdout=saida,
            stderr=saida,
        )
        try:
            _espera(lambda: "Booting worker" in log.read_text(errors="replace"), 20, "o gunicorn não subiu")
            yield porta, lambda: log.read_text(errors="replace")
        finally:
            proc.terminate()
            try:
                proc.wait(10)
            except subprocess.TimeoutExpired:
                proc.kill()


def _espera(condicao, segundos, mensagem):
    fim = time.monotonic() + segundos
    while time.monotonic() < fim:
        if condicao():
            return
        time.sleep(0.2)
    raise AssertionError(mensagem)


def _pedir(porta, caminho="/", limite=10):
    with socket.create_connection(("127.0.0.1", porta), timeout=limite) as s:
        s.sendall(f"GET {caminho} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".encode())
        return s.recv(200).split(b"\r\n")[0].decode()


def _metade_do_pedido(porta):
    s = socket.create_connection(("127.0.0.1", porta))
    s.sendall(b"GET / HTTP/1.1\r\nHost: x\r\n")  # falta a linha em branco: o servidor fica esperando
    return s


def test_duas_conexoes_pela_metade_nao_deixam_o_worker_mudo(servidor):
    porta, log = servidor
    presas = [_metade_do_pedido(porta) for _ in range(2)]  # as 2 threads do único worker
    try:
        assert _pedir(porta) == "HTTP/1.1 200 OK"  # sem o vigia: espera até as presas fecharem
        assert "VIGIA" in log() and "fase cabecalho" in log()
        _espera(
            lambda: re.search(r'"GET / HTTP/1.1" 200 2 "-" \d+ pid=<\d+>', log()),
            5,
            "o access log não traz o pid:\n" + log(),
        )
    finally:
        for s in presas:
            s.close()


@pytest.mark.skipif(not hasattr(signal, "SIGUSR2"), reason="sinal só existe no Linux")
def test_thread_presa_dentro_do_pedido_derruba_so_o_worker_e_deixa_a_pilha(servidor):
    porta, log = servidor
    presa = socket.create_connection(("127.0.0.1", porta))
    presa.sendall(b"GET /travar HTTP/1.1\r\nHost: x\r\n\r\n")  # a thread entra no pedido e dorme
    try:
        _espera(lambda: "exited with code 70" in log(), 15, "o worker não foi encerrado:\n" + log())
        assert "most recent call first" in log()  # pilha das threads, para saber onde estava presa
        assert "app.py" in log()  # ... e ela aponta o código preso
        assert _pedir(porta) == "HTTP/1.1 200 OK"  # o master criou outro worker
    finally:
        presa.close()


@pytest.mark.skipif(not hasattr(signal, "SIGUSR2"), reason="sinal só existe no Linux")
def test_usr2_imprime_as_pilhas_sem_derrubar_nada(servidor):
    porta, log = servidor
    achou = re.search(r"Booting worker with pid: (\d+)", log())
    assert achou, log()
    os.kill(int(achou.group(1)), signal.SIGUSR2)
    _espera(lambda: "most recent call first" in log(), 5, "o worker não imprimiu as pilhas:\n" + log())
    assert _pedir(porta) == "HTTP/1.1 200 OK"
    assert "exited with code" not in log()
