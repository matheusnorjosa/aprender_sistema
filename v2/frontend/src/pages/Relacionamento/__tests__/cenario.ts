/**
 * Cenário dos testes das telas do Relacionamento: um servidor MSW em memória que segue o contrato de
 * `/api/relacionamento/` (16/12/2026). Dados de teste, sem pessoa real.
 */
import { http, HttpResponse } from 'msw';

import type {
  CategoriaDemanda,
  DemandaDetalhe,
  HistoricoMunicipio,
  RelatorioMensal,
  ResumoDemandas,
} from '../../../api/relacionamento';
import { apiUrl } from '../../../test/mocks/handlers';
import { server } from '../../../test/mocks/server';

export const URL_DEMANDAS = apiUrl('/relacionamento/demandas/');
export const URL_CATEGORIAS = apiUrl('/relacionamento/categorias/');
export const URL_MUNICIPIOS = apiUrl('/relacionamento/municipios/');

export const MUNICIPIOS = [
  { id: 10, nome: 'Sobral', uf: 'CE' },
  { id: 11, nome: 'Itagi', uf: 'BA' },
];

export const COLECOES = [
  { id: 3, nome: 'Novo Lendo', usa_avaliar: false },
  { id: 4, nome: 'Matemática', usa_avaliar: false },
];

export const CATEGORIAS: readonly CategoriaDemanda[] = [
  { id: 1, nome: 'Material e entrega', ativa: true, total_demandas: 2 },
  { id: 2, nome: 'Formação e agenda', ativa: true, total_demandas: 0 },
  { id: 9, nome: 'Categoria antiga', ativa: false, total_demandas: 1 },
];

export const RESUMO: ResumoDemandas = {
  em_aberto: 7,
  prazo_vencido: 3,
  insatisfacoes_em_aberto: 2,
  concluidas_30_dias: 12,
};

/** O relatório de dezembro de 2026 (mês anterior: novembro), com 10 demandas contra 8. */
export function relatorio(parcial: Partial<RelatorioMensal> = {}): RelatorioMensal {
  return {
    mes: '2026-12',
    mes_anterior: '2026-11',
    total: 10,
    total_mes_anterior: 8,
    por_tipo: {
      SATISFACAO: { total: 4, total_mes_anterior: 4 },
      INSATISFACAO: { total: 3, total_mes_anterior: 1 },
      PEDIDO_EXTRA: { total: 2, total_mes_anterior: 3 },
      DUVIDA: { total: 1, total_mes_anterior: 0 },
    },
    por_categoria: [
      { categoria_id: 1, nome: 'Material e entrega', total: 6, total_mes_anterior: 3 },
      { categoria_id: 2, nome: 'Formação e agenda', total: 3, total_mes_anterior: 3 },
      { categoria_id: null, nome: 'Sem categoria', total: 1, total_mes_anterior: 0 },
      // Sem demanda no mês, mas teve no anterior: o servidor a manda com total 0.
      { categoria_id: 9, nome: 'Categoria antiga', total: 0, total_mes_anterior: 2 },
    ],
    por_colecao: [{ colecao_id: 3, nome: 'Novo Lendo', total: 7, insatisfacoes: 2 }],
    por_municipio: [
      { municipio_id: 10, rotulo: 'Sobral · CE', total: 5, insatisfacoes: 2 },
      { municipio_id: 11, rotulo: 'Itagi · BA', total: 2, insatisfacoes: 1 },
    ],
    por_area: [
      { area: 'LOGISTICA', total: 6 },
      { area: 'PEDAGOGICO', total: 5 },
    ],
    ...parcial,
  };
}

export const RELATORIO_VAZIO: RelatorioMensal = {
  mes: '2026-10',
  mes_anterior: '2026-09',
  total: 0,
  total_mes_anterior: 0,
  por_tipo: {
    SATISFACAO: { total: 0, total_mes_anterior: 0 },
    INSATISFACAO: { total: 0, total_mes_anterior: 0 },
    PEDIDO_EXTRA: { total: 0, total_mes_anterior: 0 },
    DUVIDA: { total: 0, total_mes_anterior: 0 },
  },
  por_categoria: [],
  por_colecao: [],
  por_municipio: [],
  por_area: [],
};

/** O histórico de Sobral · CE (id 10): uma demanda, duas compras (2026 e sem ano), duas formações, dois eventos. */
export function historico(parcial: Partial<HistoricoMunicipio> = {}): HistoricoMunicipio {
  const { encaminhamentos: _linha, ...demandaDaLista } = demanda();
  return {
    municipio: { id: 10, nome: 'Sobral', uf: 'CE', ativo: true },
    demandas: [demandaDaLista],
    compras: [
      {
        ano_uso: 2026,
        data_compra: '2026-03-10',
        colecao: 'Novo Lendo',
        projeto: 'Novo Lendo 1',
        produto: 'Kit do Professor',
        tipo_compra: 'Primeira compra',
        tipo: 'Professor',
        quantidade: 3,
        valor_unitario: '1234.50',
        valor_total: '3703.50',
      },
      {
        ano_uso: null,
        data_compra: null,
        colecao: null,
        projeto: 'Matemática 2',
        produto: 'Caderno do aluno',
        tipo_compra: null,
        tipo: 'Aluno',
        quantidade: 3,
        valor_unitario: '0.10',
        valor_total: '0.30',
      },
    ],
    compras_por_ano: [
      { ano: 2026, itens: 1, quantidade: 3, valor_total: '3703.50' },
      { ano: null, itens: 1, quantidade: 3, valor_total: '0.30' },
    ],
    formacoes: [
      {
        ano: 2026,
        projeto: 'Novo Lendo 1',
        numero_formacao: 1,
        data_formacao: '2026-04-05',
        status: 'realizada',
        realizada: true,
        modalidade: 'presencial',
        carga_horaria: '4.50',
        formador_nome: 'Formadora Teste',
      },
      {
        ano: 2026,
        projeto: 'Novo Lendo 1',
        numero_formacao: 2,
        data_formacao: null,
        status: 'agendada',
        realizada: false,
        modalidade: 'online',
        carga_horaria: '4.00',
        formador_nome: '',
      },
    ],
    formacoes_por_ano: [{ ano: 2026, previstas: 1, realizadas: 1 }],
    eventos: [
      {
        id: 31,
        inicio: '2026-12-20T09:00:00-03:00',
        fim: '2026-12-20T12:00:00-03:00',
        titulo: 'Formação · Novo Lendo 1',
        tipo_evento: 'Formação',
        projetos: 'Novo Lendo 1',
        coordenador: 'Coordenadora Teste',
        formadores: ['Formadora Teste'],
        historico_marcado: false,
      },
      {
        id: 30,
        inicio: '2026-12-10T09:00:00-03:00',
        fim: '2026-12-10T12:00:00-03:00',
        titulo: 'Acompanhamento · Matemática 2',
        tipo_evento: 'Acompanhamento',
        projetos: 'Matemática 2',
        coordenador: 'Coordenador Teste',
        formadores: [],
        historico_marcado: true,
      },
    ],
    linha_do_tempo: [
      { data: '2026-12-20', tipo: 'evento', titulo: 'Formação · Novo Lendo 1' },
      { data: '2026-12-10', tipo: 'demanda', titulo: 'Demanda nº 5: Insatisfação, Material e entrega' },
      { data: '2026-04-05', tipo: 'formacao', titulo: 'Formação 1 · Novo Lendo 1 · Realizada' },
      { data: '2026-03-10', tipo: 'compra', titulo: 'Compra de Kit do Professor' },
    ],
    ...parcial,
  };
}

export const HISTORICO_VAZIO: HistoricoMunicipio = {
  municipio: { id: 11, nome: 'Itagi', uf: 'BA', ativo: false },
  demandas: [],
  compras: [],
  compras_por_ano: [],
  formacoes: [],
  formacoes_por_ano: [],
  eventos: [],
  linha_do_tempo: [],
};

export function demanda(parcial: Partial<DemandaDetalhe> = {}): DemandaDetalhe {
  return {
    id: 5,
    municipio: 10,
    municipio_rotulo: 'Sobral · CE',
    colecao: 3,
    colecao_nome: 'Novo Lendo',
    data_contato: '2026-12-10',
    canal: 'TELEFONE',
    tipo: 'INSATISFACAO',
    categoria: 1,
    categoria_nome: 'Material e entrega',
    descricao: 'Kit do professor chegou incompleto',
    prazo: '2026-12-20',
    areas: ['LOGISTICA'],
    situacao: 'ABERTA',
    contato_cargo: 'Secretária de Educação',
    contato_nome: 'Pessoa de Teste',
    observacao_interna: 'Ligar de manhã',
    origem: 'RELACIONAMENTO',
    registrada_por: 'Ator Teste',
    encaminhamentos: [
      { id: 1, texto: 'Demanda registrada por Ator Teste (Telefone).', autor: 'Ator Teste', criado_em: '2026-12-10T13:00:00Z' },
    ],
    ...parcial,
  };
}

export interface Pedido {
  metodo: string;
  url: URL;
  corpo: unknown;
}

export interface Servidor {
  pedidos: Pedido[];
  demandas: DemandaDetalhe[];
  categorias: CategoriaDemanda[];
  /** O relatório de cada mês (AAAA-MM); o mês que não está aqui vem vazio. */
  relatorios: Record<string, RelatorioMensal>;
  /** O histórico de cada município (id); o que não está aqui dá 404. */
  historicos: Record<number, HistoricoMunicipio>;
  /** Pedidos de um método num caminho (fim do pathname). */
  feitos(metodo: string, caminho: RegExp): Pedido[];
}

/** Sobe os handlers do módulo. Os testes trocam o que precisarem com `server.use`. */
export function subirServidor({
  demandas = [demanda()],
  categorias = CATEGORIAS.map((c) => ({ ...c })),
  relatorios = { '2026-12': relatorio() },
  historicos = { 10: historico(), 11: HISTORICO_VAZIO },
}: {
  demandas?: DemandaDetalhe[];
  categorias?: CategoriaDemanda[];
  relatorios?: Record<string, RelatorioMensal>;
  historicos?: Record<number, HistoricoMunicipio>;
} = {}): Servidor {
  const estado: Servidor = {
    pedidos: [],
    demandas,
    categorias,
    relatorios,
    historicos,
    feitos: (metodo, caminho) => estado.pedidos.filter((p) => p.metodo === metodo && caminho.test(p.url.pathname)),
  };
  const anotar = async (request: Request): Promise<unknown> => {
    const corpo: unknown = request.method === 'GET' ? null : await request.json();
    estado.pedidos.push({ metodo: request.method, url: new URL(request.url), corpo });
    return corpo;
  };
  const achar = (id: unknown): DemandaDetalhe => estado.demandas.find((d) => d.id === Number(id)) as DemandaDetalhe;

  server.use(
    http.get(`${URL_DEMANDAS}resumo/`, async ({ request }) => {
      await anotar(request);
      return HttpResponse.json(RESUMO);
    }),
    // Antes de `:id/`, senão "relatorio" casaria como o número de uma demanda.
    http.get(`${URL_DEMANDAS}relatorio/`, async ({ request }) => {
      await anotar(request);
      const mes = new URL(request.url).searchParams.get('mes') ?? '';
      return HttpResponse.json(estado.relatorios[mes] ?? { ...RELATORIO_VAZIO, mes });
    }),
    http.get(URL_DEMANDAS, async ({ request }) => {
      await anotar(request);
      const situacao = new URL(request.url).searchParams.get('situacao');
      const lista = estado.demandas.filter((d) => !situacao || d.situacao === situacao);
      const results = lista.map(({ encaminhamentos: _linha, ...resto }) => resto);
      return HttpResponse.json({ count: lista.length, next: null, previous: null, results });
    }),
    http.get(`${URL_MUNICIPIOS}:id/`, async ({ request, params }) => {
      await anotar(request);
      const historico = estado.historicos[Number(params['id'])];
      return historico
        ? HttpResponse.json(historico)
        : HttpResponse.json({ detail: 'Recurso não encontrado.' }, { status: 404 });
    }),
    http.get(`${URL_DEMANDAS}:id/`, async ({ request, params }) => {
      await anotar(request);
      return HttpResponse.json(achar(params['id']));
    }),
    http.post(URL_DEMANDAS, async ({ request }) => {
      await anotar(request);
      return HttpResponse.json(demanda({ id: 99 }), { status: 201 });
    }),
    http.patch(`${URL_DEMANDAS}:id/`, async ({ request, params }) => {
      const corpo = await anotar(request);
      const alvo = Object.assign(achar(params['id']), corpo as Partial<DemandaDetalhe>);
      // Como o servidor, o rótulo acompanha o município.
      const municipio = MUNICIPIOS.find((m) => m.id === alvo.municipio);
      if (municipio) alvo.municipio_rotulo = `${municipio.nome} · ${municipio.uf}`;
      return HttpResponse.json(alvo);
    }),
    http.post(`${URL_DEMANDAS}:id/encaminhamentos/`, async ({ request, params }) => {
      const { texto } = (await anotar(request)) as { texto: string };
      const alvo = achar(params['id']);
      const novo = { id: alvo.encaminhamentos.length + 1, texto, autor: 'Ator Teste', criado_em: '2026-12-15T12:00:00Z' };
      alvo.encaminhamentos = [...alvo.encaminhamentos, novo];
      return HttpResponse.json(novo, { status: 201 });
    }),
    http.get(URL_CATEGORIAS, async ({ request }) => {
      await anotar(request);
      return HttpResponse.json({ count: estado.categorias.length, next: null, previous: null, results: estado.categorias });
    }),
    http.post(URL_CATEGORIAS, async ({ request }) => {
      const { nome, ativa } = (await anotar(request)) as { nome: string; ativa: boolean };
      const nova = { id: 50, nome, ativa };
      estado.categorias = [...estado.categorias, { ...nova, total_demandas: 0 }];
      return HttpResponse.json(nova, { status: 201 });
    }),
    http.patch(`${URL_CATEGORIAS}:id/`, async ({ request, params }) => {
      const corpo = (await anotar(request)) as Partial<CategoriaDemanda>;
      estado.categorias = estado.categorias.map((c) => (c.id === Number(params['id']) ? { ...c, ...corpo } : c));
      const { total_demandas: _total, ...salva } = estado.categorias.find((c) => c.id === Number(params['id']))!;
      return HttpResponse.json(salva);
    }),
    http.get(apiUrl('/options/municipios/'), () => HttpResponse.json(MUNICIPIOS)),
    http.get(apiUrl('/projetos-gerais/'), () => HttpResponse.json(COLECOES)),
  );
  return estado;
}
