/**
 * Tela 6 · Painel da gestora pedagógica (desenho V3, p7; i4 p07) e Relatórios do ciclo (X-04, sem desenho): o checklist
 * T6-01 a T6-08 da especificação de fidelidade de 02/12/2026 (com o adendo de 03/12), os links N35 a N37 e a D11
 * (roteiro como lista de verificação).
 */
import { act, cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import { VISUAL_SEMAFORO } from '../../visual';
import { avaliarMunicipio, cicloDaData, gerarDadosSemaforo, HISTORIA_DO_COORDENADOR, HISTORIA_DOS_RELATORIOS, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import {
  coordenadoresComPreviaBaixa,
  coordenadoresDaPedagogica,
  municipiosDoCoordenador,
  observacoesAFazer,
  observacoesIniciais,
  previaDoCoordenador,
  relatoriosPendentes,
} from '../pedagogica';
import { renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const SITUACOES = DADOS.municipios.map((m) => avaliarMunicipio(DADOS, m.id));
const COORDENADORES = coordenadoresDaPedagogica(DADOS, SITUACOES);
const INICIAIS = observacoesIniciais(DADOS, COORDENADORES);
const A_FAZER = observacoesAFazer(DADOS, SITUACOES, COORDENADORES, INICIAIS);
// "N de M": a mesma regra da lista da Z2 (feitas + a fazer = todos).
const FEITAS = COORDENADORES.length - A_FAZER.length;
const HORIZONTE = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome)!;
const nomeDe = (m: { nome: string; uf: string }): string => `${m.nome}-${m.uf}`;
// Os municípios dos coordenadores dela e a cor de cada um, contados aqui e conferidos com a história dos dados.
const MUNICIPIOS = [...new Map(COORDENADORES.flatMap((c) => municipiosDoCoordenador(DADOS, c.id)).map((m) => [m.id, m])).values()];
const comCor = (cor: string): number => MUNICIPIOS.filter((m) => SITUACOES.find((s) => s.municipio === m.id)?.cor_vigente === cor).length;

const zona = (nome: RegExp | string): HTMLElement => screen.getByRole('region', { name: nome });

async function abrirTela6(dados: DadosSemaforo = DADOS): Promise<void> {
  renderTelaSemaforo(`${R}/pedagogica`, dados);
  await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
}

/** O valor de `aria-invalid` do campo no instante em que ele recebe o foco (o leitor de tela lê nessa hora). */
function invalidoAoFocar(): { valor: string | null | undefined } {
  const visto: { valor: string | null | undefined } = { valor: undefined };
  document.addEventListener('focusin', (e) => {
    visto.valor = (e.target as HTMLElement).getAttribute('aria-invalid');
  });
  return visto;
}

describe('Tela 6 · Painel da gestora pedagógica', { timeout: 30000 }, () => {
  test('T6-01: linha de cima, título, pergunta, "Observações" ativo e o selo; a tela chegou (sem o aviso do marco)', async () => {
    await abrirTela6();
    expect(screen.getByText('Tela 6 · Gestora pedagógica')).toBeInTheDocument();
    expect(screen.getByText(/quais formações preciso observar e onde minha presença é necessária\?/)).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Observações' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Gestora pedagógica', { selector: '.sem-selo span' })).toBeInTheDocument();
    expect(screen.queryByText(/^Esta tela .*entra no Marco/)).toBeNull();
    // Como nas outras telas do Semáforo: quem vê esta tela na versão real (matriz de quemVe.ts), fora do painel do
    // desenho, como na Ficha e na Tela 9 (i4 p07: da barra direto para a Z1).
    expect(screen.getByText(/^Na versão real, quem vê esta tela:/).closest('.sem-painel')).toBeNull();
  });

  test('T6-02: Z1 com os 4 números do semestre, no singular quando o número é 1', async () => {
    await abrirTela6();
    const z1 = zona('Meus projetos e coordenadores · 2º semestre de 2026');
    const cartoes = within(z1).getAllByRole('listitem').map((c) => c.textContent);
    expect(cartoes[0]).toBe(`${FEITAS} de ${COORDENADORES.length}observações feitas no semestre`);
    // i4 p07, cartão 2: os coordenadores com a prévia do Indicador 3 abaixo de 90% no ciclo em andamento. Nos dados da
    // demonstração, só a coordenadora da história do Ciclo 4 (`HISTORIA_DO_COORDENADOR`); os outros estão em 100%.
    // Horizonte em vermelho; Aquiraz, Sobral, Candeias e Florestal em amarelo.
    expect(coordenadoresComPreviaBaixa(DADOS, COORDENADORES).map((c) => c.nome)).toEqual([HISTORIA_DO_COORDENADOR.coordenador]);
    expect(cartoes[1]).toBe('1coordenador com prévia do Indicador 3 abaixo de 90%');
    expect(comCor('vermelho')).toBe(1);
    expect(cartoes[2]).toBe('1município em vermelho nos meus projetos');
    expect(comCor('amarelo')).toBe(7);
    expect(cartoes[3]).toBe('7municípios em amarelo pedem observação');
  });

  test('Z1: "municípios em amarelo pedem observação" conta só os amarelos das linhas a fazer da Z2, e cai com o Concluir', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    const amarelos = (): HTMLElement => within(zona('Meus projetos e coordenadores · 2º semestre de 2026')).getAllByRole('listitem')[3]!;
    expect(amarelos()).toHaveTextContent(/^7municípios em amarelo pedem observação$/);
    // A Z3 abre na 1ª linha da Z2; concluir passa à próxima.
    const concluir = async (): Promise<void> => {
      const z3 = zona(/^Registro da observação · /);
      await user.type(within(z3).getByLabelText('Formação observada'), 'Leitura compartilhada');
      await user.type(within(z3).getByLabelText('Devolutiva ao coordenador'), 'Boa condução.');
      await user.click(within(z3).getByRole('button', { name: 'Concluir observação' }));
    };
    // A 1ª linha (vermelho) tem também um município em amarelo (Sobral).
    await concluir();
    expect(amarelos()).toHaveTextContent(/^6municípios em amarelo pedem observação$/);
    for (let i = 1; i < A_FAZER.length; i++) await concluir();
    expect(within(zona(/^Observações de formação a fazer/)).getByText(/^Nenhuma observação a fazer/)).toBeInTheDocument();
    expect(amarelos()).toHaveTextContent(/^0municípios em amarelo pedem observação$/);
  });

  test('N37: o coordenador sem município não entra no "N de M" (não conta como observado)', async () => {
    const semCarteira = { ...COORDENADORES[0]!, id: 99999, nome: 'Zuleide Sem Carteira' };
    await abrirTela6({ ...DADOS, coordenadores: [...DADOS.coordenadores, semCarteira] });
    const z1 = zona('Meus projetos e coordenadores · 2º semestre de 2026');
    expect(within(z1).getAllByRole('listitem')[0]).toHaveTextContent(`${FEITAS} de ${COORDENADORES.length}observações`);
  });

  test('T6-03 e N36: Z2 em tabela, vermelho primeiro, o selo do município leva à Ficha; o botão da linha em foco é o cheio', async () => {
    await abrirTela6();
    const z2 = zona(/^Observações de formação a fazer/);
    // A ajuda fica fora do h2: o nome da zona é só o título.
    expect(screen.getByRole('region', { name: 'Observações de formação a fazer' })).toBe(z2);
    expect(within(z2).getByRole('heading', { level: 2, name: 'Observações de formação a fazer' })).not.toHaveTextContent(/prioridade/);
    expect(within(z2).getByText('1 por coordenador por semestre; prioridade para amarelo e vermelho')).toBeInTheDocument();
    const cabecalho = within(z2).getAllByRole('columnheader').map((c) => c.textContent);
    expect(cabecalho.slice(0, 4)).toEqual(['Coordenador', 'Municípios', 'Por que observar', 'Prazo']);
    const linhas = within(z2).getAllByRole('row').slice(1);
    expect(linhas).toHaveLength(A_FAZER.length);
    const primeira = linhas[0]!;
    expect(primeira).toHaveTextContent(A_FAZER[0]!.coordenador.nome);
    expect(primeira).toHaveTextContent('Município em amarelo/vermelho: observação no ciclo');
    // Uma pílula por linha, como no desenho: o pior município do coordenador (os outros, na Z3).
    const municipios = within(primeira).getAllByRole('link');
    expect(municipios).toHaveLength(1);
    expect(municipios[0]).toHaveAttribute('href', `${R}/municipio/${HORIZONTE.id}`);
    // O prazo é o fim do ciclo, como na V2 p14 ("no ciclo"). O desenho escreve "até 31/12"; com os ciclos de 75 dias
    // (motor1, Desenho V3 p. 15), o Ciclo 4 · 2026 termina em 02/01.
    expect(primeira).toHaveTextContent('até 02/01');
    const botoes = linhas.map((l) => within(l).getByRole('button', { name: /^Observar/ }));
    expect(botoes[0]).toHaveClass('ant-btn-primary');
    // WCAG 1.3.1: o selecionado também é dito ao leitor de tela, não só pelo botão cheio.
    expect(botoes[0]).toHaveAttribute('aria-current', 'true');
    for (const b of botoes.slice(1)) {
      expect(b).not.toHaveClass('ant-btn-primary');
      expect(b).not.toHaveAttribute('aria-current');
    }
  });

  test('prazo vencido: a tarefa aberta de um ciclo antigo, com prazo passado, mostra "vencida", e não "até" em verde', async () => {
    const [primeira] = A_FAZER;
    const doAlerta = DADOS.tarefas.find(
      (t) => t.chave === 'observacao_formacao' && primeira!.municipios.some((x) => x.municipio.id === t.municipio),
    )!;
    const antiga = { ...doAlerta, id: Math.max(...DADOS.tarefas.map((t) => t.id)) + 1, prazo_em: '2026-11-11' };
    await abrirTela6({ ...DADOS, tarefas: [...DADOS.tarefas, antiga] });
    const linha = within(zona(/^Observações de formação a fazer/)).getAllByRole('row')[1]!;
    expect(linha).toHaveTextContent(primeira!.coordenador.nome);
    expect(linha).toHaveTextContent('vencida');
    expect(linha).not.toHaveTextContent('até 11/11');
  });

  test('L1: a pílula do município diz a cor no nome (leitor de tela) e na dica, não só pela cor', async () => {
    await abrirTela6();
    const primeira = within(zona(/^Observações de formação a fazer/)).getAllByRole('row')[1]!;
    const link = within(primeira).getByRole('link', { name: 'Horizonte-CE, vermelho' });
    expect(link.querySelector('[title]')).toHaveAttribute('title', 'Vermelho');
  });

  test('a 360 px, a Z2 é um cartão por linha, com os mesmos rótulos e sem "Expandir linha" (especificação 4.2)', async () => {
    await abrirTela6();
    act(() => definirLarguraTela(360));
    const z2 = zona(/^Observações de formação a fazer/);
    expect(within(z2).queryByRole('table')).toBeNull();
    expect(within(z2).queryByRole('button', { name: /^Expandir linha/ })).toBeNull();
    const cartoes = within(z2).getAllByRole('listitem');
    expect(cartoes).toHaveLength(A_FAZER.length);
    const [primeiro] = cartoes;
    expect(within(primeiro!).getByText(A_FAZER[0]!.coordenador.nome)).toBeInTheDocument();
    expect(within(primeiro!).getByRole('link', { name: 'Horizonte-CE, vermelho' })).toBeInTheDocument();
    expect(primeiro).toHaveTextContent('Por que observar: Município em amarelo/vermelho: observação no ciclo');
    expect(primeiro).toHaveTextContent('Prazo: até 02/01');
    expect(within(primeiro!).getByRole('button', { name: `Observar ${A_FAZER[0]!.coordenador.nome}` })).toHaveClass('ant-btn-primary');
  });

  test('especificação 4.2: abaixo de 768 px a Z2 é de cartões; de 768 px para cima, tabela com todas as colunas, sem "Expandir linha"', async () => {
    await abrirTela6();
    // A 576 px, a tabela partia "Coordenad|or" e "Montenegr|o".
    act(() => definirLarguraTela(600));
    let z2 = zona(/^Observações de formação a fazer/);
    expect(within(z2).queryByRole('table')).toBeNull();
    expect(within(z2).getAllByRole('listitem')).toHaveLength(A_FAZER.length);
    act(() => definirLarguraTela(768));
    z2 = zona(/^Observações de formação a fazer/);
    expect(within(z2).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Coordenador', 'Municípios', 'Por que observar', 'Prazo', 'Ação']);
    expect(within(z2).queryByRole('button', { name: /^Expandir linha/ })).toBeNull();
  });

  test('WCAG 1.4.4: com a fonte do navegador maior que a padrão, a Z2 é de cartões mesmo na tela larga', async () => {
    const estilo = document.createElement('style');
    estilo.textContent = 'html{font-size:24px}';
    document.head.append(estilo);
    try {
      act(() => definirLarguraTela(1280));
      await abrirTela6();
      const z2 = zona(/^Observações de formação a fazer/);
      expect(within(z2).queryByRole('table')).toBeNull();
      expect(within(z2).getAllByRole('listitem')).toHaveLength(A_FAZER.length);
    } finally {
      estilo.remove();
    }
  });

  test('T6-04, T6-05 e D11: Z3 com os campos do desenho, o roteiro antes dos pontos fortes e o PDI marcado', async () => {
    await abrirTela6();
    const z3 = zona(`Registro da observação · ${A_FAZER[0]!.coordenador.nome} · Horizonte-CE`);
    // "Horizonte-CE" não quebra no hífen a 360 e a 600 px.
    expect(within(within(z3).getByRole('heading', { level: 2 })).getByText('Horizonte-CE')).toHaveClass('whitespace-nowrap');
    expect(within(z3).getByLabelText('Data')).toHaveValue(DADOS.data_referencia);
    // WCAG 3.3.2: o que é obrigatório vem dito antes de enviar (o desenho não marca).
    expect(within(z3).getByText('Data, formação observada e devolutiva são obrigatórias.')).toBeInTheDocument();
    for (const rotulo of ['Data', 'Formação observada', 'Devolutiva ao coordenador']) {
      expect(within(z3).getByLabelText(rotulo)).toHaveAttribute('aria-required', 'true');
    }
    expect(within(z3).getByLabelText('Pontos fortes')).not.toHaveAttribute('aria-required');
    expect(within(z3).getByLabelText('Formação observada')).toHaveAttribute('placeholder', '[tema da formação]');
    const quem = within(z3).getByLabelText('Quem conduziu');
    expect(within(quem).getAllByRole('option').map((o) => o.textContent)).toEqual(['Coordenador', 'Formador']);
    // O leitor de tela ouve que o roteiro é uma sugestão, e não "Roteiro sugestão" como se fosse o nome dele.
    const roteiro = within(z3).getByRole('group', { name: 'Roteiro (sugestão, à espera de validação)' });
    expect(within(roteiro).getAllByRole('checkbox').length).toBeGreaterThanOrEqual(3);
    // O item que espera validação leva o selo âmbar (p12, "Como ler" 3), e não o cinza da tela inteira em sugestão.
    expect(within(roteiro).getByText('sugestão')).toHaveStyle({ backgroundColor: '#fff3d6', color: '#7a5000' });
    const pontos = within(z3).getByLabelText('Pontos fortes');
    // O roteiro vem antes dos pontos fortes.
    expect(roteiro.compareDocumentPosition(pontos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(z3).getByLabelText('Aspectos a melhorar')).toBeInTheDocument();
    expect(within(z3).getByLabelText('Devolutiva ao coordenador')).toBeInTheDocument();
    expect(within(z3).getByRole('checkbox', { name: 'Enviar como insumo para o PDI na Plataforma DFF' })).toBeChecked();
    expect(within(z3).getByRole('button', { name: 'Concluir observação' })).toBeInTheDocument();
  });

  test('N35: "Observar" abre a Z3 para aquele coordenador e município, com o foco na data', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    // A linha de um município só (a de mais de um está no teste seguinte).
    const indice = A_FAZER.findIndex((l) => l.municipios.length === 1);
    const segunda = A_FAZER[indice]!;
    const linha = within(zona(/^Observações de formação a fazer/)).getAllByRole('row')[indice + 1]!;
    await user.click(within(linha).getByRole('button', { name: /^Observar/ }));
    const z3 = zona(`Registro da observação · ${segunda.coordenador.nome} · ${nomeDe(segunda.municipios[0]!.municipio)}`);
    expect(within(z3).getByLabelText('Data')).toHaveFocus();
    expect(within(z3).queryByLabelText('Município')).toBeNull();
    expect(within(linha).getByRole('button', { name: /^Observar/ })).toHaveClass('ant-btn-primary');
    expect(within(linha).getByRole('button', { name: /^Observar/ })).toHaveAttribute('aria-current', 'true');
  });

  test('N35: com mais de um município em alerta, a Z3 pergunta qual, aberta no pior; a observação fica no escolhido', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    const primeira = A_FAZER[0]!;
    expect(primeira.municipios.length).toBeGreaterThan(1);
    let z3 = zona(`Registro da observação · ${primeira.coordenador.nome} · Horizonte-CE`);
    const municipio = within(z3).getByLabelText('Município');
    // A cor vai escrita na opção (L1): na Z2, a linha só mostra o pior.
    expect(within(municipio).getAllByRole('option').map((o) => o.textContent)).toEqual(
      primeira.municipios.map((x) => `${nomeDe(x.municipio)} · ${x.cor}`),
    );
    expect(municipio).toHaveValue(String(HORIZONTE.id));
    const outro = primeira.municipios[1]!.municipio;
    await user.selectOptions(municipio, String(outro.id));
    z3 = zona(`Registro da observação · ${primeira.coordenador.nome} · ${nomeDe(outro)}`);
    await user.type(within(z3).getByLabelText('Formação observada'), 'Leitura compartilhada');
    await user.type(within(z3).getByLabelText('Devolutiva ao coordenador'), 'Boa condução.');
    await user.click(within(z3).getByRole('button', { name: 'Concluir observação' }));
    expect(screen.getByText(/^Observação concluída:/)).toHaveTextContent(`Observação concluída: ${primeira.coordenador.nome} · ${nomeDe(outro)}.`);
    // Plano aprovado (1 por coordenador por semestre): a observação no ciclo tira a linha toda.
    const linhas = within(zona(/^Observações de formação a fazer/)).getAllByRole('row').slice(1);
    expect(linhas).toHaveLength(A_FAZER.length - 1);
    expect(linhas.some((l) => l.textContent?.includes(primeira.coordenador.nome))).toBe(false);
  });

  test('amostra semestral: a observação vale em qualquer formação do coordenador, e a Z3 pergunta o município', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    const amostra = A_FAZER.find((l) => l.cor === 'verde' && l.municipios.length > 1)!;
    const todos = municipiosDoCoordenador(DADOS, amostra.coordenador.id);
    expect(amostra.municipios.map((x) => x.municipio.id)).toEqual(todos.map((m) => m.id));
    const linha = within(zona(/^Observações de formação a fazer/))
      .getAllByRole('row')
      .find((r) => r.textContent?.includes(amostra.coordenador.nome))!;
    // A Z2 continua com uma pílula só.
    expect(within(linha).getAllByRole('link')).toHaveLength(1);
    await user.click(within(linha).getByRole('button', { name: /^Observar/ }));
    const z3 = zona(`Registro da observação · ${amostra.coordenador.nome} · ${nomeDe(todos[0]!)}`);
    const municipio = within(z3).getByLabelText('Município');
    expect(within(municipio).getAllByRole('option').map((o) => o.textContent)).toEqual(todos.map((m) => `${nomeDe(m)} · verde`));
    await user.selectOptions(municipio, String(todos.at(-1)!.id));
    expect(zona(`Registro da observação · ${amostra.coordenador.nome} · ${nomeDe(todos.at(-1)!)}`)).toBeInTheDocument();
  });

  test('V2 10.7, rascunho automático: o que foi escrito na Z3 fica ao trocar de linha e ao ir à Ficha e voltar', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    const primeira = A_FAZER[0]!;
    const outro = primeira.municipios[1]!.municipio;
    let z3 = zona(`Registro da observação · ${primeira.coordenador.nome} · Horizonte-CE`);
    await user.selectOptions(within(z3).getByLabelText('Município'), String(outro.id));
    await user.type(within(z3).getByLabelText('Formação observada'), 'Leitura compartilhada');
    await user.click(within(z3).getAllByRole('checkbox')[0]!);
    await user.type(within(z3).getByLabelText('Pontos fortes'), 'Boa pauta.');
    await user.type(within(z3).getByLabelText('Devolutiva ao coordenador'), 'Conversamos ao fim.');
    const conferir = (): void => {
      z3 = zona(`Registro da observação · ${primeira.coordenador.nome} · ${nomeDe(outro)}`);
      expect(within(z3).getByLabelText('Município')).toHaveValue(String(outro.id));
      expect(within(z3).getByLabelText('Formação observada')).toHaveValue('Leitura compartilhada');
      expect(within(z3).getAllByRole('checkbox')[0]).toBeChecked();
      expect(within(z3).getByLabelText('Pontos fortes')).toHaveValue('Boa pauta.');
      expect(within(z3).getByLabelText('Devolutiva ao coordenador')).toHaveValue('Conversamos ao fim.');
    };
    const z2 = (): HTMLElement => zona(/^Observações de formação a fazer/);
    await user.click(within(z2()).getByRole('button', { name: `Observar ${A_FAZER[1]!.coordenador.nome}` }));
    expect(within(zona(new RegExp(`^Registro da observação · ${A_FAZER[1]!.coordenador.nome} · `))).getByLabelText('Formação observada')).toHaveValue('');
    await user.click(within(z2()).getByRole('button', { name: `Observar ${primeira.coordenador.nome}` }));
    conferir();
    // Pelo selo do município (N36), à Ficha e de volta.
    await user.click(within(z2()).getByRole('link', { name: 'Horizonte-CE, vermelho' }));
    await user.click(await screen.findByRole('link', { name: 'Voltar ao painel da gestora pedagógica' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
    conferir();
  });

  test('no alerta, a data de antes do ciclo dá erro e não grava: a linha continua e o número não sobe', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    const primeira = A_FAZER[0]!;
    const z3 = zona(`Registro da observação · ${primeira.coordenador.nome} · Horizonte-CE`);
    const data = within(z3).getByLabelText('Data');
    expect(data).toHaveAttribute('min', '2026-10-20');
    await user.clear(data);
    await user.type(data, '2026-10-15');
    await user.type(within(z3).getByLabelText('Formação observada'), 'Leitura compartilhada');
    await user.type(within(z3).getByLabelText('Devolutiva ao coordenador'), 'Boa condução.');
    await user.click(within(z3).getByRole('button', { name: 'Concluir observação' }));
    expect(data).toHaveAccessibleDescription(
      'A observação do município em amarelo ou vermelho precisa ser deste ciclo: de 20/10/2026 até hoje (07/12/2026).',
    );
    expect(data).toHaveFocus();
    expect(screen.queryByText(/^Observação concluída:/)).toBeNull();
    const z1 = zona('Meus projetos e coordenadores · 2º semestre de 2026');
    expect(within(z1).getAllByRole('listitem')[0]).toHaveTextContent(`${FEITAS} de ${COORDENADORES.length}`);
    expect(within(zona(/^Observações de formação a fazer/)).getAllByRole('row').slice(1)).toHaveLength(A_FAZER.length);
  });

  test('N37: o "N de M" fecha com a lista: concluir quem já tinha observação no semestre, mas está em alerta, sobe o número', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    // Tem observação de agosto (antes do ciclo) e município em amarelo: está na lista e ainda não conta como feita.
    const ja = A_FAZER.find((l) => l.cor !== 'verde' && INICIAIS.some((o) => o.coordenador === l.coordenador.id))!;
    expect(ja).toBeDefined();
    const z1 = zona('Meus projetos e coordenadores · 2º semestre de 2026');
    expect(FEITAS + A_FAZER.length).toBe(COORDENADORES.length);
    await user.click(within(zona(/^Observações de formação a fazer/)).getByRole('button', { name: `Observar ${ja.coordenador.nome}` }));
    const z3 = zona(new RegExp(`^Registro da observação · ${ja.coordenador.nome} · `));
    await user.type(within(z3).getByLabelText('Formação observada'), 'Leitura compartilhada');
    await user.type(within(z3).getByLabelText('Devolutiva ao coordenador'), 'Boa condução.');
    await user.click(within(z3).getByRole('button', { name: 'Concluir observação' }));
    expect(within(z1).getAllByRole('listitem')[0]).toHaveTextContent(`${FEITAS + 1} de ${COORDENADORES.length}`);
    const linhas = within(zona(/^Observações de formação a fazer/)).getAllByRole('row').slice(1);
    expect(linhas.some((l) => l.textContent?.includes(ja.coordenador.nome))).toBe(false);
  });

  test('N37: sem a formação e a devolutiva, o erro em cada campo; completa, grava, sobe o número e passa à próxima', async () => {
    const user = userEvent.setup();
    await abrirTela6();
    // Quem tem um município em alerta só (o de mais de um está no teste do N35) e nenhuma observação no semestre.
    const umSo = A_FAZER.find(
      (l) => l.cor !== 'verde' && l.municipios.length === 1 && !INICIAIS.some((o) => o.coordenador === l.coordenador.id),
    )!;
    expect(umSo).toBeDefined();
    await user.click(within(zona(/^Observações de formação a fazer/)).getByRole('button', { name: `Observar ${umSo.coordenador.nome}` }));
    let z3 = zona(`Registro da observação · ${umSo.coordenador.nome} · ${nomeDe(umSo.municipios[0]!.municipio)}`);
    // WCAG 3.3.1 e 4.1.2: o campo já é inválido e descrito quando recebe o foco (o leitor de tela lê nessa hora).
    const aoFocar = invalidoAoFocar();
    await user.click(within(z3).getByRole('button', { name: 'Concluir observação' }));
    const formacao = within(z3).getByLabelText('Formação observada');
    expect(formacao).toHaveFocus();
    expect(aoFocar.valor).toBe('true');
    expect(formacao).toHaveAttribute('aria-invalid', 'true');
    expect(formacao).toHaveAccessibleDescription('Escreva a formação observada.');
    expect(within(z3).getByLabelText('Devolutiva ao coordenador')).toHaveAccessibleDescription('Escreva a devolutiva ao coordenador.');

    await user.type(formacao, 'Leitura compartilhada no 2º ano');
    await user.click(within(z3).getByRole('checkbox', { name: 'Uso das coleções e dos materiais' }));
    await user.type(within(z3).getByLabelText('Devolutiva ao coordenador'), 'Boa condução; mais tempo para a prática.');
    await user.click(within(z3).getByRole('button', { name: 'Concluir observação' }));

    const aviso = screen.getByText(/^Observação concluída:/);
    // N37 (adendo de 03/12; D21): a devolutiva vai para "Resultados dos meus municípios" do coordenador.
    expect(aviso).toHaveTextContent(
      `Observação concluída: ${umSo.coordenador.nome} · ${nomeDe(umSo.municipios[0]!.municipio)}. A devolutiva vai para "Devolutivas recebidas", em "Resultados dos meus municípios" do coordenador. Ela seria enviada como insumo para o PDI na Plataforma DFF; nada é enviado na demonstração.`,
    );
    // O foco faz a leitura; sem região viva, ela não é lida duas vezes.
    expect(aviso).toHaveFocus();
    expect(aviso).not.toHaveAttribute('role');
    const z1 = zona('Meus projetos e coordenadores · 2º semestre de 2026');
    expect(within(z1).getAllByRole('listitem')[0]).toHaveTextContent(`${FEITAS + 1} de ${COORDENADORES.length}`);
    const linhas = within(zona(/^Observações de formação a fazer/)).getAllByRole('row').slice(1);
    expect(linhas).toHaveLength(A_FAZER.length - 1);
    expect(linhas.some((l) => l.textContent?.includes(umSo.coordenador.nome))).toBe(false);
    z3 = zona(new RegExp(`^Registro da observação · ${A_FAZER[0]!.coordenador.nome} · `));
    expect(z3).toBeInTheDocument();
    // O aviso não fica velho: "Observar" em outra linha o apaga.
    await user.click(within(linhas.at(-1)!).getByRole('button', { name: /^Observar/ }));
    expect(screen.queryByText(/^Observação concluída:/)).toBeNull();
  });

  test('T6-02 e T6-06 (i4 p07): a prévia abaixo de 90% conta no cartão 2 e aparece na Z4 com a cor da faixa 90/70', async () => {
    // Um coordenador sem os registros do ciclo em andamento: nada do previsto feito, prévia de 0%, vermelho (D23: abaixo
    // de 70). A prévia é a do Indicador 3 pelos registros do coordenador (motor1).
    const [primeiro] = COORDENADORES;
    const noCiclo = (data: string | null) => data !== null && cicloDaData(data) === DADOS.ciclo_atual;
    const dados: DadosSemaforo = {
      ...DADOS,
      registros: DADOS.registros.filter((r) => !(r.coordenador === primeiro!.id && noCiclo(r.data))),
      cartoes: DADOS.cartoes.filter((k) => !(k.coordenador === primeiro!.id && noCiclo(k.etapas[0].data))),
    };
    expect(previaDoCoordenador(dados, primeiro!.id)).toBe(0);
    const baixas = coordenadoresComPreviaBaixa(dados, COORDENADORES).length;
    // Ele e, se não for ela, a coordenadora da história do Ciclo 4.
    expect(baixas).toBe(primeiro!.nome === HISTORIA_DO_COORDENADOR.coordenador ? 1 : 2);
    await abrirTela6(dados);
    const z1 = zona('Meus projetos e coordenadores · 2º semestre de 2026');
    expect(within(z1).getAllByRole('listitem')[1]).toHaveTextContent(`${baixas}${baixas === 1 ? 'coordenador' : 'coordenadores'} com prévia do Indicador 3 abaixo de 90%`);
    // A Z4 é o último ciclo fechado: a prévia do ciclo em andamento fica no cartão 2 e no cartão do Ciclo 4 da X-04.
    expect(within(zona('Relatórios do ciclo · Ciclo 3')).queryByText(/^prévia/)).toBeNull();
    await userEvent.setup().click(within(zona('Relatórios do ciclo · Ciclo 3')).getByRole('link', { name: 'Ver todos os ciclos' }));
    await screen.findByRole('heading', { level: 1, name: 'Relatórios do ciclo' });
    const linha = within(zona('Ciclo 4 · 2026'))
      .getAllByRole('listitem')
      .find((i) => i.textContent?.startsWith(primeiro!.nome))!;
    const selo = within(linha).getByText('prévia 0%');
    expect(selo.closest('span[style]')).toHaveStyle({ color: VISUAL_SEMAFORO.tons.vermelho.texto });
  });

  test('T6-06 (i4 p07): Z4 "Relatórios do ciclo" do último ciclo fechado, com o prazo, enviado, não enviado, "Reabrir" e a nota', async () => {
    await abrirTela6();
    // Como no desenho (Ciclo 3, prazo 26/10): o ciclo que fechou, com o prazo vencido. O Ciclo 3 · 2026 vai de 06/08 a
    // 19/10 (calendário de 75 dias, motor1): o prazo é o 5º dia útil depois, 26/10.
    const z4 = zona('Relatórios do ciclo · Ciclo 3');
    expect(within(z4).getByText('Prazo: 5º dia útil após o fim do ciclo (26/10)')).toBeInTheDocument();
    expect(
      within(z4).getByText(
        'Gerados pelo sistema a partir dos registros do dia. Só a gestora pedagógica reabre um relatório enviado (fica na auditoria).',
      ),
    ).toBeInTheDocument();
    // Um por coordenador com município: o relatório do Ciclo 3 de um deles ficou em rascunho (não enviado); os outros,
    // enviados, cada um com o "Reabrir" (T6-06).
    const itens = within(z4).getAllByRole('listitem');
    expect(itens.map((i) => i.querySelector('span')?.textContent)).toEqual(COORDENADORES.map((c) => c.nome));
    for (const i of itens) {
      expect(i).not.toHaveTextContent('prévia');
      expect(i).not.toHaveTextContent('relatório do');
      const atrasado = i.textContent?.startsWith(HISTORIA_DOS_RELATORIOS.atrasado.coordenador);
      expect(i).toHaveTextContent(atrasado ? 'não enviado' : 'enviado');
      if (!atrasado) expect(i).not.toHaveTextContent('não enviado');
      expect(within(i).queryAllByRole('button', { name: /^Reabrir o relatório de .* do Ciclo 3 · 2026$/ })).toHaveLength(atrasado ? 0 : 1);
    }
    expect(relatoriosPendentes(DADOS, COORDENADORES, [])).toHaveLength(1);
    expect(within(z4).getByRole('link', { name: 'Ver todos os ciclos' })).toHaveAttribute('href', `${R}/pedagogica/relatorios`);
  });

  test('T6-06: o não enviado de um ciclo anterior ao último fechado entra na Z4, com o ciclo embaixo do nome', async () => {
    const [primeiro] = COORDENADORES;
    // O relatório do Ciclo 2 dele ficou em rascunho.
    const semCiclo2: DadosSemaforo = {
      ...DADOS,
      relatorios_ciclo: DADOS.relatorios_ciclo.map((r) =>
        r.coordenador === primeiro!.id && r.ciclo === '2026.2' ? { ...r, situacao: 'rascunho', enviado_em: null } : r,
      ),
    };
    await abrirTela6(semCiclo2);
    const pendente = within(zona('Relatórios do ciclo · Ciclo 3')).getAllByRole('listitem').at(-1)!;
    expect(pendente.querySelector('span')?.textContent).toBe(primeiro!.nome);
    expect(pendente).toHaveTextContent('não enviado');
    expect(pendente).toHaveTextContent('relatório do Ciclo 2');
    // Os de antes do último ciclo fechado ficam como o Comitê os viu: nada a reabrir.
    expect(within(pendente).queryByRole('button')).toBeNull();
  });

  test('T6-07 e N36: Z5 com as tarefas do vermelho, o nome do município como link e o selo do prazo', async () => {
    await abrirTela6();
    const z5 = zona('Resposta aos vermelhos');
    const itens = within(z5).getAllByRole('listitem');
    expect(itens[0]).toHaveTextContent('Horizonte-CE · reunião com a Secretaria');
    expect(itens[0]).toHaveTextContent('vence hoje');
    expect(within(itens[0]!).getByRole('link', { name: 'Horizonte-CE' })).toHaveAttribute('href', `${R}/municipio/${HORIZONTE.id}`);
    // Motor2: o plano de ação conta 15 dias corridos do vermelho de 30/11 (d3 p14).
    expect(itens.some((i) => /plano de ação.*15\/12/.test(i.textContent ?? ''))).toBe(true);
    expect(itens.some((i) => /visita técnica.*no semestre/.test(i.textContent ?? ''))).toBe(true);
    // Sobral saiu do vermelho (em recuperação), mas a visita técnica dele segue aberta até a conclusão (V2 p14, regra 3).
    const sobral = itens.find((i) => i.textContent?.startsWith('Sobral-CE'))!;
    expect(sobral).toHaveTextContent('Sobral-CE · visita técnica');
    expect(sobral).toHaveTextContent('no semestre');
    expect(sobral).toHaveTextContent('já saiu do vermelho; a tarefa segue até a conclusão');
    for (const i of itens) if (i.textContent?.startsWith('Horizonte-CE')) expect(i).not.toHaveTextContent('já saiu do vermelho');
    // Crítica T6-07: o "Registrar" de cada linha fica na tela Tarefas (PR H); o link leva a ela (WCAG 2.4.4).
    expect(within(z5).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('href', `${R}/tarefas`);
  });

  test('G8: "Como ler esta tela" com as 5 zonas e o "Por que assim" do desenho', async () => {
    await abrirTela6();
    const comoLer = screen.getByText('Como ler esta tela').closest('details, aside')!;
    expect(within(comoLer as HTMLElement).getAllByRole('listitem').map((i) => i.querySelector('strong')?.textContent)).toEqual([
      'Meu semestre em números:',
      'Quem observar:',
      'Registrar a observação:',
      'Relatórios do ciclo:',
      'Resposta aos vermelhos:',
    ]);
    // T6-08 (i4 p07): o item 4 com o texto novo; os outros ficam literais.
    expect(comoLer).toHaveTextContent(
      'Relatórios do ciclo: quem enviou, quem está atrasado e a prévia do Indicador 3 de cada coordenador. Só ela reabre um relatório enviado.',
    );
    expect(comoLer).toHaveTextContent('observações feitas, relatórios atrasados e municípios em amarelo ou vermelho nos seus projetos.');
    expect(comoLer).toHaveTextContent('Esta gestora une duas funções');
  });
});

describe('Relatórios do ciclo da gestora pedagógica (X-04, sem desenho)', { timeout: 30000 }, () => {
  test('a Z4 da Tela 6 com todos os ciclos do ano, do em andamento ao primeiro, e "Relatórios do ciclo" ativo', async () => {
    renderTelaSemaforo(`${R}/pedagogica/relatorios`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Relatórios do ciclo' });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Relatórios do ciclo' })).toHaveAttribute('aria-current', 'page');
    // Sem o aviso "sem desenho no PDF"; o prazo é dito uma vez só.
    expect(screen.queryByText(/Sem desenho no PDF/)).toBeNull();
    expect(
      screen.getByText(
        'Gerados pelo sistema a partir dos registros do dia; durante o ciclo, a prévia do Indicador 3. Só a gestora pedagógica reabre um relatório enviado, e só do último ciclo fechado (fica na auditoria).',
      ),
    ).toBeInTheDocument();
    // O prazo em cada ciclo: o parâmetro da Tela 11 vale do ciclo aberto em diante, e cada ciclo pode ter o seu.
    expect(within(zona('Ciclo 4 · 2026')).getByText('Prazo: 5º dia útil após o fim do ciclo (08/01)')).toBeInTheDocument();
    expect(within(zona('Ciclo 3 · 2026')).getByText('Prazo: 5º dia útil após o fim do ciclo (26/10)')).toBeInTheDocument();
    const ciclos = screen.getAllByRole('region').map((r) => within(r).getByRole('heading', { level: 2 }).textContent);
    expect(ciclos).toEqual(['Ciclo 4 · 2026', 'Ciclo 3 · 2026', 'Ciclo 2 · 2026', 'Ciclo 1 · 2026']);
  });

  test('o não enviado do Ciclo 3 aparece; "Reabrir" só no último ciclo fechado (os de antes ficam como o Comitê os viu)', async () => {
    renderTelaSemaforo(`${R}/pedagogica/relatorios`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Relatórios do ciclo' });
    const ciclo3 = zona('Ciclo 3 · 2026');
    const naoEnviado = within(ciclo3)
      .getAllByRole('listitem')
      .find((i) => i.textContent?.startsWith(HISTORIA_DOS_RELATORIOS.atrasado.coordenador))!;
    expect(naoEnviado).toHaveTextContent('não enviado');
    // No cartão do ciclo, o ciclo não se repete na linha (ele é só para o pendente de outro ciclo na Z4 da Tela 6).
    expect(naoEnviado).not.toHaveTextContent('relatório do');
    const botoes = within(ciclo3).getAllByRole('button', { name: /^Reabrir/ });
    expect(botoes).toHaveLength(COORDENADORES.length - 1);
    // O nome do botão leva o ciclo: na lista de todos os ciclos, cada "Reabrir" é diferente (WCAG 2.4.6).
    expect(screen.getAllByRole('button', { name: /^Reabrir/ }).every((b) => / do Ciclo 3 · 2026$/.test(b.getAttribute('aria-label') ?? ''))).toBe(true);
    expect(within(zona('Ciclo 2 · 2026')).getAllByText('enviado').length).toBeGreaterThan(0);
  });

  test('"Reabrir" pede o motivo e fica na auditoria; o reaberto aparece na Z4 da Tela 6 (o estado é o mesmo nas duas telas)', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/pedagogica/relatorios`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Relatórios do ciclo' });
    const ciclo3 = zona('Ciclo 3 · 2026');
    const [primeiro] = COORDENADORES;
    const reabrir = within(ciclo3).getByRole('button', { name: `Reabrir o relatório de ${primeiro!.nome} do Ciclo 3 · 2026` });
    // aria-controls só aponta para o formulário quando ele existe.
    expect(reabrir).not.toHaveAttribute('aria-controls');
    await user.click(reabrir);
    expect(document.getElementById(reabrir.getAttribute('aria-controls') ?? '')?.tagName).toBe('FORM');
    const motivo = within(ciclo3).getByLabelText('Motivo da reabertura (obrigatório)');
    expect(motivo).toHaveAttribute('aria-required', 'true');
    const aoFocar = invalidoAoFocar();
    await user.click(within(ciclo3).getByRole('button', { name: 'Reabrir relatório' }));
    expect(motivo).toHaveFocus();
    // WCAG 3.3.1 e 4.1.2: inválido já no instante do foco.
    expect(aoFocar.valor).toBe('true');
    expect(motivo).toHaveAttribute('aria-invalid', 'true');
    expect(motivo).toHaveAccessibleDescription('Escreva o motivo: ele fica na auditoria.');
    await user.type(motivo, 'Faltou a frequência de um município.');
    await user.click(within(ciclo3).getByRole('button', { name: 'Reabrir relatório' }));
    const item = within(ciclo3).getAllByRole('listitem')[0]!;
    expect(item).toHaveTextContent('reaberto');
    expect(item).toHaveTextContent('Reaberto em 07/12/2026 pela gestora pedagógica: Faltou a frequência de um município.');
    expect(within(item).queryByRole('button', { name: /^Reabrir/ })).toBeNull();

    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Observações' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
    const reaberto = within(zona('Relatórios do ciclo · Ciclo 3'))
      .getAllByRole('listitem')
      .find((i) => i.textContent?.startsWith(primeiro!.nome))!;
    expect(reaberto).toHaveTextContent('reaberto');
    expect(reaberto).toHaveTextContent('Faltou a frequência de um município.');
  });
});

describe('Relatório do ciclo do coordenador, só para leitura (gestora pedagógica)', { timeout: 30000 }, () => {
  const LEITURA = 'Relatório do ciclo do coordenador';
  const enviado = COORDENADORES.find((c) => c.nome !== HISTORIA_DOS_RELATORIOS.atrasado.coordenador)!;
  const main = (): HTMLElement => screen.getByRole('heading', { level: 1 }).closest('.integra-semaforo')!;

  async function abrirLeitura(caminho: string, dados: DadosSemaforo = DADOS): Promise<void> {
    renderTelaSemaforo(`${R}/pedagogica/relatorios/${caminho}`, dados);
    await screen.findByRole('heading', { level: 1, name: LEITURA });
  }

  test('o nome na linha abre o relatório dele, com o "Reabrir" ao lado, e "Voltar aos relatórios" volta à lista', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/pedagogica/relatorios`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Relatórios do ciclo' });
    // Durante o ciclo só há a prévia: não há relatório para abrir.
    expect(within(zona('Ciclo 4 · 2026')).queryByRole('link')).toBeNull();
    const linha = within(zona('Ciclo 3 · 2026'))
      .getAllByRole('listitem')
      .find((i) => i.textContent?.startsWith(enviado.nome))!;
    expect(within(linha).getByRole('button', { name: /^Reabrir/ })).toBeInTheDocument();
    await user.click(within(linha).getByRole('link', { name: `${enviado.nome}, abrir o relatório do Ciclo 3 · 2026` }));
    await screen.findByRole('heading', { level: 1, name: LEITURA });
    expect(screen.getByRole('heading', { level: 2, name: new RegExp(`Relatório do Ciclo 3 · 2026 · ${enviado.nome}$`) })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Relatórios do ciclo' })).toHaveAttribute('aria-current', 'true');
    for (const m of municipiosDoCoordenador(DADOS, enviado.id)) {
      if (DADOS.relatorios_ciclo.some((r) => r.coordenador === enviado.id && r.municipio === m.id && r.ciclo === '2026.3')) {
        expect(screen.getByRole('rowheader', { name: nomeDe(m) })).toBeInTheDocument();
      }
    }
    await user.click(screen.getByRole('link', { name: 'Voltar aos relatórios' }));
    await screen.findByRole('heading', { level: 1, name: 'Relatórios do ciclo' });
  });

  test('só leitura: sem campo, sem envio e sem os links para os registros, também no não enviado com atividade não realizada', async () => {
    const atrasado = COORDENADORES.find((c) => c.nome === HISTORIA_DOS_RELATORIOS.atrasado.coordenador)!;
    // Sem os registros do Ciclo 3, o que estava previsto fica por justificar.
    const dados: DadosSemaforo = {
      ...DADOS,
      registros: DADOS.registros.filter((r) => !(r.coordenador === atrasado.id && cicloDaData(r.data) === '2026.3')),
    };
    await abrirLeitura(`${atrasado.id}?ciclo=2026.3`, dados);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByText('Sem justificativa registrada.').length).toBeGreaterThan(0);
    expect(within(zona('Situação do envio')).getByText('O coordenador ainda não enviou este relatório.')).toBeInTheDocument();
    expect(within(main()).queryByRole('textbox')).toBeNull();
    expect(within(main()).queryByRole('checkbox')).toBeNull();
    expect(main().querySelector('input')).toBeNull();
    expect(screen.queryByRole('button', { name: /Enviar relatório|Reabrir/ })).toBeNull();
    expect(main().querySelector('a[href*="coordenador/registros"]')).toBeNull();
    expect(screen.queryByText(/clique em um número/)).toBeNull();
  });

  test('coordenador que não responde a ela, ciclo que não existe e ciclo em andamento não mostram relatório', async () => {
    const deFora = DADOS.coordenadores.find(
      (c) => !COORDENADORES.some((x) => x.id === c.id) && DADOS.relatorios_ciclo.some((r) => r.coordenador === c.id && r.ciclo === '2026.3'),
    )!;
    expect(deFora).toBeDefined();
    const casos = [
      [`${deFora.id}?ciclo=2026.3`, /^Não há relatório para mostrar/],
      [`${enviado.id}?ciclo=xx`, /^Não há relatório para mostrar/],
      [`${enviado.id}?ciclo=2026.4`, 'O relatório do Ciclo 4 · 2026 é montado no fim do ciclo, em 02/01.'],
    ] as const;
    for (const [caminho, texto] of casos) {
      await abrirLeitura(caminho);
      expect(screen.getByText(texto)).toBeInTheDocument();
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.queryByText(new RegExp(deFora.nome))).toBeNull();
      expect(screen.getByRole('link', { name: 'Voltar aos relatórios' })).toHaveAttribute('href', `${R}/pedagogica/relatorios`);
      cleanup();
    }
  });
});
