/**
 * Semáforo de Risco Municipal (DADOS SIMULADOS): o estado da demonstração, o perfil do "Ver como", a moldura do desenho
 * V3 e as rotas da seção 2.1 da especificação de fidelidade (02/12/2026).
 *
 * Montado em `/integra/semaforo/*` por `IntegraRoutes`. O estado (`SemaforoDemoProvider`) fica aqui: o que for
 * registrado vale enquanto a pessoa anda pelas telas do Semáforo e volta ao original ao sair dele ou recarregar a
 * página. O índice é o Mapa da plataforma (p1). Cada tela leva o cabeçalho da sua página do PDF e o painel com a barra
 * verde do perfil (G1 e G7); a pesquisa do articulador (Tela 10) leva a faixa do celular no lugar da barra (G4). As
 * telas que já existiam continuam com o conteúdo de antes, com o título antigo em h2; as que ainda não chegaram mostram
 * a barra e o marco em que entram (D16).
 */
import { useContext, useEffect, useMemo, useState, type JSX } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigationType, useParams } from 'react-router';
import { ConfigProvider } from 'antd';

import ThemeContext from '../../../contexts/ThemeContext';
import { TEMA_DO_SEMAFORO, VARIAVEIS_SEMAFORO } from '../visual';
import Comite from './Comite';
import { FaixaDaDemonstracao, TelaDoDesenho, TelaPorVir } from './componentes/Moldura';
import type { DadosSemaforo } from './dados';
import FichaMunicipio from './FichaMunicipio';
import IndicadoresLider from './IndicadoresLider';
import MapaPlataforma from './MapaPlataforma';
import {
  ABAS_ADMINISTRACAO,
  caminhoDe,
  PerfilContext,
  perfilDaRota,
  perfilPorChave,
  perfilServe,
  RAIZ,
  TELAS_DO_DESENHO,
  TELAS_POR_VIR,
  type ChavePerfil,
} from './navegacao';
import PainelGestora from './PainelGestora';
import PesquisaArticulador from './PesquisaArticulador';
import RelatorioMensal from './RelatorioMensal';
import { SemaforoDemoProvider } from './SemaforoDemoContext';

/** A faixa da demonstração (com o "Ver como") acima de tudo, fora da barra verde (G9). */
function MolduraSemaforo(): JSX.Element {
  return (
    <div className="integra-semaforo" style={VARIAVEIS_SEMAFORO}>
      <FaixaDaDemonstracao />
      <Outlet />
    </div>
  );
}

/** Tela 11: uma das 5 abas, com o nome dela no título; sem aba, ou com uma que não existe, a de parâmetros. */
function Administracao(): JSX.Element {
  const { aba = '' } = useParams();
  const nome = ABAS_ADMINISTRACAO[aba];
  if (!nome) return <Navigate to={`${RAIZ}/administracao/parametros`} replace />;
  const { administracao } = TELAS_POR_VIR;
  // Só a aba de parâmetros tem desenho (p12); as outras 4 ficam sem página (D17).
  return <TelaPorVir tela={aba === 'parametros' ? administracao : { ...administracao, titulo: `Administração · ${nome}`, pagina: undefined }} />;
}

interface SemaforoRoutesProps {
  /** Para testes; por padrão, os dados do gerador. */
  dados?: DadosSemaforo | undefined;
}

export default function SemaforoRoutes({ dados }: SemaforoRoutesProps): JSX.Element {
  const { pathname } = useLocation();
  const tipo = useNavigationType();
  // Quem abre um endereço direto entra com o perfil daquela porta; depois, vale o "Ver como".
  const [chave, setChave] = useState<ChavePerfil>(() => perfilDaRota(caminhoDe(pathname)));
  // No "voltar" e no "avançar" do navegador, o perfil que não tem a tela dá lugar ao perfil da rota.
  useEffect(() => {
    const caminho = caminhoDe(pathname);
    if (tipo === 'POP' && !perfilServe(perfilPorChave(chave), caminho)) setChave(perfilDaRota(caminho));
  }, [pathname, tipo, chave]);
  const perfil = useMemo(() => ({ perfil: perfilPorChave(chave), escolher: setChave }), [chave]);
  // A paleta do desenho só no tema claro, como o desenho do DFF na Integra (`IntegraLayout`). Hoje o sistema força o
  // tema claro (`ThemeContext`); no escuro, o Semáforo ainda não foi conferido.
  const escuro = useContext(ThemeContext)?.isDark ?? false;
  const { comite, ficha, gestora, indicadores, coordenador, ocorrencia, escuta, pesquisa } = TELAS_DO_DESENHO;
  return (
    <SemaforoDemoProvider {...(dados && { dados })}>
      <ConfigProvider theme={escuro ? {} : TEMA_DO_SEMAFORO}>
        <PerfilContext.Provider value={perfil}>
          <Routes>
            <Route element={<MolduraSemaforo />}>
              <Route index element={<MapaPlataforma />} />
              <Route path="comite" element={<TelaDoDesenho tela={comite}><Comite /></TelaDoDesenho>} />
              <Route path="municipio/:id" element={<TelaDoDesenho tela={ficha}><FichaMunicipio /></TelaDoDesenho>} />
              <Route path="gestora" element={<TelaDoDesenho tela={gestora}><PainelGestora /></TelaDoDesenho>} />
              <Route path="indicadores" element={<TelaDoDesenho tela={indicadores}><IndicadoresLider /></TelaDoDesenho>} />
              {/* O relatório mensal, a ocorrência e a reunião de escuta ainda são a mesma tela (Telas 7, 8 e 9). */}
              <Route path="coordenador" element={<TelaDoDesenho tela={coordenador}><RelatorioMensal /></TelaDoDesenho>} />
              <Route path="ocorrencia/nova" element={<TelaDoDesenho tela={ocorrencia}><RelatorioMensal /></TelaDoDesenho>} />
              <Route path="escuta/nova" element={<TelaDoDesenho tela={escuta}><RelatorioMensal /></TelaDoDesenho>} />
              <Route path="pesquisa" element={<TelaDoDesenho tela={pesquisa} celular><PesquisaArticulador /></TelaDoDesenho>} />
              <Route path="municipio/:id/plano-acao" element={<TelaPorVir tela={TELAS_POR_VIR.planoAcao} />} />
              <Route path="rede" element={<TelaPorVir tela={TELAS_POR_VIR.rede} />} />
              <Route path="municipios" element={<TelaPorVir tela={TELAS_POR_VIR.municipios} />} />
              <Route path="tarefas" element={<TelaPorVir tela={TELAS_POR_VIR.tarefas} />} />
              <Route path="pedagogica" element={<TelaPorVir tela={TELAS_POR_VIR.pedagogica} />} />
              <Route path="pedagogica/relatorios" element={<TelaPorVir tela={TELAS_POR_VIR.relatorios} />} />
              <Route path="coordenador/resultados" element={<TelaPorVir tela={TELAS_POR_VIR.resultados} />} />
              <Route path="coordenador/devolutiva/:id" element={<TelaPorVir tela={TELAS_POR_VIR.devolutiva} />} />
              <Route path="ocorrencias" element={<TelaPorVir tela={TELAS_POR_VIR.ocorrencias} />} />
              <Route path="administracao/:aba" element={<Administracao />} />
              <Route path="administracao" element={<Navigate to={`${RAIZ}/administracao/parametros`} replace />} />
              {/* Rotas do protótipo anterior. */}
              <Route path="lider" element={<Navigate to={`${RAIZ}/indicadores`} replace />} />
              <Route path="relatorio-mensal" element={<Navigate to={`${RAIZ}/coordenador`} replace />} />
              <Route path="*" element={<Navigate to={RAIZ} replace />} />
            </Route>
          </Routes>
        </PerfilContext.Provider>
      </ConfigProvider>
    </SemaforoDemoProvider>
  );
}
