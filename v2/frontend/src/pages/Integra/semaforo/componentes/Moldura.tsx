/**
 * A moldura do Semáforo no desenho V3 (especificação de fidelidade de 02/12/2026, G1 a G10 e A11): a faixa da
 * demonstração com o "Ver como" (fora da barra verde), a barra do topo com o logo, o menu do perfil, o sino de alertas e
 * o selo, o cabeçalho de cada tela (linha de cima, título e pergunta) e o aviso das telas que ainda não chegaram (D16).
 */
import { useState, type JSX, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { Typography } from 'antd';
import { BellOutlined } from '@ant-design/icons';

import { CLASSE_CAMPO, formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { caminhoDe, ITENS, itemAtivo, PERFIS, RAIZ, usePerfil, type ChavePerfil, type Perfil, type TelaDoDesenho } from '../navegacao';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import { useEstadoDaFicha } from '../voltarDaFicha';
import { nomeDoMunicipio } from './corEAlerta';

const { Title } = Typography;

/** A faixa "DADOS SIMULADOS" da Integra: âmbar escuro no âmbar claro, 9:1 (`IntegraLayout`). */
const FAIXA = { fundo: '#FFF4CE', texto: '#5C3B00', borda: '#8A5A00' } as const;

/** O logo "a" num quadrado branco, como no desenho (o mesmo "a" do `public/logo.svg`). Enfeite: fica fora do nome lido. */
export function LogoA({ tamanho }: { tamanho: number }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-lg border border-solid bg-white"
      style={{ width: tamanho, height: tamanho, borderColor: VISUAL_SEMAFORO.borda }}
    >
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

/** G9 e A11: o caminho de volta, o aviso da demonstração e o "Ver como" dos 7 perfis, que abre a porta de cada um. */
export function FaixaDaDemonstracao(): JSX.Element {
  const { perfil, escolher } = usePerfil();
  const navegar = useNavigate();
  const verComo = (chave: ChavePerfil): void => {
    escolher(chave);
    void navegar(`${RAIZ}/${PERFIS.find((p) => p.chave === chave)?.porta ?? ''}`);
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
        <span>Semáforo</span>
      </p>
      <p className="m-0 mt-1">
        O que você registrar ou publicar no Semáforo vale só enquanto estiver nele: ir para outra parte da Integra ou
        recarregar a página volta tudo ao original.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <label htmlFor="semaforo-ver-como" className="font-semibold">
          Ver como
        </label>
        <div className="w-full sm:w-72">
          <select
            id="semaforo-ver-como"
            aria-describedby="semaforo-ver-como-ajuda"
            className={`${CLASSE_CAMPO} min-h-10`}
            value={perfil.chave}
            onChange={(e) => verComo(e.target.value as ChavePerfil)}
          >
            {PERFIS.map((p) => (
              <option key={p.chave} value={p.chave}>
                {p.nome}
              </option>
            ))}
          </select>
        </div>
        <span id="semaforo-ver-como-ajuda">Trocar o perfil abre a porta de entrada dele.</span>
      </div>
    </div>
  );
}

/** Um alerta do sino: o município e o dia em que a cor mudou na hora. */
interface Alerta {
  municipio: { id: number; nome: string; uf: string };
  desde: string;
}

/**
 * G10 e D18: o sino, antes do selo do perfil, com o número escrito. A lista abre embaixo da barra, na mesma tela, e cada
 * item leva à Ficha. Por enquanto só o vermelho na hora que aguarda o Comitê; os outros avisos da V2 p19 vêm depois.
 */
function SinoAlertas({ alertas, aberto, aoAlternar }: { alertas: readonly Alerta[]; aberto: boolean; aoAlternar: () => void }): JSX.Element {
  const n = alertas.length;
  return (
    <button
      type="button"
      aria-expanded={aberto}
      aria-controls="semaforo-alertas"
      aria-label={`Alertas, ${n === 1 ? '1 novo' : `${n} novos`}`}
      onClick={aoAlternar}
      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-solid border-white bg-transparent px-3 text-base font-semibold text-white"
    >
      <BellOutlined aria-hidden="true" />
      <span className="tabular-nums">{n}</span>
    </button>
  );
}

/**
 * G1 a G3: a barra verde-escura com os cantos de cima arredondados, o logo, o menu do perfil (o item ativo numa pílula,
 * D2b, com `aria-current="page"`) e o selo à direita. A 768 e a 360 px os itens quebram linha e o selo desce (4.2).
 */
export function BarraDoTopo({ perfil, alertas }: { perfil: Perfil; alertas: readonly Alerta[] }): JSX.Element {
  const { pathname } = useLocation();
  const ativo = itemAtivo(perfil.menu, caminhoDe(pathname));
  const [aberto, setAberto] = useState(false);
  const estadoDaFicha = useEstadoDaFicha();
  return (
    <div className="print:hidden">
      <div className="sem-barra flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-[11px] px-3 py-2.5 sm:px-4" style={{ background: VISUAL_SEMAFORO.barra }}>
        <LogoA tamanho={36} />
        <nav aria-label="Telas do Semáforo" className="min-w-0 flex-1">
          <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
            {perfil.menu.map((chave) => {
              const { rotulo, rota } = ITENS[chave];
              const atual = chave === ativo;
              return (
                <li key={chave}>
                  <Link
                    to={`${RAIZ}/${rota}`}
                    aria-current={atual ? 'page' : undefined}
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
        <div className="ml-auto flex items-center gap-3">
          <SinoAlertas alertas={alertas} aberto={aberto} aoAlternar={() => setAberto((a) => !a)} />
          {perfil.selo && (
            <span
              className="sem-selo rounded-full px-3 py-1.5 text-sm font-bold"
              style={{ background: VISUAL_SEMAFORO.ativoFundo, color: VISUAL_SEMAFORO.ativoTexto }}
            >
              {perfil.selo}
            </span>
          )}
        </div>
      </div>
      <section id="semaforo-alertas" aria-label="Alertas" hidden={!aberto} className="border-0 border-b border-solid p-3 sm:px-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
        {alertas.length === 0 ? (
          <p className="m-0">Nenhum alerta novo.</p>
        ) : (
          <ul className="m-0 list-none space-y-1 p-0">
            {alertas.map(({ municipio, desde }) => (
              <li key={municipio.id}>
                <Link to={`${RAIZ}/municipio/${municipio.id}`} state={estadoDaFicha}>
                  {nomeDoMunicipio(municipio)}
                </Link>{' '}
                · Vermelho provisório desde {formatarDia(desde).slice(0, 5)}: aguarda o Comitê
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** O painel branco de cada tela com login: a barra no topo e a tela embaixo. Sem `children`, a rota filha. */
export function PainelComBarra({ children }: { children?: ReactNode }): JSX.Element {
  const { perfil } = usePerfil();
  const { dados, situacoes } = useSemaforoDemo();
  // Só quem abre a Ficha recebe o alerta com o link para ela (L5 e D5).
  const alertas: Alerta[] = perfil.abreFicha
    ? situacoes.flatMap((s) => {
        const municipio = dados.municipios.find((m) => m.id === s.municipio);
        return s.aguardando_comite && s.decisao_vigente && municipio ? [{ municipio, desde: s.decisao_vigente.publicada_em }] : [];
      })
    : [];
  return (
    <div className="sem-painel">
      <BarraDoTopo perfil={perfil} alertas={alertas} />
      <div className="p-3 sm:p-5">{children ?? <Outlet />}</div>
    </div>
  );
}

/** G7: o logo, a linha de cima em caixa alta, o título da tela (h1) e a caixa "Pergunta que a tela responde". */
export function CabecalhoDaTela({ tela }: { tela: Pick<TelaDoDesenho, 'titulo' | 'linhaDeCima' | 'pergunta'> }): JSX.Element {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <LogoA tamanho={56} />
        <div className="min-w-0">
          {tela.linhaDeCima && (
            <p className="m-0 text-sm font-bold uppercase tracking-wider" style={{ color: VISUAL_SEMAFORO.link }}>
              {tela.linhaDeCima}
            </p>
          )}
          <Title level={1} className="!m-0" style={{ fontSize: 'clamp(1.625rem, 4vw, 2.375rem)', fontWeight: 800, lineHeight: 1.15 }}>
            {tela.titulo}
          </Title>
        </div>
      </div>
      {tela.pergunta && (
        <p className="m-0 max-w-xl rounded-[10px] border border-solid p-3" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
          <strong style={{ color: VISUAL_SEMAFORO.link }}>Pergunta que a tela responde:</strong> {tela.pergunta}
        </p>
      )}
    </div>
  );
}

/**
 * Uma tela do desenho: o cabeçalho, o painel com a barra e, com `comoLer`, o "Como ler esta tela" (G8): ao lado do
 * painel a partir de 1600 px e embaixo dele abaixo disso (D1; a troca fica no `ComoLerEstaTela`).
 */
export function TelaDoDesenho({ tela, comoLer, children }: { tela: TelaDoDesenho; comoLer?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <>
      <CabecalhoDaTela tela={tela} />
      <div className="2xl:grid 2xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:items-start 2xl:gap-6">
        <PainelComBarra>{children}</PainelComBarra>
        {comoLer}
      </div>
    </>
  );
}

/** D16: a tela que ainda não chegou fica com a barra certa e o aviso do marco em que entra. */
export function TelaPorVir({ tela }: { tela: TelaDoDesenho }): JSX.Element {
  return (
    <TelaDoDesenho tela={tela}>
      <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
        {tela.pagina
          ? `Esta tela do desenho (V3, página ${tela.pagina}) entra no Marco ${tela.marco}.`
          : `Esta tela não tem desenho no PDF e entra no Marco ${tela.marco}, montada só com as peças do desenho.`}
      </p>
    </TelaDoDesenho>
  );
}
