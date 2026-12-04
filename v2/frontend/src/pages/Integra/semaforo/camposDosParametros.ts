/**
 * Os campos editáveis da Tela 11 (Administração · parâmetros do Semáforo, V3 p. 12; PR P2): onde cada um mora em
 * `Parametros`, como aparece escrito, a conferência ("amarelo abaixo do verde") e o texto da auditoria
 * ("prazo da pesquisa 7 → 10 dias úteis"). Funções puras: a tela guarda o rascunho e o contexto guarda o resultado.
 */
import type { Parametros } from './parametros';
import type { ChaveTarefa, Prazo } from './tipos';

/** "horas corridas", "dias corridos", "dias úteis", "meses": a unidade de cada prazo de tarefa, que segue o tipo dele. */
export const UNIDADE_DO_PRAZO: Record<Prazo['tipo'], string> = {
  horas: 'horas corridas',
  dias: 'dias corridos',
  dias_uteis: 'dias úteis',
  meses: 'meses',
  comite: 'Comitê',
};

interface Campo {
  /** O nome na auditoria: "faixa verde da média da pesquisa". */
  oque: string;
  ler: (p: Parametros) => number;
  /** Grava numa cópia (`structuredClone`) dos parâmetros. */
  gravar: (p: Parametros, valor: number) => void;
  /** A média e o NPS mostram uma casa ("9,0"); o resto, o número como é. */
  casas?: 1;
  /** O cronograma aceita casas; os prazos e as regras, só inteiros. */
  decimal?: true;
  /** Escrito colado ao número: "90%", "5º". */
  sufixo?: string;
  /** Escrita depois do valor novo, na auditoria: "10 dias úteis". */
  unidade?: (p: Parametros) => string;
  /** O intervalo aceito e a mensagem de erro (WCAG 3.3.1: o erro diz o que escrever). */
  faixa: (p: Parametros) => { minimo: number; maximo: number; erro: string };
}

const escala = (minimo: number, maximo: number) => ({ minimo, maximo, erro: `Use um número de ${minimo} a ${maximo}.` });
/** O teto de cada prazo: a conta anda um dia útil por vez, e um número sem teto trava a aba. */
const de1a = (maximo: number) => () => ({ minimo: 1, maximo, erro: `Use um número inteiro de 1 a ${maximo}.` });

function faixaDe(indicador: keyof Parametros['faixas'], cor: 'verde' | 'amarelo', oque: string, extra: Partial<Campo>): Campo {
  return {
    oque,
    ler: (p) => p.faixas[indicador][cor],
    gravar: (p, v) => {
      p.faixas[indicador][cor] = v;
    },
    faixa: (p) =>
      indicador === 'media_pesquisa'
        ? escala(p.nota_item.minima, p.nota_item.maxima)
        : indicador === 'nps'
          ? escala(0, 10)
          : escala(0, 100),
    ...extra,
  };
}

function prazoDe(chave: ChaveTarefa, oque: string): Campo {
  return {
    oque,
    ler: (p) => p.prazos_tarefas[chave].valor,
    gravar: (p, v) => {
      p.prazos_tarefas[chave].valor = v;
    },
    unidade: (p) => UNIDADE_DO_PRAZO[p.prazos_tarefas[chave].tipo],
    // O contato do vermelho é em horas (48 h): até 30 dias delas.
    faixa: (p) => de1a(p.prazos_tarefas[chave].tipo === 'horas' ? 720 : 90)(),
  };
}

type Simples =
  | 'dias_uteis_pesquisa'
  | 'dia_util_do_relatorio'
  | 'dias_uteis_atencao_do_plano'
  | 'dias_uteis_primeiro_contato_sme'
  | 'dias_uteis_ata'
  | 'meta_resposta_horas'
  | 'amarelos_para_vermelho'
  | 'ciclos_para_voltar_ao_verde';

function numeroDe(chave: Simples, oque: string, extra: Partial<Campo> & Pick<Campo, 'faixa'>): Campo {
  return {
    oque,
    ler: (p) => p[chave],
    gravar: (p, v) => {
      p[chave] = v;
    },
    ...extra,
  };
}

/** Na ordem da tela: faixas (Z2), prazos (Z3) e regras (Z4). */
export const CAMPOS = {
  media_verde: faixaDe('media_pesquisa', 'verde', 'faixa verde da média da pesquisa', { casas: 1, decimal: true }),
  media_amarelo: faixaDe('media_pesquisa', 'amarelo', 'faixa amarela da média da pesquisa', { casas: 1, decimal: true }),
  nps_verde: faixaDe('nps', 'verde', 'faixa verde do NPS', { casas: 1, decimal: true }),
  nps_amarelo: faixaDe('nps', 'amarelo', 'faixa amarela do NPS', { casas: 1, decimal: true }),
  cronograma_verde: faixaDe('cronograma', 'verde', 'faixa verde do cronograma', { decimal: true, sufixo: '%' }),
  cronograma_amarelo: faixaDe('cronograma', 'amarelo', 'faixa amarela do cronograma', { decimal: true, sufixo: '%' }),
  prazo_pesquisa: numeroDe('dias_uteis_pesquisa', 'prazo da pesquisa', { unidade: () => 'dias úteis', faixa: de1a(30) }),
  prazo_relatorio: numeroDe('dia_util_do_relatorio', 'prazo do relatório do ciclo do coordenador', {
    sufixo: 'º',
    unidade: () => 'dia útil',
    // Dias úteis depois do fim do ciclo; o prazo já cai no ciclo seguinte, e 20 (cerca de um mês) é o teto para o I3
    // não ficar pendente por mais tempo que isso.
    faixa: () => ({ minimo: 1, maximo: 20, erro: 'Use um número inteiro de 1 a 20.' }),
  }),
  prazo_atencao_plano: numeroDe('dias_uteis_atencao_do_plano', 'prazo de "atenção" das ações do Plano de Ação', {
    unidade: () => 'dias úteis',
    faixa: de1a(30),
  }),
  prazo_contato_sme: numeroDe('dias_uteis_primeiro_contato_sme', 'prazo do 1º contato com a SME', { unidade: () => 'dias úteis', faixa: de1a(30) }),
  prazo_ata: numeroDe('dias_uteis_ata', 'prazo da ata da reunião de escuta', { unidade: () => 'dias úteis', faixa: de1a(30) }),
  // Dívida: o mesmo número vale para encaminhar a ocorrência e para a meta do tempo médio até a resposta, que a
  // decisão de 02/12 separa. Sem o estado "encaminhada", fica um só; o PR I o separa em horas para encaminhar e meta.
  prazo_ocorrencia: numeroDe('meta_resposta_horas', 'prazo de encaminhamento da ocorrência', { unidade: () => 'horas corridas', faixa: de1a(720) }),
  vermelho_contato: prazoDe('contato_48h', 'prazo do contato com o articulador no vermelho'),
  vermelho_reuniao: prazoDe('reuniao_secretaria', 'prazo da reunião com a Secretaria'),
  vermelho_plano: prazoDe('plano_acao', 'prazo do plano de ação'),
  vermelho_devolutiva: prazoDe('devolutiva', 'prazo da devolutiva'),
  amarelo_contato: prazoDe('contato_articulador', 'prazo do contato com o articulador no amarelo'),
  amarelos_para_vermelho: numeroDe('amarelos_para_vermelho', 'amarelos que valem vermelho', {
    faixa: () => ({ minimo: 2, maximo: 5, erro: 'Use um número inteiro de 2 a 5 (são 5 indicadores).' }),
  }),
  ciclos_para_voltar_ao_verde: numeroDe('ciclos_para_voltar_ao_verde', 'ciclos limpos para voltar ao verde', { faixa: de1a(6) }),
} satisfies Record<string, Campo>;

export type IdCampo = keyof typeof CAMPOS;
export type Rascunho = Record<IdCampo, string>;

const IDS = Object.keys(CAMPOS) as IdCampo[];
const campo = (id: IdCampo): Campo => CAMPOS[id];

/** O número como a tela escreve: "3,25", "9,0", "90". */
export function escreverNumero(id: IdCampo, valor: number): string {
  return valor.toLocaleString('pt-BR', { minimumFractionDigits: campo(id).casas ?? 0, maximumFractionDigits: 2, useGrouping: false });
}

export function rascunhoDe(p: Parametros): Rascunho {
  return Object.fromEntries(IDS.map((id) => [id, escreverNumero(id, campo(id).ler(p))])) as Rascunho;
}

/** "3,25" ou "3.25" → 3,25; vazio ou texto → `NaN`. */
export function lerNumero(texto: string): number {
  const limpo = texto.trim().replace(',', '.');
  return limpo === '' ? Number.NaN : Number(limpo);
}

function erroDoCampo(id: IdCampo, texto: string, p: Parametros): string | null {
  const c = campo(id);
  if (texto.trim() === '') return 'Preencha o campo.';
  const valor = lerNumero(texto);
  if (!Number.isFinite(valor)) return 'Escreva um número.';
  if (!c.decimal && !Number.isInteger(valor)) return 'Escreva um número inteiro.';
  // A tela escreve até 2 casas; a 3ª gravaria um número que ninguém vê (D19).
  if (/[.,]\d{3}/.test(texto)) return 'Use até 2 casas decimais.';
  const { minimo, maximo, erro } = c.faixa(p);
  return valor < minimo || valor > maximo ? erro : null;
}

export interface Conferencia {
  /** Os parâmetros novos; `null` quando há erro. */
  parametros: Parametros | null;
  erros: Partial<Record<IdCampo, string>>;
}

/** Confere o rascunho sobre `base` (os parâmetros em vigor) e devolve os parâmetros novos ou o erro de cada campo. */
export function conferirRascunho(rascunho: Rascunho, base: Parametros): Conferencia {
  const erros: Partial<Record<IdCampo, string>> = {};
  for (const id of IDS) {
    const erro = erroDoCampo(id, rascunho[id], base);
    if (erro) erros[id] = erro;
  }
  // A faixa fecha embaixo (≥): o amarelo abaixo do verde, para as três cores existirem.
  for (const indicador of ['media', 'nps', 'cronograma'] as const) {
    const verde = `${indicador}_verde` as const;
    const amarelo = `${indicador}_amarelo` as const;
    if (!erros[verde] && !erros[amarelo] && lerNumero(rascunho[amarelo]) >= lerNumero(rascunho[verde])) {
      erros[amarelo] = `O amarelo precisa ficar abaixo do verde (${escreverNumero(verde, lerNumero(rascunho[verde]))}).`;
    }
  }
  if (Object.keys(erros).length > 0) return { parametros: null, erros };
  const novos = structuredClone(base);
  for (const id of IDS) campo(id).gravar(novos, lerNumero(rascunho[id]));
  return { parametros: novos, erros };
}

const SINGULAR: Readonly<Record<string, string>> = { 'dias úteis': 'dia útil', 'dias corridos': 'dia corrido', 'horas corridas': 'hora corrida', meses: 'mês' };

/** As mudanças de `antes` para `depois`, na ordem da tela, escritas para a auditoria. */
export function mudancas(antes: Parametros, depois: Parametros): { oque: string; de: string; para: string }[] {
  return IDS.flatMap((id) => {
    const c = campo(id);
    const [de, para] = [c.ler(antes), c.ler(depois)];
    if (de === para) return [];
    // A unidade dos dois lados (nas colunas da auditoria, o "7" sozinho não diz de quê); "1 dia útil", não "1 dias úteis".
    const escrever = (n: number, p: Parametros): string => {
      const unidade = c.unidade?.(p);
      const texto = `${escreverNumero(id, n)}${c.sufixo ?? ''}`;
      if (!unidade) return texto;
      return `${texto} ${n === 1 ? (SINGULAR[unidade] ?? unidade) : unidade}`;
    };
    return [{ oque: c.oque, de: escrever(de, antes), para: escrever(para, depois) }];
  });
}
