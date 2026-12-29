/**
 * Tela 7.2 · Registro rápido da atividade, no celular (i4 p10; checklist T7.2-01 a T7.2-07 e N51 a N55 do adendo de
 * 03/12 da especificação de fidelidade): escolher, ficha A, confirmação com o efeito no Indicador 3, ficha B.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { AcessoContext, montarAcesso } from '../../../../contexts/AcessoContext';

import { coordenadorDaDemonstracao } from '../cicloDoCoordenador';
import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo } from '../dados';
import { somarDiasUteisComFeriados } from '../feriados';
import * as registro from '../registroDoCoordenador';
import { atividadesARegistrar, PRAZO_DA_ETAPA } from '../registroDoCoordenador';
import SemaforoRoutes from '../SemaforoRoutes';
import { POLICIES_DA_SPE } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const CANARANA = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.previsto_hoje.nome)!;
const DEMO = coordenadorDaDemonstracao(DADOS);

let navegar: NavigateFunction | undefined;
function Navegador(): null {
  navegar = useNavigate();
  return null;
}

/**
 * O endereço direto da 7.2 é a porta do formador (D19): o coordenador chega a ela pelo "Meu ciclo" (7.1). O teste entra
 * pela porta do coordenador e navega, como o menu "Registrar" e os links da 7.1 fazem.
 */
async function abrir(rota = `${R}/coordenador/registrar`, dados = DADOS): Promise<void> {
  render(
    <MemoryRouter initialEntries={[`${R}/coordenador`]}>
      <AcessoContext.Provider value={montarAcesso(POLICIES_DA_SPE, null)}>
        <Navegador />
        <Routes>
          <Route path="/integra/semaforo/*" element={<SemaforoRoutes dados={dados} />} />
        </Routes>
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
  await act(async () => navegar!(rota));
  await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
}

const foto = new File(['x'], 'lista.jpg', { type: 'image/jpeg' });
const curta = (data: string): string => data.slice(8, 10) + '/' + data.slice(5, 7);

afterEach(() => vi.restoreAllMocks());

describe('Tela 7.2 · Registro rápido da atividade', { timeout: 20000 }, () => {
  test('T7.2-01: a barra com "Registrar" ativo; a faixa do painel com os 3 selos e a faixa do celular com o ciclo e o dia', async () => {
    await abrir();
    expect(screen.getByText('Tela 7.2 · Coordenador e formador · No celular')).toBeInTheDocument();
    expect(screen.getByText('como registro o que fiz hoje em menos de 2 minutos?')).toBeInTheDocument();
    // O menu do coordenador continua (o "Registrar" dele leva aqui): sem ele, a 7.2 seria um beco sem saída.
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Registrar' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'Registrar no dia, pelo celular' })).toBeInTheDocument();
    for (const selo of ['até 2 minutos', 'uma evidência por atividade', 'sem textos longos']) expect(screen.getByText(selo)).toBeInTheDocument();
    expect(screen.getByText('Ciclo 4 · dia 49')).toBeInTheDocument();
    expect(screen.getByText(/Cada pessoa só vê a etapa que é sua\./)).toBeInTheDocument();
  });

  test('T7.2-02: o previsto para hoje e as famílias A, C, D e E (a B abre pela confirmação, F-8)', async () => {
    await abrir();
    const previsto = screen.getByRole('region', { name: 'Previsto para hoje' });
    expect(previsto).toHaveTextContent('Atividade de estudo remota');
    expect(previsto).toHaveTextContent(`${CANARANA.nome}-${CANARANA.uf} · 4 h/aula`);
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
    expect(screen.getByRole('heading', { level: 3, name: `Ficha A · Formação: Atividade de estudo · ${CANARANA.nome}-${CANARANA.uf}` })).toHaveFocus();
    expect(screen.getByText('Já preenchido pelo plano: remota · 4 h/aula')).toBeInTheDocument();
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
    const previa = screen.getByRole('region', { name: `Prévia do Indicador 3 · ${CANARANA.nome}-${CANARANA.uf}` });
    // WCAG 1.4.1: o nome da cor também é lido, e não só o número.
    expect(previa).toHaveTextContent(/De● 50% \(vermelho\)→para● 100% \(verde\)/i);
    const feedback = screen.getByRole('region', { name: 'Feedback aberto' });
    expect(feedback).toHaveTextContent('Prazo: 14/12 (5 dias úteis). Três frases curtas.');
    expect(screen.getByRole('link', { name: 'Voltar ao meu ciclo' })).toHaveAttribute('href', `${R}/coordenador`);
    await user.click(within(feedback).getByRole('button', { name: 'Fazer agora' }));
    expect(screen.getByText(`${CANARANA.nome}-${CANARANA.uf} · formação de 07/12`)).toBeInTheDocument();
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
    for (const campo of ['Data · hoje, 07/12', 'Inscritos', 'Presentes']) expect(screen.getByLabelText(campo)).toHaveAttribute('aria-required', 'true');
    const caixa = screen.getByRole('checkbox', { name: 'Houve ocorrência?' });
    expect(caixa).toHaveAttribute('aria-expanded', 'false');
    await user.click(caixa);
    expect(caixa).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(caixa.getAttribute('aria-controls')!)).toContainElement(screen.getByLabelText('Descrição'));
    await user.click(screen.getByRole('button', { name: 'Escolher outra atividade' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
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
      `O cartão abriu a etapa seguinte: ${registro.nomeDaAcao({ acao: insercao!.acao.acao + 1 })} · coordenador · até ${curta(somarDiasUteisComFeriados(DADOS.data_referencia, PRAZO_DA_ETAPA.D))}.`,
    );
  });

  test('Z5: na família C, a visita do coordenador abre a compilação para o formador (i4 p10, nota 5)', async () => {
    const user = userEvent.setup();
    // A visita atrasada do 2º acompanhamento de Guarapuava-PR (`HISTORIA_DO_COORDENADOR.visita_atrasada`).
    const [visita] = atividadesARegistrar(DADOS, DEMO, 'coordenador', 'C');
    await abrir();
    await user.click(screen.getByRole('button', { name: /^Acompanhamento/ }));
    // A visita vem do pedido de viagem (D22): o celular diz de quando ela é.
    expect(screen.getByText(`Já preenchido pelo pedido de viagem: visita de ${curta(visita!.acao.data_planejada)}`)).toBeInTheDocument();
    await user.upload(screen.getByLabelText('+ Foto da visita'), new File(['x'], 'visita.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Visita registrada' })).toBeInTheDocument();
    expect(screen.getByText(/^O cartão abriu a etapa seguinte:/)).toHaveTextContent(
      `O cartão abriu a etapa seguinte: ${registro.nomeDaAcao({ acao: visita!.acao.acao + 1 })} · formador · até ${curta(somarDiasUteisComFeriados(DADOS.data_referencia, PRAZO_DA_ETAPA.C))}.`,
    );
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
    const gestora = DADOS.pessoas.find((p) => p.id === CANARANA.gestora_referencia)!.nome;
    expect(await screen.findByText(`Ocorrência registrada (reclamação), com a origem "ficha do coordenador". A gestora de referência, ${gestora}, foi avisada.`)).toBeInTheDocument();
  });

  test('T7.2-07: a família E abre a ficha E, com o município novo', async () => {
    const user = userEvent.setup();
    // Na demonstração, o 1º contato está aberto: a reunião de articulação aparece depois dele.
    const [inicio] = registro.iniciosEmAndamento(DADOS, { coordenador: DEMO });
    const contato = { data: DADOS.data_referencia, canal: 'telefone' as const, com_quem: 'SME', resultado: 'sem_data' as const };
    await abrir(undefined, { ...DADOS, ...registro.registrarContato(DADOS, inicio!, contato, DADOS.data_referencia) });
    await user.click(screen.getByRole('button', { name: /^Articulação com a SME/ }));
    const novo = DEMONSTRACAO_DO_COORDENADOR.municipio_novo;
    expect(screen.getByRole('link', { name: 'ver o caminho de início' })).toHaveAttribute('href', expect.stringContaining('/coordenador/inicio/'));
    expect(screen.getByText(new RegExp(`${novo.nome}-${novo.uf}`))).toBeInTheDocument();
    expect(screen.getByLabelText('Tipo *')).toHaveDisplayValue('Reunião de articulação');
    // Depois da ficha E, a legenda acende a confirmação e chama o passo 2 de "Ficha E".
    await user.type(screen.getByLabelText('Início do trabalho em sala com o material *'), '2027-02-08');
    await user.click(screen.getByRole('button', { name: 'Registrar e gerar o plano' }));
    await screen.findByRole('heading', { level: 3, name: 'Reunião de articulação registrada. O plano do município foi gerado.' });
    const legenda = within(screen.getByRole('list', { name: 'Passos do registro' })).getAllByRole('listitem');
    expect(legenda.map((l) => l.textContent)).toEqual(['1Escolher o que registrar', '2Ficha E · Articulação com a SME', '3Confirmação com efeito no ciclo', '4Ficha B · Feedback em 3 frases']);
    expect(legenda[2]).toHaveAttribute('aria-current', 'step');
  });

  test('a ficha E não aceita a reunião de articulação antes do 1º contato', async () => {
    const user = userEvent.setup();
    const [inicio] = registro.iniciosEmAndamento(DADOS, { coordenador: DEMO });
    const contato = { data: DADOS.data_referencia, canal: 'telefone' as const, com_quem: 'SME', resultado: 'sem_data' as const };
    await abrir(undefined, { ...DADOS, ...registro.registrarContato(DADOS, inicio!, contato, DADOS.data_referencia) });
    await user.click(screen.getByRole('button', { name: /^Articulação com a SME/ }));
    await user.clear(screen.getByLabelText('Data *'));
    await user.type(screen.getByLabelText('Data *'), '2026-12-04');
    await user.type(screen.getByLabelText('Início do trabalho em sala com o material *'), '2027-02-08');
    await user.click(screen.getByRole('button', { name: 'Registrar e gerar o plano' }));
    expect(screen.getByLabelText('Data *')).toHaveAccessibleDescription('A data não pode ser antes de 07/12/2026 (o 1º contato).');
  });

  test('N49: `?acao=` abre a ficha da ação; o feedback (B) de uma formação feita abre direto a ficha B', async () => {
    const b = DADOS.acoes_plano.find((a) => a.coordenador === DEMO && a.familia === 'B' && a.situacao !== 'concluida' && DADOS.registros.some((r) => r.coordenador === DEMO && r.acao === a.acao - 1 && r.municipio === a.municipio))!;
    await abrir(`${R}/coordenador/registrar?acao=${b.id}`);
    expect(screen.getByRole('button', { name: 'Salvar · 3 min' })).toBeInTheDocument();
  });

  test('Ficha B pelo `?acao=`: a "formação de dd/mm" é a de 2026, e não a do ano anterior no mesmo município', async () => {
    const formacaoDe = (b: (typeof DADOS.acoes_plano)[number]) =>
      DADOS.acoes_plano.filter((a) => a.municipio === b.municipio && a.coordenador === DEMO && a.acao + 1 === b.acao && a.data_planejada <= b.data_planejada);
    const b = DADOS.acoes_plano.find(
      (a) =>
        a.coordenador === DEMO &&
        a.familia === 'B' &&
        a.situacao !== 'concluida' &&
        a.data_planejada.startsWith('2026') &&
        formacaoDe(a).length > 1 &&
        formacaoDe(a).every((f) => DADOS.registros.some((r) => r.acao_plano === f.id)),
    )!;
    expect(b).toBeDefined();
    const recente = formacaoDe(b).sort((x, y) => y.data_planejada.localeCompare(x.data_planejada))[0]!;
    const feita = DADOS.registros.find((r) => r.acao_plano === recente.id)!;
    await abrir(`${R}/coordenador/registrar?acao=${b.id}`);
    expect(screen.getByText(new RegExp(`formação de ${curta(feita.data)}`))).toBeInTheDocument();
  });

  test('`?acao=` de uma etapa que não é do coordenador (a compilação, do formador) cai no passo 1 com o aviso, sem abrir outra ficha', async () => {
    const minhas = new Set(atividadesARegistrar(DADOS, DEMO, 'coordenador').map((x) => x.acao.id));
    const outra = DADOS.acoes_plano.find((a) => a.coordenador === DEMO && (a.familia === 'C' || a.familia === 'D') && a.situacao !== 'concluida' && !minhas.has(a.id))!;
    expect(outra).toBeDefined();
    await abrir(`${R}/coordenador/registrar?acao=${outra.id}`);
    expect(screen.getByRole('heading', { level: 3, name: 'O que você fez hoje?' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent(/não está entre as que você registra agora/);
    expect(screen.queryByRole('button', { name: 'Salvar · 2 min' })).toBeNull();
  });

  test('D19: "Ver como Formador" com a Ficha B aberta recomeça a 7.2 no passo 1 (o feedback é só do coordenador)', async () => {
    const user = userEvent.setup();
    const b = DADOS.acoes_plano.find((a) => a.coordenador === DEMO && a.familia === 'B' && a.situacao !== 'concluida' && DADOS.registros.some((r) => r.coordenador === DEMO && r.acao === a.acao - 1 && r.municipio === a.municipio))!;
    await abrir(`${R}/coordenador/registrar?acao=${b.id}`);
    expect(screen.getByRole('button', { name: 'Salvar · 3 min' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Ver como'), 'formador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 3, name: 'O que você fez hoje?' });
    expect(screen.queryByRole('button', { name: 'Salvar · 3 min' })).toBeNull();
    // A legenda também não traz o passo do feedback, que não é dele.
    const passos = within(screen.getByRole('list', { name: 'Passos do registro' })).getAllByRole('listitem');
    expect(passos.map((p) => p.textContent)).toEqual(['1Escolher o que registrar', '2Ficha A · Formação', '3Confirmação com efeito no ciclo']);
  });

  test('i4 p10, celular 2: "Registrar esta" abre a ficha A sem o campo "Atividade"', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: 'Registrar esta' }));
    expect(screen.queryByLabelText('Atividade')).toBeNull();
  });
});
