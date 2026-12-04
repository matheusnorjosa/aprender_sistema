/**
 * Semáforo — Tela 10, a pesquisa de satisfação no celular (PR K; V3 p. 11, V2 p. 7 e p. 18). DADOS SIMULADOS; nada é
 * gravado.
 *
 * O articulador abre o link que a gestora de referência mandou (um por articulador do município no ciclo; decisões 73 e
 * S10) e responde sem conta, em 4 passos, com 1 ou 2 perguntas por tela, como no V3: identificação, os 6 itens de 1 a 4
 * (1 + 2 + 2 + 1, como no 2º celular do V3, que junta a 2 e a 3), a nota de recomendação e o campo aberto. A barra de
 * progresso avança a cada uma das 7 telas (crítica T10-01). Depois do envio, o agradecimento; o mesmo link abre "já
 * respondido", e o link de outro ciclo ou depois do prazo, "link expirado" (V2 p. 7: uma resposta por token; o link expira no fim do prazo). A cor do município é
 * recalculada na hora (`useSemaforoDemo`), mas quem responde não a vê.
 *
 * Na demonstração, o link vem no endereço (`?link=`, `linkDaPesquisa.ts`; sem ele, abre o primeiro link aberto) e é
 * escolhido na faixa de cima (`DemonstracaoDaPesquisa`), fora do painel. O painel é o do desenho: o título do fluxo com os selos (T10-02), um
 * celular de cada vez e, embaixo, a legenda do passo e a Z5. A 360 px, a pesquisa ocupa a tela, sem a moldura do celular
 * (4.2).
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { LogoA } from './componentes/Moldura';
import { Bolinha, BotaoPrincipal, CLASSE_LINK, ComoLerEstaTela, SeloNeutro } from './componentes/PecasDoDesenho';
import { CampoMunicipio } from './componentes/PecasDoRegistro';
import { cicloAnterior, datasDoCiclo, FUNCOES_RESPONDENTE, nomeDoCiclo, periodoDoCiclo } from './dados';
import { caminhoDoLink, estadoDoLink, linkDoToken, linksDoMunicipio, NOME_DO_ESTADO, type LinkDaPesquisa } from './linkDaPesquisa';
import { diasUteis } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';

/**
 * Os 6 itens do V2 (p. 7, Formulário 1, Tela 2), na ordem dele, escritos como frase para a escala de concordância. Os
 * itens 2 e 3 têm o texto exato do V3 (p. 11); os outros seguem o mesmo jeito de frase, com o objeto do item do V2 (no
 * comentário ao lado), e esperam o dono aprovar (Para validar, "Texto dos 6 itens da pesquisa").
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
const { tons } = VISUAL_SEMAFORO;
const NOTAS_ITEM = [1, 2, 3, 4];
const NOTAS_NPS = Array.from({ length: 11 }, (_, i) => i);
const SEM_NOTA = -1;

/** As 7 telas: identificação, 4 de itens (`GRUPOS_DE_ITENS`), recomendação e campo aberto. */
const TELAS = 7;
/** Os itens (de 0) de cada tela de itens, como no V3 p. 11 (o 2º celular tem a pergunta 2 e a 3): 1 | 2 e 3 | 4 e 5 | 6. */
const GRUPOS_DE_ITENS = [[0], [1, 2], [3, 4], [5]] as const;
const TELA_RECOMENDACAO = GRUPOS_DE_ITENS.length + 1;
/** O passo do desenho (as legendas embaixo dos celulares, V3 p. 11, de 1 a 4) de cada tela; o 5 é só a Z5. */
const PASSO_DA_TELA = [1, 2, 2, 2, 2, 3, 4] as const;
const NOME_DO_PASSO = ['Identificação', 'Seis itens de 1 a 4', 'Nota de recomendação', 'Campo aberto e envio'];

/** O texto em versalete acima da pergunta ("PERGUNTA 2 DE 6", "RECOMENDAÇÃO"). */
const CLASSE_ACIMA = 'block text-sm font-semibold uppercase tracking-wide';
const CLASSE_PERGUNTA = 'block text-xl font-bold leading-snug';

/**
 * Os botões de 1 a 4 (ou de 0 a 10) do desenho, com no mínimo 44 × 44 px: rádios de verdade (as setas andam entre eles),
 * com o quadrado desenhado no lugar da bolinha. O escolhido fica verde com o número branco (C1).
 */
function Escala({
  id,
  acima,
  pergunta,
  opcoes,
  valor,
  aoEscolher,
  descricao,
  colunas,
  semResposta,
  children,
}: {
  id: string;
  acima: string;
  pergunta: string;
  opcoes: readonly number[];
  valor: number;
  aoEscolher: (n: number) => void;
  /** O id do texto que explica as pontas da escala. */
  descricao: string;
  colunas: string;
  semResposta: boolean;
  children?: ReactNode;
}): JSX.Element {
  const erro = `${id}-erro`;
  return (
    <div role="radiogroup" aria-labelledby={`${id}-titulo`} aria-describedby={descricao}>
      <p id={`${id}-titulo`} className="m-0 mb-3">
        <span className={CLASSE_ACIMA} style={{ color: VISUAL_SEMAFORO.textoCabecalho }}>
          {acima}
        </span>{' '}
        <span className={`${CLASSE_PERGUNTA} mt-2`}>{pergunta}</span>
      </p>
      <div className={`grid gap-1.5 ${colunas}`}>
        {opcoes.map((n) => (
          <label key={n} className="block cursor-pointer">
            <input
              type="radio"
              name={id}
              value={n}
              className="peer sr-only"
              checked={valor === n}
              onChange={() => aoEscolher(n)}
              aria-invalid={semResposta || undefined}
              // O erro vai no rádio, que recebe o foco no "Próxima" recusado: a descrição do grupo nem sempre é lida.
              aria-describedby={semResposta ? erro : undefined}
              aria-label={String(n)}
            />
            {/* O número já é o nome do rádio: escondido do leitor de tela, que não o lê duas vezes. */}
            <span
              aria-hidden="true"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-solid border-[#8c8c8c] bg-white text-lg font-semibold peer-checked:border-transparent peer-checked:bg-[#218743] peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#1e7a3d]"
            >
              {n}
            </span>
          </label>
        ))}
      </div>
      {children}
      {semResposta && (
        <p id={erro} className="m-0 mt-2 text-sm font-semibold" style={{ color: tons.vermelho.texto }}>
          Falta responder este item.
        </p>
      )}
    </div>
  );
}

/** "discordo" embaixo do 1 e "concordo" embaixo do 4: só para a vista; o leitor de tela ouve a escala na descrição. */
function Pontas(): JSX.Element {
  return (
    <p aria-hidden="true" className="m-0 mt-1.5 flex justify-between text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
      <span>discordo</span>
      <span>concordo</span>
    </p>
  );
}

/** G4: na Tela 10 não há barra nem menu; no topo de cada celular, a faixa verde, com o logo e "Pesquisa da parceria". */
function FaixaDoCelular(): JSX.Element {
  return (
    <div className="sem-celular flex items-center gap-3 px-4 py-3" style={{ background: VISUAL_SEMAFORO.barra }}>
      <LogoA tamanho={28} />
      <span className="text-base font-bold text-white">Pesquisa da parceria</span>
    </div>
  );
}

/** Agradecimento, "já respondido" e "link expirado" (Z5): o título recebe o foco quando a tela muda. */
function TelaFinal({ titulo, children }: { titulo: string; children: ReactNode }): JSX.Element {
  return (
    <div>
      <h3 tabIndex={-1} className="pesquisa-topo m-0 text-xl font-bold outline-none">
        {titulo}
      </h3>
      {children}
    </div>
  );
}

/** Um celular: a faixa verde, a barra de progresso e a tela do passo. Montado de novo a cada link (`key`). */
function Celular({ link }: { link: LinkDaPesquisa }): JSX.Element {
  const { dados, parametros, registrarResposta } = useSemaforoDemo();
  const id = useId();
  const [tela, setTela] = useState(0);
  const [funcao, setFuncao] = useState('');
  const [identificacao, setIdentificacao] = useState('');
  const [itens, setItens] = useState<readonly number[]>(() => ITENS.map(() => SEM_NOTA));
  const [nps, setNps] = useState(SEM_NOTA);
  const [comentario, setComentario] = useState('');
  /** Depois de um "Próxima" recusado, o que falta fica marcado (WCAG 3.3.1). */
  const [tentou, setTentou] = useState(false);
  const [erros, setErros] = useState<readonly string[]>([]);
  const [enviada, setEnviada] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const mudou = useRef(false);

  // A tela troca no mesmo lugar: o foco vai para o começo da tela nova, para o leitor de tela ler a pergunta.
  useEffect(() => {
    const celular = raiz.current;
    if (!mudou.current || !celular) return;
    // A 360 px, o foco sozinho rolava só até a pergunta, e a faixa verde e a barra de progresso ficavam embaixo da faixa
    // DADOS SIMULADOS (presa no topo). Com o topo do celular escondido, a página rola até ele; o `scroll-padding-top` da
    // página (integra.css) desconta a faixa. O jsdom dos testes não tem `scrollIntoView`.
    const folga = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    if (celular.getBoundingClientRect().top < folga) celular.scrollIntoView?.({ block: 'start' });
    celular.querySelector<HTMLElement>('.pesquisa-topo')?.focus({ preventScroll: true });
  }, [tela, enviada]);

  const municipio = dados.municipios.find((m) => m.id === link.municipio)!;
  const estado = enviada ? 'enviada' : estadoDoLink(dados, link, parametros);
  const prazo = formatarDia(periodoDoCiclo(link.ciclo, parametros).prazo_pesquisa);
  // Fora da pesquisa aberta, sem legenda: o "Depois do envio" é a Z5, logo abaixo.
  const passo = estado === 'aberto' ? PASSO_DA_TELA[tela] ?? 1 : null;
  const pares: readonly number[] = GRUPOS_DE_ITENS[tela - 1] ?? [];
  const semFuncao = tentou && funcao === '';

  const irPara = (proxima: number): void => {
    mudou.current = true;
    setTentou(false);
    setTela(proxima);
  };

  /** Foca o primeiro campo do que falta; sem falta, segue. */
  const seguir = (e: FormEvent): void => {
    e.preventDefault();
    const faltaItem = pares.find((i) => itens[i] === SEM_NOTA);
    const falta =
      tela === 0 && funcao === ''
        ? `${id}-funcao`
        : faltaItem !== undefined
          ? `${id}-item-${faltaItem + 1}`
          : tela === TELA_RECOMENDACAO && nps === SEM_NOTA
            ? `${id}-nps`
            : null;
    if (falta) {
      // O erro tem de estar desenhado quando o foco chega: o leitor de tela lê a descrição nesse instante e não a relê.
      flushSync(() => setTentou(true));
      const alvo = document.getElementById(falta);
      (alvo?.tagName === 'SELECT' ? alvo : alvo?.querySelector<HTMLElement>('input'))?.focus();
      return;
    }
    if (tela < TELAS - 1) {
      irPara(tela + 1);
      return;
    }
    const r = registrarResposta({
      municipio: link.municipio,
      ciclo: link.ciclo,
      articulador: link.articulador,
      funcao_respondente: funcao,
      identificacao: identificacao.trim() === '' ? null : identificacao.trim(),
      itens,
      nps,
      comentario: comentario.trim(),
    });
    if (!r.ok) {
      setErros(r.erros);
      return;
    }
    mudou.current = true;
    setEnviada(true);
  };

  const progresso = estado === 'aberto' ? Math.round(((tela + 1) / TELAS) * 100) : 100;

  return (
    <>
      <div
        ref={raiz}
        // O recorte é só do canto arredondado (sm): a 360 px, sem borda, ele cortava o contorno de foco das notas da ponta.
        className="mx-auto flex w-full flex-col bg-white sm:min-h-[40rem] sm:overflow-hidden sm:max-w-[23rem] sm:rounded-[2.5rem] sm:border-[10px] sm:border-solid sm:border-[#1f1f1f]"
      >
        <FaixaDoCelular />
        {estado === 'aberto' || estado === 'enviada' ? (
          <div
            role="progressbar"
            aria-label="Progresso da pesquisa"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progresso}
            aria-valuetext={estado === 'aberto' ? `tela ${tela + 1} de ${TELAS}` : 'enviada'}
            className="h-1.5"
            style={{ background: VISUAL_SEMAFORO.borda }}
          >
            {/* O verde do botão: 3:1 no trilho (WCAG 1.4.11; o destaque dava 2,47:1). */}
            <div className="h-full" style={{ width: `${progresso}%`, background: VISUAL_SEMAFORO.principal }} />
          </div>
        ) : (
          <div aria-hidden="true" className="h-1.5" style={{ background: VISUAL_SEMAFORO.borda }} />
        )}
        {/* A 360 px, sem a moldura, o painel já dá a margem: sem a dele, as 6 notas da recomendação cabem numa linha. */}
        <div className="flex flex-1 flex-col py-5 sm:px-4">
          {estado === 'enviada' && (
            <TelaFinal titulo="Obrigado!">
              <p className="m-0 mt-2">Sua resposta foi registrada. Este link não aceita segunda resposta.</p>
            </TelaFinal>
          )}
          {estado === 'respondido' && (
            <TelaFinal titulo="Esta pesquisa já foi respondida">
              <p className="m-0 mt-2">Cada link aceita uma resposta só, e a deste link já chegou. Obrigado pela participação!</p>
            </TelaFinal>
          )}
          {estado === 'vencido' && (
            <TelaFinal titulo="Este link expirou">
              <p className="m-0 mt-2">
                O prazo para responder a pesquisa do {nomeDoCiclo(link.ciclo)} terminou em {prazo}. Para falar da parceria, procure a gestora
                de referência do seu município.
              </p>
            </TelaFinal>
          )}
          {estado === 'aberto' && (
            <form onSubmit={seguir} noValidate className="flex flex-1 flex-col">
              {tela === 0 && (
                <>
                  <h3 tabIndex={-1} className="pesquisa-topo m-0 text-xl font-bold outline-none">
                    {/* V3 p. 11: "Município D · Ciclo 4", sem o ano. */}
                    {nomeDoMunicipio(municipio)} · Ciclo {link.ciclo.split('.')[1]}
                  </h3>
                  <p className="m-0 mt-1" style={{ color: VISUAL_SEMAFORO.apoio }}>
                    Leva cerca de 3 minutos. Sua identificação é opcional.
                  </p>
                  <label htmlFor={`${id}-funcao`} className={`${CLASSE_ROTULO} mt-4`}>
                    Sua função
                  </label>
                  <select
                    id={`${id}-funcao`}
                    className={`${CLASSE_CAMPO} min-h-11 text-base ${semFuncao ? 'border-2 border-[#d34340]' : ''}`}
                    value={funcao}
                    onChange={(e) => setFuncao(e.target.value)}
                    {...(semFuncao && { 'aria-invalid': true, 'aria-describedby': `${id}-funcao-erro` })}
                  >
                    <option value="">Escolha a sua função</option>
                    {FUNCOES_RESPONDENTE.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                  {semFuncao && (
                    <p id={`${id}-funcao-erro`} className="m-0 mt-1 text-sm font-semibold" style={{ color: tons.vermelho.texto }}>
                      Escolha a sua função.
                    </p>
                  )}
                  <label htmlFor={`${id}-nome`} className={`${CLASSE_ROTULO} mt-4`}>
                    Nome (opcional)
                  </label>
                  <input
                    id={`${id}-nome`}
                    type="text"
                    autoComplete="name"
                    className={`${CLASSE_CAMPO} min-h-11 text-base`}
                    value={identificacao}
                    onChange={(e) => setIdentificacao(e.target.value)}
                  />
                </>
              )}
              {pares.length > 0 && (
                <div className="pesquisa-topo space-y-6 outline-none" tabIndex={-1}>
                  {pares.map((i) => (
                    <div key={i} id={`${id}-item-${i + 1}`}>
                      <Escala
                        id={`${id}-i${i + 1}`}
                        acima={`Pergunta ${i + 1} de ${ITENS.length}`}
                        pergunta={ITENS[i]!}
                        opcoes={NOTAS_ITEM}
                        valor={itens[i] ?? SEM_NOTA}
                        aoEscolher={(n) => setItens((atuais) => atuais.map((v, k) => (k === i ? n : v)))}
                        descricao={`${id}-escala`}
                        colunas="grid-cols-4"
                        semResposta={tentou && itens[i] === SEM_NOTA}
                      >
                        <Pontas />
                      </Escala>
                    </div>
                  ))}
                  {/* Por último: no começo, o espaço do space-y-6 empurrava a 1ª pergunta para baixo. */}
                  <p id={`${id}-escala`} className="sr-only">
                    1 = discordo, 4 = concordo.
                  </p>
                </div>
              )}
              {tela === TELA_RECOMENDACAO && (
                <div id={`${id}-nps`} className="pesquisa-topo outline-none" tabIndex={-1}>
                  <Escala
                    id={`${id}-recomendacao`}
                    acima="Recomendação"
                    pergunta="De 0 a 10, quanto recomendaria a parceria com a Aprender Editora?"
                    opcoes={NOTAS_NPS}
                    valor={nps}
                    aoEscolher={setNps}
                    descricao={`${id}-pontas-nps`}
                    // 0 a 5 e 6 a 10, como no desenho; com menos de 6 × 44 px (320 px, zoom de 400%), quebra em mais linhas.
                    colunas="grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]"
                    semResposta={tentou && nps === SEM_NOTA}
                  >
                    <p id={`${id}-pontas-nps`} className="m-0 mt-1.5 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                      <span>0 = nada provável</span> <span>10 = muito provável</span>
                    </p>
                  </Escala>
                </div>
              )}
              {tela === TELAS - 1 && (
                <>
                  <p className="pesquisa-topo m-0 outline-none" tabIndex={-1}>
                    <span className={CLASSE_ACIMA} style={{ color: VISUAL_SEMAFORO.textoCabecalho }}>
                      Última pergunta
                    </span>
                  </p>
                  <label htmlFor={`${id}-comentario`} className={`${CLASSE_PERGUNTA} mb-3 mt-2`}>
                    O que precisamos melhorar com urgência?
                  </label>
                  <textarea
                    id={`${id}-comentario`}
                    rows={5}
                    aria-describedby={`${id}-comentario-nota`}
                    className={`${CLASSE_CAMPO} text-base`}
                    value={comentario}
                    onChange={(e) => setComentario(e.target.value)}
                  />
                  <p id={`${id}-comentario-nota`} className="m-0 mt-2 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                    Resposta aberta, opcional.
                  </p>
                </>
              )}
              <div className="mt-auto pt-6">
                {tela === 0 && (
                  <p className="m-0 mb-3 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                    Ao continuar, você concorda com o uso das respostas para o acompanhamento da parceria.
                  </p>
                )}
                {erros.length > 0 && (
                  <ul role="alert" className="m-0 mb-3 pl-5 text-sm font-semibold" style={{ color: tons.vermelho.texto }}>
                    {erros.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
                {/* 44 px de altura, como os botões das notas (o grande do antd tem 40). */}
                <BotaoPrincipal htmlType="submit" block style={{ height: 44 }}>
                  {tela === 0 ? 'Começar' : tela === TELAS - 1 ? 'Enviar respostas' : 'Próxima'}
                </BotaoPrincipal>
              </div>
            </form>
          )}
        </div>
      </div>
      {/* V3 p. 11: a legenda embaixo do celular, com a bolinha do passo. */}
      {passo !== null && (
        <p className="m-0 mt-3 flex items-center justify-center gap-2 font-semibold">
          <Bolinha numero={passo} />
          <span>{NOME_DO_PASSO[passo - 1]}</span>
        </p>
      )}
    </>
  );
}

/** O painel do desenho: o título do fluxo com os selos, o celular do link e a Z5. */
export default function PesquisaArticulador(): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const [busca] = useSearchParams();
  // A cada navegação, um celular novo: o mesmo link clicado de novo depois do envio abre "já respondida".
  const { key } = useLocation();
  const token = busca.get('link');
  const link = linkDoToken(dados, token);
  // Sem link (a porta do perfil e o cartão do Mapa), abre o primeiro link aberto: o celular do desenho já no passo 1.
  const padrao =
    token === null ? dados.municipios.flatMap((m) => linksDoMunicipio(dados, m)).find((l) => estadoDoLink(dados, l, parametros) === 'aberto') : undefined;
  if (padrao) return <Navigate replace to={caminhoDoLink(padrao)} />;
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="m-0 text-xl font-bold">Fluxo da pesquisa no celular</h2>
        <SeloNeutro>sem login</SeloNeutro>
        <SeloNeutro>link ou QR Code enviado pela gestora</SeloNeutro>
        <SeloNeutro>prazo de {parametros.dias_uteis_pesquisa} dias</SeloNeutro>
      </div>
      {link ? (
        <Celular key={key} link={link} />
      ) : (
        <p className="m-0 rounded-[10px] border border-solid p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
          Escolha, na faixa de cima, o município do link: a pesquisa abre no primeiro link dele, como o articulador veria no celular.
        </p>
      )}
      {/* V3 p. 11, Z5 (crítica T10-07). */}
      <p className="m-0 mt-5 flex gap-3 rounded-[10px] p-4" style={{ background: VISUAL_SEMAFORO.fundo }}>
        <Bolinha numero={5} />
        <span>
          <strong>Depois do envio:</strong> tela de agradecimento; o link expira e não aceita segunda resposta. Para o sistema, o município
          “respondeu” quando ao menos um articulador responde no prazo.
        </span>
      </p>
    </div>
  );
}

/**
 * G9 e A11: o que só existe na demonstração, na faixa acima do título. Quem vê a tela, o ciclo e o prazo, e os links do
 * município escolhido: um por articulador, mais um do ciclo passado, para ver o "link expirado".
 */
export function DemonstracaoDaPesquisa(): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const [busca] = useSearchParams();
  const navigate = useNavigate();
  const token = busca.get('link');
  const aberto = linkDoToken(dados, token);
  const escolhido = aberto ? dados.municipios.find((m) => m.id === aberto.municipio) : undefined;
  /**
   * Trocar o município abre o primeiro link dele, e não deixa no celular a pesquisa do município anterior. Substitui a
   * entrada do histórico: o select fechado muda a cada seta, e cada tecla empilharia uma.
   */
  const abrirMunicipio = (id: string): void => {
    const m = dados.municipios.find((x) => x.id === Number(id));
    const primeiro = m && linksDoMunicipio(dados, m)[0];
    if (primeiro) void navigate(caminhoDoLink(primeiro), { replace: true });
  };
  const ciclo = dados.ciclo_atual;
  const periodo = periodoDoCiclo(ciclo, parametros);
  const links = escolhido ? linksDoMunicipio(dados, escolhido) : [];
  const vencido = links[0] && { ...links[0], ciclo: cicloAnterior(ciclo) };
  return (
    <>
      <p className="m-0">
        Na versão real, esta tela é só de quem responde (diretor(a) de ensino, técnico(a) que acompanha os projetos ou secretário(a)): abre
        pelo link ou QR Code que a gestora de referência envia, sem conta, um por articulador, uma vez por ciclo. As respostas aparecem na
        aba Pesquisas da Ficha do município.
      </p>
      <p className="m-0 mt-1">
        {nomeDoCiclo(ciclo)} ({datasDoCiclo(ciclo)}) · link enviado pela gestora de referência em {formatarDia(periodo.envio_pesquisa)} · prazo
        para responder: {formatarDia(periodo.prazo_pesquisa)} ({diasUteis(parametros.dias_uteis_pesquisa)}) · hoje: {formatarDia(dados.data_referencia)}
      </p>
      <div className="mt-2 w-full sm:w-80">
        <CampoMunicipio id="pesquisa-municipio" rotulo="Município do link" valor={escolhido ? String(escolhido.id) : ''} aoMudar={abrirMunicipio} />
      </div>
      {escolhido && vencido && (
        <ul aria-label="Links do município" className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
          {[...links, vencido].map((l) => {
            const t = caminhoDoLink(l);
            const naTela = t.endsWith(`=${token ?? ''}`);
            return (
              <li key={t}>
                {/* Verde e sublinhado (L6, WCAG 1.4.1), também no foco e no hover, que o reset do antd tirava; o do celular diz
                    "(na tela)", e não só pela cor. */}
                <Link to={t} aria-current={naTela ? 'page' : undefined} className={`${CLASSE_LINK} !underline inline-block py-1 font-semibold`}>
                  {l.articulador}
                  {l.ciclo !== ciclo && ` · ${nomeDoCiclo(l.ciclo)}`} · {NOME_DO_ESTADO[estadoDoLink(dados, l, parametros)]}
                  {naTela && ' (na tela)'}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** G8: o "Como ler esta tela" e o "Por que assim" da p. 11, com os textos do desenho. */
export function ComoLerPesquisa(): JSX.Element {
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
