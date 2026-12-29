/**
 * Moldura da Integra (protótipo para a validação de 07/12/2026): a faixa fixa "DADOS SIMULADOS", o
 * estado da demonstração (`IntegraDemoProvider`) e as rotas da Integra.
 *
 * Contas de verdade, dados simulados gerados na tela, nada gravado no banco (decisões do dono Q2 e Q3,
 * 24/11/2026). A faixa fica presa no topo ao rolar e sai também na impressão, no começo do documento;
 * o `integra.css` repete o aviso na margem de cima de toda folha impressa e dá foco visível aos links.
 *
 * As rotas filhas ficam em `IntegraRoutes` (um `<Routes>` descendente) e não em `<Route>` aninhado no
 * AppRoutes: o teste de cobertura sem rolagem horizontal lê o AppRoutes e não aceita rota aninhada.
 */
import { useContext, useEffect, useLayoutEffect, useRef, type JSX, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { ConfigProvider } from 'antd';
import { ExperimentOutlined } from '@ant-design/icons';

import ThemeContext from '../../contexts/ThemeContext';
import { IntegraDemoProvider } from './dados/IntegraDemoContext';
import IntegraRoutes from './IntegraRoutes';
import { FAIXA_DEMONSTRACAO as FAIXA, TEMA_DA_INTEGRA, VARIAVEIS_DFF } from './visual';

import './integra.css';

/**
 * Troca de tela dentro da Integra (link, não "voltar" do navegador): a tela nova abre no topo e o foco
 * vai para o título dela. Sem isso, o nome clicado no fim do Painel abria a Ficha no meio, e o foco
 * caía no body (o link clicado sai da tela). O app não tem `<ScrollRestoration/>`; no "voltar"
 * (`POP`) fica o comportamento do navegador. Na primeira abertura, o foco não é tirado do lugar.
 */
function useTopoAoTrocarDeTela(): void {
  const { pathname } = useLocation();
  const tipo = useNavigationType();
  // O endereço já tratado, e não um "primeira vez": o StrictMode roda o efeito duas vezes ao montar.
  const tratado = useRef(pathname);

  useEffect(() => {
    if (tratado.current === pathname) return;
    tratado.current = pathname;
    if (tipo === 'POP') return;
    window.scrollTo(0, 0);
    const titulo = document.querySelector<HTMLElement>('.integra h1');
    if (!titulo) return;
    // Focável só por programa (fora do Tab), como o alvo do "Tentar de novo" do ResponsiveTable.
    titulo.setAttribute('tabindex', '-1');
    titulo.focus({ preventScroll: true });
  }, [pathname, tipo]);
}

/**
 * `#zona=Prazos` leva ao título daquela zona (os links do "Para validar", em outra aba): o "#seção" do navegador não
 * alcança uma tela que só se desenha depois de carregada, então espera o título aparecer.
 */
function useIrAteAZona(): void {
  const { hash } = useLocation();
  useEffect(() => {
    const zona = new URLSearchParams(hash.slice(1)).get('zona');
    if (!zona) return undefined;
    const ir = (): boolean => {
      const titulo = Array.from(document.querySelectorAll<HTMLElement>('.integra h2, .integra h3')).find((t) =>
        t.textContent?.includes(zona),
      );
      if (!titulo) return false;
      titulo.setAttribute('tabindex', '-1');
      titulo.focus({ preventScroll: true });
      // O jsdom dos testes não tem `scrollIntoView`.
      titulo.scrollIntoView?.({ block: 'start' });
      return true;
    };
    if (ir()) return undefined;
    const olho = new MutationObserver(() => {
      if (ir()) olho.disconnect();
    });
    olho.observe(document.body, { childList: true, subtree: true });
    return () => olho.disconnect();
  }, [hash]);
}

/**
 * A altura da faixa (1 a 3 linhas, conforme a largura) em `--integra-altura-faixa`, na moldura: o cabeçalho preso das
 * tabelas longas (`integra-cabecalho-preso`, integra.css) para logo abaixo dela.
 */
function useAlturaDaFaixa(): RefObject<HTMLParagraphElement | null> {
  const faixa = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = faixa.current;
    if (!el) return undefined;
    const medir = (): void => el.parentElement?.style.setProperty('--integra-altura-faixa', `${el.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  return faixa;
}

export default function IntegraLayout(): JSX.Element {
  const faixa = useAlturaDaFaixa();
  useTopoAoTrocarDeTela();
  useIrAteAZona();
  // A pauta do dia 21 grava as respostas: lá a faixa não diz "Nada é gravado".
  const { pathname } = useLocation();
  // Desenho do DFF (decisão do dono, 26/11/2026) só no tema claro: o DFF não tem modo escuro. Sem o ThemeProvider
  // (testes da moldura), vale o claro, o padrão do sistema.
  const escuro = useContext(ThemeContext)?.isDark ?? false;
  return (
    <IntegraDemoProvider>
      <ConfigProvider theme={escuro ? {} : TEMA_DA_INTEGRA}>
        <div className={escuro ? 'integra' : 'integra integra-dff'} style={escuro ? undefined : VARIAVEIS_DFF}>
          <p
            ref={faixa}
            role="note"
            className="sticky top-0 z-10 m-0 flex flex-wrap items-center gap-x-2 px-6 py-2 text-sm print:static"
            style={{ background: FAIXA.fundo, color: FAIXA.texto, borderBottom: `2px solid ${FAIXA.borda}` }}
          >
            <ExperimentOutlined aria-hidden="true" />
            <strong>DADOS SIMULADOS</strong>
            <span>
              Pessoas fictícias; municípios reais; tempos estimados pelo relatório.
              {pathname !== '/integra/para-validar' && ' Nada é gravado.'}
            </span>
          </p>
          <div className="p-6">
            <IntegraRoutes />
          </div>
        </div>
      </ConfigProvider>
    </IntegraDemoProvider>
  );
}
