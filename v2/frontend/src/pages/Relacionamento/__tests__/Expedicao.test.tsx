/**
 * Expedição Aprender: lista, nova visita, página da visita (etapas, resultado, visitantes, relatório, suspensão) e
 * boletim. API simulada (MSW), no contrato de `/api/relacionamento/expedicoes/`. Dados de teste, sem pessoa real.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os diálogos e avisos estáticos do AntD não aparecem
import { Route, RouterProvider, Routes, createMemoryRouter } from 'react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal, message } from 'antd';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { BoletimDasVisitas, Visita, VisitaDetalhe } from '../../../api/relacionamento';
import { ComAcesso } from '../../../test/comAcesso';
import { apiUrl } from '../../../test/mocks/handlers';
import { server } from '../../../test/mocks/server';
import BoletimPage from '../BoletimPage';
import ExpedicoesPage from '../ExpedicoesPage';
import MunicipioPage from '../MunicipioPage';
import NovaVisitaPage from '../NovaVisitaPage';
import VisitaPage from '../VisitaPage';
import { subirServidor } from './cenario';

const URL = apiUrl('/relacionamento/expedicoes/');
const ESCREVE = ['access_demandas_municipio', 'manage_demandas_municipio'];
const SO_LE = ['access_demandas_municipio'];

const TITULOS = [
  'Parceiro informa os municípios',
  'Conferência da área',
  'Diretoria autoriza a visita',
  'Parceiro envia os dados dos visitantes',
  'Hospedagem e transporte',
  'Programação montada',
  'Data combinada',
  'Equipes ajustam a programação',
  'Divulgação e execução da visita',
  'Relatório da visita',
];

/** `feitas`: quantas etapas, da 1ª em diante, estão concluídas. */
function visita(parcial: Partial<VisitaDetalhe> = {}, feitas = 2): VisitaDetalhe {
  return {
    id: 5,
    parceiro: 'Distribuidora Exemplo',
    data: '2026-12-10',
    situacao: feitas >= 10 ? 'CONCLUIDA' : feitas === 9 ? 'REALIZADA' : 'EM_PREPARACAO',
    etapa_atual: feitas >= 10 ? null : feitas + 1,
    municipios: [
      { municipio: 10, rotulo: 'Sobral · CE', resultado: '', resultado_em: null },
      { municipio: 11, rotulo: 'Itagi · BA', resultado: '', resultado_em: null },
    ],
    total_visitantes: 1,
    colecoes: [{ id: 3, nome: 'Novo Lendo' }],
    visitantes: [{ nome: 'Visitante Um', cargo: 'Secretária de Educação', funcao: '', municipio: 10, transporte: 'AEREO' }],
    etapas: TITULOS.map((titulo, i) => ({
      numero: i + 1,
      titulo,
      responsavel: 'Relacionamento',
      concluida_em: i < feitas ? '2026-12-01' : null,
    })),
    relatorio: '',
    registrada_por: 'Pessoa do Relacionamento',
    created_at: '2026-12-01T12:00:00Z',
    ...parcial,
  };
}

const BOLETIM: BoletimDasVisitas = {
  ano: 2026,
  total: {
    visitas: 1,
    municipios: 4,
    fechados: 1,
    fechados_depois: 0,
    em_negociacao: 2,
    nao_fecharam: 0,
    sem_resultado: 1,
    conversao: 25,
  },
  visitas: [
    {
      id: 5,
      parceiro: 'Distribuidora Exemplo',
      data: '2026-12-10',
      apuracao_ate: '2027-12-10',
      municipios: 4,
      fechados: 1,
      fechados_depois: 0,
      em_negociacao: 2,
      nao_fecharam: 0,
      sem_resultado: 1,
      conversao: 25,
    },
  ],
};

interface Pedido {
  rota: string;
  corpo: unknown;
}

/** Guarda os pedidos de escrita e responde com `resposta`. */
function subir(atual: VisitaDetalhe, resposta: VisitaDetalhe = atual, lista: Visita[] = [atual]): Pedido[] {
  subirServidor(); // municípios e coleções das opções
  const pedidos: Pedido[] = [];
  const gravar = (rota: string) =>
    async ({ request }: { request: Request }) => {
      pedidos.push({ rota, corpo: await request.json() });
      return HttpResponse.json(resposta, { status: rota === 'criar' ? 201 : 200 });
    };
  server.use(
    http.get(URL, () => HttpResponse.json(lista)),
    http.get(`${URL}parceiros/`, () => HttpResponse.json(['Distribuidora Exemplo'])),
    http.get(`${URL}boletim/`, () => HttpResponse.json(BOLETIM)),
    http.get(`${URL}:id/`, () => HttpResponse.json(atual)),
    http.post(URL, gravar('criar')),
    http.patch(`${URL}:id/`, gravar('corrigir')),
    http.post(`${URL}:id/etapa/`, gravar('etapa')),
    http.post(`${URL}:id/resultado/`, gravar('resultado')),
  );
  return pedidos;
}

function abrir(rota: string, policies: string[] = ESCREVE): void {
  // Data router, como o App monta: o aviso de saída (`useBlocker`) só funciona nele.
  const telas = (
    <ComAcesso policies={policies}>
      <Routes>
        <Route path="/relacionamento/expedicoes" element={<ExpedicoesPage />} />
        <Route path="/relacionamento/expedicoes/nova" element={<NovaVisitaPage />} />
        <Route path="/relacionamento/expedicoes/boletim" element={<BoletimPage />} />
        <Route path="/relacionamento/expedicoes/:id" element={<VisitaPage />} />
        <Route path="/relacionamento/municipios/:id" element={<MunicipioPage />} />
      </Routes>
    </ComAcesso>
  );
  render(<RouterProvider router={createMemoryRouter([{ path: '*', element: telas }], { initialEntries: [rota] })} />);
}

const VISITA = '/relacionamento/expedicoes/5';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-21T15:00:00Z'));
});

afterEach(() => {
  Modal.destroyAll();
  message.destroy();
  vi.useRealTimers();
});

describe('ExpedicoesPage', () => {
  test('mostra a visita, os indicadores e o botão de nova visita para quem escreve', async () => {
    const realizada = visita({ id: 6, parceiro: 'Outro Parceiro', data: null }, 9);
    subir(visita(), undefined, [visita(), realizada]);
    abrir('/relacionamento/expedicoes');

    expect(await screen.findByRole('link', { name: 'Distribuidora Exemplo' })).toHaveAttribute('href', VISITA);
    const indicadores = within(screen.getByRole('list', { name: 'Indicadores' })).getAllByRole('listitem');
    // Sem resultado: só os dois municípios da visita que já aconteceu.
    expect(indicadores.map((i) => i.textContent)).toEqual([
      'Em preparação1visitas por acontecer',
      'Falta o relatório1visitas que já aconteceram',
      'Sem resultado2municípios que já visitaram',
      'Fechados0municípios com contrato',
    ]);
    expect(screen.getByRole('link', { name: 'Nova visita' })).toHaveAttribute('href', '/relacionamento/expedicoes/nova');
  });

  test('a busca acha pelo município, sem acento, e diz quando não há nada', async () => {
    const user = userEvent.setup();
    subir(visita(), undefined, [visita(), visita({ id: 6, parceiro: 'Outro Parceiro', municipios: [] })]);
    abrir('/relacionamento/expedicoes');
    await screen.findByRole('link', { name: 'Outro Parceiro' });

    const busca = screen.getByRole('searchbox', { name: 'Buscar' });
    await user.type(busca, 'sobral');
    expect(screen.getByRole('link', { name: 'Distribuidora Exemplo' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Outro Parceiro' })).not.toBeInTheDocument();

    await user.type(busca, 'xyz');
    expect(screen.getByText('Nenhuma visita com esses filtros.')).toBeInTheDocument();
  });

  test('a adiada mostra a data antiga só como lembrança; sem data, "A combinar"', async () => {
    subir(visita(), undefined, [
      visita({ situacao: 'ADIADA' }),
      visita({ id: 6, parceiro: 'Outro Parceiro', data: null }),
      visita({ id: 7, parceiro: 'Terceiro Parceiro' }),
    ]);
    abrir('/relacionamento/expedicoes');
    const linhaDe = async (nome: string): Promise<HTMLElement> => (await screen.findByRole('link', { name: nome })).closest('tr')!;
    expect(await linhaDe('Distribuidora Exemplo')).toHaveTextContent('ombinar (era 10/12/2026)');
    expect(await linhaDe('Outro Parceiro')).toHaveTextContent('ombinar');
    expect(await linhaDe('Terceiro Parceiro')).not.toHaveTextContent('ombinar');
  });

  test('quem só lê não vê Nova visita', async () => {
    subir(visita());
    abrir('/relacionamento/expedicoes', SO_LE);
    await screen.findByRole('link', { name: 'Distribuidora Exemplo' });
    expect(screen.queryByRole('link', { name: 'Nova visita' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Boletim de eficiência' })).toBeInTheDocument();
  });
});

describe('NovaVisitaPage', () => {
  test('sem data, registra "a combinar" e abre a visita com o aviso', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita());
    abrir('/relacionamento/expedicoes/nova');
    expect(screen.getByRole('link', { name: 'Voltar às visitas' })).toHaveAttribute('href', '/relacionamento/expedicoes');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Municípios que vão participar' })).toBeEnabled());

    await user.type(screen.getByRole('combobox', { name: 'Parceiro' }), ' Parceiro Novo ');
    await user.click(screen.getByRole('combobox', { name: 'Municípios que vão participar' }));
    await user.click(await screen.findByTitle('Sobral · CE'));
    await user.click(screen.getByRole('button', { name: 'Registrar visita' }));

    expect(await screen.findByText(/^Visita registrada\./)).toBeInTheDocument();
    expect(pedidos).toEqual([
      { rota: 'criar', corpo: { parceiro: 'Parceiro Novo', data: null, municipios: [10], colecoes: [] } },
    ]);
  });

  test('vazia, mostra o que falta e não grava', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita());
    abrir('/relacionamento/expedicoes/nova');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Municípios que vão participar' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Registrar visita' }));
    expect(await screen.findByText('Informe o parceiro.')).toBeInTheDocument();
    expect(await screen.findByText('Escolha ao menos um município.')).toBeInTheDocument();
    expect(pedidos).toEqual([]);
  });
});

describe('VisitaPage', () => {
  test('conclui a etapa atual com o dia de hoje e mostra o que o servidor devolveu', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita(), visita({}, 3));
    abrir(VISITA);
    expect(await screen.findByRole('heading', { name: 'Etapas (2 de 10)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Concluir a etapa 3/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Concluir a etapa 3' });
    await user.click(within(dialogo).getByRole('button', { name: 'Concluir etapa' }));

    expect(await screen.findByRole('heading', { name: 'Etapas (3 de 10)' })).toBeInTheDocument();
    expect(pedidos).toEqual([{ rota: 'etapa', corpo: { numero: 3, concluida_em: '2026-12-21' } }]);
  });

  test('a etapa 9 sugere o dia da visita', async () => {
    const user = userEvent.setup();
    subir(visita({}, 8));
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: /^Concluir a etapa 9/ }));
    expect(await screen.findByLabelText('Dia em que foi concluída')).toHaveValue('10/12/2026');
  });

  test('a recusa do servidor aparece no diálogo, que continua aberto', async () => {
    const user = userEvent.setup();
    subir(visita());
    server.use(
      http.post(`${URL}:id/etapa/`, () =>
        HttpResponse.json(
          { detail: 'Erro de validação.', errors: { numero: ['Conclua a etapa da visita antes do relatório.'] } },
          { status: 400 },
        ),
      ),
    );
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: /^Concluir a etapa 10/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Concluir a etapa 10' });
    await user.click(within(dialogo).getByRole('button', { name: 'Concluir etapa' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Conclua a etapa da visita antes do relatório.');
  });

  test('reabrir manda a etapa sem data', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita(), visita({}, 1));
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: /^Reabrir a etapa 2/ }));
    expect(await screen.findByRole('heading', { name: 'Etapas (1 de 10)' })).toBeInTheDocument();
    expect(pedidos).toEqual([{ rota: 'etapa', corpo: { numero: 2, concluida_em: null } }]);
  });

  test('antes da visita não há como marcar resultado', async () => {
    subir(visita());
    abrir(VISITA);
    expect(await screen.findByText(/^O resultado de cada município entra depois/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /o resultado de Sobral/ })).not.toBeInTheDocument();
  });

  test('depois da visita, marca o resultado do município', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita({}, 9));
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: 'Marcar o resultado de Sobral · CE' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Resultado: Sobral · CE' });
    // O dia do contrato só aparece no "Fechado".
    expect(within(dialogo).queryByLabelText('Dia em que o contrato foi fechado')).not.toBeInTheDocument();
    await user.click(within(dialogo).getByRole('radio', { name: 'Fechado' }));
    expect(within(dialogo).getByLabelText('Dia em que o contrato foi fechado')).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('radio', { name: 'Em negociação' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Salvar resultado' }));
    await waitFor(() =>
      expect(pedidos).toEqual([{ rota: 'resultado', corpo: { municipio: 10, resultado: 'EM_NEGOCIACAO', resultado_em: null } }]),
    );
  });

  test('incluir visitante manda a lista inteira', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita());
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: 'Incluir visitante' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Novo visitante' });
    await user.type(within(dialogo).getByLabelText('Nome'), 'Visitante Dois');
    await user.type(within(dialogo).getByLabelText('Cargo'), 'Diretor');
    await user.click(within(dialogo).getByRole('combobox', { name: 'Município' }));
    await user.click(await screen.findByTitle('Itagi · BA'));
    await user.click(within(dialogo).getByRole('button', { name: 'Salvar visitante' }));
    await waitFor(() => expect(pedidos).toHaveLength(1));
    expect(pedidos[0]).toEqual({
      rota: 'corrigir',
      corpo: {
        visitantes: [
          { nome: 'Visitante Um', cargo: 'Secretária de Educação', funcao: '', municipio: 10, transporte: 'AEREO' },
          { nome: 'Visitante Dois', cargo: 'Diretor', funcao: '', municipio: 11, transporte: '' },
        ],
      },
    });
  });

  test('com os nomes já apagados, os visitantes não mudam mais', async () => {
    const [v] = visita().visitantes;
    subir(visita({ visitantes: [{ ...v!, nome: '' }] }, 10));
    abrir(VISITA);
    expect(await screen.findByText('Nome apagado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Incluir visitante' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Tirar da visita/ })).not.toBeInTheDocument();
  });

  test('salva o relatório sem espaços nas pontas', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita({}, 9), visita({ relatorio: 'Boa visita.' }, 9));
    abrir(VISITA);
    const campo = await screen.findByRole('textbox', { name: 'Relatório da visita' });
    expect(screen.getByRole('button', { name: 'Salvar relatório' })).toBeDisabled();
    await user.type(campo, ' Boa visita. ');
    await user.click(screen.getByRole('button', { name: 'Salvar relatório' }));
    await waitFor(() => expect(campo).toHaveValue('Boa visita.'));
    expect(pedidos).toEqual([{ rota: 'corrigir', corpo: { relatorio: 'Boa visita.' } }]);
  });

  test('"Corrigir dados" não apaga o relatório ainda não salvo', async () => {
    const user = userEvent.setup();
    subir(visita({}, 9));
    abrir(VISITA);
    await user.type(await screen.findByRole('textbox', { name: 'Relatório da visita' }), 'Texto novo');
    await user.click(screen.getByRole('button', { name: 'Corrigir dados' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('textbox', { name: 'Relatório da visita' })).toHaveValue('Texto novo');
  });

  test('sair com texto não salvo pergunta antes, no relatório e na correção', async () => {
    const user = userEvent.setup();
    subir(visita({}, 9));
    abrir(VISITA);
    await user.type(await screen.findByRole('textbox', { name: 'Relatório da visita' }), 'Texto novo');
    await user.click(screen.getByRole('link', { name: 'Voltar às visitas' }));
    let aviso = await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
    await waitFor(() => expect(within(aviso).getByRole('button', { name: 'Continuar preenchendo' })).toHaveFocus());
    await user.click(within(aviso).getByRole('button', { name: 'Continuar preenchendo' }));
    expect(screen.getByRole('textbox', { name: 'Relatório da visita', hidden: true })).toHaveValue('Texto novo');

    // Na correção sem nada mexido, o relatório por salvar ainda segura a saída.
    await user.click(screen.getByRole('button', { name: 'Corrigir dados', hidden: true }));
    await user.click(screen.getByRole('link', { name: 'Voltar às visitas', hidden: true }));
    aviso = await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
    await user.click(within(aviso).getByRole('button', { name: 'Sair e descartar' }));
    expect(await screen.findByRole('heading', { name: 'Expedição Aprender' })).toBeInTheDocument();
  });

  test('o relatório que termina de gravar com a pergunta aberta libera a saída', async () => {
    const user = userEvent.setup();
    subir(visita({}, 9));
    let responder: () => void = () => undefined;
    const espera = new Promise<void>((resolve) => {
      responder = resolve;
    });
    server.use(
      http.patch(`${URL}:id/`, async () => {
        await espera;
        return HttpResponse.json(visita({ relatorio: 'Texto novo' }, 9));
      }),
    );
    abrir(VISITA);
    await user.type(await screen.findByRole('textbox', { name: 'Relatório da visita' }), 'Texto novo');
    await user.click(screen.getByRole('button', { name: 'Salvar relatório' }));
    await user.click(screen.getByRole('link', { name: 'Voltar às visitas' }));
    await screen.findByRole('dialog', { name: 'Sair sem salvar?' });

    responder();
    expect(await screen.findByRole('heading', { name: 'Expedição Aprender' })).toBeInTheDocument();
  });

  test('sem texto por salvar, o Voltar sai sem perguntar', async () => {
    const user = userEvent.setup();
    subir(visita());
    abrir(VISITA);
    await screen.findByRole('textbox', { name: 'Relatório da visita' });
    await user.click(screen.getByRole('link', { name: 'Voltar às visitas' }));
    expect(await screen.findByRole('heading', { name: 'Expedição Aprender' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('a visita adiada diz que a data é a combinar; o título da página é o de nível 1', async () => {
    subir(visita({ situacao: 'ADIADA' }));
    abrir(VISITA);
    expect(await screen.findByText('Data da visita: a combinar (era 10/12/2026)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Visita com Distribuidora Exemplo');
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4);
  });

  test('o município aberto pela visita volta para a visita', async () => {
    const user = userEvent.setup();
    subir(visita());
    abrir(VISITA);
    await user.click(await screen.findByRole('link', { name: 'Sobral · CE' }));
    expect(await screen.findByRole('link', { name: 'Voltar à visita' })).toHaveAttribute('href', VISITA);
  });

  test('cancelar pede confirmação; cancelada, as etapas ficam sem botão e dá para retomar', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita(), visita({ situacao: 'CANCELADA' }));
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: 'Cancelar visita' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cancelar a visita?' });
    expect(pedidos).toEqual([]);
    await user.click(within(dialogo).getByRole('button', { name: 'Cancelar visita' }));
    expect(await screen.findByRole('button', { name: 'Retomar visita' })).toBeInTheDocument();
    expect(pedidos).toEqual([{ rota: 'corrigir', corpo: { suspensao: 'CANCELADA' } }]);
    expect(screen.queryByRole('button', { name: /^Concluir a etapa/ })).not.toBeInTheDocument();
  });

  test('visita que já aconteceu não se adia nem se cancela', async () => {
    subir(visita({}, 9));
    abrir(VISITA);
    await screen.findByRole('button', { name: 'Corrigir dados' });
    expect(screen.queryByRole('button', { name: 'Adiar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar visita' })).not.toBeInTheDocument();
  });

  test('corrigir abre o formulário preenchido e grava', async () => {
    const user = userEvent.setup();
    const pedidos = subir(visita(), visita({ parceiro: 'Distribuidora Exemplo 2' }));
    abrir(VISITA);
    await user.click(await screen.findByRole('button', { name: 'Corrigir dados' }));
    await user.type(screen.getByRole('combobox', { name: 'Parceiro' }), ' 2');
    await user.click(screen.getByRole('button', { name: 'Salvar correção' }));
    expect(await screen.findByRole('heading', { name: 'Visita com Distribuidora Exemplo 2' })).toHaveFocus();
    expect(pedidos).toEqual([
      {
        rota: 'corrigir',
        corpo: { parceiro: 'Distribuidora Exemplo 2', data: '2026-12-10', municipios: [10, 11], colecoes: [3] },
      },
    ]);
  });

  test('quem só lê vê tudo sem botão de mudar, e sem o nome dos visitantes', async () => {
    const { nome: _nome, ...semNome } = visita().visitantes[0]!;
    subir(visita({ visitantes: [semNome], relatorio: 'Texto do relatório.' }, 9));
    abrir(VISITA, SO_LE);
    expect(await screen.findByText('Texto do relatório.')).toBeInTheDocument();
    expect(screen.getByText('Secretária de Educação')).toBeInTheDocument();
    expect(screen.queryByText('Nome apagado')).not.toBeInTheDocument();
    for (const nome of [/^Concluir/, /^Reabrir/, /resultado/, /visitante/, /^Corrigir/, /^Adiar/, /^Cancelar/, /relatório/])
      expect(screen.queryByRole('button', { name: nome })).not.toBeInTheDocument();
  });
});

describe('BoletimPage', () => {
  test('mostra a conversão e a linha de cada visita, e imprime', async () => {
    const user = userEvent.setup();
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    subir(visita());
    abrir('/relacionamento/expedicoes/boletim');
    expect(await screen.findByRole('heading', { name: 'Visitas de 2026' })).toBeInTheDocument();
    const indicadores = within(screen.getByRole('list', { name: 'Indicadores do ano' })).getAllByRole('listitem');
    expect(indicadores[3]).toHaveTextContent('Conversão25%');
    expect(screen.getByRole('row', { name: /Distribuidora Exemplo.*conta até 10\/12\/2027.* 4 1 25%$/ })).toBeInTheDocument();
    // No celular os números vão para baixo do nome, e as colunas deles somem.
    expect(screen.getByText('4 municípios · 1 fechado · conversão 25%')).toHaveClass('sm:hidden');
    expect(screen.getByRole('columnheader', { name: 'Conversão' })).toHaveClass('max-sm:hidden');
    await user.click(screen.getByRole('button', { name: /Imprimir/ }));
    expect(imprimir).toHaveBeenCalledOnce();
    imprimir.mockRestore();
  });

  test('ano sem visita diz isso, sem tabela', async () => {
    subir(visita());
    server.use(
      http.get(`${URL}boletim/`, () =>
        HttpResponse.json({ ...BOLETIM, total: { ...BOLETIM.total, visitas: 0, municipios: 0, conversao: null }, visitas: [] }),
      ),
    );
    abrir('/relacionamento/expedicoes/boletim');
    expect(await screen.findByText('Nenhuma visita aconteceu em 2026.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
