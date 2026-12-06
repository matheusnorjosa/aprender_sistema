/**
 * A moldura do Semáforo no desenho V3 (especificação de fidelidade de 02/12/2026, G1 a G10 e A11): a faixa da
 * demonstração com o caminho de volta ao Mapa e o "Ver como" (fora da barra verde), a barra do topo com o logo, o menu
 * do perfil, o sino de alertas e o selo, a faixa do celular da Tela 10, o cabeçalho de cada tela (linha de cima, título
 * e pergunta) e o aviso das telas que ainda não chegaram (D16).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button, Typography } from 'antd';
import { BellOutlined } from '@ant-design/icons';

import { useAcesso } from '../../../../contexts/AcessoContext';
import { CLASSE_CAMPO } from '../../ica/componentes/estilos';
import { FAIXA_DEMONSTRACAO as FAIXA, VISUAL_SEMAFORO } from '../../visual';
import {
  caminhoDe,
  ehPropriaTela,
  ITENS,
  itemAtivo,
  PERFIS,
  perfilPorChave,
  RAIZ,
  usePerfil,
  type ChaveItem,
  type ChavePerfil,
  type DadosDaTela,
  type Perfil,
} from '../navegacao';
import { avisosDaDemonstracao, avisosDoPerfil, GATILHOS, type Aviso, type Destinatario } from '../avisos';
import { coordenadorDaDemonstracao } from '../listaDeTarefas';
import { gestoraDaDemonstracao } from '../rede';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import { useEstadoDaFicha } from '../voltarDaFicha';
import { Selo } from './PecasDoDesenho';

const { Title } = Typography;

/** O logo "a" num quadrado branco, como no desenho (o mesmo "a" do `public/logo.svg`). Enfeite: fica fora do nome lido. */
export function LogoA({ tamanho }: { tamanho: number }): JSX.Element {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-lg bg-white" style={{ width: tamanho, height: tamanho }}>
      <svg viewBox="0 0 500 500" width={tamanho * 0.8} height={tamanho * 0.8} focusable="false">
        <g transform="translate(0,500) scale(0.1,-0.1)">
          <path
            fill="#1f1f1f"
            d="M2300 3999 c-98 -11 -258 -47 -343 -79 -76 -28 -110 -58 -137 -122 -54 -125 9 -252 145 -289 34 -10 56 -8 145 14 332 83 580 48 674 -93 29 -45 56 -135 56 -191 l0 -37 -62 19 c-367 111 -785 53 -975 -136 -96 -97 -143 -224 -143 -390 0 -176 46 -292 158 -397 122 -114 264 -163 467 -162 206 1 341 45 477 158 37 31 69 56 71 56 3 0 7 -17 11 -38 7 -49 63 -114 121 -142 56 -27 162 -30 217 -6 54 23 103 70 127 121 20 44 21 57 21 559 0 426 -3 528 -16 597 -72 382 -346 573 -814 568 -63 -1 -153 -6 -200 -10z m429 -1059 c115 -32 111 -28 111 -123 0 -65 -5 -92 -24 -132 -58 -123 -195 -195 -372 -195 -182 0 -284 79 -284 220 0 133 71 211 224 246 82 19 248 11 345 -16z"
          />
          <path
            fill={VISUAL_SEMAFORO.principal}
            d="M1110 1695 l0 -165 425 0 c343 0 432 -3 458 -14 18 -8 201 -138 407 -290 206 -152 395 -286 420 -298 65 -31 187 -31 251 0 75 37 125 87 161 160 l33 67 4 187 3 188 294 0 294 0 0 165 0 165 -415 0 c-456 0 -459 0 -490 -60 -12 -24 -15 -76 -15 -290 0 -143 -3 -260 -7 -260 -5 0 -170 119 -368 265 -198 145 -384 276 -413 290 -102 50 -151 55 -614 55 l-428 0 0 -165z"
          />
        </g>
      </svg>
    </span>
  );
}

/**
 * G9 e A11: o caminho de volta (à Integra e ao Mapa, o índice), o aviso da demonstração e o "Ver como" dos 8 perfis. A
 * lista só guarda a escolha: percorrê-la pelas setas não troca de tela (no Chrome, cada seta já dispara o `change`); o
 * "Abrir" leva à porta do perfil. `aviso`: outro aviso que só existe na demonstração (ex.: quem vê na versão real),
 * abaixo do "Ver como".
 */
export function FaixaDaDemonstracao({ aviso }: { aviso?: string | undefined }): JSX.Element {
  const { perfil, escolher } = usePerfil();
  const navegar = useNavigate();
  const noMapa = caminhoDe(useLocation().pathname) === '';
  const abrir = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const chave = new FormData(e.currentTarget).get('perfil') as ChavePerfil;
    escolher(chave);
    void navegar(`${RAIZ}/${perfilPorChave(chave).porta}`);
  };
  return (
    <div
      data-faixa-demonstracao
      className="mb-4 rounded border-l-4 border-solid p-3 text-sm print:hidden"
      style={{ background: FAIXA.fundo, color: FAIXA.texto, borderColor: FAIXA.borda }}
    >
      <p className="m-0">
        <Link to="/integra">Integra</Link>
        <span aria-hidden="true"> › </span>
        {noMapa ? <span aria-current="page">Semáforo</span> : <Link to={RAIZ}>Semáforo</Link>}
      </p>
      <p className="m-0 mt-1">
        O que você registrar ou publicar no Semáforo vale só enquanto estiver nele: ir para outra parte da Integra ou
        recarregar a página volta tudo ao original.
      </p>
      <form className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1" onSubmit={abrir}>
        <label htmlFor="semaforo-ver-como" className="font-semibold">
          Ver como
        </label>
        <div className="w-full sm:w-72">
          {/* A chave remonta a lista quando o perfil muda por fora (o "voltar" do navegador, um link do Mapa). */}
          <select
            key={perfil.chave}
            id="semaforo-ver-como"
            name="perfil"
            aria-describedby="semaforo-ver-como-ajuda"
            className={`${CLASSE_CAMPO} min-h-10`}
            defaultValue={perfil.chave}
          >
            {PERFIS.map((p) => (
              <option key={p.chave} value={p.chave}>
                {p.nome}
              </option>
            ))}
          </select>
        </div>
        <Button htmlType="submit" size="large">
          Abrir
        </Button>
        <span id="semaforo-ver-como-ajuda">Escolha o perfil e clique em Abrir: abre a porta de entrada dele.</span>
      </form>
      {aviso && <p className="m-0 mt-2">{aviso}</p>}
    </div>
  );
}

/** O nome de quem recebe, na frase "Seria enviado para …". */
const NOME_DO_DESTINATARIO: Readonly<Record<Destinatario, string>> = {
  spe: 'SPE',
  gestora_referencia: 'gestora de referência',
  pedagogica: 'gestora pedagógica',
  coordenador: 'coordenador',
  formador: 'formador',
  relacionamento: 'Relacionamento',
  lider: 'Líder do NFP',
  diretoria: 'Diretoria',
  articulador: 'articulador',
};

/** "a", "a e b", "a, b e c". */
const juntar = (itens: readonly string[]): string => (itens.length <= 1 ? (itens[0] ?? '') : `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`);

/** O sino mostra os mais novos; o número diz quantos são. */
const NO_SINO = 10;

/**
 * G1 a G3 e G10: a barra verde-escura com os cantos de cima arredondados, o logo, o menu do perfil (o item ativo numa
 * pílula, D2b; `aria-current` "page" na própria tela e "true" numa subtela), o sino com o número escrito e o selo. A
 * 768 e a 360 px os itens quebram linha; abaixo de 576 px o sino e o selo descem para a 2ª linha (4.2).
 *
 * "Configurações" (a Tela 11) só aparece para quem tem `manage_ica_pesos` (SPE e superusuários; decisão do dono de
 * 03/12/2026): na demonstração, no menu do perfil SPE.
 *
 * O sino abre a lista embaixo da barra; Esc, clicar fora ou trocar de tela fecham. D18 e d3 p20: os avisos das duas
 * últimas semanas que seriam enviados ao perfil (`avisos.ts`), cada um com "Seria enviado para …" e o link para o
 * município (a Ficha, para quem a abre, D5) ou para a tela do perfil.
 */
export function BarraDoTopo({ perfil, alertas }: { perfil: Perfil; alertas: readonly Aviso[] }): JSX.Element {
  const { pathname } = useLocation();
  const caminho = caminhoDe(pathname);
  const { canManageIcaPesos } = useAcesso().caps;
  const menu = perfil.menu.filter((chave) => chave !== 'administracao' || canManageIcaPesos);
  const ativo = itemAtivo(menu, caminho);
  // Na demonstração, a gestora de referência escolhida (guardada na sessão) segue em "Meu painel" e "Tarefas", de
  // qualquer tela (X-01: a lista dos municípios do perfil). Na versão real, a carteira sai de quem entrou.
  const { gestoraDaDemo: daSessao } = usePerfil();
  const gestora = perfil.chave === 'gestora_referencia' ? daSessao : null;
  const destino = (chave: ChaveItem): string =>
    `${RAIZ}/${ITENS[chave].rota}${gestora !== null && (chave === 'gestora' || chave === 'tarefas') ? `?gestora=${gestora}` : ''}`;
  // Aberto só no endereço em que foi aberto: trocar de tela fecha a lista.
  const [abertoEm, setAbertoEm] = useState<string | null>(null);
  const aberto = abertoEm === pathname;
  const caixa = useRef<HTMLDivElement>(null);
  const sino = useRef<HTMLButtonElement>(null);
  const estadoDaFicha = useEstadoDaFicha();
  const n = alertas.length;

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e: MouseEvent): void => {
      if (!caixa.current?.contains(e.target as Node)) setAbertoEm(null);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Escape' || !aberto) return;
    setAbertoEm(null);
    sino.current?.focus();
  };

  return (
    <div
      ref={caixa}
      onKeyDown={aoTeclar}
      // O Tab que sai da caixa fecha a lista, como o clique fora: sem link na lista (o coordenador), o foco ia para a
      // tela e o Esc não a fechava mais. Sem `relatedTarget` (clique num texto da lista), quem fecha é o clique fora.
      onBlur={(e) => {
        if (aberto && e.relatedTarget !== null && !caixa.current?.contains(e.relatedTarget)) setAbertoEm(null);
      }}
      className="print:hidden"
    >
      <div className="sem-barra flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-[11px] px-3 py-2.5 sm:px-4" style={{ background: VISUAL_SEMAFORO.barra }}>
        <LogoA tamanho={36} />
        {menu.length > 0 && (
          // Nunca mais estreito que 12rem: sem espaço, o sino e o selo descem, em vez de o menu passar por baixo deles.
          <nav aria-label="Telas do Semáforo" className="min-w-48 flex-1">
            <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
              {menu.map((chave) => {
                const { rotulo } = ITENS[chave];
                const atual = chave === ativo;
                return (
                  <li key={chave}>
                    <Link
                      to={destino(chave)}
                      aria-current={atual ? (ehPropriaTela(chave, caminho) ? 'page' : 'true') : undefined}
                      className={`inline-block rounded-md px-3 py-2 text-[15px] leading-6 no-underline hover:underline ${atual ? 'font-bold' : ''}`}
                      style={atual ? { background: VISUAL_SEMAFORO.ativoFundo, color: VISUAL_SEMAFORO.ativoTexto } : { color: '#fff' }}
                    >
                      {rotulo}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
        <div className="flex basis-full items-center justify-end gap-3 sm:ml-auto sm:basis-auto">
          <button
            ref={sino}
            type="button"
            aria-expanded={aberto}
            aria-controls="semaforo-alertas"
            aria-label={`Alertas, ${n === 1 ? '1 novo' : `${n} novos`}`}
            onClick={() => setAbertoEm(aberto ? null : pathname)}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-solid border-white bg-transparent px-3 text-base font-semibold text-white"
          >
            <BellOutlined aria-hidden="true" />
            <span className="tabular-nums">{n}</span>
          </button>
          {perfil.selo && (
            <span
              className="sem-selo rounded-full px-3 py-1.5 text-sm font-bold"
              style={{ background: VISUAL_SEMAFORO.ativoFundo, color: VISUAL_SEMAFORO.ativoTexto }}
            >
              <span className="sr-only">Perfil: </span>
              <span>{perfil.selo}</span>
            </span>
          )}
        </div>
      </div>
      <section id="semaforo-alertas" aria-label="Alertas" hidden={!aberto} className="border-0 border-b border-solid p-3 sm:px-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
        {/* Fechado, sem conteúdo: a lista só existe aberta (o texto escondido seria lido por quem varre a página). */}
        {!aberto ? null : n === 0 ? (
          <p className="m-0">Nenhum alerta novo.</p>
        ) : (
          <>
            {/* d3 p20: o e-mail é sugestão do desenho. */}
            <p className="m-0 mb-2 text-sm">
              Demonstração: nada é enviado. Cada aviso diz para quem iria, no sino e por e-mail <Selo tom="amarelo">sugestão</Selo>.
            </p>
            <ul className="m-0 list-none space-y-1 p-0">
              {alertas.slice(0, NO_SINO).map((a) => {
                const para = perfil.abreFicha && a.municipio !== undefined ? `${RAIZ}/municipio/${a.municipio}${a.aba ? `?aba=${a.aba}` : ''}` : `${RAIZ}/${perfil.porta}`;
                return (
                  <li key={a.id}>
                    {/* O link que levaria à própria tela não leva a lugar nenhum: fica só o texto. Clicar fecha a lista. */}
                    {para === pathname ? (
                      <span>{a.texto}</span>
                    ) : (
                      <Link to={para} state={estadoDaFicha} onClick={() => setAbertoEm(null)}>
                        {a.texto}
                      </Link>
                    )}{' '}
                    <span className="text-sm">
                      · {GATILHOS[a.gatilho].situacao} · Seria enviado para {juntar(a.destinatarios.map((d) => NOME_DO_DESTINATARIO[d]))}, no sino e por e-mail.
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {aberto && n > NO_SINO && (
          <p className="m-0 mt-2 text-sm">
            Mostrando os {NO_SINO} mais novos de {n} avisos das duas últimas semanas.
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * G4: na Tela 10 não há barra nem menu; no lugar, a faixa verde do celular, com o logo e "Pesquisa da parceria". Ela
 * fica no topo do celular, dentro da tela da pesquisa (`PesquisaArticulador`).
 */
export function FaixaDoCelular(): JSX.Element {
  return (
    <div className="sem-celular flex items-center gap-3 px-4 py-3" style={{ background: VISUAL_SEMAFORO.barra }}>
      <LogoA tamanho={32} />
      <span className="text-base font-bold text-white">Pesquisa da parceria</span>
    </div>
  );
}

/** O painel branco de cada tela: a barra no topo (na Tela 10, nenhuma: a faixa fica no celular) e a tela embaixo. */
function Painel({ celular = false, children }: { celular?: boolean | undefined; children: ReactNode }): JSX.Element {
  const { perfil, gestoraDaDemo } = usePerfil();
  const { dados, situacoes, parametros } = useSemaforoDemo();
  const todos = useMemo(() => avisosDaDemonstracao(dados, situacoes, parametros), [dados, situacoes, parametros]);
  // A gestora de referência da demonstração recebe só os da carteira dela (V2 p4; decisão de 04/12: os alertas são da de
  // referência), também sem gestora escolhida (a padrão, `gestoraDaDemonstracao`); o coordenador, só os dele e dos
  // municípios dele (d3 p20), o mesmo coordenador da Tela 7.
  const coordenador = perfil.chave === 'coordenador' ? coordenadorDaDemonstracao(dados) : null;
  const daDemo = perfil.chave === 'gestora_referencia' ? gestoraDaDemonstracao(dados, gestoraDaDemo) : undefined;
  const carteira =
    daDemo !== undefined
      ? new Set(dados.municipios.filter((m) => m.gestora_referencia === daDemo.id).map((m) => m.id))
      : coordenador !== null
        ? new Set(dados.municipios.filter((m) => m.projetos.some((p) => p.coordenador === coordenador)).map((m) => m.id))
        : null;
  const alertas = avisosDoPerfil(todos, perfil.chave, carteira, coordenador);
  return (
    <div className="sem-painel">
      {!celular && <BarraDoTopo perfil={perfil} alertas={alertas} />}
      <div className="p-3 sm:p-5">{children}</div>
    </div>
  );
}

/** G7: o logo, a linha de cima em caixa alta, o título da tela (h1) e a caixa "Pergunta que a tela responde". */
export function CabecalhoDaTela({ tela }: { tela: Pick<DadosDaTela, 'titulo' | 'linhaDeCima' | 'pergunta' | 'caixaAoLado'> }): JSX.Element {
  return (
    <div className={`mb-4 flex flex-wrap items-center justify-between gap-4 ${tela.caixaAoLado ? 'xl:flex-nowrap' : ''}`}>
      <div className="flex min-w-0 items-center gap-4">
        <LogoA tamanho={56} />
        <div className="min-w-0">
          {/* A linha de cima não dá a largura do bloco (`contain: inline-size`): é o título que dá, e ela quebra dentro dele.
              Na fonte do Linux, a do Comitê ("Tela 1 · SPE e gestora operacional (gestoras pedagógicas participam)") passava
              o título em 54 px, e a 1280 px a caixa da pergunta descia (medido em 05/12). */}
          {tela.linhaDeCima && (
            <p className="m-0 text-sm font-bold uppercase tracking-wider [contain:inline-size]" style={{ color: VISUAL_SEMAFORO.link }}>
              {tela.linhaDeCima}
            </p>
          )}
          {/* Negrito (700): o 800 não existe na fonte do sistema, e o navegador desenhava o Black (900). */}
          <Title level={1} className="!m-0" style={{ fontSize: 'clamp(1.625rem, 4vw, 2.375rem)', fontWeight: 700, lineHeight: 1.15 }}>
            {tela.titulo}
          </Title>
        </div>
      </div>
      {/*
        A caixa encolhe até 20rem para ficar ao lado do título; com menos espaço, desce. Com `caixaAoLado` (Telas 9 e 11),
        de 1280 px para cima (xl) ela fica sempre à direita, como no desenho (i4 p13 e p15), com ao menos 34% da linha: é o
        título longo que quebra (T9-01, 2 linhas). Com 36%, a 1280 px o título da Tela 9 ficava com 540 px, e na fonte do
        Linux "Registro da reunião de escuta" tem 543: ia a 3 linhas (medido em 05/12). Nas outras, o título fica numa linha (valendo para todas, o do Comitê
        ia a 2 linhas a 1280 px, e o i4 p02 tem 1; revisão de 04/12), e de 1280 px para cima a caixa encolhe até 17rem
        para ficar à direita, como no desenho: a 1280, sobram 312 px ao lado do Comitê e da Tela 10 no Windows, e só 286
        ao lado da Tela 10 na fonte do Linux (o título tem 608 px), onde a caixa de 18rem descia (05/12).
      */}
      {tela.pergunta && (
        <p
          className={`m-0 min-w-[min(20rem,100%)] max-w-xl flex-1 rounded-[10px] border border-solid p-3 ${tela.caixaAoLado ? 'xl:min-w-[clamp(20rem,34%,36rem)]' : 'xl:min-w-[17rem]'}`}
          style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}
        >
          <strong style={{ color: VISUAL_SEMAFORO.link }}>Pergunta que a tela responde:</strong> {tela.pergunta}
        </p>
      )}
    </div>
  );
}

interface TelaDoDesenhoProps {
  tela: DadosDaTela;
  /** O "Como ler esta tela" (G8): ao lado do painel a partir de 1700 px e embaixo dele abaixo disso (D1, `ComoLerEstaTela`). */
  comoLer?: ReactNode;
  /** Tela 10: sem a barra (G4); a faixa do celular vem dentro do celular, na própria tela. */
  celular?: boolean | undefined;
  /**
   * O que só existe na demonstração e é desta tela (G9 e A11), como a escolha da gestora da Tela 3: numa faixa como a da
   * demonstração, acima do cabeçalho e fora do painel, para o painel ficar igual ao desenho.
   */
  demonstracao?: ReactNode;
  children: ReactNode;
}

/** Uma tela do desenho: o cabeçalho, o painel com a barra e, com `comoLer`, o "Como ler esta tela". */
export function TelaDoDesenho({ tela, comoLer, celular, demonstracao, children }: TelaDoDesenhoProps): JSX.Element {
  return (
    <>
      {demonstracao && (
        <div
          data-faixa-demonstracao
          className="mb-4 rounded border-l-4 border-solid p-3 text-sm print:hidden"
          style={{ background: FAIXA.fundo, color: FAIXA.texto, borderColor: FAIXA.borda }}
        >
          {demonstracao}
        </div>
      )}
      <CabecalhoDaTela tela={tela} />
      <div className="min-[1700px]:grid min-[1700px]:grid-cols-[minmax(0,1fr)_22rem] min-[1700px]:items-start min-[1700px]:gap-6">
        <Painel celular={celular}>{children}</Painel>
        {comoLer}
      </div>
    </>
  );
}

/** D16: a tela que ainda não chegou fica com a barra certa e o aviso do marco em que entra. */
export function TelaPorVir({ tela }: { tela: DadosDaTela & { marco: number } }): JSX.Element {
  return (
    <TelaDoDesenho tela={tela}>
      <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
        {tela.pagina
          ? `Esta tela do desenho (Interfaces v4, página ${tela.pagina}) entra no Marco ${tela.marco}.`
          : `Esta tela não tem desenho no PDF e entra no Marco ${tela.marco}, montada só com as peças do desenho.`}
      </p>
    </TelaDoDesenho>
  );
}
