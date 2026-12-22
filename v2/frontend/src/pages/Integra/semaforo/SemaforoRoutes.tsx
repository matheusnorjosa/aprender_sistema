/**
 * Semáforo de Risco Municipal (DADOS SIMULADOS): o estado da demonstração, o perfil do "Ver como", a moldura do desenho
 * V3 e as rotas da seção 2.1 da especificação de fidelidade (02/12/2026).
 *
 * Montado em `/integra/semaforo/*` por `IntegraRoutes`. O estado (`SemaforoDemoProvider`) fica aqui: o que for
 * registrado vale enquanto a pessoa anda pelas telas do Semáforo e volta ao original ao sair dele ou recarregar a
 * página. O índice é o Mapa da plataforma (p1). Cada tela leva o cabeçalho da sua página do PDF e o painel com a barra
 * verde do perfil (G1 e G7); a pesquisa do articulador (Tela 10) não tem barra: a faixa verde fica no celular (G4). As
 * telas que já existiam continuam com o conteúdo de antes, com o título antigo em h2; as que ainda não chegaram mostram
 * a barra e o marco em que entram (D16).
 *
 * As Configurações (a Tela 11, `configuracoes/:aba`; decisão do dono de 03/12/2026) exigem a policy `manage_ica_pesos`,
 * a mesma das Configurações do ICA (SPE e superusuários): quem não tem vê `SemAcessoATela`. Os endereços antigos
 * `administracao[/:aba]` levam a elas, com a aba e o filtro do endereço.
 */
import { useContext, useEffect, useMemo, useState, type JSX } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigationType, useParams } from 'react-router';
import { ConfigProvider } from 'antd';

import { RequirePolicy } from '../../../components/access/RequirePolicy';
import { useAcesso } from '../../../contexts/AcessoContext';
import ThemeContext from '../../../contexts/ThemeContext';
import { QUEM_VE } from '../quemVe';
import SemAcessoATela from '../SemAcessoATela';
import { TEMA_DO_SEMAFORO, VARIAVEIS_SEMAFORO } from '../visual';
import Administracao from './Administracao';
import Comite, { ComoLerDoComite, DemonstracaoDoComite } from './Comite';
import { FaixaDaDemonstracao, TelaDoDesenho } from './componentes/Moldura';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import type { DadosSemaforo } from './dados';
import FichaMunicipio, { ForaDoPainelDaFicha } from './FichaMunicipio';
import IndicadoresSpe from './IndicadoresSpe';
import InicioNoMunicipio, { ComoLerInicio } from './InicioNoMunicipio';
import MapaPlataforma from './MapaPlataforma';
import RegistroDeOcorrencia, { AvisoOcorrencia, ComoLerOcorrencia, MinhasOcorrencias } from './Ocorrencias';
import {
  caminhoDe,
  PerfilContext,
  perfilDaRota,
  perfilPorChave,
  perfilServe,
  PERFIS,
  RAIZ,
  TELAS_DO_DESENHO,
  type ChavePerfil,
} from './navegacao';
import PainelDoCiclo, { ComoLerDoCiclo } from './PainelDoCiclo';
import PainelGestora, { ComoLerGestora, DemonstracaoDaGestora } from './PainelGestora';
import PainelPedagogica, { ComoLerDaPedagogica, RelatoriosDoCicloDaPedagogica } from './PainelPedagogica';
import PesquisaArticulador, { ComoLerAPesquisa, DemonstracaoDaPesquisa } from './PesquisaArticulador';
import PlanoDeAcao from './PlanoDeAcao';
import RegistroEscuta, { ComoLerEscuta } from './RegistroEscuta';
import RegistroRapido, { ComoLerRegistro } from './RegistroRapido';
import RelatorioDoCiclo, { ComoLerDoRelatorio, RelatorioParaLeitura } from './RelatorioDoCiclo';
import { AvisoDoCoordenador, RegistrosDoCiclo, ResultadosDosMeusMunicipios } from './ResultadosDoCoordenador';
import { SemaforoDemoProvider } from './SemaforoDemoContext';
import Tarefas from './Tarefas';
import VisaoDaRede, { ComoLerARede } from './VisaoDaRede';

/**
 * A faixa da demonstração (com o "Ver como") acima de tudo, fora da barra verde (G9). Na Tela 1, o aviso de quem vê na
 * versão real vai nela, como os outros avisos que só existem na demonstração (A11).
 */
function MolduraSemaforo(): JSX.Element {
  const noComite = caminhoDe(useLocation().pathname) === 'comite';
  return (
    <div className="integra-semaforo" style={VARIAVEIS_SEMAFORO}>
      <FaixaDaDemonstracao aviso={noComite ? QUEM_VE.comite.aviso : undefined} />
      <Outlet />
    </div>
  );
}

/** `administracao/:aba` (o nome antigo da Tela 11) → `configuracoes/:aba`, com o filtro do endereço (`?tipo=`). */
function ParaAsConfiguracoes(): JSX.Element {
  const { aba = 'parametros' } = useParams();
  const { search } = useLocation();
  return <Navigate to={{ pathname: `${RAIZ}/configuracoes/${aba}`, search }} replace />;
}

interface SemaforoRoutesProps {
  /** Para testes; por padrão, os dados do gerador. */
  dados?: DadosSemaforo | undefined;
}

export default function SemaforoRoutes({ dados }: SemaforoRoutesProps): JSX.Element {
  const { pathname, search } = useLocation();
  const tipo = useNavigationType();
  // Quem abre um endereço direto entra com o perfil daquela porta, ou com o do `?perfil=` (os links do "Para validar"),
  // se ele tiver a tela; depois, vale o "Ver como". É só o seletor da demonstração: nenhuma permissão muda.
  const [chave, setChave] = useState<ChavePerfil>(() => {
    const caminho = caminhoDe(pathname);
    const pedido = PERFIS.find((p) => p.chave === new URLSearchParams(search).get('perfil'));
    return pedido && perfilServe(pedido, caminho) ? pedido.chave : perfilDaRota(caminho);
  });
  // No "voltar" e no "avançar" do navegador, o perfil que não tem a tela dá lugar ao perfil da rota. Só quando o
  // endereço muda: o "Ver como" troca o perfil antes de navegar, e a entrada direta ainda é um POP (a tela antiga
  // devolvia o perfil dela, e o "Abrir" só funcionava na segunda vez).
  useEffect(() => {
    if (tipo !== 'POP') return;
    const caminho = caminhoDe(pathname);
    if (tipo === 'POP') setChave((atual) => (perfilServe(perfilPorChave(atual), caminho) ? atual : perfilDaRota(caminho)));
  }, [pathname, tipo]);
  // A gestora da demonstração escolhida no painel dela (`?gestora=`) continua enquanto a pessoa anda pelo Semáforo: o
  // menu e a Ficha não levam a busca do endereço, e a Tela 5 e Municípios mostram a carteira dela (V2 p4). Só o painel
  // conta: na Tela 5 e em Municípios, o `?gestora=` é o filtro da Líder, que o "Ver como" ainda carrega no render em que
  // o perfil já é o da gestora e o endereço ainda é o antigo.
  const [gestoraDaDemo, setGestoraDaDemo] = useState<string | null>(null);
  const gestoraPedida = new URLSearchParams(search).get('gestora');
  useEffect(() => {
    if (gestoraPedida && chave === 'gestora_referencia' && caminhoDe(pathname) === 'gestora') setGestoraDaDemo(gestoraPedida);
  }, [gestoraPedida, chave, pathname]);
  const perfil = useMemo(() => ({ perfil: perfilPorChave(chave), escolher: setChave, gestoraDaDemo, escolherGestora: setGestoraDaDemo }), [chave, gestoraDaDemo]);
  // A paleta do desenho só no tema claro, como o desenho do DFF na Integra (`IntegraLayout`). Hoje o sistema força o
  // tema claro (`ThemeContext`); no escuro, o Semáforo ainda não foi conferido.
  const escuro = useContext(ThemeContext)?.isDark ?? false;
  const { policies } = useAcesso().caps;
  const { comite, ficha, planoAcao, gestora, tarefas, rede, municipios, coordenador, inicio, registrar, relatorioCiclo, resultados, registros, ocorrencia, ocorrencias, escuta, pesquisa, pedagogica, relatorios, relatorioLeitura } =
    TELAS_DO_DESENHO;
  return (
    <SemaforoDemoProvider {...(dados && { dados })}>
      <ConfigProvider theme={escuro ? {} : TEMA_DO_SEMAFORO}>
        <PerfilContext.Provider value={perfil}>
          <Routes>
            <Route element={<MolduraSemaforo />}>
              <Route index element={<MapaPlataforma />} />
              <Route
                path="comite"
                element={
                  <TelaDoDesenho tela={comite} comoLer={<ComoLerDoComite />} demonstracao={<DemonstracaoDoComite />}>
                    <Comite />
                  </TelaDoDesenho>
                }
              />
              <Route path="municipio/:id" element={<TelaDoDesenho tela={ficha} comoLer={<ForaDoPainelDaFicha />}><FichaMunicipio /></TelaDoDesenho>} />
              <Route
                path="gestora"
                element={<TelaDoDesenho tela={gestora} comoLer={<ComoLerGestora />} demonstracao={<DemonstracaoDaGestora />}><PainelGestora /></TelaDoDesenho>}
              />
              <Route
                path="tarefas"
                element={<TelaDoDesenho tela={tarefas} demonstracao={<p className="m-0">{QUEM_VE.tarefas.aviso}</p>}><Tarefas /></TelaDoDesenho>}
              />
              <Route path="indicadores" element={<IndicadoresSpe />} />
              {/* As telas do coordenador no Interfaces v4 (a antiga Tela 7 saiu, V-08): 7.0 a 7.3. */}
              <Route path="coordenador" element={<TelaDoDesenho tela={coordenador} comoLer={<ComoLerDoCiclo />}><PainelDoCiclo /></TelaDoDesenho>} />
              <Route path="coordenador/relatorio" element={<TelaDoDesenho tela={relatorioCiclo} comoLer={<ComoLerDoRelatorio />}><RelatorioDoCiclo /></TelaDoDesenho>} />
              <Route path="coordenador/resultados" element={<TelaDoDesenho tela={resultados} comoLer={<AvisoDoCoordenador />}><ResultadosDosMeusMunicipios /></TelaDoDesenho>} />
              <Route path="coordenador/registros" element={<TelaDoDesenho tela={registros} comoLer={<AvisoDoCoordenador />}><RegistrosDoCiclo /></TelaDoDesenho>} />
              <Route path="coordenador/inicio/:id" element={<TelaDoDesenho tela={inicio} comoLer={<ComoLerInicio />}><InicioNoMunicipio /></TelaDoDesenho>} />
              {/* A 7.2 tem a barra com o menu: é o "Registrar" do coordenador e a porta do formador (D19); a faixa do desenho
                  ("Registrar · Ciclo N · dia D") fica dentro de cada celular. */}
              <Route path="coordenador/registrar" element={<TelaDoDesenho tela={registrar} comoLer={<ComoLerRegistro />}><RegistroRapido /></TelaDoDesenho>} />
              {/* D21: a devolutiva é lida no bloco "Devolutivas recebidas" de Resultados dos meus municípios. */}
              <Route path="coordenador/devolutiva/:id" element={<Navigate to={`${RAIZ}/coordenador/resultados`} replace />} />
              <Route path="ocorrencia/nova" element={<TelaDoDesenho tela={ocorrencia} comoLer={<ComoLerOcorrencia />}><RegistroDeOcorrencia /></TelaDoDesenho>} />
              <Route path="ocorrencias" element={<TelaDoDesenho tela={ocorrencias} comoLer={<AvisoOcorrencia tela="ocorrencias" />}><MinhasOcorrencias /></TelaDoDesenho>} />
              <Route path="escuta/nova" element={<TelaDoDesenho tela={escuta} comoLer={<ComoLerEscuta />}><RegistroEscuta /></TelaDoDesenho>} />
              <Route
                path="pesquisa"
                element={
                  <TelaDoDesenho tela={pesquisa} celular comoLer={<ComoLerAPesquisa />} demonstracao={<DemonstracaoDaPesquisa />}>
                    <PesquisaArticulador />
                  </TelaDoDesenho>
                }
              />
              {/* O aviso de quem vê o plano (d3 p14) fica fora do painel, como na Ficha (A11). */}
              <Route
                path="municipio/:id/plano-acao"
                element={
                  <TelaDoDesenho tela={planoAcao} comoLer={<div className="mt-4 print:hidden"><AvisoQuemVe tela="planoAcao" /></div>}>
                    <PlanoDeAcao />
                  </TelaDoDesenho>
                }
              />
              <Route path="rede" element={<TelaDoDesenho tela={rede} comoLer={<ComoLerARede />}><VisaoDaRede /></TelaDoDesenho>} />
              <Route path="municipios" element={<TelaDoDesenho tela={municipios}><VisaoDaRede somenteLista /></TelaDoDesenho>} />
              <Route
                path="pedagogica"
                element={<TelaDoDesenho tela={pedagogica} comoLer={<ComoLerDaPedagogica />}><PainelPedagogica /></TelaDoDesenho>}
              />
              <Route path="pedagogica/relatorios" element={<TelaDoDesenho tela={relatorios}><RelatoriosDoCicloDaPedagogica /></TelaDoDesenho>} />
              <Route
                path="pedagogica/relatorios/:coordenador"
                element={
                  <TelaDoDesenho tela={relatorioLeitura} comoLer={<div className="mt-4 print:hidden"><AvisoQuemVe tela="ciclo-coordenador" /></div>}>
                    <RelatorioParaLeitura />
                  </TelaDoDesenho>
                }
              />
              <Route
                path="configuracoes/:aba"
                element={
                  <RequirePolicy
                    policy="manage_ica_pesos"
                    policies={policies}
                    fallback={<SemAcessoATela daFerramenta="do Semáforo" voltar={{ para: RAIZ, texto: 'Voltar ao Semáforo' }} />}
                  >
                    <Administracao />
                  </RequirePolicy>
                }
              />
              <Route path="configuracoes" element={<Navigate to={`${RAIZ}/configuracoes/parametros`} replace />} />
              <Route path="administracao/:aba" element={<ParaAsConfiguracoes />} />
              <Route path="administracao" element={<ParaAsConfiguracoes />} />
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
