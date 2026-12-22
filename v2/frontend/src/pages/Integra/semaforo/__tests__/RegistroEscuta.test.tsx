/**
 * Tela 9 · Registro da reunião de escuta e do momento reservado (desenho V3, p. 10): os itens T9-01 a T9-09, N43, N44
 * e D12 da especificação de fidelidade de 02/12/2026, com o S9 (o momento reservado no mesmo dia da reunião, à parte
 * da ata) e o "vale o confirmado" do cronograma. DADOS SIMULADOS.
 */
import { MemoryRouter } from 'react-router';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { coordenadoresDoMunicipio } from '../componentes/corEAlerta';
import { cronogramaDoMunicipio, relatadoAteAReuniao } from '../coordenador';
import { avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, valoresDoCiclo } from '../dados';
import { PerfilContext, perfilPorChave, type ChavePerfil } from '../navegacao';
import { duasCasas } from '../regras';
import RegistroEscuta from '../RegistroEscuta';
import { SemaforoDemoProvider, useSemaforoDemo, type ValorSemaforoDemo } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const HOJE = DADOS.data_referencia;
const R = '/integra/semaforo/escuta/nova';

const municipio = (h: { nome: string; uf: string }) => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!;
const HORIZONTE = municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
const SOBRAL = municipio(HISTORIAS_SEMAFORO.em_recuperacao);
/** Teve reunião em 27/11, com a ata em 03/12: uma reunião nova hoje fica a menos de 30 dias dela. */
const CANDEIAS = DADOS.municipios.find((m) => m.nome === 'Candeias' && m.uf === 'BA')!;
/** A reunião marcada para depois de hoje (Jequié-BA, 10/12). */
const FUTURA = DADOS.reunioes.find((r) => r.ata_em === null && r.data > HOJE)!;
const JEQUIE = DADOS.municipios.find((m) => m.id === FUTURA.municipio)!;

/** Verde em vigor e sugerido, com coordenador e sem reunião esperando a ata: a reunião entra nova, com a data de hoje. */
const VERDE = DADOS.municipios.find((m) => {
  const s = avaliarMunicipio(DADOS, m.id);
  const atual = s.ciclos.at(-1)?.resultado;
  return (
    m.coordenador !== null &&
    s.cor_vigente === 'verde' &&
    atual?.cor === 'verde' &&
    atual.limpo &&
    !DADOS.reunioes.some((r) => r.municipio === m.id && (r.ata_em === null || r.data > '2026-11-07'))
  );
})!;
const NOME_VERDE = `${VERDE.nome}-${VERDE.uf}`;

const regiao = (nome: string): HTMLElement => screen.getByRole('region', { name: nome });

async function abrir(id: number): Promise<HTMLElement> {
  const m = DADOS.municipios.find((x) => x.id === id)!;
  renderTelaSemaforo(`${R}?municipio=${id}`, DADOS);
  return screen.findByRole('region', { name: `Reunião de escuta · ${m.nome}-${m.uf}` });
}

async function escrever(user: UserEvent, campo: HTMLElement, texto: string): Promise<void> {
  await user.clear(campo);
  if (texto !== '') await user.type(campo, texto);
}

async function confirmar(user: UserEvent, numeros: readonly [string, string, string, string]): Promise<void> {
  const rotulos = ['Formações previstas', 'Formações realizadas', 'Visitas previstas', 'Visitas realizadas'];
  for (const [i, rotulo] of rotulos.entries()) {
    await escrever(user, screen.getByRole('spinbutton', { name: `${rotulo} Confirmado` }), numeros[i]!);
  }
}

async function adicionarOcorrencia(user: UserEvent, zona: HTMLElement, descricao: string, tipo: 'leve' | 'reclamacao' = 'leve'): Promise<void> {
  await user.click(within(zona).getByRole('button', { name: '+ Adicionar ocorrência' }));
  await user.type(within(zona).getByLabelText('Descrição da ocorrência'), descricao);
  await user.selectOptions(within(zona).getByLabelText('Tipo'), tipo);
  await user.click(within(zona).getByRole('button', { name: 'Adicionar' }));
}

/** A tela com o perfil escolhido e o estado da demonstração à mão (`demo`), para registrar por fora da tela. */
function montar(rota: string, perfil: ChavePerfil = 'gestora_referencia'): { demo: () => ValorSemaforoDemo } {
  let demo: ValorSemaforoDemo | undefined;
  function Espiao(): null {
    demo = useSemaforoDemo();
    return null;
  }
  render(
    <MemoryRouter initialEntries={[rota]}>
      <SemaforoDemoProvider dados={DADOS}>
        <PerfilContext.Provider value={{ perfil: perfilPorChave(perfil), escolher: () => undefined }}>
          <Espiao />
          <RegistroEscuta />
        </PerfilContext.Provider>
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
  return { demo: () => demo! };
}

const opcoesDoMunicipio = (): string[] =>
  within(screen.getByLabelText('Município')).getAllByRole('option').map((o) => o.textContent ?? '');

describe('Tela 9 — Registro da reunião de escuta e do momento reservado', { timeout: 30000 }, () => {
  test('T9-01 e T9-02: a reunião marcada, com a cor, o formato, o prazo da ata e os campos do desenho', async () => {
    const z1 = await abrir(HORIZONTE.id);
    // T9-01: a barra da gestora de referência, com "Registrar" ativo.
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(menu).getByRole('link', { name: 'Registrar' })).toHaveAttribute('aria-current', 'page');
    expect(z1).toHaveTextContent('● Vermelho: escuta trimestral');
    expect(z1).toHaveTextContent('online · 45 min');
    // 04/12 (sexta) + 5 dias úteis = 11/12.
    expect(within(z1).getByText(/^Ata até/)).toHaveTextContent('Ata até 11/12 (5 dias úteis)');
    expect(within(z1).getByText('11/12').tagName).toBe('STRONG');
    // A reunião foi marcada: a data é a dela.
    expect(within(z1).getByLabelText('Data')).toHaveValue('2026-12-04');
    expect(within(z1).getByLabelText('Data')).toHaveAttribute('readonly');
    // A explicação fica só para o leitor de tela: o desenho não a escreve, e o fundo cinza já diz que o campo não muda.
    expect(within(z1).getByLabelText('Data')).toHaveAccessibleDescription('A data desta reunião já está registrada: não muda aqui.');
    expect(within(z1).getByText('A data desta reunião já está registrada: não muda aqui.')).toHaveClass('sr-only');
    // A sigla fica presa ao nome: a 360 px, o título não quebra no hífen ("Horizonte-" / "CE").
    expect(within(z1).getByRole('link', { name: 'Horizonte-CE' }).querySelector('.whitespace-nowrap')).toHaveTextContent('-CE');
    expect(within(z1).getByLabelText('Participantes do município')).toHaveValue('Articulador(a), técnico(a)');
    const coordenadores = coordenadoresDoMunicipio(HORIZONTE, DADOS.coordenadores).map((c) => c.nome).join(', ');
    expect(within(z1).getByLabelText('Coordenador(es) presentes na parte da pauta')).toHaveValue(coordenadores);
    // L5: o nome do município abre a Ficha.
    expect(within(z1).getByRole('link', { name: 'Horizonte-CE' })).toHaveAttribute('href', `/integra/semaforo/municipio/${HORIZONTE.id}`);
    // G8: o "Como ler esta tela" da p10, com as 6 zonas e o "Por que assim".
    const comoLer = screen.getByText('Como ler esta tela').closest('details')!;
    expect(within(comoLer).getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)).toEqual([
      'Que reunião é esta:',
      'Duas partes, duas abas:',
      'Pauta e ata:',
      'Ocorrências:',
      'Confirmar o cronograma:',
      'Momento reservado:',
    ]);
    expect(comoLer).toHaveTextContent('A reunião de escuta é a fonte mais rica do Semáforo');
  });

  test('T9-02: no verde a escuta é semestral; a ata atrasada mostra o selo "vencida"', async () => {
    const z1 = await abrir(VERDE.id);
    expect(z1).toHaveTextContent('● Verde: escuta semestral');
    // Sem reunião marcada, a data começa hoje e pode ser mudada.
    expect(within(z1).getByLabelText('Data')).toHaveValue(HOJE);
    expect(within(z1).getByLabelText('Data')).not.toHaveAttribute('readonly');
    cleanup();

    const sobral = await abrir(SOBRAL.id);
    expect(within(sobral).getByText(/^Ata até/)).toHaveTextContent('Ata até 04/12 (5 dias úteis)');
    expect(sobral).toHaveTextContent('vencida');
  });

  test('sem município no endereço (menu "Registrar"): uma reunião nova de hoje, como na p10, na carteira da gestora', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(R, DADOS);
    // A carteira é a da gestora da ata mais urgente (Sobral-CE, de Francisca Diógenes); o município é o primeiro dela
    // sem reunião esperando a ata e sem reunião nos últimos 30 dias (Alto Santo-CE: a reunião trimestral ainda está por
    // agendar, PR H; os que tiveram a de 27/11 ficam de fora, porque a
    // reunião é uma por vez). A reunião marcada e vencida só abre pelo endereço ("Atas a registrar").
    const z1 = await screen.findByRole('region', { name: 'Reunião de escuta · Alto Santo-CE' });
    expect(within(z1).getByLabelText('Data')).toHaveValue(HOJE);
    expect(within(z1).getByLabelText('Data')).not.toHaveAttribute('readonly');
    expect(within(z1).getByText(/^Ata até/)).toHaveTextContent('Ata até 14/12 (5 dias úteis)');
    expect(z1).not.toHaveTextContent(/vencida|vence hoje/);
    // V2 p. 4: a gestora trabalha na própria carteira (cerca de 15 municípios), não na rede inteira.
    const opcoes = opcoesDoMunicipio();
    expect(opcoes).toHaveLength(DADOS.municipios.filter((m) => m.gestora_referencia === SOBRAL.gestora_referencia).length);
    expect(opcoes).toEqual(expect.arrayContaining(['Alto Santo-CE', 'Horizonte-CE', 'Sobral-CE']));
    expect(opcoes).not.toContain('Acopiara-CE');
    await user.selectOptions(screen.getByLabelText('Município'), String(HORIZONTE.id));
    expect(regiao('Reunião de escuta · Horizonte-CE')).toBeInTheDocument();
  });

  test('?gestora= (o painel da gestora, Tela 3): o seletor e a reunião aberta ficam na carteira dela', async () => {
    const zuleide = JEQUIE.gestora_referencia;
    renderTelaSemaforo(`${R}?gestora=${zuleide}`, DADOS);
    await screen.findByRole('region', { name: 'Reunião de escuta · Acopiara-CE' });
    const opcoes = opcoesDoMunicipio();
    expect(opcoes).toHaveLength(DADOS.municipios.filter((m) => m.gestora_referencia === zuleide).length);
    expect(opcoes).toContain('Jequié-BA');
    expect(opcoes).not.toContain('Sobral-CE');
  });

  test('T9-03 e N43: duas abas, a confidencial com o cadeado e em vermelho; as setas trocam de aba', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const abas = within(screen.getByRole('tablist', { name: 'Partes da reunião' })).getAllByRole('tab');
    expect(abas.map((a) => a.textContent?.trim())).toEqual(['Reunião de escuta', 'Momento reservado · confidencial']);
    expect(abas[1]).toHaveAccessibleName('Momento reservado · confidencial');
    // O cadeado de traço do desenho, na cor do texto, fora do nome lido.
    expect(abas[1]!.querySelector('.anticon-lock')).toHaveAttribute('aria-hidden', 'true');
    expect(abas[1]!.querySelector('[style]')).toHaveStyle({ color: VISUAL_SEMAFORO.tons.vermelho.texto });
    expect(abas[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Reunião de escuta');

    // L9: a aba ativa sublinhada em verde; a do momento reservado, em vermelho, como o texto dela (L4d).
    expect(abas[0]).toHaveStyle({ borderBottomColor: VISUAL_SEMAFORO.destaque });
    await user.click(abas[0]!);
    await user.keyboard('{ArrowRight}');
    expect(abas[1]).toHaveAttribute('aria-selected', 'true');
    expect(abas[1]).toHaveFocus();
    expect(abas[1]).toHaveStyle({ borderBottomColor: VISUAL_SEMAFORO.tons.vermelho.texto });
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Momento reservado · confidencial');
    await user.keyboard('{Home}');
    expect(abas[0]).toHaveAttribute('aria-selected', 'true');
  });

  test('T9-04: "Pauta e ata", com a pauta-padrão', async () => {
    await abrir(HORIZONTE.id);
    const z3 = regiao('Pauta e ata');
    expect(within(z3).getByLabelText('Pauta')).toHaveValue('Cronograma do ciclo · formações · uso das coleções · encaminhamentos');
    expect(within(z3).getByLabelText('Ata')).toHaveValue('');
    expect(within(z3).getByLabelText('Ata')).toHaveAttribute('placeholder', '[registro do que foi conversado]');
    expect(within(z3).getByLabelText('Encaminhamentos')).toHaveValue('');
  });

  test('T9-05 e N44: "+ Adicionar ocorrência" abre a linha nova, leve ou reclamação, com o selo do tipo', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const z4 = regiao('Ocorrências identificadas na reunião');
    expect(z4).toHaveTextContent('Cada ocorrência entra no fluxo único com origem “escuta” e conta no indicador do município.');
    // A lista vazia não escreve nada (o desenho não tem a frase): só o leitor de tela ouve.
    expect(within(z4).getByText('Nenhuma ocorrência até agora.')).toHaveClass('sr-only');
    const mais = within(z4).getByRole('button', { name: '+ Adicionar ocorrência' });
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    // aria-controls só aponta para a linha nova quando ela existe.
    expect(mais).not.toHaveAttribute('aria-controls');
    await user.click(mais);
    expect(mais).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(mais.getAttribute('aria-controls') ?? '')).not.toBeNull();
    // N44: a linha nova entra na própria lista, com o fundo creme, e o foco vai para ela.
    const nova = within(within(z4).getByRole('list', { name: 'Ocorrências da reunião' })).getByRole('listitem');
    expect(nova).toHaveStyle({ background: VISUAL_SEMAFORO.linhaOcorrencia });
    // WCAG 2.5.3: o exemplo visível é o mesmo nome lido.
    expect(within(nova).getByLabelText('Descrição da ocorrência')).toHaveFocus();
    expect(within(nova).getByLabelText('Descrição da ocorrência')).toHaveAttribute('placeholder', 'Descrição da ocorrência');
    // V2 p. 8: o tipo com a ajuda na tela.
    expect(within(nova).getByLabelText('Tipo')).toHaveAccessibleDescription(
      'Leve: dúvida, ajuste de agenda ou pedido de material. Reclamação: qualquer queixa sobre o coordenador ou a aplicação dos projetos.',
    );
    // Esc fecha a linha nova e devolve o foco ao botão.
    await user.keyboard('{Escape}');
    expect(within(z4).queryByLabelText('Descrição da ocorrência')).toBeNull();
    expect(mais).toHaveFocus();
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    await user.click(mais);
    await user.click(within(z4).getByRole('button', { name: 'Adicionar' }));
    expect(within(z4).getByRole('alert')).toHaveTextContent('Escreva a descrição da ocorrência.');
    expect(within(z4).getByLabelText('Descrição da ocorrência')).toHaveAttribute('aria-invalid', 'true');
    await user.type(within(z4).getByLabelText('Descrição da ocorrência'), 'Ajuste de agenda da formação de dezembro');
    await user.click(within(z4).getByRole('button', { name: 'Adicionar' }));
    await adicionarOcorrencia(user, z4, 'O coordenador não veio à formação', 'reclamacao');

    const itens = within(within(z4).getByRole('list', { name: 'Ocorrências da reunião' })).getAllByRole('listitem');
    expect(itens).toHaveLength(2);
    // O leitor de tela ouve a descrição e o tipo separados (", tipo:" só para ele).
    expect(itens[0]).toHaveTextContent(/^Ajuste de agenda da formação de dezembro, tipo: leve/);
    expect(itens[1]).toHaveTextContent(/^O coordenador não veio à formação, tipo: reclamação/);
    expect(within(itens[0]!).getByText(', tipo:')).toHaveClass('sr-only');
    await user.click(within(itens[0]!).getByRole('button', { name: 'Remover: Ajuste de agenda da formação de dezembro' }));
    expect(within(z4).getAllByRole('listitem')).toHaveLength(1);
    expect(mais).toHaveFocus();
  });

  test('"+ Adicionar ocorrência" com a linha nova aberta leva à descrição e não apaga o que foi escrito', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const z4 = regiao('Ocorrências identificadas na reunião');
    const mais = within(z4).getByRole('button', { name: '+ Adicionar ocorrência' });
    await user.click(mais);
    await user.type(within(z4).getByLabelText('Descrição da ocorrência'), 'Escola pediu mais kits');
    await user.click(mais);
    const descricao = within(z4).getByLabelText('Descrição da ocorrência');
    expect(descricao).toHaveValue('Escola pediu mais kits');
    expect(descricao).toHaveFocus();
    expect(mais).toHaveAttribute('aria-expanded', 'true');
  });

  test('T9-06 (i4 p13): "Confirmar o cronograma": registros × confirmado, e o rodapé recalculado com o confirmado', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const z5 = regiao('Confirmar o cronograma');
    expect(z5).toHaveTextContent('Números dos registros do coordenador no ciclo (fichas A e C). Confirme ou corrija com o município.');
    const tabela = within(z5).getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Número', 'Registros', 'Confirmado']);
    // motor1: a coluna "Registros" traz os registros do coordenador até a data da reunião (a marcada, se houver).
    const data = DADOS.reunioes.find((r) => r.municipio === HORIZONTE.id && r.ata_em === null && r.data <= HOJE)?.data ?? HOJE;
    const relatado = relatadoAteAReuniao(DADOS, HORIZONTE.id, DADOS.ciclo_atual, data);
    const esperado = [
      ['Formações previstas', relatado.formacoes_previstas],
      ['Formações realizadas', relatado.formacoes_realizadas],
      ['Visitas previstas', relatado.visitas_previstas],
      ['Visitas realizadas', relatado.visitas_realizadas],
    ] as const;
    const linhas = within(tabela).getAllByRole('row').slice(1);
    expect(linhas.map((l) => [within(l).getByRole('rowheader').textContent, Number(within(l).getAllByRole('cell')[0]!.textContent)])).toEqual(esperado);
    // i4 p13: o rótulo numa coluna estreita, "Formações / previstas" em 2 linhas.
    expect(within(linhas[0]!).getByText('Formações previstas')).toHaveClass('block', 'max-w-[8.5rem]');
    // O confirmado começa igual aos registros.
    for (const [rotulo, valor] of esperado) {
      expect(within(tabela).getByRole('spinbutton', { name: `${rotulo} Confirmado` })).toHaveValue(valor);
    }

    const rodape = within(z5).getByText('Cronograma cumprido').parentElement!;
    await confirmar(user, ['8', '6', '4', '3']);
    expect(rodape).toHaveTextContent('Cronograma cumprido75,00% · amarelo');
    await confirmar(user, ['8', '2', '4', '3']);
    // 5 de 12 = 41,666…%: as 2 casas cortam, sem arredondar (decisão 30, `duasCasas`), como na Ficha e no Comitê.
    expect(rodape).toHaveTextContent('Cronograma cumprido41,66% · vermelho');
    await confirmar(user, ['8', '8', '4', '4']);
    expect(rodape).toHaveTextContent('Cronograma cumprido100,00% · verde');
    await confirmar(user, ['0', '0', '0', '0']);
    expect(rodape).toHaveTextContent('Cronograma cumprido— Sem dado');
  });

  test('Enter num número confirmado não registra a ata (o registro não se desfaz)', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Agenda revista.');
    await user.type(screen.getByRole('spinbutton', { name: 'Visitas realizadas Confirmado' }), '{Enter}');
    expect(screen.getByRole('button', { name: 'Registrar ata' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  test('T9-07 e T9-08 (D12): o cartão do momento reservado fica como aviso nas duas abas, com o texto do desenho', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    for (const aba of ['Reunião de escuta', 'Momento reservado · confidencial']) {
      await user.click(screen.getByRole('tab', { name: aba }));
      const z6 = regiao('Momento reservado');
      expect(z6.querySelector('.anticon-lock')).toHaveAttribute('aria-hidden', 'true');
      expect(z6).toHaveTextContent('15 min ao final, só com o articulador, sem o coordenador. Registro no mesmo dia.');
      expect(within(z6).getByText('sem o coordenador').tagName).toBe('STRONG');
      expect(z6).toHaveTextContent('Visível só para a gestora de referência do município, a SPE, a Gerente Operacional, a Líder do NFP, a Diretoria e os superusuários. Nunca aparece para o coordenador.');
    }
  });

  test('T9-09: "Salvar rascunho" e "Registrar ata"; na aba do momento reservado, "Registrar momento reservado"', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    expect(screen.getByRole('button', { name: 'Salvar rascunho' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar ata' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    expect(screen.getByRole('button', { name: 'Salvar rascunho' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar momento reservado' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar ata' })).toBeNull();
  });

  test('B3 (d3 p20 e p13): o registro que leva o município de verde a amarelo não mostra "Alerta:" (só o vermelho avisa)', async () => {
    const user = userEvent.setup();
    await abrir(VERDE.id);
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'A rede pediu a agenda de 2027.');
    // 9 de 12 = 75%: amarelo.
    await confirmar(user, ['8', '6', '4', '3']);
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    const retorno = screen.getByRole('status');
    expect(retorno).toHaveTextContent('Antes: Verde → Agora: Amarelo (▼ piorou)');
    expect(retorno).not.toHaveTextContent('Alerta:');
    expect(retorno).not.toHaveTextContent('Seria enviado');
  });

  test('Registrar ata: vale o confirmado, e o cronograma corrigido muda a cor do município na hora', async () => {
    const user = userEvent.setup();
    await abrir(VERDE.id);
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'A rede pediu a agenda de 2027.');
    await adicionarOcorrencia(user, regiao('Ocorrências identificadas na reunião'), 'Pedido de material para o 2º ano');
    // 3 de 12 = 25%: vermelho.
    await confirmar(user, ['8', '2', '4', '1']);
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    const retorno = screen.getByRole('status');
    expect(retorno).toHaveTextContent(`Ata da reunião de 07/12/2026 registrada para ${NOME_VERDE}.`);
    expect(retorno).toHaveTextContent('Antes: Verde → Agora: Vermelho (▼ piorou)');
    // Decisão do dono de 03/12: "▼ piorou" em vermelho, com a seta fora do que é lido.
    expect(within(retorno).getByText('piorou')).toHaveStyle({ color: VISUAL_SEMAFORO.tons.vermelho.texto });
    expect(within(retorno).getByText('▼')).toHaveAttribute('aria-hidden', 'true');
    expect(retorno).toHaveTextContent(/Cronograma cumprido/);
    expect(screen.queryByRole('alert')).toBeNull();
    // A reunião registrada fica na tela, só para leitura, com o foco no aviso.
    const feita = screen.getByText(`Ata da reunião de 07/12/2026 registrada em 07/12/2026.`);
    expect(feita).toHaveFocus();
    // A Z1 guarda a data da reunião junto com a do registro.
    expect(regiao(`Reunião de escuta · ${NOME_VERDE}`)).toHaveTextContent('Reunião de 07/12 · ata registrada em 07/12');
    expect(regiao('Pauta e ata')).toHaveTextContent('A rede pediu a agenda de 2027.');
    // As Z4 e Z5 continuam, só para leitura: a ocorrência da reunião e o que o município confirmou.
    const z4 = regiao('Ocorrências identificadas na reunião');
    expect(within(z4).getByRole('listitem')).toHaveTextContent(/^Pedido de material para o 2º ano, tipo: leve$/);
    expect(within(z4).queryByRole('button')).toBeNull();
    const z5 = regiao('Confirmar o cronograma');
    expect(within(z5).queryByRole('spinbutton')).toBeNull();
    const confirmados = within(z5)
      .getAllByRole('row')
      .slice(1)
      .map((l) => within(l).getAllByRole('cell')[1]!.textContent);
    expect(confirmados).toEqual(['8', '2', '4', '1']);
    expect(z5).toHaveTextContent('Números confirmados com o município na reunião.');
    expect(z5).not.toHaveTextContent('Confirme ou corrija');
    expect(within(z5).getByText('Cronograma cumprido').parentElement).toHaveTextContent('Cronograma cumprido25,00% · vermelho');
    expect(screen.queryByRole('button', { name: 'Registrar ata' })).toBeNull();
    // A reunião é uma por vez: não há "Registrar outra reunião".
    expect(screen.queryByRole('button', { name: 'Registrar outra reunião' })).toBeNull();
  });

  test('uma reunião por vez: o município com reunião a menos de 30 dias abre essa reunião, só para leitura, e diz quando entra a próxima', async () => {
    const user = userEvent.setup();
    const feita = DADOS.reunioes.find((r) => r.municipio === CANDEIAS.id && r.data === '2026-11-27')!;
    expect(feita.ata_em).not.toBeNull();
    const z1 = await abrir(CANDEIAS.id);
    // Nada de formulário em branco que o registro recusaria: a reunião de 27/11 fica na tela, com a ata dela.
    expect(within(z1).queryByLabelText('Data')).toBeNull();
    expect(within(z1).getByRole('note')).toHaveTextContent(
      'Última reunião em 27/11. A próxima pode ser registrada a partir de 27/12: a reunião é uma por vez.',
    );
    expect(z1).toHaveTextContent(`Reunião de 27/11 · ata registrada em ${formatarDia(feita.ata_em!).slice(0, 5)}`);
    expect(screen.getByText(`Ata da reunião de 27/11/2026 registrada em ${formatarDia(feita.ata_em!)}.`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar ata' })).toBeNull();
    // motor1 (d3 p10): a reunião dos dados simulados confirmou os números que os registros traziam até ela.
    expect(feita.cronograma).toEqual(relatadoAteAReuniao(DADOS, CANDEIAS.id, DADOS.ciclo_atual, feita.data));
    expect(regiao('Confirmar o cronograma')).toHaveTextContent('Números confirmados com o município na reunião.');
    // O momento reservado dela ainda pode entrar (S9), se ainda não entrou.
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    if (feita.reservado) expect(regiao('Registro do momento reservado')).toHaveTextContent('Registrado em');
    else expect(screen.getByRole('button', { name: 'Registrar momento reservado' })).toBeInTheDocument();
  });

  test('o mesmo pelo filtro "Município": escolher um município com reunião recente não abre um formulário em branco', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(R, DADOS);
    await screen.findByRole('region', { name: 'Reunião de escuta · Alto Santo-CE' });
    await user.selectOptions(screen.getByLabelText('Município'), String(CANDEIAS.id));
    const z1 = await screen.findByRole('region', { name: 'Reunião de escuta · Candeias-BA' });
    expect(within(z1).getByRole('note')).toHaveTextContent('A próxima pode ser registrada a partir de 27/12');
    expect(screen.queryByRole('button', { name: 'Registrar ata' })).toBeNull();
  });

  test('Z5 só para leitura: vale o confirmado, com as previstas depois da reunião pelos registros, como na cor do município', async () => {
    const user = userEvent.setup();
    const { demo } = montar(`${R}?municipio=${HORIZONTE.id}`);
    await screen.findByRole('region', { name: 'Reunião de escuta · Horizonte-CE' });
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Agenda revista.');
    await confirmar(user, ['4', '2', '1', '1']);
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    const reuniao = demo().dados.reunioes.find((r) => r.municipio === HORIZONTE.id && r.ata_em === HOJE)!;
    expect(reuniao.cronograma).toEqual({ formacoes_previstas: 4, formacoes_realizadas: 2, visitas_previstas: 1, visitas_realizadas: 1 });
    // d3 p10: vale o confirmado, sem "Pendente" (desenho da Tela 2); a Z5, a Ficha e a cor leem o mesmo número.
    const i3 = cronogramaDoMunicipio(demo().dados, HORIZONTE.id, DADOS.ciclo_atual, HOJE);
    expect(i3).toMatchObject({ pendente: false, origem: 'confirmado_na_escuta' });
    expect(valoresDoCiclo(demo().dados, HORIZONTE.id, DADOS.ciclo_atual, HOJE).cronograma).toBe(i3.valor);
    const z5 = regiao('Confirmar o cronograma');
    const selo = within(z5).getByText('Cronograma cumprido').parentElement!;
    expect(selo).toHaveTextContent(`Cronograma cumprido${duasCasas(i3.valor!)}%`);
    // A coluna "Registros" continua a que a reunião viu: os registros até a data dela.
    const relatado = relatadoAteAReuniao(DADOS, HORIZONTE.id, DADOS.ciclo_atual, reuniao.data);
    const linhas = within(z5).getAllByRole('row').slice(1);
    expect(linhas.map((l) => Number(within(l).getAllByRole('cell')[0]!.textContent))).toEqual([
      relatado.formacoes_previstas,
      relatado.formacoes_realizadas,
      relatado.visitas_previstas,
      relatado.visitas_realizadas,
    ]);
  });

  test('as quebras de linha da ata e um link longo nas percepções ficam dentro do cartão', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const link = 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    await user.type(screen.getByLabelText('Percepções do articulador (confidencial)'), `Ela mandou as fotos: ${link}`);
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));
    const percepcoes = within(regiao('Registro do momento reservado')).getByText(/Ela mandou as fotos/);
    expect(percepcoes).toHaveClass('break-words', 'whitespace-pre-line');

    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Item 1{Enter}Item 2');
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    const ata = within(regiao('Pauta e ata')).getByText(/^Item 1/);
    expect(ata.tagName).toBe('DD');
    expect(ata).toHaveClass('whitespace-pre-line', 'break-words');
  });

  test('sem município no endereço: o momento reservado antes da ata não tira a tela do município', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(R, DADOS);
    await screen.findByRole('region', { name: 'Reunião de escuta · Alto Santo-CE' });
    // Registrado o momento reservado, Alto Santo-CE passa a ter uma reunião esperando a ata: a tela fica nela.
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    await user.type(screen.getByLabelText('Percepções do articulador (confidencial)'), 'Nada a relatar.');
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));
    expect(regiao('Reunião de escuta · Alto Santo-CE')).toBeInTheDocument();
    expect(screen.getByLabelText('Município')).toHaveValue(screen.getByRole('option', { name: 'Alto Santo-CE' }).getAttribute('value'));
    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    expect(within(regiao('Reunião de escuta · Alto Santo-CE')).getByLabelText('Data')).toHaveAttribute('readonly');
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Conversa sobre a agenda.');
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ata da reunião de 07/12/2026 registrada para Alto Santo-CE.');
    expect(screen.getByText('Ata da reunião de 07/12/2026 registrada em 07/12/2026.')).toHaveFocus();
  });

  test('S9 com a ata antes: o momento reservado entra na mesma reunião, e não numa reunião nova', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Agenda revista.');
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ata da reunião de 04/12/2026 registrada para Horizonte-CE.');

    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    await user.type(screen.getByLabelText('Percepções do articulador (confidencial)'), 'Nada a relatar.');
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Momento reservado da reunião de 04/12/2026 registrado para Horizonte-CE. O registro é no mesmo dia da reunião: este entrou 3 dias depois.',
    );
    expect(regiao('Registro do momento reservado')).toHaveTextContent('Nada a relatar.');
    // A ata e o momento reservado ficaram na mesma reunião, que segue na tela; outra só daqui a 30 dias.
    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    expect(screen.getByText('Ata da reunião de 04/12/2026 registrada em 07/12/2026.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar outra reunião' })).toBeNull();
    // A data da reunião fica na Z1, acima das duas abas: a do momento reservado também a mostra.
    expect(regiao('Reunião de escuta · Horizonte-CE')).toHaveTextContent('Reunião de 04/12 · ata registrada em 07/12');
  });

  test('APG: com o momento reservado registrado, o Tab vai da aba ao painel dela', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const aba = screen.getByRole('tab', { name: 'Momento reservado · confidencial' });
    await user.click(aba);
    await user.type(screen.getByLabelText('Percepções do articulador (confidencial)'), 'Nada a relatar.');
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));
    aba.focus();
    await user.tab();
    expect(screen.getByRole('tabpanel')).toHaveFocus();
  });

  test('reunião marcada para depois de hoje: a tela abre uma reunião já feita e avisa a data da marcada', async () => {
    const z1 = await abrir(JEQUIE.id);
    expect(within(z1).getByRole('note')).toHaveTextContent(
      'Reunião marcada para 10/12/2026: a ata e o momento reservado dela abrem nesse dia. Aqui entra uma reunião já feita.',
    );
    expect(within(z1).getByLabelText('Data')).toHaveValue(HOJE);
    expect(within(z1).getByLabelText('Data')).not.toHaveAttribute('readonly');
  });

  test('Registrar ata sem a ata escrita: recusa com o motivo, e os campos errados ficam marcados', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    const ata = within(regiao('Pauta e ata')).getByLabelText('Ata');
    const previstas = screen.getByRole('spinbutton', { name: 'Formações previstas Confirmado' });
    const visitas = screen.getByRole('spinbutton', { name: 'Visitas previstas Confirmado' });
    expect(ata).not.toHaveAttribute('aria-invalid');
    await user.clear(previstas);
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Escreva a ata: o registro do que foi conversado.');
    // Quem volta ao campo ouve que ele está errado, e o porquê.
    for (const campo of [ata, previstas]) {
      expect(campo).toHaveAttribute('aria-invalid', 'true');
      expect(campo).toHaveAccessibleDescription(/^Falta corrigir:/);
    }
    expect(visitas).not.toHaveAttribute('aria-invalid');
    // Quem enxerga também vê o campo errado: a borda vermelha (6,9:1 no branco, WCAG 1.4.11).
    expect(ata).toHaveClass('aria-[invalid=true]:border-2', 'aria-[invalid=true]:border-[#a52a26]');
  });

  test('o erro da ata sai ao trocar de aba: os campos dele não estão na aba do momento reservado', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    // Clicar na aba que já está aberta não muda nada; a seta troca de aba e tira o erro.
    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Escreva as percepções do articulador.');
    // O campo recusado fica marcado, como o da ata.
    const percepcoes = screen.getByLabelText('Percepções do articulador (confidencial)');
    expect(percepcoes).toHaveAttribute('aria-invalid', 'true');
    expect(percepcoes).toHaveAccessibleDescription(/^Falta corrigir:/);
    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(regiao('Pauta e ata')).getByLabelText('Ata')).not.toHaveAttribute('aria-invalid');
  });

  test('D12 e S9: o momento reservado se escreve na aba dele, à parte da ata; depois a ata entra na mesma reunião', async () => {
    const user = userEvent.setup();
    await abrir(VERDE.id);
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    const registro = regiao('Registro do momento reservado');
    expect(registro).toHaveTextContent('As ocorrências entram no indicador do município sem o texto: o que foi dito fica só aqui.');
    await user.type(within(registro).getByLabelText('Percepções do articulador (confidencial)'), 'Sente falta do coordenador nas escolas.');
    await adicionarOcorrencia(user, registro, 'O coordenador faltou a duas formações', 'reclamacao');
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));

    const retorno = screen.getByRole('status');
    expect(retorno).toHaveTextContent(`Momento reservado da reunião de 07/12/2026 registrado para ${NOME_VERDE}.`);
    expect(retorno).toHaveTextContent('Antes: Verde → Agora: Vermelho (▼ piorou)');
    // S12: o indicador se chama "Ocorrências" (fluxo único, reunião de escuta e momento reservado).
    expect(retorno).toHaveTextContent('Vermelho: Ocorrências em vermelho.');
    // Decisão 78: o alerta leva só a cor.
    expect(retorno).toHaveTextContent('O alerta diz só a cor: o que foi dito no momento reservado não vai junto');
    // A aba mostra o que foi registrado, só para leitura, e a reunião já existe: a data fica a dela.
    const feito = regiao('Registro do momento reservado');
    expect(feito).toHaveTextContent('Registrado em 07/12/2026.');
    // O botão some com o registro: o foco vai para o que foi registrado.
    expect(within(feito).getByText('Registrado em 07/12/2026.')).toHaveFocus();
    expect(feito).toHaveTextContent('Sente falta do coordenador nas escolas.');
    expect(feito).toHaveTextContent('O coordenador faltou a duas formações');
    expect(within(feito).queryByRole('textbox')).toBeNull();
    expect(within(regiao(`Reunião de escuta · ${NOME_VERDE}`)).getByLabelText('Data')).toHaveAttribute('readonly');

    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Agenda de 2027 combinada.');
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      `Ata da reunião de 07/12/2026 registrada para ${NOME_VERDE}.`,
    );
  });

  test('S9: o momento reservado escrito e não registrado não entra com a ata; registrado depois do dia, a tela avisa', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    await user.type(screen.getByLabelText('Percepções do articulador (confidencial)'), 'Nada a relatar.');
    await user.click(screen.getByRole('tab', { name: 'Reunião de escuta' }));
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Agenda revista.');
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Registre antes o momento reservado, na aba "Momento reservado · confidencial": ele não entra com a ata.',
    );

    await user.click(screen.getByRole('tab', { name: 'Momento reservado · confidencial' }));
    await user.click(screen.getByRole('button', { name: 'Registrar momento reservado' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Momento reservado da reunião de 04/12/2026 registrado para Horizonte-CE. O registro é no mesmo dia da reunião: este entrou 3 dias depois.',
    );
  });

  /** A tela com outro perfil: a SPE e a pedagógica chegam aqui pelo "Registrar" das Tarefas (PR H). */
  async function abrirComo(perfil: 'spe' | 'pedagogica' | 'lider'): Promise<HTMLElement[]> {
    montar(`${R}?municipio=${HORIZONTE.id}`, perfil);
    return within(await screen.findByRole('tablist', { name: 'Partes da reunião' })).getAllByRole('tab');
  }

  const BOTOES_DE_REGISTRO = ['Registrar ata', 'Registrar momento reservado', 'Salvar rascunho', '+ Adicionar ocorrência'];

  test('V2 p. 4: a SPE lê as duas partes e não registra nada', async () => {
    const user = userEvent.setup();
    const abas = await abrirComo('spe');
    expect(abas.map((a) => a.textContent?.trim())).toEqual(['Reunião de escuta', 'Momento reservado · confidencial']);
    expect(screen.getByRole('note')).toHaveTextContent(
      'Só a gestora de referência registra a reunião de escuta e o momento reservado (V2 p. 4): aqui você só vê.',
    );
    expect(within(regiao('Pauta e ata')).getByLabelText('Ata')).toBeDisabled();
    for (const nome of BOTOES_DE_REGISTRO) expect(screen.queryByRole('button', { name: nome }), nome).toBeNull();
    await user.click(abas[1]!);
    // d3 p5, coluna "SPE / Oper.": a gestora operacional também lê o momento reservado (decisão do dono de 04/12).
    expect(within(screen.getByRole('tabpanel')).queryByText(/gestora operacional não/)).toBeNull();
    expect(regiao('Registro do momento reservado')).toHaveTextContent('Nenhum momento reservado registrado nesta reunião.');
    expect(screen.queryByLabelText('Percepções do articulador (confidencial)')).toBeNull();
    for (const nome of BOTOES_DE_REGISTRO) expect(screen.queryByRole('button', { name: nome }), nome).toBeNull();
  });

  test('V2 p. 4: a Líder do NFP lê as duas partes, com as percepções registradas, e não registra nada', async () => {
    const user = userEvent.setup();
    const { demo } = montar(`${R}?municipio=${HORIZONTE.id}`, 'lider');
    const abas = within(await screen.findByRole('tablist', { name: 'Partes da reunião' })).getAllByRole('tab');
    expect(abas.map((a) => a.textContent?.trim())).toEqual(['Reunião de escuta', 'Momento reservado · confidencial']);
    for (const nome of BOTOES_DE_REGISTRO) expect(screen.queryByRole('button', { name: nome }), nome).toBeNull();
    // A gestora de referência registrou o momento reservado da reunião de 04/12.
    const reuniao = DADOS.reunioes.find((r) => r.municipio === HORIZONTE.id && r.ata_em === null)!;
    act(() => {
      demo().registrarMomentoReservado({
        municipio: HORIZONTE.id,
        reuniao: reuniao.id,
        data: reuniao.data,
        hora: '10:00',
        percepcoes: 'Sente falta do coordenador nas escolas.',
        ocorrencias: [],
      });
    });
    await user.click(abas[1]!);
    expect(regiao('Registro do momento reservado')).toHaveTextContent('Sente falta do coordenador nas escolas.');
    expect(screen.queryByLabelText('Percepções do articulador (confidencial)')).toBeNull();
    for (const nome of BOTOES_DE_REGISTRO) expect(screen.queryByRole('button', { name: nome }), nome).toBeNull();
  });

  test('V2 p. 4: a gestora pedagógica vê só a parte da ata, sem registrar', async () => {
    const abas = await abrirComo('pedagogica');
    expect(abas.map((a) => a.textContent)).toEqual(['Reunião de escuta']);
    expect(screen.queryByText(/Percepções do articulador/)).toBeNull();
    for (const nome of BOTOES_DE_REGISTRO) expect(screen.queryByRole('button', { name: nome }), nome).toBeNull();
  });

  test('decisão de 04/12 (C2): a gestora A, pelo endereço do município de B, só acompanha: sem o momento reservado e sem registrar', async () => {
    // A gestora da sessão é a padrão (a de Horizonte-CE); Jequié-BA é de outra gestora.
    expect(JEQUIE.gestora_referencia).not.toBe(HORIZONTE.gestora_referencia);
    montar(`${R}?municipio=${JEQUIE.id}&aba=reservado`);
    await screen.findByRole('region', { name: 'Reunião de escuta · Jequié-BA' });
    const abas = within(screen.getByRole('tablist', { name: 'Partes da reunião' })).getAllByRole('tab');
    expect(abas.map((a) => a.textContent?.trim())).toEqual(['Reunião de escuta']);
    const nomeDeB = DADOS.pessoas.find((p) => p.id === JEQUIE.gestora_referencia)!.nome;
    expect(screen.getByText(/Você acompanha este município/, { selector: '[role="note"]' })).toHaveTextContent(
      `Gestora de referência: ${nomeDeB}. Você acompanha este município`,
    );
    expect(within(regiao('Pauta e ata')).getByLabelText('Ata')).toBeDisabled();
    for (const nome of BOTOES_DE_REGISTRO) expect(screen.queryByRole('button', { name: nome }), nome).toBeNull();
    // O seletor fica com a carteira dela, e o município aberto à mostra no topo.
    const opcoes = opcoesDoMunicipio();
    expect(opcoes[0]).toBe('Jequié-BA');
    expect(opcoes.slice(1)).toHaveLength(DADOS.municipios.filter((m) => m.gestora_referencia === HORIZONTE.gestora_referencia).length);
    expect(opcoes).toContain('Horizonte-CE');
  });

  test('decisão de 04/12 (C2): com ?gestora= (o painel dela), trocar de município fica na carteira dela, sem virar "acompanha"', async () => {
    const user = userEvent.setup();
    const zuleide = JEQUIE.gestora_referencia;
    montar(`${R}?gestora=${zuleide}&municipio=${JEQUIE.id}`);
    await screen.findByRole('region', { name: 'Reunião de escuta · Jequié-BA' });
    const outro = DADOS.municipios.find((m) => m.gestora_referencia === zuleide && m.id !== JEQUIE.id)!;
    await user.selectOptions(screen.getByLabelText('Município'), String(outro.id));
    await screen.findByRole('region', { name: `Reunião de escuta · ${outro.nome}-${outro.uf}` });
    expect(screen.queryByText(/Você acompanha este município/)).toBeNull();
    expect(within(screen.getByRole('tablist', { name: 'Partes da reunião' })).getAllByRole('tab')).toHaveLength(2);
  });

  test('decisão de 04/12 (C2): no município da carteira, a mesma gestora registra e lê o momento reservado', async () => {
    montar(`${R}?municipio=${HORIZONTE.id}`);
    const abas = within(await screen.findByRole('tablist', { name: 'Partes da reunião' })).getAllByRole('tab');
    expect(abas.map((a) => a.textContent?.trim())).toEqual(['Reunião de escuta', 'Momento reservado · confidencial']);
    expect(screen.queryByText(/Você acompanha este município/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Registrar ata' })).toBeInTheDocument();
  });

  test('trocar de município não apaga o que foi escrito: o rascunho fica guardado', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Texto não salvo.');
    await user.selectOptions(screen.getByLabelText('Município'), String(SOBRAL.id));
    await screen.findByRole('region', { name: 'Reunião de escuta · Sobral-CE' });
    expect(within(regiao('Pauta e ata')).getByLabelText('Ata')).toHaveValue('');
    await user.selectOptions(screen.getByLabelText('Município'), String(HORIZONTE.id));
    await screen.findByRole('region', { name: 'Reunião de escuta · Horizonte-CE' });
    expect(within(regiao('Pauta e ata')).getByLabelText('Ata')).toHaveValue('Texto não salvo.');
  });

  test('sair do município sem escrever nada não guarda rascunho: o confirmado acompanha o relatório que chega depois', async () => {
    const user = userEvent.setup();
    const { demo } = montar(`${R}?municipio=${HORIZONTE.id}`);
    await screen.findByRole('region', { name: 'Reunião de escuta · Horizonte-CE' });
    await user.selectOptions(screen.getByLabelText('Município'), String(SOBRAL.id));
    await screen.findByRole('region', { name: 'Reunião de escuta · Sobral-CE' });
    expect(demo().rascunhosDaEscuta[HORIZONTE.id]).toBeUndefined();
    // O coordenador manda o relatório de dezembro de Horizonte-CE.
    let feito: { ok: boolean } = { ok: false };
    act(() => {
      feito = demo().registrarRelatorio({
        municipio: HORIZONTE.id,
        coordenador: HORIZONTE.projetos[0]!.coordenador!,
        mes: '2026-12',
        formacoes_previstas: 9,
        formacoes_realizadas: 0,
        visitas_previstas: 1,
        visitas_realizadas: 0,
        justificativa: 'Formações de dezembro remarcadas.',
      });
    });
    expect(feito).toEqual({ ok: true });
    await user.selectOptions(screen.getByLabelText('Município'), String(HORIZONTE.id));
    const z5 = await screen.findByRole('region', { name: 'Confirmar o cronograma' });
    for (const linha of within(z5).getAllByRole('row').slice(1)) {
      const relatorio = Number(within(linha).getAllByRole('cell')[0]!.textContent);
      expect(within(linha).getByRole('spinbutton'), within(linha).getByRole('rowheader').textContent).toHaveValue(relatorio);
    }
  });

  test('rascunho com o confirmado escrito: ao voltar ao município e registrar, vale o confirmado do rascunho (I3)', async () => {
    const user = userEvent.setup();
    const { demo } = montar(`${R}?municipio=${HORIZONTE.id}`);
    await screen.findByRole('region', { name: 'Reunião de escuta · Horizonte-CE' });
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Agenda revista.');
    await confirmar(user, ['4', '4', '1', '1']);
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    await user.selectOptions(screen.getByLabelText('Município'), String(SOBRAL.id));
    await screen.findByRole('region', { name: 'Reunião de escuta · Sobral-CE' });
    await user.selectOptions(screen.getByLabelText('Município'), String(HORIZONTE.id));
    await screen.findByRole('region', { name: 'Reunião de escuta · Horizonte-CE' });
    expect(screen.getByRole('spinbutton', { name: 'Formações previstas Confirmado' })).toHaveValue(4);
    await user.click(screen.getByRole('button', { name: 'Registrar ata' }));
    const reuniao = demo().dados.reunioes.find((r) => r.municipio === HORIZONTE.id && r.ata_em === HOJE)!;
    expect(reuniao.cronograma).toEqual({ formacoes_previstas: 4, formacoes_realizadas: 4, visitas_previstas: 1, visitas_realizadas: 1 });
    const i3 = cronogramaDoMunicipio(demo().dados, HORIZONTE.id, DADOS.ciclo_atual, HOJE);
    expect(i3.origem).toBe('confirmado_na_escuta');
    expect(valoresDoCiclo(demo().dados, HORIZONTE.id, DADOS.ciclo_atual, HOJE).cronograma).toBe(i3.valor);
  });

  test('"Salvar rascunho": o que foi escrito volta depois de ir à Ficha e voltar', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE.id);
    await user.type(within(regiao('Pauta e ata')).getByLabelText('Ata'), 'Metade da ata.');
    await confirmar(user, ['8', '6', '4', '3']);
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    expect(screen.getByText(/^Rascunho salvo/)).toHaveTextContent(
      'Rascunho salvo. Ele fica guardado enquanto você estiver no Semáforo.',
    );

    await user.click(screen.getByRole('link', { name: 'Horizonte-CE' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    await user.click(screen.getAllByRole('link', { name: 'Voltar ao registro da reunião de escuta' })[0]!);
    const z3 = await screen.findByRole('region', { name: 'Pauta e ata' });
    expect(within(z3).getByLabelText('Ata')).toHaveValue('Metade da ata.');
    expect(screen.getByRole('spinbutton', { name: 'Visitas realizadas Confirmado' })).toHaveValue(3);
  });
});
