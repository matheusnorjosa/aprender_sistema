"""
Checagem da configuração do Google Agenda na subida (system check do Django; DEF-32 PR 2, FER-67).

Roda no `manage.py check`, no `runserver` e no `migrate`. Na produção o serviço `migrate` sobe antes do web, do
worker e do beat: um erro daqui barra a subida, como os guardas de `settings.py`. Lê o ambiente que o Django já
tem, sem `dotenv`. As variáveis do OAuth e da service account são lidas com `os.getenv`, como no código que as usa.

Erro: configuração com que o Google não funciona. Aviso: funciona, mas provavelmente não é a pretendida.
"""

# pyright: reportUnknownMemberType=false, reportUntypedFunctionDecorator=false

from __future__ import annotations

import os
from typing import Any

from django.conf import settings
from django.core import checks

_MODOS = ("service_account", "oauth")
_CLIENTES = ("fake", "google")
_OBRIGATORIAS_DO_OAUTH = ("GCAL_OAUTH_CLIENT_ID", "GCAL_OAUTH_CLIENT_SECRET", "GCAL_OAUTH_REDIRECT_URI")


@checks.register()
def checar_google_agenda(app_configs: Any, **kwargs: Any) -> list[checks.CheckMessage]:
    """GCAL_AUTH_MODE e GCAL_CLIENT com valor válido; erro na combinação que não funciona, aviso na que engana."""
    modo = getattr(settings, "GCAL_AUTH_MODE", None)
    cliente = getattr(settings, "GCAL_CLIENT", None)
    problemas: list[checks.CheckMessage] = []
    if modo not in _MODOS:
        problemas.append(
            checks.Error(
                f"GCAL_AUTH_MODE={modo!r} não é um valor válido.",
                hint="Use service_account ou oauth: o sistema trata qualquer outro valor como service_account.",
                id="core.E001",
            )
        )
    if cliente not in _CLIENTES:
        problemas.append(
            checks.Error(
                f"GCAL_CLIENT={cliente!r} não é um valor válido.",
                hint="Use fake ou google, em minúsculas.",
                id="core.E002",
            )
        )
    if problemas:
        return problemas

    if cliente == "google" and modo == "oauth":
        obrigatorias: list[str] = list(_OBRIGATORIAS_DO_OAUTH)
        if getattr(settings, "ENVIRONMENT", "") == "production":
            obrigatorias.append("GCAL_ENCRYPTION_KEY")  # fora da produção, o sistema deriva uma do SECRET_KEY
        faltam = [nome for nome in obrigatorias if not os.getenv(nome)]
        if faltam:
            problemas.append(
                checks.Error(
                    f"GCAL_AUTH_MODE=oauth e GCAL_CLIENT=google sem {', '.join(faltam)}.",
                    hint="Sem elas ninguém conecta a conta Google e nada se publica.",
                    id="core.E003",
                )
            )
    elif cliente == "google":
        if not (os.getenv("GOOGLE_SERVICE_ACCOUNT_JSON") or os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE")):
            problemas.append(
                checks.Error(
                    "GCAL_CLIENT=google com service_account e sem a credencial dela.",
                    hint="Defina GOOGLE_SERVICE_ACCOUNT_JSON ou GOOGLE_SERVICE_ACCOUNT_FILE; na produção o modo é oauth.",
                    id="core.E004",
                )
            )
    elif modo == "oauth":
        problemas.append(
            checks.Warning(
                "GCAL_AUTH_MODE=oauth com GCAL_CLIENT=fake.",
                hint=(
                    "Não é modo seguro: o GCAL_CLIENT só barra o pedido sem apply_blocked no Publicar e nos lotes. "
                    "A Pré-agenda manda apply_blocked=true nos lotes de reaplicar e reenviar, que escrevem no calendário "
                    "de verdade, como o Reenviar de uma linha, Tirar do Google, Excluir e Cancelar na agenda, sempre "
                    "com a conta de quem age."
                ),
                id="core.W001",
            )
        )
    return problemas
