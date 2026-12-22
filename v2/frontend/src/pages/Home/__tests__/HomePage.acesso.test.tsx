/**
 * Página Inicial — linha de base persona × cartão (PR 7 das permissões).
 *
 * Os 10 atores de `src/test/atoresRbac.ts` mais um Gerente do setor "Gerência" (o único
 * que via "Desempenho da Equipe" pela regra antiga). Commitada verde com o código antigo;
 * no PR 7 só mudaram as exceções aprovadas pelo dono em 15/10, anotadas linha a linha:
 *
 * - E1: "Enviar Solicitação" e "Minhas Solicitações" seguem `create_solicitation` (o mesmo
 *   gate da rota). O DAT perde o atalho que dava "Recurso indisponível"; os Gerentes ganham.
 * - E2: "Desempenho da Equipe" segue `view_team_dashboard` (o gate de /dashboards/equipe).
 *   Diretoria e DAT ganham; o Gerente do setor Gerência perde o link que não abria.
 * - E3: o bloco Acesso Administrativo continua só do superusuário.
 *
 * Em 19/10 (P14, decisão do dono) o cartão "Meu Painel", que abria a Grade Mensal, virou
 * "Meus Eventos" e leva a /solicitacoes/meus-eventos, rota aberta a qualquer pessoa logada.
 *
 * Em 14/12 Minhas Solicitações e Meus Eventos viraram uma página só: o cartão "Minhas Solicitações"
 * saiu (o "Meus Eventos" leva aos dois) e o KPI passou a se chamar "Meus pedidos".
 *
 * Em 22/12 os cartões ficaram com o nome do menu ("Enviar Solicitação" virou "Nova Solicitação", "Solicitações de
 * Aprovação" virou "Aprovações", "Desempenho da Equipe" virou "Dashboard Equipe" e "Análises" virou "Dashboard
 * Geral") e passaram a uma grade só.
 */
import { MemoryRouter } from 'react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import { ATORES_RBAC, usuarioDeTeste, type AtorRbac } from '../../../test/atoresRbac';
import { ComAcesso } from '../../../test/comAcesso';
import HomePage from '../HomePage';

vi.mock('../../../api/stats', () => ({
  getHomeStats: vi.fn().mockResolvedValue({ pending_approvals: 0, my_requests: 0, upcoming_events: 0 }),
}));

const CARTOES = [
  'Gerenciamento de Usuários',
  'Dashboard Geral',
  'Aprovações',
  'Dashboard Equipe',
  'Meus Eventos',
  'Demandas dos municípios',
  'Nova Solicitação',
  // Saiu em 14/12: a lista segue no que se procura, para acusar se voltar.
  'Minhas Solicitações',
] as const;

type Cartao = (typeof CARTOES)[number];

type Pessoa = Pick<AtorRbac, 'user' | 'policies'> & { ator: string };

const GERENTE_DO_SETOR_GERENCIA: Pessoa = {
  ator: 'Gerente do setor Gerência',
  user: usuarioDeTeste({ setores: ['Gerência'], funcoes: ['Gerente'] }),
  // O que o backend devolve (medido em 19/10/2026, RBAC_FONTE=lotacao): grupos sem vínculo = nada.
  policies: [],
};

const ESPERADO: Record<string, readonly Cartao[]> = {
  Superuser: [
    'Gerenciamento de Usuários',
    'Dashboard Geral',
    'Aprovações',
    'Dashboard Equipe', // E2: ganha (view_team_dashboard)
    'Meus Eventos',
    'Demandas dos municípios', // 17/12: access_demandas_municipio (Relacionamento)
    'Nova Solicitação',
  ],
  // E1: perde Enviar/Minhas (sem create_solicitation: a rota negava). E2: ganha Desempenho.
  // PR 10: o DAT aprova e cria (pacote final do administrador operacional).
  DAT: ['Aprovações', 'Dashboard Equipe', 'Meus Eventos', 'Nova Solicitação'],
  // PR 12a: vínculo EQUIPE na gerência CONTROLE; o pacote aprova (D1 de 06/10).
  Controle: ['Aprovações', 'Meus Eventos'],
  // E2: ganha Desempenho. 17/12: a Diretoria lê as demandas dos municípios (só leitura).
  Diretoria: ['Dashboard Equipe', 'Meus Eventos', 'Demandas dos municípios'],
  // E1: ganha Enviar/Minhas (create_solicitation).
  'Gerente da Superintendência': ['Aprovações', 'Meus Eventos', 'Nova Solicitação'],
  'Gerente pedagógico (Vidas)': ['Meus Eventos', 'Nova Solicitação'], // E1: ganha
  Coordenador: ['Meus Eventos', 'Nova Solicitação'],
  'Apoio de Coordenação': ['Meus Eventos', 'Nova Solicitação'],
  Formador: ['Meus Eventos'],
  'Assistente Administrativo Controle': ['Aprovações', 'Meus Eventos'],
  // E2: perde Desempenho (sem view_team_dashboard: a rota negava). Desde o PR 12 os grupos
  // não dão poder e ela não tem vínculo: fica só com o cartão aberto a todos.
  'Gerente do setor Gerência': ['Meus Eventos'],
};

const PESSOAS: readonly Pessoa[] = [...ATORES_RBAC, GERENTE_DO_SETOR_GERENCIA];

async function cartoesVisiveis(pessoa: Pessoa): Promise<Cartao[]> {
  render(
    <MemoryRouter>
      <ComAcesso policies={pessoa.policies} superusuario={pessoa.user.is_superuser}>
        <HomePage />
      </ComAcesso>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Atalhos' });
  return CARTOES.filter((c) => screen.queryByRole('heading', { name: c, level: 5 }) !== null);
}

describe('Página Inicial — cartões por pessoa', () => {
  test('todas as pessoas têm linha esperada', () => {
    expect(PESSOAS.map((p) => p.ator).sort()).toEqual(Object.keys(ESPERADO).sort());
  });

  test.each(PESSOAS)('$ator', async (pessoa) => {
    expect(await cartoesVisiveis(pessoa)).toEqual(ESPERADO[pessoa.ator]);
  });

  test('"Meus Eventos" leva aos eventos da pessoa (P14, dono 19/10)', async () => {
    const formador = PESSOAS.find((p) => p.ator === 'Formador');
    expect(formador).toBeDefined();
    await cartoesVisiveis(formador!);
    const link = screen.getByRole('heading', { name: 'Meus Eventos', level: 5 }).closest('a');
    expect(link).toHaveAttribute('href', '/solicitacoes/meus-eventos');
  });

  test('"Demandas dos municípios" leva à lista e o texto muda para quem só lê (17/12)', async () => {
    const leitor = { ator: 'só lê', user: usuarioDeTeste({}), policies: ['access_demandas_municipio'] };
    await cartoesVisiveis(leitor);
    const link = screen.getByRole('heading', { name: 'Demandas dos municípios', level: 5 }).closest('a');
    expect(link).toHaveAttribute('href', '/relacionamento/demandas');
    expect(screen.getByText('Acompanhe o que os municípios pedem e relatam.')).toBeInTheDocument();
  });

  test('quem registra demandas vê o texto de registrar e acompanhar (17/12)', async () => {
    const superusuario = PESSOAS.find((p) => p.ator === 'Superuser');
    expect(superusuario).toBeDefined();
    await cartoesVisiveis(superusuario!);
    expect(screen.getByText('Registre e acompanhe o que os municípios pedem e relatam.')).toBeInTheDocument();
  });

  test('o KPI "Meus pedidos" segue create_solicitation', async () => {
    await cartoesVisiveis({ ator: 'só create_solicitation', user: usuarioDeTeste({}), policies: ['create_solicitation'] });
    expect(screen.getByText('Meus pedidos', { selector: '.ant-statistic-title' })).toBeInTheDocument();
  });
});
