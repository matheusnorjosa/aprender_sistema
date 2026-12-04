/**
 * Tela 7.0 · Início no município: articulação com a SME (i4 p08; checklist T7.0-01 a T7.0-07 e N48 do adendo de 03/12
 * da especificação de fidelidade). A gestora de referência abre pela lista Tarefas (D27) e cria as datas-âncora; o
 * coordenador as confirma (E-4).
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo } from '../dados';
import { coordenadorComMaisMunicipios, iniciosNoMunicipio } from '../registroDoCoordenador';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const NOVO = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.municipio_novo.nome)!;
const COORDENADORA = DADOS.coordenadores.find((c) => c.id === coordenadorComMaisMunicipios(DADOS.municipios))!;
const ROTA = `${R}/coordenador/inicio/${NOVO.id}`;

async function abrir(dados = DADOS): Promise<void> {
  renderTelaSemaforo(ROTA, dados);
  await screen.findByRole('heading', { level: 1, name: 'Início no município: articulação com a SME' });
}

describe('Tela 7.0 · Início no município', () => {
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
    await user.type(sala, '2027-02-08');
    expect(screen.getByRole('region', { name: 'Prévia do plano gerado' })).toHaveTextContent('e do início em sala (08/02)');
    await user.click(within(ficha).getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(await screen.findByText('Reunião de articulação registrada em 07/12. O plano do município foi gerado.')).toBeInTheDocument();
    expect(screen.getByText(/Plano gerado: 28 ações com data/)).toBeInTheDocument();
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
    await user.click(await screen.findByRole('link', { name: `1º contato e início no município · ${NOVO.nome}-${NOVO.uf}` }));
    await screen.findByRole('heading', { level: 1, name: 'Início no município: articulação com a SME' });
    expect(screen.getByText('Gestora de referência', { selector: 'span' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('heading', { level: 2, name: `Novo município na carteira de ${COORDENADORA.nome}: ${NOVO.nome}-${NOVO.uf}` })).toBeInTheDocument();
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
    await user.click(within(passo2).getByRole('button', { name: 'Confirmar a data' }));
    expect(passo2).toHaveTextContent('✓ feito');
    expect(screen.getByText('Reunião de articulação com a SME', { selector: 'span' }).closest('li')).toHaveAttribute('aria-current', 'step');
  });
});
