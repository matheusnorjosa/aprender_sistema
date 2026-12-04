/**
 * Tela 7.2 · Registro rápido da atividade, no celular (i4 p10; checklist T7.2-01 a T7.2-07 e N51 a N55 do adendo de
 * 03/12 da especificação de fidelidade): escolher, ficha A, confirmação com o efeito no Indicador 3, ficha B.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { coordenadorDaDemonstracao, proximasAcoes } from '../cicloDoCoordenador';
import { HISTORIA_DO_COORDENADOR, gerarDadosSemaforo, type DadosSemaforo, type MunicipioSemaforo } from '../dados';
import { somarDiasUteisComFeriados } from '../feriados';
import * as registro from '../registroDoCoordenador';
import { atividadesARegistrar, prazoDaEtapaSeguinte } from '../registroDoCoordenador';
import { periodoDoCiclo } from '../calendario';
import SemaforoRoutes from '../SemaforoRoutes';
import type { AcaoPlano } from '../tipos';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const PREVISTA = DADOS.municipios.find((m) => m.nome === HISTORIA_DO_COORDENADOR.formacao_prevista.nome)!;
const DEMO = coordenadorDaDemonstracao(DADOS);

/**
 * O coordenador entra pela porta dele (7.1) e vai à 7.2 por um link de fora da tela, como pelo "Registrar" do menu ou da
 * Z3 (N49). Aberto direto (ou com F5), o endereço da 7.2 também é do coordenador; o formador chega pelo "Abrir" (D19):
 * `abrirComoFormador`.
 */
async function abrir(rota = `${R}/coordenador/registrar`): Promise<void> {
  render(
    <MemoryRouter initialEntries={[`${R}/coordenador`]}>
      <Link to={rota}>ir para a 7.2</Link>
      <Routes>
        <Route path="/integra/semaforo/*" element={<SemaforoRoutes dados={DADOS} />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
  await userEvent.click(screen.getByRole('link', { name: 'ir para a 7.2' }));
  await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
}

async function abrirComoFormador(): Promise<void> {
  renderTelaSemaforo(`${R}/coordenador`, DADOS);
  await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
  await userEvent.selectOptions(screen.getByLabelText('Ver como'), 'formador');
  await userEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
}

/**
 * Um 2º município novo na carteira da coordenadora, com o 1º contato feito e o alinhamento confirmado: uma cópia do
 * início de Campo Largo em outro município dela. Devolve os dados e o início novo.
 */
function comDoisInicios(): { dados: DadosSemaforo; outro: MunicipioSemaforo; articulacao: number } {
  const [i] = registro.iniciosEmAndamento(DADOS, { coordenador: DEMO });
  const outro = DADOS.municipios.find((m) => m.id !== i!.municipio && m.projetos.some((p) => p.coordenador === DEMO))!;
  const max = (l: readonly { id: number }[]): number => l.reduce((x, y) => Math.max(x, y.id), 0);
  const [a, d, r] = [max(DADOS.acoes_plano), max(DADOS.datas_ancora), max(DADOS.registros)];
  return {
    dados: {
      ...DADOS,
      acoes_plano: [...DADOS.acoes_plano, { ...i!.contato, id: a + 1, municipio: outro.id }, { ...i!.articulacao, id: a + 2, municipio: outro.id }],
      datas_ancora: [...DADOS.datas_ancora, { ...i!.informado, id: d + 1, municipio: outro.id }, { ...i!.alinhamento!, id: d + 2, municipio: outro.id }],
      registros: [...DADOS.registros, { ...i!.contatoFeito!, id: r + 1, acao_plano: a + 1, municipio: outro.id }],
    },
    outro,
    articulacao: a + 2,
  };
}

const foto = new File(['x'], 'lista.jpg', { type: 'image/jpeg' });
const curta = (data: string): string => data.slice(8, 10) + '/' + data.slice(5, 7);

afterEach(() => vi.restoreAllMocks());

describe('Tela 7.2 · Registro rápido da atividade', { timeout: 30000 }, () => {
  test('T7.2-01: sem barra e sem menu; a faixa do painel com os 3 selos e a faixa do celular com o ciclo e o dia', async () => {
    await abrir();
    expect(screen.getByText('Tela 7.2 · Coordenador e formador · No celular')).toBeInTheDocument();
    expect(screen.getByText('como registro o que fiz hoje em menos de 2 minutos?')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Registrar no dia, pelo celular' })).toBeInTheDocument();
    for (const selo of ['até 2 minutos', 'uma evidência por atividade', 'sem textos longos']) expect(screen.getByText(selo)).toBeInTheDocument();
    expect(screen.getByText('Ciclo 4 · dia 49')).toBeInTheDocument();
    expect(screen.getByText(/Cada pessoa só vê a etapa que é sua\./)).toBeInTheDocument();
  });

  test('T7.2-02: o previsto para hoje e as famílias A, C, D e E (a B abre pela confirmação, F-8)', async () => {
    await abrir();
    const previsto = screen.getByRole('region', { name: 'Previsto para hoje' });
    expect(previsto).toHaveTextContent('Atividade de estudo remota');
    expect(previsto).toHaveTextContent(`${PREVISTA.nome}-${PREVISTA.uf} · 4 h/aula`);
    expect(within(previsto).getByRole('button', { name: 'Registrar esta' })).toBeInTheDocument();
    const tipos = screen.getAllByRole('button', { name: /^(Formação|Acompanhamento|Avaliação|Articulação com a SME|Feedback)/ });
    expect(tipos.map((b) => b.textContent)).toEqual([
      'AFormaçãopresencial, híbrida ou remota',
      'CAcompanhamentovisita, compilação, relatório',
      'DAvaliaçãoaplicação, inserção, relatório',
      'EArticulação com a SMEcontato ou reunião',
    ]);
  });

  test('N51 a N55: ficha A com o que o plano traz, a prévia do I3 de 50% para 100% e o feedback em 3 frases', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: 'Registrar esta' }));
    expect(screen.getByRole('heading', { level: 3, name: `Ficha A · Formação: Atividade de estudo · ${PREVISTA.nome}-${PREVISTA.uf}` })).toHaveFocus();
    expect(screen.getByText('Já preenchido pelo plano: remota · 4 h/aula')).toBeInTheDocument();
    // i4 p10, celular 2: quem chega por "Registrar esta" não escolhe a atividade de novo.
    expect(screen.queryByLabelText('Atividade')).not.toBeInTheDocument();
    // O desenho escreve "Hoje, 15/09" no campo da data.
    expect(screen.getByLabelText('Data · hoje, 07/12')).toHaveValue('2026-12-07');
    expect(screen.getByRole('radio', { name: 'Formador' })).toBeChecked();
    // Sem os números e sem a evidência, o erro fica escrito em cada campo.
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(screen.getByLabelText('Inscritos')).toHaveAccessibleDescription('Informe quantos se inscreveram.');
    expect(screen.getByText('Escolha a evidência: uma foto ou um arquivo.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Inscritos'), '32');
    await user.type(screen.getByLabelText('Presentes'), '28');
    expect(screen.getByText('Frequência 88%')).toBeInTheDocument();
    await user.upload(screen.getByLabelText('+ Foto da lista ou print da sala'), foto);
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Formação registrada' })).toHaveFocus();
    const previa = screen.getByRole('region', { name: `Prévia do Indicador 3 · ${PREVISTA.nome}-${PREVISTA.uf}` });
    // WCAG 1.4.1: o nome da cor também é lido, e não só o número.
    expect(previa).toHaveTextContent(/De● 50% \(vermelho\)→para● 100% \(verde\)/i);
    const feedback = screen.getByRole('region', { name: 'Feedback aberto' });
    expect(feedback).toHaveTextContent('Prazo: 14/12 (5 dias úteis). Três frases curtas.');
    expect(screen.getByRole('link', { name: 'Voltar ao meu ciclo' })).toHaveAttribute('href', `${R}/coordenador`);
    await user.click(within(feedback).getByRole('button', { name: 'Fazer agora' }));
    expect(screen.getByText(`${PREVISTA.nome}-${PREVISTA.uf} · formação de 07/12`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar · 3 min' }));
    expect(screen.getByLabelText('O que funcionou')).toHaveAttribute('aria-invalid', 'true');
    await user.type(screen.getByLabelText('O que funcionou'), 'A turma participou.');
    await user.type(screen.getByLabelText('O que ajustar'), 'Mais tempo para a prática.');
    await user.click(screen.getByRole('button', { name: 'Salvar · 3 min' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Feedback registrado.' })).toBeInTheDocument();
    // A atividade registrada sai do "previsto".
    await user.click(screen.getByRole('button', { name: 'Registrar outra atividade' }));
    expect(screen.queryByText('Atividade de estudo remota')).not.toBeInTheDocument();
  });

  test('ficha A: Data, Inscritos e Presentes são obrigatórios também para o leitor de tela; "Escolher outra atividade" volta ao passo 1', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Formação/ }));
    for (const campo of [/^Data/, 'Inscritos', 'Presentes']) expect(screen.getByLabelText(campo)).toHaveAttribute('aria-required', 'true');
    const caixa = screen.getByRole('checkbox', { name: 'Houve ocorrência?' });
    expect(caixa).toHaveAttribute('aria-expanded', 'false');
    await user.click(caixa);
    expect(caixa).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(caixa.getAttribute('aria-controls')!)).toContainElement(screen.getByLabelText('Descrição'));
    await user.click(screen.getByRole('button', { name: 'Escolher outra atividade' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
  });

  test('pela família, quem tem mais de uma atividade escolhe qual; D22: a data vem do evento do sistema', async () => {
    const user = userEvent.setup();
    const atrasada = HISTORIA_DO_COORDENADOR.formacao_atrasada;
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Formação/ }));
    const atividade = screen.getByLabelText('Atividade');
    // O prazo fica fora da opção, que no celular cortava o fim do texto; ele vai embaixo da lista, ligado a ela.
    expect(within(atividade).getAllByRole('option').map((o) => o.textContent)).toEqual([
      `Atividade de estudo · ${atrasada.nome}-${atrasada.uf}`,
      `Atividade de estudo · ${PREVISTA.nome}-${PREVISTA.uf}`,
    ]);
    expect(atividade).toHaveAccessibleDescription('Prazo: até 30/11');
    // A atrasada abre com a data do evento (30/11), e não com hoje.
    expect(screen.getByLabelText('Data')).toHaveValue('2026-11-30');
    await user.selectOptions(atividade, within(atividade).getByRole('option', { name: new RegExp(PREVISTA.nome) }));
    expect(screen.getByLabelText('Data · hoje, 07/12')).toHaveValue('2026-12-07');
    expect(atividade).toHaveAccessibleDescription('Prazo: até 07/12');
  });

  test('L12: sem nada previsto para hoje, a atividade atrasada leva o selo vermelho "atrasada", e não a palavra em verde', async () => {
    const hoje = DADOS.data_referencia;
    const dados: DadosSemaforo = {
      ...DADOS,
      acoes_plano: DADOS.acoes_plano.map((a) => (a.coordenador === DEMO && registro.prazoDe(a) === hoje ? { ...a, reprogramada_para: '2026-12-09' } : a)),
    };
    const previsto = registro.previstoParaHoje(dados, DEMO, 'coordenador', hoje)!;
    expect(previsto.quando.tipo).toBe('atrasada');
    const desde = previsto.quando.tipo === 'atrasada' ? previsto.quando.desde : '';
    renderTelaSemaforo(`${R}/coordenador/registrar`, dados);
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    const caixa = screen.getByRole('region', { name: `Era para ${curta(desde)} atrasada` });
    expect(within(caixa).getByText('atrasada')).toHaveClass('sem-selo');
    expect(screen.queryByText(/Atrasada ·/)).not.toBeInTheDocument();
  });

  test('WCAG 4.1.2: no "Houve ocorrência?", o nome do rádio é só o tipo; o exemplo e o efeito vêm uma vez, na descrição', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Avaliação/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Houve ocorrência?' }));
    const leve = screen.getByRole('radio', { name: 'Leve' });
    expect(leve).toHaveAccessibleDescription(/1 leve no trimestre = amarelo/);
    expect(screen.getByRole('radio', { name: 'Reclamação' })).toBeInTheDocument();
  });

  test('WCAG 3.3.1: na Descrição vazia, o leitor de tela ouve o erro antes do texto de ajuda', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Avaliação/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Houve ocorrência?' }));
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(screen.getByLabelText('Descrição')).toHaveAccessibleDescription(/^Descreva a ocorrência em uma frase\./);
  });

  test('D19: o "Ver como Formador" dentro da 7.2 recomeça no passo 1, sem a ficha B que é do coordenador', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador/registrar`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    await user.click(screen.getByRole('button', { name: 'Registrar esta' }));
    await user.type(screen.getByLabelText('Inscritos'), '20');
    await user.type(screen.getByLabelText('Presentes'), '18');
    await user.upload(screen.getByLabelText('+ Foto da lista ou print da sala'), foto);
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    await user.click(await screen.findByRole('button', { name: 'Fazer agora' }));
    expect(screen.getByRole('button', { name: 'Salvar · 3 min' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Ver como'), 'formador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar · 3 min' })).not.toBeInTheDocument();
  });

  test('N49: o feedback (B) já registrado não abre de novo pelo `?acao=`: a tela volta ao passo 1 e diz por quê', async () => {
    const formacaoFeita = (b: AcaoPlano): boolean => {
      const formacao = DADOS.acoes_plano
        .filter((a) => a.coordenador === DEMO && a.municipio === b.municipio && registro.feedbackDa(a.acao) === b.acao && a.data_planejada <= b.data_planejada)
        .sort((x, y) => y.data_planejada.localeCompare(x.data_planejada))[0];
      return formacao !== undefined && DADOS.registros.some((r) => r.acao_plano === formacao.id);
    };
    const b = DADOS.acoes_plano.find((a) => a.coordenador === DEMO && a.familia === 'B' && DADOS.registros.some((r) => r.acao_plano === a.id) && formacaoFeita(a))!;
    expect(b).toBeDefined();
    await abrir(`${R}/coordenador/registrar?acao=${b.id}`);
    expect(screen.getByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
    expect(screen.queryByText('O que funcionou')).not.toBeInTheDocument();
    expect(screen.getByText(/esta atividade já foi registrada\./)).toBeInTheDocument();
  });

  test('WCAG 3.3.1: sem o tipo da ocorrência, o rádio que recebe o foco diz o erro', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Avaliação/ }));
    await user.upload(screen.getByLabelText('+ Planilha de notas'), new File(['x'], 'notas.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('checkbox', { name: 'Houve ocorrência?' }));
    await user.type(screen.getByLabelText('Descrição'), 'A escola pediu outra data.');
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    const leve = screen.getByRole('radio', { name: /Leve/ });
    await waitFor(() => expect(leve).toHaveFocus());
    expect(leve).toHaveAccessibleDescription(expect.stringContaining('Escolha o tipo da ocorrência.'));
  });

  test('Z5: na família D, a inserção do professor(a) da rede (que o coordenador registra, D20) abre o relatório ao município', async () => {
    const user = userEvent.setup();
    const [insercao] = atividadesARegistrar(DADOS, DEMO, 'coordenador', 'D');
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Avaliação/ }));
    expect(screen.queryByText('Nada a registrar nesta família agora.')).not.toBeInTheDocument();
    expect(screen.getByText(`Etapa 2 de 3 · professor(a) da rede · até ${curta(insercao!.acao.prazo)}`)).toBeInTheDocument();
    await user.upload(screen.getByLabelText('+ Planilha de notas'), new File(['x'], 'notas.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Etapa registrada' })).toHaveFocus();
    expect(screen.getByText(/^O cartão abriu a etapa seguinte:/)).toHaveTextContent(
      `O cartão abriu a etapa seguinte: ${registro.nomeNoPlano({ acao: insercao!.acao.acao + 1 })} · coordenador · até ${curta(somarDiasUteisComFeriados(DADOS.data_referencia, prazoDaEtapaSeguinte('D', 1)))}.`,
    );
  });

  test('Z5: na família C, a visita atrasada (D22: já preenchida pelo pedido de viagem) sobe a prévia e abre a compilação para o formador', async () => {
    const user = userEvent.setup();
    const visita = HISTORIA_DO_COORDENADOR.visita_atrasada;
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Acompanhamento/ }));
    expect(screen.getByText(`Já preenchido pelo pedido de viagem: visita de ${curta(visita.data)}`)).toBeInTheDocument();
    // D22: a data é a do pedido de viagem, e não a de hoje.
    expect(screen.getByLabelText('Data')).toHaveValue(visita.data);
    await user.upload(screen.getByLabelText('+ Foto da visita'), new File(['x'], 'visita.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Visita registrada' })).toHaveFocus();
    // A visita conta no Indicador 3: 2 de 3 → 3 de 3, como o "67% → 100%" do desenho.
    const previa = screen.getByRole('region', { name: `Prévia do Indicador 3 · ${visita.nome}-${visita.uf}` });
    expect(previa).toHaveTextContent(/De● 67% \(vermelho\)→para● 100% \(verde\)/i);
    expect(screen.getByText(/^O cartão abriu a etapa seguinte:/)).toHaveTextContent(
      `O cartão abriu a etapa seguinte: 2º acompanhamento · compilação · formador · até ${curta(somarDiasUteisComFeriados(visita.data, prazoDaEtapaSeguinte('C', 0)))}.`,
    );
  });

  test('aberto direto (ou com F5), a 7.2 é a do coordenador: as 4 famílias e o "Fazer agora" do feedback', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador/registrar`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    const tipos = screen.getAllByRole('button', { name: /^(Formação|Acompanhamento|Avaliação|Articulação com a SME|Feedback)/ });
    expect(tipos).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Registrar esta' }));
    await user.type(screen.getByLabelText('Inscritos'), '20');
    await user.type(screen.getByLabelText('Presentes'), '18');
    await user.upload(screen.getByLabelText('+ Foto da lista ou print da sala'), foto);
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(await screen.findByRole('button', { name: 'Fazer agora' })).toBeInTheDocument();
  });

  test('D19: pelo "Abrir", a 7.2 é a porta do formador: a formação e o acompanhamento, sem o feedback', async () => {
    const user = userEvent.setup();
    await abrirComoFormador();
    const tipos = screen.getAllByRole('button', { name: /^(Formação|Acompanhamento|Avaliação|Articulação com a SME|Feedback)/ });
    expect(tipos.map((b) => b.textContent)).toEqual(['AFormaçãopresencial, híbrida ou remota', 'CAcompanhamentovisita, compilação, relatório']);
    // A etapa dele no cartão C é a compilação (Z5).
    await user.click(screen.getByRole('button', { name: /^Acompanhamento/ }));
    expect(screen.getByText(/^Etapa 2 de 3 · formador · até /)).toBeInTheDocument();
  });

  test('B: as 3 frases do feedback ficam no registro', async () => {
    const user = userEvent.setup();
    const gravar = vi.spyOn(registro, 'registrarAtividade');
    await abrir();
    await user.click(screen.getByRole('button', { name: 'Registrar esta' }));
    await user.type(screen.getByLabelText('Inscritos'), '20');
    await user.type(screen.getByLabelText('Presentes'), '18');
    await user.upload(screen.getByLabelText('+ Foto da lista ou print da sala'), foto);
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    await user.click(await screen.findByRole('button', { name: 'Fazer agora' }));
    await user.type(screen.getByLabelText('O que funcionou'), 'A turma participou.');
    await user.type(screen.getByLabelText('O que ajustar'), ' Mais tempo para a prática. ');
    await user.type(screen.getByLabelText('Encaminhamento (opcional)'), 'Retomar na próxima.');
    await user.click(screen.getByRole('button', { name: 'Salvar · 3 min' }));
    await screen.findByRole('heading', { level: 3, name: 'Feedback registrado.' });
    const doFeedback = gravar.mock.calls.find(([, acao]) => acao.familia === 'B')!;
    expect(doFeedback[2].evidencia).toBe('A turma participou. · Mais tempo para a prática. · Retomar na próxima.');
  });

  test('D26: "Houve ocorrência?" na ficha grava a ocorrência e diz que a gestora de referência foi avisada', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: 'Registrar esta' }));
    await user.type(screen.getByLabelText('Inscritos'), '20');
    await user.type(screen.getByLabelText('Presentes'), '20');
    await user.upload(screen.getByLabelText('+ Foto da lista ou print da sala'), foto);
    await user.click(screen.getByRole('checkbox', { name: 'Houve ocorrência?' }));
    await user.click(screen.getByRole('radio', { name: /Reclamação/ }));
    await user.type(screen.getByLabelText('Descrição'), 'Professores reclamaram do horário.');
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    const gestora = DADOS.pessoas.find((p) => p.id === PREVISTA.gestora_referencia)!.nome;
    expect(await screen.findByText(`Ocorrência registrada (reclamação), com a origem "ficha do coordenador". A gestora de referência, ${gestora}, foi avisada.`)).toBeInTheDocument();
  });

  test('T7.2-07: a família E abre a mesma ficha E da Tela 7.0, com o município novo', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Articulação com a SME/ }));
    const novo = HISTORIA_DO_COORDENADOR.municipio_novo;
    const [inicio] = registro.iniciosEmAndamento(DADOS, { coordenador: DEMO });
    const acaoE = inicio!.contatoFeito === null ? inicio!.contato : inicio!.articulacao;
    // Como nas fichas A, C e D: "[ação] · [município]" no título, e o nome da ficha só para o leitor de tela.
    expect(
      screen.getByRole('heading', { level: 3, name: `Ficha E · Articulação com a SME: ${registro.nomeNoPlano(acaoE)} · ${novo.nome}-${novo.uf}` }),
    ).toHaveFocus();
    expect(screen.getByRole('link', { name: 'ver o caminho de início' })).toHaveAttribute('href', expect.stringContaining('/coordenador/inicio/'));
    expect(screen.getByLabelText('Tipo *')).toHaveDisplayValue('Reunião de articulação');
    // Depois da ficha E, a legenda acende a confirmação e chama o passo 2 de "Ficha E".
    await user.type(screen.getByLabelText('Início do trabalho em sala com o material *'), '2027-02-08');
    await user.click(screen.getByRole('button', { name: 'Registrar e gerar o plano' }));
    await screen.findByRole('heading', { level: 3, name: 'Reunião de articulação registrada. O plano do município foi gerado.' });
    const legenda = within(screen.getByRole('list', { name: 'Passos do registro' })).getAllByRole('listitem');
    expect(legenda.map((l) => l.textContent)).toEqual(['1Escolher o que registrar', '2Ficha E · Articulação com a SME', '3Confirmação com efeito no ciclo', '4Ficha B · Feedback em 3 frases']);
    expect(legenda[2]).toHaveAttribute('aria-current', 'step');
  });

  test('N49: `?acao=` abre a ficha da ação; o feedback (B) de uma formação feita abre direto a ficha B', async () => {
    const b = DADOS.acoes_plano.find((a) => a.coordenador === DEMO && a.familia === 'B' && a.situacao !== 'concluida' && DADOS.registros.some((r) => r.coordenador === DEMO && r.acao === a.acao - 1 && r.municipio === a.municipio))!;
    await abrir(`${R}/coordenador/registrar?acao=${b.id}`);
    expect(screen.getByRole('button', { name: 'Salvar · 3 min' })).toBeInTheDocument();
  });

  test('N49 e F-8: o feedback pelo `?acao=` é o da formação deste ano; sem ela feita, a ficha B não abre', async () => {
    const ano = DADOS.ciclo_atual.slice(0, 4);
    const feedbackDe = (nome: string) => {
      const m = DADOS.municipios.find((x) => x.nome === nome)!;
      return { m, b: DADOS.acoes_plano.find((a) => a.coordenador === DEMO && a.municipio === m.id && a.familia === 'B' && a.situacao !== 'concluida' && a.data_planejada.startsWith(ano))! };
    };
    const canarana = feedbackDe('Canarana');
    const formacao = DADOS.acoes_plano
      .filter((a) => a.coordenador === DEMO && a.municipio === canarana.m.id && registro.feedbackDa(a.acao) === canarana.b.acao && a.data_planejada <= canarana.b.data_planejada)
      .sort((x, y) => y.data_planejada.localeCompare(x.data_planejada))[0]!;
    const feita = DADOS.registros.find((r) => r.acao_plano === formacao.id)!;
    expect(feita.data.startsWith(ano)).toBe(true);
    await abrir(`${R}/coordenador/registrar?acao=${canarana.b.id}`);
    expect(screen.getByText(`${canarana.m.nome}-${canarana.m.uf} · formação de ${curta(feita.data)}`)).toBeInTheDocument();
    cleanup();
    // Cianorte: a formação deste ano está atrasada; a do ano passado não abre o feedback deste.
    const cianorte = feedbackDe(HISTORIA_DO_COORDENADOR.formacao_atrasada.nome);
    await abrir(`${R}/coordenador/registrar?acao=${cianorte.b.id}`);
    expect(screen.getByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar · 3 min' })).not.toBeInTheDocument();
    // O "Registrar" da 7.1 não leva a outro lugar sem aviso.
    expect(screen.getByText(/o feedback abre depois que a formação for registrada\./)).toBeInTheDocument();
  });

  test('N49 e Z5: o `?acao=` de uma etapa do formador (a compilação) não abre a ficha de outra atividade', async () => {
    const doCoordenador = new Set(atividadesARegistrar(DADOS, DEMO, 'coordenador').map((x) => x.acao.id));
    const compilacao = proximasAcoes(DADOS, DEMO).find((a) => a.familia === 'C' && !doCoordenador.has(a.id))!;
    expect(compilacao).toBeDefined();
    await abrir(`${R}/coordenador/registrar?acao=${compilacao.id}`);
    expect(screen.getByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar · 2 min' })).not.toBeInTheDocument();
    expect(screen.getByText(/esta atividade não é sua para registrar, ou ainda não abriu\./)).toBeInTheDocument();
  });

  test('ficha E: o `?acao=` abre o município pedido; pela família, com dois inícios, a pessoa escolhe qual', async () => {
    const user = userEvent.setup();
    const { dados, outro, articulacao } = comDoisInicios();
    const abrirCom = async (rota: string): Promise<void> => {
      renderTelaSemaforo(rota, dados);
      await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    };
    const titulo = { level: 3, name: new RegExp(`· ${outro.nome}-${outro.uf}$`) } as const;
    await abrirCom(`${R}/coordenador/registrar?acao=${articulacao}`);
    expect(screen.getByRole('heading', titulo)).toBeInTheDocument();
    expect(screen.queryByLabelText('Atividade')).not.toBeInTheDocument();
    cleanup();
    await abrirCom(`${R}/coordenador/registrar`);
    await user.click(screen.getByRole('button', { name: /^Articulação com a SME/ }));
    const atividade = screen.getByLabelText('Atividade');
    expect(within(atividade).getAllByRole('option')).toHaveLength(2);
    // Sem o prazo na opção (cortado no celular): ele vem embaixo, como descrição da lista.
    expect(within(atividade).getAllByRole('option').every((o) => !o.textContent.includes('até'))).toBe(true);
    expect(atividade).toHaveAccessibleDescription(/^Prazo: até \d{2}\/\d{2}$/);
    await user.selectOptions(atividade, within(atividade).getByRole('option', { name: new RegExp(outro.nome) }));
    expect(screen.getByRole('heading', titulo)).toBeInTheDocument();
  });

  test('WCAG 2.4.6: na ficha E, o aviso da ocorrência fica num parágrafo, fora do título da tela final', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Articulação com a SME/ }));
    await user.type(screen.getByLabelText('Início do trabalho em sala com o material *'), '2027-02-08');
    await user.click(screen.getByRole('checkbox', { name: 'Houve ocorrência?' }));
    await user.click(screen.getByRole('radio', { name: /Leve/ }));
    await user.type(screen.getByLabelText('Descrição'), 'A SME pediu outra data.');
    await user.click(screen.getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Reunião de articulação registrada. O plano do município foi gerado.' })).toBeInTheDocument();
    expect(screen.getByText(/^Ocorrência registrada \(leve\)/).tagName).toBe('P');
  });

  test('D22: a visita reprogramada abre com a data nova; fora do ciclo, a data volta para hoje e a frase do pedido de viagem some', async () => {
    const visita = atividadesARegistrar(DADOS, DEMO, 'coordenador', 'C').find((x) => x.etapa === 0 && x.cartao?.pre_preenchida_por === 'pedido_de_viagem')!;
    const inicioDoCiclo = periodoDoCiclo(DADOS.ciclo_atual).inicio;
    const com = (mudar: Partial<AcaoPlano>): DadosSemaforo => ({ ...DADOS, acoes_plano: DADOS.acoes_plano.map((a) => (a.id === visita.acao.id ? { ...a, ...mudar } : a)) });
    const reprogramada = somarDiasUteisComFeriados(inicioDoCiclo, 3);
    renderTelaSemaforo(`${R}/coordenador/registrar?acao=${visita.acao.id}`, com({ data_planejada: '2026-01-05', reprogramada_para: reprogramada }));
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    expect(screen.getByLabelText('Data')).toHaveValue(reprogramada);
    expect(screen.getByText(`Já preenchido pelo pedido de viagem: visita de ${curta(reprogramada)}`)).toBeInTheDocument();
    cleanup();
    renderTelaSemaforo(`${R}/coordenador/registrar?acao=${visita.acao.id}`, com({ data_planejada: '2026-01-05' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    expect(screen.getByLabelText(/^Data/)).toHaveValue(DADOS.data_referencia);
    expect(screen.queryByText(/Já preenchido pelo pedido de viagem/)).not.toBeInTheDocument();
  });
});
