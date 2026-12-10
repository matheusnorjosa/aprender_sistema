/**
 * Tela 1 · Painel do Comitê de Satisfação (DADOS SIMULADOS), no desenho V3 (v3_p02; especificação de fidelidade de
 * 02/12/2026, T1-01 a T1-17 e N1 a N10). As zonas, na ordem do desenho: Z1 o ciclo, o tipo de Comitê, a fase, o
 * contador e "Publicar Semáforo"; Z5 a faixa do vermelho imediato; Z2 os números; Z3 os filtros e o "Exportar"; Z4 os
 * municípios agrupados pela cor sugerida, em 3 colunas; Z6 a decisão do município escolhido.
 *
 * Confirmar a cor é separado de publicar: "Publicar Semáforo" só acende com todas as cores do Comitê em curso
 * confirmadas, e as tarefas nascem na publicação (o vermelho imediato continua mudando a cor na hora). No extraordinário,
 * só os convocados (P9). A gestora pedagógica e a Líder só leem (D4).
 *
 * As fases do ciclo (PR D; `fases.ts`): em consolidação, a SPE aperta "Conferi: abrir o Comitê" (pergunta 8), e só aí
 * o Comitê confirma as cores; publicado, nada mais se edita. O extraordinário vale em qualquer fase, para os convocados.
 *
 * Arranjo (A6 e 4.2): com o painel largo, as 3 colunas e a Z6 lado a lado; com o painel estreito, a Z6 desce para baixo
 * das colunas (`integra.css`, pela largura do painel); abaixo de 768 px, uma coluna, e a Z6 abre logo abaixo do cartão.
 */
import { Fragment, useEffect, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Button, Grid } from 'antd';

import { CLASSE_CAMPO, formatarDia } from '../ica/componentes/estilos';
import { baixarCsv } from '../ica/exportar';
import MarcaMunicipioInativo, { MarcaInativoNoControle } from '../MarcaMunicipioInativo';
import { VISUAL_SEMAFORO, type TomSemaforo } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import {
  Bolinha,
  BotaoPrincipal,
  ComoLerEstaTela,
  Exportar,
  LinhaDeFiltros,
  PilulaCor,
  Selo,
  SeloNeutro,
  SeloPrazo,
  Tendencia,
} from './componentes/PecasDoDesenho';
import { NO_COMECO, nomeDoCiclo, ordenarFila, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { diaDaConsolidacao, ROTULO_FASE } from './fases';
import { RAIZ, usePerfil } from './navegacao';
import type { Parametros } from './parametros';
import { estadoDaTarefa, JANELA_DAS_OCORRENCIAS, lista, mudancaEntreCiclos, ROTULO_COR, tarefaAberta } from './regras';
import { corConfirmada, useSemaforoDemo, type FaseCiclo, type FaseDaDemonstracao } from './SemaforoDemoContext';
import type { AvaliacaoIndicador, ChaveTarefa, Cor, Indicador, MotivoCor, ResultadoCor, TarefaResposta } from './tipos';
import type { EstadoDaFicha } from './voltarDaFicha';

const { tons } = VISUAL_SEMAFORO;
const CINZA = VISUAL_SEMAFORO.textoCabecalho;

/** A fila de decisão: o vermelho primeiro (T1-08). */
const COLUNAS: readonly Cor[] = ['vermelho', 'amarelo', 'verde'];

const ID_DECISAO = 'comite-decisao';
const ID_TITULO_DECISAO = 'comite-decisao-titulo';
const ID_AVISO = 'comite-aviso';
const idDoCartao = (m: MunicipioSemaforo): string => `comite-cartao-${m.id}`;

/** O tom do selo de cada fase (T1-03: "Fase: em Comitê" em amarelo); o texto é o `ROTULO_FASE`. */
const TOM_DA_FASE: Record<FaseCiclo, TomSemaforo> = { aberto: 'neutro', consolidacao: 'neutro', comite: 'amarelo', publicado: 'verde' };

/** "Regra: …" na Z6 (T1-12). */
const REGRA: Record<MotivoCor, string> = {
  indicador_vermelho: 'vermelho imediato',
  tres_amarelos: 'vermelho por acúmulo',
  pior_indicador: 'pior indicador',
  em_recuperacao: 'em recuperação',
  sem_alerta: 'todos verdes',
  // O ciclo ainda não fechou e nada piorou: vale a cor publicada (motor de hoje; o Comitê vem depois do ciclo no B2).
  ciclo_em_andamento: 'cor publicada mantida até o ciclo fechar',
};

/** Os 5 indicadores na Z6, com o texto do desenho (T1-13). */
const NA_DECISAO: Record<Indicador, string> = {
  media_pesquisa: 'Média da pesquisa',
  nps: 'NPS do articulador',
  cronograma: 'Cronograma cumprido',
  // I4 do plano de 02/12: 3 meses até o fim do ciclo; o rótulo acompanha a janela (`JANELA_DAS_OCORRENCIAS`), como na Tela 11.
  ocorrencias: `Ocorrências ${JANELA_DAS_OCORRENCIAS.nome}`,
  resposta_pesquisa: 'Resposta à pesquisa',
};

/** Os indicadores na ordem do desenho, para a planilha. */
const INDICADORES = Object.keys(NA_DECISAO) as Indicador[];

/** O I5 em texto, como na Tela 11 (T11-03). */
const RESPOSTA: Record<Cor, string> = { verde: 'respondeu', amarelo: '1 ciclo sem resposta', vermelho: '2 ciclos seguidos' };

const NO_CARTAO: Partial<Record<Indicador, string>> = {
  media_pesquisa: 'Média',
  nps: 'NPS',
  cronograma: 'Cronograma',
  ocorrencias: 'Ocorrências:',
};

/** O indicador que definiu a cor, no cartão: "NPS 5,80", "Ocorrências: 1 leve", "sem resposta em 2 ciclos". */
function noCartao(a: AvaliacaoIndicador): string {
  if (a.indicador === 'resposta_pesquisa') return a.cor === 'vermelho' ? 'sem resposta em 2 ciclos' : 'sem resposta no ciclo';
  const nome = NO_CARTAO[a.indicador];
  return nome ? `${nome} ${a.texto}` : a.texto;
}

/**
 * Na faixa Z5, a regra que o indicador em vermelho quebrou, como no desenho ("NPS abaixo de 7"). O indicador que já
 * saiu do vermelho (o NPS que subiu para amarelo com outra resposta) vem com o valor, como no cartão; as ocorrências,
 * só com o texto ("1 reclamação"); a resposta, como no cartão.
 */
function quebrou(a: AvaliacaoIndicador, p: Parametros): string {
  const i = a.indicador;
  if (i === 'ocorrencias') return a.texto;
  if (a.cor !== 'vermelho' || i === 'resposta_pesquisa') return noCartao(a);
  // O limite do ciclo aberto, com os parâmetros da Tela 11.
  const limite = p.faixas[i].amarelo.toLocaleString('pt-BR');
  return `${NO_CARTAO[i] ?? ''} abaixo de ${limite}${i === 'cronograma' ? '%' : ''}`;
}

const decisivos = (r: ResultadoCor): string =>
  r.avaliacoes
    .filter((a) => r.decisivos.includes(a.indicador))
    .map(noCartao)
    .join(' · ');

interface Linha {
  m: MunicipioSemaforo;
  s: SituacaoMunicipio;
  /** A cor sugerida agora. */
  r: ResultadoCor;
  /** A cor publicada no ciclo anterior (base da tendência). */
  anterior: Cor | null;
  confirmada: Cor | null;
}

/**
 * A cor que vale: a confirmada (ou publicada) pelo Comitê, ou a sugerida enquanto falta confirmar. Só para a seta (a do
 * cartão, o ▲/▼ da Z2 e a "Mudança" da planilha): os números da Z2, as colunas e o filtro Cor contam a sugerida, como no
 * desenho (T1-06 e T1-08 com os mesmos números).
 */
const corFinal = (l: Linha): Cor => l.confirmada ?? l.r.cor;

/**
 * Com o ciclo aberto, a cor mantida vem do ciclo que a publicou: o número do ciclo e o que a definiu lá ("5" e
 * "NPS 5,80"). `null` quando o Comitê publicou outra cor que não a sugerida, ou a sugerida não teve indicador em alerta.
 * O Comitê julgar o ciclo fechado é do PR D e do B2 (Para validar, "A Tela 1 com o ciclo ainda aberto").
 */
function doCicloQuePublicou(s: SituacaoMunicipio): { ciclo: string; texto: string } | null {
  const c = s.ciclos
    .slice(0, -1)
    .filter((x) => x.decisao !== null)
    .at(-1);
  if (!c || c.decisao?.cor_publicada !== c.resultado.cor) return null;
  const r = c.resultado;
  const texto =
    r.motivo === 'tres_amarelos' ? `${r.decisivos.length} indicadores em amarelo` : r.motivo === 'em_recuperacao' ? 'em recuperação' : decisivos(r);
  return texto ? { ciclo: c.ciclo.split('.')[1] ?? c.ciclo, texto } : null;
}

/**
 * Os indicadores fora da regra, separados como o d3 p10 separa: o "pendente" (o I3 até o relatório do ciclo, o I5 com a
 * pesquisa enviada e no prazo) não é "sem dado". `'1 pendente'`, `'2 sem dado'`, `'2 pendentes · 2 sem dado'`.
 */
function foraDaRegra(r: ResultadoCor): string {
  const pendentes = r.avaliacoes.filter((a) => a.pendente === true).length;
  const semDado = r.sem_dado.length - pendentes;
  return [pendentes > 0 ? `${pendentes} ${pendentes === 1 ? 'pendente' : 'pendentes'}` : '', semDado > 0 ? `${semDado} sem dado` : '']
    .filter(Boolean)
    .join(' · ');
}

/**
 * O motivo da cor no cartão (T1-09), nas palavras do desenho: cada cartão diz o indicador que definiu a cor. "Todos
 * verdes" só quando é verdade: com os 5 indicadores verdes ("Todos verdes no ciclo" fica para o "em recuperação", como o
 * Município E do desenho).
 */
function motivo({ r, s }: Linha): string {
  if (r.motivo === 'indicador_vermelho') return `${decisivos(r)} · vermelho imediato`;
  if (r.motivo === 'tres_amarelos') return `${r.decisivos.length} indicadores em amarelo`;
  if (r.decisivos.length > 0) return decisivos(r);
  if (r.motivo === 'ciclo_em_andamento' && !r.em_recuperacao) {
    const publicou = doCicloQuePublicou(s);
    return publicou ? `Ciclo ${publicou.ciclo}: ${publicou.texto} · cor mantida até o ciclo fechar` : REGRA.ciclo_em_andamento;
  }
  if (r.sem_dado.length > 0) return `Sem alerta · ${foraDaRegra(r)}`;
  return r.em_recuperacao ? 'Todos verdes no ciclo' : 'Todos os indicadores verdes';
}

/** "Regra: …" na Z6 e na planilha (T1-12). O ciclo limpo é "todos os indicadores com dado em verde" (V2 p13). */
function regra({ r, s }: Linha): string {
  if (r.em_recuperacao) return 'em recuperação';
  if (r.motivo === 'sem_alerta' && r.sem_dado.length > 0) return `todos verdes com dado (${foraDaRegra(r)})`;
  const publicou = r.motivo === 'ciclo_em_andamento' && r.decisivos.length === 0 ? doCicloQuePublicou(s) : null;
  return publicou ? `${REGRA.ciclo_em_andamento} (ciclo ${publicou.ciclo}: ${publicou.texto})` : REGRA[r.motivo];
}

type ChaveFiltro = 'gestora' | 'coordenador' | 'projeto' | 'uf' | 'cor';

/** O recorte guardado no endereço (N4: "Voltar ao Comitê", depois da Ficha, devolve a fila como estava). */
const lerFiltros = (b: URLSearchParams): Record<ChaveFiltro, string> => ({
  gestora: b.get('gestora') ?? '',
  coordenador: b.get('coordenador') ?? '',
  projeto: b.get('projeto') ?? '',
  uf: b.get('uf') ?? '',
  cor: b.get('cor') ?? '',
});

/** A busca do endereço com o recorte e o município escolhido: a mesma no endereço (`guardar`) e na volta da Ficha. */
function buscaDoComite(f: Record<ChaveFiltro, string>, municipio: number | null): URLSearchParams {
  const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== ''));
  if (municipio !== null) p.set('municipio', String(municipio));
  return p;
}

function passa(l: Linha, f: Record<ChaveFiltro, string>): boolean {
  return (
    (f.gestora === '' || String(l.m.gestora_referencia) === f.gestora) &&
    (f.coordenador === '' || l.m.projetos.some((p) => String(p.coordenador) === f.coordenador)) &&
    (f.projeto === '' || l.m.projetos.some((p) => p.nome === f.projeto)) &&
    (f.uf === '' || l.m.uf === f.uf) &&
    (f.cor === '' || l.r.cor === f.cor)
  );
}

const porNome = (a: string, b: string): number => a.localeCompare(b, 'pt-BR');

/** O nome curto da tarefa no cartão, como no desenho ("contato 48 h vence hoje", "plano de ação em 15 dias"). */
const TAREFA_CURTA: Record<Exclude<ChaveTarefa, 'contato_48h'>, string> = {
  contato_articulador: 'contato com o articulador',
  observacao_formacao: 'observação de formação',
  reuniao_secretaria: 'reunião com a Secretaria',
  plano_acao: 'plano de ação',
  devolutiva: 'devolutiva',
  visita_tecnica: 'visita técnica',
  acompanhamento_quinzenal: 'acompanhamento quinzenal',
  acompanhar_comite: 'acompanhar no Comitê',
};

/** O desenho mostra o prazo cinza só quando ele está perto ("plano de ação em 15 dias"). */
const PRAZO_PERTO = 15;

/**
 * O selo da tarefa aberta de prazo mais perto (T1-09): a que vence hoje ou venceu, na cor do prazo; a que vence em até
 * 15 dias, cinza, com os dias que faltam. Mais longe que isso, o cartão fica sem selo, como os amarelos do desenho.
 */
function seloDaTarefa(tarefas: readonly TarefaResposta[], hoje: string, p: Parametros): JSX.Element | null {
  const tarefa = tarefas.filter(tarefaAberta).sort((a, b) => a.prazo_em.localeCompare(b.prazo_em))[0];
  if (!tarefa) return null;
  // O contato do vermelho leva o número no nome: o salvo na Tela 11.
  const nome = tarefa.chave === 'contato_48h' ? `contato ${p.prazos_tarefas.contato_48h.valor} h` : TAREFA_CURTA[tarefa.chave];
  const estado = estadoDaTarefa(tarefa, hoje);
  if (estado === 'vence_hoje') return <SeloPrazo situacao="vence_hoje">{`${nome} vence hoje`}</SeloPrazo>;
  if (estado === 'vencida') return <SeloPrazo situacao="vencida">{`${nome} vencida`}</SeloPrazo>;
  const dias = Math.round((Date.parse(tarefa.prazo_em) - Date.parse(hoje)) / 86_400_000);
  if (dias > PRAZO_PERTO) return null;
  return <SeloNeutro>{`${nome} em ${dias === 1 ? '1 dia' : `${dias} dias`}`}</SeloNeutro>;
}

/** O "●" com a altura dos algarismos, como no desenho (a mesma conta da `PilulaCor`). */
const BOLINHA_GRANDE = 'text-[1.6em] leading-[0]';

/** L10: o número grande, com o rótulo embaixo; nas cores, o fundo e a bolinha da cor (T1-06). */
function Numero({ cor, rotulo, largo = false, children }: { cor?: Cor; rotulo: string; largo?: boolean; children: ReactNode }): JSX.Element {
  const tom = cor ? tons[cor] : null;
  return (
    <li
      // `largo`: no celular, o "▲ 0 · ▼ 2" ocupa a linha toda, sem quebrar.
      className={`min-w-0 rounded-[10px] border border-solid px-4 py-2.5 ${largo ? 'col-span-2 md:col-span-1' : ''}`}
      style={{ background: tom?.fundo ?? '#fff', borderColor: tom?.fundo ?? VISUAL_SEMAFORO.borda }}
    >
      <span className="block text-[28px] font-bold leading-tight tabular-nums" style={{ color: tom?.texto ?? '#1f1f1f' }}>
        {cor && (
          <>
            <span aria-hidden="true" className={BOLINHA_GRANDE}>
              ●
            </span>{' '}
          </>
        )}
        {children}
      </span>{' '}
      <span className="block" style={{ color: tom?.texto ?? CINZA }}>
        {rotulo}
      </span>
    </li>
  );
}

/** O valor na Z6 e na planilha: "1 reclamação", "92,00%", "respondeu". */
const valorDoIndicador = (a: AvaliacaoIndicador, cor: Cor): string => (a.indicador === 'resposta_pesquisa' ? RESPOSTA[cor] : a.texto);

/** O indicador na planilha, como na Z6: "1 reclamação · vermelho", "Pendente" (o I3 do d3 p10), "Sem dado". */
const naPlanilha = (a: AvaliacaoIndicador | undefined): string =>
  !a ? 'Sem dado' : a.pendente ? 'Pendente' : a.cor === 'sem_dado' ? 'Sem dado' : `${valorDoIndicador(a, a.cor)} · ${ROTULO_COR[a.cor].toLowerCase()}`;

/**
 * A cor de cada indicador na Z6: o valor numa pílula da cor (T1-13), com o nome da cor escrito ao lado, como o "●" da A1:
 * quem não distingue o vermelho do verde lê a cor (WCAG 1.4.1). Exceção ao desenho registrada na Para validar.
 */
function ValorNaDecisao({ a }: { a: AvaliacaoIndicador }): JSX.Element {
  if (a.cor === 'sem_dado') return <PilulaCor cor="sem_dado" pendente={a.pendente === true} />;
  return (
    <Selo tom={a.cor}>
      <span className="tabular-nums">{valorDoIndicador(a, a.cor)}</span>
      <span className="font-normal"> · {ROTULO_COR[a.cor].toLowerCase()}</span>
    </Selo>
  );
}

interface DecisaoProps {
  l: Linha;
  /** A justificativa já gravada: a da confirmação deste Comitê ou a da cor publicada neste ciclo. */
  justificativaInicial: string;
  /** Pode confirmar a cor (SPE, com o Comitê em curso). */
  editavel: boolean;
  publicada: boolean;
  /** No celular, a decisão fica dentro da coluna. */
  celular: boolean;
  /** Devolve os erros; vazio = confirmada. */
  aoConfirmar: (cor: Cor, justificativa: string) => string[];
  /** O `state` dos links para a Ficha: a volta ao Comitê com o recorte e o município escolhido. */
  estadoDaFicha: EstadoDaFicha;
}

/** Os links de "Evidências:" não quebram no meio, como no desenho. Estilo, e não classe: o link sem classe ganha a cor e o
 * sublinhado do desenho (`integra.css`). */
const SEM_QUEBRA = { whiteSpace: 'nowrap' } as const;

/** Z6: a decisão do município escolhido (T1-12 a T1-16). */
function Decisao({ l, justificativaInicial, editavel, publicada, celular, aoConfirmar, estadoDaFicha }: DecisaoProps): JSX.Element {
  const [cor, setCor] = useState<Cor>(l.confirmada ?? l.r.cor);
  const [justificativa, setJustificativa] = useState(justificativaInicial);
  const [erros, setErros] = useState<string[]>([]);
  const campo = useRef<HTMLTextAreaElement>(null);
  // Cada envio com erro leva o foco ao campo, que lê o erro (aria-describedby): no 2º envio, o alerta não muda e o
  // leitor de tela ficava calado. Cada envio cria uma lista nova, e o efeito roda de novo.
  useEffect(() => {
    if (erros.length > 0) campo.current?.focus();
  }, [erros]);
  const ficha = `${RAIZ}/municipio/${l.m.id}`;
  // Dentro da coluna (h3), no celular, o título desce um nível: os cartões seguintes não ficam embaixo da decisão.
  const Titulo = celular ? 'h4' : 'h3';
  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    setErros(aoConfirmar(cor, justificativa));
  };
  const fio = <hr className="my-3 border-0 border-t border-solid" style={{ borderColor: VISUAL_SEMAFORO.borda }} />;
  return (
    <section
      id={ID_DECISAO}
      aria-labelledby={ID_TITULO_DECISAO}
      className="sem-comite-decisao min-w-0 rounded-xl border-2 border-solid bg-white p-4 sm:p-5"
      style={{ borderColor: VISUAL_SEMAFORO.destaque }}
    >
      {/* h3: a Z6 fica dentro da Z4 (h2), ao lado das colunas (h3); no celular, h4, dentro da coluna. */}
      <Titulo id={ID_TITULO_DECISAO} tabIndex={-1} className="m-0 flex items-center gap-2 text-lg font-bold">
        <Bolinha numero={6} />{' '}
        <span>
          Decisão ·{' '}
          <Link to={ficha} state={estadoDaFicha}>
            {nomeDoMunicipio(l.m)}
          </Link>
          <MarcaMunicipioInativo nome={l.m.nome} uf={l.m.uf} />
        </span>
      </Titulo>
      <p className="m-0 mt-3 text-sm" style={{ color: CINZA }}>
        Cor sugerida pelo sistema
      </p>
      <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <PilulaCor cor={l.r.cor} />{' '}
        <span className="text-sm" style={{ color: CINZA }}>
          Regra: {regra(l)}
        </span>
      </p>
      {fio}
      {/* `list-none` tira a lista do VoiceOver no Safari; o `role="list"` a devolve (como nas outras listas da tela). */}
      <ul role="list" aria-label="Indicadores" className="m-0 list-none space-y-1.5 p-0">
        {l.r.avaliacoes.map((a) => (
          <li key={a.indicador} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            {/* Uma linha por indicador, com o valor à direita, como no desenho: sem espaço, quebra o rótulo, não a pílula.
                O rótulo não encolhe abaixo da palavra mais longa (sem `min-w-0`): com o espaçamento da WCAG 1.4.12,
                "Ocorrências" passava por cima da pílula. Se nem a palavra cabe ao lado dela, a pílula desce, à direita. */}
            <span className="flex-1">{NA_DECISAO[a.indicador]}</span>
            <span className="ml-auto shrink-0 text-right">
              <ValorNaDecisao a={a} />
            </span>
          </li>
        ))}
      </ul>
      {fio}
      <p className="m-0 text-sm" style={{ color: CINZA }}>
        <span>Evidências:</span>{' '}
        <Link to={`${ficha}?aba=escutas`} state={estadoDaFicha} style={SEM_QUEBRA}>
          ata da escuta
        </Link>
        {' · '}
        <Link to={`${ficha}?aba=observacoes`} state={estadoDaFicha} style={SEM_QUEBRA}>
          observação de formação
        </Link>
        {' · '}
        <Link to={ficha} state={estadoDaFicha} style={SEM_QUEBRA}>
          ficha completa
        </Link>
      </p>
      {editavel ? (
        <form noValidate onSubmit={enviar} className="mt-4">
          <fieldset className="m-0 border-0 p-0">
            <legend className="p-0 font-semibold">Cor confirmada</legend>
            {/* O cartão já confirmado não abre igual a um pendente; o botão fica para quem quiser mudar a cor. */}
            {l.confirmada && (
              <p className="m-0 text-sm" style={{ color: CINZA }}>
                {publicada ? 'Já publicada neste ciclo' : 'Já confirmada neste Comitê'}: {ROTULO_COR[l.confirmada]}.
              </p>
            )}
            <div className="flex flex-wrap gap-x-5">
              {(['verde', 'amarelo', 'vermelho'] as const).map((c) => (
                <label key={c} className="flex min-h-10 cursor-pointer items-center gap-2">
                  <input type="radio" name="comite-cor" value={c} checked={cor === c} onChange={() => setCor(c)} className="size-4" />
                  {ROTULO_COR[c]}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="comite-justificativa" className="mt-2 block font-semibold">
            Justificativa
          </label>
          <p id="comite-justificativa-ajuda" className="m-0 text-sm" style={{ color: CINZA }}>
            obrigatória só se a cor mudar
          </p>
          <textarea
            ref={campo}
            id="comite-justificativa"
            rows={2}
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            aria-invalid={erros.length > 0 || undefined}
            aria-describedby={erros.length > 0 ? 'comite-justificativa-ajuda comite-justificativa-erro' : 'comite-justificativa-ajuda'}
            className={`${CLASSE_CAMPO} mt-1.5`}
          />
          {erros.length > 0 && (
            <p id="comite-justificativa-erro" role="alert" className="m-0 mt-1 text-sm font-semibold" style={{ color: tons.vermelho.texto }}>
              {erros.join(' ')}
            </p>
          )}
          <div className="mt-4">
            <BotaoPrincipal htmlType="submit" block>
              Confirmar cor
            </BotaoPrincipal>
          </div>
        </form>
      ) : (
        <>
          <p className="m-0 mt-4">
            {l.confirmada ? (
              <>
                {publicada ? 'Cor publicada:' : 'Cor confirmada:'} <PilulaCor cor={l.confirmada} />
              </>
            ) : (
              'Ainda sem cor confirmada neste ciclo.'
            )}
          </p>
          {/* O "e por quê?" da tela (V2 p17): quem só lê vê por que o Comitê mudou a cor sugerida. */}
          {justificativaInicial && <p className="m-0 mt-1 text-sm">Justificativa: {justificativaInicial}</p>}
        </>
      )}
    </section>
  );
}

/** "Publicar Semáforo" desabilitado, como no desenho: verde-claro com o texto branco (controle desabilitado; 4.1). */
const PUBLICAR_DESABILITADO = { background: '#b8dcc4', borderColor: '#b8dcc4', color: '#fff', cursor: 'not-allowed' };

export default function Comite(): JSX.Element {
  const {
    dados,
    situacoes,
    fase,
    conferencia,
    conferirComite,
    confirmacoes,
    convocados,
    confirmarCor,
    publicarSemaforo,
    convocarExtraordinario,
    parametros,
  } = useSemaforoDemo();
  const { perfil } = usePerfil();
  // D4: a gestora pedagógica e a Líder só leem.
  const podeDecidir = perfil.chave === 'spe';
  const celular = Grid.useBreakpoint().md === false;
  // O recorte e o município escolhido moram no estado (a tela responde na hora) e ficam também no endereço (`guardar`):
  // "Voltar ao Comitê", depois da Ficha, volta ao lugar na fila (N4).
  const [busca, setBusca] = useSearchParams();
  const { key, pathname } = useLocation();
  const [filtros, setFiltros] = useState(() => lerFiltros(busca));
  const [abertas, setAbertas] = useState<readonly Cor[]>([]);
  // O município que veio no endereço ao abrir a tela (a volta da Ficha) e se a página acabou de abrir (endereço
  // digitado ou colado: a `key` "default" do React Router).
  const [doEndereco] = useState(() => Number(busca.get('municipio')) || null);
  const [primeiraAbertura] = useState(key === 'default');
  const [escolhido, setEscolhido] = useState<number | null>(doEndereco);
  const [aviso, setAviso] = useState('');
  // WCAG 4.1.3: depois de trocar um filtro, o leitor de tela ouve quantos municípios ficaram (região viva sem a caixa
  // verde do aviso).
  const [filtrou, setFiltrou] = useState(false);
  // Id do elemento que recebe o foco depois da próxima pintura (a decisão, o primeiro cartão que apareceu).
  const [foco, setFoco] = useState<string | null>(null);

  useEffect(() => {
    if (foco === null) return;
    document.getElementById(foco)?.focus();
    setFoco(null);
  }, [foco]);

  // N4: de volta da Ficha (pelo "Voltar ao Comitê" ou pelo "voltar" do navegador), o foco vai ao cartão escolhido, e a
  // página rola até ele. Num quadro depois, porque o `useTopoAoTrocarDeTela` (IntegraLayout) é efeito do pai: roda
  // depois deste, leva a página ao topo e o foco ao h1. Na primeira abertura da página, o foco fica onde está.
  useEffect(() => {
    if (doEndereco === null || primeiraAbertura) return;
    const quadro = requestAnimationFrame(() => document.getElementById(`comite-cartao-${doEndereco}`)?.focus());
    return () => cancelAnimationFrame(quadro);
  }, [doEndereco, primeiraAbertura]);

  // Sem nada no endereço ("Comitê" no menu), a tela volta ao começo, como o endereço diz. O `guardar` só deixa o
  // endereço vazio com o recorte já vazio e sem município escolhido.
  useEffect(() => {
    if (busca.toString() !== '') return;
    setFiltros(lerFiltros(busca));
    setEscolhido(null);
  }, [busca]);

  const hoje = dados.data_referencia;
  const ciclo = dados.ciclo_atual;
  // d3 p16: aberto e em consolidação, o Comitê ainda não confirmou nada (as confirmações do começo da demonstração só
  // aparecem depois do "Conferi"); vale só a cor já publicada no ciclo.
  const antesDoComite = convocados === null && (fase === 'aberto' || fase === 'consolidacao');
  const linhas: Linha[] = situacoes.map((s, i) => {
    const n = s.ciclos.length;
    return {
      m: dados.municipios[i]!,
      s,
      r: s.ciclos[n - 1]!.resultado,
      anterior: s.ciclos[n - 2]?.decisao?.cor_publicada ?? null,
      confirmada: corConfirmada(s, antesDoComite ? {} : confirmacoes),
    };
  });
  // A ordem da fila, como no desenho (`ordenarFila`, a mesma do começo da demonstração). O Comitê em curso: o ciclo
  // inteiro no ordinário, só os convocados no extraordinário (P9).
  const porMunicipio = new Map(linhas.map((l) => [l.m.id, l]));
  const todas = ordenarFila(dados, situacoes, (id) => nomeDoMunicipio(porMunicipio.get(id)!.m))
    .map((s) => porMunicipio.get(s.municipio)!)
    .filter((l) => convocados === null || convocados.includes(l.m.id));
  const opcoes: Record<ChaveFiltro, readonly (readonly [string, string])[]> = {
    gestora: dados.pessoas
      .filter((p) => dados.municipios.some((m) => m.gestora_referencia === p.id))
      .sort((a, b) => porNome(a.nome, b.nome))
      .map((p) => [String(p.id), p.nome] as const),
    coordenador: dados.coordenadores
      .filter((c) => dados.municipios.some((m) => m.projetos.some((p) => p.coordenador === c.id)))
      .sort((a, b) => porNome(a.nome, b.nome))
      .map((c) => [String(c.id), c.nome] as const),
    projeto: [...new Set(dados.municipios.flatMap((m) => m.projetos.map((p) => p.nome)))].sort(porNome).map((p) => [p, p] as const),
    uf: [...new Set(dados.municipios.map((m) => m.uf))].sort(porNome).map((uf) => [uf, uf] as const),
    cor: COLUNAS.map((c) => [c, ROTULO_COR[c]] as const),
  };
  // O valor do endereço que não está entre as opções (link antigo, projeto que mudou de nome) não recorta: vale o
  // "Todas" que a lista mostra.
  const valendo = Object.fromEntries(
    Object.entries(filtros).map(([k, v]) => [k, opcoes[k as ChaveFiltro].some(([x]) => x === v) ? v : '']),
  ) as Record<ChaveFiltro, string>;
  const recorte = todas.filter((l) => passa(l, valendo));
  const daCor = (cor: Cor): Linha[] => recorte.filter((l) => l.r.cor === cor);
  // A coluna aberta no "+ N municípios", ou a do município que veio no endereço quando ele está depois dos 3 primeiros
  // (N4). O de agora não conta: escolher o 1º cartão fecharia a coluna debaixo da pessoa.
  const aberta = (cor: Cor): boolean => abertas.includes(cor) || daCor(cor).findIndex((l) => l.m.id === doEndereco) >= NO_COMECO;
  const mostradas = COLUNAS.flatMap((c) => (aberta(c) ? daCor(c) : daCor(c).slice(0, NO_COMECO)));
  // O primeiro da fila já vem escolhido, como no desenho; no celular, a decisão só abre no toque.
  const selecionada = mostradas.find((l) => l.m.id === escolhido) ?? (celular ? null : (mostradas[0] ?? null));

  const confirmadas = todas.filter((l) => l.confirmada !== null).length;
  const publicado = fase === 'publicado' && convocados === null;
  const editavel = podeDecidir && (fase === 'comite' || convocados !== null);
  const motivoPublicar = publicado
    ? 'O Semáforo deste ciclo já foi publicado.'
    : !editavel
      ? 'Publicar acende com o Comitê aberto (a SPE confere o ciclo) e todas as cores confirmadas.'
      : confirmadas < todas.length
        ? `Publicar acende quando todas as cores ${convocados ? 'dos municípios convocados' : 'do ciclo'} estiverem confirmadas.`
        : null;
  // O selo do desenho, sem a data (T1-03). Onde a SPE marca a data do ordinário (decisão 40) está em "Para validar".
  const tipoDoComite = convocados ? 'Comitê extraordinário' : 'Comitê ordinário';

  // A faixa diz quem espera um Comitê fora do que está em curso: com o extraordinário aberto, o vermelho imediato que
  // chegou depois da convocação fica de fora dele e espera a próxima (P9).
  const imediatos = linhas.filter((l) => l.s.aguardando_comite && !(convocados ?? []).includes(l.m.id));
  const porQue = (l: Linha): string =>
    l.r.motivo === 'tres_amarelos'
      ? `${l.r.decisivos.length} indicadores em amarelo`
      : l.r.avaliacoes
          .filter((a) => l.r.decisivos.includes(a.indicador))
          .map((a) => quebrou(a, parametros))
          .join(' · ');
  const textoDoImediato =
    imediatos.length === 1
      ? `${nomeDoMunicipio(imediatos[0]!.m)} passou a vermelho fora do ciclo${porQue(imediatos[0]!) ? ` (${porQue(imediatos[0]!)})` : ''}.`
      : `${lista(imediatos.map((l) => `${nomeDoMunicipio(l.m)}${porQue(l) ? ` (${porQue(l)})` : ''}`))} passaram a vermelho fora do ciclo.`;

  // O ▲/▼ da Z2 e a seta do cartão comparam a cor que vale (a que o Comitê confirmou ou publicou) com a do ciclo anterior.
  const mudancas = recorte.map((l) => mudancaEntreCiclos(l.anterior, corFinal(l)).mudanca);
  const melhoraram = mudancas.filter((m) => m === 'melhorou').length;
  const pioraram = mudancas.filter((m) => m === 'piorou').length;

  const nomeDaGestora = (m: MunicipioSemaforo): string => dados.pessoas.find((p) => p.id === m.gestora_referencia)?.nome ?? '';
  const filtro = (chave: ChaveFiltro, rotulo: string, todos: string) => ({
    id: `comite-filtro-${chave}`,
    rotulo,
    valor: valendo[chave],
    opcoes: [['', todos] as const, ...opcoes[chave]],
    aoMudar: (valor: string) => {
      const novos = { ...valendo, [chave]: valor };
      setFiltros(novos);
      setFiltrou(true);
      guardar(novos, escolhido);
    },
  });

  /** Copia o recorte e o município escolhido para o endereço, sem nova entrada no histórico. */
  function guardar(f: Record<ChaveFiltro, string>, municipio: number | null): void {
    setBusca(buscaDoComite(f, municipio), { replace: true });
  }

  /** A justificativa já gravada: a da confirmação deste Comitê ou, sem ela, a da cor publicada neste ciclo. */
  const justificativaDe = (l: Linha): string => {
    const confirmacao = confirmacoes[l.m.id];
    return (confirmacao ? confirmacao.justificativa : l.s.ciclos.at(-1)?.decisao?.justificativa) ?? '';
  };

  // N2: a planilha leva o que o cartão e a Z6 mostram de cada município do recorte.
  const baixarPlanilha = (): void =>
    baixarCsv(
      `semaforo_comite_${ciclo}.csv`,
      [
        'Município',
        'UF',
        'Gestora de referência',
        'Cor sugerida',
        'Regra',
        'Motivo',
        'Mudança',
        ...INDICADORES.map((i) => NA_DECISAO[i]),
        'Cor confirmada',
        'Justificativa',
      ],
      COLUNAS.flatMap(daCor).map((l) => [
        l.m.nome,
        l.m.uf,
        nomeDaGestora(l.m),
        ROTULO_COR[l.r.cor],
        regra(l),
        motivo(l),
        mudancaEntreCiclos(l.anterior, corFinal(l)).texto,
        ...INDICADORES.map((i) => naPlanilha(l.r.avaliacoes.find((a) => a.indicador === i))),
        l.confirmada ? ROTULO_COR[l.confirmada] : '',
        justificativaDe(l),
      ]),
    );

  function confirmar(l: Linha, cor: Cor, justificativa: string): string[] {
    const r = confirmarCor(l.m.id, cor, justificativa);
    if (!r.ok) return r.erros;
    setAviso(`Cor de ${nomeDoMunicipio(l.m)} confirmada: ${ROTULO_COR[cor]}.`);
    // O foco volta ao cartão, para o Tab seguir a fila. No celular, a página rola até ele, que mostra o selo
    // "confirmada", e a decisão fica aberta embaixo dele: sem isso, o aviso saía no topo, fora da tela.
    setFoco(idDoCartao(l.m));
    return [];
  }

  function publicar(): void {
    // Lido antes de publicar. A cor que repete a que já vale neste ciclo (o vermelho imediato confirmado) não mexe nas
    // tarefas: elas nasceram com o vermelho e seguem os prazos (decisão 38 e d3 p14; `tarefasDepoisDaPublicacao`).
    const publicadas = todas.filter((l) => confirmacoes[l.m.id] !== undefined);
    const repete = (l: Linha): boolean =>
      l.s.decisao_vigente?.ciclo === ciclo && l.s.decisao_vigente.cor_publicada === confirmacoes[l.m.id]?.cor;
    const r = publicarSemaforo();
    if (!r.ok) {
      setAviso(r.erros.join(' '));
      return;
    }
    const n = todas.length;
    const quais = convocados ? `Comitê extraordinário publicado: ${n === 1 ? '1 cor' : `${n} cores`}.` : `Semáforo do ciclo publicado: ${n} cores.`;
    const tarefas = [
      publicadas.some((l) => !repete(l)) && `As tarefas começam hoje (${formatarDia(hoje)}).`,
      publicadas.some(repete) && 'As tarefas do vermelho imediato seguem com os prazos que já correm.',
    ];
    setAviso([quais, ...tarefas].filter(Boolean).join(' '));
    setFoco(ID_AVISO);
  }

  // Pergunta 8: a SPE confere o ciclo em consolidação e abre o Comitê. O botão some com o foco nele: o foco vai para o
  // aviso.
  function conferir(): void {
    const r = conferirComite(perfil.selo ?? perfil.nome);
    setAviso(r.ok ? 'Ciclo conferido: o Comitê está aberto para confirmar as cores.' : r.erros.join(' '));
    setFoco(ID_AVISO);
  }

  function convocar(): void {
    convocarExtraordinario();
    setAviso(`Comitê extraordinário convocado para hoje (${formatarDia(hoje)}), só com os municípios do vermelho imediato.`);
    // O botão some com o foco nele: o foco vai para o aviso, e não para o topo da página.
    setFoco(ID_AVISO);
  }

  // A volta da Ficha sai do estado da tela, e não do `useLocation`: o router troca o endereço numa transição, e o clique na
  // "ficha completa" logo depois do cartão levava a busca antiga, sem o município (N4). Vale o município da decisão aberta,
  // também a que abre sozinha (o 1º da fila): a volta leva o foco ao cartão dele.
  const buscaDaVolta = buscaDoComite(valendo, selecionada?.m.id ?? null).toString();
  const estadoDaFicha: EstadoDaFicha = { voltar: buscaDaVolta ? `${pathname}?${buscaDaVolta}` : pathname };

  const painel = selecionada && (
    <Decisao
      key={selecionada.m.id}
      l={selecionada}
      justificativaInicial={justificativaDe(selecionada)}
      editavel={editavel}
      celular={celular}
      // Sem confirmação pendente, a cor confirmada é a que um Comitê já publicou neste ciclo.
      publicada={confirmacoes[selecionada.m.id] === undefined}
      aoConfirmar={(cor, justificativa) => confirmar(selecionada, cor, justificativa)}
      estadoDaFicha={estadoDaFicha}
    />
  );

  /** "confirmada" neste Comitê ou "publicada" por um Comitê deste ciclo, as palavras da Z6; com a cor quando difere da sugerida. */
  function seloDaCor(l: Linha): string {
    const palavra = confirmacoes[l.m.id] === undefined ? 'publicada' : 'confirmada';
    return l.confirmada === l.r.cor ? palavra : `${palavra}: ${ROTULO_COR[l.confirmada!]}`;
  }

  function cartao(l: Linha): JSX.Element {
    const escolhida = selecionada?.m.id === l.m.id;
    const { mudanca } = mudancaEntreCiclos(l.anterior, corFinal(l));
    const selos = [
      (mudanca === 'piorou' || mudanca === 'melhorou') && <Tendencia tipo={mudanca} />,
      l.r.em_recuperacao && <Tendencia tipo="recuperacao" />,
      seloDaTarefa(
        dados.tarefas.filter((t) => t.municipio === l.m.id),
        hoje,
        parametros,
      ),
      l.confirmada && <SeloNeutro>{seloDaCor(l)}</SeloNeutro>,
    ].filter(Boolean);
    return (
      <button
        type="button"
        id={idDoCartao(l.m)}
        // No celular, o cartão abre e fecha a decisão logo abaixo dele; no computador, a decisão é uma só, ao lado, e o
        // cartão escolhido é o atual.
        aria-expanded={celular ? escolhida : undefined}
        aria-current={!celular && escolhida ? 'true' : undefined}
        // No celular, só o cartão aberto aponta para a decisão: ela fica dentro dele.
        aria-controls={(celular ? escolhida : selecionada) ? ID_DECISAO : undefined}
        onClick={() => {
          // No celular, tocar de novo no cartão escolhido fecha a decisão.
          const fechar = celular && escolhida;
          const novo = fechar ? null : l.m.id;
          setEscolhido(novo);
          guardar(valendo, novo);
          if (!fechar) setFoco(ID_TITULO_DECISAO);
        }}
        className="block w-full cursor-pointer rounded-lg border-2 border-solid bg-white px-3 py-2.5 text-left text-[#1f1f1f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e7a3d]"
        style={{ borderColor: escolhida ? VISUAL_SEMAFORO.destaque : '#fff' }}
      >
        <span className="block font-bold">
          {nomeDoMunicipio(l.m)}
          <MarcaInativoNoControle nome={l.m.nome} uf={l.m.uf} />
        </span>{' '}
        <span className="block text-sm" style={{ color: CINZA }}>
          {motivo(l)}
        </span>
        {selos.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {selos.map((s, i) => (
              <Fragment key={i}>
                {' '}
                {s}
              </Fragment>
            ))}
          </span>
        )}
      </button>
    );
  }

  function coluna(cor: Cor): JSX.Element {
    const linhas = daCor(cor);
    const toda = aberta(cor);
    const resto = toda ? 0 : Math.max(0, linhas.length - NO_COMECO);
    const id = `comite-coluna-${cor}`;
    return (
      <section key={cor} aria-labelledby={id} className="min-w-0 rounded-[10px] p-3" style={{ background: tons[cor].fundo }}>
        <h3 id={id} className="m-0 mb-2 text-base font-bold" style={{ color: tons[cor].texto }}>
          <span aria-hidden="true" className={BOLINHA_GRANDE}>
            ●
          </span>{' '}
          {ROTULO_COR[cor]} · {linhas.length}
        </h3>
        {linhas.length === 0 ? (
          <p className="m-0 text-sm" style={{ color: tons[cor].texto }}>
            Nenhum município nesta cor
          </p>
        ) : (
          <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
            {linhas.map((l, i) => {
              // Fora da tela (e do leitor de tela) até a coluna abrir; no PDF do "Exportar" (N1), a coluna sai inteira.
              const escondido = !toda && i >= NO_COMECO;
              return (
                <li key={l.m.id} hidden={escondido} className={escondido ? 'print:block' : undefined}>
                  {cartao(l)}
                  {celular && selecionada?.m.id === l.m.id && painel}
                </li>
              );
            })}
          </ul>
        )}
        {resto > 0 && (
          <button
            type="button"
            onClick={() => {
              setAbertas((a) => [...a, cor]);
              setFoco(idDoCartao(linhas[NO_COMECO]!.m));
            }}
            className="mt-1 min-h-10 cursor-pointer border-0 bg-transparent px-1 text-left text-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1e7a3d] print:hidden"
            style={{ color: CINZA }}
          >
            + {resto} {resto === 1 ? 'município' : 'municípios'}
          </button>
        )}
      </section>
    );
  }

  const desabilitado = motivoPublicar !== null;
  const tituloDaFila = (
    <div className="mb-3 flex items-center gap-3">
      <Bolinha numero={4} />
      <h2 id="comite-fila" className="m-0 text-[15px] font-normal" style={{ color: CINZA }}>
        Municípios agrupados pela cor sugerida
      </h2>
    </div>
  );
  return (
    <div>
      {/* Z1: onde estou. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Bolinha numero={1} />
        <h2 className="m-0 text-[26px] font-bold leading-tight">{nomeDoCiclo(ciclo)}</h2>
        <SeloNeutro>{tipoDoComite}</SeloNeutro>
        <Selo tom={TOM_DA_FASE[fase]}>{ROTULO_FASE[fase]}</Selo>
        {/* Aberto e em consolidação, o Comitê ainda não confirma nem publica (d3 p16): sem o contador e sem o "Publicar". */}
        {!antesDoComite && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-auto">
            <p id="comite-contador" className="m-0 tabular-nums" style={{ color: CINZA }}>
              {`${confirmadas} de ${todas.length} ${todas.length === 1 ? 'cor confirmada' : 'cores confirmadas'}`}
            </p>
            {podeDecidir && (
              <>
                {motivoPublicar && (
                  <span id="comite-publicar-motivo" className="sr-only">
                    {motivoPublicar}
                  </span>
                )}
                {/* aria-disabled, e não disabled: o botão fica no Tab, e quem chega pelo teclado ouve o contador e o motivo. */}
                <BotaoPrincipal
                  aria-disabled={desabilitado || undefined}
                  aria-describedby={motivoPublicar ? 'comite-contador comite-publicar-motivo' : 'comite-contador'}
                  onClick={desabilitado ? undefined : publicar}
                  style={desabilitado ? PUBLICAR_DESABILITADO : undefined}
                >
                  Publicar Semáforo
                </BotaoPrincipal>
              </>
            )}
          </div>
        )}
      </div>

      {fase === 'aberto' && convocados === null && (
        <p className="m-0 mt-3">
          O ciclo está aberto: as coletas entram e os indicadores aparecem como prévia. A consolidação começa no dia 75 (
          {formatarDia(diaDaConsolidacao(ciclo))}).
        </p>
      )}
      {fase === 'consolidacao' && convocados === null && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="m-0 min-w-0 flex-1 basis-64">
            O ciclo está em consolidação: os indicadores e a cor sugerida já estão calculados. A SPE confere e abre o Comitê.
          </p>
          {podeDecidir && <BotaoPrincipal onClick={conferir}>Conferi: abrir o Comitê</BotaoPrincipal>}
        </div>
      )}
      {conferencia && (
        <p className="m-0 mt-2 text-sm" style={{ color: CINZA }}>
          Conferido por {conferencia.quem} em {formatarDia(conferencia.em.slice(0, 10))} às {conferencia.em.slice(11, 16)}.
        </p>
      )}

      <p
        id={ID_AVISO}
        role="status"
        tabIndex={-1}
        className={aviso ? 'm-0 mt-3 rounded-lg p-2' : 'sr-only'}
        style={aviso ? { background: tons.verde.fundo, color: tons.verde.texto } : undefined}
      >
        {aviso}
      </p>
      <p aria-live="polite" className="sr-only">
        {filtrou &&
          (recorte.length === 0
            ? 'Nenhum município com estes filtros.'
            : `${recorte.length} ${recorte.length === 1 ? 'município' : 'municípios'} com estes filtros.`)}
      </p>

      {/* Z5: o vermelho imediato, fora do ciclo (T1-05). */}
      {imediatos.length > 0 && (
        <div
          data-zona="5"
          className="mt-4 flex flex-wrap items-center gap-3 rounded-[10px] border border-solid px-4 py-3"
          style={{ background: tons.vermelho.fundo, borderColor: '#efb4b1', color: tons.vermelho.texto }}
        >
          {/* A bolinha e o texto não se separam no celular (como na Z3); só o botão desce. */}
          <div className="flex min-w-0 flex-1 basis-64 items-start gap-3 sm:items-center">
            <Bolinha numero={5} vermelha />
            <p className="m-0 min-w-0 flex-1">
              <strong>Vermelho imediato:</strong> {textoDoImediato} Gestora de referência e SPE já foram avisadas.
              {convocados !== null && (imediatos.length === 1 ? ' Espera a próxima convocação.' : ' Esperam a próxima convocação.')}
            </p>
          </div>
          {podeDecidir && convocados === null && (
            <Button
              size="large"
              onClick={convocar}
              className="font-semibold"
              // O texto quebra linha a 320 px (zoom de 400%), em vez de passar da faixa.
              style={{ background: '#fff', borderColor: tons.vermelho.texto, color: tons.vermelho.texto, whiteSpace: 'normal', height: 'auto', minHeight: 40 }}
            >
              Convocar Comitê extraordinário
            </Button>
          )}
        </div>
      )}

      {/* Z2: visão de um olhar (T1-06). */}
      {/* A bolinha fica na altura da 1ª linha de números em qualquer largura, como no desenho: o cartão tem 78 px de altura,
          e a bolinha, 24 (mt de 27 px). `list-none` tira a lista do VoiceOver no Safari; o `role="list"` a devolve. */}
      <div className="mt-4 flex items-start gap-3">
        <span className="mt-[27px] flex shrink-0">
          <Bolinha numero={2} />
        </span>
        <ul role="list" aria-label="Resumo do ciclo" className="m-0 grid min-w-0 flex-1 list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 lg:grid-cols-5">
          <Numero rotulo={recorte.length === 1 ? 'município' : 'municípios'}>{recorte.length}</Numero>
          {(['verde', 'amarelo', 'vermelho'] as const).map((c) => (
            <Numero key={c} cor={c} rotulo={c}>
              {daCor(c).length}
            </Numero>
          ))}
          <Numero rotulo="mudaram de cor" largo>
            {/* Decisão do dono (03/12): ▲ melhorou e ▼ piorou. */}
            <span aria-hidden="true">▲</span> {melhoraram}
            <span className="sr-only"> melhoraram</span> · <span aria-hidden="true">▼</span> {pioraram}
            <span className="sr-only"> pioraram</span>
          </Numero>
        </ul>
      </div>

      {/* Z3: recorte (T1-07). A bolinha fica na altura da 1ª linha de filtros em qualquer largura: (40 px do select − 24
          da bolinha) / 2 = mt de 8 px. */}
      <div className="mt-4 flex items-start gap-3">
        <span className="mt-2 flex shrink-0">
          <Bolinha numero={3} />
        </span>
        <div className="min-w-0 flex-1">
          <LinhaDeFiltros
            filtros={[
              filtro('gestora', 'Gestora de referência', 'Todas'),
              filtro('coordenador', 'Coordenador', 'Todos'),
              filtro('projeto', 'Projeto', 'Todos'),
              filtro('uf', 'UF', 'Todas'),
              filtro('cor', 'Cor', 'Todas'),
            ]}
          >
            <Exportar aoBaixarPlanilha={baixarPlanilha} />
          </LinhaDeFiltros>
        </div>
      </div>

      {/* Z4 e Z6: a fila e a mesa de decisão (T1-08 a T1-15). */}
      <section aria-labelledby="comite-fila" className="sem-comite mt-5">
        {recorte.length === 0 ? (
          <>
            {tituloDaFila}
            <p className="m-0 rounded-[10px] border border-solid p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
              Nenhum município com estes filtros.
            </p>
          </>
        ) : celular ? (
          <>
            {tituloDaFila}
            <div className="grid gap-3">{COLUNAS.map(coluna)}</div>
          </>
        ) : (
          <div className="sem-comite-grade">
            {/* O título da Z4 cobre só as 3 colunas, e a Z6 começa na altura dele, como no desenho. As 3 colunas terminam
                na mesma linha; a Z6 fica ao lado, com a altura dela. */}
            <div className="min-w-0">
              {tituloDaFila}
              <div className="sem-comite-colunas">{COLUNAS.map(coluna)}</div>
            </div>
            {painel}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * A faixa da demonstração do Comitê (fora do painel, A11). Em 07/12 o ciclo ainda está aberto: a demonstração o leva ao
 * dia 75 (d3 p16) para mostrar a consolidação e o Comitê (`estadoInicial`). O campo "Fase do ciclo" mostra as 3 fases
 * antes da publicação (d3 p16: aberto, em consolidação e em Comitê); publicado, a fase não volta atrás.
 */
export function DemonstracaoDoComite(): JSX.Element {
  const { dados, fase, convocados, verFaseDaDemonstracao } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const dia75 = diaDaConsolidacao(dados.ciclo_atual);
  if (dados.data_referencia >= dia75) return <p className="m-0">A consolidação começou no dia 75 ({formatarDia(dia75)}).</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0">
        Simulação: o ciclo foi levado ao dia 75 ({formatarDia(dia75)}) para mostrar a consolidação e o Comitê. Os registros
        novos continuam entrando no ciclo: na demonstração, os dados não ficam congelados. Conferir e publicar ficam com a
        data de hoje ({formatarDia(dados.data_referencia)}), e os prazos das tarefas contam dela.
      </p>
      {fase === 'publicado' ? (
        <p className="m-0">O Semáforo deste ciclo já foi publicado: a fase não volta atrás na demonstração.</p>
      ) : (
        convocados === null && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="semaforo-fase-demo" className="font-semibold">
              Fase do ciclo
            </label>
            <div className="w-full sm:w-96">
              <select
                id="semaforo-fase-demo"
                className={`${CLASSE_CAMPO} min-h-10`}
                value={fase}
                onChange={(e) => verFaseDaDemonstracao(e.target.value as FaseDaDemonstracao, perfil.selo ?? perfil.nome)}
              >
                <option value="aberto">{`Aberto (como hoje, ${formatarDia(dados.data_referencia).slice(0, 5)})`}</option>
                <option value="consolidacao">{`Em consolidação (como no dia 75, ${formatarDia(dia75).slice(0, 5)})`}</option>
                <option value="comite">Em Comitê (como o desenho)</option>
              </select>
            </div>
          </div>
        )
      )}
    </div>
  );
}

/** D1: o "Como ler esta tela" e o "Por que assim" da p2. */
export function ComoLerDoComite(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        { titulo: 'Onde estou:', texto: 'ciclo, tipo de reunião e fase. “Publicar” só acende quando todas as cores forem confirmadas.' },
        { titulo: 'Visão de um olhar:', texto: 'quantos municípios em cada cor e quantos mudaram.' },
        { titulo: 'Recorte:', texto: 'filtros por gestora, coordenador, projeto, UF e cor.' },
        { titulo: 'Fila de decisão:', texto: 'o vermelho vem primeiro. Cada cartão diz qual indicador definiu a cor.' },
        { titulo: 'Alerta fora do ciclo:', texto: 'o vermelho imediato aparece no topo e permite convocar reunião extraordinária.' },
        { titulo: 'Decidir:', texto: 'ao clicar num cartão, abre o painel com cor sugerida, regra, indicadores e evidências.' },
      ]}
      porQue="O Comitê decide município a município. Por isso a tela é uma fila (esquerda) e uma mesa de decisão (direita): ninguém precisa sair da página para confirmar uma cor."
    />
  );
}
