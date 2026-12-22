/**
 * Tela 3 · Painel da gestora de referência no desenho V3 (v3_p04; especificação de fidelidade de 02/12/2026, T3-01 a
 * T3-09, N15 a N24, D6 e D8), com os DADOS SIMULADOS do gerador. O que o motor ainda não tem (o relógio da ocorrência,
 * o dia da pesquisa, a reunião de escuta a agendar como tarefa) a tela calcula dos dados e de `parametros.ts`.
 */
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import { VISUAL_SEMAFORO } from '../../visual';
import { aplicarVermelhoAutomatico, avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import { estadoDaTarefa, tarefaAberta } from '../regras';
import { DE_OUTROS, respondeuAPesquisa } from '../listaDeTarefas';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const municipio = (h: { nome: string; uf: string }) => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!;
const nomeDa = (id: number): string => DADOS.pessoas.find((p) => p.id === id)!.nome;

const HOJE = DADOS.data_referencia;
const HORIZONTE = municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
const SOBRAL = municipio(HISTORIAS_SEMAFORO.em_recuperacao);
const JEQUIE = municipio(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos);
const CANDEIAS = municipio(HISTORIAS_SEMAFORO.ocorrencia_a_tratar);
const GESTORA = HORIZONTE.gestora_referencia;
const CARTEIRA = DADOS.municipios.filter((m) => m.gestora_referencia === GESTORA);
const respondeu = (id: number) => respondeuAPesquisa(DADOS, DADOS.municipios.find((m) => m.id === id)!);
const SEM_RESPOSTA = CARTEIRA.filter((m) => !respondeu(m.id)).length;
/** As tarefas do motor que são da gestora de referência: a observação de formação é da gestora pedagógica (V2 p14). */
// D3 p14, "Quem age": a observação de formação e acompanhar o caso no Comitê não são dela.
const DELA = DADOS.tarefas.filter((t) => tarefaAberta(t) && CARTEIRA.some((m) => m.id === t.municipio) && !DE_OUTROS.has(t.chave));
const CONTATO = 'Contato com o articulador (10 dias úteis)';
/** A história da reunião de escuta a agendar (desenho p4, Z3 e Z4): Alto Santo e Aracati, vencendo em 23/12 e 28/12. */
const PRAZOS_DA_ESCUTA = ['2026-12-23', '2026-12-28'];

async function abrir(rota = `${R}/gestora`, dados: DadosSemaforo = DADOS): Promise<void> {
  renderTelaSemaforo(rota, dados);
  await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
}

const zona = (nome: string) => screen.getByRole('region', { name: nome });
const resumo = (): string[] =>
  within(screen.getByRole('list', { name: 'Resumo da semana' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '');
const linhasDaTabela = () => within(screen.getByRole('table', { name: 'Minhas tarefas de resposta à cor' })).getAllByRole('row').slice(1);
const pendencias = () =>
  within(zona('Pendências'))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('Tela 3 · Painel da gestora de referência', { timeout: 30000 }, () => {
  test('T3-01: o menu da gestora com "Meu painel" ativo e as 5 zonas na ordem do desenho', async () => {
    await abrir();
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(menu).getByRole('link', { name: 'Meu painel' })).toHaveAttribute('aria-current', 'page');
    const zonas = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(zonas.slice(0, 5)).toEqual([
      '1Bom dia! Esta é a sua semana.',
      '2Minha carteira por cor',
      '3Minhas tarefas de resposta à cor',
      '4Pendências',
      '5Ações rápidas',
    ]);
  });

  test('G9 e A11: a escolha da gestora e o aviso de quem vê ficam na faixa da demonstração, acima do título e fora do painel', async () => {
    await abrir();
    const escolha = screen.getByLabelText('Gestora de referência');
    expect(escolha.closest('.sem-painel')).toBeNull();
    const titulo = screen.getByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    expect(escolha.compareDocumentPosition(titulo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(escolha.closest('[data-faixa-demonstracao]')).toHaveTextContent('Cada gestora de referência vê o painel da própria carteira');
    // Logo depois da barra verde vem o "Bom dia!" (Z1), como no desenho.
    expect(zona('Bom dia! Esta é a sua semana.').closest('.sem-painel')).not.toBeNull();
  });

  test('abre na gestora que tem tarefa vencida ou vencendo hoje e a guarda: o menu leva "Meu painel" e "Tarefas" com ela', async () => {
    await abrir();
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue(String(GESTORA));
    expect(zona('Bom dia! Esta é a sua semana.')).toHaveTextContent(`Carteira com ${CARTEIRA.length} municípios`);
    const menu = within(screen.getByRole('navigation', { name: 'Telas do Semáforo' }));
    expect(menu.getByRole('link', { name: 'Meu painel' })).toHaveAttribute('href', `${R}/gestora?gestora=${GESTORA}`);
    expect(menu.getByRole('link', { name: 'Tarefas' })).toHaveAttribute('href', `${R}/tarefas?gestora=${GESTORA}`);
    expect(menu.getByRole('link', { name: 'Registrar' })).toHaveAttribute('href', `${R}/escuta/nova`);
  });

  test('a escolha da demonstração troca a carteira e limpa os avisos da gestora anterior', async () => {
    await abrir();
    await userEvent.click(within(zona('Ações rápidas')).getByRole('button', { name: 'Enviar pesquisa do ciclo' }));
    expect(within(zona('Ações rápidas')).getByRole('status')).toHaveTextContent(/Ainda sem resposta/);
    await userEvent.selectOptions(screen.getByLabelText('Gestora de referência'), String(JEQUIE.gestora_referencia));
    const outra = DADOS.municipios.filter((m) => m.gestora_referencia === JEQUIE.gestora_referencia).length;
    expect(zona('Bom dia! Esta é a sua semana.')).toHaveTextContent(`Carteira com ${outra} municípios`);
    expect(within(zona('Minha carteira por cor')).getByRole('link', { name: 'Jequié-BA' })).toBeInTheDocument();
    expect(within(zona('Ações rápidas')).getByRole('status').textContent).toBe('');
  });

  test('a gestora pode vir no endereço (?gestora=)', async () => {
    await abrir(`${R}/gestora?gestora=${JEQUIE.gestora_referencia}`);
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue(String(JEQUIE.gestora_referencia));
    expect(screen.getByLabelText('Gestora de referência')).toHaveDisplayValue(nomeDa(JEQUIE.gestora_referencia));
  });

  test('a gestora escolhida fica na sessão: da Ficha, "Meu painel" e "Tarefas" voltam a ela', async () => {
    await abrir();
    const outra = JEQUIE.gestora_referencia;
    await userEvent.selectOptions(screen.getByLabelText('Gestora de referência'), String(outra));
    await userEvent.click(within(zona('Minha carteira por cor')).getByRole('link', { name: 'Jequié-BA' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    const menu = () => within(screen.getByRole('navigation', { name: 'Telas do Semáforo' }));
    expect(menu().getByRole('link', { name: 'Tarefas' })).toHaveAttribute('href', `${R}/tarefas?gestora=${outra}`);
    await userEvent.click(menu().getByRole('link', { name: 'Meu painel' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue(String(outra));
  });

  test('T3-02: os 4 números da semana, com o singular e o plural certos', async () => {
    await abrir();
    // Vencem hoje: a reunião com a Secretaria de Horizonte e a devolutiva de Mucambo (06/12 é domingo).
    expect(resumo()).toEqual(['1tarefa vencida', '2tarefas vencem hoje', `${SEM_RESPOSTA}pesquisas sem resposta`, '1ocorrência a tratar']);
  });

  test('T3-02: os rótulos dos números em cinza-escuro, como no desenho (6,6:1 no branco)', async () => {
    await abrir();
    const rotulo = within(screen.getByRole('list', { name: 'Resumo da semana' })).getByText('tarefa vencida');
    expect(rotulo).toHaveStyle({ color: VISUAL_SEMAFORO.tons.neutro.texto });
  });

  test('T3-02: no dia seguinte, a reunião que vencia hoje também é vencida', async () => {
    await abrir(undefined, { ...DADOS, data_referencia: '2026-12-08' });
    expect(resumo().slice(0, 2)).toEqual(['3tarefas vencidas', '1tarefa vence hoje']);
  });

  test('T3-03 e N16: a carteira em 3 colunas (Vermelho, Amarelo, Verde), com o nome levando à ficha e o indicador da cor', async () => {
    await abrir();
    const carteira = zona('Minha carteira por cor');
    const colunas = within(carteira).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(colunas.map((c) => c?.replace(/ · \d+$/, ''))).toEqual(['● Vermelho', '● Amarelo', '● Verde']);
    const total = colunas.reduce((soma, c) => soma + Number(c?.split(' · ')[1]), 0);
    expect(total).toBe(CARTEIRA.length);
    const horizonte = within(carteira).getByRole('link', { name: 'Horizonte-CE' });
    expect(horizonte).toHaveAttribute('href', `${R}/municipio/${HORIZONTE.id}`);
    // O indicador que deu a cor, em cinza: a reclamação de 30/11 (história pronta) e o amarelo em recuperação.
    expect(horizonte.closest('li')).toHaveTextContent('Horizonte-CE1 reclamação');
    const amarelo = within(carteira).getByRole('region', { name: /^Amarelo · / });
    // Decisão 30: a tela mostra 2 casas (a cor sai do número exato; 89,5% arredondado seria "90%" em amarelo).
    expect(within(amarelo).getByRole('link', { name: 'Aracati-CE' }).closest('li')).toHaveTextContent('Aracati-CEcronograma 83,33%');
    // A cor em vigor é a da última decisão (Ciclo 3): a pesquisa do ciclo atual ainda está no prazo, e o cartão diz de
    // qual ciclo é a falta de resposta.
    expect(within(amarelo).getByRole('link', { name: 'Alto Santo-CE' }).closest('li')).toHaveTextContent('Alto Santo-CEnão respondeu no Ciclo 3 · 2026');
    await userEvent.click(within(amarelo).getByRole('button', { name: /^\+ \d+ municípios?$/ }));
    expect(within(amarelo).getByRole('link', { name: 'Sobral-CE' }).closest('li')).toHaveTextContent('Sobral-CEem recuperação');
  });

  test('decisão S6: o nome na carteira tem cara de link (sublinhado fixo, sem depender do mouse), no negrito do desenho', async () => {
    await abrir();
    const nome = within(zona('Minha carteira por cor')).getByRole('link', { name: 'Horizonte-CE' });
    expect(nome).toHaveClass('underline');
    expect(nome).not.toHaveClass('no-underline');
    expect(nome).toHaveClass('font-bold');
  });

  test('plano, pergunta 17: o vermelho provisório diz "Vermelho provisório desde dd/mm: aguarda o Comitê" no cartão da carteira', async () => {
    const verde = CARTEIRA.find((m) => avaliarMunicipio(DADOS, m.id).cor_vigente === 'verde')!;
    const reclamacao = {
      id: 9001,
      municipio: verde.id,
      data: HOJE,
      registrada_em: `${HOJE}T09:00:00-03:00`,
      respondida_em: null,
      origem: 'fluxo_unico' as const,
      tipo: 'reclamacao' as const,
    };
    const dados = aplicarVermelhoAutomatico({ ...DADOS, ocorrencias: [...DADOS.ocorrencias, reclamacao] }, verde.id, HOJE);
    await abrir(`${R}/gestora?gestora=${GESTORA}`, dados);
    const vermelho = within(zona('Minha carteira por cor')).getByRole('region', { name: /^Vermelho · / });
    const mais = within(vermelho).queryByRole('button', { name: /^\+ \d+ municípios?$/ });
    if (mais) await userEvent.click(mais);
    const cartao = within(vermelho).getByRole('link', { name: `${verde.nome}-${verde.uf}` }).closest('li');
    expect(cartao).toHaveTextContent('Vermelho provisório desde 07/12: aguarda o Comitê');
    // O vermelho publicado pelo Comitê não leva a frase.
    expect(within(vermelho).getByRole('link', { name: 'Horizonte-CE' }).closest('li')).not.toHaveTextContent(/provisório/);
  });

  test('N23: "+ N municípios" mostra o resto da coluna ali mesmo', async () => {
    await abrir();
    const verde = within(zona('Minha carteira por cor')).getByRole('region', { name: /^Verde · / });
    const total = Number(within(verde).getByRole('heading').textContent?.split(' · ')[1]);
    expect(total).toBeGreaterThan(3);
    expect(within(verde).getAllByRole('link')).toHaveLength(3);
    const mais = within(verde).getByRole('button', { name: `+ ${total - 3} municípios` });
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(mais);
    expect(within(verde).getAllByRole('link')).toHaveLength(total);
    expect(within(verde).getByRole('button', { name: 'mostrar menos' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('T3-04: a tabela "Município | Cor | Tarefa | Prazo | Situação" e o "Registrar" de cada linha (a coluna dele sem título à vista)', async () => {
    await abrir();
    const tabela = screen.getByRole('table', { name: 'Minhas tarefas de resposta à cor' });
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Município', 'Cor', 'Tarefa', 'Prazo', 'Situação', 'Ação']);
    expect(zona('Minhas tarefas de resposta à cor')).toHaveTextContent('ordenadas pela urgência');
    expect(linhasDaTabela()).toHaveLength(DELA.length + PRAZOS_DA_ESCUTA.length);
    for (const l of linhasDaTabela()) {
      expect(within(l).queryByRole('button', { name: /^Registrar: / }) ?? within(l).queryByRole('link', { name: /^Registrar: / })).not.toBeNull();
    }
  });

  test('V2 p14: a observação de formação é da gestora pedagógica e dos coordenadores e fica fora de "Minhas tarefas"', async () => {
    await abrir();
    expect(DADOS.tarefas.some((t) => tarefaAberta(t) && t.chave === 'observacao_formacao' && CARTEIRA.some((m) => m.id === t.municipio))).toBe(true);
    expect(zona('Minhas tarefas de resposta à cor')).not.toHaveTextContent(/Observação/);
  });

  test('T3-05 e N15: a vencida, depois o que vence hoje, depois o que está no prazo, por data, com o nome do V2 p14', async () => {
    await abrir();
    const [primeira, segunda] = linhasDaTabela();
    expect(primeira).toHaveTextContent(/^Candeias-BA.*Amarelo.*Contato com o articulador \(10 dias úteis\)23\/11vencidaRegistrar$/);
    expect(segunda).toHaveTextContent(/^Horizonte-CE.*Vermelho.*Reunião com a Secretaria \(5 dias\)hojevence hojeRegistrar$/);
    expect(within(segunda!).getByRole('link', { name: 'Horizonte-CE' })).toHaveAttribute('href', `${R}/municipio/${HORIZONTE.id}`);
    // D3 p14: 15 dias corridos desde o vermelho na hora de 30/11. A devolutiva e a visita como no desenho e no V2 p14.
    const textos = linhasDaTabela().map((l) => within(l).getAllByRole('cell')[2]!.textContent);
    expect(textos).toContain('Plano de ação pactuado (15 dias)');
    expect(textos).toContain('Devolutiva à Secretaria');
    expect(textos).toContain('Visita técnica (no semestre)');
    // As outras na ordem do prazo (há tarefas que vencem em 2027: a ordem é a da data inteira, não a do dd/mm).
    const ORDEM = { vencida: 0, vence_hoje: 1, no_prazo: 2 } as Record<string, number>;
    const esperado = [...DELA.map((t) => [estadoDaTarefa(t, HOJE), t.prazo_em] as const), ...PRAZOS_DA_ESCUTA.map((p) => ['no_prazo', p] as const)]
      .sort((a, b) => ORDEM[a[0]]! - ORDEM[b[0]]! || a[1].localeCompare(b[1]))
      .map(([, p]) => (p === HOJE ? 'hoje' : `${p.slice(8, 10)}/${p.slice(5, 7)}${p.startsWith(HOJE.slice(0, 4)) ? '' : `/${p.slice(0, 4)}`}`));
    expect(linhasDaTabela().map((l) => within(l).getAllByRole('cell')[3]!.textContent)).toEqual(esperado);
  });

  test('T3-05: entre as que vencem hoje, as que têm hora vêm primeiro, com a hora no prazo ("hoje 17h")', async () => {
    // O prazo com hora chega com as 48 h corridas do motor (PR F): aqui, a visita técnica de Horizonte vence hoje às 17h.
    const tarefas = DADOS.tarefas.map((t) =>
      t.municipio === HORIZONTE.id && t.chave === 'visita_tecnica' && tarefaAberta(t) ? { ...t, prazo_em: `${HOJE}T17:00:00-03:00` } : t,
    );
    await abrir(undefined, { ...DADOS, tarefas });
    const [, segunda, terceira] = linhasDaTabela();
    expect(segunda).toHaveTextContent(/^Horizonte-CE.*Visita técnica \(no semestre\)hoje 17hvence hojeRegistrar$/);
    expect(terceira).toHaveTextContent(/^Horizonte-CE.*Reunião com a Secretaria \(5 dias\)hojevence hojeRegistrar$/);
    expect(resumo()[1]).toBe('3tarefas vencem hoje');
  });

  test('T3-05: o prazo com minutos não perde os minutos ("hoje 17h30")', async () => {
    const tarefas = DADOS.tarefas.map((t) =>
      t.municipio === HORIZONTE.id && t.chave === 'visita_tecnica' && tarefaAberta(t) ? { ...t, prazo_em: `${HOJE}T17:30:00-03:00` } : t,
    );
    await abrir(undefined, { ...DADOS, tarefas });
    expect(linhasDaTabela()[1]).toHaveTextContent(/^Horizonte-CE.*Visita técnica \(no semestre\)hoje 17h30vence hojeRegistrar$/);
  });

  test('N18: "Registrar" da reunião com a Secretaria leva à Tela 9 (a evidência é a ata); o do plano, à tela do plano', async () => {
    await abrir();
    expect(screen.getByRole('link', { name: 'Registrar: Reunião com a Secretaria (5 dias), Horizonte-CE' })).toHaveAttribute(
      'href',
      `${R}/escuta/nova?municipio=${HORIZONTE.id}`,
    );
    expect(screen.getByRole('link', { name: 'Registrar: Plano de ação pactuado (15 dias), Horizonte-CE' })).toHaveAttribute(
      'href',
      `${R}/municipio/${HORIZONTE.id}/plano-acao`,
    );
  });

  test('N18: "Registrar" do contato pede a evidência e conclui a tarefa; o erro é anunciado; os números acompanham', async () => {
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: `Registrar: ${CONTATO}, Candeias-BA` }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar a conclusão da tarefa' });
    expect(dialogo).toHaveTextContent(`${CONTATO} · Candeias-BA`);
    expect(dialogo).toHaveTextContent('Esta tarefa se conclui com: registro do contato.');
    // O "X" do antd se chama "Close" sem o texto em português.
    expect(within(dialogo).getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar conclusão' }));
    const campo = within(dialogo).getByLabelText('Evidência');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAccessibleDescription(/Descreva a evidência/);
    expect(within(dialogo).getByRole('alert')).toHaveTextContent(/Descreva a evidência/);
    await userEvent.type(campo, 'Liguei para o articulador em 07/12.');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar conclusão' }));
    // A evidência aparece no aviso: o que foi escrito não some com a tarefa.
    const aviso = await screen.findByText('Tarefa concluída: Contato com o articulador · Candeias-BA. Evidência: Liguei para o articulador em 07/12.');
    // O aviso recebe o foco e é lido por ele: sem `role="status"`, o leitor de tela não o lê duas vezes.
    expect(aviso).toHaveFocus();
    expect(aviso).not.toHaveAttribute('role');
    expect(screen.queryByRole('button', { name: /^Registrar: Contato com o articulador/ })).toBeNull();
    expect(resumo()[0]).toBe('0tarefas vencidas');
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue(String(GESTORA));
  });

  test('T3-06, N17 e D6: as pendências com relógio e o destino de cada uma', async () => {
    await abrir();
    expect(pendencias()).toEqual([
      'Ocorrência de Candeias-BA31 h de 48 h',
      // Os espaços em volta do "·" não quebram: a 2ª linha não começa com ele.
      `Pesquisa sem resposta · ${SEM_RESPOSTA} municípiosdia 6 de 10`,
      'Reuniões de escuta a agendar2',
      // Decisão 48: a ata de Sobral (27/11) está atrasada e a de Horizonte (04/12), por registrar. WCAG 1.4.1: o atraso
      // vem escrito, não só no vermelho do selo.
      'Atas a registrar2 · 1 atrasada',
    ]);
    const link = (nome: string | RegExp) => within(zona('Pendências')).getByRole('link', { name: nome });
    expect(link('Ocorrência de Candeias-BA')).toHaveAttribute('href', `${R}/municipio/${CANDEIAS.id}?aba=ocorrencias`);
    expect(link(/^Pesquisa sem resposta/)).toHaveAttribute('href', `${R}/tarefas?gestora=${GESTORA}&tipo=pesquisa`);
    expect(link('Reuniões de escuta a agendar')).toHaveAttribute('href', `${R}/tarefas?gestora=${GESTORA}&tipo=escuta`);
    // A atrasada primeiro: a Tela 9 abre no município dela.
    expect(link('Atas a registrar')).toHaveAttribute('href', `${R}/escuta/nova?municipio=${SOBRAL.id}`);
    // Como no desenho, o rótulo vem no texto escuro, com o sublinhado fixo dos nomes da carteira (S6), e não no verde.
    for (const l of within(zona('Pendências')).getAllByRole('link')) expect(l).toHaveClass('underline', 'text-[#1f1f1f]');
  });

  test('T3-06: as 4 linhas do desenho ficam sempre; sem ocorrência nem pesquisa pendente, o selo diz 0', async () => {
    // Sem ocorrência sem resposta e antes do envio da pesquisa (1º dia útil do 2º mês do ciclo).
    const ocorrencias = DADOS.ocorrencias.filter((o) => o.respondida_em !== null);
    await abrir(undefined, { ...DADOS, ocorrencias, data_referencia: '2026-11-30' });
    const [ocorrencia, pesquisa] = pendencias();
    expect(ocorrencia).toBe('Ocorrências a tratar0');
    expect(pesquisa).toBe('Pesquisa sem resposta0');
    expect(pendencias()).toHaveLength(4);
  });

  test('decisão 48: sem ata atrasada, o selo diz o prazo, em âmbar', async () => {
    const reunioes = DADOS.reunioes.filter((r) => r.municipio !== SOBRAL.id);
    await abrir(undefined, { ...DADOS, reunioes });
    expect(pendencias().at(-1)).toBe('Atas a registrar1 · prazo 5 dias úteis');
  });

  test('V2 p14 e desenho p4: a reunião de escuta que vence no ciclo vira tarefa "no prazo" e pendência; a de depois do ciclo, não', async () => {
    // Alto Santo e Aracati (amarelos) com a última reunião em setembro: a próxima vence em dezembro, dentro do ciclo.
    await abrir();
    const escuta = linhasDaTabela().filter((l) => /Reunião de escuta/.test(l.textContent ?? ''));
    expect(escuta.map((l) => l.textContent)).toEqual([
      expect.stringMatching(/^Alto Santo-CE.*Reunião de escuta trimestral23\/12no prazoRegistrar$/),
      expect.stringMatching(/^Aracati-CE.*Reunião de escuta trimestral28\/12no prazoRegistrar$/),
    ]);
    const altoSanto = municipio(HISTORIAS_SEMAFORO.escuta_a_agendar);
    expect(within(escuta[0]!).getByRole('link', { name: /^Registrar: Reunião de escuta/ })).toHaveAttribute(
      'href',
      `${R}/escuta/nova?municipio=${altoSanto.id}`,
    );
    // A trimestral de Candeias (27/11) deixa a próxima para fevereiro, depois do ciclo: não vira tarefa.
    expect(escuta.some((l) => /Candeias/.test(l.textContent ?? ''))).toBe(false);
    // N24: a pendência diz quantas e abre a lista delas.
    expect(pendencias()).toContain('Reuniões de escuta a agendar2');
    await userEvent.click(within(zona('Pendências')).getByRole('link', { name: 'Reuniões de escuta a agendar' }));
    await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
    const lista = within(screen.getByRole('table', { name: 'Tarefas em aberto' })).getAllByRole('row').slice(1);
    expect(lista.map((l) => within(l).getAllByRole('link')[0]!.textContent)).toEqual(['Alto Santo-CE', 'Aracati-CE']);
  });

  test('a reunião de escuta que passou do período da cor vira tarefa vencida', async () => {
    // Seis meses depois de hoje, nenhuma reunião de setembro está em dia no verde.
    await abrir(`${R}/gestora?gestora=${JEQUIE.gestora_referencia}`, { ...DADOS, data_referencia: '2027-06-07' });
    const escuta = linhasDaTabela().filter((l) => /Reunião de escuta (semestral|trimestral)/.test(l.textContent ?? ''));
    expect(escuta.length).toBeGreaterThan(0);
    expect(escuta[0]).toHaveTextContent('vencida');
    expect(within(zona('Pendências')).getByRole('link', { name: 'Reuniões de escuta a agendar' }).closest('li')).toHaveTextContent(
      `Reuniões de escuta a agendar${escuta.length}`,
    );
  });

  test('T3-07, T3-08 e D8: as 5 ações rápidas, na ordem', async () => {
    await abrir();
    const acoes = within(zona('Ações rápidas'));
    expect(acoes.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Enviar pesquisa do ciclo',
      'Registrar reunião de escuta',
      'Registrar ocorrência',
      'Registrar contato',
      'Registrar devolutiva trimestral',
    ]);
    expect(acoes.getByRole('link', { name: 'Registrar reunião de escuta' })).toHaveAttribute('href', `${R}/escuta/nova?gestora=${GESTORA}`);
    expect(acoes.getByRole('link', { name: 'Registrar ocorrência' })).toHaveAttribute('href', `${R}/ocorrencia/nova`);
  });

  test('N20: "Registrar reunião de escuta" abre a Tela 9 na carteira da gestora do painel, não na da ata mais urgente da rede', async () => {
    // A ata mais urgente da rede (a mais antiga sem registro) é de Sobral; a gestora do painel é outra.
    const urgente = DADOS.reunioes.filter((r) => r.ata_em === null && r.data <= HOJE).sort((a, b) => a.data.localeCompare(b.data))[0]!;
    const daUrgente = DADOS.municipios.find((m) => m.id === urgente.municipio)!.gestora_referencia;
    const outra = DADOS.pessoas.find((p) => p.id !== daUrgente && DADOS.municipios.some((m) => m.gestora_referencia === p.id))!;
    await abrir(`${R}/gestora?gestora=${outra.id}`);
    await userEvent.click(within(zona('Ações rápidas')).getByRole('link', { name: 'Registrar reunião de escuta' }));
    await screen.findByRole('heading', { level: 1, name: /Registro da reunião de escuta/ });
    const daCarteira = DADOS.municipios.filter((m) => m.gestora_referencia === outra.id).map((m) => String(m.id));
    const opcoes = within(screen.getByLabelText('Município')).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(opcoes.length).toBeGreaterThan(0);
    expect(opcoes.every((v) => daCarteira.includes(v))).toBe(true);
  });

  test('N21: "Registrar ocorrência" abre a Tela 8 com o menu da gestora e "Registrar" ativo', async () => {
    await abrir();
    await userEvent.click(within(zona('Ações rápidas')).getByRole('link', { name: 'Registrar ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(menu).getByRole('link', { name: 'Registrar' })).toHaveAttribute('aria-current', 'true');
  });

  test('N19: "Enviar pesquisa do ciclo" diz o ciclo como o desenho, as datas e quantos faltam, e abre os links do ciclo', async () => {
    await abrir();
    await userEvent.click(within(zona('Ações rápidas')).getByRole('button', { name: 'Enviar pesquisa do ciclo' }));
    expect(within(zona('Ações rápidas')).getByRole('status')).toHaveTextContent(
      `Pesquisa do Ciclo 4 · 2026: envio registrado em ${CARTEIRA.length} de ${CARTEIRA.length} municípios da carteira. Ainda sem resposta: ${SEM_RESPOSTA} municípios. Os links e o QR Code de cada articulador estão na lista.`,
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Links da pesquisa · Ciclo 4 · 2026' });
    // Um link por articulador da carteira (decisão S10), em ordem alfabética, com quem já respondeu.
    const articuladores = CARTEIRA.flatMap((m) => [...new Set(m.projetos.map((p) => p.articulador))]);
    const links = within(dialogo).getAllByRole('link', { name: /^abrir o link de / });
    expect(links).toHaveLength(articuladores.length);
    const primeiro = [...CARTEIRA].sort((a, b) => `${a.nome}-${a.uf}`.localeCompare(`${b.nome}-${b.uf}`, 'pt-BR'))[0]!;
    expect(links[0]).toHaveAttribute('href', `${R}/pesquisa?link=${DADOS.ciclo_atual}-${primeiro.id}-A`);
    expect(within(dialogo).getAllByText('respondeu').length + within(dialogo).getAllByText('aguarda resposta').length).toBe(articuladores.length);
    // O QR Code do link abre embaixo dele, com nome.
    const qr = within(dialogo).getAllByRole('button', { name: /^QR Code de / })[0]!;
    expect(qr).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(qr);
    expect(qr).toHaveAttribute('aria-expanded', 'true');
    const imagem = within(dialogo).getByRole('img', { name: /^QR Code do link de Articulador\(a\) A, / });
    expect(imagem.querySelector('svg')).not.toBeNull();
    expect(qr).toHaveAttribute('aria-controls', imagem.id);
    // WCAG 2.4.7: o diálogo abre fora da moldura (portal do antd); o foco visível vem nas classes do próprio link.
    expect(links[0]).toHaveClass('focus-visible:outline-2', 'focus-visible:outline-primary-dark');
    expect(qr).toHaveClass('focus-visible:outline-2', 'focus-visible:outline-primary-dark');
    // N19: o endereço à vista, para a gestora mandar por mensagem, e o "Copiar link" com o aviso.
    const endereco = `${window.location.origin}${R}/pesquisa?link=${DADOS.ciclo_atual}-${primeiro.id}-A`;
    expect(within(dialogo).getByText(endereco)).toBeInTheDocument();
    const escrever = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: escrever }, configurable: true });
    await userEvent.click(within(dialogo).getAllByRole('button', { name: /^Copiar link de / })[0]!);
    expect(escrever).toHaveBeenCalledWith(endereco);
    expect(await within(dialogo).findByText('Link copiado')).toHaveAttribute('role', 'status');
    // A segunda cópia limpa o aviso antes de dizer de novo: a região viva muda e o leitor de tela fala outra vez.
    let terminar: () => void = () => undefined;
    escrever.mockImplementationOnce(() => new Promise<void>((r) => (terminar = r)));
    await userEvent.click(within(dialogo).getAllByRole('button', { name: /^Copiar link de / })[0]!);
    expect(within(dialogo).queryByText('Link copiado')).toBeNull();
    terminar();
    expect(await within(dialogo).findByText('Link copiado')).toHaveAttribute('role', 'status');
    // WCAG 2.5.3: o nome de cada controle da linha começa pelo texto visível dele (comando de voz).
    const linha = within(links[0]!.parentElement!);
    for (const controle of [...linha.getAllByRole('link'), ...linha.getAllByRole('button')]) {
      expect(controle.getAttribute('aria-label')!.startsWith(controle.textContent), controle.textContent).toBe(true);
    }
    // O link abre a Tela 10 com o perfil dos articuladores.
    await userEvent.click(links[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pesquisa de satisfação no celular' })).toBeInTheDocument();
    expect(screen.getByLabelText('Ver como')).toHaveValue('articulador');
    expect(screen.getByLabelText('Município do link')).toHaveValue(String(primeiro.id));
  });

  test('N22: "Registrar contato" abre a conclusão do contato em aberto (o de Candeias, vencido)', async () => {
    await abrir();
    await userEvent.click(within(zona('Ações rápidas')).getByRole('button', { name: 'Registrar contato' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar a conclusão da tarefa' });
    expect(dialogo).toHaveTextContent(`${CONTATO} · Candeias-BA`);
    expect(dialogo).toHaveTextContent('Esta tarefa se conclui com: registro do contato.');
    // A conclusão vinda da Z5 é avisada na Z5, perto do botão usado; o foco não salta para a tabela.
    await userEvent.type(within(dialogo).getByLabelText('Evidência'), 'Liguei para o articulador.');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar conclusão' }));
    expect(await within(zona('Ações rápidas')).findByText(/^Tarefa concluída: Contato com o articulador · Candeias-BA\./)).toBeInTheDocument();
    expect(within(zona('Minhas tarefas de resposta à cor')).queryByText(/^Tarefa concluída/)).toBeNull();
  });

  test('N22: sem tarefa de contato em aberto, "Registrar contato" diz isso', async () => {
    const tarefas = DADOS.tarefas.map((t) => (t.municipio === CANDEIAS.id && t.chave === 'contato_articulador' ? { ...t, concluida_em: '2026-11-19' } : t));
    await abrir(undefined, { ...DADOS, tarefas });
    await userEvent.click(within(zona('Ações rápidas')).getByRole('button', { name: 'Registrar contato' }));
    expect(within(zona('Ações rápidas')).getByRole('status')).toHaveTextContent('Nenhuma tarefa de contato em aberto na carteira.');
  });

  test('D8: a devolutiva trimestral pede o coordenador e o texto (erros anunciados), e fica registrada', async () => {
    await abrir();
    await userEvent.click(within(zona('Ações rápidas')).getByRole('button', { name: 'Registrar devolutiva trimestral' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar devolutiva trimestral' });
    expect(dialogo).toHaveTextContent('Fica guardada para o painel do coordenador (Tela 7), que passa a mostrá-la quando chegar ao desenho.');
    expect(within(dialogo).getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(dialogo).not.toHaveTextContent(/pergunta 15/);
    // WCAG 3.3.2: a obrigação dos dois campos vem antes do envio, ligada a eles, como no diálogo da tarefa.
    expect(within(dialogo).getByLabelText('Coordenador')).toHaveAccessibleDescription(/os dois são obrigatórios/);
    expect(within(dialogo).getByLabelText('Devolutiva')).toHaveAccessibleDescription(/os dois são obrigatórios/);
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar devolutiva' }));
    expect(within(dialogo).getByLabelText('Coordenador')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getAllByRole('alert').map((a) => a.textContent)).toEqual(['Escolha o coordenador.', 'Escreva a devolutiva.']);
    expect(within(dialogo).getByLabelText('Coordenador')).toHaveAccessibleDescription(/obrigatórios\. Escolha o coordenador\.$/);
    const coordenador = within(dialogo).getAllByRole('option')[1]!;
    await userEvent.selectOptions(within(dialogo).getByLabelText('Coordenador'), coordenador);
    await userEvent.type(within(dialogo).getByLabelText('Devolutiva'), 'Formações no prazo; reforçar o uso das coleções.');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar devolutiva' }));
    expect(within(zona('Ações rápidas')).getByRole('status')).toHaveTextContent(
      `Devolutiva trimestral registrada para ${coordenador.textContent}.`,
    );
  });

  test('X-01: "Tarefas" no menu da gestora abre a lista da carteira dela, sem filtro de gestora para trocar', async () => {
    await abrir();
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' }));
    await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
    expect(screen.queryByLabelText('Gestora de referência')).toBeNull();
    const nomes = new Set(CARTEIRA.map((m) => `${m.nome}-${m.uf}`));
    const linhas = within(screen.getByRole('table', { name: 'Tarefas em aberto' })).getAllByRole('row').slice(1);
    for (const l of linhas) expect(nomes.has(within(l).getAllByRole('link')[0]!.textContent ?? '')).toBe(true);
  });

  test('G8 e D8: "Como ler esta tela" com as 5 zonas e os cinco registros das ações rápidas', async () => {
    await abrir();
    const comoLer = screen.getByText('Como ler esta tela').closest('details')!;
    expect(comoLer).toHaveTextContent('Resumo da semana:');
    expect(comoLer).toHaveTextContent('Pendências: itens com relógio correndo: as 48 h da ocorrência, os 10 dias da pesquisa');
    expect(comoLer).toHaveTextContent('Ações rápidas: os cinco registros mais comuns a um clique.');
    expect(comoLer).toHaveTextContent('A gestora não começa pelo município, começa pelo prazo.');
  });

  test('4.2: a 360 px, um cartão por tarefa, com os mesmos rótulos e o "Registrar"', async () => {
    await abrir();
    act(() => definirLarguraTela(360));
    expect(screen.queryByRole('table', { name: 'Minhas tarefas de resposta à cor' })).toBeNull();
    const cartoes = within(screen.getByRole('list', { name: 'Minhas tarefas de resposta à cor' })).getAllByRole('listitem');
    expect(cartoes[0]).toHaveTextContent(/Candeias-BA.*Cor● Amarelo.*TarefaContato com o articulador \(10 dias úteis\)Prazo23\/11Situaçãovencida/);
    expect(within(cartoes[0]!).getByRole('button', { name: `Registrar: ${CONTATO}, Candeias-BA` })).toBeInTheDocument();
  });

  test('4.2 e WCAG 1.4.10: a 640 px (zoom de 200% a 1280) ainda é um cartão por tarefa; a tabela só a partir de 768', async () => {
    await abrir();
    act(() => definirLarguraTela(640));
    expect(screen.queryByRole('table', { name: 'Minhas tarefas de resposta à cor' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Minhas tarefas de resposta à cor' })).getAllByRole('listitem')).toHaveLength(
      DELA.length + PRAZOS_DA_ESCUTA.length,
    );
  });
});
