/**
 * Tela 11 (PR P2): os campos editáveis dos parâmetros do Semáforo. O rascunho é texto (com vírgula), a conferência
 * diz o erro de cada campo, e só os campos que mudaram entram nas alterações.
 */
import { describe, expect, it } from 'vitest';

import { CAMPOS, conferirRascunho, mudancas, rascunhoDe, type IdCampo } from '../camposDosParametros';
import { PARAMETROS_PADRAO } from '../parametros';

const base = rascunhoDe(PARAMETROS_PADRAO);
const com = (mudanca: Partial<Record<IdCampo, string>>) => conferirRascunho({ ...base, ...mudanca }, PARAMETROS_PADRAO);

describe('rascunhoDe', () => {
  it('escreve os números como na tela: vírgula, uma casa na média e no NPS, inteiro no resto', () => {
    expect(base.media_verde).toBe('3,25');
    expect(base.nps_amarelo).toBe('7,0');
    expect(base.cronograma_verde).toBe('90');
    expect(base.prazo_relatorio).toBe('5');
    expect(base.vermelho_contato).toBe('48');
    expect(base.amarelo_contato).toBe('10');
    expect(rascunhoDe({ ...PARAMETROS_PADRAO, faixas: { ...PARAMETROS_PADRAO.faixas, media_pesquisa: { verde: 3, amarelo: 2.5 } } }).media_verde).toBe('3,0');
  });

  it('cobre todos os campos da tabela', () => {
    expect(Object.keys(base).sort()).toEqual(Object.keys(CAMPOS).sort());
  });
});

describe('conferirRascunho', () => {
  it('sem mudança, devolve os mesmos números', () => {
    const r = com({});
    expect(r.erros).toEqual({});
    expect(r.parametros).toEqual(PARAMETROS_PADRAO);
  });

  it('aceita vírgula e ponto, e grava no lugar certo sem mexer no padrão', () => {
    const r = com({ media_verde: '3,5', media_amarelo: '2.5', vermelho_plano: '20', ciclos_para_voltar_ao_verde: '3' });
    expect(r.erros).toEqual({});
    expect(r.parametros?.faixas.media_pesquisa).toEqual({ verde: 3.5, amarelo: 2.5 });
    expect(r.parametros?.prazos_tarefas.plano_acao).toEqual({ tipo: 'dias', valor: 20 });
    expect(r.parametros?.ciclos_para_voltar_ao_verde).toBe(3);
    expect(PARAMETROS_PADRAO.faixas.media_pesquisa.verde).toBe(3.25);
    expect(PARAMETROS_PADRAO.prazos_tarefas.plano_acao.valor).toBe(15);
  });

  it('o amarelo fica abaixo do verde, com o erro no campo do amarelo', () => {
    const r = com({ nps_verde: '8', nps_amarelo: '8' });
    expect(r.parametros).toBeNull();
    expect(r.erros).toEqual({ nps_amarelo: 'O amarelo precisa ficar abaixo do verde (8,0).' });
  });

  it('campo vazio, texto, número fora da escala e prazo quebrado', () => {
    const r = com({ media_verde: '', nps_verde: 'nove', cronograma_verde: '120', media_amarelo: '0,5', prazo_ata: '2,5', prazo_pesquisa: '0' });
    expect(r.parametros).toBeNull();
    expect(r.erros).toEqual({
      media_verde: 'Preencha o campo.',
      nps_verde: 'Escreva um número.',
      cronograma_verde: 'Use um número de 0 a 100.',
      media_amarelo: 'Use um número de 1 a 4.',
      prazo_ata: 'Escreva um número inteiro.',
      prazo_pesquisa: 'Use um número inteiro de 1 a 30.',
    });
  });

  it('prazo com limite em cima: um número grande não trava a conta, que anda um dia útil por vez', () => {
    expect(com({ prazo_pesquisa: '1000000' }).erros).toEqual({ prazo_pesquisa: 'Use um número inteiro de 1 a 30.' });
    expect(com({ prazo_ata: '31' }).erros).toEqual({ prazo_ata: 'Use um número inteiro de 1 a 30.' });
    expect(com({ prazo_ocorrencia: '1e9' }).erros).toEqual({ prazo_ocorrencia: 'Use um número inteiro de 1 a 720.' });
    expect(com({ vermelho_devolutiva: '91', amarelo_contato: '91' }).erros).toEqual({
      vermelho_devolutiva: 'Use um número inteiro de 1 a 90.',
      amarelo_contato: 'Use um número inteiro de 1 a 90.',
    });
    expect(com({ ciclos_para_voltar_ao_verde: '7' }).erros).toEqual({ ciclos_para_voltar_ao_verde: 'Use um número inteiro de 1 a 6.' });
    expect(com({ prazo_pesquisa: '30', prazo_ocorrencia: '720', vermelho_devolutiva: '90', ciclos_para_voltar_ao_verde: '6' }).erros).toEqual({});
  });

  it('número com casas: até 2, como a tela escreve (D19)', () => {
    expect(com({ media_verde: '3,255' }).erros).toEqual({ media_verde: 'Use até 2 casas decimais.' });
    expect(com({ cronograma_verde: '90.125' }).erros).toEqual({ cronograma_verde: 'Use até 2 casas decimais.' });
    expect(com({ media_verde: '3,25', nps_verde: '9.5' }).erros).toEqual({});
  });

  it('a escala da média vem da nota do item (1 a 4 depois do B1)', () => {
    const p = { ...PARAMETROS_PADRAO, nota_item: { minima: 1, maxima: 4 } };
    expect(conferirRascunho({ ...rascunhoDe(p), media_verde: '4,5' }, p).erros).toEqual({ media_verde: 'Use um número de 1 a 4.' });
  });

  it('amarelos que valem vermelho: de 2 a 5 (são 5 indicadores); relatório até o 20º dia útil', () => {
    expect(com({ amarelos_para_vermelho: '1' }).erros).toEqual({ amarelos_para_vermelho: 'Use um número inteiro de 2 a 5 (são 5 indicadores).' });
    expect(com({ amarelos_para_vermelho: '6' }).erros).toEqual({ amarelos_para_vermelho: 'Use um número inteiro de 2 a 5 (são 5 indicadores).' });
    expect(com({ prazo_relatorio: '21' }).erros).toEqual({ prazo_relatorio: 'Use um número inteiro de 1 a 20.' });
  });
});

describe('mudancas', () => {
  it('só o que mudou, com o de e o para escritos como na auditoria, a unidade dos dois lados', () => {
    const depois = com({
      media_verde: '3,5',
      cronograma_amarelo: '60',
      prazo_relatorio: '6',
      prazo_atencao_plano: '3',
      prazo_contato_sme: '7',
      prazo_ocorrencia: '24',
      amarelo_contato: '8',
      amarelos_para_vermelho: '4',
    }).parametros;
    expect(depois).not.toBeNull();
    expect(mudancas(PARAMETROS_PADRAO, depois!)).toEqual([
      { oque: 'faixa verde da média da pesquisa', de: '3,25', para: '3,5' },
      { oque: 'faixa amarela do cronograma', de: '70%', para: '60%' },
      { oque: 'prazo do relatório do ciclo do coordenador', de: '5º dia útil', para: '6º dia útil' },
      // i4 p15: os dois prazos novos, com o padrão 5 em `Parametros`.
      { oque: 'prazo de "atenção" das ações do Plano de Ação', de: '5 dias úteis', para: '3 dias úteis' },
      { oque: 'prazo do 1º contato com a SME', de: '5 dias úteis', para: '7 dias úteis' },
      { oque: 'prazo de encaminhamento da ocorrência', de: '48 horas corridas', para: '24 horas corridas' },
      { oque: 'prazo do contato com o articulador no amarelo', de: '10 dias úteis', para: '8 dias úteis' },
      { oque: 'amarelos que valem vermelho', de: '3', para: '4' },
    ]);
  });

  it('no singular quando o valor novo é 1', () => {
    const depois = com({ vermelho_plano: '1', prazo_ocorrencia: '1' }).parametros!;
    expect(mudancas(PARAMETROS_PADRAO, depois).map((m) => m.para)).toEqual(['1 hora corrida', '1 dia corrido']);
    // O "de" também: a volta de 1 para o padrão.
    expect(mudancas(depois, PARAMETROS_PADRAO).map((m) => m.de)).toEqual(['1 hora corrida', '1 dia corrido']);
  });

  it('nada mudou: lista vazia', () => {
    expect(mudancas(PARAMETROS_PADRAO, com({}).parametros!)).toEqual([]);
  });
});
