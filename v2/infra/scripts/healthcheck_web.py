"""Healthcheck do contêiner `web`: pergunta ao gunicorn várias vezes, cada uma numa conexão nova.

O `curl` de antes fazia UM pedido, que cai em um dos 4 workers. Em 09/12/2026 um worker ficou mudo
por ~20 min e o contêiner seguiu `healthy`, porque o pedido caía nos outros 3. Cada conexão nova
pode cair em um worker diferente: com 16 tentativas, a chance de não passar por um worker travado
é ~1% (0,75^16), e o Docker só marca `unhealthy` depois de 3 falhas seguidas.

Sai com 0 se todas as tentativas responderam 200 e com 1 na primeira falha (resposta errada, conexão
recusada ou prazo estourado), dizendo qual. Só biblioteca padrão: roda na imagem de produção.
"""
import http.client
import os
import sys

CAMINHO = "/api/readyz/"  # só confere o banco (SELECT 1); não exige login


def checar(porta, tentativas, prazo_s, caminho=CAMINHO):
    """None se todas as tentativas responderam 200; senão, o motivo da primeira falha."""
    for n in range(1, tentativas + 1):
        conexao = http.client.HTTPConnection("127.0.0.1", porta, timeout=prazo_s)
        try:
            # Host: localhost, o que o ALLOWED_HOSTS aceita (127.0.0.1 dá 400); Connection: close força uma conexão nova a cada vez
            conexao.request("GET", caminho, headers={"Host": "localhost", "Connection": "close"})
            resposta = conexao.getresponse()
            resposta.read()
            if resposta.status != 200:
                return f"tentativa {n}/{tentativas}: HTTP {resposta.status}"
        except (OSError, http.client.HTTPException) as erro:  # TimeoutError e ConnectionError são OSError
            return f"tentativa {n}/{tentativas}: {type(erro).__name__}"
        finally:
            conexao.close()
    return None


if __name__ == "__main__":
    motivo = checar(
        int(os.getenv("HEALTHCHECK_PORTA", 8000)),
        int(os.getenv("HEALTHCHECK_TENTATIVAS", 16)),
        float(os.getenv("HEALTHCHECK_PRAZO", 3)),
    )
    if motivo:
        print(f"unhealthy: {motivo}")
        sys.exit(1)
