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
  'ocorrencia',
  'ocorrencias',
  'administracao',
  'rede',
  'pedagogica',
];

describe('quem vê cada tela na versão real', () => {
  test('decisão do dono de 03/12/2026: a Líder do NFP e a Diretoria ficam fora de toda tela do ICA', () => {
    for (const t of TELAS_ICA) {
      const { quem, aviso } = QUEM_VE[t];
      expect(quem.diretoria.faz, t).toBe('nada');
      expect(quem.lider.faz === 'nada' || quem.lider.foraDaTela === true, t).toBe(true);
      expect(aviso, t).not.toMatch(/Líder do NFP|Diretoria/);
    }
    expect(QUEM_VE.painel.quem.lider.nota).toMatch(/marca de cargo/);
  });

  test('tem as 8 telas do ICA, as 14 do Semáforo, o Deslocamento e a DFF, nessa ordem', () => {
    expect(TELAS).toEqual([...TELAS_ICA, ...TELAS_SEMAFORO, 'deslocamento', 'dff']);
    for (const t of TELAS_ICA) expect(QUEM_VE[t].modulo).toBe('ICA');
    for (const t of TELAS_SEMAFORO) expect(QUEM_VE[t].modulo).toBe('Semáforo');
    expect(QUEM_VE.deslocamento.modulo).toBe('Deslocamento');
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

  test('decisão 21: o coordenador não vê nenhuma tela do ICA nem da Integra no Semáforo', () => {
    for (const t of [...TELAS_ICA, 'comite', 'municipio', 'gestora', 'pesquisa', 'lider', 'rede', 'pedagogica'] as ChaveTela[]) {
      expect(QUEM_VE[t].quem.coordenador.faz, t).toBe('nada');
      expect(QUEM_VE[t].aviso, t).not.toMatch(/coordenador/i);
    }
    expect(QUEM_VE['ciclo-coordenador'].quem.coordenador.faz).toBe('registra');
    expect(QUEM_VE['ciclo-coordenador'].aviso).toMatch(/tela à parte/);
  });

  test('quem registra por fora (tela à parte) não entra em "quem vê esta tela"', () => {
    const { aviso } = QUEM_VE['ciclo-coordenador'];
    const quemVe = aviso.split('.')[0]!;
    // d3 p05: a SPE e a Gerente Operacional dividem a coluna "SPE / Oper." (V no relatório do ciclo do coordenador).
    expect(quemVe).toBe('Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas e superusuários');
    expect(aviso).toMatch(/O coordenador registra e envia o relatório do ciclo numa tela à parte do sistema, fora da Integra/);
    for (const t of TELAS) {
      // O Relacionamento só entra em "quem vê esta tela" nas telas dele: a Tela 8 e "Minhas ocorrências".
      const quemVeAqui = QUEM_VE[t].aviso.split('.')[0]!;
      if (t === 'ocorrencia' || t === 'ocorrencias') expect(quemVeAqui).toMatch(/Relacionamento/);
      else expect(quemVeAqui, t).not.toMatch(/Relacionamento|Comercial/);
      expect(QUEM_VE[t].aviso.match(/Na versão real/g), t).toHaveLength(1);
    }
  });

  test('Tela 5 e Municípios (V2 p4, "Cor sugerida / publicada"): todos veem; a gestora de referência, só a carteira', () => {
    const { titulo, quem, aviso } = QUEM_VE.rede;
    expect(titulo).toBe('Semáforo · visão geral da rede e Municípios');
    for (const p of ['spe', 'operacional', 'lider', 'superusuario'] as const) expect(quem[p].faz, p).toBe('ve');
    expect(quem.pedagogica).toMatchObject({ faz: 've' });
    expect(quem.pedagogica.nota).toMatch(/gestora de referência, só a própria carteira/);
    expect(quem.coordenador).toEqual({ faz: 'nada', decisao: 21 });
    expect(aviso).toBe(
      'Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas, Líder do NFP e superusuários. A gestora de referência vê só a própria carteira (V2, p. 4).',
    );
  });

  test('decisão 20: no simulador a gestora pedagógica propõe e a SPE aplica; a Líder sai do ICA (03/12/2026)', () => {
    const { quem } = QUEM_VE.simulador;
    expect(quem.pedagogica.faz).toBe('propoe');
    expect(quem.spe.faz).toBe('aplica');
    expect(quem.lider.faz).toBe('nada');
    expect(quem.pedagogica.decisao).toBe(20);
  });

  test('decisão do dono de 03/12/2026: Simulador e Histórico seguem o ICA (Gerente Operacional e Gerentes Pedagógicas veem)', () => {
    const { historico, simulador } = QUEM_VE;
    expect(historico.quem.pedagogica.faz).toBe('ve');
    expect(historico.quem.operacional.faz).toBe('ve');
    expect(historico.aviso).not.toMatch(/Em aberto/);
    expect(simulador.quem.operacional.faz).toBe('ve');
    expect(simulador.aviso).toMatch(/Gerente Operacional/);
    // A P12 fica só com quem vê a Tela 4, pelo nome que ela tem desde o PR O-SPE (#2281).
    const p12 = PERGUNTAS_EM_ABERTO.find((p) => p.id === 'P12')!;
    expect(p12.porque).toMatch(/^Em 03\/12\/2026 o dono decidiu o Histórico: ele segue o ICA/);
    expect(p12.pergunta).toBe(
      'Quem vê os Indicadores para a SPE (Tela 4), além da SPE: a Gerente Operacional, a gestora pedagógica e a Líder do NFP?',
    );
    for (const texto of [p12.pergunta, p12.porque]) expect(texto).not.toMatch(/Indicadores da Líder/);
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

  test('Tela 8 (V2 p4, objeto Ocorrências): o Relacionamento e a gestora de referência registram; os outros veem na Ficha', () => {
    const { quem, aviso } = QUEM_VE.ocorrencia;
    expect(quem.pedagogica.faz).toBe('registra');
    expect(quem.pedagogica.nota).toMatch(/revê o tipo/);
    for (const p of ['spe', 'operacional', 'lider'] as const) expect(quem[p], p).toMatchObject({ faz: 've', foraDaTela: true });
    expect(quem.coordenador.faz).toBe('nada');
    expect(aviso.split('.')[0]).toBe('Na versão real, quem vê esta tela: Gerentes Pedagógicas, Relacionamento e superusuários');
    expect(aviso).toMatch(/veem as ocorrências na Ficha do município/);
    expect(aviso).toMatch(/A decisão 22 \(registro por link, sem conta\) caiu no plano de 02\/12/);
  });

  test('"Minhas ocorrências" (X-03): só o Relacionamento e o superusuário; a gestora de referência vê as dela na zona 5 da Tela 8', () => {
    const { quem, aviso } = QUEM_VE.ocorrencias;
    expect(quem.comercial.faz).toBe('ve');
    expect(quem.pedagogica).toMatchObject({ foraDaTela: true });
    expect(quem.pedagogica.nota).toMatch(/as que registrou, na zona 5 da Tela 8/);
    expect(aviso.split('.')[0]).toBe('Na versão real, quem vê esta tela: Relacionamento e superusuários');
  });

  test('Tela 9 (V2 p. 4): só a gestora de referência registra; a Gerente Operacional não lê o momento reservado', () => {
    const { quem, aviso } = QUEM_VE.escuta;
    expect(quem.pedagogica.faz).toBe('registra');
    for (const p of ['spe', 'operacional', 'lider'] as const) expect(quem[p].faz, p).toBe('ve');
    expect(quem.operacional).toMatchObject({ nota: 'só a ata; não lê o momento reservado', decisao: 19 });
    // V2 p. 4, "V (parte)": o coordenador vê a parte da ata de que participou, fora desta tela.
    expect(quem.coordenador).toMatchObject({ faz: 've', foraDaTela: true });
    expect(quem.coordenador.nota).toMatch(/só a parte da ata de que participou.*nunca o momento reservado/);
    // Decisão 62: a escuta só na própria carteira; o momento reservado, só a gestora de referência principal.
    expect(quem.pedagogica).toMatchObject({ faz: 'registra', decisao: 62 });
    expect(quem.pedagogica.nota).toMatch(/escuta só na própria carteira; o momento reservado, só a gestora de referência principal/);
    expect(quem.superusuario).toMatchObject({ faz: 've', aberta: 'P13' });
    expect(aviso.split('.')[0]).toBe(
      'Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas, Líder do NFP e superusuários',
    );
    expect(aviso).toMatch(/\(decisões 62 e 78\)\.$/);
  });

  test('o que ainda está em aberto aparece no aviso como "em aberto"', () => {
    // Decisão 67: a Diretoria não entra na Integra; o Painel não tem mais nada em aberto.
    expect(QUEM_VE.painel.quem.diretoria).toEqual({ faz: 'nada', decisao: 67 });
    expect(QUEM_VE.painel.aviso).not.toMatch(/Em aberto/);
    // P1 fica só com "quem é quem". A Líder no Comitê (antiga P11) foi fechada pela D4 do plano de 02/12: só lê.
    expect(QUEM_VE.comite.quem.lider).toEqual({ faz: 've', nota: 'só lê (D4)' });
    expect(QUEM_VE.comite.quem.pedagogica).toEqual({ faz: 've', nota: 'participa do Comitê e só lê (D4)' });
    expect(QUEM_VE.comite.aviso).not.toMatch(/Em aberto/);
    // O Histórico segue o ICA (decisão do dono de 03/12/2026): a gestora pedagógica vê, e a Líder sai com a marca de
    // cargo. Na P12 fica só quem vê a Tela 4 (teste dela, abaixo).
    expect(QUEM_VE.historico.quem.pedagogica.faz).toBe('ve');
    expect(QUEM_VE.historico.quem.lider.faz).toBe('nada');
    expect(PERGUNTAS_EM_ABERTO.find((p) => p.id === 'P12')!.porque).toMatch(/Em 03\/12\/2026 o dono decidiu o Histórico: ele segue o ICA/);
    // Decisão 93 diz "a gerente", sem dizer qual: a célula da gestora pedagógica não leva o selo dela.
    // Quem faz a observação de formação está em aberto (P14, o mesmo ponto do cartão "Observação de formação do
    // amarelo"): o PDF do Semáforo diz a gestora pedagógica na coleta 6 e outra coisa na seção 5; o plano de 02/12
    // (pergunta 3) só diz onde a observação nasce (no sistema, na Tela 6).
    const dff = QUEM_VE.dff.quem.pedagogica;
    expect(dff).toMatchObject({ aberta: 'P14' });
    expect(dff.faz).toBeUndefined();
    expect(dff.decisao).toBeUndefined();
    expect(dff.nota).toMatch(/coleta 6/);
    expect(dff.nota).not.toMatch(/PDI/);
    expect(QUEM_VE.dff.aviso).toMatch(/a gerente confirma, acrescenta ou tira \(decisão 93\)/);
  });

  test('Tela 4 · Indicadores para a SPE: além da SPE, quem vê fica em aberto (P12), porque os documentos se contradizem', () => {
    const { titulo, quem, aviso } = QUEM_VE.lider;
    expect(titulo).toBe('Indicadores para a SPE');
    expect(quem.spe.faz).toBe('ve');
    // O V2 10.5 diz "Público: SPE"; o V2 p. 4 diz que a Líder consulta os painéis. Mudar quem vê é mudança de poder:
    // sem o OK do dono, nenhuma das três ganha nem perde a tela.
    for (const p of ['operacional', 'pedagogica', 'lider'] as const) {
      expect(quem[p], p).toMatchObject({ aberta: 'P12' });
      expect(quem[p].faz, p).toBeUndefined();
    }
    expect(quem.lider.nota).toMatch(/V2 10\.5.*V2 p\. 4/);
    expect(quem.coordenador).toEqual({ faz: 'nada', decisao: 21 });
    expect(aviso).toBe(
      'Na versão real, quem vê esta tela: SPE e superusuários. Em aberto, para decidir no dia 7: Gerente Operacional, Gerentes Pedagógicas e Líder do NFP.',
    );
    expect(PERGUNTAS_EM_ABERTO.find((p) => p.id === 'P12')!.pergunta).toMatch(/Indicadores para a SPE \(Tela 4\)/);
    // A prova mais direta: o menu da tabela 10.1 do V2 (p. 16). Quem vê continua em aberto até o OK do dono.
    const menu = /V2 10\.1 \(p\. 16\): o menu da SPE e da gestora operacional tem "Indicadores para a SPE"; os da Líder e da gestora pedagógica não têm/;
    expect(PERGUNTAS_EM_ABERTO.find((p) => p.id === 'P12')!.porque).toMatch(menu);
    expect(quem.operacional.nota).toMatch(menu);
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

  test('Deslocamento: gestoras pedagógicas e Líder do NFP veem o tempo pela ficha do ICA, não por esta tela', () => {
    const { quem, aviso } = QUEM_VE.deslocamento;
    expect(quem.pedagogica.faz).toBe('ve');
    expect(quem.lider.faz).toBe('ve');
    expect(aviso.split('.')[0]).toBe('Na versão real, quem vê esta tela: SPE e superusuários');
    expect(aviso).toMatch(
      /Gerentes Pedagógicas veem o tempo de cada município pela ficha do ICA \(a Líder do NFP também, até sair do ICA; decisão do dono de 03\/12\/2026\)/,
    );
    // A Líder sai do ICA (decisão do dono de 03/12/2026): a célula dela diz isso.
    // Se ela continua vendo pela ficha depois de sair do ICA está em aberto no cartão da trava, não decidido aqui.
    expect(quem.lider.nota).toMatch(
      /^hoje vê o tempo de cada município pela ficha do ICA; quando sair do ICA, se continua vendo está em aberto \(cartão "ICA só para a SPE e as gerentes; Pesos e Comparativo só para a SPE"\)$/,
    );
  });

  test('as perguntas em aberto do mapa estão todas listadas, e toda pergunta citada numa tela existe', () => {
    const ids = PERGUNTAS_EM_ABERTO.map((p) => p.id);
    // Respondidas em 26/11: P2 (decisão 90), P3 (68), P6 (61 a 64 e 66), P8a (92 e 93), P8b (67), P9 (87), P10 (89).
    // P12 e P13: pontos que as decisões de 26/11 não responderam (a gestora pedagógica no Histórico, e quem vê a Tela 4;
    // o superusuário diante do "ninguém mais" da decisão 78). A P11 (a Líder no Comitê) saiu com a D4.
    // P14: quem faz a observação de formação (o PDF do Semáforo diz uma coisa na seção 5 e outra na coleta 6).
    expect(ids).toEqual(['P1', 'P12', 'P13', 'P14']);
    expect(PERGUNTAS_EM_ABERTO[0]!.pergunta).toMatch(/quem é a Líder do NFP\?$/);
    expect(PERGUNTAS_EM_ABERTO[0]!.pergunta).not.toMatch(/marca/);
    // Toda pergunta em aberto aparece em pelo menos uma célula, menos a P1 (quem é quem).
    for (const id of ['P12', 'P13', 'P14']) {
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
    // A decisão 19 só fala de pesos e do momento reservado; quem grava o remanejamento na carteira está em aberto.
    expect(QUEM_VE.simulador.quem.operacional.decisao).toBeUndefined();
    expect(QUEM_VE.simulador.quem.operacional.nota).toMatch(/Quem grava na carteira o remanejamento aplicado\?/);
    // A decisão 94 (a observação fica na DFF) caiu no plano de 02/12, pergunta 3: a observação nasce no sistema.
    // Desde o Desenho V3 novo (d3 p05), a gestora pedagógica lê e reabre o relatório do ciclo (Tela 6).
    const relatorio = QUEM_VE['ciclo-coordenador'].quem.pedagogica;
    expect(relatorio.decisao).toBeUndefined();
    expect(relatorio.nota).toMatch(/é a única que reabre um relatório enviado \(Tela 6\)/);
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
    // A decisão 94 caiu no plano de 02/12 (pergunta 3): sem o selo verde de "Decidido"; a queda fica no cartão e na P14.
    expect(numeros).not.toContain(94);
    for (const d of DECIDIDO) expect(d.texto.trim(), `decisão ${d.numero}`).not.toBe('');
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
    for (const p of ['operacional', 'lider'] as const) {
      expect(quem[p], p).toMatchObject({ faz: 've', foraDaTela: true });
      expect(quem[p].nota, p).toMatch(/com quem respondeu, na aba Pesquisas da Ficha/);
    }
    expect(aviso).toMatch(/a Gerente Operacional e a Líder do NFP veem as respostas, com quem respondeu, na aba Pesquisas da Ficha/);
  });

  test('Tela 11, as Configurações do Semáforo (decisão do dono de 03/12/2026): só a SPE e os superusuários editam', () => {
    const { titulo, quem, aviso } = QUEM_VE.administracao;
    expect(titulo).toBe('Configurações do Semáforo');
    expect(quem.spe.faz).toBe('aplica');
    // O V2 (p. 4 e 10.8) dava a edição também à gestora operacional; o ponto fica em "Para validar".
    expect(quem.operacional.faz).toBe('nada');
    expect(quem.operacional.nota).toMatch(/V2/);
    expect(quem.superusuario.faz).toBe('aplica');
    for (const p of ['pedagogica', 'lider', 'coordenador', 'comercial', 'diretoria'] as const) expect(quem[p].faz, p).toBe('nada');
    expect(aviso).toBe('Na versão real, quem vê esta tela: SPE e superusuários.');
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

  test('Tela 3 (V2 10.4 e matriz da p. 4): o painel é de cada gestora de referência; as outras veem as tarefas por fora', () => {
    const { quem, aviso } = QUEM_VE.gestora;
    expect(aviso).toMatch(/^Na versão real, quem vê esta tela: Gerentes Pedagógicas e superusuários\. /);
    expect(aviso).toMatch(/Cada gestora de referência vê o painel da própria carteira/);
    expect(quem.pedagogica.faz).toBe('registra');
    for (const p of ['spe', 'operacional', 'lider'] as const) expect(quem[p], p).toMatchObject({ faz: 've', foraDaTela: true });
    expect(quem.coordenador.faz).toBe('nada');
    expect(quem.diretoria.faz).toBe('nada');
  });

  test('Tarefas (X-01, V2 p4 e p14): só a SPE cancela; as gestoras registram as suas; a Líder vê na Ficha', () => {
    const { quem, aviso } = QUEM_VE.tarefas;
    expect(quem.spe).toMatchObject({ faz: 'aplica' });
    expect(quem.spe.nota).toMatch(/cancela com justificativa/);
    // V2 p14, regra 3: o cancelamento é da SPE; a linha da Tela 3 diz o mesmo.
    expect(quem.operacional.faz).toBe('ve');
    expect(quem.operacional.nota).toMatch(/cancelar é só da SPE/);
    // Na demonstração, a SPE e a Gerente Operacional são um perfil só: o aviso explica o Cancelar que aparece.
    expect(aviso).toMatch(/o perfil "SPE e gestora operacional" mostra o Cancelar das duas/);
    expect(QUEM_VE.gestora.quem.spe.nota).toMatch(/só ela cancela/);
    expect(quem.pedagogica.faz).toBe('registra');
    expect(quem.pedagogica.nota).toMatch(/as do vermelho \(decisão 36\) e a observação de formação \(V2 p14\)/);
    // V2 p4: na versão real, ela registra só nos municípios dos projetos e coordenadores sob a gestão dela.
    expect(quem.pedagogica.nota).toMatch(/projetos e coordenadores sob a gestão dela/);
    expect(QUEM_VE.gestora.quem.pedagogica.nota).toMatch(/projetos e coordenadores sob a gestão dela/);
    expect(quem.lider).toMatchObject({ faz: 've', foraDaTela: true });
    expect(quem.coordenador.faz).toBe('nada');
    expect(quem.comercial.faz).toBe('nada');
    expect(quem.diretoria).toEqual({ faz: 'nada', decisao: 67 });
    expect(aviso).toMatch(/^Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas e superusuários\./);
  });

  test('decisões 67 e 90: a Diretoria não entra; a Gerente Operacional vê os painéis, nunca o momento reservado', () => {
    for (const t of ['painel', 'coordenador', 'gerencias'] as ChaveTela[]) {
      expect(QUEM_VE[t].quem.operacional, t).toEqual({ faz: 've', decisao: 90 });
      expect(QUEM_VE[t].quem.diretoria, t).toEqual({ faz: 'nada', decisao: 67 });
    }
    expect(QUEM_VE.comite.quem.diretoria).toEqual({ faz: 'nada', decisao: 67 });
    expect(QUEM_VE.municipio.quem.operacional).toEqual({ faz: 've', nota: 'nunca o momento reservado', decisao: 90 });
    expect(QUEM_VE.painel.aviso).toBe(
      'Na versão real, quem vê esta tela: SPE, Gerente Operacional, Gerentes Pedagógicas e superusuários.',
    );
    expect(QUEM_VE.pesos.quem.operacional.faz).toBe('nada');
  });

  test('decisões 62 e 78: o momento reservado, só a gestora de referência principal, a Líder do NFP e a SPE', () => {
    const { quem } = QUEM_VE.municipio;
    expect(quem.lider).toMatchObject({ faz: 've', decisao: 78 });
    expect(quem.lider.nota).toMatch(/momento reservado/);
    expect(quem.pedagogica.nota).toMatch(/só a gestora de referência principal/);
    expect(quem.pedagogica.decisao).toBe(62);
    expect(quem.spe.nota).toMatch(/inclusive o momento reservado/);
    // "Ninguém mais": cada papel da matriz, um por um.
    expect(quem.operacional.nota).toMatch(/nunca o momento reservado/);
    for (const p of ['coordenador', 'comercial', 'diretoria'] as const) expect(quem[p].faz, p).toBe('nada');
    // O superusuário vê a ficha; ler o momento reservado fica para o dia 7 (P13).
    expect(quem.superusuario).toMatchObject({ faz: 've', aberta: 'P13' });
    expect(quem.superusuario.nota).toMatch(/momento reservado/);
    const conferidos = ['spe', 'lider', 'pedagogica', 'operacional', 'coordenador', 'comercial', 'diretoria', 'superusuario'];
    expect(PAPEIS.map((p) => p.chave)).toEqual(expect.arrayContaining(conferidos));
    expect(PAPEIS).toHaveLength(conferidos.length);
    // O aviso da Ficha do município diz quem lê o momento reservado (a tela mostra as queixas do momento reservado).
    expect(QUEM_VE.municipio.aviso).toMatch(
      /O momento reservado só é lido pela gestora de referência principal do município, pela Líder do NFP e pela SPE \(decisões 62 e 78\)\./,
    );
  });

  test('a Gerente Operacional recebe alertas do ICA (dado incompleto, dado improvável, projeto sem coordenador): vê a tela', () => {
    expect(QUEM_VE.alertas.quem.operacional.faz).toBe('ve');
    expect(QUEM_VE.alertas.quem.operacional.nota).toMatch(/dado incompleto, dado improvável e projeto sem coordenador/);
    expect(QUEM_VE.alertas.aviso).toMatch(/^Na versão real, quem vê esta tela: SPE, Gerente Operacional, /);
  });

  test('decisões 69, 73 e 91: alerta de Sobrecarga para a Líder; link da pesquisa pela gestora; deslocamento pela ficha', () => {
    // A decisão 69 cobre só a Sobrecarga; o alerta de coordenador sem municípios também vai para ela (ica/calculo.ts).
    // Ela sai do ICA (03/12/2026): recebe os alertas fora da tela, e o aviso da tela não a cita.
    expect(QUEM_VE.alertas.quem.lider).toMatchObject({ faz: 've', foraDaTela: true });
    expect(QUEM_VE.alertas.aviso).not.toMatch(/Líder do NFP/);
    expect(QUEM_VE.alertas.quem.lider.decisao).toBeUndefined();
    expect(QUEM_VE.alertas.quem.lider.nota).toMatch(/Sobrecarga \(decisão 69\)/);
    // Se ela continua recebendo depois de sair do ICA está em aberto no cartão da trava: a célula não dá como decidido.
    expect(QUEM_VE.alertas.quem.lider.nota).toMatch(
      /^hoje recebe .*; se continua recebendo depois de sair do ICA está em aberto \(cartão "ICA só para a SPE e as gerentes; Pesos e Comparativo só para a SPE"\)$/,
    );
    expect(QUEM_VE.alertas.quem.lider.nota).toMatch(/sem municípios/);
    expect(QUEM_VE.pesquisa.quem.pedagogica.decisao).toBe(73);
    expect(QUEM_VE.pesquisa.quem.coordenador).toMatchObject({ faz: 'nada', decisao: 73 });
    expect(QUEM_VE.deslocamento.quem.pedagogica.decisao).toBe(91);
    expect(QUEM_VE.deslocamento.quem.lider.decisao).toBe(91);
  });
});
