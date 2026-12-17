/**
 * Cenário dos testes das telas do Relacionamento: um servidor MSW em memória que segue o contrato de
 * `/api/relacionamento/` (16/12/2026). Dados de teste, sem pessoa real.
 */
import { http, HttpResponse } from 'msw';

import type { CategoriaDemanda, DemandaDetalhe, ResumoDemandas } from '../../../api/relacionamento';
import { apiUrl } from '../../../test/mocks/handlers';
import { server } from '../../../test/mocks/server';

export const URL_DEMANDAS = apiUrl('/relacionamento/demandas/');
export const URL_CATEGORIAS = apiUrl('/relacionamento/categorias/');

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
  /** Pedidos de um método num caminho (fim do pathname). */
  feitos(metodo: string, caminho: RegExp): Pedido[];
}

/** Sobe os handlers do módulo. Os testes trocam o que precisarem com `server.use`. */
export function subirServidor({
  demandas = [demanda()],
  categorias = CATEGORIAS.map((c) => ({ ...c })),
}: { demandas?: DemandaDetalhe[]; categorias?: CategoriaDemanda[] } = {}): Servidor {
  const estado: Servidor = {
    pedidos: [],
    demandas,
    categorias,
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
    http.get(URL_DEMANDAS, async ({ request }) => {
      await anotar(request);
      const situacao = new URL(request.url).searchParams.get('situacao');
      const lista = estado.demandas.filter((d) => !situacao || d.situacao === situacao);
      const results = lista.map(({ encaminhamentos: _linha, ...resto }) => resto);
      return HttpResponse.json({ count: lista.length, next: null, previous: null, results });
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
