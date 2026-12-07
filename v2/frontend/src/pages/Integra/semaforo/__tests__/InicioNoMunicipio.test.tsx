/**
 * Tela 7.0 · Início no município: da chegada ao plano (desenho de 07/12/2026, p. 8). A gestora de referência abre pela
 * lista Tarefas (D27), cria as datas-âncora e pode registrar as ações 3 e 4; o coordenador confirma as datas (E-4).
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
const TITULO = 'Início no município: da chegada ao plano';
const NOVO = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.municipio_novo.nome)!;
const NOME = `${NOVO.nome}-${NOVO.uf}`;
const COORDENADORA = DADOS.coordenadores.find((c) => c.id === coordenadorDaDemonstracao(DADOS))!;
const GESTORA = DADOS.pessoas.find((p) => p.id === NOVO.gestora_referencia)!.nome;
const ROTA = `${R}/coordenador/inicio/${NOVO.id}`;
const [INICIO] = iniciosNoMunicipio(DADOS, { municipio: NOVO.id, coordenador: COORDENADORA.id });
const SEM_ALINHAMENTO = { ...DADOS, datas_ancora: DADOS.datas_ancora.filter((d) => d.id !== INICIO!.alinhamento!.id) };

type Usuario = ReturnType<typeof userEvent.setup>;

async function abrir(dados = DADOS): Promise<void> {
  renderTelaSemaforo(ROTA, dados);
  await screen.findByRole('heading', { level: 1, name: TITULO });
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
  await screen.findByRole('heading', { level: 1, name: TITULO });
}

const regiao = (nome: string | RegExp): HTMLElement => screen.getByRole('region', { name: nome });
const acao3 = (): HTMLElement => regiao('Ação 3 · 1º contato com a SME');
const acao4 = (): HTMLElement => regiao('Ação 4 · Reunião de articulação com a SME');
const naAcao3 = (rotulo: string): HTMLElement => within(acao3()).getByLabelText(rotulo);
const naAcao4 = (rotulo: string): HTMLElement => within(acao4()).getByLabelText(rotulo);
const passos = (): HTMLElement[] => within(regiao('Prazos e situação')).getAllByRole('listitem');

/** Preenche e envia a ação 3, com o resultado pedido. */
async function contato(user: Usuario, resultado: 'Reunião de articulação marcada' | 'Ainda sem data' | 'Sem contato'): Promise<void> {
  await user.type(naAcao3('Data do contato *'), '2026-12-07');
  await user.click(within(acao3()).getByRole('radio', { name: resultado }));
  if (resultado !== 'Sem contato') await user.type(naAcao3('Com quem falou na SME *'), 'Secretária de Educação');
  if (resultado === 'Reunião de articulação marcada') {
    await user.type(naAcao3('Data da reunião de articulação'), '2026-12-07');
    await user.selectOptions(naAcao3('Formato'), 'presencial');
  }
  await user.click(within(acao3()).getByRole('button', { name: 'Registrar 1º contato' }));
}

describe('Tela 7.0 · Início no município', { timeout: 20000 }, () => {
  test('o cabeçalho, o aviso de chegada com as ações 1 e 2 e o nome sem link (D5)', async () => {
    await abrir();
    expect(screen.getByText('Tela 7.0 · Coordenador e gestora de referência · Início no município')).toBeInTheDocument();
    expect(screen.getByText('chegou um município novo: o que faço, em que ordem e até quando?')).toBeInTheDocument();
    expect(screen.getByText('Coordenador', { selector: 'span' })).toBeInTheDocument();
    const z1 = regiao(`Novo município na sua carteira: ${NOME}`);
    expect(within(z1).queryByRole('link')).not.toBeInTheDocument();
    expect(z1).toHaveTextContent(`Informado em 02/12/2026 pela Gerência de Relacionamento (Tela 8) · gestor(a) de referência: ${GESTORA} · coleção/projeto: TEMA`);
    expect(z1).toHaveTextContent('Já feito pelo Relacionamento e Comercial:✓ Ação 1 · materiais entregues 23/11✓ Ação 2 · boas-vindas 02/12');
    expect(z1).toHaveTextContent('Atividade inicial · antes de qualquer formação');
  });

  test('a ação 3 aberta, a ação 4 travada com a explicação, os prazos ao lado e a prévia', async () => {
    await abrir();
    expect(regiao('Seus registros de início')).toHaveTextContent('família E · Articulação com a SME · ações 3 e 4 do Plano de Ação');
    expect(acao3()).toHaveTextContent('fazer agora');
    expect(acao3()).toHaveTextContent('Coordenador(a) / gestor(a) de referência · ⏱ até 09/12');
    expect(within(naAcao3('Canal *')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Telefone', 'WhatsApp', 'E-mail', 'Presencial']);
    expect(within(acao3()).getByRole('radio', { name: 'Reunião de articulação marcada' })).toBeChecked();
    expect(acao3()).toHaveTextContent('A data e o formato já seguem preenchidos para a ação 4.');
    expect(acao4()).toHaveTextContent('libera após a ação 3');
    expect(acao4()).toHaveTextContent('⏱ até 11/12 (virtual) ou 18/12 (presencial)');
    expect(acao4()).toHaveTextContent('Libera depois do 1º contato (ação 3) e com a data da reunião de alinhamento, informada em "Prazos e situação"');
    expect(naAcao4('Data *')).toBeDisabled();
    expect(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' })).toBeDisabled();
    expect(passos().map((p) => p.textContent)).toEqual([
      '✓Ações 1 e 2 · Relacionamento e Comercial : feitoconcluídas em 02/12',
      'Ação 3 · 1º contato no prazoaté 09/12 · 5 dias úteis após ser informado',
      '✓Reunião de alinhamento : feito04/12 · data-âncora informada pela gestão',
      'Ação 4 · Reunião de articulação 5 dias úteis após o alinhamento (virtual) ou 10 (presencial)',
      'Plano do município automático, ao registrar a ação 4',
    ]);
    expect(passos()[1]).toHaveAttribute('aria-current', 'step');
    const previa = regiao('Prévia do plano');
    expect(previa).toHaveTextContent('aparece ao registrar a ação 4');
    expect(previa).toHaveTextContent('Ação 5 · 1ª formaçãoaté 05/01');
    expect(previa).toHaveTextContent('Ação 6 · feedback5 dias úteis depois');
    expect(previa).toHaveTextContent('Ação 7 · 2ª formação30 dias úteis após a 1ª');
    expect(previa).toHaveTextContent('As ações 5 a 32 seguem no Painel do ciclo (Tela 7.1).');
    expect(within(regiao('O que acontece ao registrar')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Ação 3: o(a) gestor(a) de referência é avisado(a) e a ação 4 já abre com data e formato.',
      'Ação 4: o plano é gerado e o município entra no Painel do ciclo.',
      'Prazo vencido: a ação aparece como vencida para você e para o(a) gestor(a) de referência.',
    ]);
  });

  test('o que falta no 1º contato fica escrito no campo, e o foco vai ao primeiro (WCAG 3.3.1)', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(within(acao3()).getByRole('button', { name: 'Registrar 1º contato' }));
    expect(naAcao3('Data do contato *')).toHaveAccessibleDescription('Informe a data (dia, mês e ano).');
    expect(naAcao3('Com quem falou na SME *')).toHaveAccessibleDescription('Diga com quem falou na SME.');
    expect(naAcao3('Data da reunião de articulação')).toHaveAccessibleDescription('Informe a data da reunião.');
    await waitFor(() => expect(naAcao3('Data do contato *')).toHaveFocus());
  });

  test('"Reunião marcada" conclui a ação 3 e a 4 abre com a data e o formato; registrada, gera o plano (N48)', async () => {
    const user = userEvent.setup();
    await abrir();
    await contato(user, 'Reunião de articulação marcada');
    const aviso = await screen.findByText(
      `1º contato com a SME registrado em 07/12. A ação 4 já abre com a data e o formato. O(A) gestor(a) de referência, ${GESTORA}, seria avisado(a) agora; no protótipo, nada é enviado.`,
    );
    // WCAG 2.4.3: o formulário some, e o foco vai para o que ele gravou.
    expect(aviso.parentElement).toHaveFocus();
    expect(acao3()).toHaveTextContent('Registrado em 07/12/2026 (Telefone). Reunião de articulação marcada para 07/12 (presencial).');
    expect(naAcao4('Data *')).toBeEnabled();
    expect(naAcao4('Data *')).toHaveValue('2026-12-07');
    expect(naAcao4('Formato *')).toHaveValue('presencial');
    await user.click(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(naAcao4('Início do trabalho em sala *')).toHaveAccessibleDescription('Informe o início do trabalho em sala com o material.');
    await user.type(naAcao4('Início do trabalho em sala *'), '2026-12-14');
    await user.click(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(
      await screen.findByText('Reunião de articulação registrada em 07/12/2026, com o início em sala em 14/12/2026. O plano do município foi gerado.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Plano gerado: 28 ações com data\./)).toBeInTheDocument();
    expect(screen.queryByText('fazer agora')).not.toBeInTheDocument();
    expect(passos().every((p) => p.textContent?.startsWith('✓'))).toBe(true);
  });

  test('"Ainda sem data" conclui a ação 3 e não preenche a 4', async () => {
    const user = userEvent.setup();
    await abrir();
    await contato(user, 'Ainda sem data');
    expect(acao3()).toHaveTextContent('Reunião de articulação ainda sem data.');
    expect(naAcao4('Data *')).toBeEnabled();
    expect(naAcao4('Data *')).toHaveValue('');
  });

  test('"Sem contato" registra a tentativa, e a ação 3 continua aberta', async () => {
    const user = userEvent.setup();
    await abrir();
    await contato(user, 'Sem contato');
    expect(await screen.findByText('Tentativa de contato registrada em 07/12 (sem contato). A ação 3 continua aberta.')).toBeInTheDocument();
    expect(acao3()).toHaveTextContent('Tentativas sem contato: 07/12 (Telefone).');
    expect(naAcao3('Data do contato *')).toHaveValue('');
    expect(acao3()).toHaveTextContent('fazer agora');
    expect(naAcao4('Data *')).toBeDisabled();
  });

  test('D26: "Houve ocorrência?" pede o tipo e a descrição ali mesmo e avisa a gestora de referência', async () => {
    const user = userEvent.setup();
    await abrir();
    await contato(user, 'Reunião de articulação marcada');
    await user.type(naAcao4('Início do trabalho em sala *'), '2027-02-08');
    await user.click(within(acao4()).getByRole('checkbox', { name: 'Houve ocorrência?' }));
    await user.click(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(within(acao4()).getByText('Escolha o tipo da ocorrência.')).toBeInTheDocument();
    await user.click(within(acao4()).getByRole('radio', { name: /Leve/ }));
    await user.type(within(acao4()).getByLabelText('Descrição'), 'A Secretaria pediu outra data para a formação.');
    await user.click(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(
      await screen.findByText(new RegExp(`Ocorrência registrada \\(leve\\), com a origem "ficha do coordenador"\\. A gestora de referência, ${GESTORA}, foi avisada\\.`)),
    ).toBeInTheDocument();
  });

  test('a gestora de referência abre pela lista Tarefas, cria o alinhamento e registra a ação 3', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/gestora?gestora=${NOVO.gestora_referencia}`, SEM_ALINHAMENTO);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    await user.click(within(menu).getByRole('link', { name: 'Tarefas' }));
    await user.click(await screen.findByRole('link', { name: `Registrar: 1º contato com a SME (5 dias úteis), ${NOME}` }));
    await screen.findByRole('heading', { level: 1, name: TITULO });
    expect(screen.getByText('Gestora de referência', { selector: 'span' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'true');
    expect(regiao(`Novo município na carteira de ${COORDENADORA.nome}: ${NOME}`)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Data do alinhamento'), '2026-12-04');
    await user.click(screen.getByRole('button', { name: 'Informar a data' }));
    expect(screen.getByText('Aguarda a confirmação do coordenador.')).toBeInTheDocument();
    await contato(user, 'Ainda sem data');
    expect(await screen.findByText('1º contato com a SME registrado em 07/12.')).toBeInTheDocument();
    // Com a ação 3 e a data do alinhamento, a 4 libera (a regra de `gerarPlano`).
    expect(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' })).toBeEnabled();
  });

  test('sem a data do alinhamento, a ação 4 continua travada depois do 1º contato', async () => {
    const user = userEvent.setup();
    await abrir(SEM_ALINHAMENTO);
    await contato(user, 'Reunião de articulação marcada');
    expect(acao4()).toHaveTextContent('aguarda o alinhamento');
    expect(within(acao4()).getByRole('button', { name: 'Registrar e gerar o plano' })).toBeDisabled();
  });

  test('E-4: o coordenador confirma a data que a gestora criou, dentro dos prazos', async () => {
    const user = userEvent.setup();
    const aConfirmar = { ...DADOS, datas_ancora: DADOS.datas_ancora.map((d) => (d.municipio === NOVO.id && d.tipo === 'reuniao_alinhamento' ? { ...d, confirmada_em: null } : d)) };
    await abrir(aConfirmar);
    const alinhamento = passos()[2]!;
    expect(alinhamento).not.toHaveTextContent('✓');
    await user.click(within(alinhamento).getByRole('button', { name: 'Confirmar a data' }));
    expect(alinhamento).toHaveTextContent('✓');
    // WCAG 2.4.3: o botão some, e o foco fica no item confirmado.
    await waitFor(() => expect(alinhamento).toHaveFocus());
  });

  test('d3 p4 ("E, V") e F-2: a SPE informa o alinhamento; a SPE e a gestora pedagógica não registram as ações', async () => {
    for (const perfil of ['spe', 'pedagogica'] as const) {
      await abrirDepoisDe(perfil === 'spe' ? `${R}/tarefas` : `${R}/pedagogica`, SEM_ALINHAMENTO);
      expect(screen.queryByLabelText('Data do alinhamento') === null).toBe(perfil === 'pedagogica');
      expect(regiao(`Novo município na carteira de ${COORDENADORA.nome}: ${NOME}`)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar 1º contato' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar e gerar o plano' })).not.toBeInTheDocument();
      expect(
        screen.getByText('As ações 3 e 4 são registradas pelo coordenador ou pela gestora de referência. Aqui você acompanha o caminho e as datas-âncora.'),
      ).toBeInTheDocument();
      cleanup();
    }
  });

  test('o coordenador num município da carteira dele sem início em andamento vê a nota, e não "Novo município"', async () => {
    const antigo = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.previsto_hoje.nome)!;
    expect(iniciosNoMunicipio(DADOS, { municipio: antigo.id, coordenador: COORDENADORA.id }).length).toBeGreaterThan(0);
    renderTelaSemaforo(`${R}/coordenador/inicio/${antigo.id}`, DADOS);
    await screen.findByRole('heading', { level: 1, name: TITULO });
    expect(screen.getByText(/Este município não tem início no município em andamento na sua carteira\./)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Novo município na sua carteira/ })).not.toBeInTheDocument();
  });

  test('a gestora de referência de outra carteira não abre o início deste município', async () => {
    const outra = DADOS.pessoas.find((p) => p.id !== NOVO.gestora_referencia && DADOS.municipios.some((m) => m.gestora_referencia === p.id))!;
    await abrirDepoisDe(`${R}/gestora?gestora=${outra.id}`);
    expect(screen.getByText(/Este município não tem início no município em andamento/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Data do alinhamento')).not.toBeInTheDocument();
  });

  test('o "Como ler esta tela" e o "Por que assim" do desenho', async () => {
    await abrir();
    const comoLer = screen.getByText('Como ler esta tela').closest('details, aside') as HTMLElement;
    expect(within(comoLer).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '1Qual município: o aviso de chegada, quem informou, quem acompanha e as ações 1 e 2 já feitas na Tela 8.',
      '2Seus registros: as duas ações do coordenador, uma abaixo da outra. A ação 3 fica aberta; a ação 4 libera depois dela, já com a data e o formato combinados.',
      '3Prazos e situação: a linha do tempo do início, do que já foi feito até o plano, com o prazo de cada etapa.',
      '4Prévia do plano: as primeiras datas que o sistema vai calcular a partir do alinhamento e do início em sala.',
      '5O que acontece: quem é avisado e o que abre a cada registro.',
    ]);
    expect(comoLer).toHaveTextContent(
      'Uma tela só, do aviso de chegada ao plano gerado. O coordenador não troca de página nem digita duas vezes: o que registra no 1º contato já preenche a reunião de articulação, e os prazos ficam sempre à vista. A articulação não conta no Indicador 3, mas fixa as datas de que todo o plano depende.',
    );
  });
});
