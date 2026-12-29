/**
 * Filtros das abas do histórico do município: a parte pura (texto sem acento, campos, período, combinação).
 * Dados de teste, sem pessoa real.
 */
import { describe, expect, test } from 'vitest';

import {
  SEM_FILTROS,
  filtrar,
  haFiltro,
  opcoesDoCampo,
  rotuloDaAba,
  textoDaContagem,
  type DescricaoDaAba,
  type FiltroDaAba,
  type Filtros,
} from '../filtrosDoMunicipio';

interface Linha {
  nome: string;
  cor: string;
  etiquetas: string[];
  dia: string | null;
}

const LINHAS: Linha[] = [
  { nome: 'José da Ação', cor: 'Azul', etiquetas: ['norte'], dia: '2026-03-10' },
  { nome: 'Caderno do aluno', cor: 'Verde', etiquetas: ['norte', 'sul'], dia: '2026-05-01' },
  { nome: 'Kit do professor', cor: 'Azul', etiquetas: [], dia: null },
  { nome: 'Lição de casa', cor: 'Verde', etiquetas: ['sul'], dia: '2025-12-31' },
];

const ABA: DescricaoDaAba<Linha> = {
  id: 'teste',
  titulo: 'Filtros das linhas',
  unidade: ['linha', 'linhas'],
  nenhum: 'Nenhuma linha',
  busca: 'Nome ou cor',
  periodo: 'Data da linha',
  texto: (l) => `${l.nome} ${l.cor}`,
  dia: (l) => l.dia,
  campos: [
    { chave: 'cor', rotulo: 'Cor', todos: 'Todas', valores: (l) => [l.cor] },
    { chave: 'etiqueta', rotulo: 'Etiqueta', todos: 'Todas', valores: (l) => l.etiquetas },
  ],
};

const com = (parcial: Partial<Filtros>): Filtros => ({ ...SEM_FILTROS, ...parcial });
const nomes = (filtros: Filtros): string[] => filtrar(LINHAS, ABA, filtros).map((l) => l.nome);

describe('filtrar', () => {
  test('sem filtro devolve tudo, na ordem de entrada', () => {
    expect(nomes(SEM_FILTROS)).toEqual(['José da Ação', 'Caderno do aluno', 'Kit do professor', 'Lição de casa']);
  });

  test('texto: sem diferença de acento nem de maiúscula, dos dois lados', () => {
    expect(nomes(com({ texto: 'JOSE' }))).toEqual(['José da Ação']);
    expect(nomes(com({ texto: 'acao' }))).toEqual(['José da Ação']);
    expect(nomes(com({ texto: 'Ação' }))).toEqual(['José da Ação']);
    expect(nomes(com({ texto: 'licao' }))).toEqual(['Lição de casa']);
  });

  test('texto: procura em tudo o que a aba declara (aqui, a cor)', () => {
    expect(nomes(com({ texto: 'verde' }))).toEqual(['Caderno do aluno', 'Lição de casa']);
  });

  test('texto com várias palavras: todas precisam aparecer, em qualquer ordem', () => {
    expect(nomes(com({ texto: 'aluno caderno' }))).toEqual(['Caderno do aluno']);
    expect(nomes(com({ texto: 'caderno professor' }))).toEqual([]);
  });

  test('texto só com espaços não filtra', () => {
    expect(nomes(com({ texto: '   ' }))).toHaveLength(4);
    expect(haFiltro(com({ texto: '   ' }))).toBe(false);
  });

  test('campo: igualdade com o valor escolhido', () => {
    expect(nomes(com({ escolhas: { cor: 'Azul' } }))).toEqual(['José da Ação', 'Kit do professor']);
  });

  test('campo com vários valores por registro: basta um casar; sem valor nenhum, nunca casa', () => {
    expect(nomes(com({ escolhas: { etiqueta: 'sul' } }))).toEqual(['Caderno do aluno', 'Lição de casa']);
    expect(nomes(com({ escolhas: { etiqueta: 'norte' } }))).toEqual(['José da Ação', 'Caderno do aluno']);
  });

  test('período: os dois extremos entram; só "de" ou só "até" também vale', () => {
    expect(nomes(com({ de: '2026-03-10', ate: '2026-05-01' }))).toEqual(['José da Ação', 'Caderno do aluno']);
    expect(nomes(com({ de: '2026-03-11' }))).toEqual(['Caderno do aluno']);
    expect(nomes(com({ ate: '2026-03-09' }))).toEqual(['Lição de casa']);
  });

  test('período: o registro sem data fica de fora; sem período, ele entra', () => {
    expect(nomes(com({ de: '2000-01-01' }))).not.toContain('Kit do professor');
    expect(nomes(com({ ate: '2999-12-31' }))).not.toContain('Kit do professor');
    expect(nomes(SEM_FILTROS)).toContain('Kit do professor');
  });

  test('período invertido (de depois de até) não acha nada', () => {
    expect(nomes(com({ de: '2026-06-01', ate: '2026-01-01' }))).toEqual([]);
  });

  test('combinação: texto, campo e período valem juntos', () => {
    expect(nomes(com({ texto: 'a', escolhas: { cor: 'Verde' }, de: '2026-01-01' }))).toEqual(['Caderno do aluno']);
    expect(nomes(com({ escolhas: { cor: 'Azul', etiqueta: 'sul' } }))).toEqual([]);
  });

  test('não muda a lista que recebeu', () => {
    const copia = [...LINHAS];
    filtrar(LINHAS, ABA, com({ texto: 'x' }));
    expect(LINHAS).toEqual(copia);
  });
});

describe('haFiltro', () => {
  test('só é falso sem nenhum filtro', () => {
    expect(haFiltro(SEM_FILTROS)).toBe(false);
    expect(haFiltro(com({ texto: 'a' }))).toBe(true);
    expect(haFiltro(com({ de: '2026-01-01' }))).toBe(true);
    expect(haFiltro(com({ ate: '2026-01-01' }))).toBe(true);
    expect(haFiltro(com({ escolhas: { cor: 'Azul' } }))).toBe(true);
  });
});

describe('opcoesDoCampo', () => {
  test('sem opções fixas, saem dos dados: sem repetir, em ordem alfabética sem acento', () => {
    const cores = ABA.campos[0]!;
    expect(opcoesDoCampo(LINHAS, cores)).toEqual([
      { value: 'Azul', label: 'Azul' },
      { value: 'Verde', label: 'Verde' },
    ]);
    const etiquetas = ABA.campos[1]!;
    expect(opcoesDoCampo(LINHAS, etiquetas).map((o) => o.value)).toEqual(['norte', 'sul']);
  });

  test('a ordem não depende do acento: "Álamo" vem antes de "Bela"', () => {
    const campo = { chave: 'n', rotulo: 'N', todos: 'Todos', valores: (l: Linha) => [l.nome] };
    const ordenado = opcoesDoCampo(
      [
        { nome: 'Zeca', cor: '', etiquetas: [], dia: null },
        { nome: 'Bela', cor: '', etiquetas: [], dia: null },
        { nome: 'Álamo', cor: '', etiquetas: [], dia: null },
      ],
      campo,
    );
    expect(ordenado.map((o) => o.value)).toEqual(['Álamo', 'Bela', 'Zeca']);
  });

  test('com opções fixas, valem elas, mesmo as que nenhum registro tem', () => {
    const fixas = [
      { value: 'A', label: 'Aberta' },
      { value: 'B', label: 'Fechada' },
    ];
    expect(opcoesDoCampo(LINHAS, { chave: 's', rotulo: 'S', todos: 'Todas', valores: () => [], opcoes: fixas })).toEqual(fixas);
  });

  test('as opções podem ser calculadas das linhas (a função recebe todas elas)', () => {
    const vistas: number[] = [];
    const campo = {
      chave: 'a',
      rotulo: 'A',
      todos: 'Todos',
      valores: () => [],
      opcoes: (linhas: readonly Linha[]) => {
        vistas.push(linhas.length);
        return [{ value: 'fixa', label: 'Fixa' }, ...(linhas.some((l) => l.dia === null) ? [{ value: 'sem', label: 'Sem data' }] : [])];
      },
    };
    expect(opcoesDoCampo(LINHAS, campo).map((o) => o.value)).toEqual(['fixa', 'sem']);
    expect(opcoesDoCampo(LINHAS.filter((l) => l.dia !== null), campo).map((o) => o.value)).toEqual(['fixa']);
    expect(vistas[0]).toBe(LINHAS.length);
  });

  test('a ordem do campo manda, quando ele traz uma', () => {
    const campo = {
      chave: 'a',
      rotulo: 'A',
      todos: 'Todos',
      valores: (l: Linha) => [l.dia?.slice(0, 4) ?? 'Sem ano'],
      ordem: (a: string, b: string) => (a === 'Sem ano' ? 1 : b === 'Sem ano' ? -1 : Number(b) - Number(a)),
    };
    expect(opcoesDoCampo(LINHAS, campo).map((o) => o.value)).toEqual(['2026', '2025', 'Sem ano']);
  });
});

/** O que o hook devolve, montado à mão: a parte pura não precisa de React. */
const filtro = (filtros: Filtros, registros: Linha[] = LINHAS): FiltroDaAba<Linha> => ({
  aba: ABA,
  registros,
  filtros,
  setFiltros: () => undefined,
  filtrados: filtrar(registros, ABA, filtros),
  ativo: haFiltro(filtros),
});

describe('rotuloDaAba e textoDaContagem', () => {
  test('sem filtro, só o total; com filtro, "n de total"', () => {
    expect(rotuloDaAba('Linhas', filtro(SEM_FILTROS))).toBe('Linhas (4)');
    expect(rotuloDaAba('Linhas', filtro(com({ texto: 'verde' })))).toBe('Linhas (2 de 4)');
    expect(textoDaContagem(filtro(SEM_FILTROS))).toBe('4 linhas');
    expect(textoDaContagem(filtro(com({ texto: 'verde' })))).toBe('2 de 4 linhas');
    expect(textoDaContagem(filtro(com({ texto: 'nada disso' })))).toBe('0 de 4 linhas');
  });

  test('singular quando o total é 1, e milhar com ponto', () => {
    expect(textoDaContagem(filtro(SEM_FILTROS, [LINHAS[0]!]))).toBe('1 linha');
    const muitas = Array.from({ length: 1500 }, () => LINHAS[0]!);
    expect(textoDaContagem(filtro(com({ texto: 'jose' }), muitas))).toBe('1.500 de 1.500 linhas');
  });

  test('com período, diz quantas linhas sem data ficaram de fora (e só nesse caso)', () => {
    expect(textoDaContagem(filtro(com({ de: '2026-01-01' })))).toBe('2 de 4 linhas. 1 sem data não entra no período.');
    expect(textoDaContagem(filtro(com({ texto: 'kit' })))).toBe('1 de 4 linhas');
    const duas = [...LINHAS, { nome: 'Outra', cor: 'Azul', etiquetas: [], dia: null }];
    expect(textoDaContagem(filtro(com({ ate: '2026-12-31' }), duas))).toBe('3 de 5 linhas. 2 sem data não entram no período.');
  });

  test('só conta como "de fora" a sem data que passaria nos outros filtros', () => {
    // "kit" casa com a linha sem data: o período a tira, e o aviso diz.
    expect(textoDaContagem(filtro(com({ texto: 'kit', de: '2026-01-01' })))).toBe('0 de 4 linhas. 1 sem data não entra no período.');
    // "jose" não casa com a sem data: o texto já a tinha tirado, e o período não tirou nada dela.
    expect(textoDaContagem(filtro(com({ texto: 'jose', de: '2026-01-01' })))).toBe('1 de 4 linhas');
    expect(textoDaContagem(filtro(com({ escolhas: { cor: 'Verde' }, ate: '2026-12-31' })))).toBe('2 de 4 linhas');
  });
});
