#!/usr/bin/env bash
# rollback_classifica_test.sh — prova o que decide se o rollback é seguro (v2/scripts/rollback.sh).
#
#   bash v2/scripts/tests/rollback_classifica_test.sh
#
# 1) Classificador de migrations (`--so-classificar`): repositório git temporário com migrations de
#    exemplo; sem rede. PODE = saída 0; PARAR = saída 2, com o motivo e o arquivo no texto.
# 2) Travas do fluxo: `gh` e `curl` falsos (ROLLBACK_GH / ROLLBACK_CURL); a produção nunca é tocada.
#    Sem `--executar` nada é disparado; com PARAR ou fila ocupada, `--executar` também não dispara.
#
# Só precisa de bash e git. Fora da CI de propósito (ver o PR): mudar gate de CI exige provas próprias.
set -uo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$AQUI/../rollback.sh"
MAKEDIR="$AQUI/../.."
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Isola o repositório de teste da configuração global (gpgsign, hooksPath, autocrlf).
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=teste GIT_AUTHOR_EMAIL=teste@example.com
export GIT_COMMITTER_NAME=teste GIT_COMMITTER_EMAIL=teste@example.com

FAKES="$TMP/fakes"
mkdir -p "$FAKES"
# Qualquer teste que esqueça de trocar o gh cai neste, que falha alto em vez de falar com o GitHub.
printf '#!/usr/bin/env bash\necho "gh real chamado: $*" >&2\nexit 99\n' > "$FAKES/gh_proibido"
chmod +x "$FAKES/gh_proibido"
export ROLLBACK_GH="$FAKES/gh_proibido" ROLLBACK_CURL="$FAKES/gh_proibido"
export ROLLBACK_INTERVALO_S=0

cat > "$FAKES/gh" <<'FAKE'
#!/usr/bin/env bash
# gh falso. FAKE_FILA: vazia (padrão) | waiting | erro.
e="$FAKE_ESTADO"; mkdir -p "$e"
echo "$*" >> "$e/gh.log"
case "$1 $2" in
  "workflow run") touch "$e/disparado"; exit 0 ;;
  "run list")
    case "${FAKE_FILA:-vazia}" in
      erro) echo "gh: sem autenticacao" >&2; exit 1 ;;
      waiting) echo "99 waiting - https://exemplo/99"; exit 0 ;;
    esac
    if [ -f "$e/disparado" ]; then
      n=$(( $(cat "$e/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$e/n"
      case "$n" in
        1) echo "101 waiting - https://exemplo/101" ;;
        2) echo "101 in_progress - https://exemplo/101" ;;
        *) echo "101 completed ${FAKE_CONCLUSAO:-success} https://exemplo/101"; touch "$e/promote_ok" ;;
      esac
    fi
    echo "100 completed success https://exemplo/100"
    exit 0 ;;
esac
exit 0
FAKE
cat > "$FAKES/curl" <<'FAKE'
#!/usr/bin/env bash
# curl falso de /api/version/. Depois do promote concluído, mostra a versão nova na 2ª consulta.
e="$FAKE_ESTADO"; mkdir -p "$e"
echo "$*" >> "$e/curl.log"
if [ "${FAKE_API:-ok}" = "fora" ]; then echo "curl: (7) falhou" >&2; exit 7; fi
v="$FAKE_VERSAO_ATUAL"
if [ -f "$e/promote_ok" ]; then
  k=$(( $(cat "$e/k" 2>/dev/null || echo 0) + 1 )); echo "$k" > "$e/k"
  if [ "$k" -ge 2 ]; then v="$FAKE_VERSAO_NOVA"; fi
fi
printf '{"version": "%s"}\n' "$v"
FAKE
chmod +x "$FAKES/gh" "$FAKES/curl"

TOTAL=0
FALHAS=0
ok() { TOTAL=$((TOTAL + 1)); printf 'ok     %s\n' "$1"; }
falhou() { TOTAL=$((TOTAL + 1)); FALHAS=$((FALHAS + 1)); printf 'FALHOU %s\n' "$1"; }
confere() { # descricao esperado obtido
  if [ "$2" = "$3" ]; then ok "$1"; else falhou "$1 (esperado '$2', obtido '$3')"; fi
}
contem() { # descricao texto trecho
  if printf '%s' "$2" | grep -qF -- "$3"; then ok "$1"; else falhou "$1 (faltou '$3' em: $(printf '%s' "$2" | head -c 600))"; fi
}
nao_contem() {
  if printf '%s' "$2" | grep -qF -- "$3"; then falhou "$1 (apareceu '$3')"; else ok "$1"; fi
}
disparou() { [ -f "$1/gh.log" ] && grep -q '^workflow run' "$1/gh.log"; }

# --- 1) classificador de migrations --------------------------------------------------------------
migration() { # arquivo corpo [app]
  local dir="v2/backend/apps/${3:-core}/migrations"
  mkdir -p "$dir"
  printf 'from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n    dependencies = []\n    operations = [\n        %s\n    ]\n' "$2" > "$dir/$1"
}
cria_base() {
  mkdir -p "$TMP/$1" && cd "$TMP/$1" || exit 1
  git init -q -b main
  migration 0001_initial.py 'migrations.CreateModel(name="Pessoa", fields=[]),'
  git add -A && git commit -q -m base && git tag alvo
}
fecha() { git add -A && git commit -q -m mudanca && git tag atual; }
classifica() { saida="$(bash "$SCRIPT" --so-classificar alvo atual 2>&1)"; rc=$?; }

printf '\n== classificador de migrations\n'

cria_base c1; echo x > outro.txt; fecha; classifica
confere "sem migration mudada: saída 0" 0 "$rc"; contem "sem migration mudada: PODE VOLTAR" "$saida" "PODE VOLTAR"

cria_base c2; migration 0002_nova.py 'migrations.CreateModel(name="Turma", fields=[]),
        migrations.AddField(model_name="pessoa", name="apelido", field=models.CharField(max_length=9, null=True)),
        migrations.AddIndex(model_name="pessoa", index=models.Index(fields=["apelido"], name="ix_ap")),'
fecha; classifica
confere "só CreateModel/AddField/AddIndex: saída 0" 0 "$rc"; contem "só CreateModel/AddField/AddIndex: PODE VOLTAR" "$saida" "PODE VOLTAR"
contem "AddField: lembra da coluna NOT NULL sem db_default" "$saida" "db_default"

cria_base c3; migration 0002_tira.py 'migrations.RemoveField(model_name="pessoa", name="apelido"),'; fecha; classifica
confere "RemoveField: saída 2" 2 "$rc"; contem "RemoveField: PARAR" "$saida" "PARAR"
contem "RemoveField: cita a operação" "$saida" "RemoveField"; contem "RemoveField: cita o arquivo" "$saida" "0002_tira.py"

cria_base c4; migration 0002_dados.py 'migrations.RunPython(migrations.RunPython.noop, migrations.RunPython.noop),'; fecha; classifica
confere "RunPython: saída 2" 2 "$rc"; contem "RunPython: cita a operação" "$saida" "RunPython"; contem "RunPython: cita o arquivo" "$saida" "0002_dados.py"

cria_base c5; migration 0001_initial.py 'migrations.CreateModel(name="Pessoa", fields=[]),
        migrations.AddField(model_name="pessoa", name="x", field=models.IntegerField(null=True)),'
fecha; classifica
confere "migration antiga modificada: saída 2" 2 "$rc"; contem "migration antiga modificada: motivo" "$saida" "modificada"
contem "migration antiga modificada: cita o arquivo" "$saida" "0001_initial.py"

cria_base c6; git rm -q v2/backend/apps/core/migrations/0001_initial.py; fecha; classifica
confere "migration apagada: saída 2" 2 "$rc"; contem "migration apagada: motivo" "$saida" "apagada"

cria_base c7; git mv v2/backend/apps/core/migrations/0001_initial.py v2/backend/apps/core/migrations/0001_renomeada.py; fecha; classifica
confere "migration renomeada: saída 2 (não passa por R)" 2 "$rc"

cria_base c8; migration 0002_misto.py 'migrations.CreateModel(name="Turma", fields=[]),
        migrations.AlterField(model_name="pessoa", name="id", field=models.BigAutoField(primary_key=True)),'
fecha; classifica
confere "CreateModel + AlterField no mesmo arquivo: saída 2" 2 "$rc"; contem "misto: cita AlterField" "$saida" "AlterField"

cria_base c9; migration 0002_opcoes.py 'migrations.AlterModelOptions(name="pessoa", options={}),'; fecha; classifica
confere "operação fora da lista branca (AlterModelOptions): saída 2" 2 "$rc"

cria_base c10; migration 0002_regra.py 'migrations.AddConstraint(model_name="pessoa", constraint=models.UniqueConstraint(fields=["id"], name="u")),'; fecha; classifica
confere "AddConstraint: saída 2" 2 "$rc"

cria_base c11; migration 0002_merge.py ''; fecha; classifica
confere "migration de merge (operations vazia): saída 0" 0 "$rc"

cria_base c12; migration 0001_outra.py 'migrations.CreateModel(name="Sala", fields=[]),' dat; migration 0002_x.py 'migrations.DeleteModel(name="Sala"),' dat; fecha; classifica
confere "DeleteModel em outro app: saída 2" 2 "$rc"; contem "outro app: cita o caminho do app" "$saida" "apps/dat/migrations/0001_outra.py"

cria_base c13; printf 'from django.db.migrations.operations import RunSQL\n\n\nclass Migration:\n    operations = [RunSQL("select 1")]\n' > v2/backend/apps/core/migrations/0002_sql.py; fecha; classifica
confere "operação importada sem o prefixo migrations.: saída 2" 2 "$rc"

cria_base c14; echo x > outro.txt; git add -A && git commit -q -m x && git tag atual
saida="$(bash "$SCRIPT" --so-classificar alvo nao_existe 2>&1)"; rc=$?
confere "ref inexistente: saída 1 (erro, não PODE)" 1 "$rc"

# --- 2) travas do fluxo, com gh e curl falsos ----------------------------------------------------
T1=v2026.12.19-1111111
T2=v2026.12.20-2222222
T3=v2026.12.21-3333333

cenario() { # nome [corpo da migration que entra em T3]
  local n="$1" d="$TMP/$1" seq tag data pai="" arvore sha
  mkdir -p "$d" && cd "$d" || exit 1
  git init -q -b main
  git init -q --bare "$TMP/$n-origem.git"
  git remote add origin "../$n-origem.git"
  migration 0001_initial.py 'migrations.CreateModel(name="Pessoa", fields=[]),'
  git add -A && git commit -q -m t1 && git tag "$T1"
  echo 2 > f.txt; git add -A && git commit -q -m t2 && git tag "$T2"
  if [ -n "${2:-}" ]; then migration 0002_nova.py "$2"; else echo 3 > f.txt; fi
  git add -A && git commit -q -m t3 && git tag "$T3"
  arvore="$(git hash-object -t tree /dev/null)"
  for seq in 1 2 3; do
    case "$seq" in 1) tag=$T1; data=2026-12-19T12:00:00Z ;; 2) tag=$T2; data=2026-12-20T20:14:09Z ;; 3) tag=$T3; data=2026-12-21T19:18:57Z ;; esac
    # shellcheck disable=SC2086
    sha="$(GIT_COMMITTER_DATE=$data GIT_AUTHOR_DATE=$data git commit-tree "$arvore" $pai -m "promote: seq $seq -> $tag")"
    pai="-p $sha"
  done
  git push -q origin "$sha:refs/heads/deploy-pointer"
  export FAKE_ESTADO="$TMP/$n-estado" FAKE_VERSAO_ATUAL="$T3" FAKE_VERSAO_NOVA="$T2"
  export ROLLBACK_GH="$FAKES/gh" ROLLBACK_CURL="$FAKES/curl"
  unset FAKE_FILA FAKE_API FAKE_CONCLUSAO
}
roda() { saida="$(bash "$SCRIPT" "$@" 2>&1 < "${ENTRADA:-/dev/null}")"; rc=$?; }

printf '\n== simulação (nada é disparado)\n'
cenario s1; roda
confere "simulação com migrations seguras: saída 0" 0 "$rc"
contem "simulação: alvo padrão é a tag promovida antes da atual" "$saida" "gh workflow run promote.yml -f release=$T2 -f rollback=true"
contem "simulação: diz que nada foi disparado" "$saida" "nada foi disparado"
contem "simulação: mostra a hora de Fortaleza (UTC-3)" "$saida" "16:18"
contem "simulação: lembra do backup de banco" "$saida" "28 h"
if disparou "$FAKE_ESTADO"; then falhou "simulação não pode disparar o workflow"; else ok "simulação não disparou o workflow"; fi

cenario s2; export FAKE_API=fora; roda
contem "API fora do ar: avisa e segue pelo ponteiro" "$saida" "não respondeu"
confere "API fora do ar: ainda classifica (saída 0)" 0 "$rc"

cenario s3; roda --tag "$T1"
contem "TAG escolhida entra no comando" "$saida" "release=$T1"

cenario s4; git tag v2026.12.18-9999999 "$T1"; roda --tag v2026.12.18-9999999
contem "tag fora do ponteiro: avisa da CI noturna" "$saida" "CI noturna"

cenario s5; roda --tag 'v1; rm -rf /'
confere "tag com formato inválido: saída 1" 1 "$rc"

cenario s6; roda --tag "$T3"
confere "tag igual à do ar: saída 1" 1 "$rc"

printf '\n== --executar\n'
cenario e1 'migrations.RemoveField(model_name="pessoa", name="apelido"),'; ENTRADA="$TMP/e1-sim"; echo "$T2" > "$ENTRADA"; roda --executar
confere "PARAR com --executar: saída 2" 2 "$rc"; contem "PARAR com --executar: recusa" "$saida" "RECUSADO"
if disparou "$FAKE_ESTADO"; then falhou "PARAR com --executar não pode disparar"; else ok "PARAR com --executar não disparou"; fi

cenario e2; export FAKE_FILA=waiting; ENTRADA="$TMP/e2-sim"; echo "$T2" > "$ENTRADA"; roda --executar
confere "fila com promote esperando: saída 1" 1 "$rc"; contem "fila ocupada: avisa" "$saida" "esperando"
if disparou "$FAKE_ESTADO"; then falhou "fila ocupada não pode disparar"; else ok "fila ocupada não disparou"; fi
cenario e2b; export FAKE_FILA=waiting; roda
confere "fila ocupada em simulação também não dá o aval: saída 1" 1 "$rc"

cenario e3; export FAKE_FILA=erro; ENTRADA="$TMP/e3-sim"; echo "$T2" > "$ENTRADA"; roda --executar
confere "gh sem conseguir conferir a fila: recusa (saída 1)" 1 "$rc"
if disparou "$FAKE_ESTADO"; then falhou "sem conferir a fila não pode disparar"; else ok "sem conferir a fila não disparou"; fi

cenario e4; ENTRADA="$TMP/e4-sim"; echo "v2026.12.20-0000000" > "$ENTRADA"; roda --executar
confere "confirmação errada: saída 1" 1 "$rc"
if disparou "$FAKE_ESTADO"; then falhou "confirmação errada não pode disparar"; else ok "confirmação errada não disparou"; fi

cenario e5; ENTRADA=/dev/null roda --executar
confere "confirmação com EOF: saída 1" 1 "$rc"
if disparou "$FAKE_ESTADO"; then falhou "EOF não pode disparar"; else ok "EOF não disparou"; fi

cenario e6; ENTRADA="$TMP/e6-sim"; echo "$T2" > "$ENTRADA"; roda --executar
confere "executar até a tag aparecer: saída 0" 0 "$rc"
confere "dispara uma vez só" 1 "$(grep -c '^workflow run' "$FAKE_ESTADO/gh.log")"
contem "dispara com a tag e rollback=true" "$(cat "$FAKE_ESTADO/gh.log")" "workflow run promote.yml -f release=$T2 -f rollback=true"
contem "resumo com o cronômetro por etapa" "$saida" "aprovação"; contem "resumo: etapa de aplicação" "$saida" "aplicação"

cenario e7; export FAKE_CONCLUSAO=failure; ENTRADA="$TMP/e7-sim"; echo "$T2" > "$ENTRADA"; roda --executar
confere "promote que termina em falha: saída 1" 1 "$rc"

cenario e8; export FAKE_VERSAO_NOVA="$T3" ROLLBACK_LIMITE_S=2 ROLLBACK_INTERVALO_S=0.2; ENTRADA="$TMP/e8-sim"; echo "$T2" > "$ENTRADA"; roda --executar
confere "tag que nunca aparece no ar: saída 1 ao estourar o limite" 1 "$rc"
export ROLLBACK_INTERVALO_S=0; unset ROLLBACK_LIMITE_S

printf '\n== make rollback\n'
if command -v make > /dev/null 2>&1; then
  m0="$(make -n -C "$MAKEDIR" rollback 2>&1)"; m1="$(make -n -C "$MAKEDIR" rollback EXECUTAR=1 TAG=v2026.12.20-abc1234 2>&1)"; m2="$(make -n -C "$MAKEDIR" rollback EXECUTAR=0 2>&1)"
  contem "make rollback: chama o script" "$m0" "scripts/rollback.sh"; nao_contem "make rollback: simulação por padrão" "$m0" "--executar"
  contem "make rollback EXECUTAR=1: passa --executar" "$m1" "--executar"; contem "make rollback TAG=: passa a tag" "$m1" '--tag "$TAG"'
  nao_contem "make rollback EXECUTAR=0: não dispara" "$m2" "--executar"
else
  printf 'pulou  make não instalado\n'
fi

printf '\n%d verificações, %d falha(s)\n' "$TOTAL" "$FALHAS"
[ "$FALHAS" -eq 0 ]
