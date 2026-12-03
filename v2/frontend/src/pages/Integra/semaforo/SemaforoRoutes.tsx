/**
 * Semáforo de Risco Municipal (DADOS SIMULADOS): o estado da demonstração, o perfil do "Ver como", a moldura do desenho
 * V3 e as rotas da seção 2.1 da especificação de fidelidade (02/12/2026).
 *
 * Montado em `/integra/semaforo/*` por `IntegraRoutes`. O estado (`SemaforoDemoProvider`) fica aqui: o que for
 * registrado vale enquanto a pessoa anda pelas telas do Semáforo e volta ao original ao sair dele ou recarregar a
 * página. O índice é o Mapa da plataforma (p1). As telas com login ficam no painel com a barra verde do perfil (G1); a
 * pesquisa do articulador (Tela 10) não tem barra (G4). As telas que já existiam continuam como estão, dentro da moldura
 * nova; as que ainda não chegaram mostram a barra e o marco em que entram (D16).
 */
import { useMemo, useState, type JSX } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router';
import { ConfigProvider, theme } from 'antd';

import { TEMA_DO_SEMAFORO, VARIAVEIS_SEMAFORO } from '../visual';
import Comite from './Comite';
import { FaixaDaDemonstracao, PainelComBarra, TelaPorVir } from './componentes/Moldura';
import type { DadosSemaforo } from './dados';
import FichaMunicipio from './FichaMunicipio';
import IndicadoresLider from './IndicadoresLider';
import MapaPlataforma from './MapaPlataforma';
import { ABAS_ADMINISTRACAO, caminhoDe, PerfilContext, perfilDaRota, perfilPorChave, RAIZ, TELAS_POR_VIR, type ChavePerfil } from './navegacao';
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

/** Tela 11: uma das 5 abas; sem aba, ou com uma que não existe, a de parâmetros. */
function Administracao(): JSX.Element {
  const { aba } = useParams();
  return ABAS_ADMINISTRACAO.includes(aba ?? '') ? (
    <TelaPorVir tela={TELAS_POR_VIR.administracao} />
  ) : (
    <Navigate to={`${RAIZ}/administracao/parametros`} replace />
  );
}

interface SemaforoRoutesProps {
  /** Para testes; por padrão, os dados do gerador. */
  dados?: DadosSemaforo | undefined;
}

export default function SemaforoRoutes({ dados }: SemaforoRoutesProps): JSX.Element {
  const { pathname } = useLocation();
  // Quem abre um endereço direto entra com o perfil daquela porta; depois, vale o "Ver como".
  const [chave, setChave] = useState<ChavePerfil>(() => perfilDaRota(caminhoDe(pathname)));
  const perfil = useMemo(() => ({ perfil: perfilPorChave(chave), escolher: setChave }), [chave]);
  return (
    <SemaforoDemoProvider {...(dados && { dados })}>
      {/* O desenho não tem modo escuro: as telas do Semáforo ficam sempre claras, com o contraste conferido. */}
      <ConfigProvider theme={{ ...TEMA_DO_SEMAFORO, algorithm: theme.defaultAlgorithm }}>
        <PerfilContext.Provider value={perfil}>
          <Routes>
            <Route element={<MolduraSemaforo />}>
              <Route index element={<MapaPlataforma />} />
              <Route path="pesquisa" element={<PesquisaArticulador />} />
              <Route element={<PainelComBarra />}>
                <Route path="comite" element={<Comite />} />
                <Route path="municipio/:id" element={<FichaMunicipio />} />
                <Route path="gestora" element={<PainelGestora />} />
                <Route path="indicadores" element={<IndicadoresLider />} />
                {/* O relatório mensal, a ocorrência e a reunião de escuta ainda são a mesma tela (Telas 7, 8 e 9). */}
                <Route path="coordenador" element={<RelatorioMensal />} />
                <Route path="ocorrencia/nova" element={<RelatorioMensal />} />
                <Route path="escuta/nova" element={<RelatorioMensal />} />
              </Route>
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
