/** O motor das ações do coordenador (Desenho V3, p. 15; V-21; motor2): a situação de cada ação na data. */
import { describe, expect, it } from 'vitest';

import { situacaoDaAcao } from '../acoesDoCoordenador';
import { gerarDadosSemaforo, HISTORIA_DO_COORDENADOR } from '../dados';
import { PARAMETROS_PADRAO } from '../parametros';

describe('motor das ações do coordenador (d3 p15)', () => {
  it('a situação: concluída, atrasada, atenção (até 5 dias úteis) ou no prazo; "atenção" segue o parâmetro', () => {
    // 07/12/2026 (segunda): 5 dias úteis vão até 14/12.
    expect(situacaoDaAcao('2026-12-01', '2026-11-30', '2026-12-07')).toBe('concluida');
    expect(situacaoDaAcao('2026-12-04', null, '2026-12-07')).toBe('atrasada');
    expect(situacaoDaAcao('2026-12-07', null, '2026-12-07')).toBe('atencao');
    expect(situacaoDaAcao('2026-12-14', null, '2026-12-07')).toBe('atencao');
    expect(situacaoDaAcao('2026-12-15', null, '2026-12-07')).toBe('no_prazo');
    expect(situacaoDaAcao('2026-12-15', null, '2026-12-07', { ...PARAMETROS_PADRAO, dias_uteis_atencao_do_plano: 6 })).toBe('atencao');
  });

  it('em 07/12, o plano de 2026 está quase todo feito: ficam a atrasada e a de atenção (a ação 32, na véspera)', () => {
    const dados = gerarDadosSemaforo();
    // A coordenadora da história do Ciclo 4 (`HISTORIA_DO_COORDENADOR`, telas 7.x) também tem ações no prazo.
    const historia = dados.coordenadores.find((c) => c.nome === HISTORIA_DO_COORDENADOR.coordenador)!.id;
    const situacoes = (daHistoria: boolean) => new Set(dados.acoes_plano.filter((a) => (a.coordenador === historia) === daHistoria).map((a) => a.situacao));
    expect(situacoes(false)).toEqual(new Set(['concluida', 'atrasada', 'atencao']));
    expect(situacoes(true)).toEqual(new Set(['concluida', 'atrasada', 'atencao', 'no_prazo']));
  });
});
