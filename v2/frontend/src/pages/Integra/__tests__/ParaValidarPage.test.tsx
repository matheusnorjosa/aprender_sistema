/** "Para validar no dia 21": sugestões dos PDFs e pontos em aberto da ata (só os sem resposta), quem vê, origem e destino dos dados. */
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

/** Os cartões sem resposta, na ordem da tela (07/12: a pauta mostra só estes). */
const ABERTOS = [
  'A Líder do NFP é avisada do remanejamento aplicado?',
  'ICA: a Gerente Pedagógica vê as médias da equipe?',
  'Coordenador que vai dirigindo até o município',
  'Tela 11: parâmetro novo muda a cor em vigor na hora?',
  'Tela 11: as chaves das sugestões',
  'Encontro de balanço anual: quem registra e onde',
  'Texto dos 6 itens da pesquisa',
  'Tela 8: registro de ocorrência',
  'Tela 6: observações e relatórios do ciclo da gestora pedagógica',
  'Gestão do coordenador: as propostas do d3 p21 a validar com a gestão',
  'Tela 8: quem registra o início dos 32 passos, e como',
  'Início no município: prazos e avisos de atraso',
  'Tela 7.0: o 1º contato e a reunião de articulação',
  'Ocorrência de um ciclo já fechado, registrada depois: entra em qual ciclo?',
  'Visita técnica no vermelho: 6 meses depois da publicação ou até o fim do semestre do calendário (d3 p14 × p15)?',
  'Visita técnica: só no vermelho ou também no amarelo?',
  'Indicador 3: "pendente", prévia e atividade reprogramada',
  'Indicador 3 acima de 100%: tem teto?',
  'Indicadores para a SPE: como o protótipo faz as contas',
  'Acompanhamento quinzenal do vermelho: acaba ao sair do vermelho ou só quando o município volta a verde?',
  'Prazo em dias corridos ou "no semestre" que cai no fim de semana ou feriado: vence no dia ou no dia útil seguinte?',
  'Reunião com a Secretaria do vermelho: a ata de qualquer reunião com o município a conclui?',
  'Amigos do Bem no Semáforo: entra?',
  'Ocorrência sem resposta há mais de 48 h: conta como fora da meta?',
  'Amigos do Bem no ICA: como o protótipo contou',
  'Telas sem desenho no PDF',
  'Telas 7.0 e 7.2: o que o protótipo fez sem desenho',
  'Município novo e atividade de hoje na demonstração',
  'Tela 11: a contagem do vermelho depois dos 4 campos (D13)',
  'Tela 5: onde o protótipo saiu do desenho',
  'Tela 9: registro da reunião de escuta',
  'O Comitê da demonstração começa pela metade',
  'A decisão embaixo das colunas no tablet',
  'Onde a SPE marca a data do Comitê ordinário',
  'Tela 4 · Indicadores para a SPE',
  'Ficha do município: a comparação dos cartões segue a cor ou o número?',
  'Ficha do município: a Descrição das ocorrências e as abas em telas estreitas',
  'Semáforo: o "Como ler esta tela" ao lado a partir de 1700 px',
  'Semáforo: o botão "Dar feedback" em cima do fim das zonas',
  'Tela 11: o título em 2 linhas para a caixa da pergunta ficar à direita',
  'Tela 6: onde o protótipo saiu do desenho',
  'Na demonstração, o relatório do Ciclo 3 da coordenadora da porta está vencido',
];

describe('Para validar no dia 21', { timeout: 60000 }, () => {
  test('título, as partes e o índice que leva a elas', async () => {
    renderizar();
    // A reunião de validação passou de 07/12 para 21/12/2026 (decisão do dono de 04/12); o "hoje" da demonstração fica 07/12.
    expect(await screen.findByRole('heading', { level: 1, name: 'Para validar no dia 21' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/Pauta da reunião de validação de 21\/12\/2026 \(era 07\/12/);
    expect(document.body).not.toHaveTextContent(/validar no dia 7|decidir no dia 7|reunião de validação de 07\/12/);
    // D6 (S21): os cartões da pauta citam o d3 pela página ("d3 pN"), e não o documento V2 de 02/12.
    expect(screen.getByRole('heading', { level: 2, name: 'Sugestões e pontos em aberto' }).closest('section')).not.toHaveTextContent(/\bV2\b/);
    const partes = ['Sugestões e pontos em aberto', 'De onde virá cada dado', 'Para quem vai cada resultado'];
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
  });

  test('só o que está em aberto aparece: a lista exata dos cartões, todos com "Para decidir"; os decididos ficam no arquivo', async () => {
    renderizar();
    const parte = (await screen.findByRole('heading', { level: 2, name: 'Sugestões e pontos em aberto' })).closest('section') as HTMLElement;
    const cartoes = within(parte).getAllByRole('article');
    expect(cartoes.map((c) => within(c).getByRole('heading', { level: 4 }).textContent)).toEqual(ABERTOS);
    for (const c of cartoes) {
      expect(within(c).getAllByRole('term').map((t) => t.textContent), c.textContent ?? '').toEqual([
        'O que dizem',
        'Como o protótipo resolveu por enquanto',
        'Para decidir',
      ]);
    }
    expect(screen.queryByRole('heading', { name: /Já respondido|: já respondido$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Já respondido/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Segue o documento (d3 p14, regras 3 e 5)')).not.toBeInTheDocument();
  });

  test('07/12: a visita técnica e o acompanhamento quinzenal ficam em aberto, com os idealizadores', async () => {
    renderizar();
    const visita = await leitura(/^Visita técnica: só no vermelho ou também no amarelo\?$/);
    expect(visita).toHaveTextContent(/Com os idealizadores/);
    expect(visita).toHaveTextContent(/"visitas técnicas a amarelos e vermelhos"/);
    const quinzenal = await leitura(/^Acompanhamento quinzenal do vermelho: acaba ao sair do vermelho ou só quando o município volta a verde\?$/);
    expect(quinzenal).toHaveTextContent(/Com os idealizadores/);
    expect(quinzenal).toHaveTextContent(/até sair do vermelho/);
    expect(quinzenal).toHaveTextContent(/encerradas quando o município volta a verde/);
    expect(quinzenal).toHaveTextContent(/Sobral-CE/);
  });

  test('07/12: o texto da versão real diz quem abre o ICA e as Configurações, sem mudar a trava', async () => {
    renderizar();
    const trava = await screen.findByText(/Exceção desde 03\/12\/2026: o ICA/);
    expect(trava).toHaveTextContent(/Abrem o ICA a SPE, as 5 gerentes da Superintendência e os superusuários/);
    expect(trava).toHaveTextContent(/Desde 07\/12, os cartões do ICA abaixo mantêm a Líder do NFP/);
    expect(trava).not.toHaveTextContent(/sai quando existir a marca de cargo/);
    expect(screen.getByText(/Também desde 03\/12\/2026, cada ferramenta tem a sua página Configurações/)).toHaveTextContent(
      /Mobiliza.*Na versão real, as do Semáforo são também da Gerente Operacional \(07\/12\)/,
    );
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
    expect(await item(/^Início dos 32 passos \(materiais e boas-vindas\)$/)).toHaveTextContent(/Não existe ainda.*Tela 8/);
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

  test('texto para gestor: nenhum nome de tabela ou de campo do código', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    const texto = document.body.textContent ?? '';
    for (const termo of ['Municipio)', 'ProjetoGeral', 'PlanoFormacoes', 'EquipeGerencia', 'Gerencia,', 'DATRegistro', '_qtde', 'Solicitacao', 'Formacao)']) {
      expect(texto).not.toContain(termo);
    }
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
    for (const modulo of ['ICA', 'Semáforo', 'Mobiliza', 'DFF']) {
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
    // 07/12 (documento do ICA): a Líder do NFP volta ao ICA e só consulta o Simulador; a Gerente Operacional aplica.
    expect(celula('Simulador', 'Líder do NFP')).toHaveTextContent(/Vê.*só consulta/);
    expect(celula('Simulador', 'Gerente Operacional')).toHaveTextContent(/Aplica/);
    expect(celula('Por gerência', 'Gerente Pedagógica')).toHaveTextContent(/sem ICA médio e resumo/);
    expect(celula('Configurações do Semáforo', 'Gerente Operacional')).toHaveTextContent(/Aplica.*07\/12: segue o documento/);
    expect(celula('Tempos de deslocamento', 'Gerente Operacional')).toHaveTextContent(/Vê/);
    expect(celula('Ficha do coordenador', 'Coordenador')).toHaveTextContent(/Nada.*nem a própria ficha/);
    // Decisão 67, revista em 04/12: a Diretoria segue a Líder do NFP. Decisão 90: a Gerente Operacional vê os painéis.
    expect(celula('Painel', 'Diretoria')).toHaveTextContent(/Vê.*acesso aos dados do ICA/);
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

  test('de onde virá cada dado: o Mobiliza, do relatório de hoje para o cadastro de municípios', async () => {
    renderizar();
    expect(await screen.findByRole('heading', { level: 3, name: 'Mobiliza' })).toBeInTheDocument();
    const tempo = await item(/^Tempo de referência de cada município$/);
    expect(tempo).toHaveTextContent(/relatório de deslocamento \(92 municípios\)/);
    expect(tempo).toHaveTextContent(/cadastro de municípios/);
    expect(tempo).toHaveTextContent(/o ICA, a Logística e a FRV leem/);
    expect(await item(/^Viagens registradas$/)).toHaveTextContent(/tempo esperado ao lado do registrado/);
    expect(await item(/^Viagens registradas$/)).toHaveTextContent(/decisão 29/);
  });

  test('o Semáforo já existe: nenhum texto diz que ele ainda vai chegar', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    expect(document.body).not.toHaveTextContent(/próxima entrega/i);
  });

  test('07/12: quem aprova o remanejamento já está decidido; falta só o aviso à Líder', async () => {
    renderizar();
    const remanejamento = await leitura(/^A Líder do NFP é avisada do remanejamento aplicado\?$/);
    expect(remanejamento).toHaveTextContent(/a SPE e a Gerente Operacional aprovam e aplicam/);
    expect(remanejamento).toHaveTextContent(/Aprovar \(SPE ou Gerente Operacional\)/);
    expect(remanejamento).toHaveTextContent(/consultiv/i);
    expect(remanejamento).toHaveTextContent(/Falta só: a Líder do NFP é avisada/);
  });

  test('um nome só para o cargo: gestora pedagógica (o PDF também diz "gestora técnica")', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    expect(document.body).not.toHaveTextContent(/gestora técnica/i);
  });

  test('decisão 56: como o protótipo contou o Amigos do Bem no ICA fica como leitura para o dono validar', async () => {
    renderizar();
    const conta = await item(/^Amigos do Bem no ICA: como o protótipo contou$/);
    expect(conta).toHaveTextContent(/cada local de formação conta como um município/);
    expect(conta).toHaveTextContent(/uma ida e volta/);
    expect(within(conta).queryByText(/^Decidido \(decisão/)).not.toBeInTheDocument();
    expect(within(conta).getByText('Como o protótipo resolveu por enquanto')).toBeInTheDocument();
    expect(conta).not.toHaveTextContent(/soma estado/);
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
    // V3 p19 já responde a apresentação do tempo médio: fica como pendência, e a pergunta é só a do coordenador.
    expect(artigo).toHaveTextContent(/Pendência: o d3 \(p19\) pede o tempo médio de resposta a ocorrências numa "linha por mês com a meta"/);
    expect(artigo).toHaveTextContent(/Para decidirAs respostas do município contam para cada coordenador que tem projeto nele\?$/);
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
  });

  test('decisão 50: o texto do tempo médio de resposta diz o ciclo do Período, como a conta (não "a mesma janela da cor")', async () => {
    renderizar();
    const lider = await item(/^Indicadores para a SPE: como o protótipo faz as contas$/);
    expect(lider).not.toHaveTextContent(/a mesma janela da cor/);
    expect(lider).toHaveTextContent(/do início do ciclo até o fim dele \(no ciclo aberto, até hoje\)/);
    // motor1: a contagem do ano (decisão 32) saiu; o texto não fala mais da 1ª formação do ano.
    expect(lider).not.toHaveTextContent(/de antes da 1ª formação/);
  });

  test('Tela 11: só o que o d3 deixa em aberto continua pergunta; o resto segue o documento', async () => {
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

  test('d3 p14: a ata de qualquer reunião conclui a reunião com a Secretaria do vermelho fica como leitura, para decidir', async () => {
    renderizar();
    const ata = await leitura(/^Reunião com a Secretaria do vermelho: a ata de qualquer reunião com o município a conclui\?$/);
    expect(ata).toHaveTextContent(/inclusive a de escuta já marcada/);
    expect(ata).toHaveTextContent(/Uma reunião só pode cumprir as duas tarefas \(escuta e reunião do vermelho\)\?/);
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
    // 07/12: o Interfaces v6 (p. 8) responde quem registra o 1º contato; a pergunta saiu.
    expect(item).toHaveTextContent(/Interfaces v6, p\. 8/);
    expect(item).not.toHaveTextContent(/ou só o coordenador\?/);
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

  test('"Já decidido" não promete selo nos cartões para as decisões que não têm ponto na primeira parte', async () => {
    renderizar();
    const secao = (await screen.findByRole('heading', { name: 'Já decidido' })).closest('section') as HTMLElement;
    expect(secao).not.toHaveTextContent(/decisões 30 a 94\), que também aparecem nos cartões/);
    expect(secao).toHaveTextContent(/a 94 caiu no plano de 02\/12\)\./);
    expect(secao).not.toHaveTextContent(/Já respondido/);
    // A decisão 94 caiu no plano de 02/12: não aparece com o selo verde de decidida.
    expect(within(secao).queryByText('Decidido (decisão 94)')).toBeNull();
  });

  test('rodada 5 (decisão 50): a ocorrência sem resposta passada das 48 h fica fora da conta da meta; fica como leitura', async () => {
    renderizar();
    const semResposta = await leitura(/^Ocorrência sem resposta há mais de 48 h: conta como fora da meta\?$/);
    expect(semResposta).toHaveTextContent(/só as ocorrências já respondidas/);
    expect(semResposta).toHaveTextContent(/Sem resposta/);
  });

  test('as propostas do d3 p21 ("a validar · Gestão do coordenador") ficam num cartão só, para validar com a gestão', async () => {
    renderizar();
    const propostas = await leitura(/^Gestão do coordenador: as propostas do d3 p21 a validar com a gestão$/);
    expect(propostas).toHaveTextContent(/a validar · Gestão do coordenador/);
    expect(propostas).toHaveTextContent(/montadas só com as peças do desenho/);
    expect(propostas).toHaveTextContent(/Proposta do documento \(d3 p21\): validar com a gestão/);
    for (const trecho of [/ações 12 e 19/, /ação 31/, /ações 8 e 30/, /datas-âncora/, /7\.0 a 7\.3/]) expect(propostas, String(trecho)).toHaveTextContent(trecho);
    for (const antigo of [/^Visita = acompanhamento de sala\?$/, /^A atividade de estudo \(ação 31\) conta como formação\?$/, /^Prazos das ações 8 e 30/, /^Distribuição das ações nos 4 ciclos$/]) {
      expect(screen.queryByRole('heading', { name: antigo })).toBeNull();
    }
  });

  test('revisão do B1: as frases dos itens 1, 4, 5 e 6 da pesquisa foram escritas no protótipo e esperam o dono', async () => {
    renderizar();
    const ponto = await item(/^Texto dos 6 itens da pesquisa$/);
    expect(ponto).toHaveTextContent('V3 p. 11 dá só os itens 2 e 3; d3 p7 dá os assuntos');
    expect(ponto).toHaveTextContent('"A parceria apoia a rede nas avaliações internas."');
    expect(ponto).toHaveTextContent('Aprovar as frases dos itens 1, 4, 5 e 6?');
  });

  // Especificação de fidelidade de 02/12/2026: o Semáforo segue o desenho V3; as telas sem desenho ficam marcadas.
  test('desenho V3: as telas sem desenho no PDF e os pontos de desenho e de demonstração em aberto', async () => {
    renderizar();
    const semDesenho = await cartao('Telas sem desenho no PDF');
    for (const tela of ['Tarefas', 'Municípios', 'Minhas ocorrências', 'Relatórios do ciclo', 'Resultados dos meus municípios', 'Plano de ação', 'Ler devolutiva']) {
      expect(semDesenho, tela).toHaveTextContent(tela);
    }
    expect(semDesenho).toHaveTextContent(/montada só com as peças do desenho/);
    expect(semDesenho).toHaveTextContent(/Minhas ocorrências já está montada \(PR I\)/);
    expect(semDesenho).toHaveTextContent(/Relatórios do ciclo já chegou/);
    // Tela 6: o que falta (a Tela 7) e onde o protótipo saiu do desenho.
    const tela6 = await cartao('Tela 6: observações e relatórios do ciclo da gestora pedagógica');
    expect(tela6).toHaveTextContent(/não enviado/);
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

  test('Tela 5 (PR N): Municípios já chegou, os desvios do desenho e o balanço anual', async () => {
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
    // D4 (Q15): a origem cita o d3 (p4 e p16) e o Interfaces v4 (p. 6).
    const balanco = await leitura(/^Encontro de balanço anual: quem registra e onde$/);
    expect(balanco).toHaveTextContent(/Desenho V3 p\.4 e p\.16 \(d3\); Interfaces v4 p\.6/);
    expect(balanco).toHaveTextContent(/só leitura/);
    expect(balanco).toHaveTextContent(/quem registra \(a gestora de referência ou a Líder do NFP\) e em que tela/);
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
