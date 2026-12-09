# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false
"""Healthcheck do contêiner `web` (v2/infra/scripts/healthcheck_web.py) e a porta do compose de produção.

Incidente de 09/12/2026: um worker do gunicorn ficou mudo por ~20 min e o contêiner seguiu `healthy`,
porque o `curl` de um pedido só caía nos outros workers. O teste novo faz várias conexões novas.
"""

from __future__ import annotations

import runpy
import socket
import threading

import pytest
import yaml

from apps.core.tests.ambiente_repo import exige_raiz_do_repo


@pytest.fixture(scope="module")
def checar():
    return runpy.run_path(str(exige_raiz_do_repo() / "v2" / "infra" / "scripts" / "healthcheck_web.py"))["checar"]


class _Servidor:
    """HTTP falso: responde `status`, exceto a conexão de número `muda`, que é aceita e nunca respondida."""

    def __init__(self, status=200, muda=None):
        self.status, self.muda, self.conexoes = status, muda, 0
        self._parar = threading.Event()
        self.escuta = socket.socket()
        self.escuta.bind(("127.0.0.1", 0))
        self.escuta.listen(32)
        self.escuta.settimeout(0.2)
        self.porta = self.escuta.getsockname()[1]
        self._presas = []
        threading.Thread(target=self._servir, daemon=True).start()

    def _servir(self):
        while not self._parar.is_set():
            try:
                cliente, _ = self.escuta.accept()
            except OSError:
                continue
            self.conexoes += 1
            if self.conexoes == self.muda:
                self._presas.append(cliente)  # aceita e não responde: o worker travado
                continue
            cliente.recv(1024)
            cliente.sendall(f"HTTP/1.1 {self.status} X\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".encode())
            cliente.close()

    def fechar(self):
        self._parar.set()
        for c in self._presas:
            c.close()
        self.escuta.close()


@pytest.fixture
def servidor():
    criados = []

    def novo(**kw):
        criados.append(_Servidor(**kw))
        return criados[-1]

    yield novo
    for s in criados:
        s.fechar()


def test_todas_as_tentativas_respondem_200(checar, servidor):
    s = servidor()
    assert checar(s.porta, 5, 1) is None
    assert s.conexoes == 5  # uma conexão nova por tentativa


def test_um_worker_mudo_no_meio_das_tentativas_reprova_e_diz_qual(checar, servidor):
    s = servidor(muda=3)
    assert checar(s.porta, 5, 0.5) == "tentativa 3/5: TimeoutError"


def test_resposta_que_nao_e_200_reprova(checar, servidor):
    assert checar(servidor(status=503).porta, 5, 1) == "tentativa 1/5: HTTP 503"


def test_porta_fechada_reprova(checar):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        porta = s.getsockname()[1]
    assert checar(porta, 5, 1) == "tentativa 1/5: ConnectionRefusedError"


# ── o compose de produção usa o script e não publica a porta 8000 para fora ──


@pytest.fixture(scope="module")
def web_do_compose():
    texto = (exige_raiz_do_repo() / "v2" / "infra" / "docker-compose.prod.yml").read_text(encoding="utf-8")
    return yaml.safe_load(texto)["services"]["web"]


def test_o_healthcheck_do_compose_chama_o_script(web_do_compose):
    comando = web_do_compose["healthcheck"]["test"]
    assert comando[:2] == ["CMD", "python"]
    assert comando[2].endswith("infra/scripts/healthcheck_web.py")  # o COPY infra/scripts da imagem leva o arquivo
    assert (exige_raiz_do_repo() / "v2" / "infra" / "scripts" / "healthcheck_web.py").is_file()


def test_a_porta_8000_do_web_so_e_publicada_em_127_0_0_1(web_do_compose):
    """#1660: sem bind, o gunicorn atende a internet em texto claro, fora do TLS e do limite do nginx."""
    assert web_do_compose["ports"], "o deployer confere o web em 127.0.0.1:BACKEND_HOST_PORT"
    assert all(str(p).startswith("127.0.0.1:") for p in web_do_compose["ports"]), web_do_compose["ports"]
