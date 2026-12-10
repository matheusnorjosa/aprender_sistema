/** "Para validar no dia 21": só os pontos em aberto, curtos e com campo de resposta; quem vê, origem e destino dos dados. */
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { enviarFeedback } from '../../../api/feedback';
import ParaValidarPage from '../ParaValidarPage';
import { contarNomesReais, guardaDeNomesReaisAtiva } from './nomesReais';

vi.mock('../../../api/feedback', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api/feedback')>()),
  enviarFeedback: vi.fn(),
}));

const enviar = vi.mocked(enviarFeedback);

function renderizar(): void {
  render(
    <MemoryRouter>
      <ParaValidarPage />
    </MemoryRouter>,
  );
}

/** O item (article ou li) cujo título casa com o texto. Os cartões da matriz "Quem vê o quê" (h5) ficam de fora. */
async function item(titulo: RegExp): Promise<HTMLElement> {
  const titulos = (await screen.findAllByRole('heading', { name: titulo })).filter((h) => h.tagName !== 'H5');
  expect(titulos, String(titulo)).toHaveLength(1);
  return titulos[0]!.closest('article, li') as HTMLElement;
}

async function parteDosPontos(): Promise<HTMLElement> {
  return (await screen.findByRole('heading', { level: 2, name: 'Sugestões e pontos em aberto' })).closest('section') as HTMLElement;
}

/** O cartão aberto de título exato. */
function cartao(titulo: string): HTMLElement {
  return screen.getByText(titulo, { selector: 'h4' }).closest('article') as HTMLElement;
}

const campoDe = (onde: HTMLElement): HTMLTextAreaElement => within(onde).getByRole('textbox');
const botaoDe = (onde: HTMLElement): HTMLElement => within(onde).getByRole('button', { name: /Enviar resposta/ });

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

const P1 = 'Entre as 5 gerentes da Superintendência, quem é gestora pedagógica e quem é a Líder do NFP?';

describe('Para validar no dia 21', { timeout: 60000 }, () => {
  beforeEach(() => {
    enviar.mockReset();
  });

  test('título, as partes e o índice que leva a elas', async () => {
    renderizar();
    // A reunião de validação passou de 07/12 para 21/12/2026 (decisão de 04/12); o "hoje" da demonstração fica 07/12.
    expect(await screen.findByRole('heading', { level: 1, name: 'Para validar no dia 21' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/Pauta da reunião de validação de 21\/12\/2026/);
    expect(document.body).not.toHaveTextContent(/validar no dia 7|decidir no dia 7|reunião de validação de 07\/12/);
    const indice = screen.getByRole('navigation', { name: 'Nesta página' });
    for (const parte of ['Sugestões e pontos em aberto', 'Quem vê o quê na versão real', 'De onde virá cada dado', 'Para quem vai cada resultado']) {
      const h2 = screen.getByRole('heading', { level: 2, name: parte });
      expect(within(indice).getByRole('link', { name: parte })).toHaveAttribute('href', `#${h2.id}`);
    }
    expect(screen.getByRole('link', { name: 'Voltar para a Integra' })).toHaveAttribute('href', '/integra');
  });

  test('texto visível: sem "dono", sem travessão, sem "contrato", "estrato", "V2", "proposta v5" nem "gestora técnica"', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    const rotulos = Array.from(document.querySelectorAll('[aria-label]'), (e) => e.getAttribute('aria-label'));
    const texto = [document.body.textContent, ...rotulos].join(' ');
    expect(texto).not.toMatch(/\bdonos?\b/i);
    expect(texto).not.toMatch(/[—–]/);
    expect(texto).not.toMatch(/contrato|estrato|proposta v5|gestora técnica/i);
    expect(texto).not.toMatch(/\bV2\b/);
    expect(texto).not.toMatch(/próxima entrega|ciclo de novembro e dezembro/i);
  });

  test('só o que está em aberto aparece: a lista exata dos cartões; os decididos ficam no arquivo', async () => {
    renderizar();
    const parte = await parteDosPontos();
    const cartoes = within(parte).getAllByRole('article');
    expect(cartoes.map((c) => c.querySelector('h4')?.textContent)).toEqual(ABERTOS);
    expect(parte).toHaveTextContent('As respostas ficam gravadas com o seu nome.');
    expect(screen.queryByRole('heading', { name: /Já respondido|: já respondido$/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Segue o documento (d3 p14, regras 3 e 5)')).not.toBeInTheDocument();
  });

  test('cada cartão tem só título, "Hoje" curto, "Para decidir" e o campo de resposta com o nome da pergunta', async () => {
    renderizar();
    const cartoes = within(await parteDosPontos()).getAllByRole('article');
    for (const [i, c] of cartoes.entries()) {
      const titulo = ABERTOS[i]!;
      expect(Array.from(c.querySelectorAll('dt'), (t) => t.textContent), titulo).toEqual(['Hoje', 'Para decidir']);
      const [hoje, paraDecidir] = Array.from(c.querySelectorAll('dd'), (d) => d.textContent ?? '');
      expect(hoje!.length, titulo).toBeLessThanOrEqual(220);
      expect(paraDecidir, titulo).not.toBe('');
      expect(c.querySelector('.italic'), titulo).toBeNull();
      expect(c.querySelector('textarea'), titulo).toHaveAccessibleName(`Sua resposta ${titulo}`);
      expect(c.querySelector('button[type="submit"]'), titulo).toBeDisabled();
    }
    // Os ids são explícitos e não se repetem.
    const ids = cartoes.map((c) => c.getAttribute('aria-labelledby'));
    expect(new Set(ids).size).toBe(ABERTOS.length);
    expect(document.body).not.toHaveTextContent(/O que dizem|Como o protótipo resolveu por enquanto/);
  });

  test('várias perguntas viram uma lista', async () => {
    renderizar();
    await parteDosPontos();
    const perguntas = within(cartao('Tela 6: observações e relatórios do ciclo da gestora pedagógica')).getAllByRole('listitem');
    expect(perguntas.map((li) => li.textContent)).toEqual([
      'Quais são os itens do roteiro da observação?',
      'A observação feita fora da Tela 6 (a tarefa já concluída) conta como a do semestre?',
    ]);
  });

  test('"Já decidido" e a introdução da matriz saíram da tela', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 2, name: 'Quem vê o quê na versão real' });
    expect(screen.queryByRole('heading', { name: 'Já decidido' })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Já decidido|Decidido \(decisão/);
    expect(document.body).not.toHaveTextContent(/No protótipo, quem entra na Integra vê tudo|Exceção desde 03\/12\/2026|Também desde 03\/12\/2026/);
  });

  test('quem vê o quê na versão real: um cartão por tela, agrupado por módulo, com cada cargo escrito; nada rola para o lado', async () => {
    renderizar();
    const matriz = await screen.findByRole('region', { name: /Quem faz o quê em cada tela/ });
    expect(within(matriz).queryByRole('table')).not.toBeInTheDocument();
    expect(matriz.querySelector('.overflow-x-auto')).toBeNull();
    for (const modulo of ['ICA', 'Semáforo', 'Mobiliza', 'DFF']) {
      expect(within(matriz).getByRole('heading', { level: 4, name: modulo })).toBeInTheDocument();
    }
    for (const tela of ['Painel', 'Ficha do coordenador', 'Simulador', 'Configurações do ICA', 'Por gerência', 'Comparativo', 'Histórico', 'Alertas e exportação', 'Comitê', 'Ficha do município', 'Painel da gestora de referência', 'Tarefas', 'Pesquisa do articulador', 'Indicadores para a SPE', 'Telas do coordenador (7.1 e 7.3)']) {
      const li = within(matriz).getByText(tela, { selector: 'h5' }).closest('li') as HTMLElement;
      const cargos = Array.from(li.querySelectorAll('dt'), (dt) => dt.textContent);
      expect(cargos, tela).toEqual(['SPE', 'Gerente Operacional', 'Gerente Pedagógica', 'Líder do NFP', 'Coordenador', 'Formador', 'Relacionamento e Comercial', 'Diretoria', 'Superusuário']);
    }
    // A lista que explica cada selo continua no topo.
    expect(screen.getByRole('list', { name: 'O que quer dizer cada palavra dos cartões' })).toHaveTextContent(/abre a tela e consulta/);
  });

  test('cada célula da matriz mostra só o selo, sem nota nem "(decisão N)"', async () => {
    renderizar();
    const matriz = await screen.findByRole('region', { name: /Quem faz o quê em cada tela/ });
    for (const dd of matriz.querySelectorAll('dd')) expect(dd.textContent).toMatch(/^(Vê|Aplica|Propõe|Registra|Nada|Em aberto)$/);
    const celula = (tela: string, papel: string): string | null | undefined => {
      const li = within(matriz).getByText(tela, { selector: 'h5' }).closest('li') as HTMLElement;
      return Array.from(li.querySelectorAll('dt')).find((t) => t.textContent === papel)?.nextElementSibling?.textContent;
    };
    expect(celula('Simulador', 'Gerente Pedagógica')).toBe('Propõe');
    expect(celula('Simulador', 'SPE')).toBe('Aplica');
    expect(celula('Painel', 'Diretoria')).toBe('Vê');
    expect(celula('Ficha do coordenador', 'Coordenador')).toBe('Nada');
    // P13 respondida: o superusuário lê o momento reservado, sem "Em aberto".
    expect(celula('Ficha do município', 'Superusuário')).toBe('Vê');
    expect(celula('Registro da reunião de escuta e do momento reservado', 'Superusuário')).toBe('Vê');
  });

  test('em aberto: só a pergunta de quem é quem, com campo de resposta; a P13 saiu', async () => {
    renderizar();
    const aberto = (await screen.findByRole('heading', { level: 3, name: 'Em aberto: decidir no dia 21' })).closest('section') as HTMLElement;
    expect(within(aberto).getAllByRole('listitem')).toHaveLength(1);
    expect(campoDe(aberto)).toHaveAccessibleName(`Sua resposta ${P1}`);
    expect(document.body).not.toHaveTextContent(/P13|superusuário .*lê o momento reservado\?/);
  });

  test('enviar a resposta grava como feedback, confirma e limpa o campo', async () => {
    enviar.mockResolvedValue({} as Awaited<ReturnType<typeof enviarFeedback>>);
    renderizar();
    await parteDosPontos();
    const c = cartao('Indicador 3 acima de 100%: tem teto?');
    fireEvent.change(campoDe(c), { target: { value: '  Sim, parar em 100%.  ' } });
    fireEvent.click(botaoDe(c));
    expect(await within(c).findByText('Resposta enviada.')).toBeInTheDocument();
    expect(within(c).getByText('Resposta enviada.').closest('[aria-live="polite"]')).not.toBeNull();
    expect(enviar).toHaveBeenCalledExactlyOnceWith({
      nota: 5,
      tipo: 'SUGESTAO',
      comentario: '[Para validar] Indicador 3 acima de 100%: tem teto?\nSim, parar em 100%.',
      pagina: '/integra/para-validar',
    });
    expect(campoDe(c)).toHaveValue('');
  });

  test('a pergunta em aberto envia com o texto dela no começo', async () => {
    enviar.mockResolvedValue({} as Awaited<ReturnType<typeof enviarFeedback>>);
    renderizar();
    const aberto = (await screen.findByRole('heading', { level: 3, name: 'Em aberto: decidir no dia 21' })).closest('section') as HTMLElement;
    fireEvent.change(campoDe(aberto), { target: { value: 'Vou confirmar.' } });
    fireEvent.click(botaoDe(aberto));
    expect(await within(aberto).findByText('Resposta enviada.')).toBeInTheDocument();
    expect(enviar).toHaveBeenCalledWith(expect.objectContaining({ comentario: `[Para validar] ${P1}\nVou confirmar.` }));
  });

  test('o botão fica desabilitado com o campo vazio e durante o envio; o limite desconta o título', async () => {
    enviar.mockReturnValue(new Promise(() => {}));
    renderizar();
    await parteDosPontos();
    const titulo = 'Indicador 3 acima de 100%: tem teto?';
    const c = cartao(titulo);
    expect(campoDe(c)).toHaveAttribute('maxlength', String(2000 - `[Para validar] ${titulo}\n`.length));
    fireEvent.change(campoDe(c), { target: { value: '   ' } });
    expect(botaoDe(c)).toBeDisabled();
    fireEvent.change(campoDe(c), { target: { value: 'Sim' } });
    expect(botaoDe(c)).toBeEnabled();
    fireEvent.click(botaoDe(c));
    expect(botaoDe(c)).toBeDisabled();
    fireEvent.click(botaoDe(c));
    expect(enviar).toHaveBeenCalledOnce();
  });

  test.each([
    [429, 'Request was throttled.', /Espere alguns minutos e envie de novo/],
    [500, 'Erro 500', /Não foi possível enviar a resposta.*Erro 500/],
  ])('erro %i: o texto digitado fica e a mensagem diz o que fazer', async (status, mensagem, esperado) => {
    enviar.mockRejectedValue(Object.assign(new Error(mensagem), { status }));
    renderizar();
    await parteDosPontos();
    const c = cartao('Indicador 3 acima de 100%: tem teto?');
    fireEvent.change(campoDe(c), { target: { value: 'Minha resposta' } });
    fireEvent.click(botaoDe(c));
    expect(await within(c).findByRole('alert')).toHaveTextContent(esperado);
    expect(campoDe(c)).toHaveValue('Minha resposta');
    expect(within(c).queryByText('Resposta enviada.')).not.toBeInTheDocument();
    expect(botaoDe(c)).toBeEnabled();
  });

  test('de onde virá cada dado: Aprender Sistema, DFF, Logística e FRV ou "não existe ainda"', async () => {
    renderizar();
    expect(await item(/^Turmas de formação$/)).toHaveTextContent(/Não existe ainda/);
    expect(await item(/^Professores em formação$/)).toHaveTextContent(/Registros de Turmas do DAT/);
    const tempo = await item(/^Tempo de deslocamento$/);
    expect(tempo).toHaveTextContent(/relatório de deslocamento \(92 municípios\)/);
    expect(tempo).toHaveTextContent(/cadastro de municípios/);
    const inativo = await item(/^Município ativo ou inativo$/);
    expect(inativo).not.toHaveTextContent(/Não existe ainda/);
    expect(inativo).toHaveTextContent(/Cadastros > Municípios/);
    for (const falta of [/^Gestora de referência$/, /^Pesquisa do articulador$/, /^Ocorrências$/, /^Datas do Comitê$/]) {
      expect(await item(falta)).toHaveTextContent(/Não existe ainda/);
    }
    expect(await item(/^Início dos 32 passos \(materiais e boas-vindas\)$/)).toHaveTextContent(/Não existe ainda.*Tela 8/);
    const observacao = await item(/^Observação de formação$/);
    expect(observacao).not.toHaveTextContent(/Não existe ainda/);
    expect(observacao).toHaveTextContent(/Tela 6 do Semáforo.*PDI do coordenador na DFF/);
    expect(await item(/^Cronograma cumprido$/)).toHaveTextContent(/Aprender Sistema/);
    expect(await screen.findByRole('heading', { level: 3, name: 'Mobiliza' })).toBeInTheDocument();
    expect(await item(/^Tempo de referência de cada município$/)).toHaveTextContent(/o ICA, a Logística e a FRV leem/);
    expect(await item(/^Viagens registradas$/)).toHaveTextContent(/tempo esperado ao lado do registrado/);
  });

  test('para quem vai cada resultado: ICA, cor do Semáforo e o PDI na DFF', async () => {
    renderizar();
    expect(await item(/^ICA de cada coordenador$/)).toHaveTextContent(/Semáforo/);
    expect(await item(/^Cor do Semáforo$/)).toHaveTextContent(/gestora pedagógica/);
    expect(await item(/^Observação de formação e relatório de visita$/)).toHaveTextContent(/PDI/);
    expect(await item(/^Resposta do articulador$/)).toHaveTextContent(/Tríade/);
    expect(await item(/^Tempo de deslocamento de cada município$/)).toHaveTextContent(/ICA.*tela de viagens/);
  });

  test('texto para gestor: nenhum nome de tabela ou de campo do código', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    const texto = document.body.textContent ?? '';
    for (const termo of ['Municipio)', 'ProjetoGeral', 'PlanoFormacoes', 'EquipeGerencia', 'Gerencia,', 'DATRegistro', '_qtde', 'Solicitacao', 'Formacao)']) {
      expect(texto).not.toContain(termo);
    }
  });

  // Guarda local: a lista dos nomes reais fica fora do git (ver `nomesReais.ts`); sem ela, o teste é pulado.
  test.skipIf(!guardaDeNomesReaisAtiva)('não usa nomes de pessoas reais da ata nem dos PDFs', async () => {
    renderizar();
    await screen.findByRole('heading', { level: 1 });
    // Texto de cada nó separado: o textContent do body cola uma palavra com a do elemento seguinte.
    const textos: string[] = [];
    const nos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (nos.nextNode()) textos.push(nos.currentNode.textContent ?? '');
    expect(contarNomesReais(textos.join(' '))).toBe(0);
  });
});
