/**
 * LIB-64 PR 3: o superusuário edita as permissões das funções do setor (decisões do dono A1-A11, 02/12/2026).
 *
 * O lápis só aparece para o superusuário; o DAT continua com o olho. Salvar exige a prévia do estado marcado (quem
 * ganha e quem perde) e o motivo. Caixa travada fica desabilitada com o motivo da trava, vindo do servidor. 409 mostra
 * a mensagem do servidor. O histórico lista as versões, e "Voltar para esta versão" passa pela mesma prévia.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigProvider } from 'antd';
import ptBR from 'antd/locale/pt_BR';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { GERENCIAS, FUNCOES, PREVIA, HISTORICO } = vi.hoisted(() => ({
  GERENCIAS: [
    {
      id: 27, nome: 'G VIDAS', nome_setor: 'Vidas', nome_exibicao: '', rotulo: 'Vidas', setor_canonico: '',
      setor_canonico_confianca: '', gerente: null, gerente_nome: '', ativo: true, descricao: '',
      projetos_count: 0, created_at: '', updated_at: '',
    },
  ],
  FUNCOES: {
    gerencia: { id: 27, nome: 'G VIDAS', rotulo: 'Vidas', ativo: true },
    versao: 3,
    congelada: null,
    capacidades_disponiveis: [
      { codename: 'approve_solicitation', label: 'Aprovar solicitações', mexe_na_agenda: false },
      { codename: 'operate_preagenda', label: 'Operar a pré-agenda', mexe_na_agenda: true },
      { codename: 'view_map_metrics', label: 'Ver métricas do mapa', mexe_na_agenda: false },
    ],
    itens: [
      {
        id: 1, nome: 'Gerente', papel_base: 'GERENTE', padrao: true, ativa: true, ordem: 0,
        capacidades: [], travas: { approve_solicitation: 'Aprovar solicitações só muda por PR.' },
      },
      {
        id: 4, nome: 'Formador', papel_base: 'FORMADOR', padrao: true, ativa: true, ordem: 3,
        capacidades: [], travas: { approve_solicitation: 'Aprovar solicitações só muda por PR.' },
      },
    ],
  },
  PREVIA: {
    hash: 'h1',
    mudancas: [{ funcao_id: 4, nome: 'Formador', ganha: ['view_map_metrics'], perde: [] }],
    pessoas: [
      {
        uid: 'u7', nome: 'Ana Lima', superusuario: false,
        ganha: [{ codename: 'view_map_metrics', label: 'Ver métricas do mapa' }], perde: [],
      },
    ],
    avisos: ['A permissão vale no sistema inteiro, não só neste setor.'],
    autoalteracao: false,
  },
  HISTORICO: [
    {
      numero: 3, criada_em: '2026-12-02T10:00:00Z', autor: 'Raiz Sistema', motivo: 'ajuste pedido pela coordenação',
      origem: 'tela', origem_label: 'Tela', restaura_versao: null,
    },
    {
      numero: 2, criada_em: '2026-12-01T10:00:00Z', autor: null, motivo: 'funções padrão do perfil PADRAO',
      origem: 'criacao', origem_label: 'Criação da gerência', restaura_versao: null,
    },
  ],
}));

vi.mock('../../../api/adminDAT', () => ({
  listGerencias: vi.fn().mockResolvedValue({ results: GERENCIAS, count: 1, next: null, previous: null }),
  getFuncoesDoSetor: vi.fn().mockResolvedValue(FUNCOES),
  previaDasFuncoes: vi.fn().mockResolvedValue(PREVIA),
  salvarFuncoesDoSetor: vi.fn().mockResolvedValue({ ...PREVIA, versao: 4 }),
  historicoDasFuncoes: vi.fn().mockResolvedValue(HISTORICO),
}));

import { getFuncoesDoSetor, historicoDasFuncoes, previaDasFuncoes, salvarFuncoesDoSetor } from '../../../api/adminDAT';
import { AcessoContext, montarAcesso } from '../../../contexts/AcessoContext';
import SetoresPage from '../SetoresPage';

const MOTIVO = 'ajuste pedido pela coordenação';

/** Cola o motivo de uma vez: digitar letra a letra redesenha o modal a cada tecla e estourava o tempo na CI. */
async function colar(user: ReturnType<typeof userEvent.setup>, campo: HTMLElement, texto: string): Promise<void> {
  await user.click(campo);
  await user.paste(texto);
}
const METRICAS = { codename: 'view_map_metrics', label: 'Ver métricas do mapa' };
const TIRA_METRICAS = { funcao_id: 4, nome: 'Formador', ganha: [], perde: ['view_map_metrics'] };

function renderPage(superusuario = true): void {
  render(
    <AcessoContext.Provider value={montarAcesso(['manage_admin_registries'], { is_superuser: superusuario })}>
      <ConfigProvider locale={ptBR}>
        <MemoryRouter>
          <SetoresPage />
        </MemoryRouter>
      </ConfigProvider>
    </AcessoContext.Provider>,
  );
}

async function abrir(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Editar as funções de Vidas' }));
  const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
  await within(painel).findByRole('group', { name: /^Formador/ });
  return painel;
}

function caixa(painel: HTMLElement, funcao: string, permissao: RegExp): HTMLElement {
  return within(within(painel).getByRole('group', { name: new RegExp(`^${funcao}`) })).getByRole('checkbox', {
    name: permissao,
  });
}

describe('SetoresPage: o superusuário edita as funções', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('o superusuário vê o lápis; o DAT, o olho', async () => {
    renderPage(true);
    const lapis = await screen.findByRole('button', { name: 'Editar as funções de Vidas' });
    expect(lapis.querySelector('[aria-label="edit"]')).not.toBeNull();
  });

  test('o DAT continua só vendo', async () => {
    renderPage(false);
    expect(await screen.findByRole('button', { name: 'Ver as funções de Vidas' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar as funções/ })).not.toBeInTheDocument();
  });

  test('caixa travada fica desabilitada, com o motivo; a que mexe na agenda é marcada', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);

    expect(caixa(painel, 'Gerente', /^Aprovar solicitações/)).toBeDisabled();
    expect(within(painel).getAllByText('Aprovar solicitações só muda por PR.').length).toBeGreaterThan(0);
    expect(caixa(painel, 'Gerente', /^Operar a pré-agenda.*mexe na agenda/)).toBeEnabled();
  });

  test('o texto do topo não promete "sistema inteiro" para "Criar evento sem projeto"', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);

    expect(
      within(painel).getByText(
        /A permissão vale no sistema inteiro, não só neste setor\. Exceção: "Criar evento sem projeto" vale só no setor onde a função a tem\./,
      ),
    ).toBeInTheDocument();
  });

  test('salvar só com a prévia do estado marcado e o motivo; mexer depois exige nova prévia', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    const salvar = within(painel).getByRole('button', { name: 'Salvar' });
    expect(salvar).toBeDisabled();

    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    expect(previaDasFuncoes).toHaveBeenCalledWith(27, {
      itens: [
        { id: 1, capacidades: [] },
        { id: 4, capacidades: ['view_map_metrics'] },
      ],
    });
    const status = within(painel).getByRole('status');
    const pessoa = (await within(status).findByText('Ana Lima')).closest('li') as HTMLElement;
    expect(within(pessoa).getByText('ganha: Ver métricas do mapa')).toBeInTheDocument();
    expect(within(status).getByText('Formador, ganha: Ver métricas do mapa')).toBeInTheDocument();
    expect(within(status).getByText(/sistema inteiro/)).toBeInTheDocument();
    expect(salvar).toBeDisabled(); // falta o motivo

    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    expect(salvar).toBeEnabled();

    await user.click(caixa(painel, 'Gerente', /^Ver métricas do mapa/));
    expect(salvar).toBeDisabled();
    await user.click(caixa(painel, 'Gerente', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await waitFor(() => expect(salvar).toBeEnabled());

    await user.click(salvar);
    await waitFor(() =>
      expect(salvarFuncoesDoSetor).toHaveBeenCalledWith(27, {
        itens: [
          { id: 1, capacidades: [] },
          { id: 4, capacidades: ['view_map_metrics'] },
        ],
        versao_esperada: 3,
        motivo: MOTIVO,
        hash_previa: 'h1',
      }),
    );
    await waitFor(() => expect(getFuncoesDoSetor).toHaveBeenCalledTimes(2)); // recarrega
  });

  test('o aviso de não escrever nome nem CPF fica junto do motivo', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    expect(within(painel).getByLabelText('Motivo')).toHaveAccessibleDescription(/não escreva nome nem CPF/i);
  });

  test('409: mostra a mensagem do servidor', async () => {
    vi.mocked(salvarFuncoesDoSetor).mockRejectedValueOnce(
      Object.assign(new Error('Outra pessoa salvou as funções deste setor antes. Recarregue e veja de novo.'), {
        status: 409,
      }),
    );
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await within(painel).findByText('Ana Lima');
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    const salvar = within(painel).getByRole('button', { name: 'Salvar' });
    await user.click(salvar);

    const alerta = await within(painel).findByRole('alert');
    expect(alerta).toHaveTextContent(/Outra pessoa salvou/);
    // A prévia velha sai e o Salvar desliga: outro clique mandaria a mesma versão velha.
    expect(within(painel).queryByText('Ana Lima')).not.toBeInTheDocument();
    expect(salvar).toBeDisabled();
    // O Salvar desligou com o foco nele: o foco vai para a saída, senão cai fora do painel (WCAG 2.4.3).
    expect(within(alerta).getByRole('button', { name: 'Recarregar as funções' })).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(getFuncoesDoSetor).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(painel).getByRole('group', { name: /^Formador/ })).toBeInTheDocument());
    // O botão some com o aviso e a edição é remontada: o foco fica no painel, no aviso da recarga (WCAG 2.4.3).
    expect(painel.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveTextContent(/Funções recarregadas/);
  });

  test('o nome da permissão travada não fica no cinza da caixa desabilitada (WCAG 1.4.3)', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    const rotulo = within(within(painel).getByRole('group', { name: /^Gerente/ })).getByText('Aprovar solicitações');
    expect(caixa(painel, 'Gerente', /^Aprovar solicitações/)).toBeDisabled();
    // O antd pinta `.ant-checkbox-disabled + span` de rgba(0,0,0,.25), cerca de 1,83:1 no branco.
    expect(getComputedStyle(rotulo).color).not.toBe('rgba(0, 0, 0, 0.25)');
  });

  test('mexer nas caixas depois da prévia tira a lista velha e diz por quê', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await within(painel).findByText('Ana Lima');

    await user.click(caixa(painel, 'Gerente', /^Ver métricas do mapa/));

    expect(within(painel).queryByText('Ana Lima')).not.toBeInTheDocument();
    expect(within(painel).getByRole('status')).toHaveTextContent(/mudou as caixas/);
  });

  test('a região da prévia já está na página antes da prévia (WCAG 4.1.3)', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    const status = within(painel).getByRole('status');
    expect(status).toBeEmptyDOMElement();

    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));

    expect(await within(status).findByText('Ana Lima')).toBeInTheDocument();
  });

  test('ao salvar pelo teclado, o foco fica no painel, no aviso da versão salva (WCAG 2.4.3)', async () => {
    vi.mocked(getFuncoesDoSetor)
      .mockResolvedValueOnce(FUNCOES)
      .mockResolvedValueOnce({ ...FUNCOES, versao: 4 });
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await within(painel).findByText('Ana Lima');
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);

    within(painel).getByRole('button', { name: 'Salvar' }).focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(getFuncoesDoSetor).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(painel).getByRole('group', { name: /^Formador/ })).toBeInTheDocument());
    expect(painel.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveTextContent('Funções salvas: versão 4.');
  });

  test('congelada: as permissões aparecem como etiquetas, sem caixas; só a versão atual tem "Voltar"', async () => {
    vi.mocked(getFuncoesDoSetor).mockResolvedValueOnce({
      ...FUNCOES,
      congelada: 'A edição das funções está congelada de 21/12/2026 a 04/01/2027.',
      itens: [FUNCOES.itens[0], { ...FUNCOES.itens[1], capacidades: [METRICAS] }],
    });
    vi.mocked(previaDasFuncoes).mockResolvedValueOnce({ ...PREVIA, mudancas: [TIRA_METRICAS], pessoas: [] });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar as funções de Vidas' }));
    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });

    expect(await within(painel).findByText(/está congelada/)).toBeInTheDocument();
    // Caixa desabilitada tem rótulo em cinza claro (1,83:1): na janela, a leitura é pelas etiquetas.
    expect(within(painel).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(painel).getByText('Ver métricas do mapa')).toBeInTheDocument();
    expect(within(painel).queryByRole('button', { name: 'Ver quem ganha e quem perde' })).not.toBeInTheDocument();
    expect(within(painel).queryByText(/Marque as permissões/)).not.toBeInTheDocument();

    await user.click(within(painel).getByRole('button', { name: 'Ver o histórico' }));
    const lista = await within(painel).findByRole('list', { name: 'Versões' });
    // A10: na janela, só voltar para a versão atual (desfaz o que mudou por fora; não cria versão nova).
    expect(within(lista).getAllByRole('button', { name: /Voltar para a versão/ })).toHaveLength(1);
    await user.click(within(lista).getByRole('button', { name: 'Voltar para a versão 3' }));
    await colar(user, await within(painel).findByLabelText('Motivo'), MOTIVO);
    await user.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(salvarFuncoesDoSetor).toHaveBeenCalledWith(27, {
        restaura_versao: 3,
        versao_esperada: 3,
        motivo: MOTIVO,
        hash_previa: 'h1',
      }),
    );
  });

  test('a carga depois de salvar remonta a edição mesmo com a mesma versão: as caixas mostram o que o servidor tem agora', async () => {
    vi.mocked(getFuncoesDoSetor)
      .mockResolvedValueOnce({ ...FUNCOES, itens: [FUNCOES.itens[0], { ...FUNCOES.itens[1], capacidades: [METRICAS] }] })
      .mockResolvedValueOnce(FUNCOES);
    vi.mocked(previaDasFuncoes).mockResolvedValueOnce({ ...PREVIA, mudancas: [TIRA_METRICAS], pessoas: [] });
    vi.mocked(salvarFuncoesDoSetor).mockResolvedValueOnce({ ...PREVIA, versao: 3 });
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    expect(caixa(painel, 'Formador', /^Ver métricas do mapa/)).toBeChecked();

    await user.click(within(painel).getByRole('button', { name: 'Ver o histórico' }));
    const lista = await within(painel).findByRole('list', { name: 'Versões' });
    await user.click(within(lista).getByRole('button', { name: 'Voltar para a versão 3' }));
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    await user.click(within(painel).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(getFuncoesDoSetor).toHaveBeenCalledTimes(2));
    // Sem remontar, a caixa posta por fora continuaria marcada e a próxima prévia a devolveria.
    await waitFor(() => expect(caixa(painel, 'Formador', /^Ver métricas do mapa/)).not.toBeChecked());
  });

  test('a função desativada aparece marcada como tal na edição', async () => {
    vi.mocked(getFuncoesDoSetor).mockResolvedValueOnce({
      ...FUNCOES,
      itens: [FUNCOES.itens[0], { ...FUNCOES.itens[1], ativa: false }],
    });
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    const formador = within(painel).getByRole('group', { name: /^Formador/ });
    expect(within(formador).getByText('Desativada')).toBeInTheDocument();
    expect(within(formador).getByText(/não dá permissão a ninguém/)).toBeInTheDocument();
  });

  test('voltar para uma versão igual à de agora diz que a versão é igual à salva, não às caixas', async () => {
    vi.mocked(previaDasFuncoes).mockResolvedValueOnce({ ...PREVIA, mudancas: [], pessoas: [] });
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver o histórico' }));
    const lista = await within(painel).findByRole('list', { name: 'Versões' });

    await user.click(within(lista).getByRole('button', { name: 'Voltar para a versão 3' }));

    const status = within(painel).getByRole('status');
    await waitFor(() => expect(status).toHaveTextContent(/a versão 3 é igual às funções salvas agora/));
    expect(status).not.toHaveTextContent(/as permissões marcadas são as de agora/);
  });

  test('409 na prévia: a prévia velha sai e o Salvar desliga', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    const ver = within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' });
    await user.click(ver);
    await within(painel).findByText('Ana Lima');
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    const salvar = within(painel).getByRole('button', { name: 'Salvar' });
    expect(salvar).toBeEnabled();
    vi.mocked(previaDasFuncoes).mockRejectedValueOnce(
      Object.assign(new Error('As funções deste setor mudaram por fora da versão 3.'), { status: 409 }),
    );

    await user.click(ver);

    const alerta = await within(painel).findByRole('alert');
    expect(alerta).toHaveTextContent(/mudaram por fora/);
    expect(within(painel).queryByText('Ana Lima')).not.toBeInTheDocument();
    expect(salvar).toBeDisabled();
  });

  test('o histórico lista as versões, e "Voltar" abre a prévia daquela versão', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);

    await user.click(within(painel).getByRole('button', { name: 'Ver o histórico' }));

    expect(historicoDasFuncoes).toHaveBeenCalledWith(27);
    const lista = await within(painel).findByRole('list', { name: 'Versões' });
    expect(within(lista).getByText(/Versão 3/)).toBeInTheDocument();
    expect(within(lista).getByText(/Raiz Sistema/)).toBeInTheDocument();
    expect(within(lista).getByText(/ajuste pedido pela coordenação/)).toBeInTheDocument();
    // A versão atual também tem "Voltar": é a saída quando as funções mudaram por fora (o servidor responde 409).
    expect(within(lista).getAllByRole('button', { name: /Voltar para a versão/ })).toHaveLength(2);

    await user.click(within(lista).getByRole('button', { name: 'Voltar para a versão 2' }));

    expect(previaDasFuncoes).toHaveBeenCalledWith(27, { restaura_versao: 2 });
    await waitFor(() => expect(within(painel).getByRole('status')).toHaveTextContent(/versão 2/));
    // A prévia aparece lá em cima: o foco vai para ela, senão quem está no fim do histórico não vê nem ouve nada.
    expect(within(painel).getByRole('status').contains(document.activeElement)).toBe(true);
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    await user.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(salvarFuncoesDoSetor).toHaveBeenCalledWith(27, {
        restaura_versao: 2,
        versao_esperada: 3,
        motivo: MOTIVO,
        hash_previa: 'h1',
      }),
    );
  });

  test('a recarga depois de salvar falha: a edição velha sai, e "Tentar de novo" traz a versão nova', async () => {
    vi.mocked(getFuncoesDoSetor)
      .mockResolvedValueOnce(FUNCOES)
      .mockRejectedValueOnce(Object.assign(new Error('Serviço indisponível.'), { status: 502 }))
      .mockResolvedValueOnce({ ...FUNCOES, versao: 4 });
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await within(painel).findByText('Ana Lima');
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    await user.click(within(painel).getByRole('button', { name: 'Salvar' }));

    const alerta = await within(painel).findByRole('alert');
    expect(alerta).toHaveTextContent(/Não foi possível carregar as funções/);
    // A edição velha (versão 3) não fica: o próximo salvar daria um 409 falso de "outra pessoa salvou".
    expect(within(painel).queryByRole('group', { name: /^Formador/ })).not.toBeInTheDocument();

    await user.click(within(alerta).getByRole('button', { name: 'Tentar de novo' }));
    await within(painel).findByRole('group', { name: /^Formador/ });
    expect(within(painel).queryByText(/Não foi possível carregar/)).not.toBeInTheDocument();
    await user.click(caixa(painel, 'Gerente', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await within(painel).findByText('Ana Lima');
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    await user.click(within(painel).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(salvarFuncoesDoSetor).toHaveBeenLastCalledWith(27, expect.objectContaining({ versao_esperada: 4 })),
    );
  });

  test('"Tentar de novo" pelo teclado: o botão some, e o foco fica no painel (WCAG 2.4.3)', async () => {
    vi.mocked(getFuncoesDoSetor)
      .mockRejectedValueOnce(Object.assign(new Error('Serviço indisponível.'), { status: 502 }))
      .mockReturnValueOnce(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar as funções de Vidas' }));
    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
    const tentar = within(await within(painel).findByRole('alert')).getByRole('button', { name: 'Tentar de novo' });

    tentar.focus();
    await user.keyboard('{Enter}');

    await within(painel).findByText('Carregando as funções');
    expect(painel.contains(document.activeElement)).toBe(true);
  });

  test('a recarga depois do 409 falha: some o "Funções recarregadas", e o foco vai para "Tentar de novo"', async () => {
    vi.mocked(salvarFuncoesDoSetor).mockRejectedValueOnce(
      Object.assign(new Error('Outra pessoa salvou as funções deste setor antes. Recarregue e veja de novo.'), {
        status: 409,
      }),
    );
    vi.mocked(getFuncoesDoSetor)
      .mockResolvedValueOnce(FUNCOES)
      .mockRejectedValueOnce(Object.assign(new Error('Serviço indisponível.'), { status: 502 }));
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
    await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
    await within(painel).findByText('Ana Lima');
    await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
    await user.click(within(painel).getByRole('button', { name: 'Salvar' }));

    await user.click(await within(painel).findByRole('button', { name: 'Recarregar as funções' }));

    const tentar = await within(painel).findByRole('button', { name: 'Tentar de novo' });
    expect(within(painel).queryByText(/Funções recarregadas/)).not.toBeInTheDocument();
    expect(tentar).toHaveFocus();
  });

  test.each(['Ver quem ganha e quem perde', 'Ver o histórico'])(
    '409 no salvar: "%s" não tira o "Recarregar as funções"',
    async (botao) => {
      vi.mocked(salvarFuncoesDoSetor).mockRejectedValueOnce(
        Object.assign(new Error('Outra pessoa salvou as funções deste setor antes. Recarregue e veja de novo.'), {
          status: 409,
        }),
      );
      const user = userEvent.setup();
      renderPage();
      const painel = await abrir(user);
      await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));
      await user.click(within(painel).getByRole('button', { name: 'Ver quem ganha e quem perde' }));
      await within(painel).findByText('Ana Lima');
      await colar(user, within(painel).getByLabelText('Motivo'), MOTIVO);
      await user.click(within(painel).getByRole('button', { name: 'Salvar' }));
      await within(painel).findByRole('button', { name: 'Recarregar as funções' });

      await user.click(within(painel).getByRole('button', { name: botao }));
      await waitFor(() =>
        expect(vi.mocked(previaDasFuncoes).mock.calls.length + vi.mocked(historicoDasFuncoes).mock.calls.length).toBe(2),
      );
      await within(painel).findByText(botao === 'Ver o histórico' ? /Versão 3/ : 'Ana Lima');

      expect(within(painel).getByRole('button', { name: 'Recarregar as funções' })).toBeInTheDocument();
    },
  );

  test('mexer nas caixas depois da prévia da volta diz que a volta não vale mais', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(within(painel).getByRole('button', { name: 'Ver o histórico' }));
    const lista = await within(painel).findByRole('list', { name: 'Versões' });
    await user.click(within(lista).getByRole('button', { name: 'Voltar para a versão 2' }));
    const status = within(painel).getByRole('status');
    await waitFor(() => expect(status).toHaveTextContent(/Voltar para a versão 2/));

    await user.click(caixa(painel, 'Formador', /^Ver métricas do mapa/));

    expect(status).toHaveTextContent(/volta para a versão 2 não vale mais/);
  });

  test('gerência sem funções: o superusuário lê o conserto, e não "Avise o superusuário"', async () => {
    vi.mocked(getFuncoesDoSetor).mockResolvedValueOnce({ ...FUNCOES, versao: null, itens: [] });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar as funções de Vidas' }));
    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });

    expect(await within(painel).findByText(/não tem funções/)).toHaveTextContent(/semear_funcoes_setor/);
    expect(painel).not.toHaveTextContent(/Avise o superusuário|Marque as permissões/);
    expect(within(painel).queryByRole('button', { name: 'Ver quem ganha e quem perde' })).not.toBeInTheDocument();
  });

  test('ao fechar, o foco volta ao lápis (WCAG 2.4.3)', async () => {
    const user = userEvent.setup();
    renderPage();
    const painel = await abrir(user);
    await user.click(within(painel).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar as funções de Vidas' })).toHaveFocus(), {
      timeout: 10000,
    });
  });
});
