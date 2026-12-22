/**
 * Filtros dentro de cada aba do histórico do município (21/12/2026): busca por texto e as colunas de cada tabela,
 * a contagem da aba e do aviso acompanhando o filtro, "Limpar filtros" e o vazio com filtro. Filtra no navegador,
 * sobre o que a aba já carrega. API simulada (MSW); dados de teste, sem pessoa real.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type {
  CompraDoMunicipio,
  Demanda,
  DemandaDetalhe,
  EventoDoMunicipio,
  FormacaoDoMunicipio,
  HistoricoMunicipio,
} from '../../../api/relacionamento';
import MunicipioPage from '../MunicipioPage';
import { ComAcesso } from '../../../test/comAcesso';
import { DE_2026_A_2036 } from '../../../test/anosDoMenu';
import { demanda, historico, subirServidor } from './cenario';

const LEITURA = ['access_demandas_municipio'];
type Usuario = ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  // 16/12 às 02:00 UTC é 15/12 às 23:00 em Fortaleza: "hoje" é 15/12/2026.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

const compra = (parcial: Partial<CompraDoMunicipio>): CompraDoMunicipio => ({
  ano_uso: 2026,
  data_compra: null,
  colecao: null,
  projeto: 'Novo Lendo 1',
  produto: 'Produto',
  tipo_compra: null,
  tipo: null,
  quantidade: 1,
  ...parcial,
});

const COMPRAS: CompraDoMunicipio[] = [
  compra({ data_compra: '2026-03-10', colecao: 'Novo Lendo', produto: 'Kit do Professor', tipo_compra: 'Primeira compra', tipo: 'Professor', quantidade: 3 }),
  compra({ ano_uso: 2027, data_compra: '2025-08-20', colecao: 'Matemática', projeto: 'Matemática 2', produto: 'Caderno do Aluno', tipo_compra: 'Reposição', tipo: 'Aluno', quantidade: 20 }),
  compra({ ano_uso: 2025, colecao: 'Novo Lendo', projeto: 'Novo Lendo 2', produto: 'Kit do Aluno', tipo: 'Aluno', quantidade: 5 }),
  compra({ ano_uso: null, projeto: 'Matemática 2', produto: 'Cartilha extra', quantidade: 4 }),
];

const formacao = (parcial: Partial<FormacaoDoMunicipio>): FormacaoDoMunicipio => ({
  ano: 2026,
  projeto: 'Novo Lendo 1',
  numero_formacao: 1,
  data_formacao: null,
  status: 'agendada',
  realizada: false,
  modalidade: 'presencial',
  carga_horaria: '4.00',
  formador_nome: '',
  ...parcial,
});

// Hoje é 15/12/2026: a nº 3 (2025) passou sem marca de realizada e a nº 2 não tem data, então as duas mostram "—".
const FORMACOES: FormacaoDoMunicipio[] = [
  formacao({ numero_formacao: 1, data_formacao: '2026-04-05', status: 'realizada', realizada: true, formador_nome: 'Formadora Teste' }),
  formacao({ numero_formacao: 2, modalidade: 'online' }),
  formacao({ projeto: 'Matemática 2', numero_formacao: 1, data_formacao: '2026-12-20', formador_nome: 'Formadora Teste' }),
  formacao({ ano: 2027, projeto: 'Matemática 2', numero_formacao: 3, data_formacao: '2025-05-10', formador_nome: 'Formador Teste 2' }),
  formacao({ ano: 2025, projeto: 'Matemática 2', numero_formacao: 2, data_formacao: '2025-03-01', status: 'cancelada', formador_nome: 'Formador Teste 2' }),
];

const evento = (parcial: Partial<EventoDoMunicipio>): EventoDoMunicipio => ({
  id: 1,
  inicio: '2026-12-20T09:00:00-03:00',
  fim: '2026-12-20T12:00:00-03:00',
  titulo: 'Evento',
  tipo_evento: 'Formação',
  projetos: null,
  coordenador: 'Coordenadora Teste',
  formadores: [],
  historico_marcado: false,
  ...parcial,
});

const EVENTOS: EventoDoMunicipio[] = [
  evento({ id: 31, titulo: 'Formação · Novo Lendo 1', projetos: 'Novo Lendo 1', formadores: ['Formadora Teste'] }),
  evento({ id: 30, inicio: '2026-12-10T09:00:00-03:00', titulo: 'Acompanhamento · Matemática 2', tipo_evento: 'Acompanhamento', projetos: 'Matemática 2', coordenador: 'Coordenador Teste', historico_marcado: true }),
  // 01:30 UTC de 11/12 ainda é 10/12 em Fortaleza (RD-06).
  evento({ id: 29, inicio: '2026-12-11T01:30:00Z', titulo: 'Reunião · Matemática 2', tipo_evento: 'Reunião', projetos: 'Matemática 2', coordenador: 'Coordenador Teste', formadores: ['Formador Teste 2', 'Formadora Teste'] }),
  evento({ id: 28, inicio: '2026-11-05T14:00:00-03:00', titulo: 'Formação · Novo Lendo 2', projetos: 'Novo Lendo 2', formadores: ['Formador Teste 2'] }),
];

const DEMANDAS_COM_DETALHE: DemandaDetalhe[] = [
  demanda(),
  demanda({ id: 6, tipo: 'DUVIDA', situacao: 'CONCLUIDA', categoria: 2, categoria_nome: 'Formação e agenda', descricao: 'Dúvida sobre o calendário', data_contato: '2026-11-20' }),
  demanda({ id: 7, tipo: 'PEDIDO_EXTRA', situacao: 'EM_ANDAMENTO', categoria: null, categoria_nome: null, descricao: 'Pedido de mais cadernos', data_contato: '2026-10-02' }),
];

// Na lista do histórico a demanda vem sem os encaminhamentos (o detalhe os busca).
const DEMANDAS: Demanda[] = DEMANDAS_COM_DETALHE.map(({ encaminhamentos: _fora, ...resto }) => resto);

function municipioCheio(parcial: Partial<HistoricoMunicipio> = {}): HistoricoMunicipio {
  return historico({
    demandas: DEMANDAS,
    compras: COMPRAS,
    compras_por_ano: [
      { ano: 2027, itens: 1, quantidade: 20 },
      { ano: 2026, itens: 1, quantidade: 3 },
      { ano: 2025, itens: 1, quantidade: 5 },
      { ano: null, itens: 1, quantidade: 4 },
    ],
    formacoes: FORMACOES,
    formacoes_por_ano: [
      { ano: 2027, previstas: 1, realizadas: 0 },
      { ano: 2026, previstas: 2, realizadas: 1 },
      { ano: 2025, previstas: 1, realizadas: 0 },
    ],
    eventos: EVENTOS,
    linha_do_tempo: [
      { id: 101, data: '2026-12-20', tipo: 'evento', titulo: 'Formação · Novo Lendo 1' },
      { id: 5, data: '2026-12-10', tipo: 'demanda', titulo: 'Demanda nº 5: Insatisfação, Material e entrega' },
      { id: 103, data: '2026-04-05', tipo: 'formacao', titulo: 'Formação 1 · Novo Lendo 1 · Realizada' },
      { id: 104, data: '2026-03-10', tipo: 'compra', titulo: 'Compra de Kit do Professor' },
      { id: 105, data: '2025-08-20', tipo: 'compra', titulo: 'Compra de Caderno do Aluno' },
    ],
    ...parcial,
  });
}

function montar(id = 10): void {
  render(
    <MemoryRouter initialEntries={[`/relacionamento/municipios/${id}`]}>
      <ComAcesso policies={LEITURA}>
        <Routes>
          <Route path="/relacionamento/municipios/:id" element={<MunicipioPage />} />
        </Routes>
        <Link to="/relacionamento/municipios/11">Ir para o 11</Link>
      </ComAcesso>
    </MemoryRouter>,
  );
}

async function abrir(): Promise<void> {
  subirServidor({ demandas: DEMANDAS_COM_DETALHE, historicos: { 10: municipioCheio() } });
  montar();
  await screen.findByRole('heading', { name: 'Sobral · CE' });
}

/** Abre a aba e devolve o painel dela (os das outras abas ficam escondidos). */
async function irParaAba(user: Usuario, nome: string | RegExp): Promise<ReturnType<typeof within>> {
  await user.click(screen.getByRole('tab', { name: nome }));
  return within(await screen.findByRole('tabpanel'));
}

/** O menu aberto do campo: o do próprio campo (os já usados ficam no DOM, escondidos). */
async function menuDe(user: Usuario, painel: ReturnType<typeof within>, campo: string): Promise<HTMLElement> {
  const combo = painel.getByRole('combobox', { name: campo });
  await user.click(combo);
  return waitFor(() => {
    const menu = document.getElementById(`${combo.id}_list`)?.closest<HTMLElement>('.ant-select-dropdown');
    expect(menu).toBeTruthy();
    return menu!;
  });
}

async function escolher(user: Usuario, painel: ReturnType<typeof within>, campo: string, opcao: string): Promise<void> {
  await user.click(within(await menuDe(user, painel, campo)).getByTitle(opcao));
}

const datas = (painel: ReturnType<typeof within>, de: string, ate: string): void => {
  if (de) fireEvent.change(painel.getByLabelText('De'), { target: { value: de } });
  if (ate) fireEvent.change(painel.getByLabelText('Até'), { target: { value: ate } });
};

/** O texto de cada linha do corpo da tabela da aba. */
function linhas(painel: ReturnType<typeof within>): string[] {
  return painel
    .getAllByRole('row')
    .filter((linha) => within(linha).queryAllByRole('columnheader').length === 0)
    .map((linha) => linha.textContent ?? '');
}

const aviso = (painel: ReturnType<typeof within>, texto: string | RegExp): HTMLElement => painel.getByText(texto);

describe('filtros das abas do município', () => {
  test('sem filtro, os nomes das abas são os de sempre, a contagem aparece e não há "Limpar filtros"', async () => {
    const user = userEvent.setup();
    await abrir();

    expect(screen.getAllByRole('tab').map((aba) => aba.textContent)).toEqual([
      'Linha do tempo',
      'Demandas (3)',
      'Compras (4)',
      'Formações (5)',
      'Eventos (4)',
    ]);
    const painel = await irParaAba(user, 'Compras (4)');
    // A contagem é um aviso educado: quem usa leitor de tela ouve o resultado de cada filtro.
    expect(aviso(painel, '4 compras')).toHaveAttribute('aria-live', 'polite');
    expect(painel.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
    expect(linhas(painel)).toHaveLength(4);
  });

  test('compras: busca por texto sem acento nem maiúscula; a aba, o aviso e o resumo por ano acompanham', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');

    await user.type(painel.getByRole('searchbox', { name: 'Buscar' }), 'MATEMATICA');

    expect(linhas(painel).map((l) => l.includes('Caderno do Aluno') || l.includes('Cartilha extra'))).toEqual([true, true]);
    expect(screen.getByRole('tab', { name: 'Compras (2 de 4)' })).toBeInTheDocument();
    expect(aviso(painel, '2 de 4 compras')).toBeInTheDocument();
    const porAno = painel.getByRole('list', { name: 'Compras por ano' });
    expect(within(porAno).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '2027: 1 item, 20 unidades',
      'Sem ano: 1 item, 4 unidades',
    ]);
  });

  test('compras: o texto também acha o que a tabela esconde no celular (tipo da compra, coleção)', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');
    const busca = painel.getByRole('searchbox', { name: 'Buscar' });

    await user.type(busca, 'reposicao');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Caderno do Aluno');

    await user.clear(busca);
    await user.type(busca, 'novo lendo kit');
    expect(linhas(painel)).toHaveLength(2); // todas as palavras, em qualquer ordem: os dois "Kit" de Novo Lendo
  });

  test('compras: ano de uso, projeto, tipo da compra e "Kit de" filtram pelo que a tabela mostra', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');

    await escolher(user, painel, 'Ano de uso', 'Sem ano');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Cartilha extra');

    await escolher(user, painel, 'Ano de uso', '2027');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Caderno do Aluno');

    await escolher(user, painel, 'Kit de', 'Aluno');
    expect(linhas(painel)).toHaveLength(1);
    await escolher(user, painel, 'Projeto', 'Matemática 2');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Caderno do Aluno');
    expect(screen.getByRole('tab', { name: 'Compras (1 de 4)' })).toBeInTheDocument();

    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));
    await escolher(user, painel, 'Tipo da compra', 'Sem informação');
    expect(linhas(painel)).toHaveLength(2); // a 3ª e a 4ª não dizem o tipo
  });

  test('compras: a linha aberta no "+" continua sendo a mesma compra depois de filtrar', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');
    await user.click(painel.getByRole('button', { name: 'Expandir linha de compra de Caderno do Aluno' }));
    expect(painel.getByRole('button', { name: 'Expandir linha de compra de Caderno do Aluno' })).toHaveAttribute('aria-expanded', 'true');

    await user.type(painel.getByRole('searchbox', { name: 'Buscar' }), 'matematica'); // a compra sobe do 2º para o 1º lugar

    expect(painel.getByRole('button', { name: 'Expandir linha de compra de Caderno do Aluno' })).toHaveAttribute('aria-expanded', 'true');
    expect(painel.getByRole('button', { name: 'Expandir linha de compra de Cartilha extra' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('compras: as opções de ano são sempre 2036 a 2026, do mais novo ao mais antigo, com "Sem ano" no fim', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');

    const menu = await menuDe(user, painel, 'Ano de uso');
    const opcoes = Array.from(menu.querySelectorAll('.ant-select-item-option')).map((o) => o.getAttribute('title'));
    // Antes saíam só os anos que a aba tinha (2026, 2027, 2025). Agora é a faixa inteira, e 2025 não é oferecido.
    expect(opcoes).toEqual([...DE_2026_A_2036].reverse().concat('Sem ano'));
    expect(opcoes).not.toContain('2025');
  });

  test('compras: a compra de 2025 continua na tabela (e em "Todos"), mesmo sem o ano na lista do filtro', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');

    expect(linhas(painel).filter((linha) => linha.includes('Kit do Aluno') && linha.includes('2025'))).toHaveLength(1);
    await escolher(user, painel, 'Ano de uso', '2026');
    expect(linhas(painel)).toHaveLength(1);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));
    expect(linhas(painel)).toHaveLength(4);
  });

  test('compras: sem nenhuma compra sem ano, "Sem ano" não é oferecido', async () => {
    const user = userEvent.setup();
    const comAno = COMPRAS.filter((c) => c.ano_uso !== null);
    subirServidor({ demandas: DEMANDAS_COM_DETALHE, historicos: { 10: municipioCheio({ compras: comAno }) } });
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });
    const painel = await irParaAba(user, 'Compras (3)');

    const menu = await menuDe(user, painel, 'Ano de uso');
    const opcoes = Array.from(menu.querySelectorAll('.ant-select-item-option')).map((o) => o.getAttribute('title'));
    expect(opcoes).toEqual([...DE_2026_A_2036].reverse());
  });

  test('compras: o período usa a data da compra, e os sem data ficam de fora, com aviso', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');

    datas(painel, '2025-08-01', '2025-12-31');

    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Caderno do Aluno');
    expect(aviso(painel, '1 de 4 compras. 2 sem data não entram no período.')).toBeInTheDocument();

    fireEvent.change(painel.getByLabelText('De'), { target: { value: '' } });
    fireEvent.change(painel.getByLabelText('Até'), { target: { value: '' } });
    expect(linhas(painel)).toHaveLength(4);
    expect(aviso(painel, '4 compras')).toBeInTheDocument();
  });

  test('"Limpar filtros" tira todos, de todos os campos, e devolve o foco à busca', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');
    await user.type(painel.getByRole('searchbox', { name: 'Buscar' }), 'kit');
    await escolher(user, painel, 'Ano de uso', '2027');
    datas(painel, '2025-01-01', '2025-12-31');
    expect(screen.getByRole('tab', { name: /^Compras \(\d+ de 4\)$/ })).toBeInTheDocument();

    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    expect(screen.getByRole('tab', { name: 'Compras (4)' })).toBeInTheDocument();
    expect(linhas(painel)).toHaveLength(4);
    expect(painel.getByRole('searchbox', { name: 'Buscar' })).toHaveValue('');
    expect(painel.getByLabelText('De')).toHaveValue('');
    expect(painel.getByLabelText('Até')).toHaveValue('');
    expect(painel.getByRole('combobox', { name: 'Ano de uso' }).closest('.ant-select')!.querySelector('.ant-select-selection-item')).toBeNull();
    expect(painel.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
    expect(painel.getByRole('searchbox', { name: 'Buscar' })).toHaveFocus();
  });

  test('vazio com filtro: texto próprio, 0 na aba, e o botão devolve a lista inteira', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Compras (4)');

    await user.type(painel.getByRole('searchbox', { name: 'Buscar' }), 'xyzxyz');

    expect(painel.getByText('Nenhuma compra com esses filtros.')).toBeInTheDocument();
    expect(painel.queryByText('Este município ainda não tem compras registradas.')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Compras (0 de 4)' })).toBeInTheDocument();
    expect(aviso(painel, '0 de 4 compras')).toBeInTheDocument();

    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));
    expect(linhas(painel)).toHaveLength(4);
  });

  test('demandas: texto (com o número), tipo, situação, categoria e período', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Demandas (3)');
    const busca = painel.getByRole('searchbox', { name: 'Buscar' });

    await user.type(busca, 'duvida');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Demanda nº 6');
    expect(screen.getByRole('tab', { name: 'Demandas (1 de 3)' })).toBeInTheDocument();
    await user.clear(busca);
    await user.type(busca, '7');
    expect(linhas(painel)[0]).toContain('Demanda nº 7');
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Tipo', 'Pedido extra');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Demanda nº 7');
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Situação', 'Concluída');
    expect(linhas(painel)[0]).toContain('Demanda nº 6');
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Categoria', 'Sem categoria');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Demanda nº 7');
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    datas(painel, '2026-11-01', '2026-11-30');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Demanda nº 6');
  });

  test('demandas: o detalhe de sempre continua abrindo na lista filtrada', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Demandas (3)');
    await escolher(user, painel, 'Situação', 'Concluída');

    await user.click(painel.getByRole('button', { name: 'Demanda nº 6' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  test('formações: a situação filtra pelo que a tabela mostra ("—" não vira "Agendada")', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Formações (5)');

    await escolher(user, painel, 'Situação', 'Agendada');
    expect(linhas(painel)).toHaveLength(1); // só a nº 1 de Matemática 2 (20/12): a sem data e a que passou mostram "—"
    expect(linhas(painel)[0]).toContain('20/12/2026');

    await escolher(user, painel, 'Situação', 'Sem situação');
    expect(linhas(painel)).toHaveLength(2);

    await escolher(user, painel, 'Situação', 'Realizada');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('05/04/2026');

    await escolher(user, painel, 'Situação', 'Cancelada');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('01/03/2025');
  });

  test('formações: projeto, ano do plano, modalidade, formador e período', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Formações (5)');

    await escolher(user, painel, 'Modalidade', 'Online');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Não agendada');
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Projeto', 'Novo Lendo 1');
    expect(linhas(painel)).toHaveLength(2);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Formador', 'Sem formador');
    expect(linhas(painel)).toHaveLength(1);
    await escolher(user, painel, 'Formador', 'Formador Teste 2');
    expect(linhas(painel)).toHaveLength(2);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    datas(painel, '2026-01-01', '2026-12-31');
    expect(linhas(painel)).toHaveLength(2); // a sem data fica de fora
    expect(aviso(painel, '2 de 5 formações. 1 sem data não entra no período.')).toBeInTheDocument();
  });

  test('formações: o "Ano do plano" oferece 2036 a 2026 e não 2025; a formação de 2025 segue na tabela', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Formações (5)');

    const menu = await menuDe(user, painel, 'Ano do plano');
    const opcoes = Array.from(menu.querySelectorAll('.ant-select-item-option')).map((o) => o.getAttribute('title'));
    expect(opcoes).toEqual([...DE_2026_A_2036].reverse());
    expect(linhas(painel).filter((linha) => linha.includes('01/03/2025'))).toHaveLength(1);
  });

  test('formações: o resumo por ano acompanha o filtro e volta ao do servidor sem ele', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Formações (5)');
    const porAno = (): string[] =>
      within(painel.getByRole('list', { name: 'Formações por ano' })).getAllByRole('listitem').map((li) => li.textContent ?? '');
    const doServidor = [
      '2027: 1 formação com data marcada',
      '2026: 2 formações com data marcada, 1 marcada como realizada',
      '2025: 1 formação com data marcada',
    ];
    expect(porAno()).toEqual(doServidor);

    await escolher(user, painel, 'Ano do plano', '2027');
    expect(porAno()).toEqual(['2027: 1 formação com data marcada']);

    await escolher(user, painel, 'Ano do plano', '2026');
    await escolher(user, painel, 'Formador', 'Formadora Teste');
    expect(porAno()).toEqual(['2026: 2 formações com data marcada, 1 marcada como realizada']);

    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));
    expect(porAno()).toEqual(doServidor);
  });

  test('eventos: texto, tipo, coordenador e formador', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Eventos (4)');
    const busca = painel.getByRole('searchbox', { name: 'Buscar' });

    await user.type(busca, 'reuniao');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Reunião · Matemática 2');
    await user.clear(busca);
    await user.type(busca, 'formador teste 2'); // acha também o que só está na coluna de formadores
    expect(linhas(painel)).toHaveLength(2);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Tipo de evento', 'Formação');
    expect(linhas(painel)).toHaveLength(2);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Coordenador', 'Coordenador Teste');
    expect(linhas(painel)).toHaveLength(2);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await escolher(user, painel, 'Formador', 'Formadora Teste'); // o evento com dois formadores entra por qualquer um
    expect(linhas(painel)).toHaveLength(2);
    await escolher(user, painel, 'Formador', 'Sem formador');
    expect(linhas(painel)).toHaveLength(1);
    expect(linhas(painel)[0]).toContain('Acompanhamento · Matemática 2');
  });

  test('eventos: o período vale no dia de Fortaleza (01:30 UTC de 11/12 ainda é 10/12)', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Eventos (4)');

    datas(painel, '2026-12-10', '2026-12-10');

    expect(linhas(painel)).toHaveLength(2);
    expect(linhas(painel).join('|')).toContain('10/12/2026 22:30');
    expect(linhas(painel).join('|')).toContain('Reunião · Matemática 2');
    expect(aviso(painel, '2 de 4 eventos')).toBeInTheDocument();

    datas(painel, '2026-12-11', '2026-12-11');
    expect(painel.getByText('Nenhum evento com esses filtros.')).toBeInTheDocument();
  });

  test('linha do tempo: tipo, texto e período', async () => {
    const user = userEvent.setup();
    await abrir();
    const painel = await irParaAba(user, 'Linha do tempo');
    const itens = (): string[] => within(painel.getByRole('list', { name: 'Linha do tempo' })).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(aviso(painel, '5 itens')).toBeInTheDocument();

    await escolher(user, painel, 'Tipo', 'Compra');
    expect(itens()).toHaveLength(2);
    expect(aviso(painel, '2 de 5 itens')).toBeInTheDocument();
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    await user.type(painel.getByRole('searchbox', { name: 'Buscar' }), 'formacao'); // sem acento: a formação e o evento "Formação · …"
    expect(itens()).toHaveLength(2);
    await user.click(painel.getByRole('button', { name: 'Limpar filtros' }));

    datas(painel, '2026-04-01', '');
    expect(itens()).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'Linha do tempo' })).toBeInTheDocument(); // a aba da linha não leva número
  });

  test('o filtro de uma aba fica ao trocar de aba, e as outras abas não mudam', async () => {
    const user = userEvent.setup();
    await abrir();
    const compras = await irParaAba(user, 'Compras (4)');
    await user.type(compras.getByRole('searchbox', { name: 'Buscar' }), 'kit');
    expect(screen.getByRole('tab', { name: 'Compras (2 de 4)' })).toBeInTheDocument();

    const demandas = await irParaAba(user, 'Demandas (3)');
    expect(demandas.getByRole('searchbox', { name: 'Buscar' })).toHaveValue('');
    expect(linhas(demandas)).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'Compras (2 de 4)' })).toBeInTheDocument();

    const volta = await irParaAba(user, 'Compras (2 de 4)');
    expect(volta.getByRole('searchbox', { name: 'Buscar' })).toHaveValue('kit');
    expect(linhas(volta)).toHaveLength(2);
  });

  test('cada aba tem a sua região de busca com nome próprio, e nenhum id se repete', async () => {
    const user = userEvent.setup();
    await abrir();

    for (const [aba, filtros] of [
      ['Linha do tempo', 'Filtros da linha do tempo'],
      ['Demandas (3)', 'Filtros das demandas'],
      ['Compras (4)', 'Filtros das compras'],
      ['Formações (5)', 'Filtros das formações'],
      ['Eventos (4)', 'Filtros dos eventos'],
    ] as const) {
      const painel = await irParaAba(user, aba);
      expect(painel.getByRole('search', { name: filtros })).toBeInTheDocument();
      expect(painel.getByRole('searchbox', { name: 'Buscar' })).toBeInTheDocument();
    }
    const ids = Array.from(document.querySelectorAll('[id]')).map((no) => no.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  test('trocar de município zera os filtros', async () => {
    const user = userEvent.setup();
    const outro = municipioCheio({ municipio: { id: 11, nome: 'Itagi', uf: 'BA', ativo: true } });
    subirServidor({ historicos: { 10: municipioCheio(), 11: outro } });
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });
    const compras = await irParaAba(user, 'Compras (4)');
    await user.type(compras.getByRole('searchbox', { name: 'Buscar' }), 'kit');
    expect(screen.getByRole('tab', { name: 'Compras (2 de 4)' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Ir para o 11' }));
    await screen.findByRole('heading', { name: 'Itagi · BA' });

    expect(screen.getByRole('tab', { name: 'Compras (4)' })).toBeInTheDocument();
    const painel = await irParaAba(user, 'Compras (4)');
    expect(painel.getByRole('searchbox', { name: 'Buscar' })).toHaveValue('');
    expect(linhas(painel)).toHaveLength(4);
  });

  test('aba sem registro não mostra filtros: só o aviso de sempre', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar(11);
    await screen.findByRole('heading', { name: 'Itagi · BA' });

    for (const [aba, texto] of [
      ['Demandas (0)', 'Este município ainda não tem demandas.'],
      ['Compras (0)', 'Este município ainda não tem compras registradas.'],
      ['Formações (0)', 'Este município ainda não tem formações.'],
      ['Eventos (0)', 'Este município ainda não tem eventos aprovados.'],
    ] as const) {
      const painel = await irParaAba(user, aba);
      expect(await painel.findByText(texto)).toBeInTheDocument();
      expect(painel.queryByRole('search')).not.toBeInTheDocument();
    }
    const linha = await irParaAba(user, 'Linha do tempo');
    expect(linha.getByText('Ainda não há nada registrado para este município.')).toBeInTheDocument();
    expect(linha.queryByRole('search')).not.toBeInTheDocument();
  });
});
