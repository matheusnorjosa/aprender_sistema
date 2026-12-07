/** Quem vê cada tela da Integra na versão real: a matriz de cargos × telas e o aviso de cada tela. */
import { describe, expect, test } from 'vitest';

import { DECIDIDO, PAPEIS, PERGUNTAS_EM_ABERTO, QUEM_VE, TELAS, type ChaveTela } from '../quemVe';

const TELAS_ICA: ChaveTela[] = ['painel', 'coordenador', 'simulador', 'pesos', 'gerencias', 'comparativo', 'historico', 'alertas'];
const TELAS_SEMAFORO: ChaveTela[] = [
  'comite',
  'municipio',
  'gestora',
  'tarefas',
  'planoAcao',
  'pesquisa',
  'lider',
  'escuta',
  'ciclo-coordenador',
  'inicio',
  'ocorrencia',
  'ocorrencias',
  'administracao',
  'rede',
  'pedagogica',
];

describe('quem vê cada tela na versão real', () => {
  test('documento do ICA de 07/12/2026: a Líder do NFP (e a Diretoria) vê os dados do ICA; configurar continua da SPE', () => {
    for (const t of ['painel', 'coordenador', 'simulador', 'gerencias', 'historico', 'alertas'] as ChaveTela[]) {
      const { quem, aviso } = QUEM_VE[t];
      for (const p of ['lider', 'diretoria'] as const) {
        expect(quem[p].faz, `${t} × ${p}`).toBe('ve');
        expect(quem[p].foraDaTela, `${t} × ${p}`).toBeUndefined();
      }
      expect(aviso, t).toMatch(/Líder do NFP, Diretoria/);
    }
    for (const t of ['pesos', 'comparativo'] as ChaveTela[]) expect(QUEM_VE[t].quem.lider.faz, t).toBe('nada');
    for (const t of TELAS_ICA) expect(JSON.stringify(QUEM_VE[t].quem), t).not.toMatch(/sai do ICA|sair do ICA/);
  });

  test('documento do ICA de 07/12/2026: cada Gerente Pedagógica vê só os coordenadores dela, sem o ICA médio e o resumo', () => {
    for (const t of ['painel', 'coordenador'] as ChaveTela[]) {
      expect(QUEM_VE[t].quem.pedagogica, t).toEqual({ faz: 've', nota: 'só os coordenadores dela' });
    }
    expect(QUEM_VE.gerencias.quem.pedagogica).toEqual({
      faz: 've',
      nota: 'só os coordenadores da gerência dela; sem ICA médio e resumo',
    });
  });

  test('decisão do dono de 04/12/2026: a Diretoria tem, em cada tela, a mesma célula da Líder do NFP', () => {
    for (const t of TELAS) expect(QUEM_VE[t].quem.diretoria, t).toEqual(QUEM_VE[t].quem.lider);
  });

  test('tem as 8 telas do ICA, as 15 do Semáforo, o Mobiliza e a DFF, nessa ordem', () => {
    expect(TELAS).toEqual([...TELAS_ICA, ...TELAS_SEMAFORO, 'deslocamento', 'dff']);
    for (const t of TELAS_ICA) expect(QUEM_VE[t].modulo).toBe('ICA');
    for (const t of TELAS_SEMAFORO) expect(QUEM_VE[t].modulo).toBe('Semáforo');
    expect(QUEM_VE.deslocamento.modulo).toBe('Mobiliza');
    expect(QUEM_VE.dff.modulo).toBe('DFF');
  });

  test('cada tela diz o que cada papel faz, e o aviso começa pela frase combinada', () => {
    for (const t of TELAS) {
      for (const p of PAPEIS) {
        const c = QUEM_VE[t].quem[p.chave];
        expect(c.faz ?? c.aberta, `${t} × ${p.chave}`).toBeDefined();
      }
      expect(QUEM_VE[t].aviso).toMatch(/^Na versão real, quem vê esta tela: .+\.$/);
    }
  });

  test('decisão 21, revista no Semáforo: o coordenador fica fora do ICA e entra só nas telas dele', () => {
    for (const t of [...TELAS_ICA, 'comite', 'municipio', 'gestora', 'lider', 'rede'] as ChaveTela[]) {
      expect(QUEM_VE[t].quem.coordenador.faz, t).toBe('nada');
      expect(QUEM_VE[t].aviso, t).not.toMatch(/coordenador/i);
    }
    expect(QUEM_VE['ciclo-coordenador'].quem.coordenador.faz).toBe('registra');
    expect(QUEM_VE['ciclo-coordenador'].aviso).toMatch(/tela à parte/);
    // d3 p4 (sugestão) e p19: o resultado juntado da pesquisa, em "Resultados dos meus municípios".
    expect(QUEM_VE.pesquisa.quem.coordenador).toMatchObject({ faz: 've', foraDaTela: true, decisao: 80 });
    expect(QUEM_VE.pesquisa.quem.coordenador.nota).toMatch(/sem quem respondeu/);
    // d3 p5, "V (a sua)": a observação dele, como devolutiva.
    expect(QUEM_VE.pedagogica.quem.coordenador).toMatchObject({ faz: 've', foraDaTela: true });
    for (const t of ['pesquisa', 'pedagogica'] as ChaveTela[]) expect(QUEM_VE[t].aviso.split('.')[0], t).not.toMatch(/coordenador/i);
    // Nenhuma célula do coordenador no Semáforo leva o selo da decisão 21.
    for (const t of TELAS.filter((x) => QUEM_VE[x].modulo === 'Semáforo')) expect(QUEM_VE[t].quem.coordenador.decisao, t).not.toBe(21);
    expect(DECIDIDO.find((d) => d.numero === 21)!.texto).toMatch(/Revista no Semáforo/);
  });

  test('A-L2a (d3 p5, "C (pela ficha)"): o coordenador registra a ocorrência pela ficha da Tela 7.2, sem ver a lista', () => {
    expect(QUEM_VE.ocorrencia.quem.coordenador).toMatchObject({ faz: 'registra', foraDaTela: true });
    expect(QUEM_VE.ocorrencia.quem.coordenador.nota).toMatch(/Houve ocorrência\?/);
    expect(QUEM_VE.ocorrencia.aviso.split('.')[0]).not.toMatch(/coordenador/i);
  });

  test('A-L2b (D19; d3 p4 e p5, coluna "Formador"): o formador é o 9º papel, fora do ICA e de "quem vê esta tela"', () => {
    expect(PAPEIS.map((p) => p.chave).slice(4, 6)).toEqual(['coordenador', 'formador']);
    for (const t of TELAS_ICA) expect(QUEM_VE[t].quem.formador.faz, t).toBe('nada');
    for (const t of TELAS) expect(QUEM_VE[t].aviso.split('.')[0], t).not.toMatch(/formador/i);
    expect(QUEM_VE['ciclo-coordenador'].quem.formador).toMatchObject({ faz: 'registra', foraDaTela: true });
    expect(QUEM_VE.ocorrencia.quem.formador).toMatchObject({ faz: 'registra', foraDaTela: true });
    expect(QUEM_VE.pedagogica.quem.formador).toMatchObject({ faz: 've', foraDaTela: true });
    expect(QUEM_VE.pedagogica.quem.formador.nota).toMatch(/V \(a sua\)/);
  });

  test('A-L2c (d3 p4, "Datas-âncora e plano do município"): a Tela 7.0 tem linha própria', () => {
    const { quem, aviso } = QUEM_VE.inicio;
    expect(quem.comercial.faz).toBe('nada');
    expect(quem.lider.faz).toBe('ve');
    expect(quem.diretoria.faz).toBe('ve');
    for (const p of ['spe', 'operacional'] as const) expect(quem[p], p).toMatchObject({ faz: 'registra', nota: expect.stringMatching(/E, V/) });
    expect(quem.coordenador).toMatchObject({ faz: 'registra', foraDaTela: true });
    expect(quem.formador).toMatchObject({ faz: 've', foraDaTela: true });
    expect(aviso.split('.')[0]).not.toMatch(/coordenador/i);
  });

  test('quem registra por fora (tela à parte) não entra em "quem vê esta tela"', () => {
    const { aviso } = QUEM_VE['ciclo-coordenador'];
    const quemVe = aviso.split('.')[0]!;
    // d3 p05: a SPE e a Gerente Operacional dividem a coluna "SPE / Oper." (V no relatório do ciclo do coordenador).
    expect(quemVe).toBe('Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas e superusuários');
    expect(aviso).toMatch(/O coordenador registra e envia o relatório do ciclo numa tela à parte do sistema, com login/);
    for (const t of TELAS) {
      // O Relacionamento só entra em "quem vê esta tela" nas telas dele: a Tela 8 e "Minhas ocorrências".
      const quemVeAqui = QUEM_VE[t].aviso.split('.')[0]!;
      if (t === 'ocorrencia' || t === 'ocorrencias') expect(quemVeAqui).toMatch(/Relacionamento/);
      else expect(quemVeAqui, t).not.toMatch(/Relacionamento|Comercial/);
      expect(QUEM_VE[t].aviso.match(/Na versão real/g), t).toHaveLength(1);
    }
  });

  test('Tela 5 e Municípios (d3 p5, "Cor sugerida / publicada"): todos veem; todas as gestoras consultam a rede (04/12)', () => {
    const { titulo, quem, aviso } = QUEM_VE.rede;
    expect(titulo).toBe('Semáforo · visão geral da rede e Municípios');
    for (const p of ['spe', 'operacional', 'lider', 'superusuario'] as const) expect(quem[p].faz, p).toBe('ve');
    expect(quem.pedagogica).toMatchObject({ faz: 've' });
    expect(quem.pedagogica.nota).toMatch(/todas as gestoras consultam todos os municípios; a de referência age/);
    expect(quem.coordenador).toMatchObject({ faz: 'nada' });
    expect(quem.coordenador.nota).toMatch(/d3 p17/);
    expect(aviso).toBe(
      'Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas, Líder do NFP, Diretoria e superusuários. Todas as gestoras consultam todos os municípios; a de referência age (decisão do dono de 04/12).',
    );
    expect(aviso).not.toMatch(/só a própria carteira/);
  });

  test('decisão 20, revista em 07/12: a gestora pedagógica propõe, a SPE e a Gerente Operacional aplicam, a Líder só consulta', () => {
    const { quem, aviso } = QUEM_VE.simulador;
    expect(quem.pedagogica).toMatchObject({ faz: 'propoe', decisao: 20 });
    for (const p of ['spe', 'operacional'] as const) expect(quem[p], p).toMatchObject({ faz: 'aplica', decisao: 20 });
    expect(quem.lider).toEqual({ faz: 've', nota: 'só consulta', decisao: 20 });
    expect(aviso).toMatch(/Gerente Operacional/);
    for (const n of [20, 71, 91]) expect(DECIDIDO.find((d) => d.numero === n)!.texto, `decisão ${n}`).toMatch(/Revista em 07\/12/);
  });

  test('decisão do dono de 03/12/2026: o Histórico segue o ICA (Gerente Operacional e Gerentes Pedagógicas veem)', () => {
    const { historico } = QUEM_VE;
    expect(historico.quem.pedagogica.faz).toBe('ve');
    expect(historico.quem.operacional.faz).toBe('ve');
    expect(historico.aviso).not.toMatch(/Em aberto/);
  });

  test('decisão 19: pesos e faixas só com a SPE; a Gerente Operacional não mexe', () => {
    const { quem, aviso } = QUEM_VE.pesos;
    expect(quem.spe.faz).toBe('aplica');
    for (const p of ['operacional', 'pedagogica', 'lider', 'coordenador', 'comercial', 'diretoria'] as const) {
      expect(quem[p].faz, p).toBe('nada');
    }
    expect(aviso).toBe('Na versão real, quem vê esta tela: SPE e superusuários.');
  });

  test('plano de 02/12 (pergunta 3): a decisão 22 caiu, e o Relacionamento registra a ocorrência com login, na Tela 8', () => {
    for (const t of TELAS) {
      expect(QUEM_VE[t].quem.comercial.faz, t).toBe(t === 'ocorrencia' ? 'registra' : t === 'ocorrencias' ? 've' : 'nada');
      expect(QUEM_VE[t].aviso, t).not.toMatch(/por link, sem conta\./);
    }
    const { comercial } = QUEM_VE.ocorrencia.quem;
    expect(comercial.nota).toMatch(/com login/);
    expect(comercial.decisao).toBeUndefined();
    expect(comercial.foraDaTela).toBeUndefined();
  });

  test('Tela 8 (d3 p5, objeto Ocorrências): o Relacionamento e a gestora de referência registram; os outros veem na Ficha', () => {
    const { quem, aviso } = QUEM_VE.ocorrencia;
    expect(quem.pedagogica.faz).toBe('registra');
    expect(quem.pedagogica.nota).toMatch(/revê o tipo/);
    for (const p of ['spe', 'operacional', 'lider'] as const) expect(quem[p], p).toMatchObject({ faz: 've', foraDaTela: true });
    // A-L2a: o coordenador registra pela ficha da Tela 7.2 (d3 p5, "C (pela ficha)"), fora desta tela.
    expect(quem.coordenador).toMatchObject({ faz: 'registra', foraDaTela: true });
    expect(aviso.split('.')[0]).toBe('Na versão real, quem vê esta tela: Gerentes Pedagógicas, Relacionamento, Comercial e superusuários');
    expect(aviso).toMatch(/veem as ocorrências na Ficha do município/);
    expect(aviso).toMatch(/A decisão 22 \(registro por link, sem conta\) caiu no plano de 02\/12/);
  });

  test('"Minhas ocorrências" (X-03): só o Relacionamento e o superusuário; a gestora de referência vê as dela na zona 5 da Tela 8', () => {
    const { quem, aviso } = QUEM_VE.ocorrencias;
    expect(quem.comercial.faz).toBe('ve');
    expect(quem.pedagogica).toMatchObject({ foraDaTela: true });
    expect(quem.pedagogica.nota).toMatch(/as que registrou, na zona 5 da Tela 8/);
    expect(aviso.split('.')[0]).toBe('Na versão real, quem vê esta tela: Relacionamento, Comercial e superusuários');
  });

  test('Tela 9 (d3 p5): só a gestora de referência registra; a Gerente Operacional lê o momento reservado (04/12)', () => {
    const { quem, aviso } = QUEM_VE.escuta;
    expect(quem.pedagogica.faz).toBe('registra');
    for (const p of ['spe', 'operacional', 'lider'] as const) expect(quem[p].faz, p).toBe('ve');
    // d3 p5, coluna "SPE / Oper.": a Gerente Operacional lê o momento reservado (decisão do dono de 04/12).
    expect(quem.operacional).toMatchObject({ faz: 've' });
    expect(quem.operacional.nota).toMatch(/momento reservado/);
    expect(quem.operacional.nota).not.toMatch(/não lê/);
    // d3 p5, "V (parte)": o coordenador vê a parte da ata de que participou, fora desta tela.
    expect(quem.coordenador).toMatchObject({ faz: 've', foraDaTela: true });
    expect(quem.coordenador.nota).toMatch(/só a parte da ata de que participou.*nunca o momento reservado/);
    // Decisão 62, revista em 04/12: 1 gestora de referência por município; só ela registra e lê o momento reservado.
    expect(quem.pedagogica).toMatchObject({ faz: 'registra', decisao: 62 });
    expect(quem.pedagogica.nota).toMatch(/o momento reservado, só a gestora de referência do município$/);
    expect(quem.pedagogica.nota).not.toMatch(/principal/);
    expect(quem.superusuario).toMatchObject({ faz: 've', aberta: 'P13' });
    expect(aviso.split('.')[0]).toBe(
      'Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas, Líder do NFP, Diretoria e superusuários',
    );
    expect(aviso).toMatch(/Só a gestora de referência do município registra\./);
    expect(aviso).toMatch(/pela Gerente Operacional, pela Líder do NFP e pela Diretoria \(d3 p4 e p5; decisões 62 e 78, revistas em 04\/12\)\.$/);
  });

  test('o que ainda está em aberto aparece no aviso como "em aberto"', () => {
    expect(QUEM_VE.painel.aviso).not.toMatch(/Em aberto/);
    // P1 fica só com "quem é quem". A Líder no Comitê (antiga P11) foi fechada pela D4 do plano de 02/12: só lê.
    expect(QUEM_VE.comite.quem.lider).toEqual({ faz: 've', nota: 'só lê (D4)' });
    expect(QUEM_VE.comite.quem.pedagogica).toEqual({ faz: 've', nota: 'participa do Comitê e só lê (D4)' });
    expect(QUEM_VE.comite.aviso).not.toMatch(/Em aberto/);
    // Decisão 93 diz "a gerente", sem dizer qual: a célula da gestora pedagógica não leva o selo dela.
    // A P14 caiu: a observação de formação é da gestora pedagógica, na Tela 6 (d3 p4, p5 e p7, coleta 6), e vai como
    // insumo para o PDI na DFF (d3 p8 e p20).
    const dff = QUEM_VE.dff.quem.pedagogica;
    expect(dff.faz).toBe('nada');
    expect(dff.aberta).toBeUndefined();
    expect(dff.decisao).toBeUndefined();
    expect(dff.nota).toMatch(/Tela 6/);
    expect(dff.nota).toMatch(/PDI/);
    expect(QUEM_VE.dff.aviso).toMatch(/a gerente confirma, acrescenta ou tira \(decisão 93\)/);
  });

  test('Tela 4 · Indicadores para a SPE: é da SPE e da Gerente Operacional, o mesmo perfil (d3 p4 e p17); a P12 caiu', () => {
    const { titulo, quem, aviso } = QUEM_VE.lider;
    expect(titulo).toBe('Indicadores para a SPE');
    expect(quem.spe.faz).toBe('ve');
    // d3 p17: o menu da SPE e da gestora operacional tem "Indicadores para a SPE"; os da Líder e da gestora pedagógica não.
    expect(quem.operacional.faz).toBe('ve');
    expect(quem.operacional.nota).toMatch(/d3 p17/);
    for (const p of ['pedagogica', 'lider', 'diretoria'] as const) expect(quem[p].faz, p).toBe('nada');
    expect(quem.pedagogica.nota).toMatch(/Público: SPE \(d3 p18\)/);
    expect(quem.coordenador.faz).toBe('nada');
    expect(aviso).toBe('Na versão real, quem vê esta tela: SPE, Gerente Operacional e superusuários.');
    for (const t of TELAS) for (const p of PAPEIS) expect(QUEM_VE[t].quem[p.chave].aberta, `${t} × ${p.chave}`).not.toBe('P12');
  });

  test('decisão 29: o Deslocamento junta-se à tela de viagens; a SPE cuida dos tempos de referência', () => {
    const { quem, aviso } = QUEM_VE.deslocamento;
    expect(quem.spe.faz).toBe('aplica');
    // Decisão 21: o coordenador não entra na Integra; registra as viagens na tela de viagens do sistema.
    expect(quem.coordenador.faz).toBe('nada');
    expect(quem.coordenador.nota).toMatch(/tela de viagens/);
    expect(aviso.split('.')[0]).not.toMatch(/coordenador/i);
    expect(aviso).toMatch(/tela de viagens/);
  });

  test('documento do Mobiliza (07/12): a SPE, a Gerente Operacional, as Gerentes Pedagógicas e os superusuários veem', () => {
    const { quem, aviso } = QUEM_VE.deslocamento;
    for (const p of ['operacional', 'pedagogica'] as const) {
      expect(quem[p].faz, p).toBe('ve');
      expect(quem[p].foraDaTela, p).toBeUndefined();
    }
    expect(aviso.split('.')[0]).toBe('Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas e superusuários');
    // A Líder (e a Diretoria) não está no documento: segue vendo o tempo pela ficha do ICA.
    expect(quem.lider).toMatchObject({ faz: 've', foraDaTela: true, decisao: 91, nota: 'o tempo de cada município, pela ficha do ICA' });
    expect(aviso).toMatch(/A Líder do NFP e a Diretoria veem o tempo de cada município pela ficha do ICA/);
    expect(aviso).not.toMatch(/sair do ICA/);
  });

  test('as perguntas em aberto do mapa estão todas listadas, e toda pergunta citada numa tela existe', () => {
    const ids = PERGUNTAS_EM_ABERTO.map((p) => p.id);
    // Respondidas em 26/11: P2 (decisão 90), P3 (68), P6 (61 a 64 e 66), P8a (92 e 93), P8b (67), P9 (87), P10 (89).
    // P13: o superusuário diante do "ninguém mais" da decisão 78. A P11 (a Líder no Comitê) saiu com a D4; a P12 (quem
    // vê a Tela 4) caiu com o d3 p4 e p17, e a P14 (quem faz a observação de formação) com o d3 p4, p5 e p7.
    expect(ids).toEqual(['P1', 'P13']);
    expect(PERGUNTAS_EM_ABERTO[0]!.pergunta).toMatch(/quem é a Líder do NFP\?$/);
    expect(PERGUNTAS_EM_ABERTO[0]!.pergunta).not.toMatch(/marca/);
    // Toda pergunta em aberto aparece em pelo menos uma célula, menos a P1 (quem é quem).
    for (const id of ['P13']) {
      expect(TELAS.some((t) => PAPEIS.some((p) => QUEM_VE[t].quem[p.chave].aberta === id)), id).toBe(true);
    }
    for (const t of TELAS) {
      for (const p of PAPEIS) {
        const aberta = QUEM_VE[t].quem[p.chave].aberta;
        if (aberta) expect(ids, `${t} × ${p.chave}`).toContain(aberta);
      }
    }
    for (const p of PERGUNTAS_EM_ABERTO) expect(p.pergunta).toMatch(/\?$/);
  });

  test('o selo de decisão de cada célula é o da decisão que diz o que a célula afirma', () => {
    // Decisão 61 é a lista de gestora de referência por município, não as tarefas da Gerente Pedagógica.
    expect(QUEM_VE.gestora.quem.pedagogica.decisao).toBeUndefined();
    // Quem recebe a Sobrecarga é a decisão 69; a 64 só diz quem mantém o vínculo.
    expect(QUEM_VE.alertas.quem.pedagogica.decisao).toBe(69);
    // Quem aplica o remanejamento é a decisão 20 (revista em 07/12), não a 19, que só fala de pesos e do momento reservado.
    expect(QUEM_VE.simulador.quem.operacional.decisao).toBe(20);
    // A decisão 94 (a observação fica na DFF) caiu no plano de 02/12, pergunta 3: a observação nasce no sistema.
    // Desde o Desenho V3 novo (d3 p05), a gestora pedagógica lê e reabre o relatório do ciclo (Tela 6).
    const relatorio = QUEM_VE['ciclo-coordenador'].quem.pedagogica;
    expect(relatorio.decisao).toBeUndefined();
    expect(relatorio.nota).toMatch(/é a única que reabre um relatório enviado \(Tela 6\)/);
  });

  test('as citações do documento são do d3 (p. NN), não do V2', () => {
    for (const t of TELAS) {
      expect(QUEM_VE[t].aviso, t).not.toMatch(/\bV2\b/);
      for (const p of PAPEIS) expect(QUEM_VE[t].quem[p.chave].nota ?? '', `${t} × ${p.chave}`).not.toMatch(/\bV2\b/);
    }
    for (const p of PERGUNTAS_EM_ABERTO) expect(`${p.pergunta} ${p.porque ?? ''}`, p.id).not.toMatch(/\bV2\b/);
  });

  test('as decisões já tomadas sobre acesso estão listadas', () => {
    expect(DECIDIDO.map((d) => d.numero)).toEqual(expect.arrayContaining([19, 20, 21, 22, 29]));
    // A decisão 22 foi revista no plano de 02/12 (pergunta 3): o Relacionamento registra com login, na Tela 8.
    expect(DECIDIDO.find((d) => d.numero === 22)!.texto).toMatch(/Revista em 02\/12 .*com login \(Tela 8\)/);
  });

  test('as respostas do dono de 25/11 e 26/11 entram como decididas: decisões 30 a 93, uma vez cada, em ordem (a 94 caiu)', () => {
    const numeros = DECIDIDO.map((d) => d.numero);
    const novas = Array.from({ length: 64 }, (_, i) => 30 + i);
    expect(numeros.filter((n) => n >= 30)).toEqual(novas);
    // A decisão 94 caiu no plano de 02/12 (pergunta 3): sem o selo verde de "Decidido"; a queda fica no cartão.
    expect(numeros).not.toContain(94);
    // Revistas em 04/12/2026 (decisões do dono e releitura do d3).
    for (const n of [19, 36, 52, 62, 76, 78, 90]) expect(DECIDIDO.find((d) => d.numero === n)!.texto, `decisão ${n}`).toMatch(/Revista em 04\/12/);
    for (const d of DECIDIDO) expect(d.texto.trim(), `decisão ${d.numero}`).not.toBe('');
    // A reunião de validação passou de 07/12 para 21/12 (decisão do dono de 04/12): o plano da decisão 68 vem depois dela.
    expect(DECIDIDO.find((d) => d.numero === 68)!.texto).toMatch(/depois da validação de 21\/12\.$/);
    for (const d of DECIDIDO) expect(d.texto, `decisão ${d.numero}`).not.toMatch(/depois de 07\/12/);
    // Decisão 57: zerar contagem nunca apaga dado.
    expect(DECIDIDO.find((d) => d.numero === 57)!.texto).toMatch(/nunca apaga/);
    // Decisão 81 com as palavras do documento e a revisão da D22 (03/12): a ficha A vem pré-preenchida.
    expect(DECIDIDO.find((d) => d.numero === 81)!.texto).toMatch(
      /^O relatório mensal vem pré-preenchido com as formações do sistema; o coordenador confere e justifica\. Revista em 03\/12 \(D22\): a ficha A/,
    );
  });

  test('o Comitê: a SPE confere e abre o Comitê, publica em lote e convoca o extraordinário (PR D e decisão 41); a pesquisa é do município (51, revista pela S10)', () => {
    expect(QUEM_VE.comite.quem.spe.nota).toMatch(/"Conferi: abrir o Comitê".*publica o Semáforo em lote; convoca o extraordinário/);
    // Decisão 51, revista em 02/12 (S10): a pesquisa é do município.
    expect(QUEM_VE.pesquisa.aviso).toMatch(/Cada articulador do município responde por link, sem conta, uma vez por ciclo/);
  });

  test('pesquisa: quem abre a Ficha (a Gerente Operacional e a Líder do NFP também) vê as respostas, com quem respondeu, na aba Pesquisas', () => {
    const { quem, aviso } = QUEM_VE.pesquisa;
    for (const p of ['operacional', 'lider', 'diretoria'] as const) {
      expect(quem[p], p).toMatchObject({ faz: 've', foraDaTela: true });
      expect(quem[p].nota, p).toMatch(/com quem respondeu, na aba Pesquisas da Ficha/);
    }
    expect(aviso).toMatch(/a Gerente Operacional, a Líder do NFP e a Diretoria veem as respostas, com quem respondeu, na aba Pesquisas da Ficha/);
  });

  test('Tela 11, as Configurações do Semáforo (07/12, segue o d3 p19): a SPE e a Gerente Operacional editam', () => {
    const { titulo, quem, aviso } = QUEM_VE.administracao;
    expect(titulo).toBe('Configurações do Semáforo');
    expect(quem.spe.faz).toBe('aplica');
    expect(quem.operacional).toEqual({ faz: 'aplica', nota: '07/12: segue o documento' });
    expect(quem.superusuario.faz).toBe('aplica');
    for (const p of ['pedagogica', 'lider', 'coordenador', 'comercial', 'diretoria'] as const) expect(quem[p].faz, p).toBe('nada');
    expect(aviso).toBe('Na versão real, quem vê esta tela: SPE, Gerente Operacional e superusuários.');
  });

  test('Configurações do ICA (decisão do dono de 03/12/2026): o nome da tela de pesos e faixas', () => {
    expect(QUEM_VE.pesos.titulo).toBe('Configurações do ICA');
    expect(QUEM_VE.pesos.aviso).toBe('Na versão real, quem vê esta tela: SPE e superusuários.');
  });

  test('decisão 87: os cargos na Integra se chamam Gerente Operacional e Gerente Pedagógica', () => {
    expect(PAPEIS.find((p) => p.chave === 'operacional')).toMatchObject({ nome: 'Gerente Operacional', naFrase: 'Gerente Operacional' });
    expect(PAPEIS.find((p) => p.chave === 'pedagogica')).toMatchObject({ nome: 'Gerente Pedagógica', naFrase: 'Gerentes Pedagógicas' });
    for (const d of DECIDIDO) expect(d.texto, `decisão ${d.numero}`).not.toMatch(/gestora técnica|gestora operacional/i);
    // A 87 manteve a gerência: a decisão 19 continua com o nome dela (Gestão Operacional); o cargo é Gerente Operacional.
    const d19 = DECIDIDO.find((d) => d.numero === 19)!.texto;
    expect(d19).toMatch(/^A SPE e a Gestão Operacional são duas gerências/);
    expect(d19).toMatch(/A Gerente Operacional não mexe em pesos/);
    for (const d of DECIDIDO.filter((x) => x.numero !== 19)) expect(d.texto, `decisão ${d.numero}`).not.toMatch(/Gestão Operacional/);
  });

  test('Tela 3 (d3 p18 e matriz da p5): o painel é de cada gestora de referência; as outras veem as tarefas por fora', () => {
    const { quem, aviso } = QUEM_VE.gestora;
    expect(aviso).toMatch(/^Na versão real, quem vê esta tela: Gerentes Pedagógicas e superusuários\. /);
    expect(aviso).toMatch(/Cada gestora de referência vê o painel da própria carteira/);
    expect(quem.pedagogica.faz).toBe('registra');
    for (const p of ['spe', 'operacional', 'lider'] as const) expect(quem[p], p).toMatchObject({ faz: 've', foraDaTela: true });
    expect(quem.coordenador.faz).toBe('nada');
    expect(quem.diretoria).toMatchObject({ faz: 've', foraDaTela: true });
  });

  test('Tarefas (X-01, d3 p4, p5 e p14): a SPE e a Gerente Operacional cancelam; as gestoras registram as suas; a Líder vê na Ficha', () => {
    const { quem, aviso } = QUEM_VE.tarefas;
    expect(quem.spe).toMatchObject({ faz: 'aplica' });
    expect(quem.spe.nota).toMatch(/cancela com justificativa/);
    // d3 p14, regra 3, com o perfil único "SPE e gestora operacional" do d3 p4: as duas cancelam.
    expect(quem.operacional.faz).toBe('aplica');
    expect(quem.operacional.nota).toMatch(/cancela com justificativa/);
    expect(aviso).toMatch(/Cancelar é da SPE e da Gerente Operacional, o mesmo perfil/);
    expect(QUEM_VE.gestora.quem.spe.nota).toMatch(/só ela e a Gerente Operacional cancelam/);
    expect(quem.pedagogica.faz).toBe('registra');
    expect(quem.pedagogica.nota).toMatch(/\(decisão 36, revista em 04\/12\) e a observação de formação \(d3 p14\)/);
    // d3 p4: na versão real, ela registra só nos municípios dos projetos e coordenadores sob a gestão dela.
    expect(quem.pedagogica.nota).toMatch(/projetos e coordenadores sob a gestão dela/);
    expect(QUEM_VE.gestora.quem.pedagogica.nota).toMatch(/projetos e coordenadores sob a gestão dela/);
    expect(quem.lider).toMatchObject({ faz: 've', foraDaTela: true });
    // d3 p5, "E (suas)": o coordenador registra as dele, nas telas dele.
    expect(quem.coordenador).toMatchObject({ faz: 'registra', foraDaTela: true });
    expect(quem.comercial.faz).toBe('nada');
    expect(quem.diretoria).toEqual(quem.lider);
    expect(aviso).toMatch(/^Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas e superusuários\./);
  });

  test('decisões 67 e 90 (revistas em 04/12): a Diretoria segue a Líder; a Gerente Operacional vê os painéis e o momento reservado', () => {
    for (const t of ['painel', 'coordenador', 'gerencias'] as ChaveTela[]) {
      expect(QUEM_VE[t].quem.operacional, t).toEqual({ faz: 've', decisao: 90 });
      expect(QUEM_VE[t].quem.diretoria, t).toMatchObject({ faz: 've' });
    }
    expect(QUEM_VE.comite.quem.diretoria).toEqual({ faz: 've', nota: 'só lê (D4)' });
    expect(QUEM_VE.municipio.quem.operacional).toMatchObject({ faz: 've' });
    expect(QUEM_VE.municipio.quem.operacional.nota).toMatch(/inclusive o momento reservado/);
    expect(QUEM_VE.municipio.quem.operacional.decisao).toBeUndefined();
    expect(QUEM_VE.painel.aviso).toBe(
      'Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas, Líder do NFP, Diretoria e superusuários.',
    );
    expect(QUEM_VE.pesos.quem.operacional.faz).toBe('nada');
  });

  test('decisões 62 e 78, revistas em 04/12: o momento reservado, só a gestora de referência, a SPE, a Gerente Operacional, a Líder e a Diretoria', () => {
    const { quem } = QUEM_VE.municipio;
    expect(quem.lider).toMatchObject({ faz: 've', decisao: 78 });
    expect(quem.lider.nota).toMatch(/momento reservado/);
    expect(quem.pedagogica.nota).toMatch(/o momento reservado, só a gestora de referência do município/);
    expect(quem.pedagogica.decisao).toBe(62);
    expect(quem.spe.nota).toMatch(/inclusive o momento reservado/);
    // "Ninguém mais": cada papel da matriz, um por um.
    expect(quem.operacional.nota).toMatch(/inclusive o momento reservado/);
    for (const p of ['coordenador', 'formador', 'comercial'] as const) expect(quem[p].faz, p).toBe('nada');
    // A Diretoria segue a Líder do NFP (decisão do dono de 04/12/2026).
    expect(quem.diretoria).toEqual(quem.lider);
    // O superusuário vê a ficha; ler o momento reservado fica para o dia 21 (P13).
    expect(quem.superusuario).toMatchObject({ faz: 've', aberta: 'P13' });
    expect(quem.superusuario.nota).toMatch(/momento reservado/);
    const conferidos = ['spe', 'lider', 'pedagogica', 'operacional', 'coordenador', 'formador', 'comercial', 'diretoria', 'superusuario'];
    expect(PAPEIS.map((p) => p.chave)).toEqual(expect.arrayContaining(conferidos));
    expect(PAPEIS).toHaveLength(conferidos.length);
    // O aviso da Ficha do município diz quem lê o momento reservado (a tela mostra as queixas do momento reservado).
    expect(QUEM_VE.municipio.aviso).toMatch(
      /O momento reservado só é lido pela gestora de referência do município, pela SPE, pela Gerente Operacional, pela Líder do NFP e pela Diretoria \(d3 p4 e p5; decisões 62 e 78, revistas em 04\/12\)\./,
    );
    // A "gestora principal e compartilhada" saiu (decisão do dono de 04/12): só o texto original da decisão 62 a cita.
    const textos = [
      ...DECIDIDO.filter((d) => d.numero !== 62).map((d) => d.texto),
      ...TELAS.flatMap((t) => [QUEM_VE[t].aviso, ...PAPEIS.map((p) => QUEM_VE[t].quem[p.chave].nota ?? '')]),
    ];
    for (const texto of textos) expect(texto).not.toMatch(/principal e compartilhada|gestora de referência principal do município/);
  });

  test('a Gerente Operacional recebe alertas do ICA (dado incompleto, dado improvável, projeto sem coordenador): vê a tela', () => {
    expect(QUEM_VE.alertas.quem.operacional.faz).toBe('ve');
    expect(QUEM_VE.alertas.quem.operacional.nota).toMatch(/dado incompleto, dado improvável e projeto sem coordenador/);
    expect(QUEM_VE.alertas.aviso).toMatch(/^Na versão real, quem vê esta tela: SPE, Gerente Operacional, /);
  });

  test('decisões 69, 73 e 91: alerta de Sobrecarga para a Líder; link da pesquisa pela gestora; deslocamento pela ficha', () => {
    // A decisão 69 cobre só a Sobrecarga; o alerta de coordenador sem municípios também vai para ela (ica/calculo.ts).
    expect(QUEM_VE.alertas.quem.lider.nota).toBe('recebe o alerta de Sobrecarga (decisão 69) e o de coordenador sem municípios');
    expect(QUEM_VE.alertas.quem.lider.decisao).toBeUndefined();
    expect(QUEM_VE.pesquisa.quem.pedagogica.decisao).toBe(73);
    expect(QUEM_VE.pesquisa.quem.coordenador.nota).toMatch(/nunca gera o link/);
    expect(QUEM_VE.deslocamento.quem.pedagogica.decisao).toBe(91);
    // A Diretoria segue a Líder (decisão do dono de 04/12/2026): vê o tempo fora da tela.
    expect(QUEM_VE.deslocamento.quem.diretoria).toMatchObject({ faz: 've', foraDaTela: true });
    expect(QUEM_VE.deslocamento.aviso.split('.')[0]).not.toMatch(/Diretoria/);
  });
});
