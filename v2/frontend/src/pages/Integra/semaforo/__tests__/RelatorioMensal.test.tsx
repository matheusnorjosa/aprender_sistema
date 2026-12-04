/**
 * Semáforo — Relatório mensal e formulários (ocorrência, reunião de escuta com o momento reservado) e a
 * observação de formação, que nasce no sistema (decisão 94 revista em 02/12, Tela 6). O que é registrado entra no estado da sessão e muda a cor
 * sugerida na hora. DADOS SIMULADOS.
 */
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { QUEM_VE } from '../../quemVe';
import { VISUAL_SEMAFORO } from '../../visual';
import RelatorioMensal from '../RelatorioMensal';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { avaliarMunicipio, doSistema, gerarDadosSemaforo, periodoDoCiclo } from '../dados';
import { coordenadoresDaPedagogica, datasDasObservacoes, observacoesIniciais } from '../pedagogica';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();

/** Verde em vigor e sugerido, com coordenador e sem ocorrência no trimestre. */
const VERDE = (() => {
  const m = DADOS.municipios.find((x) => {
    const s = avaliarMunicipio(DADOS, x.id);
    const atual = s.ciclos.at(-1)?.resultado;
    return x.coordenador !== null && s.cor_vigente === 'verde' && atual?.cor === 'verde' && atual.limpo;
  });
  if (!m) throw new Error('sem município verde');
  return m;
})();
const NOME = `${VERDE.nome}-${VERDE.uf}`;
const COORDENADOR = DADOS.coordenadores.find((c) => c.id === VERDE.coordenador)!.nome;
const SEM_COORDENADOR = DADOS.municipios.find((m) => m.coordenador === null)!;

function renderizar(): void {
  render(
    <MemoryRouter>
      <SemaforoDemoProvider>
        <RelatorioMensal />
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
}

const secao = (nome: string): HTMLElement => screen.getByRole('region', { name: nome });

async function escolher(user: UserEvent, id: number): Promise<void> {
  await user.selectOptions(await screen.findByLabelText('Município'), String(id));
}

/** Rodada 3: a hora do registro começa vazia (nada de 09:00 inventado); quem registra informa. */
async function informarHora(user: UserEvent, form: HTMLElement, hora = '10:00', rotulo = 'Hora'): Promise<void> {
  const campo = within(form).getByLabelText(rotulo);
  await user.clear(campo);
  await user.type(campo, hora);
}

/** Escolhe o perfil no "Ver como" e abre a porta dele, no mesmo estado da sessão. */
async function verComo(user: UserEvent, perfil: string): Promise<void> {
  await user.selectOptions(screen.getByLabelText('Ver como'), perfil);
  await user.click(screen.getByRole('button', { name: 'Abrir' }));
}

/** V2 p. 4: nada da cor do município na tela (a lista, a cor sugerida e a em vigor, o "antes → agora", o alerta). */
function semCor(): void {
  expect(within(screen.getByLabelText('Município')).queryAllByRole('option', { name: /em vigor/ })).toHaveLength(0);
  expect(screen.queryAllByText(/Cor sugerida|Cor em vigor|Antes:|Seria enviado|Alerta:/)).toHaveLength(0);
  expect(screen.queryAllByText(/^(Verde|Amarelo|Vermelho)$/)).toHaveLength(0);
}

/** Os municípios em que o coordenador tem algum projeto. */
const municipiosDe = (coordenador: number) => DADOS.municipios.filter((m) => m.projetos.some((p) => p.coordenador === coordenador));

/** O coordenador que a porta do coordenador mostra como texto ("Coordenador: Fulano"). */
function coordenadorDaPorta(): { id: number; nome: string } {
  const nome = (screen.getByText(/^Coordenador: /).textContent ?? '').replace('Coordenador: ', '');
  const coordenador = DADOS.coordenadores.find((c) => c.nome === nome);
  if (!coordenador) throw new Error(`coordenador "${nome}" fora dos dados`);
  return coordenador;
}

/** Decisão 81: o número vem preenchido do sistema; o coordenador apaga e escreve outro. */
async function trocarNumero(user: UserEvent, form: HTMLElement, rotulo: string, valor: string): Promise<void> {
  const campo = within(form).getByLabelText(rotulo);
  await user.clear(campo);
  await user.type(campo, valor);
}

describe('Semáforo — Relatório mensal e formulários', { timeout: 20000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('título, quem vê na versão real, o aviso do momento reservado e o link para a ficha', async () => {
    const user = userEvent.setup();
    renderizar();
    expect(await screen.findByRole('heading', { level: 2, name: 'Relatório mensal e formulários' })).toBeInTheDocument();
    expect(screen.getByText(QUEM_VE['relatorio-mensal'].aviso)).toBeInTheDocument();
    // Decisão 78: o momento reservado é lido só pela gestora de referência principal, pela Líder do NFP e pela SPE.
    const reservado = screen.getByText(/o momento reservado é confidencial/);
    expect(reservado).toHaveTextContent(
      /só a gestora de referência principal do município, a Líder do NFP e a SPE leem o que for registrado aqui; ninguém mais/,
    );
    await escolher(user, VERDE.id);
    const coordenador = DADOS.coordenadores.find((c) => c.id === VERDE.coordenador)!.nome;
    // Decisão 46: o coordenador é do projeto.
    expect(screen.getByRole('list', { name: `Projetos de ${NOME}` })).toHaveTextContent(`${VERDE.projetos[0]!.nome}: coordenador ${coordenador}`);
    expect(screen.getByRole('link', { name: `Abrir a ficha de ${NOME}` })).toHaveAttribute(
      'href',
      `/integra/semaforo/municipio/${VERDE.id}`,
    );
  });

  test('a abertura diz o que vai para a ficha e o que apaga a demonstração', async () => {
    renderizar();
    const abertura = await screen.findByText(/Os formulários que alimentam o Semáforo/);
    expect(abertura).toHaveTextContent(/a cor sugerida do município é recalculada, e o registro aparece na ficha do município/);
    // A decisão 94 caiu (plano de 02/12, pergunta 3): a observação nasce no sistema, e a tela não fala mais da DFF.
    expect(abertura).not.toHaveTextContent(/DFF/);
    expect(abertura).toHaveTextContent(/Sair do Semáforo ou recarregar a página apaga tudo/);
    // Decisão 48: a reunião de escuta é marcada antes, então é a única data que pode passar de hoje.
    expect(abertura).toHaveTextContent(/até hoje; só a reunião de escuta pode ser marcada para depois de hoje/);
  });

  test('cada formulário diz para qual município vai registrar, ou leva ao campo do município', async () => {
    const user = userEvent.setup();
    renderizar();
    // São 4 formulários; as devolutivas recebidas só são lidas.
    const formularios = ['Relatório mensal do coordenador', 'Nova ocorrência', 'Marcar a reunião de escuta', 'Ata da reunião de escuta'];
    await screen.findByRole('region', { name: formularios[0] });
    for (const nome of formularios) {
      expect(within(secao(nome)).getByRole('link', { name: 'Escolha o município no topo da página' })).toHaveAttribute(
        'href',
        '#relatorio-municipio',
      );
    }
    await user.click(within(secao('Ata da reunião de escuta')).getByRole('link', { name: 'Escolha o município no topo da página' }));
    expect(screen.getByLabelText('Município')).toHaveFocus();

    await escolher(user, VERDE.id);
    for (const nome of formularios) {
      expect(within(secao(nome)).getByText(`Para: ${NOME}`)).toBeInTheDocument();
      expect(within(secao(nome)).queryByRole('link', { name: /Escolha o município/ })).not.toBeInTheDocument();
    }
  });

  test('V3 p. 8 (Z4): as devolutivas recebidas só são lidas, sem falar da DFF (a decisão 94 caiu)', async () => {
    renderizar();
    const devolutivas = await screen.findByRole('region', { name: 'Devolutivas recebidas' });
    expect(devolutivas).not.toHaveTextContent(/DFF/);
    expect(devolutivas).not.toHaveTextContent(/Para validar no dia 7/);
  });

  test('decisões 38 e 50: a nota da ocorrência diz que a reclamação muda a cor em vigor na hora e pede a resposta', async () => {
    renderizar();
    const nota = within(await screen.findByRole('region', { name: 'Nova ocorrência' })).getByText(/Uma reclamação deixa/);
    // A decisão 22 caiu (plano de 02/12, pergunta 3): o Relacionamento registra com login, e não por link.
    expect(nota).not.toHaveTextContent(/por link|sem conta/);
    expect(nota).toHaveTextContent(/Uma reclamação deixa o município vermelho na hora: a cor em vigor muda e as tarefas do vermelho começam/);
    expect(nota).toHaveTextContent(/o Comitê confirma ou desfaz depois/);
    expect(nota).toHaveTextContent(/meta de 48 h corridas/);
    // Depois que o Comitê desfaz o vermelho, o mesmo motivo não muda a cor de novo.
    expect(nota).toHaveTextContent(/salvo se o Comitê já desfez o vermelho por esse mesmo motivo/);
    expect(nota).not.toHaveTextContent(/a cor em vigor muda quando o Comitê publicar/);
  });

  test('as datas da ocorrência e da reunião ficam no ciclo atual (o ciclo publicado não muda)', async () => {
    renderizar();
    const campo = within(await screen.findByRole('region', { name: 'Nova ocorrência' })).getByLabelText('Data');
    expect(campo).toHaveAttribute('min', '2026-11-01');
    expect(campo).toHaveAttribute('max', '2026-12-07');
    // Decisão 48: a reunião é marcada antes; a data pode ser depois de hoje.
    const marcar = within(screen.getByRole('region', { name: 'Marcar a reunião de escuta' })).getByLabelText('Data da reunião');
    expect(marcar).toHaveAttribute('min', '2026-11-01');
    expect(marcar).not.toHaveAttribute('max');
  });

  test('ocorrência com data de um ciclo já publicado: recusa com o motivo', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    const data = within(form).getByLabelText('Data');
    await user.clear(data);
    await user.type(data, '2026-09-03');
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('A data precisa ser do ciclo atual: de 01/11/2026 até hoje (07/12/2026).');
  });

  test('as devolutivas recebidas não têm formulário aqui (nem data, nem texto, nem botão)', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const observacao = secao('Devolutivas recebidas');
    expect(within(observacao).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(observacao).queryByLabelText('Data')).not.toBeInTheDocument();
    expect(within(observacao).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar observação' })).not.toBeInTheDocument();
  });

  test('relatório mensal com formações que não aconteceram: o cronograma cai e a cor muda na hora', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    // Decisões 81 e 82: as formações vêm do sistema (o coordenador muda e justifica); as visitas, só leitura.
    await trocarNumero(user, form, 'Formações previstas', '6');
    await trocarNumero(user, form, 'Formações realizadas', '0');
    await user.type(within(form).getByLabelText(/^Justificativa/), 'A Secretaria suspendeu as formações do mês.');
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));

    const resultado = within(form).getByRole('status');
    expect(resultado).toHaveTextContent(`Relatório de 12/2026 registrado para ${NOME}, coordenador ${COORDENADOR}.`);
    expect(resultado).toHaveTextContent(/Antes: Verde → Agora: (Amarelo|Vermelho)/);
    expect(resultado).toHaveTextContent(/Cronograma cumprido/);
  });

  test('decisão 57: o mês já entregue avisa que mandar de novo corrige, e que a versão anterior fica guardada', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-11');
    expect(within(form).getByText(/^Já entregue para 11\/2026 por este coordenador/)).toHaveTextContent(
      'Mandar de novo corrige o relatório: vale o novo, e o anterior fica guardado.',
    );
  });

  test('relatório de município sem coordenador: explica o motivo', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, SEM_COORDENADOR.id);
    const form = secao('Relatório mensal do coordenador');
    // Sem coordenador, o sistema não traz números (decisão 81); as visitas não são digitadas (decisão 82).
    for (const rotulo of ['Formações previstas', 'Formações realizadas']) {
      expect(within(form).getByLabelText(rotulo)).toHaveValue(null);
    }
    // WCAG 3.3.1: a causa aparece já no primeiro envio, sem precisar digitar os números antes.
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    // B1: o relatório é do coordenador no município; Itaquiraí-MS ainda não tem coordenador.
    expect(within(form).getByLabelText('Coordenador')).toHaveValue('');
    expect(within(form).getByRole('alert')).toHaveTextContent('Este município ainda não tem coordenador.');
  });

  test('B1, WCAG 3.3.1: com dois coordenadores e nenhum escolhido, o erro diz que falta escolher o coordenador', async () => {
    const user = userEvent.setup();
    const VARIOS = DADOS.municipios.find((m) => new Set(m.projetos.map((p) => p.coordenador)).size > 1 && m.projetos.every((p) => p.coordenador !== null))!;
    renderizar();
    await escolher(user, VARIOS.id);
    const form = secao('Relatório mensal do coordenador');
    // As visitas não falam de um coordenador que ninguém escolheu.
    expect(within(form).getByText(/^Visitas, da Logística/)).toHaveTextContent('só leitura: escolha o coordenador.');
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Escolha um coordenador do município.');
  });

  test('V3 p. 8 e p. 10 (Z6): a porta do coordenador mostra só o relatório e as devolutivas; nunca o momento reservado', async () => {
    renderTelaSemaforo('/integra/semaforo/coordenador');
    expect(await screen.findByRole('region', { name: 'Relatório de dezembro' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Devolutivas recebidas' })).toBeInTheDocument();
    for (const nome of ['Nova ocorrência', 'Marcar a reunião de escuta', 'Ata da reunião de escuta']) {
      expect(screen.queryByRole('region', { name: nome })).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/Momento reservado/)).not.toBeInTheDocument();
    expect(screen.queryByText(/queixa no momento reservado/i)).not.toBeInTheDocument();
    // A planilha traz os relatórios de todos os coordenadores: o coordenador vê só o dele (V2 p. 4).
    expect(screen.queryByRole('button', { name: /Baixar planilha/ })).not.toBeInTheDocument();
  });

  test('V3 p. 8 (Z1): a porta do coordenador abre com "Meus relatórios mensais" e o prazo, sem os textos que negavam o desenho', async () => {
    renderTelaSemaforo('/integra/semaforo/coordenador');
    const titulo = await screen.findByRole('heading', { level: 2, name: 'Meus relatórios mensais' });
    // Revisão do B1: o título da zona no tamanho do h2 do CartaoZona (18 px), abaixo do h1; o prazo em cinza ao lado.
    expect(titulo).toHaveStyle({ fontSize: '18px' });
    const prazo = screen.getByText('prazo: 5º dia útil do mês seguinte');
    expect(prazo.parentElement).toContainElement(titulo);
    expect(prazo).toHaveStyle({ color: VISUAL_SEMAFORO.tons.neutro.texto });
    // O aviso não promete o resultado juntado nesta tela: ele fica em Resultados dos meus municípios (Marco 3).
    expect(screen.getByRole('note')).toHaveTextContent(
      'Na versão real, o coordenador vê só os próprios relatórios e, em Resultados dos meus municípios, o resultado juntado, sem saber quem respondeu e sem o momento reservado.',
    );
    expect(document.body).not.toHaveTextContent(/fora da Integra|por link, sem conta|cor sugerida|ficha do município/);
    // WCAG 1.3.1: os cartões ficam abaixo do título da seção, um nível abaixo dele. V3 p. 8 (T7-03): "Relatório de
    // novembro", com o mês por extenso (a demonstração abre em dezembro).
    for (const nome of ['Relatório de dezembro', 'Devolutivas recebidas', 'Registrado nesta sessão']) {
      // WCAG 1.3.1 visto: o h3 nunca sai maior que o h2 da porta (V3 p. 8: os cartões têm o tamanho do título da zona).
      const h3 = screen.getByRole('heading', { level: 3, name: nome });
      expect(parseFloat(h3.style.fontSize)).toBeLessThanOrEqual(parseFloat(titulo.style.fontSize));
    }
  });

  test('V3 p. 8 (Z2) e V2 p. 4: na porta do coordenador, ele não escolhe quem é e só vê os municípios dele', async () => {
    renderTelaSemaforo('/integra/semaforo/coordenador');
    await screen.findByLabelText('Município');
    const eu = coordenadorDaPorta();
    // O coordenador da demonstração é o que tem mais municípios.
    expect(municipiosDe(eu.id).length).toBe(Math.max(...DADOS.coordenadores.map((c) => municipiosDe(c.id).length)));
    const opcoes = within(screen.getByLabelText('Município')).getAllByRole('option');
    expect(opcoes).toHaveLength(municipiosDe(eu.id).length + 1);
    expect(opcoes.slice(1).map((o) => Number(o.getAttribute('value'))).sort((a, b) => a - b)).toEqual(
      municipiosDe(eu.id).map((m) => m.id).sort((a, b) => a - b),
    );
    expect(screen.queryByLabelText('Coordenador')).not.toBeInTheDocument();
  });

  test('a porta da reunião de escuta (Tela 9): "Reunião de escuta", com marcar a reunião e a ata abaixo dele', async () => {
    renderTelaSemaforo('/integra/semaforo/escuta/nova');
    expect(await screen.findByRole('heading', { level: 2, name: 'Reunião de escuta' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Relatório mensal e formulários' })).not.toBeInTheDocument();
    for (const nome of ['Marcar a reunião de escuta', 'Ata da reunião de escuta']) {
      expect(screen.getByRole('heading', { level: 3, name: nome })).toBeInTheDocument();
    }
    for (const nome of ['Relatório mensal do coordenador', 'Nova ocorrência', 'Devolutivas recebidas']) {
      expect(screen.queryByRole('region', { name: nome })).not.toBeInTheDocument();
    }
    // A abertura fala só dos formulários desta porta.
    expect(screen.getByText(/^O que você registrar entra na demonstração/)).not.toHaveTextContent(/relatório|ocorrência|DFF/);
    expect(document.body).not.toHaveTextContent(/por link, sem conta|fora da Integra/);
  });

  test('V3 p. 10 (Z6) e V2 p. 4: a queixa do momento reservado não chega ao coordenador nem ao Relacionamento pela lista da sessão', async () => {
    const user = userEvent.setup();
    const sobral = DADOS.municipios.find((m) => m.nome === 'Sobral')!;
    renderTelaSemaforo('/integra/semaforo/escuta/nova');
    await escolher(user, sobral.id);
    const form = secao('Ata da reunião de escuta');
    const reuniao = within(form).getByLabelText('Reunião');
    await user.selectOptions(reuniao, within(reuniao).getByRole('option', { name: /^27\/11\/2026/ }));
    await user.type(within(form).getByLabelText('O que ficou combinado'), 'Agenda combinada.');
    const reservado = within(form).getByRole('group', { name: 'Momento reservado' });
    await user.selectOptions(within(reservado).getByLabelText(/Queixa no momento reservado/), 'reclamacao');
    await informarHora(user, reservado, '15:20', 'Hora deste registro');
    await user.click(within(form).getByRole('button', { name: 'Registrar a ata' }));
    expect(screen.getByRole('list', { name: 'Registrado nesta sessão' })).toHaveTextContent(/com queixa no momento reservado/);

    await verComo(user, 'Coordenador pedagógico');
    // Cada porta começa do zero: o município escolhido na outra porta não vem junto.
    expect(await screen.findByLabelText('Município')).toHaveValue('');
    expect(screen.queryByText(/queixa no momento reservado/i)).not.toBeInTheDocument();
    expect(screen.getByText('Nada registrado ainda.')).toBeInTheDocument();
  });

  // O Relacionamento registra na Tela 8, que também não mostra a cor (`Ocorrencias.test.tsx`, N42 e Z4).
  test('V2 p. 4: o coordenador não vê a cor do município, nem antes nem depois de registrar', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo('/integra/semaforo/coordenador');
    await screen.findByLabelText('Município');
    const eu = coordenadorDaPorta();
    const meu = municipiosDe(eu.id)[0]!;
    await escolher(user, meu.id);
    semCor();
    const relatorio = secao('Relatório de dezembro');
    await user.type(within(relatorio).getByLabelText(/^Justificativa/), 'Conferido com a Secretaria.');
    await user.click(within(relatorio).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(relatorio).getByRole('status')).toHaveTextContent(`Relatório de 12/2026 registrado para ${meu.nome}-${meu.uf}, coordenador ${eu.nome}.`);
    semCor();
  });

  test('V3 p. 8 (T7-05): o cronograma do mês fica na faixa do botão principal, em número inteiro, e é anunciado ao mudar', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo('/integra/semaforo/coordenador');
    await screen.findByLabelText('Município');
    const form = secao('Relatório de dezembro');
    // WCAG 4.1.3: a região viva já está na tela, vazia; a que nasce junto com o texto não é anunciada. Com aria-atomic,
    // a frase inteira é lida a cada mudança, e não só o número que mudou.
    const regiao = form.querySelector('#relatorio-cronograma');
    expect(regiao).toHaveAttribute('aria-live', 'polite');
    expect(regiao).toHaveAttribute('aria-atomic', 'true');
    expect(regiao).toBeEmptyDOMElement();

    const eu = coordenadorDaPorta();
    const meu = municipiosDe(eu.id)[0]!;
    await escolher(user, meu.id);
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    await trocarNumero(user, form, 'Formações previstas', '4');
    await trocarNumero(user, form, 'Formações realizadas', '3');
    const sistema = doSistema(DADOS, meu.id, eu.id, '2026-12');
    const previstas = 4 + (sistema?.visitas_previstas ?? 0);
    const realizadas = 3 + (sistema?.visitas_realizadas ?? 0);
    const cronograma = within(form).getByText(/^Cronograma do mês:/);
    // A linha não dá cor: vai sem as 2 casas da decisão 30, como no desenho ("5 de 6 = 83%").
    expect(cronograma).toHaveTextContent(new RegExp(`^Cronograma do mês: ${realizadas} de ${previstas} = \\d+%$`));
    expect(cronograma).toHaveTextContent(`= ${Math.round((realizadas / previstas) * 100)}%`);
    expect(regiao).toContainElement(cronograma);
    expect(regiao).toHaveTextContent(/calculado automaticamente$/);
    const botao = within(form).getByRole('button', { name: 'Registrar relatório' });
    expect(botao).toHaveClass('ant-btn-primary');
    expect(regiao!.parentElement).toContainElement(botao);
    expect(botao.closest('form')).toContainElement(regiao as HTMLElement);
    expect(within(form).queryByText(/^Cronograma do município/)).not.toBeInTheDocument();
    expect(within(form).queryByRole('list', { name: /por coordenador/ })).not.toBeInTheDocument();
  });

  test('ocorrência leve pelo Relacionamento: verde vira amarelo', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'leve');
    await informarHora(user, form);
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    const resultado = within(form).getByRole('status');
    expect(resultado).toHaveTextContent('Antes: Verde → Agora: Amarelo');
    expect(resultado).toHaveTextContent(/Seria enviado no sistema e por e-mail institucional para: .+ \(gestora de referência\), .+ \(coordenador\), SPE/);
  });

  test('decisão 46: o aviso de piora para amarelo vai para os coordenadores de todos os projetos do município', async () => {
    const user = userEvent.setup();
    const DOIS = DADOS.municipios.find((x) => {
      const s = avaliarMunicipio(DADOS, x.id);
      const atual = s.ciclos.at(-1)?.resultado;
      const coordenadores = new Set(x.projetos.flatMap((p) => (p.coordenador === null ? [] : [p.coordenador])));
      return coordenadores.size > 1 && s.cor_vigente === 'verde' && atual?.cor === 'verde' && atual.limpo;
    })!;
    const nomes = [...new Set(DOIS.projetos.map((p) => p.coordenador))].map((id) => DADOS.coordenadores.find((c) => c.id === id)!.nome);
    renderizar();
    await escolher(user, DOIS.id);
    const form = secao('Nova ocorrência');
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'leve');
    await informarHora(user, form);
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    const resultado = within(form).getByRole('status');
    expect(resultado).toHaveTextContent('Antes: Verde → Agora: Amarelo');
    expect(resultado).toHaveTextContent(`${nomes.map((n) => `${n} (coordenador)`).join(', ')}, SPE`);
  });

  test('decisões 38 e 39: o retorno só diz "com este registro" quando foi este registro que mudou a cor em vigor', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'reclamacao');
    await informarHora(user, form);
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(form).getByRole('status')).toHaveTextContent(
      'Cor em vigor: Vermelho. Mudou na hora com este registro: as tarefas do vermelho começaram em 07/12/2026.',
    );
    // Um registro leve depois: o vermelho na hora já valia, e o retorno não diz que foi este registro.
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'leve');
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    const segundo = within(form).getByRole('status');
    expect(segundo).toHaveTextContent(
      'Cor em vigor: Vermelho, na hora desde 07/12/2026: as tarefas do vermelho começaram nessa data. O Comitê confirma ou desfaz depois.',
    );
    expect(segundo).not.toHaveTextContent('com este registro');
  });

  test('decisões 38 e 42: depois que o Comitê desfez o vermelho, o retorno do registro diz que o mesmo alerta não muda a cor de novo', async () => {
    const user = userEvent.setup();
    const naHora = { municipio: VERDE.id, ciclo: '2026.6', cor_sugerida: 'vermelho' as const, justificativa: null };
    const DESFEITO = {
      ...DADOS,
      ocorrencias: [
        ...DADOS.ocorrencias,
        {
          id: 9001,
          municipio: VERDE.id,
          data: '2026-12-01',
          registrada_em: '2026-12-01T09:00:00-03:00',
          respondida_em: null,
          origem: 'fluxo_unico' as const,
          tipo: 'reclamacao' as const,
        },
      ],
      decisoes: [
        ...DADOS.decisoes,
        { ...naHora, cor_publicada: 'vermelho' as const, publicada_em: '2026-12-01', origem: 'vermelho_automatico' as const },
        {
          ...naHora,
          cor_publicada: 'amarelo' as const,
          justificativa: 'A reclamação foi resolvida.',
          publicada_em: '2026-12-02',
          origem: 'comite_extraordinario' as const,
        },
      ],
    };
    render(
      <MemoryRouter>
        <SemaforoDemoProvider dados={DESFEITO}>
          <RelatorioMensal />
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'leve');
    await informarHora(user, form);
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    const resultado = within(form).getByRole('status');
    expect(resultado).toHaveTextContent('Antes: Vermelho → Agora: Vermelho');
    expect(resultado).toHaveTextContent(
      'Cor em vigor: Amarelo. O Comitê desfez o vermelho em 02/12/2026: o mesmo alerta não muda a cor em vigor de novo; só um alerta novo (outro indicador, ou um que piore) muda.',
    );
    expect(resultado).not.toHaveTextContent('Só o vermelho muda a cor em vigor na hora');
  });

  test('rodada 5: trocar o município limpa o retorno do registro anterior (o erro já resolvido e o "antes → agora" do outro)', async () => {
    const user = userEvent.setup();
    renderizar();
    const form = await screen.findByRole('region', { name: 'Relatório mensal do coordenador' });
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Escolha um município da lista.');
    await escolher(user, VERDE.id);
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();

    const ocorrencia = secao('Nova ocorrência');
    await informarHora(user, ocorrencia);
    await user.click(within(ocorrencia).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(ocorrencia).getByRole('status')).toHaveTextContent(`Ocorrência registrada para ${NOME}`);
    await escolher(user, SEM_COORDENADOR.id);
    expect(within(ocorrencia).getByRole('status')).toBeEmptyDOMElement();
  });

  test('rodada 5: o retorno de um registro não ganha a piora causada por outro registro depois (fica só o último)', async () => {
    const user = userEvent.setup();
    const maringa = DADOS.municipios.find((m) => m.nome === 'Maringá' && m.uf === 'PR')!;
    renderizar();
    await escolher(user, maringa.id);
    const relatorio = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(relatorio).getByLabelText('Coordenador'), String(maringa.projetos[0]!.coordenador));
    await user.selectOptions(within(relatorio).getByLabelText('Mês'), '2026-12');
    // Decisão 81: o coordenador confere os números que vieram do sistema e manda sem mudar.
    await user.click(within(relatorio).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(relatorio).getByRole('status')).toHaveTextContent('Relatório de 12/2026 registrado para Maringá-PR');

    // A segunda ocorrência leve no ano dá vermelho na hora (decisão 38): o alerta é do registro da ocorrência.
    const ocorrencia = secao('Nova ocorrência');
    await informarHora(user, ocorrencia);
    await user.click(within(ocorrencia).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(ocorrencia).getByRole('status')).toHaveTextContent('Alerta: Maringá-PR passou para vermelho');
    expect(within(relatorio).getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getAllByText(/passou para vermelho/)).toHaveLength(1);
  });

  test('rodada 5: a periodicidade da reunião marcada vem da cor em vigor, como nos dados simulados', async () => {
    const user = userEvent.setup();
    const horizonte = DADOS.municipios.find((m) => m.nome === 'Horizonte' && m.uf === 'CE')!;
    renderizar();
    const marcar = await screen.findByRole('region', { name: 'Marcar a reunião de escuta' });
    expect(within(marcar).queryByRole('combobox', { name: 'Periodicidade' })).not.toBeInTheDocument();
    await escolher(user, VERDE.id);
    expect(within(marcar).getByText(/^Periodicidade:/)).toHaveTextContent('Periodicidade: semestral, pela cor em vigor (Verde).');
    await escolher(user, horizonte.id);
    expect(within(marcar).getByText(/^Periodicidade:/)).toHaveTextContent('Periodicidade: trimestral, pela cor em vigor (Vermelho).');
    // Horizonte-CE já tem a reunião de 04/12: hoje fica a menos de 30 dias dela.
    await user.click(within(marcar).getByRole('button', { name: 'Marcar a reunião' }));
    expect(within(marcar).getByRole('alert')).toHaveTextContent('Já há uma reunião de escuta em 04/12/2026, a menos de 30 dias desta data.');
  });

  test('decisão 48: a reunião é marcada antes; a ata só depois do dia da reunião', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const marcar = secao('Marcar a reunião de escuta');
    const data = within(marcar).getByLabelText('Data da reunião');
    await user.clear(data);
    await user.type(data, '2026-12-15');
    await user.click(within(marcar).getByRole('button', { name: 'Marcar a reunião' }));
    expect(within(marcar).getByRole('status')).toHaveTextContent(`Reunião de escuta marcada para 15/12/2026 (${NOME}). A ata vai até 5 dias úteis depois.`);

    const ata = secao('Ata da reunião de escuta');
    const reuniao = within(ata).getByLabelText('Reunião');
    await user.selectOptions(reuniao, within(reuniao).getByRole('option', { name: '15/12/2026 · agendada' }));
    await user.type(within(ata).getByLabelText('O que ficou combinado'), 'Agenda combinada.');
    await user.click(within(ata).getByRole('button', { name: 'Registrar a ata' }));
    expect(within(ata).getByRole('alert')).toHaveTextContent('A ata só pode ser registrada no dia da reunião ou depois (15/12/2026).');
  });

  test('decisão 48: a reunião sem ata passado o prazo aparece como ata atrasada', async () => {
    const user = userEvent.setup();
    const sobral = DADOS.municipios.find((m) => m.nome === 'Sobral')!;
    renderizar();
    await escolher(user, sobral.id);
    const reuniao = within(secao('Ata da reunião de escuta')).getByLabelText('Reunião');
    expect(within(reuniao).getByRole('option', { name: '27/11/2026 · ata atrasada (o prazo era 04/12/2026)' })).toBeInTheDocument();
  });

  test('decisões 48 e 50 (rodada 3): a queixa do momento reservado conta o tempo de resposta do registro da ata, não da reunião às 09:00', async () => {
    const user = userEvent.setup();
    const sobral = DADOS.municipios.find((m) => m.nome === 'Sobral')!;
    renderizar();
    await escolher(user, sobral.id);
    const form = secao('Ata da reunião de escuta');
    const reuniao = within(form).getByLabelText('Reunião');
    await user.selectOptions(reuniao, within(reuniao).getByRole('option', { name: /^27\/11\/2026/ }));
    await user.type(within(form).getByLabelText('O que ficou combinado'), 'Agenda combinada.');
    const reservado = within(form).getByRole('group', { name: 'Momento reservado' });
    // Sem queixa, a hora não aparece; com queixa, ela é pedida e começa vazia.
    expect(within(reservado).queryByLabelText('Hora deste registro')).not.toBeInTheDocument();
    await user.selectOptions(within(reservado).getByLabelText(/Queixa no momento reservado/), 'leve');
    expect(within(reservado).getByLabelText('Hora deste registro')).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'Registrar a ata' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Informe a hora deste registro (horas e minutos).');
    // A ata não entrou sem a hora da queixa: a reunião continua entre as que estão sem ata.
    expect(within(reuniao).getByRole('option', { name: /^27\/11\/2026/ })).toBeInTheDocument();

    await informarHora(user, reservado, '15:20', 'Hora deste registro');
    await user.click(within(form).getByRole('button', { name: 'Registrar a ata' }));
    expect(within(form).getByRole('status')).toHaveTextContent('Ata da reunião de 27/11/2026 registrada para Sobral-CE');
    // A queixa chega hoje, às 15:20: é daí que conta o tempo de resposta.
    const pendentes = within(secao('Nova ocorrência')).getByRole('list', { name: 'Ocorrências sem resposta de Sobral-CE' });
    expect(pendentes).toHaveTextContent('07/12/2026 às 15:20 · Leve');
    expect(pendentes).not.toHaveTextContent('27/11/2026 às 09:00');
  });

  test('ata com reclamação no momento reservado: vermelho imediato, e o alerta leva só a cor, sem o que foi dito (rodada 3)', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    // Marca para hoje e registra a ata no mesmo dia.
    await user.click(within(secao('Marcar a reunião de escuta')).getByRole('button', { name: 'Marcar a reunião' }));
    const form = secao('Ata da reunião de escuta');
    const reuniao = within(form).getByLabelText('Reunião');
    await user.selectOptions(reuniao, within(reuniao).getByRole('option', { name: /^07\/12\/2026/ }));
    await user.type(within(form).getByLabelText('O que ficou combinado'), 'Agenda de 2027 combinada.');
    const reservado = within(form).getByRole('group', { name: 'Momento reservado' });
    await user.selectOptions(within(reservado).getByLabelText(/Queixa no momento reservado/), 'reclamacao');
    await informarHora(user, reservado, '16:10', 'Hora deste registro');
    await user.click(within(form).getByRole('button', { name: 'Registrar a ata' }));

    const resultado = within(form).getByRole('status');
    expect(resultado).toHaveTextContent(`Ata da reunião de 07/12/2026 registrada para ${NOME}`);
    expect(resultado).toHaveTextContent('Antes: Verde → Agora: Vermelho');
    // Rodada 3: a Gestão Operacional nunca esteve entre os destinatários; o que fica de fora é o conteúdo da queixa.
    expect(resultado).not.toHaveTextContent(/Gestão Operacional não recebe este alerta/);
    // Decisão 78: só a gestora de referência principal, a Líder do NFP e a SPE leem a queixa.
    expect(resultado).toHaveTextContent(
      'O alerta diz só a cor: o que foi dito no momento reservado não vai junto; a queixa só é lida pela gestora de referência principal, pela Líder do NFP e pela SPE.',
    );
    // A reunião e a queixa entram no estado da sessão (a ficha lê de lá); a tela lista o que foi feito.
    expect(screen.getByRole('list', { name: 'Registrado nesta sessão' })).toHaveTextContent(/Ata da reunião de escuta/);
  });

  test('decisão 50 (rodada 3): a hora do registro começa vazia, como a da resposta; sem ela, o registro é recusado', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    expect(within(form).getByLabelText('Hora')).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Informe a hora do registro (horas e minutos).');
    expect(within(form).queryByRole('list', { name: `Ocorrências sem resposta de ${NOME}` })).not.toBeInTheDocument();
  });

  test('decisão 50: a ocorrência guarda a hora e quando foi respondida; a resposta pode vir depois', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    const hora = within(form).getByLabelText('Hora');
    await user.clear(hora);
    await user.type(hora, '08:30');
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(form).getByRole('status')).toHaveTextContent(`Ocorrência registrada para ${NOME}`);

    const pendentes = within(form).getByRole('list', { name: `Ocorrências sem resposta de ${NOME}` });
    const item = within(pendentes).getByRole('listitem');
    expect(item).toHaveTextContent('07/12/2026 às 08:30 · Leve');
    // Rodada 1 de revisão: o nome do campo diz de qual ocorrência é a resposta.
    const horaResposta = within(item).getByLabelText('Hora da resposta à ocorrência de 07/12/2026 às 08:30');
    await user.clear(horaResposta);
    await user.type(horaResposta, '11:00');
    await user.click(within(item).getByRole('button', { name: /Registrar a resposta/ }));
    expect(within(form).getByText('Resposta registrada: em 2 h 30 min, dentro da meta de 48 h.')).toBeInTheDocument();
    expect(within(form).queryByRole('list', { name: `Ocorrências sem resposta de ${NOME}` })).not.toBeInTheDocument();
  });

  test('decisão 50, acessibilidade: o erro da resposta fica na ocorrência, com os campos marcados, e o foco vai para o aviso', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    const hora = within(form).getByLabelText('Hora');
    await user.clear(hora);
    await user.type(hora, '08:30');
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    const pendentes = within(form).getByRole('list', { name: `Ocorrências sem resposta de ${NOME}` });
    const item = within(pendentes).getByRole('listitem');
    const dia = within(item).getByLabelText('Dia da resposta à ocorrência de 07/12/2026 às 08:30');
    const campoHora = within(item).getByLabelText('Hora da resposta à ocorrência de 07/12/2026 às 08:30');
    await user.click(within(item).getByRole('button', { name: /Registrar a resposta/ }));
    // O erro aparece dentro da ocorrência, perto do botão, e os dois campos apontam para ele.
    const erro = within(item).getByRole('alert');
    expect(erro).toHaveTextContent('Informe quando a ocorrência foi respondida (dia e hora).');
    for (const campo of [dia, campoHora]) {
      expect(campo).toHaveAttribute('aria-invalid', 'true');
      expect(campo.getAttribute('aria-describedby') ?? '').toContain(erro.id);
    }
    await user.type(campoHora, '11:00');
    await user.click(within(item).getByRole('button', { name: /Registrar a resposta/ }));
    // A ocorrência respondida sai da lista: o foco não cai no começo da página, vai para o aviso.
    expect(within(form).getByText('Resposta registrada: em 2 h 30 min, dentro da meta de 48 h.')).toHaveFocus();
  });

  test('decisão 50: a ocorrência já respondida entra com a data e a hora da resposta', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    await informarHora(user, form, '09:00');
    await user.click(within(form).getByLabelText('Já foi respondida'));
    const hora = within(form).getByLabelText('Hora da resposta');
    await user.clear(hora);
    await user.type(hora, '17:00');
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(form).getByRole('status')).toHaveTextContent(`Ocorrência registrada para ${NOME}`);
    expect(within(form).queryByRole('list', { name: `Ocorrências sem resposta de ${NOME}` })).not.toBeInTheDocument();
  });

  test('B1: fora das portas, com mais de um coordenador, o relatório é de um deles', async () => {
    const user = userEvent.setup();
    const VARIOS = DADOS.municipios.find((m) => new Set(m.projetos.map((p) => p.coordenador)).size > 1 && m.projetos.every((p) => p.coordenador !== null))!;
    const ids = [...new Set(VARIOS.projetos.map((p) => p.coordenador!))];
    const nomes = ids.map((id) => DADOS.coordenadores.find((c) => c.id === id)!.nome);
    renderizar();
    await escolher(user, VARIOS.id);
    const form = secao('Relatório mensal do coordenador');
    const coordenador = within(form).getByLabelText('Coordenador');
    expect(coordenador).toHaveValue('');
    expect(within(coordenador).getAllByRole('option')).toHaveLength(ids.length + 1);
    await user.selectOptions(coordenador, String(ids[1]));
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    await trocarNumero(user, form, 'Formações previstas', '60');
    await trocarNumero(user, form, 'Formações realizadas', '0');
    await user.type(within(form).getByLabelText(/^Justificativa/), 'Formações suspensas no mês.');
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(form).getByRole('status')).toHaveTextContent(`Relatório de 12/2026 registrado para ${VARIOS.nome}-${VARIOS.uf}, coordenador ${nomes[1]}.`);
    // O total do município fica no indicador Cronograma da Ficha (a soma está provada em dados.test.ts).
    expect(within(form).queryByText(/^Cronograma do município/)).not.toBeInTheDocument();
  });

  test('V3 p. 8 (Z4): devolutivas recebidas, com o título em negrito, o autor e o assunto embaixo; sem a DFF e sem o "ler devolutiva" (N41 sai no adendo de 03/12)', async () => {
    const user = userEvent.setup();
    const feitas = DADOS.tarefas.filter((t) => t.chave === 'observacao_formacao' && t.concluida_em !== null);
    const municipio = DADOS.municipios.find((m) => feitas.some((t) => t.municipio === m.id))!;
    renderizar();
    await escolher(user, municipio.id);
    const devolutivas = secao('Devolutivas recebidas');
    const itens = within(devolutivas).getAllByRole('listitem');
    expect(itens).toHaveLength(feitas.filter((t) => t.municipio === municipio.id).length);
    expect(within(itens[0]!).getByText(/^Observação de formação · \d\d\/\d\d$/).tagName).toBe('STRONG');
    expect(itens[0]).toHaveTextContent(/Gestora pedagógica · pontos fortes e aspectos a melhorar$/);
    expect(devolutivas).not.toHaveTextContent(/DFF/);
    // O adendo de 03/12 (i4) tira o N41 com a Tela 7 antiga; a devolutiva espera a D21.
    expect(within(devolutivas).queryByRole('link')).not.toBeInTheDocument();
    await escolher(user, VERDE.id);
    expect(within(secao('Devolutivas recebidas')).getByText('Nenhuma devolutiva recebida.')).toBeInTheDocument();
  });

  test('a observação concluída na Tela 6 aparece nas devolutivas recebidas, com a data dela, sem falar da DFF', async () => {
    const user = userEvent.setup();
    const tarefa = DADOS.tarefas.find((t) => t.chave === 'observacao_formacao' && t.concluida_em === null && t.encerramento === null)!;
    const municipio = DADOS.municipios.find((m) => m.id === tarefa.municipio)!;
    const data = tarefa.criada_em < '2026-11-20' ? '2026-11-20' : tarefa.criada_em;
    function Tela6() {
      const { registrarObservacao } = useSemaforoDemo();
      const observacao = {
        coordenador: municipio.projetos[0]!.coordenador!,
        municipio: municipio.id,
        data,
        formacao: 'Leitura compartilhada',
        quem_conduziu: 'coordenador' as const,
        roteiro: [],
        pontos_fortes: '',
        aspectos_a_melhorar: '',
        devolutiva: 'Boa condução.',
        enviar_pdi: true,
      };
      return (
        <button type="button" onClick={() => registrarObservacao(observacao, periodoDoCiclo(DADOS.ciclo_atual).inicio)}>
          Concluir na Tela 6
        </button>
      );
    }
    render(
      <MemoryRouter>
        <SemaforoDemoProvider>
          <Tela6 />
          <RelatorioMensal />
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Concluir na Tela 6' }));
    await escolher(user, municipio.id);
    const devolutivas = secao('Devolutivas recebidas');
    const dia = data.split('-').reverse().join('/').slice(0, 5);
    expect(within(devolutivas).getAllByRole('listitem').some((i) => i.textContent?.startsWith(`Observação de formação · ${dia}`))).toBe(true);
    expect(devolutivas).not.toHaveTextContent(/DFF/);
  });

  test('a observação da amostra semestral (município verde, sem tarefa a concluir) feita na Tela 6 também aparece aqui', async () => {
    const user = userEvent.setup();
    expect(DADOS.tarefas.some((t) => t.municipio === VERDE.id && t.chave === 'observacao_formacao')).toBe(false);
    function Tela6() {
      const { registrarObservacao } = useSemaforoDemo();
      const observacao = {
        coordenador: VERDE.projetos[0]!.coordenador!,
        municipio: VERDE.id,
        data: '2026-12-07',
        formacao: 'Leitura compartilhada',
        quem_conduziu: 'coordenador' as const,
        roteiro: [],
        pontos_fortes: '',
        aspectos_a_melhorar: '',
        devolutiva: 'Boa condução.',
        enviar_pdi: true,
      };
      return (
        <button type="button" onClick={() => registrarObservacao(observacao, '2026-07-01')}>
          Concluir na Tela 6
        </button>
      );
    }
    render(
      <MemoryRouter>
        <SemaforoDemoProvider>
          <Tela6 />
          <RelatorioMensal />
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Concluir na Tela 6' }));
    await escolher(user, VERDE.id);
    const itens = within(secao('Devolutivas recebidas')).getAllByRole('listitem');
    expect(itens.some((i) => i.textContent?.startsWith('Observação de formação · 07/12'))).toBe(true);
  });

  test('a lista do que foi registrado continua depois de ir à ficha e voltar (fica no estado da sessão)', async () => {
    const user = userEvent.setup();
    // A gestora de referência (Registrar): o coordenador e o Relacionamento não abrem a Ficha (D5).
    renderTelaSemaforo('/integra/semaforo/escuta/nova');
    await escolher(user, VERDE.id);
    await user.click(within(secao('Marcar a reunião de escuta')).getByRole('button', { name: 'Marcar a reunião' }));

    await user.click(screen.getByRole('link', { name: `Abrir a ficha de ${NOME}` }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    await user.click(screen.getAllByRole('link', { name: 'Voltar ao registro da reunião de escuta' })[0]!);

    const lista = await screen.findByRole('list', { name: 'Registrado nesta sessão' });
    expect(lista).toHaveTextContent(/Reunião de escuta semestral marcada/);
    // Decisão 94: a observação de formação não é registrada nesta tela.
    expect(lista).not.toHaveTextContent(/Observação de formação/);
  });

  test('decisões 81 e 82: o relatório vem pré-preenchido com as formações do sistema; as visitas vêm da Logística e do FRV, só leitura', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    const sistema = doSistema(DADOS, VERDE.id, VERDE.coordenador!, '2026-12')!;
    expect(within(form).getByLabelText('Formações previstas')).toHaveValue(sistema.formacoes_previstas);
    expect(within(form).getByLabelText('Formações realizadas')).toHaveValue(sistema.formacoes_realizadas);
    expect(within(form).queryByLabelText('Visitas previstas')).not.toBeInTheDocument();
    expect(within(form).queryByLabelText('Visitas realizadas')).not.toBeInTheDocument();
    expect(within(form).getByText(/^Visitas, da Logística e do pedido de viagem \(FRV\), só leitura:/)).toHaveTextContent(
      `${sistema.visitas_realizadas} de ${sistema.visitas_previstas} realizadas`,
    );
    // Mandar sem mudar nada não pede justificativa.
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(form).getByRole('status')).toHaveTextContent(`Relatório de 12/2026 registrado para ${NOME}`);
  });

  test('decisão 81: mudar um número do sistema sem justificativa é recusado; com a justificativa, entra', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    const sistema = doSistema(DADOS, VERDE.id, VERDE.coordenador!, '2026-12')!;
    await trocarNumero(user, form, 'Formações realizadas', String(sistema.formacoes_realizadas - 1));
    const justificativa = within(form).getByLabelText('Justificativa (realizadas abaixo do previsto)');
    expect(justificativa).toHaveAccessibleDescription(
      /Obrigatória quando as realizadas ficam abaixo ou acima do previsto, ou quando você muda um número que veio do sistema\./,
    );
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Você mudou um número que veio do sistema: escreva a justificativa.');
    expect(within(form).getByRole('status')).toBeEmptyDOMElement();

    await user.type(justificativa, 'Uma formação foi adiada pela Secretaria.');
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(form).getByRole('status')).toHaveTextContent(`Relatório de 12/2026 registrado para ${NOME}`);
  });

  test('decisão 81: o relatório corrigido mostra o que foi entregue e a justificativa', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    const sistema = doSistema(DADOS, VERDE.id, VERDE.coordenador!, '2026-12')!;
    const entregue = sistema.formacoes_realizadas - 1;
    const motivo = 'Uma formação foi adiada pela Secretaria.';
    await trocarNumero(user, form, 'Formações realizadas', String(entregue));
    await user.type(within(form).getByLabelText(/^Justificativa/), motivo);
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));

    expect(within(form).getByText(/^Já entregue para 12\/2026 por este coordenador/)).toHaveTextContent(`Justificativa: ${motivo}`);
    // O formulário fica com o que foi entregue: mandar de novo sem mexer não desfaz a correção sem justificativa.
    expect(within(form).getByLabelText('Formações realizadas')).toHaveValue(entregue);
    expect(within(form).getByLabelText(/^Justificativa/)).toHaveValue(motivo);
  });

  test('decisão 77: o relatório vence no 5º dia útil do mês seguinte', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-11');
    expect(within(form).getByText(/^Prazo do relatório de 11\/2026:/)).toHaveTextContent(
      'Prazo do relatório de 11/2026: vence em 07/12/2026 (5º dia útil do mês seguinte).',
    );
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-12');
    expect(within(form).getByText(/^Prazo do relatório de 12\/2026:/)).toHaveTextContent('vence em 07/01/2027');
    expect(form).not.toHaveTextContent(/atrasado/i);
  });

  test('decisão 77: passado o prazo sem o relatório do mês, a tela diz que está atrasado', async () => {
    const user = userEvent.setup();
    const ATRASADO = {
      ...DADOS,
      data_referencia: '2026-12-08',
      relatorios: DADOS.relatorios.filter((r) => !(r.municipio === VERDE.id && r.mes === '2026-11')),
    };
    render(
      <MemoryRouter>
        <SemaforoDemoProvider dados={ATRASADO}>
          <RelatorioMensal />
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    await user.selectOptions(within(form).getByLabelText('Mês'), '2026-11');
    expect(within(form).getByText(/^Prazo do relatório de 11\/2026:/)).toHaveTextContent(
      'Prazo do relatório de 11/2026: vence em 07/12/2026 (5º dia útil do mês seguinte). Atrasado: ainda não foi entregue.',
    );
  });

  test('revisão do B1 (V3 p. 8, Z4): na porta do coordenador, as devolutivas dele aparecem sem escolher o município', async () => {
    renderTelaSemaforo('/integra/semaforo/coordenador');
    await screen.findByLabelText('Município');
    const eu = coordenadorDaPorta();
    const meus = municipiosDe(eu.id);
    // As devolutivas são as observações da Tela 6 (também as da amostra do semestre) e as tarefas concluídas.
    const situacoes = DADOS.municipios.map((m) => avaliarMunicipio(DADOS, m.id));
    const daTela6 = observacoesIniciais(DADOS, coordenadoresDaPedagogica(DADOS, situacoes));
    const feitas = meus
      .flatMap((m) => datasDasObservacoes(DADOS, daTela6, m.id).map((data) => ({ municipio: m.id, data })))
      .sort((a, b) => a.data.localeCompare(b.data));
    expect(feitas.length).toBeGreaterThan(0);
    const itens = within(secao('Devolutivas recebidas')).getAllByRole('listitem');
    expect(itens).toHaveLength(feitas.length);
    // Com várias cidades na lista, a linha cinza diz de qual município é a devolutiva.
    const municipio = meus.find((m) => m.id === feitas[0]!.municipio)!;
    expect(itens[0]).toHaveTextContent(`${municipio.nome}-${municipio.uf} · Gestora pedagógica`);
  });

  test('revisão do B1: fora das portas, sem município, as devolutivas dizem o que fazer em vez de um cartão vazio', async () => {
    renderizar();
    expect(within(await screen.findByRole('region', { name: 'Devolutivas recebidas' })).getByText('Escolha o município para ver as devolutivas dele.')).toBeInTheDocument();
  });

  test('revisão do B1: na porta do coordenador, os projetos do município sem repetir o nome dele em cada um', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo('/integra/semaforo/coordenador');
    await screen.findByLabelText('Município');
    const eu = coordenadorDaPorta();
    const meu = municipiosDe(eu.id)[0]!;
    await escolher(user, meu.id);
    expect(screen.getByText(/^Projetos: /)).toHaveTextContent(`Projetos: ${meu.projetos.map((p) => p.nome).join(', ')}`);
    expect(screen.queryByText(new RegExp(`coordenador ${eu.nome}$`))).not.toBeInTheDocument();
  });

  test('revisão do B1 (V3 p. 8): o mês do relatório vem por extenso; na porta, o título acompanha o mês escolhido', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo('/integra/semaforo/coordenador');
    await screen.findByLabelText('Município');
    const form = secao('Relatório de dezembro');
    const mes = within(form).getByLabelText('Mês');
    expect(within(mes).getAllByRole('option').map((o) => o.textContent)).toEqual(['dezembro de 2026', 'novembro de 2026']);
    await user.selectOptions(mes, '2026-11');
    expect(screen.getByRole('region', { name: 'Relatório de novembro' })).toBeInTheDocument();
  });

  test('revisão do B1 (WCAG 3.3.1): sem município, o campo do município fica marcado e diz o que falta', async () => {
    const user = userEvent.setup();
    renderizar();
    const municipio = await screen.findByLabelText('Município');
    await user.click(within(secao('Relatório mensal do coordenador')).getByRole('button', { name: 'Registrar relatório' }));
    expect(municipio).toHaveAttribute('aria-invalid', 'true');
    expect(municipio).toHaveAccessibleDescription('Escolha o município.');
    await escolher(user, VERDE.id);
    expect(municipio).not.toHaveAttribute('aria-invalid');
  });

  test('revisão do B1 (WCAG 3.3.1): a justificativa e o número recusados ficam marcados, com o erro junto do campo', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Relatório mensal do coordenador');
    const sistema = doSistema(DADOS, VERDE.id, VERDE.coordenador!, '2026-12')!;
    await trocarNumero(user, form, 'Formações realizadas', String(sistema.formacoes_realizadas - 1));
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    const justificativa = within(form).getByLabelText('Justificativa (realizadas abaixo do previsto)');
    expect(justificativa).toHaveAttribute('aria-invalid', 'true');
    expect(justificativa).toHaveAccessibleDescription(/Obrigatória quando .* Você mudou um número que veio do sistema: escreva a justificativa\.$/);
    expect(within(form).getByLabelText('Formações previstas')).not.toHaveAttribute('aria-invalid');

    await user.clear(within(form).getByLabelText('Formações previstas'));
    await user.click(within(form).getByRole('button', { name: 'Registrar relatório' }));
    const previstas = within(form).getByLabelText('Formações previstas');
    expect(previstas).toHaveAttribute('aria-invalid', 'true');
    expect(previstas).toHaveAccessibleDescription('Formações previstas: escreva um número inteiro a partir de 0.');
    expect(within(form).getByLabelText('Formações realizadas')).not.toHaveAttribute('aria-invalid');
    expect(within(form).getByLabelText('Justificativa (realizadas abaixo do previsto)')).not.toHaveAttribute('aria-invalid');
  });

  test('decisão do dono de 03/12: no retorno, "▼ piorou" em vermelho, com a seta fora do que é lido', async () => {
    const user = userEvent.setup();
    renderizar();
    await escolher(user, VERDE.id);
    const form = secao('Nova ocorrência');
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'leve');
    await informarHora(user, form);
    await user.click(within(form).getByRole('button', { name: 'Registrar ocorrência' }));
    const resultado = within(form).getByRole('status');
    expect(resultado).toHaveTextContent('Antes: Verde → Agora: Amarelo (▼ piorou)');
    const piorou = within(resultado).getByText('piorou');
    expect(piorou).toHaveStyle({ color: VISUAL_SEMAFORO.tons.vermelho.texto });
    expect(within(piorou).getByText('▼')).toHaveAttribute('aria-hidden', 'true');
    // A 360 px, o "(" não fica sozinho no fim da linha: os parênteses e a pílula não se separam.
    expect(piorou.closest('.whitespace-nowrap')).toHaveTextContent(/^\(▼ piorou\)$/);
  });
});
