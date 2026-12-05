/**
 * Semáforo — Tela 10, Pesquisa de satisfação no celular (desenho V3 p. 11; V2 p. 7 e p. 18; PR K). Itens T10-01 a
 * T10-07 e N45 da especificação de fidelidade de 02/12/2026.
 *
 * Um celular de cada vez, na moldura do desenho, com os 4 passos dele: 1 identificação; 2 os seis itens de 1 a 4, uma ou
 * duas perguntas por tela (as perguntas 2 e 3 juntas, como no desenho); 3 a nota de recomendação; 4 o campo aberto e o
 * envio. A barra de progresso anda a cada tela (crítica da especificação, T10-01). Com a 2 e a 3 juntas, como no desenho,
 * são 1 + 4 + 1 + 1 = 7 telas; a crítica contava 3 telas de itens, com 2 por tela. Depois do envio, o agradecimento; o link usado mostra "já respondida", e o vencido, "expirou" (V2 p. 7: uma resposta por link, e o link
 * expira no fim do prazo). Abaixo de 640 px, a pesquisa ocupa a tela, sem a moldura do celular (seção 4.2).
 *
 * O link já sabe o município, o ciclo e o articulador (`?link=`, `linkDaPesquisa.ts`); a pessoa só informa a função, e o
 * nome é opcional. Na demonstração, o link é escolhido na faixa acima do título (`DemonstracaoDaPesquisa`) ou aberto
 * pela lista do "Enviar pesquisa do ciclo" da gestora (N19); sem link no endereço, abre o primeiro link aberto (sem
 * nenhum aberto, o primeiro do ciclo). Cada "Próxima" guarda a tela no histórico (`&tela=`): o Voltar do navegador ou do
 * celular volta uma tela, com as respostas. A resposta entra no ciclo atual com a data de "hoje" da demonstração, e a
 * cor do município é recalculada na hora (`useSemaforoDemo`). Quem responde não vê a cor. DADOS SIMULADOS; nada é gravado.
 */
import { useEffect, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { cicloAnterior } from './calendario';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { FaixaDoCelular } from './componentes/Moldura';
import { Bolinha, BotaoPrincipal, ComoLerEstaTela, SeloNeutro } from './componentes/PecasDoDesenho';
import { CampoMunicipio } from './componentes/PecasDoRegistro';
import { datasDoCiclo, envioDaPesquisa, FUNCOES_RESPONDENTE, nomeDoCiclo, prazoDaPesquisaNoMunicipio, type DadosSemaforo } from './dados';
import {
  articuladoresDe,
  estadoDoLink,
  linkValido,
  linksDoCiclo,
  tokenDoLink,
  type LinkDaPesquisa,
} from './linkDaPesquisa';
import type { Parametros } from './parametros';
import { diasCorridos, prazoDaPesquisa } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';

/**
 * Os 6 itens do documento V2 (p. 7, Formulário 1, Tela 2), na ordem dele, escritos como frase para a escala de
 * concordância. Os itens 2 e 3 têm o texto exato do V3 (p. 11); os outros mantêm o objeto do item do V2 (no
 * comentário ao lado), no mesmo jeito de frase, e esperam o dono aprovar (Para validar, "Texto dos 6 itens da pesquisa").
 */
const ITENS: readonly string[] = [
  // Cumprimento do cronograma acordado
  'O cronograma acordado é cumprido.',
  // Qualidade e pertinência das formações
  'As formações têm qualidade e são pertinentes à rede.',
  // Presença, disponibilidade e comunicação do coordenador
  'O coordenador está presente, disponível e se comunica bem.',
  // Apoio nas avaliações internas; o sujeito é a parceria, como na nota de recomendação (S8)
  'A parceria apoia a rede nas avaliações internas.',
  // Uso das coleções e materiais em sala
  'Os professores usam as coleções e os materiais em sala.',
  // Percepção de avanço nas aprendizagens
  'Percebemos avanço nas aprendizagens.',
];
/** As telas dos itens: uma ou duas perguntas por tela, com a 2 e a 3 juntas, como o celular 2 do desenho. */
const TELAS_DOS_ITENS: readonly (readonly number[])[] = [[0], [1, 2], [3, 4], [5]];
const TELA_DA_NOTA = TELAS_DOS_ITENS.length + 1;
const ULTIMA_TELA = TELA_DA_NOTA + 1;
const TOTAL_DE_TELAS = ULTIMA_TELA + 1;
/** V3 p. 11: a legenda embaixo de cada celular. */
const PASSOS = ['Identificação', 'Seis itens de 1 a 4', 'Nota de recomendação', 'Campo aberto e envio'] as const;
const passoDaTela = (tela: number): number => (tela === 0 ? 1 : tela < TELA_DA_NOTA ? 2 : tela === TELA_DA_NOTA ? 3 : 4);

const NOTAS_NPS = Array.from({ length: 11 }, (_, i) => i);
/** 0 = item sem resposta; -1 = nota de recomendação sem resposta (o contexto recusa os dois). */
const ITENS_VAZIOS: readonly number[] = ITENS.map(() => 0);

const { tons, apoio } = VISUAL_SEMAFORO;
/** V3 p. 11: o nome do bloco em versalete, acima da pergunta ("PERGUNTA 2 DE 6", "RECOMENDAÇÃO"). */
const CLASSE_BLOCO = 'block text-sm font-semibold uppercase tracking-wide';
const CLASSE_PERGUNTA = 'mt-1 block text-lg font-bold leading-snug text-[#1f1f1f]';
/**
 * T10-04: os botões do tamanho do dedo, com 44 px de altura; o escolhido, cheio no verde. A largura vem de `Escala`: 44 px
 * nos itens, e a da coluna na nota (WCAG 1.4.10: a 320 px, os 6 botões de 44 px da linha se cruzavam).
 */
const CLASSE_BOTAO_NOTA =
  'flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-solid border-[#8c8c8c] bg-white text-lg font-semibold ' +
  'peer-checked:border-[#218743] peer-checked:bg-[#218743] peer-checked:text-white ' +
  'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-dark';
/** O botão de cada tela, no pé do celular, com 48 px de altura (T10-04). */
const ESTILO_BOTAO = { minHeight: 48 };

/**
 * O primeiro link aberto, pela ordem alfabética dos municípios: o que a pesquisa abre sem `?link=`. Sem nenhum aberto,
 * o primeiro vencido ("expirou"); sem vencido, o primeiro do ciclo ("já respondida" ou "ainda não foi enviado").
 */
function primeiroLink(dados: DadosSemaforo, p: Parametros): LinkDaPesquisa | null {
  const ordenados = [...dados.municipios].sort((a, b) => nomeDoMunicipio(a).localeCompare(nomeDoMunicipio(b), 'pt-BR'));
  const links = linksDoCiclo(dados, ordenados);
  const noEstado = (estado: string) => links.find((l) => estadoDoLink(dados, l, p) === estado);
  return noEstado('aberto') ?? noEstado('vencido') ?? links[0] ?? null;
}

/**
 * G9 e T10-02: o que só existe na demonstração, na faixa acima do título: quem responde na versão real, o prazo e a
 * escolha do link (o município e o articulador, ou um link de ciclo anterior, já vencido).
 */
export function DemonstracaoDaPesquisa(): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const [busca, setBusca] = useSearchParams();
  const ciclo = dados.ciclo_atual;
  const link = linkValido(dados, busca.get('link'));
  // B1b: o envio e o prazo são do município do link (10 dias depois do envio registrado pela gestora de referência).
  const envio = link ? envioDaPesquisa(dados, link.municipio, ciclo, dados.data_referencia) : null;
  const municipio = link ? dados.municipios.find((m) => m.id === link.municipio) : undefined;
  const abrir = (l: LinkDaPesquisa): void => setBusca({ link: tokenDoLink(l) }, { replace: true });
  const escolherMunicipio = (valor: string): void => {
    const m = dados.municipios.find((x) => x.id === Number(valor));
    const articulador = m && articuladoresDe(m)[0];
    if (m && articulador) abrir({ ciclo, municipio: m.id, articulador });
  };
  const opcoes = municipio
    ? [
        ...articuladoresDe(municipio).map((articulador) => ({ ciclo, municipio: municipio.id, articulador })),
        { ciclo: cicloAnterior(ciclo), municipio: municipio.id, articulador: articuladoresDe(municipio)[0]! },
      ]
    : [];
  const SITUACAO = { aberto: '', respondido: ' (já respondeu)', vencido: ' (expirado)', nao_enviado: ' (não enviado)' } as const;
  return (
    <>
      <p className="m-0">
        Na versão real, esta tela é só de quem responde (diretor(a) de ensino, técnico(a) que acompanha os projetos ou
        secretário(a)): abre pelo link ou QR Code que a gestora de referência envia a cada articulador, sem passar pelo
        coordenador, e ele responde sem conta, uma vez por ciclo. A SPE, a Gerente Operacional, as gestoras, a Líder do
        NFP, a Diretoria e os superusuários veem as respostas na aba Pesquisas da Ficha.
      </p>
      <p className="m-0 mt-1">
        {nomeDoCiclo(ciclo)} ({datasDoCiclo(ciclo)}) ·{' '}
        {envio === null
          ? 'link ainda não enviado pela gestora de referência'
          : `link enviado pela gestora de referência em ${formatarDia(envio)} · prazo para responder: ${formatarDia(prazoDaPesquisa(envio, parametros))} (${diasCorridos(parametros.dias_pesquisa)})`}{' '}
        · hoje: {formatarDia(dados.data_referencia)}
      </p>
      <p className="m-0 mt-1">
        Na demonstração, escolha o link de quem responde. Os links do ciclo também saem do botão “Enviar pesquisa do
        ciclo”, no painel da gestora de referência.
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:max-w-3xl">
        <CampoMunicipio id="pesquisa-municipio" rotulo="Município do link" valor={link ? String(link.municipio) : ''} aoMudar={escolherMunicipio} />
        <div>
          <label htmlFor="pesquisa-link" className={CLASSE_ROTULO}>
            Link de quem responde
          </label>
          <select
            id="pesquisa-link"
            className={CLASSE_CAMPO}
            value={link ? tokenDoLink(link) : ''}
            onChange={(e) => {
              const escolhido = opcoes.find((l) => tokenDoLink(l) === e.target.value);
              if (escolhido) abrir(escolhido);
            }}
          >
            {!link && <option value="">Escolha o município do link</option>}
            {opcoes.map((l) => (
              <option key={tokenDoLink(l)} value={tokenDoLink(l)}>
                {`${l.articulador} · ${nomeDoCiclo(l.ciclo)}${SITUACAO[estadoDoLink(dados, l, parametros)]}`}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}

/** G8: o "Como ler esta tela" e o "Por que assim" da p11, com o texto do desenho. */
export function ComoLerAPesquisa(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        { titulo: 'Identificação:', texto: 'o link já sabe o município e o ciclo. A pessoa só informa a função, e o nome é opcional.' },
        { titulo: 'Seis itens:', texto: 'uma ou duas perguntas por tela, botões grandes de 1 a 4 e contador de progresso.' },
        { titulo: 'Recomendação:', texto: 'a nota de 0 a 10, com os extremos explicados.' },
        { titulo: 'Campo aberto:', texto: 'o que precisa melhorar com urgência, e o envio.' },
        { titulo: 'Depois do envio:', texto: 'agradecimento, link expirado e regra de “respondeu”.' },
      ]}
      porQue="O articulador não usa o sistema e responde no intervalo de outras tarefas. Cada tela pede uma coisa só, com botões do tamanho do dedo e barra de progresso. Menos atrito, mais resposta: a meta é 80% ou mais."
    />
  );
}

interface EscalaProps {
  nome: string;
  opcoes: readonly number[];
  valor: number;
  aoEscolher: (n: number) => void;
  invalido: boolean;
  /** As colunas e o espaço da grade: 4 nos itens; 6 na nota, com o 0 a 5 e o 6 a 10 em duas linhas, como no desenho. */
  colunas: string;
  /** A largura do botão: `min-w-11` (44 px) nos itens; a da coluna na nota. */
  largura: string;
}

/** Os botões de nota: rádios de verdade (setas e espaço no teclado), desenhados como os quadrados do desenho. */
function Escala({ nome, opcoes, valor, aoEscolher, invalido, colunas, largura }: EscalaProps): JSX.Element {
  return (
    <div className={`grid ${colunas}`}>
      {opcoes.map((n) => (
        <label key={n} htmlFor={`${nome}-${n}`}>
          <input
            id={`${nome}-${n}`}
            type="radio"
            name={nome}
            value={n}
            className="peer sr-only"
            checked={valor === n}
            onChange={() => aoEscolher(n)}
            aria-invalid={invalido || undefined}
          />
          <span className={`${CLASSE_BOTAO_NOTA} ${largura}`}>{n}</span>
        </label>
      ))}
    </div>
  );
}

/** O erro de uma pergunta, ligado a ela (WCAG 3.3.1). */
function Falta({ id, children }: { id: string; children: ReactNode }): JSX.Element {
  return (
    <p id={id} className="m-0 mt-1 font-semibold" style={{ color: tons.vermelho.texto }}>
      {children}
    </p>
  );
}

/**
 * A tela de fim (agradecimento, já respondida, expirou, link não encontrado). Depois do envio, o título recebe o foco: o
 * formulário saiu da tela com o botão focado.
 */
function Fim({ titulo, focar = false, children }: { titulo: string; focar?: boolean; children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focar) ref.current?.focus();
  }, [focar]);
  return (
    <div>
      {/* Um título: quem navega por títulos chega à mensagem. */}
      <h3 ref={ref} tabIndex={-1} className="m-0 text-xl font-bold focus:outline-none">
        {titulo}
      </h3>
      <p className="m-0 mt-2">{children}</p>
    </div>
  );
}

/** As telas de um link: o estado dele vem dos dados; o que a pessoa responde fica aqui até o envio. */
function Fluxo({ link }: { link: LinkDaPesquisa | null }): JSX.Element {
  const { dados, registrarResposta, parametros } = useSemaforoDemo();
  const [busca, setBusca] = useSearchParams();
  // A tela vem do endereço (`&tela=`), que cada "Próxima" põe no histórico; nunca passa da mais adiante que a pessoa
  // alcançou com as respostas desta página (a página recarregada começa da identificação).
  const [alcancada, setAlcancada] = useState(0);
  const tela = Math.min(Math.max(Number.parseInt(busca.get('tela') ?? '0', 10) || 0, 0), alcancada);
  // O endereço que passa da tela mostrada (página recarregada, link trocado) é acertado sem entrada nova no histórico:
  // senão, o primeiro Voltar cairia nele e mostraria a mesma tela.
  useEffect(() => {
    if (!busca.has('tela') || busca.get('tela') === String(tela)) return;
    setBusca(
      (atual) => {
        const nova = new URLSearchParams(atual);
        if (tela === 0) nova.delete('tela');
        else nova.set('tela', String(tela));
        return nova;
      },
      { replace: true },
    );
  }, [tela, busca, setBusca]);
  // V2 p. 7: a função é escolhida por quem responde; nada vem marcado.
  const [funcao, setFuncao] = useState('');
  const [identificacao, setIdentificacao] = useState('');
  const [itens, setItens] = useState<readonly number[]>(ITENS_VAZIOS);
  const [nps, setNps] = useState(-1);
  const [comentario, setComentario] = useState('');
  /** A pessoa tentou passar da tela com pergunta sem resposta: as que faltam ficam marcadas. */
  const [tentou, setTentou] = useState(false);
  const [erros, setErros] = useState<readonly string[]>([]);
  const [enviada, setEnviada] = useState(false);
  // N45: a cada "Próxima", o foco vai para o começo da tela nova (o contador e a pergunta), e não fica no botão sumido.
  const topo = useRef<HTMLElement | null>(null);
  const andou = useRef(false);
  useEffect(() => {
    if (!andou.current) return;
    // Sem rolar até o campo: a 360 px, a faixa fixa "DADOS SIMULADOS" cobria a faixa verde e a barra de progresso. Quando o
    // topo do celular está embaixo dela (a folga do `scroll-padding-top`, integra.css), o celular inteiro volta à vista.
    topo.current?.focus({ preventScroll: true });
    const celular = topo.current?.closest('.sem-pesquisa-celular');
    const folga = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    if (celular && celular.getBoundingClientRect().top < folga) celular.scrollIntoView({ block: 'start' });
  }, [tela]);
  const marcarTopo = (el: HTMLElement | null): void => {
    topo.current = el;
  };

  const municipio = link ? dados.municipios.find((m) => m.id === link.municipio) : undefined;
  const estado = enviada ? 'enviada' : link ? estadoDoLink(dados, link, parametros) : 'invalido';
  // Nos links vencido, usado ou inválido, nada foi enviado: sem barra de progresso e sem a legenda do passo.
  const comPassos = estado === 'aberto' || estado === 'enviada';
  const passo = estado === 'aberto' ? passoDaTela(tela) : 5;
  const progresso = estado === 'aberto' ? tela + 1 : TOTAL_DE_TELAS;

  const avancar = (e: FormEvent): void => {
    e.preventDefault();
    const faltam =
      tela === 0
        ? funcao === ''
          ? ['pesquisa-funcao']
          : []
        : tela < TELA_DA_NOTA
          ? TELAS_DOS_ITENS[tela - 1]!.filter((i) => itens[i] === 0).map((i) => `pesquisa-item-${i + 1}-1`)
          : tela === TELA_DA_NOTA && nps === -1
            ? ['pesquisa-nps-0']
            : [];
    if (faltam.length > 0) {
      // WCAG 3.3.1: o que falta fica marcado, e o foco vai para o primeiro campo sem resposta. O flushSync desenha o aviso
      // antes do foco, para o leitor de tela ouvir o motivo junto com o campo.
      flushSync(() => setTentou(true));
      document.getElementById(faltam[0]!)?.focus();
      return;
    }
    setTentou(false);
    if (tela < ULTIMA_TELA) {
      andou.current = true;
      setAlcancada(Math.max(alcancada, tela + 1));
      setBusca((atual) => {
        const nova = new URLSearchParams(atual);
        nova.set('tela', String(tela + 1));
        return nova;
      });
      return;
    }
    const r = registrarResposta({
      municipio: link!.municipio,
      articulador: link!.articulador,
      funcao_respondente: funcao,
      identificacao: identificacao.trim() === '' ? null : identificacao.trim(),
      itens,
      nps,
      comentario: comentario.trim(),
    });
    if (r.ok) setEnviada(true);
    else setErros(r.erros);
  };

  const itemSemResposta = (i: number): boolean => tentou && itens[i] === 0;
  let conteudo: JSX.Element;
  if (estado === 'enviada') {
    conteudo = (
      <Fim titulo="Obrigado! Sua resposta foi registrada." focar>
        Ela entra no acompanhamento da parceria. Este link já foi usado e não aceita outra resposta.
      </Fim>
    );
  } else if (estado === 'respondido') {
    conteudo = <Fim titulo="Esta pesquisa já foi respondida.">Cada link aceita uma resposta só. Obrigado pela participação!</Fim>;
  } else if (estado === 'vencido') {
    const prazo = prazoDaPesquisaNoMunicipio(dados, link!.municipio, link!.ciclo, parametros);
    conteudo = (
      <Fim titulo="Este link expirou.">
        A pesquisa do {nomeDoCiclo(link!.ciclo)} {prazo === null ? 'não aceita mais respostas' : `aceitava respostas até ${formatarDia(prazo)}`}. Se
        quiser falar com a Aprender Editora, procure a gestora de referência do município.
      </Fim>
    );
  } else if (estado === 'nao_enviado') {
    conteudo = (
      <Fim titulo="Este link ainda não foi enviado.">
        A gestora de referência ainda não registrou o envio da pesquisa do {nomeDoCiclo(link!.ciclo)} neste município. Confira o
        endereço que ela enviou.
      </Fim>
    );
  } else if (estado === 'invalido' || !municipio) {
    conteudo = <Fim titulo="Link não encontrado.">Confira o endereço que a gestora de referência enviou.</Fim>;
  } else {
    let perguntas: JSX.Element;
    let botao = 'Próxima';
    if (tela === 0) {
      botao = 'Começar';
      const semFuncao = tentou && funcao === '';
      perguntas = (
        <>
          <p ref={marcarTopo} tabIndex={-1} className="m-0 text-xl font-bold focus:outline-none">
            {nomeDoMunicipio(municipio)} · {nomeDoCiclo(link!.ciclo)}
          </p>
          <p className="m-0 mt-1" style={{ color: apoio }}>
            Leva cerca de 3 minutos. Sua identificação é opcional.
          </p>
          <div className="mt-4">
            <label htmlFor="pesquisa-funcao" className={`${CLASSE_ROTULO} font-semibold`}>
              Sua função
            </label>
            <select
              id="pesquisa-funcao"
              className={`${CLASSE_CAMPO} min-h-11 ${semFuncao ? 'border-2 border-[#d34340]' : ''}`}
              value={funcao}
              aria-required="true"
              onChange={(e) => setFuncao(e.target.value)}
              {...(semFuncao && { 'aria-invalid': true, 'aria-describedby': 'pesquisa-funcao-erro' })}
            >
              <option value="">Escolha a sua função</option>
              {FUNCOES_RESPONDENTE.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            {semFuncao && <Falta id="pesquisa-funcao-erro">Escolha a sua função.</Falta>}
          </div>
          <div className="mt-3">
            <label htmlFor="pesquisa-identificacao" className={`${CLASSE_ROTULO} font-semibold`}>
              Nome (opcional)
            </label>
            <input
              id="pesquisa-identificacao"
              type="text"
              autoComplete="name"
              className={`${CLASSE_CAMPO} min-h-11`}
              value={identificacao}
              onChange={(e) => setIdentificacao(e.target.value)}
            />
          </div>
          <p id="pesquisa-consentimento" className="m-0 mt-auto pt-6 text-sm" style={{ color: apoio }}>
            Ao continuar, você concorda com o uso das respostas para o acompanhamento da parceria.
          </p>
        </>
      );
    } else if (tela < TELA_DA_NOTA) {
      perguntas = (
        <>
          <p id="pesquisa-escala" className="sr-only">
            Marque de 1 a 4: 1 = discordo, 4 = concordo.
          </p>
          {TELAS_DOS_ITENS[tela - 1]!.map((i, k) => {
            const falta = itemSemResposta(i);
            return (
              <fieldset
                key={i}
                ref={k === 0 ? marcarTopo : undefined}
                tabIndex={k === 0 ? -1 : undefined}
                className={`m-0 border-0 p-0 focus:outline-none ${k > 0 ? 'mt-6' : ''}`}
                aria-describedby={['pesquisa-escala', falta ? `pesquisa-item-${i + 1}-erro` : ''].join(' ').trim()}
              >
                <legend className="p-0">
                  <span className={CLASSE_BLOCO} style={{ color: tons.neutro.texto }}>
                    Pergunta {i + 1} de {ITENS.length}
                  </span>{' '}
                  <span className={CLASSE_PERGUNTA}>{ITENS[i]}</span>
                </legend>
                {falta && <Falta id={`pesquisa-item-${i + 1}-erro`}>Falta responder esta pergunta.</Falta>}
                <div className="mt-3">
                  <Escala
                    nome={`pesquisa-item-${i + 1}`}
                    opcoes={[1, 2, 3, 4]}
                    valor={itens[i] ?? 0}
                    aoEscolher={(n) => setItens((atuais) => atuais.map((v, j) => (j === i ? n : v)))}
                    invalido={falta}
                    colunas="grid-cols-4 gap-2"
                    largura="min-w-11"
                  />
                </div>
                {/* V3 p. 11: "discordo" embaixo do 1 e "concordo" embaixo do 4, para a vista; o leitor de tela ouve a escala
                    pela descrição do grupo (WCAG 3.3.2). */}
                <p aria-hidden="true" className="m-0 mt-1 flex justify-between text-sm" style={{ color: tons.neutro.texto }}>
                  <span>discordo</span>
                  <span>concordo</span>
                </p>
              </fieldset>
            );
          })}
        </>
      );
    } else if (tela === TELA_DA_NOTA) {
      const falta = tentou && nps === -1;
      perguntas = (
        <fieldset
          ref={marcarTopo}
          tabIndex={-1}
          className="m-0 border-0 p-0 focus:outline-none"
          aria-describedby={['pesquisa-nps-nota', falta ? 'pesquisa-nps-erro' : ''].join(' ').trim()}
        >
          <legend className="p-0">
            <span className={CLASSE_BLOCO} style={{ color: tons.neutro.texto }}>
              Recomendação
            </span>{' '}
            <span className={CLASSE_PERGUNTA}>De 0 a 10, quanto recomendaria a parceria com a Aprender Editora?</span>
          </legend>
          {falta && <Falta id="pesquisa-nps-erro">Falta a nota de recomendação.</Falta>}
          <div className="mt-3">
            <Escala nome="pesquisa-nps" opcoes={NOTAS_NPS} valor={nps} aoEscolher={setNps} invalido={falta} colunas="grid-cols-6 gap-1.5" largura="w-full min-w-0" />
          </div>
          {/* V3 p. 11: os extremos explicados embaixo dos botões (WCAG 3.3.2). */}
          <p id="pesquisa-nps-nota" className="m-0 mt-2 flex flex-wrap gap-x-3 text-sm" style={{ color: tons.neutro.texto }}>
            <span>0 = nada provável</span> <span>10 = muito provável</span>
          </p>
        </fieldset>
      );
    } else {
      botao = 'Enviar respostas';
      perguntas = (
        <>
          <p ref={marcarTopo} tabIndex={-1} className={`m-0 ${CLASSE_BLOCO} focus:outline-none`} style={{ color: tons.neutro.texto }}>
            Última pergunta
          </p>
          <label htmlFor="pesquisa-comentario" className={CLASSE_PERGUNTA}>
            O que precisamos melhorar com urgência?
          </label>
          <textarea
            id="pesquisa-comentario"
            rows={5}
            aria-describedby="pesquisa-comentario-nota"
            className={`${CLASSE_CAMPO} mt-3`}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
          />
          <p id="pesquisa-comentario-nota" className="m-0 mt-2 text-sm" style={{ color: tons.neutro.texto }}>
            Resposta aberta, opcional.
          </p>
          {erros.length > 0 && (
            <div role="alert" className="mt-3 rounded border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.bolinhaVermelha, background: tons.vermelho.fundo, color: tons.vermelho.texto }}>
              <p className="m-0 font-semibold">Não foi possível enviar:</p>
              <ul className="m-0 pl-5">
                {erros.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      );
    }
    conteudo = (
      <form noValidate onSubmit={avancar} className="flex flex-1 flex-col">
        {perguntas}
        <div className={tela === 0 ? 'pt-3' : 'mt-auto pt-6'}>
          <BotaoPrincipal htmlType="submit" block style={ESTILO_BOTAO} {...(tela === 0 && { 'aria-describedby': 'pesquisa-consentimento' })}>
            {botao}
          </BotaoPrincipal>
        </div>
      </form>
    );
  }

  return (
    <>
      {/* Seção 4.2: no computador e a 768 px, a moldura do celular do desenho; abaixo de 640 px, a pesquisa ocupa a tela. */}
      <div className="sem-pesquisa-celular mx-auto w-full overflow-hidden bg-white sm:max-w-[23rem] sm:rounded-[2.5rem] sm:border-[10px] sm:border-solid sm:border-[#1f1f1f]">
        <FaixaDoCelular />
        {comPassos && (
          <div
            role="progressbar"
            aria-label="Progresso da pesquisa"
            aria-valuemin={1}
            aria-valuemax={TOTAL_DE_TELAS}
            aria-valuenow={progresso}
            aria-valuetext={`tela ${progresso} de ${TOTAL_DE_TELAS}`}
            // V3 p. 11: uma tira separada da faixa. A linha branca de 2 px (o fundo do celular) evita que a parte cheia, quase
            // da cor da faixa, pareça um pedaço dela.
            className="mt-0.5 h-1.5"
            style={{ background: VISUAL_SEMAFORO.borda }}
          >
            {/* WCAG 1.4.11: o verde do botão escolhido (3,7:1 contra o trilho); o #2aac55 do desenho dava 2,4:1. */}
            <div className="h-full" style={{ width: `${(progresso / TOTAL_DE_TELAS) * 100}%`, background: '#218743' }} />
          </div>
        )}
        <div className="flex flex-col p-4 sm:min-h-[34rem] sm:p-5">{conteudo}</div>
      </div>
      {/* V3 p. 11: a legenda embaixo do celular, com a bolinha do passo. */}
      {comPassos && (
        <p className="m-0 mt-3 flex items-center justify-center gap-2 font-semibold">
          <Bolinha numero={passo} />
          {passo <= PASSOS.length && <span className="sr-only">{`Passo ${passo} de ${PASSOS.length}: `}</span>}
          <span>{PASSOS[passo - 1] ?? 'Depois do envio'}</span>
        </p>
      )}
    </>
  );
}

export default function PesquisaArticulador(): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const [busca, setBusca] = useSearchParams();
  const token = busca.get('link');
  // Sem link no endereço, o primeiro link aberto (ou, sem nenhum, o primeiro do ciclo), que passa para o endereço: assim o
  // envio não troca de link sozinho.
  const padrao = token === null ? primeiroLink(dados, parametros) : null;
  const tokenPadrao = padrao ? tokenDoLink(padrao) : null;
  useEffect(() => {
    if (tokenPadrao) setBusca({ link: tokenPadrao }, { replace: true });
  }, [tokenPadrao, setBusca]);
  const link = token === null ? padrao : linkValido(dados, token);
  return (
    <div>
      {/* V3 p. 11 e T10-02: o título do fluxo e os selos da apresentação, fora do celular. */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-2 text-lg font-bold">Fluxo da pesquisa no celular</h2>
        <SeloNeutro>sem login</SeloNeutro>
        <SeloNeutro>link ou QR Code enviado pela gestora</SeloNeutro>
        <SeloNeutro>prazo de {parametros.dias_pesquisa} dias</SeloNeutro>
      </div>
      <Fluxo key={token ?? tokenPadrao ?? ''} link={link} />
      {/* V3 p. 11, Z5 (com o texto completo, crítica da especificação, T10-07). */}
      <div className="mt-6 flex gap-3 rounded-[10px] p-4" style={{ background: VISUAL_SEMAFORO.fundo }}>
        <Bolinha numero={5} />
        <p className="m-0">
          <strong>Depois do envio:</strong> tela de agradecimento; o link expira e não aceita segunda resposta. Para o
          sistema, o município “respondeu” quando ao menos um articulador responde no prazo.
        </p>
      </div>
    </div>
  );
}
