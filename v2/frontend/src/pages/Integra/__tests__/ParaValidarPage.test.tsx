/** "Para validar no dia 21": sugestões dos PDFs, pontos em aberto da ata, o que já foi respondido, origem e destino dos dados. */
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import ParaValidarPage from '../ParaValidarPage';
import { contarNomesReais, guardaDeNomesReaisAtiva } from './nomesReais';

function renderizar(): void {
  render(
    <MemoryRouter>
      <ParaValidarPage />
    </MemoryRouter>,
  );
}

/** O item (article) cujo título casa com o texto. Os cartões da matriz "Quem vê o quê" (h5) repetem nomes de tela e ficam de fora. */
async function item(titulo: RegExp): Promise<HTMLElement> {
  const titulos = (await screen.findAllByRole('heading', { name: titulo })).filter((h) => h.tagName !== 'H5');
  expect(titulos, String(titulo)).toHaveLength(1);
  return titulos[0]!.closest('article, li') as HTMLElement;
}

/** O cartão de título exato (h4), em qualquer parte da pauta. */
async function cartao(titulo: string): Promise<HTMLElement> {
  const titulos = (await screen.findAllByRole('heading', { level: 4, name: titulo })).filter((h) => h.tagName !== 'H5');
  expect(titulos, titulo).toHaveLength(1);
  return titulos[0]!.closest('article') as HTMLElement;
}

/**
 * O cartão já respondido (D0, releitura do d3 de 04/12): o selo é a fonte (a página do d3 ou a decisão do dono), e o
 * par "Para decidir" vira "Decidido".
 */
async function respondido(titulo: RegExp, fonte: string): Promise<HTMLElement> {
  const artigo = await item(titulo);
  expect(within(artigo).getByText(fonte), String(titulo)).toBeInTheDocument();
  expect(within(artigo).getAllByRole('term').map((t) => t.textContent), String(titulo)).toEqual(['O que dizem', 'Como o protótipo resolveu', 'Decidido']);
  expect(within(artigo).queryByText('Para decidir'), String(titulo)).not.toBeInTheDocument();
  return artigo;
}

describe('Para validar no dia 21', { timeout: 60000 }, () => {
  test('título, as partes e o índice que leva a elas', async () => {
    renderizar();
    // A reunião de validação passou de 07/12 para 21/12/2026 (decisão do dono de 04/12); o "hoje" da demonstração fica 07/12.
    expect(await screen.findByRole('heading', { level: 1, name: 'Para validar no dia 21' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/Pauta da reunião de validação de 21\/12\/2026 \(era 07\/12/);
    expect(document.body).not.toHaveTextContent(/validar no dia 7|decidir no dia 7|reunião de validação de 07\/12/);
    // D6 (S21): os cartões da pauta citam o d3 pela página ("d3 pN"), e não o documento V2 de 02/12.
    for (const parte of ['Sugestões e pontos em aberto', 'Já respondido (documento ou dono)']) {
      expect(screen.getByRole('heading', { level: 2, name: parte }).closest('section'), parte).not.toHaveTextContent(/\bV2\b/);
    }
    const partes = ['Sugestões e pontos em aberto', 'Já respondido (documento ou dono)', 'De onde virá cada dado', 'Para quem vai cada resultado'];
    const indice = screen.getByRole('navigation', { name: 'Nesta página' });
    for (const parte of partes) {
      const h2 = screen.getByRole('heading', { level: 2, name: parte });
      expect(within(indice).getByRole('link', { name: parte })).toHaveAttribute('href', `#${h2.id}`);
    }
    expect(screen.getByRole('link', { name: 'Voltar para a Integra' })).toHaveAttribute('href', '/integra');
  });

  test('pedido do dono (03/12/2026): a v5 saiu, e nenhum texto diz "proposta v5"', async () => {
    renderizar();
    expect(await screen.findByRole('heading', { level: 1, name: 'Para validar no dia 21' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/proposta v5/i);
    expect(document.body).toHaveTextContent(/não estavam na primeira proposta/);
    // "Carga" no lugar de "estrato" em todo texto visível.
    expect(document.body).not.toHaveTextContent(/estrato/i);
    expect(await item(/sem municípios entra na conta de .Capacidade disponível/i)).toHaveTextContent(/fora das faixas de carga/);
  });

  test('cada ponto em aberto da ata e cada conflito com o PDF, com como o protótipo resolveu', async () => {
    renderizar();
    const titulos = [
      /vai dirigindo/i,
      /município que não responde/i,
      /gestora de referência de cada município/i,
      /29 municípios/i,
      /que outras ferramentas/i,
      /parte subjetiva/i,
      /formadores que cada coordenador acompanhou/i,
      /coordenador vê a própria ficha/i,
      /quem aprova o remanejamento/i,
    ];
    for (const t of titulos) {
      const artigo = await item(t);
      expect(within(artigo).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    }
    expect(await item(/quem aprova o remanejamento/i)).toHaveTextContent(/consultiv/i);
  });

  test('revisão: sem municípios fora dos estratos, alerta de Sobrecarga a cada recálculo e acesso de hoje e da versão real', async () => {
    renderizar();
    const semMunicipios = await item(/sem municípios entra na conta de .Capacidade disponível/i);
    // 03/12: sem número que dependa do cadastro de municípios (com 0 inativos, o Painel mostra 6 com capacidade disponível).
    expect(semMunicipios).toHaveTextContent(/cartão próprio no Painel \(nos dados simulados, 1 dos 17\)/);
    expect(semMunicipios).not.toHaveTextContent(/5 com capacidade disponível/);
    expect(within(semMunicipios).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    const alerta = await item(/alerta de Sobrecarga: só quem entra/i);
    // Decisão 69: era "compara com o semestre anterior"; agora o alerta sai a cada recálculo.
    expect(alerta).toHaveTextContent(/a cada recálculo/);
    expect(alerta).not.toHaveTextContent(/semestre anterior/);
    const acesso = await respondido(/coordenador vê a própria ficha/i, 'Decidido (decisão 21)');
    // Decisão 67: a Diretoria não entra na Integra com login próprio; era "entra quando a gerência dela...".
    expect(acesso).not.toHaveTextContent(/Diretoria entra quando/);
    expect(acesso).toHaveTextContent(/a Diretoria não entra com login próprio \(decisão 67\)/);
    // Decisão de 04/12: a Diretoria segue a Líder do NFP e abre o ICA pelo vínculo na gerência Diretoria (D2, P1).
    expect(acesso).not.toHaveTextContent(/não precisa ser criada/);
    expect(acesso).toHaveTextContent(/A Diretoria segue a Líder do NFP e abre o ICA pelo vínculo na gerência Diretoria/);
    // Decisão 21 revista no Semáforo (d3 p4 e p17): o coordenador e o formador entram com login nas Telas 7.0 a 7.3.
    expect(acesso).toHaveTextContent(/Revista no Semáforo \(03\/12, D22; d3 p4 e p17\)/);
    expect(acesso).toHaveTextContent(/Equipe ou Gerente na gerência SPE/);
    // Decisões 87 e 68: a marca de cargo na Integra; aprovar eventos fica separado.
    expect(acesso).toHaveTextContent(/marca de cargo na Integra/);
    expect(acesso).toHaveTextContent(/decisão 68/);
  });

  test('trava do ICA (decisão do dono de 03/12/2026, revista em 04/12): quem abre e o que falta decidir', async () => {
    renderizar();
    const trava = await leitura(/^ICA só para a SPE e as gerentes; Pesos e Comparativo só para a SPE$/);
    expect(trava).toHaveTextContent(/Pedido do dono de 03\/12\/2026/);
    expect(trava).toHaveTextContent(/a SPE, as 5 gerentes da Superintendência, a Diretoria e os superusuários/);
    expect(trava).toHaveTextContent(/Sem acesso a esta tela/);
    // 04/12: a Diretoria segue a Líder do NFP; a frase "A Diretoria perde o ICA" saiu (D2, P2).
    expect(trava).not.toHaveTextContent(/perde o ICA/);
    expect(trava).toHaveTextContent(/A Diretoria segue a Líder do NFP: abre o ICA, não abre Pesos, Comparativo nem Configurações \(decisão do dono de 04\/12\)/);
    expect(trava).toHaveTextContent(/marca de cargo \(decisão 87\)/);
    // A decisão de 03/12 já tira a Líder do Simulador: o ponto não pode dizer que a consulta ainda está em aberto.
    expect(trava).toHaveTextContent(/inclusive da consulta ao remanejamento no Simulador \(a decisão de 03\/12 vale por cima da decisão 20\)/);
    // O alerta de Sobrecarga e a Tela 4 têm resposta nos documentos: sobra só a Q3 (o tempo de cada município).
    expect(trava).toHaveTextContent(/Requisitos ICA p\.5, seção 6; decisão 69/);
    expect(trava).toHaveTextContent(/é só da SPE e da Gerente Operacional \(d3 p18, 10\.5/);
    expect(trava).not.toHaveTextContent(/P12/);
    expect(trava).toHaveTextContent(
      /Para decidirDepois da marca de cargo, a Líder do NFP e a Diretoria \(que segue a Líder, 04\/12\) continuam vendo o tempo de cada município\? Hoje ele só aparece na ficha do ICA \(decisão 91\)\.$/,
    );
    expect(trava).not.toHaveTextContent(/Indicadores da Líder/);
    // A matriz da versão real: o ICA deixou de ser "quem entra vê tudo".
    expect(screen.getByText(/Exceção desde 03\/12\/2026: o ICA/)).toBeInTheDocument();
  });

  test('Configurações em cada ferramenta (decisão do dono de 03/12/2026, confirmada em 04/12): só a SPE e os superusuários editam', async () => {
    renderizar();
    const ponto = await respondido(/^Configurações: quem edita os parâmetros do Semáforo$/, 'Decidido pelo dono (04/12)');
    expect(ponto).toHaveTextContent(
      'O d3 (p19, 10.8) dá a Administração (Tela 11), com os parâmetros, também à gestora operacional; por decisão do dono (03/12, confirmada em 04/12), só a SPE e os superusuários editam.',
    );
    expect(ponto).toHaveTextContent(/DecididoSó a SPE e os superusuários editam, por cima do d3 p19, que dava também à gestora operacional\./);
    expect(ponto).not.toHaveTextContent(/Confirmar no dia 7/);
    expect(ponto).toHaveTextContent(/Configurações do ICA, do Semáforo e do Deslocamento/);
    expect(ponto).toHaveTextContent(/vale até recarregar a página/);
    expect(screen.getByText(/Também desde 03\/12\/2026, cada ferramenta tem a sua página Configurações/)).toBeInTheDocument();
  });

  test('as sugestões marcadas nos dois PDFs aparecem como sugestão', async () => {
    renderizar();
    for (const t of [/5 dias úteis.*SPE/i, /10 dias/i, /5º dia útil/i, /ata da reunião de escuta/i, /sem dado/i, /vários articuladores/i, /painel do coordenador/i, /momento reservado/i]) {
      expect(await item(t)).toHaveTextContent(/sugestão/i);
    }
  });

  test('de onde virá cada dado: Aprender Sistema, DFF, Logística e FRV ou "não existe ainda"', async () => {
    renderizar();
    expect(await item(/^Turmas de formação$/)).toHaveTextContent(/Não existe ainda/);
    expect(await item(/^Professores em formação$/)).toHaveTextContent(/Registros de Turmas do DAT/);
    // O mesmo texto do bloco Deslocamento (decisão 29): o tempo fica no cadastro de municípios.
    const tempo = await item(/^Tempo de deslocamento$/);
    expect(tempo).toHaveTextContent(/relatório de deslocamento \(92 municípios\)/);
    expect(tempo).toHaveTextContent(/cadastro de municípios/);
    expect(tempo).toHaveTextContent(/decisão 29/);
    expect(tempo).not.toHaveTextContent(/relatório da SPE/);
    // 03/12: a marca de inativo já existe no cadastro de municípios (era "Status ativo ou suspenso", "Não existe ainda").
    const inativo = await item(/^Município ativo ou inativo$/);
    expect(inativo).not.toHaveTextContent(/Não existe ainda/);
    expect(inativo).toHaveTextContent(/Cadastros > Municípios/);
    expect(await item(/^Gestora de referência$/)).toHaveTextContent(/Não existe ainda/);
    expect(await item(/^Pesquisa do articulador$/)).toHaveTextContent(/Não existe ainda/);
    expect(await item(/^Ocorrências$/)).toHaveTextContent(/Não existe ainda/);
    // Plano de 02/12 (pergunta 3): a observação nasce no sistema, na Tela 6, e vai para o PDI na DFF (a decisão 94,
    // "registrada na DFF", caiu).
    const observacao = await item(/^Observação de formação$/);
    expect(observacao).not.toHaveTextContent(/Não existe ainda/);
    expect(observacao).toHaveTextContent(/Tela 6 do Semáforo/);
    expect(observacao).toHaveTextContent(/plano de 02\/12, pergunta 3/);
    expect(observacao).not.toHaveTextContent(/decisão 94/);
    expect(observacao).toHaveTextContent(/Resultados dos meus municípios/);
    expect(observacao).toHaveTextContent(/"Devolutivas recebidas"/);
    expect(observacao).toHaveTextContent(/PDI do coordenador na Plataforma DFF/);
    expect(observacao).not.toHaveTextContent(/Formulário novo/);
    expect(await item(/^Vínculo formador × coordenador$/)).toHaveTextContent(/decisão 93/);
    expect(await item(/^Cronograma cumprido$/)).toHaveTextContent(/Aprender Sistema/);
  });

  test('município inativo (03/12): o ⚠️, de onde vem a marca e como mostrar na reunião', async () => {
    renderizar();
    const cartao = await item(/^Município inativo: ⚠️ ao lado do nome$/);
    expect(cartao).toHaveTextContent(/Cadastros > Municípios/);
    expect(cartao).toHaveTextContent(/fica na carteira e não pesa/);
    expect(cartao).toHaveTextContent(/Para mostrar na reunião/);
    expect(cartao).toHaveTextContent(/some das listas de escolha/);
    // A demonstração mexe no cadastro de produção: só com o OK do dono, município combinado antes e desfeito logo depois.
    expect(cartao).toHaveTextContent(/cadastro de produção/);
    expect(cartao).toHaveTextContent(/só com o OK do dono na hora/);
    expect(cartao).toHaveTextContent(/Código IBGE preenchido/);
    expect(cartao).toHaveTextContent(/com o nome e a UF iguais aos da Ficha \(o ⚠️ casa pelo nome e pela UF\)/);
    expect(cartao).toHaveTextContent(/conferir que voltou/);
    expect(cartao).toHaveTextContent(/indicadores da Líder e a lista de municípios do Semáforo/);
    // Com o cadastro de produção (nenhum inativo), o Painel não bate com a conta da ata, e o cartão diz por quê.
    expect(cartao).toHaveTextContent(/só ficam sem peso se estiverem inativos no cadastro/);
    expect(cartao).toHaveTextContent(
      /3 em Sobrecarga, 4 em Atenção, 3 em Adequada, 6 em Capacidade disponível e 1 sem municípios, e não a conta da ata/,
    );
  });

  test('texto para gestor: nenhum nome de tabela ou de campo do código', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    const texto = document.body.textContent ?? '';
    for (const termo of ['Municipio)', 'ProjetoGeral', 'PlanoFormacoes', 'EquipeGerencia', 'Gerencia,', 'DATRegistro', '_qtde', 'Solicitacao', 'Formacao)']) {
      expect(texto).not.toContain(termo);
    }
  });

  test('alerta de Sobrecarga: com 130 exato, dentro da meta, mas na faixa de Sobrecarga (decisão 69)', async () => {
    renderizar();
    // Era "Com 130 exato, fica dentro da meta e sem alerta".
    expect(await item(/alerta de Sobrecarga: só quem entra/i)).toHaveTextContent(/Com 130 exato, .*recebe o alerta de Sobrecarga/);
  });

  test('para quem vai cada resultado: ICA, cor do Semáforo e o PDI na DFF', async () => {
    renderizar();
    expect(await item(/^ICA de cada coordenador$/)).toHaveTextContent(/Semáforo/);
    expect(await item(/^Cor do Semáforo$/)).toHaveTextContent(/Aprender Sistema/);
    expect(await item(/^Observação de formação e relatório de visita$/)).toHaveTextContent(/PDI/);
    // Decisão 86: a Avaliação do Coordenador se chama Tríade.
    expect(await item(/^Resposta do articulador$/)).toHaveTextContent(/Tríade/);
    const tempo = await item(/^Tempo de deslocamento de cada município$/);
    expect(tempo).toHaveTextContent(/ICA/);
    expect(tempo).toHaveTextContent(/tela de viagens/);
  });

  test('quem vê o quê na versão real: um cartão por tela, agrupado por módulo, com cada cargo escrito; nada rola para o lado', async () => {
    renderizar();
    const h2 = await screen.findByRole('heading', { level: 2, name: 'Quem vê o quê na versão real' });
    expect(within(screen.getByRole('navigation', { name: 'Nesta página' })).getByRole('link', { name: 'Quem vê o quê na versão real' })).toHaveAttribute('href', `#${h2.id}`);
    const matriz = screen.getByRole('region', { name: /Quem faz o quê em cada tela/ });
    // A matriz de 9 colunas (pelo menos 1168 px) rolava dentro do próprio contêiner: o gate de 400 px reprova
    // qualquer rolagem interna, e a regra do dono é nenhuma rolagem para o lado.
    expect(within(matriz).queryByRole('table')).not.toBeInTheDocument();
    expect(matriz.querySelector('.overflow-x-auto')).toBeNull();
    expect(screen.queryByText(/arraste a tabela para o lado/)).not.toBeInTheDocument();
    for (const modulo of ['ICA', 'Semáforo', 'Deslocamento', 'DFF']) {
      expect(within(matriz).getByRole('heading', { level: 4, name: modulo })).toBeInTheDocument();
    }
    for (const tela of ['Painel', 'Ficha do coordenador', 'Simulador', 'Configurações do ICA', 'Por gerência', 'Comparativo', 'Histórico', 'Alertas e exportação', 'Comitê', 'Ficha do município', 'Painel da gestora de referência', 'Tarefas', 'Pesquisa do articulador', 'Indicadores para a SPE', 'Telas do coordenador (7.1 e 7.3)']) {
      const cartao = within(matriz).getByRole('heading', { level: 5, name: tela }).closest('li') as HTMLElement;
      const cargos = within(cartao).getAllByRole('term').map((dt) => dt.textContent);
      expect(cargos).toEqual(['SPE', 'Gerente Operacional', 'Gerente Pedagógica', 'Líder do NFP', 'Coordenador', 'Formador', 'Relacionamento e Comercial', 'Diretoria', 'Superusuário']);
    }
    // Decisão 87: os cargos na Integra são Gerente Operacional e Gerente Pedagógica. "Gestão Operacional" fica só
    // como nome da gerência, no texto da decisão 19.
    expect(matriz).not.toHaveTextContent(/Gestão Operacional|Gestora pedagógica/);
    // Plano de 02/12, pergunta 3: o distribuidor registra com login, na Tela 8 (a decisão 22 caiu).
    expect(document.body).not.toHaveTextContent(/registra ocorrências pelo\s+Comercial/);
  });

  test('cada célula diz o que o papel faz por escrito: simulador (decisão 20) e coordenador fora do ICA (decisão 21)', async () => {
    renderizar();
    const matriz = await screen.findByRole('region', { name: /Quem faz o quê em cada tela/ });
    const celula = (tela: string, papel: string): HTMLElement => {
      const cartao = within(matriz).getByRole('heading', { level: 5, name: tela }).closest('li') as HTMLElement;
      const dt = within(cartao).getAllByRole('term').find((t) => t.textContent === papel);
      return dt?.nextElementSibling as HTMLElement;
    };
    expect(celula('Simulador', 'Gerente Pedagógica')).toHaveTextContent(/Propõe/);
    expect(celula('Simulador', 'Gerente Pedagógica')).toHaveTextContent(/decisão 20/);
    expect(celula('Simulador', 'SPE')).toHaveTextContent(/Aplica/);
    // Decisão do dono de 03/12/2026: a Líder do NFP sai do ICA (quando existir a marca de cargo).
    expect(celula('Simulador', 'Líder do NFP')).toHaveTextContent(/Nada.*marca de cargo/);
    expect(celula('Ficha do coordenador', 'Coordenador')).toHaveTextContent(/Nada.*nem a própria ficha/);
    // Decisão 67, revista em 04/12: a Diretoria segue a Líder do NFP. Decisão 90: a Gerente Operacional vê os painéis.
    expect(celula('Painel', 'Diretoria')).toHaveTextContent(/Nada.*marca de cargo/);
    expect(celula('Painel', 'Gerente Operacional')).toHaveTextContent(/Vê.*decisão 90/);
    // Decisão 78: a Líder do NFP lê o momento reservado.
    expect(celula('Ficha do município', 'Líder do NFP')).toHaveTextContent(/Vê.*momento reservado.*decisão 78/);
  });

  test('o que já foi decidido aparece como decidido, e as perguntas abertas como "em aberto — decidir no dia 21"', async () => {
    renderizar();
    const decidido = (await screen.findByRole('heading', { name: 'Já decidido' })).parentElement as HTMLElement;
    for (const n of [19, 20, 21, 22, 29, 58, 67, 78, 87, 90]) {
      expect(within(decidido).getByText(`Decidido (decisão ${n})`)).toBeInTheDocument();
    }
    const aberto = screen.getByRole('heading', { name: 'Em aberto — decidir no dia 21' }).parentElement as HTMLElement;
    expect(within(aberto).getByText('P1: em aberto — decidir no dia 21')).toBeInTheDocument();
    // Pergunta que nenhuma decisão de 26/11 respondeu: o superusuário diante do "ninguém mais" da decisão 78. A Líder no
    // Comitê (antiga P11) foi fechada pela D4 de 02/12; quem vê a Tela 4 (P12) e quem faz a observação de formação (P14)
    // caíram com o d3 (p4, p5, p7 e p17).
    for (const [p, texto, telas] of [
      [
        'P13',
        /superusuário .*lê o momento reservado\?/,
        /Nos cartões: Ficha do município \(Semáforo\), Registro da reunião de escuta e do momento reservado \(Semáforo\)\./,
      ],
    ] as const) {
      const cartao = within(aberto).getByText(`${p}: em aberto — decidir no dia 21`).closest('li') as HTMLElement;
      expect(cartao, p).toHaveTextContent(texto);
      expect(cartao, p).toHaveTextContent(telas);
    }
    // A P1 ficou só com "quem é quem": não aponta mais para o Comitê.
    const p1 = within(aberto).getByText('P1: em aberto — decidir no dia 21').closest('li') as HTMLElement;
    expect(p1).not.toHaveTextContent(/Nos cartões/);
    // Respondidas em 26/11 (decisões 61 a 68, 87, 89, 90, 92 e 93).
    for (const p of ['P2', 'P3', 'P6', 'P8a', 'P8b', 'P9', 'P10', 'P12', 'P14']) {
      expect(within(aberto).queryByText(`${p}: em aberto — decidir no dia 21`)).not.toBeInTheDocument();
    }
    expect(aberto).toHaveTextContent(/quem é a Líder do NFP\?/);
    expect(aberto).not.toHaveTextContent(/a Diretoria entra na Integra\?/);
  });

  test('de onde virá cada dado: o Deslocamento, do relatório de hoje para o cadastro de municípios', async () => {
    renderizar();
    expect(await screen.findByRole('heading', { level: 3, name: 'Deslocamento' })).toBeInTheDocument();
    const tempo = await item(/^Tempo de referência de cada município$/);
    expect(tempo).toHaveTextContent(/relatório de deslocamento \(92 municípios\)/);
    expect(tempo).toHaveTextContent(/cadastro de municípios/);
    expect(tempo).toHaveTextContent(/o ICA, a Logística e a FRV leem/);
    expect(await item(/^Viagens registradas$/)).toHaveTextContent(/tempo esperado ao lado do registrado/);
    expect(await item(/^Viagens registradas$/)).toHaveTextContent(/decisão 29/);
  });

  test('o Semáforo já existe: nenhum texto diz que ele ainda vai chegar, e cada ponto diz o que o protótipo faz', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    expect(document.body).not.toHaveTextContent(/próxima entrega/i);
    // A ata e o momento reservado saíram da tela do relatório mensal: entram só na Tela 9.
    expect(await item(/momento reservado/i)).toHaveTextContent(/na Tela 9 \(Registrar\)/);
    expect(await item(/momento reservado/i)).not.toHaveTextContent(/Relatório mensal e formulários/);
    // Decisão 76: era "até o dia 20 do segundo mês", depois 10 dias úteis; caiu em 02/12 (plano, pergunta 3), e o d3
    // (p7 e p21) conta 10 dias corridos depois do envio (B1a).
    const pesquisa = await respondido(/10 dias/i, 'Segue o documento (d3 p7 e p21)');
    expect(pesquisa).toHaveTextContent(/10 dias corridos depois do envio/);
    expect(pesquisa).toHaveTextContent(/Os 10 dias úteis da decisão 76 caíram em 02\/12/);
    // O link sai na abertura do ciclo, e o envio fica registrado por município (B1b; d3 p14 a p16).
    expect(await item(/^Quando a gestora manda o link da pesquisa\?$/)).toHaveTextContent(/O link sai na abertura do ciclo/);
    expect(pesquisa).not.toHaveTextContent(/dia 20 do segundo mês/);
    // Decisão 77 caiu (D22): o relatório é do ciclo e vence no 5º dia útil depois do fim; o coordenador só justifica o
    // não realizado.
    const relatorio = await item(/^Relatório do ciclo até o 5º dia útil/i);
    expect(relatorio).toHaveTextContent(/26\/10/);
    expect(relatorio).toHaveTextContent(/prazo vencido/);
    expect(relatorio).toHaveTextContent(/frase por atividade não realizada/);
    expect(relatorio).not.toHaveTextContent(/sem prazo/);
    // Decisão 48: marca antes, ata até 5 dias úteis depois, "ata atrasada".
    expect(await item(/ata da reunião de escuta/i)).toHaveTextContent(/ata atrasada/);
    // Decisão 51, revista em 02/12 (S10): a pesquisa é do município.
    expect(await item(/vários articuladores/i)).toHaveTextContent(/A pesquisa é do município, sem projeto/);
    expect(await item(/vários articuladores/i)).toHaveTextContent(/pelo menos um articulador respondeu no prazo/);
    expect(await item(/sem dado/i)).toHaveTextContent(/não conta para a cor/);
    const semResposta = await item(/município que não responde/i);
    expect(semResposta).toHaveTextContent(/enquanto o prazo está aberto/i);
    expect(semResposta).toHaveTextContent(/justificativa/);
    // Decisões 84 e 86: era "5 cartões"; Formar e Avaliar viram atalhos e a Avaliação do Coordenador se chama Tríade.
    expect(await item(/que outras ferramentas/i)).toHaveTextContent(/7 cartões: ICA, Semáforo, Deslocamento, DFF, Formar, Avaliar e Tríade/);
    // Trava do ICA (03/12/2026): quem não abre o ICA vê 6 cartões; desde 04/12, a Diretoria segue a Líder e vê os 7.
    expect(await item(/que outras ferramentas/i)).toHaveTextContent(/quem não abre o ICA \(a Diretoria\) vê 6: o cartão do ICA some/);
    expect(await item(/que outras ferramentas/i)).toHaveTextContent(/Desde 04\/12\/2026, a Diretoria abre o ICA, como a Líder do NFP, e vê os 7/);
  });

  test('observação de formação: a decisão 94 (registrada na DFF) caiu no plano de 02/12; nasce no sistema, na Tela 6', async () => {
    renderizar();
    const h3 = await screen.findByRole('heading', { level: 3, name: 'A Integra e as outras ferramentas: já respondido' });
    const tema = h3.closest('section') as HTMLElement;
    const artigo = within(tema)
      .getByRole('heading', { level: 4, name: /Observação de formação: registrada no Semáforo ou feita na DFF/ })
      .closest('article') as HTMLElement;
    expect(within(artigo).getByText('Segue o documento (d3 p3, p6, p8 e p20)')).toBeInTheDocument();
    expect(artigo).toHaveTextContent(/coleta 6/);
    expect(artigo).toHaveTextContent(/Resultados dos meus municípios/);
    expect(artigo).not.toHaveTextContent(/Relatório mensal e formulários/);
    // Plano de 02/12 (pergunta 3): a observação nasce no sistema, na Tela 6.
    expect(artigo).toHaveTextContent(/a gestora pedagógica a registra na Tela 6 \(Observações\)/);
    // O d3 (p3, p6, p8 e p20) já respondia: a confirmação sai da pauta e o cartão fica em "Já respondido".
    expect(artigo).toHaveTextContent(/DecididoA observação nasce no Semáforo: a gestora pedagógica a registra \(Tela 6\)/);
    expect(artigo).not.toHaveTextContent(/Para decidir/);
    // O cartão da DFF mudou no plano de 02/12: o "O que dizem" fala dele no passado.
    expect(artigo).toHaveTextContent(/Até 02\/12, o cartão da DFF, na página da Integra, dizia que a observação de formação era feita lá\./);
    expect(artigo).not.toHaveTextContent(/lidas da DFF/);
    expect(within(artigo).queryByText('Decidido (decisão 94)')).toBeNull();
    // Era "Segue o PDF: a observação é registrada na tela Relatório mensal e formulários".
    expect(artigo).not.toHaveTextContent(/Segue o PDF/);
  });

  test('as duas contradições do relatório de deslocamento, para o dono decidir', async () => {
    renderizar();
    expect(await screen.findByRole('heading', { level: 3, name: 'Deslocamento: o relatório se contradiz ou não diz' })).toBeInTheDocument();
    const terra = await item(/16 ou 23 municípios/);
    expect(terra).toHaveTextContent(/decisão da gestão/);
    expect(terra).toHaveTextContent(/os 23/);
    expect(within(terra).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    const craibas = await item(/Craíbas-AL/);
    expect(craibas).toHaveTextContent(/18h00/);
    expect(craibas).toHaveTextContent(/Muito longo/);
    expect(craibas).toHaveTextContent(/Longo até 18h/);
    // Decisão 54: Longo, pelo limite do próprio relatório.
    expect(craibas).toHaveTextContent(/Decidido \(decisão 54\)/);
    // Os dois números saem da mesma tabela: a pergunta era qual coluna o ICA usa. Decisão 55: 17h45.
    const mediana = await item(/Mediana: coluna Ida \(17h45\) ou coluna Ida e volta \(17h48\)\?/);
    expect(mediana).toHaveTextContent(/O relatório calcula a mediana pela coluna Ida/);
    expect(mediana).toHaveTextContent(/Decidido \(decisão 55\)/);
    expect(mediana).not.toHaveTextContent(/arredondou cada tempo para 5 minutos/);
    expect(within(mediana).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    // Decisão 56 ganhou um 2º cartão (como o protótipo contou no ICA): o título exato separa os dois.
    const amigos = await item(/^Amigos do Bem: em que município e estado\?$/);
    expect(amigos).toHaveTextContent(/Decidido \(decisão 56\)/);
    expect(amigos).toHaveTextContent(/o local é o de cada formação/);
  });

  test('o que a seção 7 do PDF pedia e o protótipo não media agora está decidido e medido (decisões 49 a 51)', async () => {
    renderizar();
    const lider = await item(/indicadores de gestão que o protótipo não media/i);
    expect(lider).toHaveTextContent(/tempo médio de resposta a ocorrências/i);
    expect(lider).toHaveTextContent(/convergência entre a pesquisa e as ocorrências/i);
    expect(lider).toHaveTextContent(/por projeto/);
    expect(within(lider).getByText('Segue o documento (d3 p18 e p19); decisão 49')).toBeInTheDocument();
    expect(within(lider).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    const atas = await item(/painel da gestora: atas a registrar/i);
    expect(atas).toHaveTextContent(/pesquisas sem resposta/);
    expect(atas).toHaveTextContent(/reuniões a agendar/);
  });

  test('o que a decisão 20 e a decisão 21 já fecharam não aparece como pergunta em aberto', async () => {
    renderizar();
    const remanejamento = await item(/quem aprova o remanejamento/i);
    expect(remanejamento).toHaveTextContent(/decisão 20/);
    expect(remanejamento).toHaveTextContent(/a gestora pedagógica propõe e a SPE aplica/);
    expect(remanejamento).not.toHaveTextContent(/Quem aprova: a SPE/);
    const ficha = await item(/coordenador vê a própria ficha/i);
    expect(ficha).toHaveTextContent(/decisão 21/);
    expect(ficha).not.toHaveTextContent(/Confirmar que a sugestão do PDF sai/);
    // D2 (P6): o coordenador entra com login (d3 p17 e p19); o resultado é o dos municípios dele, e o mínimo de 3
    // respostas é decisão do dono de 02/12, que o d3 não tem.
    const painel = await respondido(/painel do coordenador/i, 'Decidido (decisão 80)');
    expect(painel).toHaveTextContent(/decisão 21 foi revista no Semáforo/);
    expect(painel).toHaveTextContent(/Resultados dos meus municípios/);
    expect(painel).toHaveTextContent(/o mínimo é decisão do dono de 02\/12, que o d3 não tem/);
    expect(painel).not.toHaveTextContent(/tela à parte|dos seus projetos/);
    expect(painel).not.toHaveTextContent(/por onde o coordenador entra/);
  });

  test('um nome só para o cargo: gestora pedagógica (o PDF também diz "gestora técnica")', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    expect(document.body).not.toHaveTextContent(/gestora técnica/i);
  });

  test('Amigos do Bem: decisão 56, o tempo é o do local de cada formação (AL, CE ou PE)', async () => {
    renderizar();
    // Os estados vão pela UF: um dos nomes por extenso também é sobrenome e a guarda de nomes reais o pega.
    const amigos = await item(/^Amigos do Bem: em que município e estado\?$/);
    expect(amigos).toHaveTextContent(/em AL, CE ou PE/);
    // O protótipo mostra uma linha por local de formação, como o Aprender Sistema.
    expect(amigos).toHaveTextContent(/Mauriti-CE, Santana do Ipanema-AL e Petrolina-PE/);
    expect(amigos).toHaveTextContent(/Mauriti-CE não está no relatório/);
  });

  test('decisões 55 e 56 (rodada 3): o local conhecido que não está no relatório fica como leitura, fora do selo da 55', async () => {
    renderizar();
    const meio = await item(/^Mediana: coluna Ida \(17h45\) ou coluna Ida e volta \(17h48\)\?$/);
    expect(meio).toHaveTextContent(/para o município sem localidade definida/);
    expect(meio).not.toHaveTextContent(/local de formação que não está no relatório/);
    // O Requisitos do ICA (p.2) responde pelo caso do Amigos do Bem: a mediana, marcada como estimada.
    const local = await respondido(/^Local de formação conhecido que não está no relatório: que tempo usar\?$/, 'Segue o documento (Requisitos ICA p.2)');
    expect(local).toHaveTextContent(/Mauriti-CE/);
    expect(local).toHaveTextContent(/17h45/);
    // Pedido do dono (03/12/2026): Estados (UFs) saiu do ICA; a exceção da contagem de estados e a pergunta saem junto.
    expect(local).not.toHaveTextContent(/estado/i);
    const conta = await item(/^Amigos do Bem no ICA: como o protótipo contou$/);
    expect(conta).not.toHaveTextContent(/soma estado/);
  });

  test('decisão 56: como o protótipo contou o Amigos do Bem no ICA fica como leitura para o dono validar', async () => {
    renderizar();
    const conta = await item(/^Amigos do Bem no ICA: como o protótipo contou$/);
    expect(conta).toHaveTextContent(/cada local de formação conta como um município/);
    expect(conta).toHaveTextContent(/uma ida e volta/);
    expect(within(conta).queryByText(/^Decidido \(decisão/)).not.toBeInTheDocument();
    expect(within(conta).getByText('Como o protótipo resolveu por enquanto')).toBeInTheDocument();
  });

  test('vermelho imediato: decisão 38, a cor em vigor muda na hora e o Comitê confirma ou desfaz depois', async () => {
    renderizar();
    const publica = await item(/quando o Comitê publica/i);
    expect(publica).toHaveTextContent(/permite convocar o Comitê em caráter extraordinário/);
    expect(publica).not.toHaveTextContent(/chama uma reunião extraordinária/);
    expect(publica).toHaveTextContent(/Conferi: abrir o Comitê/);
    const imediato = await item(/vermelho imediato: a cor em vigor muda na hora/i);
    expect(imediato).toHaveTextContent(/O sistema muda a cor na hora/);
    expect(imediato).toHaveTextContent(/o Comitê confirma e publica/);
    expect(within(imediato).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    expect(imediato).toHaveTextContent(/A cor em vigor muda na hora/);
    expect(imediato).toHaveTextContent(/continuam até a conclusão ou o cancelamento da SPE/);
    expect(imediato).not.toHaveTextContent(/só muda quando o Comitê publica/);
  });

  /** Os cartões das perguntas que o dono respondeu em 25/11 e 26/11 (decisões 21 a 93) e que o d3 não respondia antes. */
  const DECIDIDOS: [RegExp, number][] = [
    [/^O coordenador vê a própria ficha do ICA\?$/, 21],
    [/^O amarelo .em recuperação. recebe as tarefas do amarelo$/, 44],
    [/^Um relatório por município ou por coordenador\?$/, 46],
    [/^O .cronograma confirmado. da reunião de escuta entra na conta\?$/, 47],
    [/^16 ou 23 municípios só por terra\?$/, 53],
    [/^Craíbas-AL: Longo ou Muito longo\?$/, 54],
    [/^Mediana: coluna Ida/, 55],
    [/^Amigos do Bem: em que município e estado\?$/, 56],
    [/^Frente é município × coleção/, 59],
    [/^Quem é a gestora de referência de cada município/, 61],
    [/^A gestora com 29 municípios fica sozinha\?$/, 66],
    [/^Alerta de Sobrecarga: só quem entra/, 69],
    [/^Quem está sem municípios entra na conta/, 70],
    [/^Publicação em até 5 dias úteis/, 72],
    [/^Painel do coordenador no Semáforo$/, 80],
    [/^Que outras ferramentas entram na Integra$/, 84],
    [/^Como avaliar a parte subjetiva/, 88],
    [/^Filtrar na DFF os formadores/, 93],
  ];

  /**
   * D0 (releitura do d3, 04/12): o cartão respondido pelo documento ou por decisão do dono fora das decisões numeradas
   * leva o selo da fonte. Quando havia decisão numerada, o número fica no selo.
   */
  const RESPONDIDOS: [RegExp, string][] = [
    [/^Configurações: quem edita os parâmetros do Semáforo$/, 'Decidido pelo dono (04/12)'],
    [/^Quem vê o registro do momento reservado/, 'Segue o documento (d3 p4 e p5) e decisão de 04/12'],
    [/^Município inativo: ⚠️ ao lado do nome$/, 'Decidido pelo dono (03/12)'],
    [/^Gestora compartilhada: o que ela faz no município\?$/, 'Decidido pelo dono (04/12)'],
    [/^O Semáforo segue o desenho V3$/, 'Decidido pelo dono (02/12)'],
    [/^Setas de tendência/, 'Decidido pelo dono (03/12)'],
    [/^Tela 11: dias corridos ou úteis nos prazos do vermelho e da pesquisa$/, 'Segue o documento (d3 p7, p14, p15, p16 e p21)'],
    [/^Tela 11: feriados e mensagens editáveis já na demonstração\?$/, 'Segue o documento (d3 p19, 10.8)'],
    [/^Tela 11: os prazos das ações e do 1º contato com a SME$/, 'Segue o documento (Interfaces v4 p. 15; d3 p2)'],
    [/^Escopo da gestora de referência na Tela 5 e em Municípios$/, 'Decidido pelo dono (04/12)'],
    [/^Sino de alertas na barra$/, 'Segue o documento (d3 p14 e p20)'],
    [/^Coordenador e Relacionamento com login no desenho$/, 'Segue o documento (d3 p4, p17) e D19 (03/12)'],
    [/^A Líder do NFP no Comitê$/, 'Segue o documento (d3 p5 e p17) e D4 (02/12)'],
    [/^A Tela 1 com o ciclo ainda aberto$/, 'Segue o documento (d3 p12, p15 e p16)'],
    [/^O nome da cor na pílula da decisão$/, 'Segue o documento (d3 p17 e p20)'],
    [/^Item ativo do menu$/, 'Segue o documento (d3 p20, acessibilidade)'],
    [/^Ficha do município: avisar a cor/, 'Segue o documento (d3 p16 e p18)'],
    [/^Ficha do município: a linha do tempo com 7 pontos/, 'Segue o documento (d3 p18, 10.3)'],
    [/^Ficha do município: a zona 5 com a reunião de escuta trimestral$/, 'Segue o documento (d3 p14)'],
    [/^Tela 6: editar uma observação já concluída$/, 'Segue o documento (d3 p5)'],
    [/^Pesquisa respondida em até 10 dias/, 'Segue o documento (d3 p7 e p21)'],
    [/^Quando a gestora manda o link da pesquisa\?$/, 'Segue o documento (d3 p14, p15 e p16)'],
    [/^Relatório do ciclo até o 5º dia útil/, 'Segue o documento (d3 p7 e p22)'],
    [/^Ata da reunião de escuta em até 5 dias úteis$/, 'Segue o documento (d3 p7 e p21)'],
    [/^Vários articuladores no mesmo município$/, 'Segue o documento (d3 p9 e p10); decisão 51'],
    [/^Indicador sem dado fica fora/, 'Segue o documento (d3 p12, p13 e p21); decisão 79'],
    [/^Município que não responde à pesquisa$/, 'Segue o documento (d3 p9); decisão 75'],
    [/^Média, NPS e cronograma: a cor sai do número exato$/, 'Segue o documento (d3 p9); decisão 30'],
    [/^NPS: média das notas/, 'Segue o documento (d3 p9); decisão 31'],
    [/^Ocorrências no trimestre: que trimestre\?$/, 'Segue o documento (d3 p10, p11 e p21)'],
    [/^Prazos das tarefas/, 'Segue o documento (d3 p14, regra 1)'],
    [/^Três amarelos também mudam a cor na hora\?$/, 'Segue o documento (d3 p12 e p13); decisão 39'],
    [/^A volta ao verde depois de um alerta$/, 'Segue o documento (d3 p12 e p13); decisão 45'],
    [/^Saída do vermelho: um ciclo .em recuperação. ou dois\?$/, 'Segue o documento (d3 p12 e p13)'],
    [/^Quem faz cada tarefa de cada cor$/, 'Segue o documento (d3 p14, coluna Quem age)'],
    [/^Aviso quando o município piora para amarelo$/, 'Segue o documento (d3 p20); a decisão 52 caiu em 02/12'],
    [/^Quando o Comitê publica a cor$/, 'Segue o documento (d3 p12, p13 e p16); decisão 40'],
    [/^Vermelho imediato: a cor em vigor muda na hora/, 'Segue o documento (d3 p12 a p14); decisão 38'],
    [/^Mesma cor confirmada de novo: as tarefas abrem de novo\?$/, 'Segue o documento (d3 p14, regras 3 e 5)'],
    [/^Os indicadores de gestão que o protótipo não media$/, 'Segue o documento (d3 p18 e p19); decisão 49'],
    [/^Painel da gestora: atas a registrar$/, 'Segue o documento (d3 p7 e p18); decisão 48'],
    [/^Ocorrências: a janela de 3 meses é maior que o ciclo de 75 dias$/, 'Segue o documento (d3 p10, p11 e p21)'],
    [/^Média e NPS do município: juntar os projetos ou valer o pior\?$/, 'Segue o documento (d3 p7 e p9); decisão 51'],
    [/^Aviso e alerta de prazo: para qual coordenador\?$/, 'Segue o documento (d3 p20)'],
    [/^Cronograma por projeto: qual régua/, 'Segue o documento (d3 p10); decisão 46'],
    [/^Depois que o Comitê desfaz um vermelho/, 'Segue o documento (d3 p13)'],
    [/^Confirmar o vermelho na hora não reabre as tarefas$/, 'Segue o documento (d3 p14, regras 3 e 5)'],
    [/^A decisão registrada na tela do Comitê/, 'Segue o documento (d3 p12 e p16)'],
    [/^Convergência: quem entra na conta/, 'Segue o documento (d3 p10, p11 e p19)'],
    [/^Quando o município sai do vermelho/, 'Segue o documento (d3 p14, regras 3 a 5)'],
    [/^Feriados contam como dia útil nos prazos\?$/, 'Segue o documento (d3 p14, regra 1)'],
    [/^Uma resposta por projeto/, 'Segue o documento (d3 p7 e p9); decisão 51'],
    [/^Meta de 48 h da resposta à ocorrência/, 'Segue o documento (d3 p8, p14 e p19)'],
    [/^Observação de formação do amarelo: quem faz/, 'Segue o documento (d3 p14 e p20)'],
    [/^Dado registrado com atraso/, 'Segue o documento (d3 p13 e p14, regra 2)'],
    [/^Queixa feita na reunião e registrada com a ata/, 'Segue o documento (d3 p8)'],
    [/^Relatório do ciclo: o que vem pronto do sistema/, 'Segue o documento (d3 p8 e p19) e D22 (03/12)'],
    [/^Alerta de prazo .um dia antes./, 'Segue o documento (d3 p14, regra 1, e p20)'],
    [/^Reunião de escuta: uma por vez/, 'Segue o documento (d3 p14, regras 4 e 5)'],
    [/^O Comitê desfaz o vermelho na hora: a tarefa que ele substituiu volta\?$/, 'Segue o documento (d3 p14, regras 3 e 5)'],
    [/^Local de formação conhecido que não está no relatório/, 'Segue o documento (Requisitos ICA p.2)'],
    [/^Observação de formação: registrada no Semáforo ou feita na DFF\?$/, 'Segue o documento (d3 p3, p6, p8 e p20)'],
  ];

  test('decisões 21 a 93: cada pergunta respondida pelo dono aparece como decidida, com o selo e a resposta', async () => {
    renderizar();
    for (const [titulo, numero] of DECIDIDOS) await respondido(titulo, `Decidido (decisão ${numero})`);
  });

  test('D0: cartão com fonte mostra o selo da fonte e o termo Decidido, na parte "Já respondido"', async () => {
    renderizar();
    const parte = (await screen.findByRole('heading', { level: 2, name: 'Já respondido (documento ou dono)' })).closest('section') as HTMLElement;
    for (const [titulo, fonte] of RESPONDIDOS) {
      const artigo = await respondido(titulo, fonte);
      expect(parte.contains(artigo), String(titulo)).toBe(true);
    }
    // Nenhum cartão respondido fica na parte "Para decidir", e nenhum aberto fica em "Já respondido".
    const aberta = screen.getByRole('heading', { level: 2, name: 'Sugestões e pontos em aberto' }).closest('section') as HTMLElement;
    expect(within(aberta).queryAllByText('Decidido')).toHaveLength(0);
    expect(within(parte).queryAllByText('Para decidir')).toHaveLength(0);
  });

  test('decisões 30 a 57: o selo de decidido usa o verde já conferido em contraste (o mesmo de "Vê")', async () => {
    renderizar();
    const selo = within(await item(/^Frente é município × coleção/)).getByText('Decidido (decisão 59)');
    expect(selo).toHaveStyle({ background: '#E3F0EC' });
    // O selo da fonte usa o mesmo verde.
    const fonte = within(await item(/^Média, NPS e cronograma: a cor sai do número exato$/)).getByText('Segue o documento (d3 p9); decisão 30');
    expect(fonte).toHaveStyle({ background: '#E3F0EC' });
  });

  test('o que o dono ainda não decidiu continua "para decidir", e as leituras do protótipo ficam sem selo', async () => {
    renderizar();
    // D4: as perguntas que o d3 não cobre (Q9, Q10 e Q12) continuam, sem selo.
    for (const titulo of [/vai dirigindo/i, /^Indicador 3: .pendente., prévia e atividade reprogramada$/, /^Ocorrência de um ciclo já fechado/, /^Indicador 3 acima de 100%: tem teto\?$/]) {
      const artigo = await item(titulo);
      expect(within(artigo).queryByText(/^Decidido \(decisão/)).not.toBeInTheDocument();
      expect(within(artigo).getAllByRole('term').map((t) => t.textContent)).toEqual([
        'O que dizem',
        'Como o protótipo resolveu por enquanto',
        'Para decidir',
      ]);
    }
  });

  test('as contas que o protótipo escolheu na Tela 4 ficam como leitura para validar, sem selo de decidido', async () => {
    renderizar();
    const artigo = await item(/^Indicadores para a SPE: como o protótipo faz as contas$/);
    expect(artigo).toHaveTextContent(/pelo nome do projeto/);
    expect(artigo).toHaveTextContent(/registradas no ciclo do Período/);
    // S10 (02/12): a pesquisa é do município; a regra velha (decisões 46 e 51, por projeto) saiu.
    expect(artigo).toHaveTextContent(/ao menos um articulador respondeu no prazo \(S10\)/);
    expect(artigo).toHaveTextContent(/só as respostas no prazo/);
    expect(artigo).not.toHaveTextContent(/todos os projetos/);
    expect(artigo).not.toHaveTextContent(/decisões 46, 50 e 51/);
    expect(within(artigo).queryByText(/^Decidido \(decisão/)).not.toBeInTheDocument();
    expect(within(artigo).getByText('Para decidir')).toBeInTheDocument();
  });

  // Rodada 1 de revisão: as leituras do protótipo que faltavam na pauta ficam sem selo, com "Para decidir".
  async function leitura(titulo: RegExp): Promise<HTMLElement> {
    const artigo = await item(titulo);
    expect(within(artigo).queryByText(/^Decidido \(decisão/)).not.toBeInTheDocument();
    expect(within(artigo).getByText('Para decidir')).toBeInTheDocument();
    return artigo;
  }

  test('motor1 (I4): a janela de 3 meses até o fim do ciclo, maior que o ciclo de 75 dias, segue o d3 (p10, p11 e p21)', async () => {
    renderizar();
    const janela = await respondido(/^Ocorrências: a janela de 3 meses é maior que o ciclo de 75 dias$/, 'Segue o documento (d3 p10, p11 e p21)');
    expect(janela).toHaveTextContent(/A sobreposição com o ciclo anterior é do desenho/);
    expect(janela).toHaveTextContent(/conta no seguinte/);
    // Decisão 39: a ocorrência de outro ciclo também entra como um dos três amarelos.
    expect(janela).toHaveTextContent(/três amarelos .no mesmo ciclo./);
    expect(janela).toHaveTextContent(/03\/10\/2026/);
  });

  test('B1 (S8 e S10): a média e o NPS juntam as respostas do município, e a recomendação é sobre a parceria', async () => {
    renderizar();
    const media = await item(/^Média e NPS do município: juntar os projetos ou valer o pior\?$/);
    // A pergunta caiu em 02/12: o cartão leva o selo do documento, com a decisão 51.
    expect(within(media).getByText('Segue o documento (d3 p7 e p9); decisão 51')).toBeInTheDocument();
    expect(within(media).queryByText('Para decidir')).not.toBeInTheDocument();
    expect(media).toHaveTextContent(/Revista em 02\/12 \(S8 e S10\)/);
    expect(media).toHaveTextContent(/juntam as respostas no prazo de todos os articuladores/);
    expect(media).toHaveTextContent(/decisão 46/);
    expect(media).toHaveTextContent(/A nota de recomendação pergunta pela parceria/);
    expect(media).not.toHaveTextContent(/pergunta pelo projeto avaliado/);
  });

  test('B1 (plano, pergunta 3): o cronograma é do município; o cartão do cronograma por projeto fica decidido', async () => {
    renderizar();
    const cronograma = await item(/^Cronograma por projeto: qual régua até o critério de cada projeto\?$/);
    expect(within(cronograma).getByText('Segue o documento (d3 p10); decisão 46')).toBeInTheDocument();
    expect(cronograma).toHaveTextContent(/Revista em 02\/12 \(plano, pergunta 3\): o cronograma é do município/);
  });

  test('D1 (P76 e P88): sem aviso de piora para amarelo; o alerta de prazo vai ao responsável pela tarefa e à SPE (d3 p20)', async () => {
    renderizar();
    const aviso = await respondido(/^Aviso e alerta de prazo: para qual coordenador\?$/, 'Segue o documento (d3 p20)');
    expect(aviso).toHaveTextContent(/DecididoO alerta de prazo vai ao responsável pela tarefa e à SPE \(d3 p20\); não há aviso de amarelo\./);
    expect(aviso).not.toHaveTextContent(/O aviso de piora para amarelo vai para os coordenadores/);
    expect(aviso).not.toHaveTextContent(/PR F2/);
    expect(aviso).toHaveTextContent(/planilha da Tela 4 \(Indicadores para a SPE\), a linha do município lista todos os coordenadores/);
    expect(await item(/^Quando o município sai do vermelho, as tarefas abertas do vermelho continuam\?$/)).toHaveTextContent(
      /continuam até a conclusão ou o cancelamento justificado pela SPE \(Desenho V3, p\. 14, regra 3\), e o alerta de prazo delas segue/,
    );
    // P76: a decisão 52 caiu em 02/12; o aviso de piora é só do vermelho (B3).
    const amarelo = await respondido(/^Aviso quando o município piora para amarelo$/, 'Segue o documento (d3 p20); a decisão 52 caiu em 02/12');
    expect(amarelo).toHaveTextContent(/só mostra o aviso quando o município passa a vermelho/);
    expect(amarelo).not.toHaveTextContent(/os coordenadores dos projetos/);
  });

  test('d3 p12, p13 e p23: a saída do vermelho tem um ciclo em recuperação, como no protótipo', async () => {
    renderizar();
    const saida = await respondido(/^Saída do vermelho: um ciclo .em recuperação. ou dois\?$/, 'Segue o documento (d3 p12 e p13)');
    expect(saida).toHaveTextContent(/p23/);
    expect(saida).not.toHaveTextContent(/\bV2\b/);
    expect(saida).toHaveTextContent(/por dois ciclos e depois verde/);
    expect(saida).toHaveTextContent(/decisão 45/);
  });

  test('motor1 (I3): "pendente", prévia, visita só 12 e 19, atividade de estudo e reprogramação (D24) ficam como leitura', async () => {
    renderizar();
    const i3 = await leitura(/^Indicador 3: .pendente., prévia e atividade reprogramada$/);
    expect(i3).toHaveTextContent(/5º dia útil depois do fim do ciclo/);
    expect(i3).toHaveTextContent(/ações 12 e 19/);
    expect(i3).toHaveTextContent(/o amarelo só existe a partir de 4/);
    expect(i3).toHaveTextContent(/reprogramação justificada no mesmo ciclo/);
    // Revisão do motor1: a prevista antes da escuta e feita depois dela, no mesmo ciclo, e a prévia na Ficha viram perguntas.
    expect(i3).toHaveTextContent(/A formação ou visita prevista antes da reunião de escuta e feita depois dela, no mesmo ciclo, conta como realizada, ou vale o que a reunião confirmou\?/);
    // Revisão 3: a prévia é o número do cartão, o I5 enviado e no prazo é "pendente", e a ação adiantada vira pergunta.
    expect(i3).toHaveTextContent(/mostra a prévia como o número do cartão/);
    expect(i3).toHaveTextContent(/"— Sem dado" fica só para a pesquisa não enviada/);
    expect(i3).toHaveTextContent(/A ação feita antes do começo do ciclo previsto \(adiantada\) deveria contar nele\?/);
    // D4 (Q12): o peso com poucas atividades (d3 p21) entra aqui; o que o d3 já responde (vale o confirmado, a prévia no
    // ciclo aberto) sai das perguntas.
    expect(i3).toHaveTextContent(/Com poucas atividades, o Indicador 3 pesa igual\?/);
    expect(i3).not.toHaveTextContent(/Na Ficha, o cartão pendente mostra a prévia como número/);
    expect(i3).not.toHaveTextContent(/Com a escuta confirmando os números durante o ciclo, a Ficha mostra/);
    expect(screen.queryByRole('heading', { name: /^Peso do Indicador 3 com poucas atividades$/ })).toBeNull();
    // Q10: o teto do I3 é pergunta nova, perto do cartão do I3.
    expect(await leitura(/^Indicador 3 acima de 100%: tem teto\?$/)).toHaveTextContent(/sem teto/);
    // Q9: a ocorrência de um ciclo já fechado, registrada depois.
    expect(await leitura(/ciclo já fechado/)).toHaveTextContent(/A cor já publicada não muda/);
    // Tela 6: o prazo da linha em alerta é o fim do ciclo de 75 dias (02/01/2027), não o 31/12 do desenho.
    const tela6 = await item(/^Tela 6: observações e relatórios do ciclo da gestora pedagógica$/);
    expect(tela6).toHaveTextContent(/o Ciclo 4 · 2026 termina em 02\/01\/2027, e a tela mostra "até 02\/01" \(o desenho mostra "até 31\/12"\)/);
  });

  test('motor1: nenhum texto fala do ciclo de 2 meses ("ciclo de novembro e dezembro") nem da cor do ano da decisão 32', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 3, name: 'Semáforo: o desenho V3 (documentos de 02/12)' });
    expect(document.body).not.toHaveTextContent(/ciclo de novembro e dezembro/);
    expect(document.body).not.toHaveTextContent(/cor do ano \(decisão 32\)/);
    // A Tela 1 abre no Ciclo 4 · 2026, que vai até 02/01/2027; o relatório do ciclo vence em 08/01.
    expect(await item(/^A Tela 1 com o ciclo ainda aberto$/)).toHaveTextContent(/o Ciclo 4 · 2026 vai até 02\/01\/2027/);
  });

  test('decisão 50: o texto do tempo médio de resposta diz o ciclo do Período, como a conta (não "a mesma janela da cor")', async () => {
    renderizar();
    const lider = await item(/^Indicadores para a SPE: como o protótipo faz as contas$/);
    expect(lider).not.toHaveTextContent(/a mesma janela da cor/);
    expect(lider).toHaveTextContent(/do início do ciclo até o fim dele \(no ciclo aberto, até hoje\)/);
    // motor1: a contagem do ano (decisão 32) saiu; o texto não fala mais da 1ª formação do ano.
    expect(lider).not.toHaveTextContent(/de antes da 1ª formação/);
  });

  test('decisões 39 e 45: a volta ao verde cita os três amarelos, que também valem na hora', async () => {
    renderizar();
    expect(await item(/^A volta ao verde depois de um alerta$/)).toHaveTextContent(/um vermelho, ou três amarelos, vale na hora/);
  });

  test('Tela 11: só o que o d3 deixa em aberto continua pergunta; o resto segue o documento (seção 6 da especificação)', async () => {
    renderizar();
    // Um cartão por pergunta: cada um guarda a sua.
    const perguntas: readonly [RegExp, RegExp][] = [
      // D13: a contagem do vermelho sai da coluna Contagem para os 4 campos caberem numa linha.
      [/^Tela 11: a contagem do vermelho depois dos 4 campos \(D13\)$/, /A contagem do vermelho logo depois dos 4 campos, para eles caberem numa linha \(D13\), pode ficar\?/],
      // Salvar um parâmetro não muda a cor em vigor: o Comitê decide (Q16; Interfaces v4 p. 15 e d3 p13).
      [/^Tela 11: parâmetro novo muda a cor em vigor na hora\?$/, /muda a cor em vigor na hora, como faz um dado novo, ou espera o Comitê, como a tela faz hoje\? Recomendação: espera o Comitê/],
      // Q14: onde ficam as chaves das sugestões.
      [/^Tela 11: as chaves das sugestões$/, /Onde ficam as 3 chaves na Tela 11/],
    ];
    for (const [titulo, pergunta] of perguntas) {
      const cartao = await leitura(titulo);
      expect(cartao).toHaveTextContent(pergunta);
      // A pergunta de um cartão não volta em outro.
      for (const [outro, outraPergunta] of perguntas) if (outro !== titulo) expect(cartao).not.toHaveTextContent(outraPergunta);
    }
    expect(await item(/^Tela 11: parâmetro novo muda a cor em vigor na hora\?$/)).toHaveTextContent(/Interfaces v4 \(p\. 15, zona 5/);
    expect(screen.queryByRole('heading', { name: /^Tela 11: o que a conta ainda não usa$/ })).toBeNull();
    // Os dias corridos, o link na abertura do ciclo e as 8 linhas da zona 3 já têm resposta no d3 e no Interfaces v4.
    const prazos = await respondido(/^Tela 11: dias corridos ou úteis nos prazos do vermelho e da pesquisa$/, 'Segue o documento (d3 p7, p14, p15, p16 e p21)');
    // motor1 (Desenho V3, p. 11): as ocorrências contam nos 3 meses até o fim do ciclo; a contagem do ano saiu.
    expect(prazos).not.toHaveTextContent(/12 meses|zerando em janeiro/);
    expect(prazos).toHaveTextContent(/as ocorrências dos 3 meses até o fim do ciclo \("Ocorrências no trimestre"\)/);
    expect(prazos).toHaveTextContent(/a resposta à pesquisa em 10 dias corridos depois do envio/);
    expect(prazos).not.toHaveTextContent(/dia 43/);
    // M9: a janela editável fica escrita como pendência.
    expect(prazos).toHaveTextContent(/Pendência: o d3 \(p19\) põe a janela das ocorrências na tabela de parâmetros/);
    expect(await respondido(/^Tela 11: os prazos das ações e do 1º contato com a SME$/, 'Segue o documento (Interfaces v4 p. 15; d3 p2)')).toHaveTextContent(
      /A zona 3 tem as 8 linhas do desenho/,
    );
    expect(await respondido(/^Tela 11: feriados e mensagens editáveis já na demonstração\?$/, 'Segue o documento (d3 p19, 10.8)')).toHaveTextContent(
      /Pendência: na demonstração, as duas abas ainda são só consulta/,
    );
    // Desde o B1, a escala da pesquisa é a do desenho (1 a 4, com 3,25 e 2,5): a pauta não pergunta mais.
    expect(prazos).not.toHaveTextContent(/escala de 1 a 5/);
    // Feriados e mensagens também exportam: a pauta não diz que só o cadastro e a auditoria.
    expect(await item(/^Tela 11: feriados e mensagens editáveis já na demonstração\?$/)).toHaveTextContent(/As 4 abas exportam em PDF e planilha/);
  });

  test('decisão 57: a reabertura do relatório do ciclo fica guardada, e a pauta diz isso', async () => {
    renderizar();
    expect(await item(/^Registros do coordenador e relatório do ciclo$/)).toHaveTextContent(/a reabertura fica guardada/);
    expect(await item(/^Registros do coordenador e relatório do ciclo$/)).toHaveTextContent(/um por coordenador, município e ciclo/);
  });

  test('de onde virá cada dado: os campos novos das decisões de 25/11 (36, 40, 41, 46, 48, 50 e 51)', async () => {
    renderizar();
    const pesquisa = await item(/^Pesquisa do articulador$/);
    expect(pesquisa).toHaveTextContent(/Os 6 itens \(de 1 a 4\)/);
    expect(pesquisa).toHaveTextContent(/uma por articulador do município/);
    expect(await item(/^Ocorrências$/)).toHaveTextContent(/data e hora do registro e da resposta/);
    const reuniao = await item(/^Reunião de escuta$/);
    expect(reuniao).toHaveTextContent(/data marcada/);
    expect(reuniao).toHaveTextContent(/até 5 dias úteis/);
    expect(await item(/^Registros do coordenador e relatório do ciclo$/)).toHaveTextContent(/um por coordenador, município e ciclo/);
    const comite = await item(/^Datas do Comitê$/);
    expect(comite).toHaveTextContent(/Não existe ainda/);
    expect(comite).toHaveTextContent(/extraordinário/);
    expect(await item(/^Coordenador de cada projeto$/)).toHaveTextContent(/Plano Anual/);
    const cor = await item(/^Cor do Semáforo$/);
    expect(cor).toHaveTextContent(/gestora pedagógica/);
    expect(cor).toHaveTextContent(/coordenadores/);
  });

  test('decisão 46: nenhum texto da página chama o projeto de contrato', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    expect(document.body.textContent ?? '').not.toMatch(/contrato/i);
  });

  // Rodada 2 de revisão: leituras que faltavam na pauta (algumas o d3 já respondia; as outras, o dono decide no dia 21).
  test('decisões 42 a 44 e 57: ao sair do vermelho pelo ciclo, as tarefas abertas do vermelho continuam (Sobral-CE)', async () => {
    renderizar();
    const sair = await respondido(/^Quando o município sai do vermelho, as tarefas abertas do vermelho continuam\?$/, 'Segue o documento (d3 p14, regras 3 a 5)');
    expect(sair).toHaveTextContent(/Sobral-CE/);
    expect(sair).toHaveTextContent(/série do acompanhamento quinzenal/);
    expect(sair).toHaveTextContent(/decisão 57/);
  });

  test('decisão 33 revista em 02/12 (plano, pergunta 3): 48 h corridas, dias corridos e dias úteis com os feriados', async () => {
    renderizar();
    const prazos = await item(/^Prazos das tarefas: horas, dias corridos e dias úteis$/);
    expect(prazos).toHaveTextContent(/48 h corridas/);
    expect(prazos).toHaveTextContent(/feriados nacionais e do Ceará/);
    expect(prazos).toHaveTextContent(/Caem as decisões 33, 34 e 37/);
    // A pergunta 29 (a) tinha a opção de descontar os feriados; o plano de 02/12 a adotou.
    const feriados = await respondido(/^Feriados contam como dia útil nos prazos\?$/, 'Segue o documento (d3 p14, regra 1)');
    // B2: os feriados por UF ficam como pendência escrita.
    expect(feriados).toHaveTextContent(/Pendência: os feriados estaduais das outras UFs/);
    expect(feriados).not.toHaveTextContent(/ainda contam de segunda a sexta/);
    expect(feriados).toHaveTextContent(/descontando também os feriados/);
    expect(feriados).toHaveTextContent(/23\/11/);
  });

  test('decisão 51, revista pela S10: a segunda resposta do município entra, mesmo de outra pessoa', async () => {
    renderizar();
    const uma = await item(/^Uma resposta por projeto: e se outra pessoa do mesmo projeto já respondeu\?$/);
    expect(within(uma).getByText('Segue o documento (d3 p7 e p9); decisão 51')).toBeInTheDocument();
    expect(uma).toHaveTextContent(/d3 p7: "uma resposta por token"/);
    // d3 p7: quem responde é o diretor de ensino, o técnico que acompanha os projetos ou o secretário.
    expect(uma).toHaveTextContent(/diretor\(a\) de ensino, técnico\(a\) que acompanha os projetos ou secretário\(a\)/);
    expect(uma).toHaveTextContent(/Não há mais recusa/);
    expect(uma).toHaveTextContent(/Revista em 02\/12 \(S10\)/);
  });

  test('decisões 34 e 50: a meta de 48 h da resposta à ocorrência conta horas corridas (d3 p8, p14 e p19)', async () => {
    renderizar();
    const meta = await respondido(/^Meta de 48 h da resposta à ocorrência: horas corridas ou dias úteis\?$/, 'Segue o documento (d3 p8, p14 e p19)');
    expect(meta).toHaveTextContent(/66 h/);
    expect(meta).toHaveTextContent(/2 dias úteis/);
  });

  test('decisão 36: quem faz a observação de formação do amarelo e quem recebe o alerta do prazo seguem o d3 (p14 e p20)', async () => {
    renderizar();
    const obs = await respondido(/^Observação de formação do amarelo: quem faz e quem recebe o alerta do prazo\?$/, 'Segue o documento (d3 p14 e p20)');
    expect(obs).toHaveTextContent(/gestora pedagógica/);
    expect(obs).toHaveTextContent(/decisão 36/);
    // Plano de 02/12, pergunta 3: a observação nasce no sistema (a decisão 94, de registrá-la na DFF, caiu).
    expect(obs).toHaveTextContent(/nasce no sistema \(plano, pergunta 3\)/);
    expect(obs).not.toHaveTextContent(/decisão 94/);
    expect(obs).toHaveTextContent(/O alerta do prazo vai ao responsável pela tarefa e à SPE, um dia antes e no vencimento \(p20\)/);
    expect(obs).not.toHaveTextContent(/V2 p14/);
    expect(obs).toHaveTextContent('à gestora pedagógica, aos coordenadores do município e à SPE, um dia antes e no vencimento.');
    expect(obs).toHaveTextContent(/registra a observação inteira na Tela 6/);
    expect(obs).not.toHaveTextContent(/o formulário da observação/);
  });

  test('d3 p14: a ata de qualquer reunião conclui a reunião com a Secretaria do vermelho fica como leitura, para decidir', async () => {
    renderizar();
    const ata = await leitura(/^Reunião com a Secretaria do vermelho: a ata de qualquer reunião com o município a conclui\?$/);
    expect(ata).toHaveTextContent(/inclusive a de escuta já marcada/);
    expect(ata).toHaveTextContent(/Uma reunião só pode cumprir as duas tarefas \(escuta e reunião do vermelho\)\?/);
  });

  test('decisão 38 e d3 p13: o dado registrado com atraso conta do registro (B5); nenhuma tarefa nasce vencida', async () => {
    renderizar();
    const atraso = await respondido(/^Dado registrado com atraso: as tarefas contam do dia do dado ou do dia do registro\?$/, 'Segue o documento (d3 p13 e p14, regra 2)');
    expect(atraso).toHaveTextContent(/contam do dia em que o dado é registrado/);
    expect(atraso).toHaveTextContent(/DecididoAs tarefas contam do registro/);
    expect(atraso).not.toHaveTextContent(/já nascem vencidos/);
  });

  test('decisões 48 e 50 (rodada 3): a queixa do momento reservado conta o tempo de resposta do registro da ata; fica como leitura', async () => {
    renderizar();
    const queixa = await respondido(/^Queixa feita na reunião e registrada com a ata: de onde conta o tempo de resposta\?$/, 'Segue o documento (d3 p8)');
    expect(queixa).toHaveTextContent(/momento reservado/);
    expect(queixa).toHaveTextContent(/conta do dia e da hora em que a ata \(ou o momento reservado\) é registrada na Tela 9/);
    expect(queixa).not.toHaveTextContent(/a tela da ata pede essa hora/);
    expect(queixa).toHaveTextContent(/5 dias úteis/);
  });

  test('decisão 42 (rodada 3): só o vermelho desfeito pelo Comitê cancela as tarefas; as do amarelo seguem abertas', async () => {
    renderizar();
    const confirmar = await item(/^Confirmar o vermelho na hora não reabre as tarefas$/);
    expect(confirmar).toHaveTextContent(/as abertas de qualquer cor continuam/);
    expect(confirmar).toHaveTextContent(/a decisão 42 .* e a 43 .* caíram em 02\/12/);
  });

  test('decisão 49 e M17: a convergência cruza a cor da pesquisa com a do I4, das ocorrências dos 3 meses até o fim do ciclo', async () => {
    renderizar();
    const conv = await respondido(/^Convergência: quem entra na conta e o que é "concordar"$/, 'Segue o documento (d3 p10, p11 e p19)');
    expect(conv).toHaveTextContent(/3 meses até o fim do ciclo/);
    expect(conv).toHaveTextContent(/A matriz 3 × 3 cruza essa cor com a da pesquisa \(d3 p19\)/);
    expect(conv).not.toHaveTextContent(/ocorrências do ano/);
  });

  test('Q17: o prazo em dias corridos ou "no semestre" que cai no fim de semana passa para a segunda-feira; fica como leitura', async () => {
    renderizar();
    const fim = await leitura(/^Prazo em dias corridos ou "no semestre" que cai no fim de semana ou feriado: vence no dia ou no dia útil seguinte\?$/);
    expect(fim).toHaveTextContent(/31\/05\/2027/);
    expect(fim).toHaveTextContent(/segunda-feira/);
    // R4 (releitura de 04/12): "dias" são corridos; a passagem para a segunda é leitura do protótipo, não a decisão 33.
    expect(fim).not.toHaveTextContent(/dias úteis \(decisão 33\)/);
    expect(fim).toHaveTextContent(/Leitura do protótipo por cima do d3/);
  });

  test('Telas 7.0 e 7.2: o que o protótipo fez sem desenho registra o "Escolher outra atividade" e a porta do formador no F5', async () => {
    renderizar();
    const item = await leitura(/^Telas 7\.0 e 7\.2: o que o protótipo fez sem desenho$/);
    expect(item).toHaveTextContent(/Escolher outra atividade/);
    expect(item).toHaveTextContent(/recarrega a página \(F5\) nela, entra como Formador/);
    expect(item).toHaveTextContent(/elas informam a data do alinhamento/);
  });

  test('decisão 35 (rodada 4): o exemplo do prazo em meses bate com a conta (31/08/2026 + 6 meses dá domingo, vence na segunda 01/03/2027)', async () => {
    renderizar();
    // R13: a observação vale no ciclo; fica a pergunta da visita técnica (d3 p14 × p15).
    const bimestre = await leitura(/^Visita técnica no vermelho: 6 meses depois da publicação ou até o fim do semestre do calendário \(d3 p14 × p15\)\?$/);
    expect(bimestre).toHaveTextContent(/28\/02\/2027, um domingo.*01\/03\/2027/);
    expect(bimestre).not.toHaveTextContent(/31\/12 mais 2 meses dá 28\/02\)/);
  });

  test('decisões 46 e 51 (rodada 4): o Amigos do Bem fica fora do Semáforo; fica como leitura', async () => {
    renderizar();
    const fora = await leitura(/^Amigos do Bem no Semáforo: entra\?$/);
    expect(fora).toHaveTextContent(/fica fora do Semáforo/);
    expect(fora).toHaveTextContent(/Petrolina-PE e Santana do Ipanema-AL/);
  });

  test('decisão 73 e d3 p14 a p16: o link sai na abertura do ciclo, com o envio registrado por município (B1b)', async () => {
    renderizar();
    const envio = await respondido(/^Quando a gestora manda o link da pesquisa\?$/, 'Segue o documento (d3 p14, p15 e p16)');
    // B1b: o dia 43 saiu; a gestora de referência registra o envio de cada município.
    expect(envio).not.toHaveTextContent(/dia 43/);
    expect(envio).toHaveTextContent(/na abertura do ciclo/);
    expect(envio).toHaveTextContent(/registra o envio de cada município/);
    expect(await item(/^Pesquisa respondida em até 10 dias após o envio$/)).not.toHaveTextContent(/1º dia útil/);
  });

  test('decisões 81 e 82, revistas pela D22: as fichas vêm pré-preenchidas e o coordenador só escreve o não realizado', async () => {
    renderizar();
    const relatorio = await respondido(/^Relatório do ciclo: o que vem pronto do sistema e o que o coordenador escreve\?$/, 'Segue o documento (d3 p8 e p19) e D22 (03/12)');
    expect(relatorio).toHaveTextContent(/a ficha A \(formação\) vem pré-preenchida com o evento do sistema/);
    expect(relatorio).toHaveTextContent(/a ficha C \(visita\), com o pedido de viagem/);
    expect(relatorio).toHaveTextContent(/só escreve uma frase por atividade não realizada \(Tela 7\.3\)/);
  });

  test('decisões 61 e 62, revistas em 04/12: 1 gestora de referência por município; as outras acompanham', async () => {
    renderizar();
    const compartilhada = await respondido(/^Gestora compartilhada: o que ela faz no município\?$/, 'Decidido pelo dono (04/12)');
    expect(compartilhada).toHaveTextContent(/substitui a decisão 62/);
    expect(compartilhada).toHaveTextContent(/propor ajuda fica fora do sistema/);
    // P13: a resposta da 61 traz a regra de 04/12, sem a gestora compartilhada.
    const referencia = await respondido(/^Quem é a gestora de referência de cada município/, 'Decidido (decisão 61)');
    expect(referencia).toHaveTextContent(/Cada município tem 1 gestora de referência \(d3 p5; dono 04\/12\)/);
    expect(referencia).toHaveTextContent(/As outras gestoras veem os dados de todos os municípios/);
    expect(referencia).not.toHaveTextContent(/compartilhada/);
    // P5 (D1): quem lê o momento reservado.
    const reservado = await respondido(/^Quem vê o registro do momento reservado/, 'Segue o documento (d3 p4 e p5) e decisão de 04/12');
    expect(reservado).toHaveTextContent(
      /Leem a gestora de referência do município, a SPE e a Gerente Operacional \(coluna única "SPE \/ Oper\.", d3 p5\), a Líder do NFP e a Diretoria \(04\/12\)\. Nunca o coordenador\. As outras gestoras não leem\./,
    );
    expect(reservado).not.toHaveTextContent(/principal/);
  });

  test('decisões 20 e 58: quem grava na carteira o remanejamento aplicado fica como leitura', async () => {
    renderizar();
    const carteira = await leitura(/^Quem grava na carteira o remanejamento aplicado\?$/);
    expect(carteira).toHaveTextContent(/decisão 58/);
    expect(carteira).toHaveTextContent(/decisão 20/);
    expect(await item(/^Coordenador de cada projeto$/)).toHaveTextContent(/decisão 58/);
  });

  test('"Já decidido" não promete selo nos cartões para as decisões que não têm ponto na primeira parte', async () => {
    renderizar();
    const secao = (await screen.findByRole('heading', { name: 'Já decidido' })).closest('section') as HTMLElement;
    expect(secao).not.toHaveTextContent(/decisões 30 a 94\), que também aparecem nos cartões/);
    expect(secao).toHaveTextContent(/as que respondem a um ponto da pauta também aparecem no cartão dele, em “Já respondido \(documento ou dono\)”/);
    // A decisão 94 caiu no plano de 02/12: não aparece com o selo verde de decidida.
    expect(within(secao).queryByText('Decidido (decisão 94)')).toBeNull();
  });

  test('M23: o alerta "um dia antes" conta o dia corrido (d3 p14, regra 1, e p20; B8)', async () => {
    renderizar();
    const antes = await respondido(/^Alerta de prazo "um dia antes": dia corrido ou dia útil\?$/, 'Segue o documento (d3 p14, regra 1, e p20)');
    expect(antes).toHaveTextContent(/o aviso da tarefa que vence na segunda sai no domingo/);
    expect(antes).not.toHaveTextContent(/na sexta-feira, avisa a tarefa que vence na segunda/);
  });

  test('rodada 5 (decisão 50): a ocorrência sem resposta passada das 48 h fica fora da conta da meta; fica como leitura', async () => {
    renderizar();
    const semResposta = await leitura(/^Ocorrência sem resposta há mais de 48 h: conta como fora da meta\?$/);
    expect(semResposta).toHaveTextContent(/só as ocorrências já respondidas/);
    expect(semResposta).toHaveTextContent(/Sem resposta/);
  });

  test('decisão 77 caiu (D22): o relatório é do ciclo, e a virada do mês saiu da pauta (E-2)', async () => {
    renderizar();
    const relatorio = await item(/^Relatório do ciclo até o 5º dia útil depois do fim$/);
    expect(relatorio).toHaveTextContent(/Não há mais relatório mensal/);
    expect(relatorio).toHaveTextContent(/uma frase por atividade não realizada \(com a nova data, que entra no ciclo seguinte, D24\)/);
    expect(relatorio).toHaveTextContent(/Caiu em 03\/12 \(D22/);
    expect(screen.queryByRole('heading', { level: 4, name: /^Relatório do último mês do ciclo/ })).toBeNull();
  });

  test('as propostas do d3 p21 ("a validar · Gestão do coordenador") ficam num cartão só, para validar com a gestão', async () => {
    renderizar();
    const propostas = await leitura(/^Gestão do coordenador: as propostas do d3 p21 a validar com a gestão$/);
    expect(propostas).toHaveTextContent(/a validar · Gestão do coordenador/);
    expect(propostas).toHaveTextContent(/Sem desenho no PDF/);
    expect(propostas).toHaveTextContent(/Proposta do documento \(d3 p21\): validar com a gestão/);
    for (const trecho of [/ações 12 e 19/, /ação 31/, /ações 8 e 30/, /datas-âncora/, /7\.0 a 7\.3/]) expect(propostas, String(trecho)).toHaveTextContent(trecho);
    for (const antigo of [/^Visita = acompanhamento de sala\?$/, /^A atividade de estudo \(ação 31\) conta como formação\?$/, /^Prazos das ações 8 e 30/, /^Distribuição das ações nos 4 ciclos$/]) {
      expect(screen.queryByRole('heading', { name: antigo })).toBeNull();
    }
  });

  test('rodada 5: a reunião de escuta marcada na tela é uma por vez, a 30 dias ou mais da outra; fica como leitura', async () => {
    renderizar();
    const reuniao = await respondido(/^Reunião de escuta: uma por vez, a 30 dias ou mais da outra\?$/, 'Segue o documento (d3 p14, regras 4 e 5)');
    expect(reuniao).toHaveTextContent(/Jequié-BA/);
    expect(reuniao).toHaveTextContent(/periodicidade sai da cor em vigor/);
  });

  test('rodada 5 (decisões 42, 43 e 57): desfazer o vermelho na hora devolve a tarefa que ele tinha substituído; fica como leitura', async () => {
    renderizar();
    const desfazer = await respondido(/^O Comitê desfaz o vermelho na hora: a tarefa que ele substituiu volta\?$/, 'Segue o documento (d3 p14, regras 3 e 5)');
    expect(desfazer).toHaveTextContent(/Sobral-CE/);
    expect(desfazer).toHaveTextContent(/continua aberta, e não nasce outra/);
    expect(desfazer).toHaveTextContent(/série encerrada/);
  });

  test('decisão 36 (rodada 3): a reunião de escuta tem situação (a agendar e em dia); só a pesquisa e o acompanhamento são texto', async () => {
    renderizar();
    const quem = await item(/^Quem faz cada tarefa de cada cor$/);
    expect(quem).not.toHaveTextContent(/sem prazo nem situação/);
    expect(quem).toHaveTextContent(/a agendar/);
  });

  test('revisão do B1: as frases dos itens 1, 4, 5 e 6 da pesquisa foram escritas no protótipo e esperam o dono', async () => {
    renderizar();
    const ponto = await item(/^Texto dos 6 itens da pesquisa$/);
    expect(ponto).toHaveTextContent('V3 p. 11 dá só os itens 2 e 3; d3 p7 dá os assuntos');
    expect(ponto).toHaveTextContent('"A parceria apoia a rede nas avaliações internas."');
    expect(ponto).toHaveTextContent('Aprovar as frases dos itens 1, 4, 5 e 6?');
  });

  // Especificação de fidelidade de 02/12/2026: o Semáforo segue o desenho V3; as telas sem desenho ficam marcadas.
  test('o Semáforo segue o desenho V3: a moldura, as telas sem desenho no PDF, o sino e o item ativo do menu', async () => {
    renderizar();
    const moldura = await cartao('O Semáforo segue o desenho V3');
    expect(moldura).toHaveTextContent(/Mapa da plataforma/);
    expect(moldura).toHaveTextContent(/"Ver como"/);
    expect(moldura).toHaveTextContent(/em que marco/);
    const semDesenho = await cartao('Telas sem desenho no PDF');
    for (const tela of ['Tarefas', 'Municípios', 'Minhas ocorrências', 'Relatórios do ciclo', 'Resultados dos meus municípios', 'Plano de ação', 'Ler devolutiva']) {
      expect(semDesenho, tela).toHaveTextContent(tela);
    }
    expect(semDesenho).toHaveTextContent(/"sem desenho no PDF"/);
    expect(semDesenho).toHaveTextContent(/Minhas ocorrências já está montada \(PR I\)/);
    expect(semDesenho).toHaveTextContent(/Relatórios do ciclo já chegou/);
    // Tela 6: o que falta (a Tela 7) e onde o protótipo saiu do desenho.
    const tela6 = await cartao('Tela 6: observações e relatórios do ciclo da gestora pedagógica');
    expect(tela6).toHaveTextContent(/não enviado/);
    // A aba "Observações" da Ficha já lê a Tela 6 (m-pedagogica 0 e 3): o que falta é editar a observação concluída.
    const aba = await cartao('Tela 6: editar uma observação já concluída');
    expect(aba).toHaveTextContent(/Ainda falta editar uma observação já concluída \(d3 p5/);
    expect(within(aba).getByText('Segue o documento (d3 p5)')).toBeInTheDocument();
    expect(aba).toHaveTextContent(/também as da amostra/);
    expect(aba).toHaveTextContent(/Registrada pela gestora pedagógica \(Tela 6\)/);
    expect(tela6).not.toHaveTextContent(/aba "Observações" da Ficha/);
    // Amostra: a gestora escolhe o município; relatório do ciclo (i4 p07): a prévia, o não enviado e a regra E-7.
    expect(tela6).toHaveTextContent(/escolhe no registro em qual observou/);
    expect(tela6).toHaveTextContent(/prévia NN%/);
    expect(tela6).toHaveTextContent(/faixa 90\/70 \(D23\)/);
    expect(tela6).toHaveTextContent(/E-7/);
    // O reenvio do relatório reaberto é da Tela 7.3 (frente L).
    expect(tela6).toHaveTextContent(/Tela 7\.3/);
    // d3 p7 e p14: a amostra é 1 por coordenador por semestre, e a tarefa do amarelo é do município (já respondido).
    expect(tela6).toHaveTextContent(/a tarefa do amarelo é do município \(d3 p14\)/);
    expect(tela6).not.toHaveTextContent(/\bV2\b/);
    // A observação por município, vista na prática: concluir a do coordenador fecha só a tarefa do município observado.
    expect(tela6).toHaveTextContent(
      /Concluir a observação do coordenador fecha só a tarefa do município observado; em Sobral a tarefa do amarelo segue aberta na Tela 3 até alguém observar ali\./,
    );
    // i4 p07 e motor1: "enviado" quando o coordenador enviou o relatório do ciclo de todos os municípios dele.
    expect(tela6).toHaveTextContent(/"enviado" quando o coordenador enviou o de todos os municípios dele/);
    // D4 (Q11 e a amostra): só o roteiro e a observação feita fora da Tela 6 ficam como pergunta.
    expect(tela6).toHaveTextContent(/Para decidirQuais são os itens do roteiro da observação\?/);
    expect(tela6).toHaveTextContent(/conta como a da amostra do semestre/);
    expect(tela6).not.toHaveTextContent(/2 meses depois da publicação\?/);
    // Concluir a observação conclui a tarefa do amarelo; a visita técnica de Sobral (fora do vermelho) fica na Z5.
    expect(tela6).not.toHaveTextContent(/ainda não conclui essa tarefa/);
    expect(tela6).not.toHaveTextContent(/fica em Tarefas/);
    const foraDoDesenho = await cartao('Tela 6: onde o protótipo saiu do desenho');
    expect(foraDoDesenho).toHaveTextContent(/Abaixo de 1200 px/);
    expect(foraDoDesenho).toHaveTextContent(/A6/);
    // Só de 1280 a 1314 px, com o menu lateral, o nome do coordenador ainda quebra na Z2.
    expect(foraDoDesenho).toHaveTextContent(/só de 1280 a 1314 px, com o menu lateral/);
    // O "Registrar" de cada linha fica na tela Tarefas (PR H); a Z5 leva a ela.
    expect(foraDoDesenho).toHaveTextContent(/A Z5 não tem o "Registrar" de cada linha: ele fica na tela Tarefas/);
    // A lista "Município" da Z3 não está no desenho.
    expect(foraDoDesenho).toHaveTextContent(
      /A Z3 tem a lista "Município" quando o coordenador tem mais de um município em alerta, ou mais de um município na amostra; o desenho não tem esse campo\./,
    );
    // A 1280 px, o nome em duas linhas é a exceção registrada; a outra saída (tabela compacta) fica para o dono.
    expect(foraDoDesenho).toHaveTextContent(/o protótipo ficou com o nome em duas linhas, e o dono escolhe/);
    // WCAG 1.4.4: com a fonte do navegador maior, a Z2 vira cartões.
    expect(foraDoDesenho).toHaveTextContent(/Com a fonte do navegador maior que a padrão .* a Z2 vira cartões/);
    const sino = await cartao('Sino de alertas na barra');
    expect(sino).toHaveTextContent(/link direto para o município ou a tarefa/);
    // B8 (d3 p14, regra 1): os avisos contam em dia corrido; o lembrete das 48 h fica como pendência.
    expect(sino).toHaveTextContent(/os avisos contam em dia corrido/);
    expect(sino).toHaveTextContent(/Pendência: o lembrete da ocorrência "não tratada em 48 h"/);
    expect(sino).not.toHaveTextContent(/Leituras a validar/);
    expect(await cartao('Item ativo do menu')).toHaveTextContent(/4,74:1/);
    // O desenho contra as decisões que a página mostra: a 22 caiu com o plano de 02/12 (pergunta 3); a 21 foi revista no
    // Semáforo (d3 p4 e p17, D2 P32).
    const comLogin = await cartao('Coordenador e Relacionamento com login no desenho');
    expect(within(comLogin).getByText('Segue o documento (d3 p4, p17) e D19 (03/12)')).toBeInTheDocument();
    expect(comLogin).toHaveTextContent(/sem o link para a Ficha e sem a cor do município \(matriz do d3, p5\)/);
    expect(comLogin).toHaveTextContent(/A decisão 22 caiu com o plano de 02\/12 \(pergunta 3\): o Relacionamento registra a ocorrência com login/);
    expect(comLogin).toHaveTextContent(/A decisão 21 foi revista no Semáforo \(d3 p4 e p17\)/);
    expect(comLogin).toHaveTextContent(/DecididoNo Semáforo, o coordenador e o formador entram com login; no ICA, a decisão 21 continua\./);
    expect(comLogin).toHaveTextContent(/O formador virou o 8º perfil \(D19\)/);
    // Decisão do dono de 03/12, por cima do PDF: os idealizadores vão comparar as setas com o desenho.
    const setas = await cartao('Setas de tendência: ▲ melhorou e ▼ piorou');
    // D3 (P18): a origem cita o d3 p17 (10.1).
    expect(setas).toHaveTextContent(/O d3 \(p17, 10\.1, padrão visual\) e o PDF de telas \(p\. 1 e p\. 2\) desenham ▲ piorou e ▼ melhorou/);
    expect(setas).toHaveTextContent(/▲ melhorou em verde e ▼ piorou em vermelho, em todas as telas do Semáforo/);
    expect(within(setas).getByText('Decidido pelo dono (03/12)')).toBeInTheDocument();
    const lider = await cartao('A Líder do NFP no Comitê');
    expect(lider).toHaveTextContent(/D4/);
    expect(lider).toHaveTextContent(/só para ler/);
    // D3 (P34): a Diretoria segue a Líder também no Comitê.
    expect(lider).toHaveTextContent(/a Diretoria \(que segue a Líder, 04\/12\)/);
    // D3 (P35, M15 e B6): a demonstração abre em consolidação; a trava da 6ª regra vale só na prévia (S3).
    const cicloAberto = await cartao('A Tela 1 com o ciclo ainda aberto');
    expect(cicloAberto).toHaveTextContent(/Fase: em consolidação; a trava vale só na prévia \(S3\)/);
    expect(cicloAberto).toHaveTextContent(/cor publicada mantida até o ciclo fechar/);
    expect(cicloAberto).toHaveTextContent(/Ciclo 3: sem resposta em 2 ciclos · cor mantida até o ciclo fechar/);
    expect(cicloAberto).toHaveTextContent(/Fora da fase aberta, a cor sugerida segue as 5 regras do desenho/);
    expect(cicloAberto).toHaveTextContent(/todos verdes com dado \(N sem dado\)/);
    expect(cicloAberto).not.toHaveTextContent(/mas a tela já mostra "Fase: em Comitê"/);
    expect(within(cicloAberto).getByText('Segue o documento (d3 p12, p15 e p16)')).toBeInTheDocument();
    // Revisão de acessibilidade do PR E (03/12): duas saídas do desenho para o dono confirmar.
    const nomeDaCor = await cartao('O nome da cor na pílula da decisão');
    expect(nomeDaCor).toHaveTextContent(/WCAG 1\.4\.1/);
    expect(nomeDaCor).toHaveTextContent(/"1 reclamação · vermelho"/);
    expect(nomeDaCor).toHaveTextContent(/A1/);
    const tablet = await cartao('A decisão embaixo das colunas no tablet');
    expect(tablet).toHaveTextContent(/865 px/);
    expect(tablet).toHaveTextContent(/"Confirmar cor" devolve o foco ao cartão/);
    const data = await cartao('Onde a SPE marca a data do Comitê ordinário');
    expect(data).toHaveTextContent(/decisão 40/);
    expect(data).toHaveTextContent(/"Comitê ordinário", sem a data/);
    const pelaMetade = await cartao('O Comitê da demonstração começa pela metade');
    expect(pelaMetade).toHaveTextContent(/"42 de 60 cores confirmadas"/);
    expect(pelaMetade).toHaveTextContent(/80 de 88/);
    expect(pelaMetade).toHaveTextContent(/os 3 primeiros de cada cor, sem o selo "confirmada"/);
    expect(moldura).toHaveTextContent(/cabeçalho da página do PDF/);
    // Tela 4 refeita no desenho (PR O): D9 e D10 decididos; o que o desenho não diz fica para conferir.
    const tela4 = await cartao('Tela 4 · Indicadores para a SPE');
    expect(tela4).toHaveTextContent(/Média \| NPS/);
    expect(tela4).toHaveTextContent(/zonas 4 e 5/);
    expect(tela4).toHaveTextContent(/ver os N/);
    expect(tela4).toHaveTextContent(/duas casas/);
    // Quem vê a Tela 4 já tem resposta no d3 (p17 e p18, "Público: SPE"): a pergunta saiu (D2, S12); fica só o ciclo de
    // abertura (D5).
    expect(tela4).not.toHaveTextContent(/P12/);
    expect(tela4).toHaveTextContent(/Só a SPE e a Gerente Operacional abrem a tela \(d3 p17 e p18/);
    expect(tela4).toHaveTextContent(/Para decidirA tela abre no último ciclo fechado \(Ciclo 3 · 2026, 3 barras na zona 3\) ou no ciclo aberto/);
    expect(tela4).not.toHaveTextContent(/A média com duas casas \(3,24 e 3,25 não se confundem\) ou com uma/);
    expect(tela4).toHaveTextContent(/abre no último ciclo fechado \(na demonstração, o já publicado\)/);
    expect(tela4).toHaveTextContent(/a pesquisa é do município \(S10\)/);
    expect(tela4).not.toHaveTextContent(/a pesquisa é por projeto/);
    // Com o B2 (4 ciclos por ano), a Z3 cabe as contagens em linha, como no desenho; o Ciclo 5 · 2026 não existe mais.
    expect(tela4).toHaveTextContent(/Com os 4 ciclos por ano \(B2\), as contagens da zona 3 ficam em linha \("72 · 14 · 2"\), como no desenho/);
    expect(tela4).not.toHaveTextContent(/5 ou 6 ciclos|Ciclo 5 · 2026/);
    // A demonstração abre quase toda verde na Z2, também com a nota de 1 a 4 (B1): o âmbar por coordenador pede história nova.
    expect(tela4).toHaveTextContent(/a tela abre quase toda verde/);
    expect(tela4).toHaveTextContent(/Com a nota de 1 a 4 \(B1\), a satisfação por coordenador fica toda verde no ciclo que abre \(de 3,55 a 3,77 no Ciclo 3 · 2026\); o âmbar por coordenador aparece no Ciclo 1 · 2026 \(Joelma Furtado, 3,22\)/);
    // A zona 1 abre com as 4 metas atingidas: o B1 e o B2 não mexem nas escutas nem nos planos; o texto diz onde está o âmbar.
    expect(tela4).toHaveTextContent(/Na zona 1, o ciclo publicado \(Ciclo 3 · 2026\) abre com as 4 metas atingidas, e o ciclo aberto também \(a taxa de resposta, em 43%, fica com o selo neutro enquanto a pesquisa está aberta\); fora da meta ficam as reuniões de escuta do Ciclo 2 · 2026 \(99%\) e as do Ciclo 2 · 2025 \(0%/);
    // Desde o B1, a escala é a de 1 a 4 (decisão de 02/12), e a legenda segue os parâmetros.
    expect(tela4).toHaveTextContent(/A escala é a de 1 a 4 do B1 \(verde ≥ 3,25 · amarelo ≥ 2,5\)/);
    expect(tela4).not.toHaveTextContent(/1 a 5/);
    // PR I: a Tela 8 e o que o desenho não define (os canais, a hora, o rascunho e o resumo da D22).
    const tela8 = await cartao('Tela 8: registro de ocorrência');
    expect(tela8).toHaveTextContent(/Telefone, WhatsApp, E-mail e Presencial/);
    expect(tela8).toHaveTextContent(/não tira o vermelho/);
    expect(tela8).toHaveTextContent(/rascunho automático e resumo antes de enviar/);
    // As exceções medidas, o que fica para outro PR e a dúvida da origem quando quem registra é a gestora.
    expect(tela8).toHaveTextContent(/A 1024 px, os 4 campos da zona 1 ficam em 2 linhas/);
    expect(tela8).toHaveTextContent(/"Registrar ocorrência" do painel da gestora \(N21\) abre a Tela 8 com o perfil dela/);
    expect(tela8).toHaveTextContent(/Quando a gestora registra pela Tela 8, qual é a origem\?/);
    expect(tela8).toHaveTextContent(/encaminhada/);
    // Tela 9: a soma do município foi decidida no plano de 02/12 (pergunta 3); a decisão 46 caiu e não volta como pergunta.
    const tela9 = await cartao('Tela 9: registro da reunião de escuta');
    expect(tela9).not.toHaveTextContent(/pior projeto|decisão 46/);
    expect(tela9).toHaveTextContent(/só com a carteira da gestora/);
    expect(tela9).toHaveTextContent(/os que chegam depois da ata somam/);
    // D5 (R10): editar (d3 p5, "C, E, V") e o resumo antes de enviar (d3 p19, 10.7) viram pendência; fica só o seletor.
    expect(tela9).toHaveTextContent(/Pendência: editar a ata e o momento reservado \(d3 p5, "C, E, V"\) e o resumo antes de enviar \(d3 p19, 10\.7\) entram na versão real/);
    expect(tela9).toHaveTextContent(/Para decidirO seletor de município fica \(só com a carteira da gestora\) ou sai\?$/);
    // A reunião é uma por vez, também na Tela 9.
    expect(tela9).toHaveTextContent(/a reunião é uma por vez/);
    expect(tela9).toHaveTextContent(/abre essa reunião, só para leitura, com a data a partir da qual a próxima entra/);
    // N20 leva a carteira da gestora; a SPE, a Líder e a pedagógica chegam pela Ficha (j-escuta 1 a 3); o S9 com
    // atraso vai ao dono.
    expect(tela9).toHaveTextContent(/\(N20\) leva a carteira dela no endereço/);
    expect(tela9).toHaveTextContent(/chegam pelas abas "Escutas" e "Momento reservado" da Ficha do município/);
    // S9: o d3 (p7) pede o registro no mesmo dia; aceitar com atraso fica como pendência.
    expect(tela9).toHaveTextContent(/Pendência: o d3 \(p7\) pede o registro do momento reservado no mesmo dia da reunião/);
    expect(tela9).not.toHaveTextContent(/aceitar com atraso \(como agora\) ou recusar\?/);
    // C2 (04/12): a gestora que não é a de referência lê sem registrar.
    expect(tela9).toHaveTextContent(/lê a tela sem registrar e sem a aba do momento reservado/);
    // D5: os pontos de desenho e de demonstração ficam no tema próprio, longe das regras.
    const demonstracao = (await screen.findByRole('heading', { level: 3, name: 'Desenho e demonstração' })).closest('section') as HTMLElement;
    for (const c of [tela4, tela9, tablet, data, pelaMetade, semDesenho, foraDoDesenho]) expect(demonstracao.contains(c)).toBe(true);
    // D2 (P30): só a Q13 fica como pergunta na Tela 8; o resto vira pendência ou resposta do d3.
    expect(tela8).toHaveTextContent(/Para decidirQual é a lista de canais \(o d3 p6 só tem o campo "canal"\)\?/);
    expect(tela8).toHaveTextContent(/Pendência: o d3 \(p8\) conta as 48 h do registro/);
    expect(tela8).not.toHaveTextContent(/A gestora pode rever o tipo de uma ocorrência de um ciclo já publicado\?/);
  });

  test('Tela 5 (PR N): Municípios já chegou, os desvios do desenho e o escopo da gestora de referência', async () => {
    renderizar();
    const semDesenho = await item(/^Telas sem desenho no PDF$/);
    expect(semDesenho).toHaveTextContent(/Municípios já chegou: é o modo Lista da Tela 5/);
    const desvios = await item(/^Tela 5: onde o protótipo saiu do desenho$/);
    expect(desvios).toHaveTextContent(/18 dos 24 primeiros nomes quebram no meio da palavra/);
    expect(desvios).toHaveTextContent(/\(a\) como está.*\(b\) as zonas 4 e 5 abaixo do mosaico/);
    // Medido na prévia em 04/12: o "Como ler esta tela" abre ao lado a 1700 px (`COMO_LER_AO_LADO`), e não a 1536 nem a
    // 1600; antes disso, o mosaico chega a 6 por linha.
    expect(desvios).toHaveTextContent(
      /5 a 1440 e 6 entre ~1545 e 1699 px; a partir de 1700 px a coluna "Como ler esta tela" vai para o lado e o mosaico volta a 4 \(5 a 1800 e 6 a 1920\)/,
    );
    expect(desvios).not.toHaveTextContent(/1536/);
    // As listas de nome com a largura de "Todas ▾": os filtros numa linha a 1920 px, como no desenho (medido na prévia).
    expect(desvios).toHaveTextContent(/os filtros ficam numa linha só a 1920 px, com o Como ler ao lado, e em 2 linhas de 1024 a ~1900 px/);
    expect(desvios).toHaveTextContent(/No modo Lista, a tabela mostra 24 linhas e "ver todos", como o mosaico/);
    expect(desvios).toHaveTextContent(/o link "ver os N que faltam", que o desenho não tem \(ele mostra 2 e nenhum link\)/);
    // Decisão do dono de 04/12 (D2, P27): a gestora de referência consulta a rede inteira (C3); age só na carteira dela.
    const escopo = await respondido(/^Escopo da gestora de referência na Tela 5 e em Municípios$/, 'Decidido pelo dono (04/12)');
    expect(escopo).toHaveTextContent(/"Sua carteira \(cerca de 15 municípios\)"/);
    expect(escopo).toHaveTextContent(/vê a rede inteira, com o filtro "Gestora de referência" e a coluna "Gestora"/);
    expect(escopo).toHaveTextContent(/DecididoA gestora de referência consulta a rede inteira; ações, tarefas e alertas só na carteira dela\./);
    expect(escopo).not.toHaveTextContent(/o selo "carteira de"/);
    // D4 (Q15): a origem cita o d3 (p4 e p16) e o Interfaces v4 (p. 6).
    const balanco = await leitura(/^Encontro de balanço anual: quem registra e onde$/);
    expect(balanco).toHaveTextContent(/Desenho V3 p\.4 e p\.16 \(d3\); Interfaces v4 p\.6/);
    expect(balanco).toHaveTextContent(/só leitura/);
    expect(balanco).toHaveTextContent(/quem registra \(a gestora de referência ou a Líder do NFP\) e em que tela/);
  });

  test('as leituras das regras do Semáforo, já respondidas ou para validar no dia 21', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 3, name: 'Semáforo: como o protótipo leu o PDF' });
    const esperados: [RegExp, RegExp][] = [
      // Decisão 30: o número exato, com 2 casas na tela.
      [/número exato/i, /3,24 é amarelo e 3,25 é verde/],
      [/número exato/i, /89,90%/],
      // Decisão 31: maior, menor e média; a cor sai da média.
      [/NPS: média das notas/i, /8,5 é amarelo/],
      [/NPS: média das notas/i, /A ficha do município e a planilha da Tela 4 mostram a maior nota, a menor e a média/],
      // Decisão 32: desde a 1ª formação do ano; zera em janeiro; o histórico fica.
      [/ocorrências no trimestre/i, /desde a 1ª formação do ano/],
      [/ocorrências no trimestre/i, /fica guardado/],
      // Substituída em 02/12 (Desenho V3, p. 11): a decisão fica, com o aviso (decisão 57).
      [/ocorrências no trimestre/i, /Substituída em 02\/12 pelo Desenho V3 \(p\. 11\)/],
      // Decisões 33 e 34: dias úteis; publicada na sexta 04/12, o contato vence na terça 08/12.
      [/prazos das tarefas/i, /dias úteis/],
      [/prazos das tarefas/i, /30\/11\/2026.*02\/12 às 9h.*05\/12, um sábado: vence na segunda, 07\/12/],
      [/^Visita técnica no vermelho/i, /no ciclo \(75 dias.*6 meses depois da publicação/],
      [/três amarelos/i, /vermelho na hora/],
      [/três amarelos/i, /extraordinário/],
      [/volta ao verde/i, /2 ciclos seguidos sem alerta/],
      [/volta ao verde/i, /ciclo em andamento .*não soma/],
      // Seção 4: no meio do ciclo a cor só muda para piorar; um amarelo não tira o município do vermelho.
      [/volta ao verde/i, /só muda na hora para piorar.*Sair do vermelho espera o ciclo fechar/],
      // Decisão 36: as duas gestoras juntas; desde 02/12, o contato é com a Secretaria, em 48 h (d3 p14).
      [/quem faz cada tarefa/i, /contato com a Secretaria \(48 h\)/],
      // Escolhas que os relatórios de implementação mandaram confirmar na validação.
      [/quando o Comitê publica/i, /sexta-feira.*02\/12\/2026/],
      // Decisão 43: a mesma cor publicada de novo reabre as tarefas; as abertas de antes ficam substituídas.
      // Revista em 02/12: sem tarefa repetida aberta (d3 p14, regra 5).
      [/mesma cor confirmada de novo/i, /sem tarefa repetida/],
      [/em recuperação. recebe as tarefas do amarelo/i, /10 dias úteis/],
      // Decisão 46, revista em 02/12: o relatório é do coordenador no município, e o cronograma soma todos.
      // D3 (P81): "mensal" saiu do título.
      [/^um relatório por município ou por coordenador/i, /soma os relatórios de todos os coordenadores/],
      // O total do município está no indicador Cronograma da Ficha; o do coordenador, na Tela 7.3.
      [/^um relatório por município ou por coordenador/i, /O total do município aparece no indicador Cronograma da Ficha/],
      [/cronograma confirmado.*reunião de escuta/i, /coleta 4/],
      // Decisão 47: a formação adiada de comum acordo é só observação.
      [/cronograma confirmado.*reunião de escuta/i, /só observação/],
    ];
    expect(screen.queryByRole('heading', { name: /um relatório mensal por município/i })).toBeNull();
    for (const [titulo, texto] of esperados) {
      const artigo = await item(titulo);
      expect(artigo).toHaveTextContent(texto);
      expect(within(artigo).getByText(/Como o protótipo resolveu/)).toBeInTheDocument();
    }
  });

  test('a linha do tempo da Ficha: o C1 · 2025 entra depois da demonstração na reunião de 21/12 (a reunião saiu de 07/12)', async () => {
    renderizar();
    const artigo = await item(/^Ficha do município: a linha do tempo com 7 pontos/);
    expect(artigo).toHaveTextContent('que as histórias da demonstração na reunião de 21/12 usam');
    expect(artigo).toHaveTextContent('Pendência: o C1 · 2025 entra depois da demonstração na reunião de 21/12');
    expect(artigo).not.toHaveTextContent('07/12');
  });

  // Guarda local: a lista dos nomes reais fica fora do git (ver `nomesReais.ts`); sem ela, o teste é pulado.
  test.skipIf(!guardaDeNomesReaisAtiva)('não usa nomes de pessoas reais da ata nem dos PDFs', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    // Texto de cada nó separado: o textContent do body cola "resolveu:" com a palavra do elemento seguinte.
    const textos: string[] = [];
    const nos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (nos.nextNode()) textos.push(nos.currentNode.textContent ?? '');
    expect(contarNomesReais(textos.join(' '))).toBe(0);
  });
});
