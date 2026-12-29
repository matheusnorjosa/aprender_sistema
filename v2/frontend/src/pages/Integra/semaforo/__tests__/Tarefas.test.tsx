/**
 * Tarefas (`tarefas`, X-01 da especificação de fidelidade de 02/12/2026): sem desenho no PDF, montada só com as peças
 * dele. É a tabela da Tela 3 (T3-04 e T3-05) sem o recorte da carteira, com os filtros da L4a e o tipo da pendência
 * (D6). A coluna de ação segue a matriz do V2 (p. 4, "Tarefas de resposta"): as gestoras registram as suas; a SPE vê e
 * cancela com justificativa (V2 p14, regra 3).
 */
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import * as exportar from '../../ica/exportar';
import { avaliarMunicipio, DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo, type MunicipioSemaforo } from '../dados';
import type { ChavePerfil } from '../navegacao';
import { tarefaAberta } from '../regras';
import { respondeuAPesquisa } from '../listaDeTarefas';
import { iniciosEmAndamento, registrarContato } from '../registroDoCoordenador';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const HORIZONTE = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome)!;
const GESTORA = HORIZONTE.gestora_referencia;
const OUTRA_GESTORA = DADOS.pessoas.find((p) => p.id !== GESTORA && DADOS.municipios.some((m) => m.gestora_referencia === p.id))!;
const respondeu = (id: number) => respondeuAPesquisa(DADOS, DADOS.municipios.find((m) => m.id === id)!);
const CONTATO = 'Contato com o articulador (10 dias úteis)';

async function abrir(rota = `${R}/tarefas`): Promise<void> {
  renderTelaSemaforo(rota, DADOS);
  await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
}

/** "Ver como" o perfil, "Abrir" e o menu → "Tarefas". */
async function abrirComo(perfil: ChavePerfil): Promise<void> {
  const user = userEvent.setup();
  await abrir();
  await user.selectOptions(screen.getByLabelText('Ver como'), perfil);
  await user.click(screen.getByRole('button', { name: 'Abrir' }));
  await user.click(within(await screen.findByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' }));
  await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
}

/** Meu painel → "Tarefas", com o perfil da gestora de referência e a carteira dela. */
async function abrirPelaGestora(): Promise<void> {
  renderTelaSemaforo(`${R}/gestora`, DADOS);
  await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' }));
  await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
}

const tabela = () => screen.getByRole('table', { name: 'Tarefas em aberto' });
const linhas = () => within(tabela()).getAllByRole('row').slice(1);
/** O município de cada linha, pelo link do nome (a SPE e as gestoras abrem a Ficha). */
const municipiosDasLinhas = (): MunicipioSemaforo[] =>
  linhas().map((l) => {
    const nome = within(l).getAllByRole('link')[0]!.textContent;
    return DADOS.municipios.find((m) => `${m.nome}-${m.uf}` === nome)!;
  });
const total = () => screen.getAllByRole('status').find((s) => /tarefas?, ordenadas/.test(s.textContent ?? ''))!;

describe('Tarefas (X-01)', { timeout: 30000 }, () => {
  test('a tela existe: "Tarefas" ativo no menu, sem a linha "Sem desenho no PDF" nem o aviso de marco', async () => {
    await abrir();
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
    expect(screen.queryByText(/Sem desenho no PDF/)).toBeNull();
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(menu).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');
  });

  test('d3 p14: "Resposta a cada cor: motor de tarefas", só com o texto do desenho, a situação da tarefa e as 5 regras (1 a 3 com o selo de sugestão)', async () => {
    await abrir();
    expect(screen.getByRole('heading', { level: 2, name: 'Resposta a cada cor: motor de tarefas' })).toBeInTheDocument();
    expect(screen.getByText(/^Quando a cor é publicada/)).toHaveTextContent(/^Quando a cor é publicada, o sistema cria automaticamente as tarefas da resposta, com prazos contados a partir da publicação, e acompanha o cumprimento\.$/);
    const referencia = screen.getByRole('table', { name: 'Resposta a cada cor: tarefas, prazos e evidências' });
    expect(within(referencia).getAllByRole('row')).toHaveLength(14);
    expect(screen.getByRole('heading', { level: 3, name: 'Situação da tarefa (calculada diariamente)' }).nextElementSibling).toHaveTextContent(
      'No prazo (hoje < prazo) · Vence hoje (hoje = prazo) · Vencida (hoje > prazo, não concluída) · Concluída (evidência registrada).',
    );
    const regras = screen.getByRole('heading', { level: 3, name: 'Regras do motor' }).nextElementSibling as HTMLElement;
    const itens = within(regras).getAllByRole('listitem');
    expect(itens.map((i) => i.textContent?.split(':')[0])).toEqual(['Contagem de prazos', 'Vermelho imediato', 'Mudança de cor', 'Recorrência', 'Sem duplicidade']);
    expect(itens.map((i) => /sugestão/.test(i.textContent ?? ''))).toEqual([true, true, true, false, false]);
  });

  test('sem filtro, as tarefas de resposta à cor de todas as carteiras, com o mesmo cabeçalho da Tela 3; a pesquisa fica de fora', async () => {
    await abrir();
    expect(within(tabela()).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Município', 'Cor', 'Tarefa', 'Prazo', 'Situação', 'Evidência que conclui', 'Ação']);
    expect(linhas().length).toBeGreaterThanOrEqual(DADOS.tarefas.filter(tarefaAberta).length);
    for (const l of linhas()) expect(l).not.toHaveTextContent('Pesquisa sem resposta');
    // B1b: o município sem envio da pesquisa vem primeiro, com a tarefa vencida desde o início do ciclo (20/10).
    const semEnvio = DADOS.municipios.find((m) => !DADOS.envios.some((e) => e.municipio === m.id && e.ciclo === DADOS.ciclo_atual))!;
    expect(linhas()[0]).toHaveTextContent(new RegExp(`^${semEnvio.nome}-${semEnvio.uf}.*Enviar a pesquisa do ciclo20/10vencidaEnvio registrado`));
    expect(linhas()[1]).toHaveTextContent(new RegExp(`^Candeias-BA.*${CONTATO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}23/11vencida`));
    const daOutra = DADOS.municipios.find((m) => m.gestora_referencia === OUTRA_GESTORA.id && DADOS.tarefas.some((t) => t.municipio === m.id && tarefaAberta(t)))!;
    expect(within(tabela()).getAllByRole('link', { name: `${daOutra.nome}-${daOutra.uf}` }).length).toBeGreaterThan(0);
  });

  test('d3 p14 ("Cor | Quem age | Tarefa criada"): a coluna Cor é a cor que criou a tarefa, e não a cor de agora', async () => {
    await abrir();
    // Horizonte está vermelho; a observação de formação é do amarelo de 06/11 e segue aberta (regra 3).
    const observacao = linhas().find((l) => l.textContent?.startsWith('Horizonte-CE') && /Observação de formação/.test(l.textContent))!;
    expect(observacao).toHaveTextContent(/^Horizonte-CE● AmareloObservação de formação/);
    const reuniao = linhas().find((l) => l.textContent?.startsWith('Horizonte-CE') && /Reunião com a Secretaria/.test(l.textContent))!;
    expect(reuniao).toHaveTextContent(/^Horizonte-CE● Vermelho/);
  });

  test('o prazo de outro ano aparece com o ano; o deste ano, sem; e o cabeçalho da tabela fica preso ao rolar', async () => {
    await abrir();
    const prazos = linhas().map((l) => within(l).getAllByRole('cell')[3]!.textContent);
    expect(prazos[0]).toBe('20/10');
    expect(prazos.at(-1)).toMatch(/^\d{2}\/\d{2}\/2027$/);
    // Nenhum com o ano de hoje escrito.
    expect(prazos.filter((p) => p.includes(DADOS.data_referencia.slice(0, 4)))).toEqual([]);
    expect(tabela().closest('.ant-table-wrapper')).toHaveClass('integra-cabecalho-preso');
  });

  test('no celular, o cartão também mostra o ano do prazo de outro ano', async () => {
    act(() => definirLarguraTela(360));
    await abrir(`${R}/tarefas?tipo=resposta`);
    const mais = screen.queryByRole('button', { name: /mostrar mais/i });
    if (mais) await userEvent.click(mais);
    const cartoes = within(screen.getByRole('list', { name: 'Tarefas em aberto' })).getAllByRole('listitem');
    expect(cartoes.some((c) => /Prazo\d{2}\/\d{2}\/2027Situação/.test(c.textContent ?? ''))).toBe(true);
    expect(cartoes.some((c) => /Prazo\d{2}\/\d{2}Situação/.test(c.textContent ?? ''))).toBe(true);
  });

  test('o tipo "Resposta à cor" mostra só as tarefas do motor', async () => {
    await abrir(`${R}/tarefas?tipo=resposta`);
    expect(linhas()).toHaveLength(DADOS.tarefas.filter(tarefaAberta).length);
  });

  test('L4a e D6: os filtros no topo, cada um com o "Todas" ou "Todos" primeiro; o tipo diz o que a lista mostra', async () => {
    await abrir();
    const rotulos = ['Gestora de referência', 'Coordenador', 'Projeto', 'UF', 'Cor'];
    const primeiras = rotulos.map((r) => within(screen.getByLabelText(r)).getAllByRole('option')[0]!.textContent);
    expect(primeiras).toEqual(['Todas', 'Todos', 'Todos', 'Todas', 'Todas']);
    // Um "Todos" que esconde a pesquisa confundia: a primeira opção diz o que entra.
    expect(within(screen.getByLabelText('Tipo')).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Tarefas de resposta, escuta e envio',
      'Resposta à cor',
      'Reunião de escuta',
      'Enviar a pesquisa do ciclo',
      'Pesquisa sem resposta',
    ]);
  });

  test('D6: a pendência "Pesquisa sem resposta" do painel abre a lista filtrada; a linha diz que aguarda o articulador', async () => {
    await abrir(`${R}/tarefas?gestora=${GESTORA}&tipo=pesquisa`);
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue(String(GESTORA));
    expect(screen.getByLabelText('Tipo')).toHaveValue('pesquisa');
    const esperado = DADOS.municipios.filter((m) => m.gestora_referencia === GESTORA && !respondeu(m.id)).length;
    expect(linhas()).toHaveLength(esperado);
    // A pesquisa se conclui com a resposta do articulador: a linha não tem botão.
    for (const l of linhas()) {
      expect(l).toHaveTextContent(/Pesquisa sem resposta \(10 dias\)11\/12no prazoResposta do articuladoraguarda o articulador$/);
      expect(within(l).queryByRole('button')).toBeNull();
    }
  });

  test('WCAG 4.1.3: o total acompanha os filtros e é anunciado (role="status")', async () => {
    await abrir();
    expect(total()).toHaveTextContent(`${linhas().length} tarefas, ordenadas pela urgência.`);
    await userEvent.selectOptions(screen.getByLabelText('Cor'), 'vermelho');
    expect(total()).toHaveTextContent(`${linhas().length} tarefas, ordenadas pela urgência.`);
  });

  test('o filtro de cor recorta as linhas e vai para o endereço; "Todas" volta', async () => {
    await abrir();
    await userEvent.selectOptions(screen.getByLabelText('Cor'), 'vermelho');
    const vermelhos = new Set(DADOS.municipios.filter((m) => avaliarMunicipio(DADOS, m.id).cor_vigente === 'vermelho').map((m) => m.id));
    for (const m of municipiosDasLinhas()) expect(vermelhos.has(m.id)).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Cor'), '');
    expect(linhas().length).toBeGreaterThan(vermelhos.size);
  });

  test('os filtros de gestora, coordenador, projeto e UF recortam as linhas', async () => {
    await abrir();
    const todas = linhas().length;
    await userEvent.selectOptions(screen.getByLabelText('Gestora de referência'), String(OUTRA_GESTORA.id));
    for (const m of municipiosDasLinhas()) expect(m.gestora_referencia).toBe(OUTRA_GESTORA.id);
    expect(linhas().length).toBeLessThan(todas);
    await userEvent.selectOptions(screen.getByLabelText('Gestora de referência'), '');

    const coordenador = HORIZONTE.projetos[0]!.coordenador!;
    await userEvent.selectOptions(screen.getByLabelText('Coordenador'), String(coordenador));
    expect(municipiosDasLinhas().map((m) => m.id)).toContain(HORIZONTE.id);
    for (const m of municipiosDasLinhas()) expect(m.projetos.some((p) => p.coordenador === coordenador)).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Coordenador'), '');

    const projeto = HORIZONTE.projetos[0]!.nome;
    await userEvent.selectOptions(screen.getByLabelText('Projeto'), projeto);
    for (const m of municipiosDasLinhas()) expect(m.projetos.some((p) => p.nome === projeto)).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Projeto'), '');

    await userEvent.selectOptions(screen.getByLabelText('UF'), 'BA');
    expect(municipiosDasLinhas().length).toBeGreaterThan(0);
    for (const m of municipiosDasLinhas()) expect(m.uf).toBe('BA');
  });

  test('filtro sem resultado diz isso', async () => {
    await abrir(`${R}/tarefas?gestora=${OUTRA_GESTORA.id}&tipo=escuta`);
    expect(within(tabela()).getByText('Nenhuma tarefa com estes filtros.')).toBeInTheDocument();
  });

  test('L4: "Exportar: planilha" baixa as linhas da tela, com as colunas da tabela', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await abrir(`${R}/tarefas?gestora=${GESTORA}`);
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    expect(baixar).toHaveBeenCalledTimes(1);
    const [arquivo, cabecalho, corpo] = baixar.mock.calls[0]!;
    expect(arquivo).toBe('semaforo_tarefas.csv');
    expect(cabecalho).toEqual(['Município', 'Cor', 'Tarefa', 'Prazo', 'Situação', 'Evidência que conclui']);
    expect(corpo).toHaveLength(linhas().length);
    expect(corpo[0]).toEqual(['Candeias-BA', 'Amarelo', CONTATO, '23/11/2026', 'vencida', 'Registro do contato']);
    baixar.mockRestore();
  });

  test('L4: o prazo com hora sai na planilha com a hora e os minutos, como na tabela', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    const hoje = DADOS.data_referencia;
    const tarefas = DADOS.tarefas.map((t) =>
      t.municipio === HORIZONTE.id && t.chave === 'visita_tecnica' && tarefaAberta(t) ? { ...t, prazo_em: `${hoje}T17:30:00-03:00` } : t,
    );
    renderTelaSemaforo(`${R}/tarefas?gestora=${GESTORA}`, { ...DADOS, tarefas });
    await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    const visita = baixar.mock.calls[0]![2].find((l) => l[0] === 'Horizonte-CE' && /^Visita técnica/.test(String(l[2])))!;
    expect(visita[3]).toBe(`${hoje.slice(8, 10)}/${hoje.slice(5, 7)}/${hoje.slice(0, 4)} 17h30`);
    baixar.mockRestore();
  });

  test('matriz do V2 (p. 4): a SPE só vê e cancela; não registra a conclusão', async () => {
    await abrir();
    expect(screen.queryAllByRole('button', { name: /^Registrar:/ })).toEqual([]);
    expect(screen.queryAllByRole('link', { name: /^Registrar:/ })).toEqual([]);
    expect(screen.getByRole('button', { name: `Cancelar: ${CONTATO}, Candeias-BA` })).toBeInTheDocument();
    // A reunião de escuta a agendar é calculada (não há tarefa guardada para cancelar): a célula diz quando ela sai.
    const escuta = linhas().filter((l) => /Reunião de escuta trimestral/.test(l.textContent ?? ''));
    expect(escuta.length).toBeGreaterThan(0);
    for (const l of escuta) {
      expect(within(l).queryByRole('button')).toBeNull();
      expect(l).toHaveTextContent(/sai quando a reunião for marcada; a ata a conclui$/);
    }
  });

  test('V2 p14, regra 3: a SPE cancela a tarefa só com a justificativa; a tarefa sai da lista e o aviso diz o motivo', async () => {
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: `Cancelar: ${CONTATO}, Candeias-BA` }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cancelar a tarefa' });
    expect(dialogo).toHaveTextContent(`${CONTATO} · Candeias-BA`);
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar a tarefa' }));
    const campo = within(dialogo).getByLabelText('Justificativa');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Escreva por que a tarefa é cancelada.');
    await userEvent.type(campo, 'O articulador mudou e a Secretaria pediu novo contato no próximo ciclo.');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar a tarefa' }));
    expect(
      await screen.findByText(
        'Tarefa cancelada: Contato com o articulador · Candeias-BA. Justificativa: O articulador mudou e a Secretaria pediu novo contato no próximo ciclo.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Cancelar: ${CONTATO}, Candeias-BA` })).toBeNull();
  });

  test('V2 p14 e plano (pergunta 3): a observação de formação nasce no sistema; a gestora pedagógica a conclui no diálogo', async () => {
    await abrirComo('pedagogica');
    const observacoes = linhas().filter((l) => /Observação de formação/.test(l.textContent ?? ''));
    expect(observacoes.length).toBeGreaterThan(0);
    for (const l of observacoes) {
      expect(l).not.toHaveTextContent(/DFF/);
      expect(within(l).queryByRole('link', { name: /^Registrar:/ })).toBeNull();
    }
    // O "Registrar" ainda abre o diálogo com a evidência do V2 p14 (o link para o "Observar" da Tela 6 ficou pendente).
    const botao = within(observacoes[0]!).getByRole('button', { name: /^Registrar: Observação de formação, / });
    const nome = botao.getAttribute('aria-label')!.replace('Registrar: Observação de formação, ', '');
    await userEvent.click(botao);
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar a conclusão da tarefa' });
    expect(dialogo).toHaveTextContent('Esta tarefa se conclui com: observação registrada.');
    await userEvent.type(within(dialogo).getByLabelText('Evidência'), 'Observei a formação de 03/12.');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar conclusão' }));
    expect(await screen.findByText(`Tarefa concluída: Observação de formação · ${nome}. Evidência: Observei a formação de 03/12.`)).toHaveFocus();
    expect(linhas().filter((l) => /Observação de formação/.test(l.textContent ?? ''))).toHaveLength(observacoes.length - 1);
  });

  test('V2 p14: a observação de formação não é da gestora de referência; a lista dela é a da Tela 3, sem a observação', async () => {
    await abrirPelaGestora();
    expect(linhas().length).toBeGreaterThan(0);
    for (const l of linhas()) expect(l).not.toHaveTextContent(/Observação de formação/);
    expect(screen.queryByText(/lida da DFF/)).toBeNull();
  });

  test('V2 p4 ("E (suas)"): a gestora de referência vê e registra só a carteira dela, mesmo vindo da Ficha sem ?gestora=', async () => {
    renderTelaSemaforo(`${R}/gestora`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await userEvent.click(within(screen.getByRole('region', { name: 'Minha carteira por cor' })).getByRole('link', { name: 'Horizonte-CE' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' }));
    await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
    // A carteira é dela: não há filtro de gestora para trocar.
    expect(screen.queryByLabelText('Gestora de referência')).toBeNull();
    const carteira = new Set(DADOS.municipios.filter((m) => m.gestora_referencia === GESTORA).map((m) => m.id));
    expect(linhas().length).toBeGreaterThan(0);
    for (const m of municipiosDasLinhas()) expect(carteira.has(m.id)).toBe(true);
    const daOutra = DADOS.municipios.filter((m) => !carteira.has(m.id)).map((m) => `${m.nome}-${m.uf}`);
    for (const r of screen.queryAllByRole('button', { name: /^Registrar: / })) {
      expect(daOutra.some((nome) => r.getAttribute('aria-label')!.endsWith(`, ${nome}`))).toBe(false);
    }
  });

  test('N18: a gestora de referência registra daqui como na Tela 3', async () => {
    await abrirPelaGestora();
    await userEvent.click(screen.getByRole('button', { name: `Registrar: ${CONTATO}, Candeias-BA` }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar a conclusão da tarefa' });
    await userEvent.type(within(dialogo).getByLabelText('Evidência'), 'Liguei para o articulador.');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar conclusão' }));
    const aviso = await screen.findByText(/^Tarefa concluída: Contato com o articulador · Candeias-BA\./);
    // O aviso recebe o foco e é lido por ele; com `role="status"`, o leitor de tela o lia duas vezes.
    expect(aviso).toHaveFocus();
    expect(aviso).not.toHaveAttribute('role');
    expect(linhas()[0]).not.toHaveTextContent('Contato com o articulador');
    expect(screen.queryAllByRole('button', { name: /^Cancelar:/ })).toEqual([]);
  });

  test('V2 p4 ("Sua carteira"): os filtros da gestora de referência só oferecem o que há na carteira dela', async () => {
    await abrirPelaGestora();
    const carteira = DADOS.municipios.filter((m) => m.gestora_referencia === GESTORA);
    const opcoes = (rotulo: string) =>
      within(screen.getByLabelText(rotulo))
        .getAllByRole('option')
        .slice(1)
        .map((o) => o.getAttribute('value'));
    expect(opcoes('UF').sort()).toEqual([...new Set(carteira.map((m) => m.uf))].sort());
    const coordenadores = new Set(carteira.flatMap((m) => m.projetos.map((p) => String(p.coordenador))));
    expect(opcoes('Coordenador').length).toBeGreaterThan(0);
    for (const c of opcoes('Coordenador')) expect(coordenadores.has(c!)).toBe(true);
    expect(opcoes('Projeto').sort()).toEqual([...new Set(carteira.flatMap((m) => m.projetos.map((p) => p.nome)))].sort());
  });

  test('B7 (d3 p14, "Quem age"): a gestora pedagógica registra só as tarefas do vermelho que são das duas gestoras', async () => {
    await abrirComo('pedagogica');
    // A reunião com a Secretaria se registra na Tela 9, que só a gestora de referência registra (V2 p. 4): ela só vê.
    expect(screen.getByRole('link', { name: 'Ver: Reunião com a Secretaria (5 dias), Horizonte-CE' })).toHaveTextContent(/^Ver$/);
    expect(screen.getByRole('link', { name: 'Registrar: Plano de ação pactuado (15 dias), Horizonte-CE' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Registrar: Visita técnica \(no semestre\)/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: `Registrar: ${CONTATO}, Candeias-BA` })).toBeNull();
    // A devolutiva (e o contato com a Secretaria) é só da gestora de referência: a linha fica sem o "Registrar".
    expect(screen.getAllByText('Devolutiva à Secretaria').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Registrar: Devolutiva à Secretaria, Horizonte-CE' })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Registrar: Contato com a Secretaria/ })).toEqual([]);
    expect(screen.queryAllByRole('button', { name: /^Cancelar:/ })).toEqual([]);
  });

  test('4.2: abaixo de 768 px (o zoom de 200% a 1280 dá 640) um cartão por tarefa; a tabela só a partir de 768', async () => {
    await abrir();
    act(() => definirLarguraTela(640));
    expect(screen.queryByRole('table', { name: 'Tarefas em aberto' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Tarefas em aberto' })).getAllByRole('listitem').length).toBeGreaterThan(0);
    act(() => definirLarguraTela(768));
    expect(screen.getByRole('table', { name: 'Tarefas em aberto' })).toBeInTheDocument();
  });

  test('no celular, 20 tarefas e o "Mostrar mais", com o foco na 1ª nova; no papel, todas', async () => {
    const user = userEvent.setup();
    await abrir();
    const todas = linhas().length;
    act(() => definirLarguraTela(375));
    const cartoes = () => within(screen.getByRole('list', { name: 'Tarefas em aberto' })).getAllByRole('listitem');
    expect(cartoes()).toHaveLength(20);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(cartoes()).toHaveLength(todas);
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    await user.click(screen.getByRole('button', { name: `Mostrar mais (20 de ${todas})` }));
    expect(cartoes()).toHaveLength(Math.min(40, todas));
    expect(cartoes()[20]).toHaveFocus();
    while (screen.queryByRole('button', { name: /^Mostrar mais/ })) await user.click(screen.getByRole('button', { name: /^Mostrar mais/ }));
    expect(cartoes()).toHaveLength(todas);
  });

  test('a faixa da demonstração diz quem vê a tela Tarefas na versão real', async () => {
    await abrir();
    const faixa = screen.getByText(/^Na versão real, quem vê esta tela:/).closest('[data-faixa-demonstracao]');
    expect(faixa).not.toBeNull();
    expect(faixa!.closest('.sem-painel')).toBeNull();
  });

  test('a ficha aberta daqui volta para as tarefas, com os filtros', async () => {
    await abrir(`${R}/tarefas?cor=vermelho`);
    // Ibaretama (o vermelho que espera o Comitê) vem antes: o contato de 48 h vence hoje.
    await userEvent.click(within(tabela()).getAllByRole('link', { name: 'Horizonte-CE' })[0]!);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    expect(screen.getByRole('link', { name: 'Voltar às tarefas' })).toHaveAttribute('href', `${R}/tarefas?cor=vermelho`);
  });

  describe('D27: a gestora de referência abre a Tela 7.0 pela tarefa "1º contato"', () => {
    const NOVO = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.municipio_novo.nome && m.uf === DEMONSTRACAO_DO_COORDENADOR.municipio_novo.uf)!;
    const NOME = `${NOVO.nome}-${NOVO.uf}`;
    const comContato: DadosSemaforo = {
      ...DADOS,
      ...registrarContato(DADOS, iniciosEmAndamento(DADOS)[0]!, { data: DADOS.data_referencia, canal: 'telefone', com_quem: 'SME', resultado: 'sem_data' }, DADOS.data_referencia),
    };

    async function abrirComoGestora(dados: DadosSemaforo): Promise<void> {
      renderTelaSemaforo(`${R}/gestora?gestora=${NOVO.gestora_referencia}`, dados);
      await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
      await userEvent.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' }));
      await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
    }

    test('antes do 1º contato, ele é uma linha de "Tarefas em aberto", com prazo, situação e o "Registrar" que leva à 7.0', async () => {
      await abrirComoGestora(DADOS);
      const linha = linhas().find((l) => l.textContent?.includes('1º contato com a SME (5 dias úteis)'))!;
      expect(linha).toHaveTextContent(NOME);
      expect(linha).toHaveTextContent('09/12');
      expect(linha).toHaveTextContent('no prazo');
      expect(within(linha).getByRole('link', { name: `Registrar: 1º contato com a SME (5 dias úteis), ${NOME}` })).toHaveAttribute('href', `${R}/coordenador/inicio/${NOVO.id}`);
      expect(screen.queryByRole('region', { name: 'Início em município novo' })).toBeNull();
      // A linha segue os filtros do topo.
      const outraUf = DADOS.municipios.find((m) => m.gestora_referencia === NOVO.gestora_referencia && m.uf !== NOVO.uf)!.uf;
      await userEvent.selectOptions(screen.getByLabelText('UF'), outraUf);
      expect(screen.queryByText('1º contato com a SME (5 dias úteis)')).toBeNull();
    });

    test('depois do 1º contato, o bloco diz o passo de agora, sem "1º contato" no link; com o filtro de tipo, sai', async () => {
      await abrirComoGestora(comContato);
      expect(screen.queryByText('1º contato com a SME (5 dias úteis)')).toBeNull();
      const bloco = screen.getByRole('region', { name: 'Início em município novo' });
      expect(within(bloco).getByRole('link', { name: `Início no município · ${NOME}` })).toHaveAttribute('href', `${R}/coordenador/inicio/${NOVO.id}`);
      expect(bloco).toHaveTextContent('agora: reunião de articulação com a SME');
      await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'resposta');
      expect(screen.queryByRole('region', { name: 'Início em município novo' })).toBeNull();
    });

    test('F-2: a SPE não tem o caminho de início na lista (a articulação é do coordenador e da gestora de referência)', async () => {
      renderTelaSemaforo(`${R}/tarefas`, DADOS);
      await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
      expect(screen.queryByRole('region', { name: 'Início em município novo' })).toBeNull();
      expect(screen.queryByText('1º contato com a SME (5 dias úteis)')).toBeNull();
    });
  });
});
