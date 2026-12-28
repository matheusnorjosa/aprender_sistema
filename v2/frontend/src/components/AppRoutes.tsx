import { lazy, Suspense, type JSX } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router';
import { Spin } from 'antd';
import { useAcesso } from '../contexts/AcessoContext';
import { RequirePolicy } from './access/RequirePolicy';
import { ErrorBoundary } from './ErrorBoundary';
import type { CurrentUser } from '../types';

// Lazy-loaded pages (code-splitting)
const DisponibilidadeBlocks = lazy(() => import('../pages/Disponibilidade'));
const MonthlyPage = lazy(() => import('../pages/Disponibilidade/MonthlyPage'));
const DATImportacoesPage = lazy(() => import('../pages/DAT/ImportacoesPage'));
const PerfilPage = lazy(() => import('../pages/Perfil/PerfilPage'));
const PoliticaPrivacidadePage = lazy(() => import('../pages/Politica/PoliticaPrivacidadePage'));
const NewSolicitacaoWizard = lazy(() => import('../pages/Solicitacoes/NewSolicitacaoWizard'));
const EditSolicitacaoPage = lazy(() => import('../pages/Solicitacoes/EditSolicitacaoPage'));
const PublicacaoSetorPage = lazy(() => import('../pages/Solicitacoes/PublicacaoSetorPage'));
const MeusEventosPage = lazy(() => import('../pages/MeusEventos/MeusEventosPage'));
const TodosEventosPage = lazy(() => import('../pages/Solicitacoes/TodosEventosPage'));
const ApprovalsPage = lazy(() => import('../pages/Aprovacoes/ApprovalsPage'));
const PreAgendaPage = lazy(() => import('../pages/PreAgenda/PreAgendaPage'));
const HomePage = lazy(() => import('../pages/Home/HomePage'));
const DashboardsPage = lazy(() => import('../pages/Dashboards/DashboardsPage'));
const EquipeDashboardPage = lazy(() => import('../pages/Dashboards/EquipeDashboardPage'));
const GCalDashboardPage = lazy(() => import('../pages/Dashboards/GCalDashboardPage'));
const ComprasDashboardPage = lazy(() => import('../pages/Dashboards/ComprasDashboardPage'));
const MapaBrasilPage = lazy(() => import('../pages/MapaBrasil/MapaBrasilPage'));
const AdminDATHomePage = lazy(() => import('../pages/AdminDAT/AdminDATHomePage'));
const UsuariosPage = lazy(() => import('../pages/AdminDAT/UsuariosPage'));
const MunicipiosPage = lazy(() => import('../pages/AdminDAT/MunicipiosPage'));
const ProjetosPage = lazy(() => import('../pages/AdminDAT/ProjetosPage'));
const GruposPage = lazy(() => import('../pages/AdminDAT/GruposPage'));
const SetoresPage = lazy(() => import('../pages/AdminDAT/SetoresPage'));
const FuncoesPage = lazy(() => import('../pages/AdminDAT/FuncoesPage'));
const ConfiguracoesPage = lazy(() => import('../pages/AdminDAT/ConfiguracoesPage'));
const EquipeGerenciaImportPage = lazy(() => import('../pages/AdminDAT/EquipeGerenciaImportPage'));
const DeslocamentosPage = lazy(() => import('../pages/Deslocamentos/DeslocamentosPage'));
const DATRegistrosPage = lazy(() => import('../pages/DATModule/DATRegistrosPage'));
const AcoesPage = lazy(() => import('../pages/DATModule/AcoesPage'));
const DATComprasPage = lazy(() => import('../pages/DATModule/ComprasPage'));
const CadastrosPage = lazy(() => import('../pages/DATModule/CadastrosPage'));
const PlanoFormacoesPage = lazy(() => import('../pages/DATModule/PlanoFormacoesPage'));
const CoordenadoresPage = lazy(() => import('../pages/DATModule/CoordenadoresPage'));
const AcoesNotificacaoPage = lazy(() => import('../pages/Controle/AcoesNotificacaoPage'));
const NotificacoesInternasPage = lazy(() => import('../pages/Controle/NotificacoesInternasPage'));
const AcoesTimelinePage = lazy(() => import('../pages/Controle/AcoesTimelinePage'));
const GerenciasPage = lazy(() => import('../pages/AdminDAT/GerenciasPage'));
const ProdutosPage = lazy(() => import('../pages/AdminDAT/ProdutosPage'));
const ProjetosGeraisPage = lazy(() => import('../pages/AdminDAT/ProjetosGeraisPage'));
const FeedbacksPage = lazy(() => import('../pages/AdminDAT/FeedbacksPage'));
const IntegraLayout = lazy(() => import('../pages/Integra/IntegraLayout'));
const DemandasPage = lazy(() => import('../pages/Relacionamento/DemandasPage'));
const NovaDemandaPage = lazy(() => import('../pages/Relacionamento/NovaDemandaPage'));
const CategoriasDeDemandaPage = lazy(() => import('../pages/Relacionamento/CategoriasPage'));
const RelatorioDeDemandasPage = lazy(() => import('../pages/Relacionamento/RelatorioPage'));
const MunicipiosDoRelacionamentoPage = lazy(() => import('../pages/Relacionamento/MunicipiosPage'));
const MunicipioDoRelacionamentoPage = lazy(() => import('../pages/Relacionamento/MunicipioPage'));
const ExpedicoesPage = lazy(() => import('../pages/Relacionamento/ExpedicoesPage'));
const NovaVisitaPage = lazy(() => import('../pages/Relacionamento/NovaVisitaPage'));
const BoletimDasVisitasPage = lazy(() => import('../pages/Relacionamento/BoletimPage'));
const VisitaPage = lazy(() => import('../pages/Relacionamento/VisitaPage'));

function PageLoader(): JSX.Element {
  return (
    <div className="flex justify-center items-center" style={{ height: '100%', minHeight: '300px' }}>
      <Spin size="large" tip="Carregando página..." />
    </div>
  );
}

interface AppRoutesProps {
  user: CurrentUser;
}

export function AppRoutes({ user }: AppRoutesProps): JSX.Element {
  // PR 7 das permissões: toda rota de negócio é `policy=` (de /api/me/policies/, via AcessoContext).
  // `allow=` fica só para "autenticado" e para o que é do superusuário.
  const { caps, ehSuperusuario } = useAcesso();
  const { policies } = caps;
  // Importação pela tela é só do superusuário (decisão do dono, 02/10/2026): as cargas passam por
  // script, com ensaio. O backend recusa os demais com 403 (`SuperuserOnly`).
  const podeImportarPelaTela = ehSuperusuario;

  // H.2: um crash de página (throw no render OU falha ao baixar o chunk lazy) fica isolado
  // no conteúdo — a casca (sidebar/header, fora deste boundary) sobrevive. `resetKeys` pela
  // rota faz o boundary sair do erro ao navegar, sem exigir full reload.
  const location = useLocation();

  return (
    <ErrorBoundary resetKeys={[location.pathname]}>
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/home" element={<HomePage />} />

        {/* Dashboards — #1271: gate por policy pública (RequirePolicy). Fallback padrão
            do RequirePolicy é a mesma tela genérica ("Recurso indisponível", OWASP). */}
        <Route path="/dashboards" element={<RequirePolicy policy="view_overview_dashboard" policies={policies}><DashboardsPage /></RequirePolicy>} />
        {/* Quem tem só view_compras_pendencias vê a tela só com as pendências (09/11/2026). */}
        <Route path="/dashboards/compras" element={<RequirePolicy policy={['view_compras_dashboard', 'view_compras_pendencias']} policies={policies}><ComprasDashboardPage /></RequirePolicy>} />
        <Route path="/dashboards/equipe" element={<RequirePolicy policy="view_team_dashboard" policies={policies}><EquipeDashboardPage /></RequirePolicy>} />
        <Route path="/dashboards/gcal" element={<RequirePolicy policy="view_gcal_dashboard" policies={policies}><GCalDashboardPage /></RequirePolicy>} />
        <Route path="/mapa-brasil" element={<RequirePolicy policy="view_map_metrics" policies={policies}><MapaBrasilPage /></RequirePolicy>} />

        {/* Integra (protótipo com dados simulados, 24/11/2026): superusuário, Diretoria, SPE e a gerente
            da Superintendência (policy composta no servidor). As telas filhas ficam em IntegraRoutes. */}
        <Route path="/integra/*" element={<RequirePolicy policy="access_integra" policies={policies}><IntegraLayout /></RequirePolicy>} />

        {/* Relacionamento (16/12/2026): demandas dos municípios. Ler: a capacidade ou a Diretoria;
            registrar e as categorias: só quem tem a capacidade. */}
        <Route path="/relacionamento/demandas" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><DemandasPage /></RequirePolicy>} />
        <Route path="/relacionamento/demandas/nova" element={<RequirePolicy policy="manage_demandas_municipio" policies={policies}><NovaDemandaPage /></RequirePolicy>} />
        <Route path="/relacionamento/categorias" element={<RequirePolicy policy="manage_demandas_municipio" policies={policies}><CategoriasDeDemandaPage /></RequirePolicy>} />
        <Route path="/relacionamento/relatorio" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><RelatorioDeDemandasPage /></RequirePolicy>} />
        <Route path="/relacionamento/municipios" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><MunicipiosDoRelacionamentoPage /></RequirePolicy>} />
        <Route path="/relacionamento/municipios/:id" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><MunicipioDoRelacionamentoPage /></RequirePolicy>} />
        <Route path="/relacionamento/expedicoes" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><ExpedicoesPage /></RequirePolicy>} />
        <Route path="/relacionamento/expedicoes/nova" element={<RequirePolicy policy="manage_demandas_municipio" policies={policies}><NovaVisitaPage /></RequirePolicy>} />
        <Route path="/relacionamento/expedicoes/boletim" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><BoletimDasVisitasPage /></RequirePolicy>} />
        <Route path="/relacionamento/expedicoes/:id" element={<RequirePolicy policy="access_demandas_municipio" policies={policies}><VisitaPage /></RequirePolicy>} />

        {/* === Solicitações (agrupamento — Epic 3, Issue #1227) === */}
        {/* Páginas pré-existentes mantidas */}
        {/* Endereço antigo de Minhas Solicitações (14/12/2026): segue com a trava de antes
            (create_solicitation) e a página leva para /solicitacoes/meus-eventos, com a busca do endereço. */}
        <Route path="/solicitacoes/minhas" element={<RequirePolicy policy="create_solicitation" policies={policies}><MeusEventosPage /></RequirePolicy>} />
        <Route path="/solicitacoes/nova" element={<RequirePolicy policy={['create_solicitation', 'create_solicitation_without_project']} policies={policies}><NewSolicitacaoWizard /></RequirePolicy>} />
        {/* #1656: Apoio de Coordenação publica no Google Agenda os aprovados do próprio setor
            (mesma policy da API; use_gcal/Pré-agenda não dão acesso). */}
        <Route path="/solicitacoes/publicacao" element={<RequirePolicy policy={['publish_setor_solicitacao', 'create_solicitation_without_project']} policies={policies}><PublicacaoSetorPage /></RequirePolicy>} />
        {/* :id/editar (#1169): quem pode ser dono (create_solicitation: quem cria é dono e o servidor
            deixa o dono editar; a aprovadora da Superintendência entra por ela) e o DAT. Só aprovar (o
            Controle) não abre: o servidor recusa o salvar. O servidor segue decidindo o salvar. Quem só tem
            a capacidade de evento sem projeto (create_solicitation_without_project) edita o que criou. */}
        <Route path="/solicitacoes/:id/editar" element={<RequirePolicy policy={['create_solicitation', 'create_solicitation_without_project', 'manage_admin_registries']} policies={policies}><EditSolicitacaoPage /></RequirePolicy>} />

        {/* Páginas movidas para sob /solicitacoes/* (com redirects abaixo) */}
        <Route path="/solicitacoes/aprovacoes" element={<RequirePolicy policy="access_solicitation_approvals" policies={policies}><ApprovalsPage /></RequirePolicy>} />
        {/* Grade Mensal / Bloqueios / Deslocamentos — policies compostas no servidor
            (view_all_availability OU grupo OU vínculo de gestão vigente); o backend escopa. */}
        <Route path="/solicitacoes/disponibilidade" element={<RequirePolicy policy="access_monthly_availability" policies={policies}><MonthlyPage /></RequirePolicy>} />
        <Route path="/solicitacoes/bloqueios" element={<RequirePolicy policy="access_availability_blocks" policies={policies}><DisponibilidadeBlocks /></RequirePolicy>} />
        <Route path="/solicitacoes/deslocamentos" element={<RequirePolicy policy="access_travel" policies={policies}><DeslocamentosPage /></RequirePolicy>} />
        <Route path="/solicitacoes/meus-eventos" element={<RequirePolicy allow={!!user}><MeusEventosPage /></RequirePolicy>} />
        {/* Todos os Eventos (22/12/2026): todos os eventos de todos os setores, só leitura. Só o superusuário e o DAT:
            manage_admin_registries, a policy das telas de administração do DAT (o Controle não a tem). */}
        <Route path="/solicitacoes/todos-eventos" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><TodosEventosPage /></RequirePolicy>} />
        <Route path="/perfil" element={<RequirePolicy allow={!!user}><PerfilPage user={user} /></RequirePolicy>} />
        <Route path="/politica-privacidade" element={<RequirePolicy allow={!!user}><PoliticaPrivacidadePage /></RequirePolicy>} />

        {/* Redirects de URLs legadas → novas (preserva deep-links/bookmarks) */}
        <Route path="/aprovacoes" element={<Navigate to="/solicitacoes/aprovacoes" replace />} />
        <Route path="/disponibilidade" element={<Navigate to="/solicitacoes/disponibilidade" replace />} />
        <Route path="/bloqueios" element={<Navigate to="/solicitacoes/bloqueios" replace />} />
        <Route path="/deslocamentos" element={<Navigate to="/solicitacoes/deslocamentos" replace />} />
        <Route path="/meus-eventos" element={<Navigate to="/solicitacoes/meus-eventos" replace />} />

        {/* Controle Module — #1271: policy access_controle_section; Compras: view_compras_stats
            (Controle e DAT, a mesma policy das estatísticas de compras). O Painel de Controle (/controle)
            saiu em 27/11/2026: repetia o submenu, e os números estão em cada lista; /controle cai na
            rota curinga (Página Inicial). */}
        <Route path="/controle/acoes" element={<RequirePolicy policy="access_controle_section" policies={policies}><AcoesPage /></RequirePolicy>} />
        <Route path="/controle/compras" element={<RequirePolicy policy="view_compras_stats" policies={policies}><DATComprasPage /></RequirePolicy>} />
        <Route path="/controle/coordenadores" element={<RequirePolicy policy="access_controle_section" policies={policies}><CoordenadoresPage /></RequirePolicy>} />
        <Route path="/compras-materiais" element={<RequirePolicy policy="view_compras_stats" policies={policies}><DATComprasPage /></RequirePolicy>} />
        {/* /deslocamentos movido para /solicitacoes/deslocamentos (Epic 3, Issue #1227 — redirect já registrado acima) */}
        <Route path="/controle/plano-formacoes" element={<RequirePolicy policy="access_controle_section" policies={policies}><PlanoFormacoesPage /></RequirePolicy>} />
        <Route path="/controle/pre-agenda" element={<RequirePolicy policy="access_controle_section" policies={policies}><PreAgendaPage /></RequirePolicy>} />
        <Route path="/pre-agenda" element={<RequirePolicy policy="access_controle_section" policies={policies}><PreAgendaPage /></RequirePolicy>} />

        {/* Ações/Notificações — #1271: policy manage_internal_actions. */}
        <Route path="/acoes-notificacao" element={<RequirePolicy policy="manage_internal_actions" policies={policies}><AcoesNotificacaoPage /></RequirePolicy>} />
        <Route path="/acoes-notificacao/timeline" element={<RequirePolicy policy="manage_internal_actions" policies={policies}><AcoesTimelinePage /></RequirePolicy>} />
        <Route path="/notificacoes-internas" element={<RequirePolicy policy="manage_internal_actions" policies={policies}><NotificacoesInternasPage /></RequirePolicy>} />
        {/* DAT Module — #1271: policy manage_admin_registries (paridade com canDAT). */}
        <Route path="/dat/admin" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><AdminDATHomePage /></RequirePolicy>} />
        <Route path="/dat/admin/usuarios" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><UsuariosPage /></RequirePolicy>} />
        <Route path="/dat/admin/municipios" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><MunicipiosPage /></RequirePolicy>} />
        <Route path="/dat/admin/projetos" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><ProjetosPage /></RequirePolicy>} />
        <Route path="/dat/admin/grupos" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><GruposPage /></RequirePolicy>} />
        <Route path="/dat/admin/setores" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><SetoresPage /></RequirePolicy>} />
        <Route path="/dat/admin/funcoes" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><FuncoesPage /></RequirePolicy>} />
        <Route path="/dat/admin/gerencias" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><GerenciasPage /></RequirePolicy>} />
        <Route path="/dat/admin/produtos" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><ProdutosPage /></RequirePolicy>} />
        <Route path="/dat/admin/projetos-gerais" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><ProjetosGeraisPage /></RequirePolicy>} />
        <Route path="/dat/admin/configuracoes" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><ConfiguracoesPage /></RequirePolicy>} />
        {/* Feedback de uso (11/11/2026): lê o superusuário e o DAT, a mesma capacidade da API. */}
        <Route path="/dat/admin/feedbacks" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><FeedbacksPage /></RequirePolicy>} />
        <Route path="/dat/admin/equipe-gerencia" element={<RequirePolicy allow={podeImportarPelaTela}><EquipeGerenciaImportPage /></RequirePolicy>} />
        <Route path="/dat/cadastros" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><CadastrosPage /></RequirePolicy>} />
        <Route path="/dat/compras-materiais" element={<RequirePolicy policy="view_compras_stats" policies={policies}><DATComprasPage /></RequirePolicy>} />
        <Route path="/dat/coordenadores" element={<RequirePolicy policy="access_controle_section" policies={policies}><CoordenadoresPage /></RequirePolicy>} />
        {/* PR-C DAT Imports (2026-04-29): /dat/importacao (singular, página antiga
            de Cadastros DAT) redireciona para /dat/importacoes (plural, página
            unificada de imports). Evita 404 em links antigos. */}
        <Route path="/dat/importacao" element={<Navigate to="/dat/importacoes" replace />} />
        <Route path="/dat/importacoes" element={<RequirePolicy allow={podeImportarPelaTela}><DATImportacoesPage /></RequirePolicy>} />
        <Route path="/dat/registros" element={<RequirePolicy policy="manage_admin_registries" policies={policies}><DATRegistrosPage /></RequirePolicy>} />

        {/* Item 38: endereço sem rota deixava a área logada em branco. Vai para a Página Inicial;
            inclui o '/login' de quem acabou de entrar ('/login' não é rota: o login aparece quando
            não há sessão). */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </ErrorBoundary>
  );
}
