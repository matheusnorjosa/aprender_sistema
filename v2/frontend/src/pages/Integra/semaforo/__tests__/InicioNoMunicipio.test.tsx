/**
 * Tela 7.0 · Início no município: articulação com a SME (i4 p08; checklist T7.0-01 a T7.0-07 e N48 do adendo de 03/12
 * da especificação de fidelidade). A gestora de referência abre pela lista Tarefas (D27) e cria as datas-âncora; o
 * coordenador as confirma (E-4).
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, test } from 'vitest';

import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo, type DadosSemaforo } from '../dados';
import { coordenadorDaDemonstracao } from '../cicloDoCoordenador';
import { iniciosNoMunicipio } from '../registroDoCoordenador';
import SemaforoRoutes from '../SemaforoRoutes';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const NOVO = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.municipio_novo.nome)!;
const COORDENADORA = DADOS.coordenadores.find((c) => c.id === coordenadorDaDemonstracao(DADOS))!;
const ROTA = `${R}/coordenador/inicio/${NOVO.id}`;

async function abrir(dados = DADOS): Promise<void> {
  renderTelaSemaforo(ROTA, dados);
  await screen.findByRole('heading', { level: 1, name: 'Início no município: articulação com a SME' });
}

/** Entra pela `rota` (o perfil dela) e vai à Tela 7.0 por um link de fora da tela, como quem digita o endereço. */
async function abrirDepoisDe(rota: string, dados: DadosSemaforo = DADOS): Promise<void> {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <Link to={ROTA}>ir para a 7.0</Link>
      <Routes>
        <Route path="/integra/semaforo/*" element={<SemaforoRoutes dados={dados} />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findAllByRole('heading', { level: 1 });
  await userEvent.click(screen.getByRole('link', { name: 'ir para a 7.0' }));
  await screen.findByRole('heading', { level: 1, name: 'Início no município: articulação com a SME' });
}

describe('Tela 7.0 · Início no município', { timeout: 20000 }, () => {
  test('T7.0-01: linha de cima, pergunta e a barra do coordenador; o nome do município não é link (D5)', async () => {
    await abrir();
    expect(screen.getByText('Tela 7.0 · Coordenador e gestora de referência · Início no município')).toBeInTheDocument();
    expect(screen.getByText('o que faço primeiro quando recebo um município novo?')).toBeInTheDocument();
    expect(screen.getByText('Coordenador', { selector: 'span' })).toBeInTheDocument();
    const z1 = screen.getByRole('heading', { level: 2, name: `Novo município na sua carteira: ${NOVO.nome}-${NOVO.uf}` });
    expect(within(z1).queryByRole('link')).not.toBeInTheDocument();
  });

  test('T7.0-02: informado pelos gestores de relacionamento e comercial, gestora, projeto e o selo da atividade inicial', async () => {
    await abrir();
    const gestora = DADOS.pessoas.find((p) => p.id === NOVO.gestora_referencia)!.nome;
    expect(screen.getByText(`Você foi informado em 23/11/2026 pelos gestores de relacionamento e comercial · gestora de referência: ${gestora} · coleção/projeto: TEMA`)).toBeInTheDocument();
    expect(screen.getByText('Atividade inicial · antes de qualquer formação')).toBeInTheDocument();
  });

  test('T7.0-03: os 4 passos, com prazo e situação; a articulação é o "fazer agora"', async () => {
    await abrir();
    const passos = within(screen.getByRole('region', { name: /Caminho de início no município/ })).getAllByRole('listitem').filter((li) => li.textContent?.startsWith('Passo'));
    expect(passos.map((p) => p.querySelectorAll('span.font-bold')[1]?.textContent)).toEqual([
      '1º contato com a SME',
      'Reunião de alinhamento',
      'Reunião de articulação com a SME',
      'Plano do município gerado',
    ]);
    expect(passos[0]).toHaveTextContent('Prazo: até 30/11 (5 dias úteis após ser informado pelos gestores de relacionamento e comercial)');
    expect(passos[0]).toHaveTextContent('✓ feito');
    expect(passos[1]).toHaveTextContent('Data-âncora informada pela gestão');
    expect(passos[1]).toHaveTextContent('Prazo: 04/12');
    expect(passos[2]).toHaveTextContent('Prazo: até 11/12 (virtual) ou 18/12 (presencial)');
    expect(passos[2]).toHaveAttribute('aria-current', 'step');
    expect(passos[2]).toHaveTextContent('fazer agora');
    expect(passos[3]).toHaveTextContent('Prazo: automático, ao registrar o passo 3');
    expect(passos[3]).toHaveTextContent('a seguir');
  });

  test('T7.0-04 a 06: a ficha E, a prévia do plano e "Por que vem primeiro"', async () => {
    await abrir();
    const ficha = screen.getByRole('region', { name: 'Ficha E · Reunião de articulação com a SME' });
    expect(within(ficha).getByLabelText('Tipo *')).toHaveDisplayValue('Reunião de articulação');
    expect(within(ficha).getByLabelText('Formato *')).toHaveDisplayValue('Virtual · prazo 5 dias úteis');
    expect(within(ficha).getByLabelText('Quem participou pela SME')).toBeInTheDocument();
    expect(within(ficha).getByLabelText('Registro (uma linha)')).toBeInTheDocument();
    expect(within(ficha).getByLabelText('Início do trabalho em sala com o material *')).toBeInTheDocument();
    expect(within(ficha).getByRole('checkbox', { name: 'Houve ocorrência?' })).toBeInTheDocument();
    const previa = screen.getByRole('region', { name: 'Prévia do plano gerado' });
    expect(previa).toHaveTextContent('Datas calculadas a partir do alinhamento (04/12) e do início em sala (a informar)');
    expect(previa).toHaveTextContent('1ª formação · presencial ou híbridaaté 05/01');
    expect(previa).toHaveTextContent('Feedback · 5 dias úteis depoisautomático');
    expect(previa).toHaveTextContent('2ª formação · remota30 dias úteis após a 1ª');
    expect(previa).toHaveTextContent('A 1ª avaliação e o 1º acompanhamento são contados a partir do início do trabalho em sala.');
    expect(screen.getByRole('region', { name: 'Por que vem primeiro' })).toHaveTextContent(
      'A articulação não conta no Indicador 3, mas é ela que fixa as datas de que todo o plano depende. Sem ela, o painel do ciclo não tem previsto.',
    );
  });

  test('N48: sem o início em sala, o erro fica escrito no campo; com ele, "Registrar e gerar o plano" fecha os 4 passos', async () => {
    const user = userEvent.setup();
    await abrir();
    const ficha = screen.getByRole('region', { name: 'Ficha E · Reunião de articulação com a SME' });
    await user.click(within(ficha).getByRole('button', { name: 'Registrar e gerar o plano' }));
    const sala = within(ficha).getByLabelText('Início do trabalho em sala com o material *');
    expect(sala).toHaveAttribute('aria-invalid', 'true');
    expect(sala).toHaveAccessibleDescription('Informe o início do trabalho em sala com o material.');
    // WCAG 3.3.1: já no 1º envio, o foco vai ao campo com erro.
    await waitFor(() => expect(sala).toHaveFocus());
    // O início em sala depois de agosto: o 2º semestre vai para o ano seguinte, e o plano tem as 28 ações (5 a 32).
    await user.type(sala, '2026-12-14');
    expect(screen.getByRole('region', { name: 'Prévia do plano gerado' })).toHaveTextContent('e do início em sala (14/12)');
    await user.click(within(ficha).getByRole('button', { name: 'Registrar e gerar o plano' }));
    const feito = await screen.findByText('Reunião de articulação registrada em 07/12/2026, com o início em sala em 14/12/2026. O plano do município foi gerado.');
    // WCAG 2.4.3: a ficha some, e o foco vai para o que ela gravou. A frase aparece uma vez só.
    expect(feito.parentElement).toHaveFocus();
    expect(screen.getAllByText(/Reunião de articulação registrada em/)).toHaveLength(1);
    expect(screen.getByText(/Plano gerado: 28 ações com data\./)).toBeInTheDocument();
    expect(screen.getAllByText('✓', { exact: false }).length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText('fazer agora')).not.toBeInTheDocument();
  });

  test('D26: "Houve ocorrência?" pede o tipo e a descrição ali mesmo e avisa a gestora de referência', async () => {
    const user = userEvent.setup();
    await abrir();
    const ficha = screen.getByRole('region', { name: 'Ficha E · Reunião de articulação com a SME' });
    await user.type(within(ficha).getByLabelText('Início do trabalho em sala com o material *'), '2027-02-08');
    await user.click(within(ficha).getByRole('checkbox', { name: 'Houve ocorrência?' }));
    await user.click(within(ficha).getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(within(ficha).getByText('Escolha o tipo da ocorrência.')).toBeInTheDocument();
    await user.click(within(ficha).getByRole('radio', { name: /Leve/ }));
    await user.type(within(ficha).getByLabelText('Descrição'), 'A Secretaria pediu outra data para a formação.');
    await user.click(within(ficha).getByRole('button', { name: 'Registrar e gerar o plano' }));
    const gestora = DADOS.pessoas.find((p) => p.id === NOVO.gestora_referencia)!.nome;
    expect(await screen.findByText(`Ocorrência registrada (leve), com a origem "ficha do coordenador". A gestora de referência, ${gestora}, foi avisada.`)).toBeInTheDocument();
  });

  test('E-4: a gestora de referência abre pela lista Tarefas, com a barra dela, cria o alinhamento e o coordenador confirma', async () => {
    const user = userEvent.setup();
    const [inicio] = iniciosNoMunicipio(DADOS, { municipio: NOVO.id, coordenador: COORDENADORA.id });
    const semAlinhamento = { ...DADOS, datas_ancora: DADOS.datas_ancora.filter((d) => d.id !== inicio!.alinhamento!.id) };
    renderTelaSemaforo(`${R}/gestora?gestora=${NOVO.gestora_referencia}`, semAlinhamento);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    await user.click(within(menu).getByRole('link', { name: 'Tarefas' }));
    await user.click(await screen.findByRole('link', { name: `Início no município · ${NOVO.nome}-${NOVO.uf}` }));
    await screen.findByRole('heading', { level: 1, name: 'Início no município: articulação com a SME' });
    expect(screen.getByText('Gestora de referência', { selector: 'span' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('heading', { level: 2, name: `Novo município na carteira de ${COORDENADORA.nome}: ${NOVO.nome}-${NOVO.uf}` })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^${COORDENADORA.nome} foi informado\\(a\\) em 23/11/2026`))).toBeInTheDocument();
    // A reunião de articulação é do coordenador: a gestora não tem a ficha dela.
    expect(screen.queryByRole('button', { name: 'Registrar e gerar o plano' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Data do alinhamento'), '2026-12-04');
    await user.click(screen.getByRole('button', { name: 'Informar a data' }));
    expect(screen.getByText('Aguarda a confirmação do coordenador.')).toBeInTheDocument();
  });

  test('E-4: o coordenador confirma a data que a gestora criou; antes disso, o passo 2 é o "fazer agora"', async () => {
    const user = userEvent.setup();
    const aConfirmar = { ...DADOS, datas_ancora: DADOS.datas_ancora.map((d) => (d.municipio === NOVO.id && d.tipo === 'reuniao_alinhamento' ? { ...d, confirmada_em: null } : d)) };
    await abrir(aConfirmar);
    const passo2 = screen.getByText('Reunião de alinhamento').closest('li')!;
    expect(passo2).toHaveTextContent('fazer agora');
    // Sem o alinhamento confirmado, a reunião de articulação ainda não abre.
    expect(screen.queryByRole('button', { name: 'Registrar e gerar o plano' })).not.toBeInTheDocument();
    expect(screen.getByText('A reunião de articulação abre depois que a data do alinhamento (passo 2) estiver confirmada.')).toBeInTheDocument();
    await user.click(within(passo2).getByRole('button', { name: 'Confirmar a data' }));
    expect(passo2).toHaveTextContent('✓ feito');
    // WCAG 2.4.3: o botão some, e o foco fica no passo confirmado.
    await waitFor(() => expect(passo2).toHaveFocus());
    expect(screen.getByRole('button', { name: 'Registrar e gerar o plano' })).toBeInTheDocument();
    expect(screen.getByText('Reunião de articulação com a SME', { selector: 'span' }).closest('li')).toHaveAttribute('aria-current', 'step');
  });

  test('d3 p4 ("E, V"): a SPE (com a gestora operacional) informa a data do alinhamento; a gestora pedagógica não', async () => {
    const user = userEvent.setup();
    const [inicio] = iniciosNoMunicipio(DADOS, { municipio: NOVO.id, coordenador: COORDENADORA.id });
    const semAlinhamento = { ...DADOS, datas_ancora: DADOS.datas_ancora.filter((d) => d.id !== inicio!.alinhamento!.id) };
    await abrirDepoisDe(`${R}/pedagogica`, semAlinhamento);
    expect(screen.queryByLabelText('Data do alinhamento')).not.toBeInTheDocument();
    cleanup();
    await abrirDepoisDe(`${R}/tarefas`, semAlinhamento);
    await user.type(screen.getByLabelText('Data do alinhamento'), '2026-12-04');
    await user.click(screen.getByRole('button', { name: 'Informar a data' }));
    expect(screen.getByText('Aguarda a confirmação do coordenador.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar a data' })).not.toBeInTheDocument();
  });

  test('F-2 e T7.0-02: a SPE e a gestora pedagógica só consultam: sem a ficha, sem "Confirmar a data" e sem "sua carteira"', async () => {
    for (const perfil of ['spe', 'pedagogica'] as const) {
      const rota = perfil === 'spe' ? `${R}/tarefas` : `${R}/pedagogica`;
      await abrirDepoisDe(rota);
      expect(screen.getByRole('heading', { level: 2, name: `Novo município na carteira de ${COORDENADORA.nome}: ${NOVO.nome}-${NOVO.uf}` })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar e gerar o plano' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar o 1º contato' })).not.toBeInTheDocument();
      expect(screen.queryByText(/^Você foi informado/)).not.toBeInTheDocument();
      expect(screen.getByText('A reunião de articulação com a SME é registrada pelo coordenador. Aqui você acompanha o caminho e as datas-âncora.')).toBeInTheDocument();
      cleanup();
    }
  });

  test('o coordenador num município da carteira dele sem início em andamento vê a nota, e não "Novo município"', async () => {
    const antigo = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.previsto_hoje.nome)!;
    expect(iniciosNoMunicipio(DADOS, { municipio: antigo.id, coordenador: COORDENADORA.id }).length).toBeGreaterThan(0);
    renderTelaSemaforo(`${R}/coordenador/inicio/${antigo.id}`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Início no município: articulação com a SME' });
    expect(screen.getByText(/Este município não tem início no município em andamento na sua carteira\./)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Novo município na sua carteira/ })).not.toBeInTheDocument();
  });

  test('a gestora de referência de outra carteira não abre o início deste município', async () => {
    const outra = DADOS.pessoas.find((p) => p.id !== NOVO.gestora_referencia && DADOS.municipios.some((m) => m.gestora_referencia === p.id))!;
    await abrirDepoisDe(`${R}/gestora?gestora=${outra.id}`);
    expect(screen.getByText(/Este município não tem início no município em andamento/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Data do alinhamento')).not.toBeInTheDocument();
  });
});
