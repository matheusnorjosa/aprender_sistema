"""
Gunicorn production configuration for AS v2.

Performance tuning for I/O-bound workload (Django + PostgreSQL).

References:
- https://docs.gunicorn.org/en/stable/settings.html
- PLANO_MELHORIAS_DETALHADO.md (CP1)
"""
import faulthandler
import multiprocessing
import os
import signal
import socket
import sys
import threading
import time

# ================================================================
# WORKERS & THREADS
# ================================================================
workers = int(os.getenv("GUNICORN_WORKERS", multiprocessing.cpu_count()))
threads = int(os.getenv("GUNICORN_THREADS", 2))
worker_class = "gthread"  # Gunicorn with threads (I/O-bound workload)

# ================================================================
# TIMEOUTS
# ================================================================
timeout = int(os.getenv("GUNICORN_TIMEOUT", 120))  # Suporta ETL e grade mensal
graceful_timeout = 30
keepalive = 5

# ================================================================
# RESOURCE MANAGEMENT
# ================================================================
max_requests = int(os.getenv("GUNICORN_MAX_REQUESTS", 1000))
max_requests_jitter = 50  # Previne restart sincronizado de workers
worker_tmp_dir = "/dev/shm" if os.path.exists("/dev/shm") else None

# ================================================================
# LOGGING (MP2: Structured Logging)
# ================================================================
# Logs vão para stdout/stderr, Django LOGGING (settings.py) define formato JSON
accesslog = "-"  # stdout
errorlog = "-"   # stderr
loglevel = os.getenv("GUNICORN_LOG_LEVEL", "info")
# S5 (CPF fora dos logs): este log não passa pelo PIIRedactionFilter do Django. A linha
# do pedido vai sem a query string (%(U)s em vez de %(r)s: ?q=<cpf> na busca) e sem o
# referer (%(f)s), que repete a query da tela.
# `pid=` (09/12/2026): diz qual worker atendeu; com 4 workers, um travado só some do log sem isso.
access_log_format = '%(h)s %(l)s %(u)s %(t)s "%(m)s %(U)s %(H)s" %(s)s %(b)s "%(a)s" %(D)s pid=%(p)s'

# ================================================================
# BIND
# ================================================================
bind = os.getenv("GUNICORN_BIND", "0.0.0.0:8000")

# ================================================================
# PRELOAD (production only)
# ================================================================
preload_app = os.getenv("ENVIRONMENT", "development") == "production"

# ================================================================
# HOOKS
# ================================================================
def on_starting(server):
    """Called just before the master process is initialized."""
    server.log.info(f"Starting Gunicorn with {workers} workers, {threads} threads/worker")


def when_ready(server):
    """Called just after the server is started."""
    server.log.info("Gunicorn ready. Spawning workers")


def worker_int(worker):
    """Called when a worker receives the SIGINT or SIGQUIT signal."""
    worker.log.info(f"Worker {worker.pid} received SIGINT/SIGQUIT")


def worker_abort(worker):
    """Called when a worker received the SIGABRT signal."""
    worker.log.warning(f"Worker {worker.pid} received SIGABRT (timeout exceeded)")


# ================================================================
# VIGIA DE THREADS (incidente de 09/12/2026)
# ================================================================
# No worker gthread, o `timeout` acima NÃO vigia as threads: quem bate o "coração" é a thread
# principal, que segue viva. Duas conexões que mandam só metade do pedido (ou uma chamada presa)
# prendem as 2 threads de um worker para sempre: ele aceita conexões e não responde a nenhuma, sem
# deixar erro no log. Reproduzido em 09/12 (v2/backend/apps/core/tests/test_gunicorn_vigia.py).
#
# O vigia mede, por thread, há quanto tempo ela está em `handle` (ler o pedido + atender):
#   1. cabeçalho não chegou em VIGIA_CABECALHO_S  -> fecha a conexão (a thread solta, só ela perde);
#   2. pedido passou de VIGIA_PEDIDO_S            -> fecha a conexão e registra a pilha de todas as threads;
#   3. depois de mais VIGIA_CARENCIA_S, a thread ainda presa (ex.: espera de rede sem prazo)
#      -> registra a pilha e encerra o worker (o master cria outro).
# VIGIA_PEDIDO_S = `proxy_read_timeout` do /api/ no v2/frontend/nginx.conf (120 s; o NPM na frente
# corta aos 90 s): passado isso o cliente já recebeu 504, então nenhum pedido legítimo é cortado. `kill -USR2 <pid do worker>` imprime as
# pilhas na hora, sem derrubar nada (o USR1 é do próprio gunicorn).
VIGIA_CABECALHO_S = float(os.getenv("GUNICORN_VIGIA_CABECALHO", 10))
VIGIA_PEDIDO_S = float(os.getenv("GUNICORN_VIGIA_PEDIDO", 120))
VIGIA_CARENCIA_S = float(os.getenv("GUNICORN_VIGIA_CARENCIA", 10))
VIGIA_INTERVALO_S = float(os.getenv("GUNICORN_VIGIA_INTERVALO", 5))


class VigiaDeThreads:
    """Anota quando cada thread entrou em `handle` e diz o que fazer com as que passaram do prazo."""

    def __init__(self, relogio=time.monotonic):
        self._relogio = relogio
        self._trava = threading.Lock()
        self._ativas = {}  # ident da thread -> {inicio, conn, cabecalho, fechada_em}

    def entrou(self, conn):
        with self._trava:
            self._ativas[threading.get_ident()] = {
                "inicio": self._relogio(), "conn": conn, "cabecalho": False, "fechada_em": None,
            }

    def leu_cabecalho(self):
        with self._trava:
            atual = self._ativas.get(threading.get_ident())
            if atual:
                atual["cabecalho"] = True

    def saiu(self):
        with self._trava:
            self._ativas.pop(threading.get_ident(), None)

    def vencidas(self, cabecalho_s, pedido_s, carencia_s):
        """Lista de (acao, conn, idade, fase); acao é "fechar" (1ª vez) ou "matar" (já fechada e ainda presa)."""
        agora, saida = self._relogio(), []
        with self._trava:
            for e in self._ativas.values():
                idade = agora - e["inicio"]
                fase = "pedido" if e["cabecalho"] else "cabecalho"
                if e["fechada_em"] is None:
                    if idade > (pedido_s if e["cabecalho"] else cabecalho_s):
                        e["fechada_em"] = agora
                        saida.append(("fechar", e["conn"], idade, fase))
                elif agora - e["fechada_em"] > carencia_s:
                    saida.append(("matar", e["conn"], idade, fase))
        return saida


_vigia = None  # um por worker (criado em post_worker_init, depois do fork)


def _agir(worker, acao, conn, idade, fase):
    quem = conn.client[0] if conn.client else "?"
    if acao == "fechar":
        worker.log.warning(f"VIGIA worker={worker.pid} thread presa há {idade:.0f}s na fase {fase}; fechando a conexão de {quem}")
        if fase == "pedido":  # presa DENTRO do pedido: a pilha mostra onde
            faulthandler.dump_traceback(all_threads=True)
        try:
            conn.sock.shutdown(socket.SHUT_RDWR)  # solta a thread que está num recv
        except OSError:
            pass
        return
    worker.log.error(f"VIGIA worker={worker.pid} thread continua presa há {idade:.0f}s (fase {fase}); encerrando o worker")
    faulthandler.dump_traceback(all_threads=True)
    sys.stderr.flush()
    os._exit(70)  # o SIGTERM foi ignorado por 40 s no incidente: só a saída direta recupera; o master recria


def _vigiar(worker, vigia):
    while True:
        time.sleep(VIGIA_INTERVALO_S)
        for acao, conn, idade, fase in vigia.vencidas(VIGIA_CABECALHO_S, VIGIA_PEDIDO_S, VIGIA_CARENCIA_S):
            _agir(worker, acao, conn, idade, fase)


def post_worker_init(worker):
    """Depois do fork e dos sinais do gunicorn: liga o dump manual e o vigia deste worker."""
    global _vigia
    faulthandler.register(signal.SIGUSR2, all_threads=True)
    _vigia = vigia = VigiaDeThreads()
    atender = worker.handle  # ThreadWorker.handle: ler o pedido e atender (uma chamada por conexão pronta)

    def handle(conn):
        vigia.entrou(conn)
        try:
            return atender(conn)
        finally:
            vigia.saiu()

    worker.handle = handle  # a fila de threads resolve `self.handle` a cada pedido
    threading.Thread(target=_vigiar, args=(worker, vigia), daemon=True, name="vigia-de-threads").start()


def pre_request(worker, req):
    """O cabeçalho já foi lido: a thread sai da fase curta (cabeçalho) para a fase do pedido."""
    if _vigia:
        _vigia.leu_cabecalho()
