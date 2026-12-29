/**
 * App Principal - AS v2 Frontend
 *
 * Composition layer: wires hooks, providers, and layout components.
 * All logic is extracted to dedicated hooks and components.
 *
 * Issue #927: App.tsx decomposition (Frente A — Arquitetura Frontend)
 */

import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense, type JSX } from 'react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { ConfigProvider, Layout, message, Result, Button } from 'antd';
import logger from './utils/logger';
import { getErrorStatus, isAuthError } from './utils/errors';
import { ThemeProvider, useTheme, useBrandColors } from './contexts/ThemeContext';
import { aplicarTemaNosDialogos } from './contexts/temaNosDialogos';
import ptBR from 'antd/locale/pt_BR';
import { getMe } from './api/availability';
import { getMyPolicies } from './api/me';
import { TROCA_DE_SENHA_OBRIGATORIA } from './api/config';
import { logout as apiLogout } from './api/auth';
import { Toaster } from 'react-hot-toast';
import { LAYOUT } from './constants';
import { preloadSearchData } from './services/preloadSearchData';
import { clearApiCaches } from './services/swCache';
import { apagarAvisoDoLogin, avisarSaidaAsOutrasAbas, guardarAvisoDoLogin, storageKeys } from './utils/storage';
import OfflineBanner from './components/OfflineBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PularParaConteudo } from './components/PularParaConteudo';
import { FullscreenLoader } from './components/FullscreenLoader';
import { AppSidebar } from './components/AppSidebar';
import { AppHeader } from './components/AppHeader';
import { AppRoutes } from './components/AppRoutes';
import { FeedbackButton } from './components/FeedbackButton';
import { AcessoContext, montarAcesso } from './contexts/AcessoContext';
import { useResponsive, sidebarSobrepondo } from './hooks/useResponsive';
import { useGCalAlertsPolling } from './hooks/useGCalAlertsPolling';
import { useUnreadNotificationsPolling } from './hooks/useUnreadNotificationsPolling';
import useSessionMonitor from './hooks/useSessionMonitor';
import SessionExpiryWarning from './components/SessionExpiryWarning';
import type { CurrentUser } from './types';
import type { AvisoSenhaRedefinida } from './types/usuario';
import './App.css';

const LoginPage = lazy(() => import('./pages/Auth/LoginPage'));
const TrocaSenhaObrigatoriaPage = lazy(() => import('./pages/Auth/TrocaSenhaObrigatoriaPage'));

const { Content } = Layout;

const AVISO_INATIVIDADE = 'Sua sessão expirou por inatividade. Entre de novo.';
const AVISO_SESSAO_EXPIRADA = 'Sua sessão expirou. Entre de novo.';
const AVISO_SAIU_EM_OUTRA_ABA = 'Você saiu do sistema em outra aba. Entre de novo.';

/**
 * Monitor e aviso de sessão: só existem com usuário logado (na tela de login não há sessão
 * para vigiar, e o monitor ali chegava a fazer POST de logout — auditoria UX 30/09).
 */
function MonitorDeSessao({ onExpirada, onSair }: {
  onExpirada: () => Promise<void>;
  onSair: () => Promise<void>;
}): JSX.Element {
  const monitor = useSessionMonitor(onExpirada);
  return (
    <SessionExpiryWarning
      showWarning={monitor.showWarning}
      timeLeft={monitor.timeLeft}
      renewSession={monitor.renewSession}
      renewError={monitor.renewError}
      onLogout={onSair}
    />
  );
}

function AppContent(): JSX.Element {
  const { antThemeConfig } = useTheme();
  const colors = useBrandColors();

  // DEF-33: Modal.confirm, message e notification estáticos abrem fora do ConfigProvider abaixo;
  // recebem o mesmo tema (o vermelho AA, o verde da marca e o modo escuro).
  useEffect(() => {
    aplicarTemaNosDialogos(antThemeConfig);
  }, [antThemeConfig]);

  // ── User state ──
  const [user, setUser] = useState<CurrentUser | null>(null);
  // Policies do user via GET /api/me/policies/ (Epic 4.4 + Epic 3 #1228).
  // Empty array = "ainda não carregadas" OU "anonymous" — distinção via `loading`.
  const [policies, setPolicies] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(true);
  // #1741 (F2): erro transitório (5xx/rede) no boot → tela de erro com retry,
  // NÃO logout. Distingue "falhou ao carregar" de "sessão ausente".
  const [bootError, setBootError] = useState(false);
  // Troca obrigatória de senha (primeiro acesso): sessão viva, mas o servidor só aceita a
  // troca. `user` fica nulo para nenhum hook (policies, polling, monitor) pedir o que o
  // servidor recusaria; a tela de troca ocupa o lugar do sistema.
  const [trocaPendente, setTrocaPendente] = useState(false);
  // F1: quem redefiniu a senha e quando (mostrado na tela de troca obrigatória).
  const [avisoSenha, setAvisoSenha] = useState<AvisoSenhaRedefinida | null>(null);
  const [redefinicoesSenha, setRedefinicoesSenha] = useState<AvisoSenhaRedefinida[]>([]);
  const isMountedRef = useRef(true);

  // ── Mobile responsiveness ──
  const { modo, sidebarCollapsed, toggleSidebar } = useResponsive();
  // Sobreposta: o conteúdo ocupa a largura toda. Recolhida: a sidebar aberta fica POR CIMA
  // do conteúdo (margem de 80 px sempre). Aberta: a sidebar empurra o conteúdo.
  const margemDoConteudo = modo === 'sobreposta'
    ? 0
    : modo === 'aberta' && !sidebarCollapsed ? LAYOUT.SIDEBAR_WIDTH : LAYOUT.SIDEBAR_COLLAPSED_WIDTH;
  // Sidebar aberta por cima: cabeçalho e conteúdo atrás do fundo saem do Tab e do leitor de tela.
  const conteudoInerte = sidebarSobrepondo(modo, sidebarCollapsed);

  // ── Acesso (fonte única, PR 7 das permissões) ──
  // Menu, rotas, botões e Página Inicial leem `useAcesso()`: as policies de /api/me/policies/
  // e, onde a regra é o superusuário, `ehSuperusuario`.
  const acesso = useMemo(() => montarAcesso(policies, user, loading), [policies, user, loading]);

  // ── Load user ──
  // `getMe()` primeiro (estabelece sessão); `getMyPolicies()` depois APENAS se
  // autenticado. Sequencial é trade-off consciente — paralelo gerava 403 no
  // console pre-login (DRF IsAuthenticated → 403) que poluía console-errors
  // E2E checks. Latência adicional ~100-300ms apenas no primeiro mount.
  const loadUser = useCallback(async () => {
    setLoading(true);
    setBootError(false);
    try {
      const userData = await getMe();
      if (!isMountedRef.current) return;
      if (userData.deve_trocar_senha === true) {
        setTrocaPendente(true);
        setAvisoSenha(userData.aviso_senha_redefinida ?? null);
        setRedefinicoesSenha(userData.redefinicoes_senha ?? []);
        setUser(null);
        setPolicies([]);
        return;
      }
      setTrocaPendente(false);
      setUser(userData);
      // Sessão viva: um motivo guardado para o login (ex.: expiração dada por engano) não vale mais.
      apagarAvisoDoLogin();

      // Só busca policies se user autenticado (evita 403 espúrio pre-login).
      try {
        const policiesData = await getMyPolicies();
        if (isMountedRef.current) setPolicies(policiesData);
      } catch (err) {
        if (!isAuthError(err)) {
          logger.warn('Erro ao carregar policies (degradando para []):', err);
        }
        if (isMountedRef.current) setPolicies([]);
      }
    } catch (error) {
      if (isMountedRef.current) {
        if (isAuthError(error)) {
          // Genuinamente sem sessão (401/403) → login.
          setTrocaPendente(false);
          setUser(null);
          setPolicies([]);
        } else {
          // #1741 (F2): erro transitório (5xx/rede) NÃO desloga uma sessão
          // possivelmente válida — mostra tela de erro com retry em vez do login.
          logger.error('Erro ao carregar usuário:', error);
          setBootError(true);
        }
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void loadUser();
    return () => { isMountedRef.current = false; };
  }, [loadUser]);

  // ── Preload search data (once per session, decoupled from user loading) ──
  const preloadedRef = useRef(false);
  useEffect(() => {
    if (user && !preloadedRef.current) {
      preloadedRef.current = true;
      preloadSearchData().catch((err) => logger.warn('Search preload failed:', err));
    }
  }, [user]);

  // ── GCal alerts polling ──
  // Quem opera o Controle (access_controle_section; o superusuário recebe todas as policies).
  const { alerts } = useGCalAlertsPolling({ enabled: acesso.caps.canAccessControleSection });

  // ── Notification badge polling ──
  const { unreadNotifications } = useUnreadNotificationsPolling({
    enabled: acesso.caps.canManageInternalActions,
    userId: user?.id,
  });

  // ── Logout ──
  // TODO(tech-debt): replace the full-page navigation to '/' with state-driven
  // cleanup once a centralized auth store is in place (#927)
  // Só para a ação explícita: "Sair" do cabeçalho e "Sair agora" do aviso. '/login' e
  // '/logout' não são rotas — o login aparece quando não há sessão.
  const handleLogout = useCallback(async () => {
    try {
      await apiLogout();
      message.success('Logout realizado com sucesso');
    } catch (error) {
      // A sessão já acabou no servidor (401, ou 403 com code NOT_AUTHENTICATED, como no
      // fetchAPI): segue para o login. Outro 403 (ex.: CSRF Failed) é com a sessão viva.
      const status = getErrorStatus(error);
      const codigo = (error as { response?: { data?: { code?: string } } }).response?.data?.code;
      if (!(status === 401 || (status === 403 && codigo === 'NOT_AUTHENTICATED'))) {
        // Sem rede, 5xx ou 403 de CSRF, a sessão continua aberta no servidor: recarregar
        // mostraria uma tela quebrada (o JSON offline do service worker) ou a mesma conta
        // logada, sem aviso. Fica na tela e pede para tentar de novo (auditoria UX 30/09,
        // rodadas 3 e 4).
        logger.error('Erro no logout:', error);
        message.error(error instanceof TypeError
          ? 'Não foi possível sair: sem conexão. Tente de novo.'
          : 'Não foi possível sair: erro no servidor. Tente de novo.');
        return;
      }
    }
    // As outras abas vão ao login na hora: sem isto, contavam das respostas deste logout e
    // seguiam com cara de logadas por mais 2 h (auditoria UX 30/09, rodada 6).
    avisarSaidaAsOutrasAbas();
    // Remove os caches de identidade do SW antes de ir para o início (Issue #1461):
    // impede servir /api/me/* de um usuário anterior offline. Nunca lança (no-op seguro).
    await clearApiCaches();
    setUser(null);
    // Volta para o início: o reload mantinha a URL, e quem entrava depois caía na tela de quem saiu (#2069).
    window.location.replace('/');
  }, []);

  // ── Sessão encerrada pelo servidor (expirou, ou caiu em outra aba) ──
  // SEM POST de logout: não há sessão para encerrar, e o POST de uma aba ociosa derrubava
  // a sessão das outras (o cookie é do navegador). Limpa os caches de identidade do SW,
  // guarda o motivo para o login e recarrega (o reload zera o estado em memória, como no
  // logout) — auditoria UX 30/09, rodada 2.
  const encerradaRef = useRef(false);
  const handleSessaoEncerrada = useCallback(async (aviso: string): Promise<void> => {
    if (encerradaRef.current) return;
    encerradaRef.current = true;
    guardarAvisoDoLogin(aviso);
    await clearApiCaches();
    window.location.reload();
  }, []);
  const handleInatividade = useCallback(
    () => handleSessaoEncerrada(AVISO_INATIVIDADE),
    [handleSessaoEncerrada],
  );

  // ── Tratamento global de sessão expirada (Issue #1376) ──
  // `fetchAPI` dispara `auth:expired` em 401 e no 403 do DRF sem sessão (code
  // NOT_AUTHENTICATED; SessionAuthentication não manda WWW-Authenticate, então o DRF
  // responde 403). Antes de tirar alguém do sistema, pergunta ao servidor (GET /api/me/):
  // sem sessão → login com o motivo; sessão viva → fica (a tela já mostrou o erro dela).
  // O guard `userRef.current` evita loop no load inicial e na tela de login.
  // O "Sair" em outra aba apaga o horário comum às abas (handleLogout): o evento 'storage', que
  // o navegador entrega só às outras abas, faz a mesma pergunta, com o motivo certo (rodada 6).
  const userRef = useRef<CurrentUser | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const conferindoRef = useRef(false);
  useEffect(() => {
    const conferirSessao = async (aviso: string): Promise<void> => {
      if (!userRef.current || !isMountedRef.current || conferindoRef.current) return;
      conferindoRef.current = true;
      try {
        await getMe();
      } catch (err) {
        if (isAuthError(err)) await handleSessaoEncerrada(aviso);
      } finally {
        conferindoRef.current = false;
      }
    };
    const ouvinte = (): void => {
      void conferirSessao(AVISO_SESSAO_EXPIRADA);
    };
    const saiuEmOutraAba = (e: StorageEvent): void => {
      if (e.key === storageKeys.sessaoUltimaResposta && e.newValue === null) {
        void conferirSessao(AVISO_SAIU_EM_OUTRA_ABA);
      }
    };
    // A marca foi ligada com a pessoa já dentro (ex.: administrador redefiniu a senha): o
    // servidor passa a responder 403 PASSWORD_CHANGE_REQUIRED. Recarrega o usuário, que cai
    // na tela de troca. Só com usuário na tela (na própria tela de troca não há o que fazer).
    const trocaExigida = (): void => {
      if (userRef.current && isMountedRef.current) void loadUser();
    };
    window.addEventListener('auth:expired', ouvinte);
    window.addEventListener('storage', saiuEmOutraAba);
    window.addEventListener(TROCA_DE_SENHA_OBRIGATORIA, trocaExigida);
    return () => {
      window.removeEventListener('auth:expired', ouvinte);
      window.removeEventListener('storage', saiuEmOutraAba);
      window.removeEventListener(TROCA_DE_SENHA_OBRIGATORIA, trocaExigida);
    };
  }, [handleSessaoEncerrada, loadUser]);

  // ── Render ──
  if (loading) {
    return <FullscreenLoader />;
  }

  // #1741 (F2): boot falhou por erro transitório (5xx/rede) — NÃO deslogar; oferecer
  // retry. Só 401/403 caem no fluxo de login abaixo (via `setUser(null)`).
  if (bootError) {
    return (
      <ConfigProvider locale={ptBR} theme={antThemeConfig}>
        <Result
          status="warning"
          title="Não foi possível carregar sua sessão"
          subTitle="Ocorreu um erro temporário e sua sessão pode continuar válida. Tente novamente."
          extra={
            <Button type="primary" onClick={() => void loadUser()}>
              Tentar novamente
            </Button>
          }
        />
      </ConfigProvider>
    );
  }

  // Sem navegar: o endereço pedido fica intacto e abre depois da troca.
  if (trocaPendente) {
    return (
      <ConfigProvider locale={ptBR} theme={antThemeConfig}>
        <Suspense fallback={<FullscreenLoader />}>
          <TrocaSenhaObrigatoriaPage
            aviso={avisoSenha}
            redefinicoes={redefinicoesSenha}
            onConcluida={loadUser}
            onSair={handleLogout}
            onSessaoEncerrada={() => handleSessaoEncerrada(AVISO_SESSAO_EXPIRADA)}
          />
        </Suspense>
      </ConfigProvider>
    );
  }

  if (!user) {
    return (
      <ConfigProvider locale={ptBR} theme={antThemeConfig}>
        <Suspense fallback={<FullscreenLoader />}>
          <LoginPage onLoginSuccess={loadUser} />
        </Suspense>
      </ConfigProvider>
    );
  }

  return (
    <ConfigProvider locale={ptBR} theme={antThemeConfig}>
      <Toaster position="top-right" toastOptions={{ duration: 5000 }} />
      <AcessoContext.Provider value={acesso}>
        <OfflineBanner />
        <MonitorDeSessao onExpirada={handleInatividade} onSair={handleLogout} />
        <Layout style={{ minHeight: '100vh', background: colors.pageBackground }}>
          <AppSidebar
            gcalErrorCount={alerts.errors}
            unreadNotifications={unreadNotifications}
            modo={modo}
            sidebarCollapsed={sidebarCollapsed}
            toggleSidebar={toggleSidebar}
            colors={{ sidebarBackground: colors.sidebarBackground, borderLight: colors.borderLight }}
          />
          <Layout inert={conteudoInerte} style={{
            marginLeft: margemDoConteudo,
            minHeight: '100vh',
            background: colors.pageBackground,
            transition: 'margin-left 0.2s ease',
          }}>
            <AppHeader
              user={user}
              canManageInternalActions={acesso.caps.canManageInternalActions}
              unreadNotifications={unreadNotifications}
              modo={modo}
              sidebarCollapsed={sidebarCollapsed}
              toggleSidebar={toggleSidebar}
              onLogout={handleLogout}
              colors={{ cardBackground: colors.cardBackground, borderDefault: colors.borderDefault }}
            />
            <Content
              id="main"
              role="main"
              // Espaço para o botão fixo de feedback não cobrir o fim da página.
              className="!pb-14"
              style={{ minHeight: 'calc(100vh - 64px)', background: colors.pageBackground }}
            >
              <AppRoutes user={user} />
            </Content>
            {/* Fixo no canto inferior direito; dentro do Layout inerte, sai do Tab com a sidebar sobreposta. */}
            <FeedbackButton />
          </Layout>
        </Layout>
      </AcessoContext.Provider>
    </ConfigProvider>
  );
}

/**
 * Data router (`createBrowserRouter`), para o `useBlocker` funcionar (a Nova Solicitação pergunta
 * antes de descartar o que foi preenchido). Uma rota coringa renderiza o app inteiro; as `<Routes>`
 * de AppRoutes seguem como rotas descendentes.
 * - Criado na montagem, não no módulo: lê o endereço da hora em que o App monta.
 * - O ErrorBoundary fica dentro da rota: no data router, erro de renderização de uma rota pararia
 *   no boundary do próprio roteador (a tela padrão em inglês) e não chegaria a um boundary de fora.
 */
function App(): JSX.Element {
  const [router] = useState(() => createBrowserRouter([
    {
      path: '*',
      element: (
        <ErrorBoundary>
          <AppContent />
        </ErrorBoundary>
      ),
    },
  ]));
  return (
    <ThemeProvider>
      <PularParaConteudo />
      <RouterProvider router={router} />
    </ThemeProvider>
  );
}

export default App;
