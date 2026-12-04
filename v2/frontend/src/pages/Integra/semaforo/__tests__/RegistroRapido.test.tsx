/**
 * Tela 7.2 · Registro rápido da atividade, no celular (i4 p10; checklist T7.2-01 a T7.2-07 e N51 a N55 do adendo de
 * 03/12 da especificação de fidelidade): escolher, ficha A, confirmação com o efeito no Indicador 3, ficha B.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo } from '../dados';
import { coordenadorComMaisMunicipios } from '../registroDoCoordenador';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const CANARANA = DADOS.municipios.find((m) => m.nome === DEMONSTRACAO_DO_COORDENADOR.previsto_hoje.nome)!;
const DEMO = coordenadorComMaisMunicipios(DADOS.municipios);

async function abrir(rota = `${R}/coordenador/registrar`): Promise<void> {
  renderTelaSemaforo(rota, DADOS);
  await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
}

const foto = new File(['x'], 'lista.jpg', { type: 'image/jpeg' });

describe('Tela 7.2 · Registro rápido da atividade', () => {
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
    expect(previa).toHaveTextContent('De● 50%→para● 100%');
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

  test('T7.2-07: a família E abre a mesma ficha E da Tela 7.0, com o município novo', async () => {
    const user = userEvent.setup();
    await abrir();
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

  test('N49: `?acao=` abre a ficha da ação; o feedback (B) de uma formação feita abre direto a ficha B', async () => {
    const b = DADOS.acoes_plano.find((a) => a.coordenador === DEMO && a.familia === 'B' && a.situacao !== 'concluida' && DADOS.registros.some((r) => r.coordenador === DEMO && r.acao === a.acao - 1 && r.municipio === a.municipio))!;
    await abrir(`${R}/coordenador/registrar?acao=${b.id}`);
    expect(screen.getByRole('button', { name: 'Salvar · 3 min' })).toBeInTheDocument();
  });
});
