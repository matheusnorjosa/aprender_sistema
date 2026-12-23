#!/usr/bin/env bash
# rollback.sh — rollback de produção guiado. Simulação por padrão: só dispara com --executar.
# Use pelo Makefile (em v2/):
#
#   make rollback                            # simulação: mostra o que faria e o veredito
#   make rollback TAG=v2026.12.20-abc1234    # escolhe a tag (padrão: a promovida antes da atual)
#   make rollback TAG=<tag> EXECUTAR=1       # dispara de verdade; pede a tag digitada
#
# O caminho (v2/docs/DEPLOY_CHECKLIST.md §4): `gh workflow run promote.yml -f release=<tag> -f rollback=true`,
# Matheus aprova no GitHub (Environment `production`), o applier da VM01 aplica o ponteiro assinado e
# /api/version/ passa a mostrar a tag. Voltar a imagem NÃO desfaz migration: por isso o script compara as
# migrations entre a tag alvo e a atual e RECUSA se alguma não for aditiva (não existe flag para burlar).
#
# Saída: 0 = pode (simulação) ou a tag chegou ao ar (--executar); 1 = erro, bloqueio ou a tag não chegou;
#        2 = migrations em PARAR (recusado mesmo com --executar).
# Só git, gh e curl; roda dentro de um clone do repositório.
# Variáveis (ROLLBACK_*): DOMINIO, GH e CURL (trocam o binário, para o teste), INTERVALO_S, LIMITE_S.
set -euo pipefail

DOMINIO="${ROLLBACK_DOMINIO:-aprendersistema.com.br}"
GH="${ROLLBACK_GH:-gh}"
CURL="${ROLLBACK_CURL:-curl}"
INTERVALO_S="${ROLLBACK_INTERVALO_S:-10}"
LIMITE_S="${ROLLBACK_LIMITE_S:-1500}"

PADRAO_MIGRATIONS='v2/backend/apps/*/migrations/*.py'
FORMATO_TAG='^v[0-9]{4}\.[0-9]{2}\.[0-9]{2}-[0-9A-Za-z._-]+$' # o mesmo do promote.yml
PROMOCOES="" # "epoch seq tag", da mais nova para a mais antiga

erro() { printf 'ERRO: %s\n' "$*" >&2; }
aviso() { printf 'AVISO: %s\n' "$*"; }
mmss() { printf '%dm%02ds' $(($1 / 60)) $(($1 % 60)); }
hora_utc() { date -u -d "@$1" '+%d/%m %H:%M'; }
hora_fortaleza() { date -u -d "@$(($1 - 10800))" '+%d/%m %H:%M'; } # Fortaleza é UTC-3 fixo

uso() {
  echo "uso: rollback.sh [--tag <tag>] [--executar]"
  echo "     rollback.sh --so-classificar <alvo> <atual>   (só compara as migrations; sem rede)"
}

# --- migrations -------------------------------------------------------------------------------------
# Laudo das migrations entre $1 (alvo) e $2 (atual). Lista branca: CreateModel, AddField e AddIndex em
# arquivo ADICIONADO. Qualquer outra operação, e qualquer arquivo modificado, apagado ou renomeado, é PARAR.
# Saída: 0 = PODE VOLTAR, 2 = PARAR, 1 = erro.
classificar() {
  local alvo="$1" atual="$2" ref lista status arq conteudo ops op fora motivo
  local total=0 parar=0 addfield=""
  for ref in "$alvo" "$atual"; do
    if ! git rev-parse --verify --quiet "${ref}^{commit}" > /dev/null; then
      erro "não achei '$ref' neste repositório (git fetch --tags)."
      return 1
    fi
  done
  lista="$(git diff --no-renames --name-status "$alvo" "$atual" -- "$PADRAO_MIGRATIONS")" || {
    erro "git diff falhou entre $alvo e $atual."
    return 1
  }

  echo "Migrations entre $alvo (alvo) e $atual (atual):"
  while IFS=$'\t' read -r status arq; do
    [ -n "$status" ] || continue
    total=$((total + 1))
    if [ "$status" != "A" ]; then
      case "$status" in
        M) motivo="migration já aplicada foi modificada" ;;
        D) motivo="migration apagada (ou renomeada)" ;;
        *) motivo="mudança '$status' numa migration" ;;
      esac
      echo "  [PARAR] $arq: $motivo"
      parar=1
      continue
    fi
    conteudo="$(git show "$atual:$arq")"
    ops="$(printf '%s\n' "$conteudo" | grep -oE 'migrations\.[A-Z][A-Za-z]*\(' | sed -e 's/^migrations\.//' -e 's/($//' | sort -u | tr '\n' ' ')" || true
    fora=""
    for op in $ops; do
      case "$op" in CreateModel | AddField | AddIndex) ;; *) fora="${fora:+$fora, }$op" ;; esac
    done
    motivo=""
    if printf '%s\n' "$conteudo" | grep -qE '^[[:space:]]*(from|import)[[:space:]]+[A-Za-z0-9_.]*(migrations|operations)\b'; then
      motivo="importa operações direto; não consigo classificar"
    elif [ -n "$fora" ]; then
      motivo="operação fora da lista segura: $fora"
    elif [ -z "$ops" ] && ! printf '%s' "$conteudo" | tr -d '[:space:]' | grep -qF 'operations=[]'; then
      motivo="nenhuma operação reconhecida"
    fi
    if [ -n "$motivo" ]; then
      echo "  [PARAR] $arq: $motivo"
      parar=1
      continue
    fi
    ops="${ops% }"
    echo "  [ok]    $arq (${ops:-sem operações})"
    case " $ops " in *" AddField "*) addfield="${addfield:+$addfield, }$arq" ;; esac
  done <<< "$lista"

  if [ "$total" -eq 0 ]; then
    echo "  nenhuma migration mudou."
  fi
  if [ "$parar" -eq 1 ]; then
    echo "Migrations: PARAR — voltar a imagem não desfaz migration; o schema ficaria no estado novo."
    echo "  O caminho de volta é a restauração de banco: siga a faixa «Rollback de imagem não desfaz migration»"
    echo "  de v2/docs/DEPLOY_CHECKLIST.md (§4) e v2/docs/DISASTER_RECOVERY.md."
    return 2
  fi
  echo "Migrations: PODE VOLTAR — só migrations aditivas entre as duas tags (ou nenhuma)."
  if [ -n "$addfield" ]; then
    echo "  Confira à mão: AddField em $addfield."
    echo "  Coluna NOT NULL sem db_default faz o código antigo falhar ao gravar nessa tabela."
  fi
  return 0
}

# --- ponteiro e versão no ar ------------------------------------------------------------------------
ler_ponteiro() {
  git fetch --quiet origin deploy-pointer --tags || {
    erro "não consegui buscar o deploy-pointer (git fetch origin deploy-pointer --tags)."
    return 1
  }
  PROMOCOES="$(git log origin/deploy-pointer -n 60 --format='%ct %s' | awk '$2=="promote:" && $3=="seq" && $5=="->" {print $1, $4, $6}')" || true
  if [ -z "$PROMOCOES" ]; then
    erro "o deploy-pointer não tem nenhuma linha 'promote: seq N -> <tag>'."
    return 1
  fi
}

mostrar_promocoes() { # $1 = tag do ponteiro atual
  local n=0 ct seq tag marca
  echo "Últimas promoções (hora UTC e hora de Fortaleza, UTC-3):"
  while read -r ct seq tag; do
    [ "$n" -lt 6 ] || break
    marca=""
    if [ "$n" -eq 0 ] && [ "$tag" = "$1" ]; then marca="   <- ponteiro atual"; fi
    printf '  seq %-4s %-22s %s UTC = %s Fortaleza%s\n' "$seq" "$tag" "$(hora_utc "$ct")" "$(hora_fortaleza "$ct")" "$marca"
    n=$((n + 1))
  done <<< "$PROMOCOES"
}

versao_no_ar() {
  local json
  json="$("$CURL" -fsS --max-time 15 "https://$DOMINIO/api/version/")" || return 1
  printf '%s' "$json" | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'
}

# Alvo padrão: a tag distinta mais recente do ponteiro que seja anterior (ancestral) à atual.
alvo_padrao() { # $1 = atual
  local ct seq tag
  while read -r ct seq tag; do
    [ "$tag" != "$1" ] || continue
    if ! git rev-parse --verify --quiet "${tag}^{commit}" > /dev/null; then
      erro "a tag $tag do ponteiro não existe aqui (git fetch --tags); escolha com TAG=."
      return 1
    fi
    if git merge-base --is-ancestor "$tag" "$1"; then
      printf '%s' "$tag"
      return 0
    fi
  done <<< "$PROMOCOES"
  erro "nenhuma tag anterior à $1 no ponteiro; escolha com TAG=."
  return 1
}

# --- fila do promote --------------------------------------------------------------------------------
# "id status conclusão url", do run mais novo ao mais antigo (conclusão "-" quando ainda não há).
runs_promote() {
  "$GH" run list --workflow promote.yml --limit 20 --json databaseId,status,conclusion,url \
    --jq '.[] | "\(.databaseId) \(.status) \(if .conclusion == "" or .conclusion == null then "-" else .conclusion end) \(.url)"'
}

# --- disparo e acompanhamento -----------------------------------------------------------------------
# $1 = tag, $2 = maior id de run antes do disparo, $3 = SECONDS do disparo.
acompanhar() {
  local tag="$1" ultimo="$2" t0="$3" id="" st="" conc="" url="" ult_st="" linha v
  local t_run="" t_exec="" t_fim="" t_ar=""
  while :; do
    if [ $((SECONDS - t0)) -gt "$LIMITE_S" ]; then
      erro "passaram ${LIMITE_S}s e a tag $tag não chegou ao ar. O run, se existe, segue no GitHub${url:+: $url}."
      return 1
    fi
    if [ -z "$t_fim" ]; then
      linha="$(runs_promote | awk -v u="$ultimo" -v id="$id" '
        id != "" { if ($1 == id) print; next }
        $1 > u && (m == "" || $1 < m) { m = $1; l = $0 }
        END { if (id == "" && l != "") print l }')" || linha=""
      if [ -n "$linha" ]; then
        read -r id st conc url <<< "$linha"
        if [ -z "$t_run" ]; then
          t_run=$((SECONDS - t0))
          echo "[$(mmss "$t_run")] run $id criado: $url"
        fi
        if [ "$st" != "$ult_st" ]; then
          ult_st="$st"
          case "$st" in
            waiting) echo "[$(mmss $((SECONDS - t0)))] esperando a aprovação de Matheus no GitHub (Environment production)" ;;
            in_progress)
              t_exec=$((SECONDS - t0))
              echo "[$(mmss "$t_exec")] aprovado; promote em execução"
              ;;
            completed) ;;
            *) echo "[$(mmss $((SECONDS - t0)))] run $st" ;;
          esac
        fi
        if [ "$st" = "completed" ]; then
          if [ "$conc" != "success" ]; then
            erro "o promote terminou em '$conc': $url. Nada foi aplicado."
            return 1
          fi
          t_fim=$((SECONDS - t0))
          echo "[$(mmss "$t_fim")] promote concluído; esperando o applier da VM01 aplicar"
        fi
      fi
    else
      v="$(versao_no_ar 2> /dev/null)" || v=""
      if [ "$v" = "$tag" ]; then
        t_ar=$((SECONDS - t0))
        break
      fi
    fi
    sleep "$INTERVALO_S"
  done
  t_exec="${t_exec:-$t_run}"
  echo "[$(mmss "$t_ar")] /api/version/ mostra $tag"
  echo
  echo "Resumo (precisão de ~${INTERVALO_S}s):"
  echo "  disparo   : $(mmss "$t_run")  (comando até o run aparecer)"
  echo "  aprovação : $(mmss $((t_exec - t_run)))  (até o promote começar)"
  echo "  promote   : $(mmss $((t_fim - t_exec)))"
  echo "  aplicação : $(mmss $((t_ar - t_fim)))  (applier da VM01 até /api/version/)"
  echo "  total     : $(mmss "$t_ar")"
}

disparar() { # $1 = tag
  local tag="$1" resposta="" ultimo
  printf '\nPara disparar o rollback, digite a tag (%s): ' "$tag"
  read -r resposta || {
    echo
    erro "sem resposta (EOF); nada foi disparado."
    return 1
  }
  if [ "$resposta" != "$tag" ]; then
    erro "a tag digitada não confere; nada foi disparado."
    return 1
  fi
  ultimo="$(runs_promote | awk '$1 > m { m = $1 } END { printf "%.0f\n", m }')" || {
    erro "não consegui listar os runs do promote; nada foi disparado."
    return 1
  }
  local t0=$SECONDS
  "$GH" workflow run promote.yml -f "release=$tag" -f rollback=true || {
    erro "gh workflow run falhou."
    return 1
  }
  echo "Disparado. Acompanhando (limite de ${LIMITE_S}s)..."
  acompanhar "$tag" "$ultimo" "$t0"
}

# --- fluxo principal --------------------------------------------------------------------------------
main() {
  local executar=0 tag="" topo no_ar atual alvo rc=0 ativos bloqueio=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --executar) executar=1 ;;
      --tag)
        [ $# -ge 2 ] || { uso; return 1; }
        tag="$2"
        shift
        ;;
      --so-classificar)
        [ $# -eq 3 ] || { uso; return 1; }
        classificar "$2" "$3" || rc=$?
        return "$rc"
        ;;
      -h | --help) uso; return 0 ;;
      *) uso; return 1 ;;
    esac
    shift
  done

  if [ -n "$tag" ] && ! printf '%s' "$tag" | grep -Eq "$FORMATO_TAG"; then
    erro "formato de tag inválido: '$tag' (esperado vYYYY.MM.DD-<sha7>)."
    return 1
  fi
  ler_ponteiro || return 1
  topo="$(printf '%s\n' "$PROMOCOES" | awk 'NR == 1 {print $3}')"
  no_ar="$(versao_no_ar 2> /dev/null)" || no_ar=""

  echo "Produção agora"
  echo "  /api/version/ ($DOMINIO): ${no_ar:-sem resposta}"
  echo "  ponteiro (deploy-pointer): $topo"
  if [ -z "$no_ar" ]; then
    aviso "a versão no ar não respondeu; usando a última tag do ponteiro como atual."
  elif [ "$no_ar" != "$topo" ]; then
    aviso "DIVERGÊNCIA: no ar $no_ar, ponteiro $topo (o applier ainda não aplicou, ou falhou)."
    aviso "O schema pode estar no estado do ponteiro; as migrations são comparadas contra ele."
  fi
  atual="$topo"
  echo
  mostrar_promocoes "$topo"
  echo

  if [ -n "$tag" ]; then
    alvo="$tag"
    if [ "$alvo" = "$atual" ]; then
      erro "a tag $alvo já é a atual."
      return 1
    fi
    if ! git rev-parse --verify --quiet "${alvo}^{commit}" > /dev/null; then
      erro "a tag $alvo não existe neste clone (git fetch --tags)."
      return 1
    fi
    if ! git merge-base --is-ancestor "$alvo" "$atual"; then
      erro "a tag $alvo não é anterior à atual ($atual); isso seria avançar, não voltar."
      return 1
    fi
    if ! printf '%s\n' "$PROMOCOES" | awk -v t="$alvo" '$3 == t {achou = 1} END {exit !achou}'; then
      aviso "$alvo nunca esteve em produção (não consta no deploy-pointer): o promote vai exigir a CI noturna verde nesse commit."
    fi
  else
    alvo="$(alvo_padrao "$atual")" || return 1
  fi
  echo "Alvo do rollback: $alvo"
  echo

  classificar "$alvo" "$atual" || rc=$?
  [ "$rc" -ne 1 ] || return 1
  echo

  ativos="$(runs_promote)" || ativos="ERRO"
  if [ "$ativos" = "ERRO" ]; then
    echo "Fila do promote: não consegui conferir (gh run list falhou; gh autenticado?)."
    bloqueio="não consegui conferir a fila do promote"
  else
    ativos="$(printf '%s\n' "$ativos" | awk '$2 != "completed" && NF {print "  run " $1 " (" $2 "): " $4}')"
    if [ -n "$ativos" ]; then
      echo "Fila do promote: HÁ PROMOTE ESPERANDO ou em andamento; a fila é serial e um promote antigo esperando trava o novo."
      echo "$ativos"
      echo "  Aprove ou cancele esse run antes."
      bloqueio="há promote esperando ou em andamento"
    else
      echo "Fila do promote: livre."
    fi
  fi
  echo

  echo "Lembrete (não conferido aqui):"
  echo "  - o applier só aplica com backup de banco de menos de 28 h e de ao menos 1 KB; sem isso ele recusa."
  echo "  - quem aprova é Matheus, no GitHub (Environment production)."
  echo "  - se a volta cruza o DEF-32 (pedido de operação no Google), siga a regra do DEPLOY_CHECKLIST.md §4."
  echo
  echo "Comando que rodaria:"
  echo "  gh workflow run promote.yml -f release=$alvo -f rollback=true"
  echo

  if [ "$rc" -eq 2 ]; then
    echo "VEREDITO: RECUSADO — migrations em PARAR. Nada foi disparado, nem com --executar."
    return 2
  fi
  if [ -n "$bloqueio" ]; then
    if [ "$executar" -eq 1 ]; then
      echo "VEREDITO: RECUSADO — $bloqueio. Nada foi disparado."
    else
      echo "VEREDITO: NÃO PODE DISPARAR AGORA — $bloqueio. Nada foi disparado."
    fi
    return 1
  fi
  if [ "$executar" -eq 0 ]; then
    echo "VEREDITO: PODE DISPARAR. Simulação: nada foi disparado. Para disparar: make rollback TAG=$alvo EXECUTAR=1"
    return 0
  fi
  disparar "$alvo"
}

main "$@"
