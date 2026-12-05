/**
 * Semáforo — Tela 10, Pesquisa de satisfação no celular (desenho V3 p. 11; PR K, itens T10-01 a T10-07 e N45). DADOS
 * SIMULADOS. O link (`?link=`) já sabe o município, o ciclo e o articulador; a pesquisa anda em 4 passos e 7 telas, e a
 * cor do município é recalculada na hora no estado da sessão, sem que quem responde a veja.
 */
import type { JSX } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { cicloAnterior } from '../calendario';
import { avaliarMunicipio, envioDaPesquisa, gerarDadosSemaforo } from '../dados';
import { articuladoresDe, tokenDoLink } from '../linkDaPesquisa';
import { PerfilContext, perfilPorChave, type ChavePerfil } from '../navegacao';
import PesquisaArticulador, { DemonstracaoDaPesquisa } from '../PesquisaArticulador';
import { prazoDaPesquisa, somarDias } from '../regras';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();

/**
 * Um município verde (em vigor e sugerido) que recebeu o link (B1b: envio registrado) e ainda não respondeu no ciclo: o
 * ponto de partida.
 */
const VERDE = (() => {
  const m = DADOS.municipios.find((x) => {
    const s = avaliarMunicipio(DADOS, x.id);
    const respondeu = DADOS.respostas.some((r) => r.municipio === x.id && r.ciclo === DADOS.ciclo_atual);
    const enviado = envioDaPesquisa(DADOS, x.id, DADOS.ciclo_atual) !== null;
    return enviado && !respondeu && s.cor_vigente === 'verde' && s.ciclos.at(-1)?.resultado.cor === 'verde';
  });
  if (!m) throw new Error('sem município verde');
  return m;
})();
const NOME = `${VERDE.nome}-${VERDE.uf}`;
const ENVIO = envioDaPesquisa(DADOS, VERDE.id, DADOS.ciclo_atual)!;
const PRAZO = prazoDaPesquisa(ENVIO);
const brasil = (data: string): string => data.split('-').reverse().join('/');
const ARTICULADOR = articuladoresDe(VERDE)[0]!;
const LINK = tokenDoLink({ ciclo: DADOS.ciclo_atual, municipio: VERDE.id, articulador: ARTICULADOR });
const VENCIDO = tokenDoLink({ ciclo: cicloAnterior(DADOS.ciclo_atual), municipio: VERDE.id, articulador: ARTICULADOR });

/** Lê do estado da sessão a cor sugerida do município e quantas respostas ele tem no ciclo. */
function Sonda(): JSX.Element {
  const { dados, situacoes } = useSemaforoDemo();
  const resultado = situacoes.find((x) => x.municipio === VERDE.id)?.ciclos.at(-1)?.resultado;
  const respostas = dados.respostas.filter((r) => r.municipio === VERDE.id && r.ciclo === dados.ciclo_atual).length;
  return (
    <output aria-label="Sonda">
      {resultado?.cor} | {respostas}
    </output>
  );
}

function Endereco(): JSX.Element {
  const { search } = useLocation();
  return <output aria-label="Endereço">{search}</output>;
}

/** O Voltar do navegador (ou do Android): uma volta no histórico. */
function VoltarDoNavegador(): JSX.Element {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      Voltar do navegador
    </button>
  );
}

/** Só o perfil dos articuladores chega à rota da pesquisa (`perfilDaRota`); a faixa da demonstração vem junto. */
function renderizar(busca = `?link=${LINK}`, perfil: ChavePerfil = 'articulador', hoje?: string): void {
  render(
    <MemoryRouter initialEntries={['/integra/semaforo', `/integra/semaforo/pesquisa${busca}`]} initialIndex={1}>
      <SemaforoDemoProvider dados={hoje ? { ...DADOS, data_referencia: hoje } : undefined}>
        <PerfilContext.Provider value={{ perfil: perfilPorChave(perfil), escolher: () => undefined, gestoraDaDemo: null, escolherGestora: () => undefined }}>
          <DemonstracaoDaPesquisa />
          <PesquisaArticulador />
          <Sonda />
          <Endereco />
          <VoltarDoNavegador />
        </PerfilContext.Provider>
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
}

const sonda = (): HTMLElement => screen.getByRole('status', { name: 'Sonda' });
const botao = (nome: string): HTMLElement => screen.getByRole('button', { name: nome });
const progresso = (): HTMLElement => screen.getByRole('progressbar', { name: 'Progresso da pesquisa' });
const pergunta = (n: number): HTMLElement => screen.getByRole('group', { name: new RegExp(`^Pergunta ${n} de 6 `) });

/** Passo 1: a função (obrigatória) e "Começar". */
async function comecar(user: UserEvent): Promise<void> {
  await user.selectOptions(screen.getByLabelText('Sua função'), 'Secretário(a)');
  await user.click(botao('Começar'));
}

/** Passo 2 e 3: a mesma nota nos 6 itens, tela a tela, e a nota de recomendação. */
async function responderNotas(user: UserEvent, item: string, nps: string): Promise<void> {
  for (const tela of [[1], [2, 3], [4, 5], [6]]) {
    for (const n of tela) await user.click(within(pergunta(n)).getByLabelText(item));
    await user.click(botao('Próxima'));
  }
  await user.click(within(screen.getByRole('group', { name: /recomendaria/ })).getByLabelText(nps));
  await user.click(botao('Próxima'));
}

describe('Semáforo — Tela 10, Pesquisa de satisfação no celular', { timeout: 20000 }, () => {
  test('T10-03: o link já sabe o município e o ciclo; o passo 1 pede só a função e o nome, com o consentimento', async () => {
    renderizar();
    expect(await screen.findByText(`${NOME} · Ciclo 4 · 2026`)).toHaveClass('font-bold');
    expect(screen.getByText('Leva cerca de 3 minutos. Sua identificação é opcional.')).toBeInTheDocument();
    const funcao = screen.getByLabelText('Sua função');
    expect(funcao).toHaveValue('');
    expect(within(funcao).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Escolha a sua função',
      'Diretor(a) de ensino',
      'Técnico(a) que acompanha os projetos',
      'Secretário(a)',
    ]);
    expect(screen.getByLabelText('Nome (opcional)')).toHaveAttribute('autocomplete', 'name');
    // O consentimento do V3, ligado ao botão "Começar".
    expect(botao('Começar')).toHaveAccessibleDescription('Ao continuar, você concorda com o uso das respostas para o acompanhamento da parceria.');
    // A pesquisa não pergunta o município: ele vem do link.
    expect(screen.getByRole('button', { name: 'Começar' }).closest('form')!.querySelector('#pesquisa-municipio')).toBeNull();
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 1 de 7');
    expect(screen.getByText('Identificação')).toBeInTheDocument();
  });

  test('T10-02 e G9: quem responde na versão real, o ciclo e o prazo ficam na faixa da demonstração, com a escolha do link', async () => {
    renderizar();
    const faixa = (await screen.findByText(/Na versão real, esta tela é só de quem responde/)).parentElement!;
    expect(faixa).toHaveTextContent(/diretor\(a\) de ensino, técnico\(a\) que acompanha os projetos ou secretário\(a\)/);
    expect(faixa).toHaveTextContent(/sem passar pelo coordenador/);
    expect(faixa).toHaveTextContent(
      `Ciclo 4 · 2026 (20/10/2026 a 02/01/2027) · link enviado pela gestora de referência em ${brasil(ENVIO)} · prazo para responder: ${brasil(PRAZO)} (10 dias) · hoje: 07/12/2026`,
    );
    expect(screen.getByLabelText('Município do link')).toHaveValue(String(VERDE.id));
    const link = screen.getByLabelText('Link de quem responde');
    expect(link).toHaveValue(LINK);
    expect(within(link).getAllByRole('option').at(-1)).toHaveTextContent(`${ARTICULADOR} · Ciclo 3 · 2026 (expirado)`);
  });

  test('V3 p. 11: o título do fluxo e os 3 selos ficam fora do celular; o Z5 explica o que vem depois do envio', async () => {
    renderizar();
    const titulo = await screen.findByRole('heading', { level: 2, name: 'Fluxo da pesquisa no celular' });
    expect(titulo.parentElement).toHaveTextContent('Fluxo da pesquisa no celularsem loginlink ou QR Code enviado pela gestoraprazo de 10 dias');
    expect(screen.getByText(/Depois do envio:/).closest('p')).toHaveTextContent(
      'Depois do envio: tela de agradecimento; o link expira e não aceita segunda resposta. Para o sistema, o município “respondeu” quando ao menos um articulador responde no prazo.',
    );
  });

  test('sem link no endereço, abre o primeiro link aberto e o põe no endereço', async () => {
    renderizar('');
    await screen.findByText(/-[A-Z]{2} · Ciclo 4 · 2026$/);
    expect(screen.getByRole('status', { name: 'Endereço' }).textContent).toMatch(/^\?link=2026\.4-\d+-[A-Z]$/);
  });

  test('WCAG 3.3.1: "Começar" sem a função marca o campo, diz o que falta e põe o foco nele, sem avançar', async () => {
    const user = userEvent.setup();
    renderizar();
    await user.click(await screen.findByRole('button', { name: 'Começar' }));
    const funcao = screen.getByLabelText('Sua função');
    expect(funcao).toHaveFocus();
    expect(funcao).toHaveAttribute('aria-invalid', 'true');
    expect(funcao).toHaveAccessibleDescription('Escolha a sua função.');
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 1 de 7');
    await user.selectOptions(funcao, 'Diretor(a) de ensino');
    expect(funcao).not.toHaveAttribute('aria-invalid');
  });

  test('T10-04 e A13: uma ou duas perguntas por tela, com a 2 e a 3 juntas, o contador e a barra andando a cada tela', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    await comecar(user);
    // N45: o foco vai para o começo da tela nova.
    expect(pergunta(1)).toHaveFocus();
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 2 de 7');
    expect(screen.getByText('Seis itens de 1 a 4')).toBeInTheDocument();
    await user.click(within(pergunta(1)).getByLabelText('4'));
    await user.click(botao('Próxima'));
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-describedby'))).toHaveLength(2);
    expect(pergunta(2)).toHaveAccessibleName('Pergunta 2 de 6 As formações têm qualidade e são pertinentes à rede.');
    expect(pergunta(3)).toHaveAccessibleName('Pergunta 3 de 6 O coordenador está presente, disponível e se comunica bem.');
    expect(pergunta(2)).toHaveFocus();
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 3 de 7');
  });

  test('os 6 itens perguntam o que o V2 (p. 7) pergunta, na ordem dele, com a escala de 1 a 4 e "discordo" e "concordo" nas pontas', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    await comecar(user);
    const frases = [
      'O cronograma acordado é cumprido.',
      'As formações têm qualidade e são pertinentes à rede.',
      'O coordenador está presente, disponível e se comunica bem.',
      'A parceria apoia a rede nas avaliações internas.',
      'Os professores usam as coleções e os materiais em sala.',
      'Percebemos avanço nas aprendizagens.',
    ];
    for (const tela of [[1], [2, 3], [4, 5], [6]]) {
      for (const n of tela) {
        const grupo = pergunta(n);
        expect(grupo).toHaveAccessibleName(`Pergunta ${n} de 6 ${frases[n - 1]}`);
        const radios = within(grupo).getAllByRole('radio');
        expect(radios.map((r) => r.getAttribute('value'))).toEqual(['1', '2', '3', '4']);
        // WCAG 3.3.2: o leitor de tela ouve a escala na descrição; "discordo" e "concordo" ficam só para a vista.
        expect(grupo).toHaveAccessibleDescription('Marque de 1 a 4: 1 = discordo, 4 = concordo.');
        expect(within(grupo).getByText('discordo').parentElement).toHaveAttribute('aria-hidden', 'true');
        // T10-04: o botão do tamanho do dedo, no mínimo 44 × 44 px.
        expect(within(grupo).getByText('4', { selector: 'span' })).toHaveClass('min-h-11', 'min-w-11');
        await user.click(within(grupo).getByLabelText('3'));
      }
      await user.click(botao('Próxima'));
    }
    expect(screen.getByText('Nota de recomendação')).toBeInTheDocument();
  });

  test('WCAG 3.3.1: "Próxima" com pergunta sem resposta marca a que falta e põe o foco no primeiro botão dela', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    await comecar(user);
    await user.click(within(pergunta(1)).getByLabelText('2'));
    await user.click(botao('Próxima'));
    await user.click(within(pergunta(3)).getByLabelText('4'));
    await user.click(botao('Próxima'));
    expect(pergunta(2)).toHaveAccessibleDescription(/Falta responder esta pergunta\./);
    expect(pergunta(3)).not.toHaveAccessibleDescription(/Falta responder/);
    const primeiro = within(pergunta(2)).getByLabelText('1');
    expect(primeiro).toHaveFocus();
    expect(primeiro).toHaveAttribute('aria-invalid', 'true');
    await user.click(within(pergunta(2)).getByLabelText('3'));
    expect(pergunta(2)).not.toHaveAccessibleDescription(/Falta responder/);
  });

  test('WCAG 3.3.1 e 4.1.3: quando o foco chega ao campo recusado, o aviso de erro já existe (o leitor de tela ouve o motivo)', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    const vistos: { id: string; invalido: string | null; descricao: string; avisos: number }[] = [];
    const ouvir = (e: FocusEvent): void => {
      const alvo = e.target as HTMLElement;
      if (!alvo.id) return;
      const grupo = alvo.closest('fieldset');
      vistos.push({
        id: alvo.id,
        invalido: alvo.getAttribute('aria-invalid'),
        descricao: (grupo ?? alvo).getAttribute('aria-describedby') ?? '',
        avisos: document.querySelectorAll('[id$="-erro"]').length,
      });
    };
    document.addEventListener('focusin', ouvir);
    try {
      await user.click(botao('Começar'));
      expect(vistos.find((v) => v.id === 'pesquisa-funcao')).toMatchObject({ invalido: 'true', avisos: 1 });
      await comecar(user);
      await user.click(botao('Próxima'));
      const item = vistos.find((v) => v.id === 'pesquisa-item-1-1');
      expect(item).toMatchObject({ invalido: 'true', avisos: 1 });
      expect(item!.descricao).toContain('pesquisa-item-1-erro');
      for (const tela of [[1], [2, 3], [4, 5], [6]]) {
        for (const n of tela) await user.click(within(pergunta(n)).getByLabelText('4'));
        await user.click(botao('Próxima'));
      }
      await user.click(botao('Próxima'));
      expect(vistos.find((v) => v.id === 'pesquisa-nps-0')).toMatchObject({ invalido: 'true', avisos: 1 });
    } finally {
      document.removeEventListener('focusin', ouvir);
    }
  });

  test('T10-05: a recomendação de 0 a 10, obrigatória, com as pontas explicadas', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    await comecar(user);
    for (const tela of [[1], [2, 3], [4, 5], [6]]) {
      for (const n of tela) await user.click(within(pergunta(n)).getByLabelText('4'));
      await user.click(botao('Próxima'));
    }
    const grupo = screen.getByRole('group', { name: 'Recomendação De 0 a 10, quanto recomendaria a parceria com a Aprender Editora?' });
    expect(grupo).toHaveFocus();
    expect(within(grupo).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(grupo).toHaveAccessibleDescription('0 = nada provável 10 = muito provável');
    // V3 p. 11: a legenda numa linha só, à esquerda, e não nas duas pontas.
    expect(document.getElementById('pesquisa-nps-nota')).not.toHaveClass('justify-between');
    // WCAG 1.4.10: a 320 px, os 11 botões cabem em 6 colunas sem se cruzar; o botão encolhe só aqui (os de 1 a 4 seguem
    // com 44 px).
    const botaoDaNota = within(grupo).getByText('10', { selector: 'span' });
    expect(botaoDaNota).toHaveClass('min-h-11', 'min-w-0', 'w-full');
    expect(botaoDaNota).not.toHaveClass('min-w-11');
    await user.click(botao('Próxima'));
    expect(grupo).toHaveAccessibleDescription(/Falta a nota de recomendação\./);
    expect(within(grupo).getByLabelText('0')).toHaveFocus();
  });

  test('T10-06 e T10-07: a última pergunta é aberta e opcional; o envio muda a cor na hora, e quem responde vê só o agradecimento', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    expect(sonda()).toHaveTextContent(/^verde \| 0$/);
    await comecar(user);
    await responderNotas(user, '1', '0');
    expect(screen.getByText('Última pergunta')).toHaveFocus();
    expect(screen.getByLabelText('O que precisamos melhorar com urgência?')).toHaveAccessibleDescription('Resposta aberta, opcional.');
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 7 de 7');
    await user.type(screen.getByLabelText('O que precisamos melhorar com urgência?'), 'As formações não acontecem.');
    await user.click(botao('Enviar respostas'));

    expect(sonda()).toHaveTextContent(/^vermelho \| 1$/);
    // A mensagem de fim é um título: quem navega por títulos chega a ela.
    const obrigado = screen.getByRole('heading', { level: 3, name: 'Obrigado! Sua resposta foi registrada.' });
    expect(obrigado).toHaveFocus();
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 7 de 7');
    expect(screen.queryByRole('button', { name: 'Enviar respostas' })).toBeNull();
    expect(screen.getByText(/^Depois do envio$/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/em vigor|Cor sugerida|piorou/);
  });

  test('T10-07: o link usado mostra "já respondida" (uma resposta por link); outro articulador do município ainda responde', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    await comecar(user);
    await responderNotas(user, '4', '9');
    await user.click(botao('Enviar respostas'));
    const link = screen.getByLabelText('Link de quem responde');
    expect(within(link).getByRole('option', { selected: true })).toHaveTextContent(`${ARTICULADOR} · Ciclo 4 · 2026 (já respondeu)`);
    // Abrir o mesmo link de novo (outro link e volta).
    await user.selectOptions(link, VENCIDO);
    await user.selectOptions(link, LINK);
    expect(screen.getByText('Esta pesquisa já foi respondida.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Começar' })).toBeNull();
  });

  test('T10-07: o link do ciclo anterior expirou, com a data do prazo dele', async () => {
    renderizar(`?link=${VENCIDO}`);
    expect(await screen.findByText('Este link expirou.')).toBeInTheDocument();
    expect(screen.getByText(/aceitava respostas até/)).toHaveTextContent(/A pesquisa do Ciclo 3 · 2026 aceitava respostas até \d\d\/\d\d\/2026\./);
    expect(screen.queryByRole('button', { name: 'Começar' })).toBeNull();
    // Nada foi enviado: sem barra cheia e sem a legenda "Depois do envio".
    expect(screen.getByRole('heading', { level: 3, name: 'Este link expirou.' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/^Depois do envio$/)).toBeNull();
  });

  test('T10-07: o link do ciclo atual expirou no fim do prazo do município (10 dias depois do envio dele)', async () => {
    renderizar(`?link=${LINK}`, 'articulador', somarDias(PRAZO, 1));
    expect(await screen.findByText('Este link expirou.')).toBeInTheDocument();
    expect(screen.getByText(/aceitava respostas até/)).toHaveTextContent(`A pesquisa do Ciclo 4 · 2026 aceitava respostas até ${brasil(PRAZO)}.`);
  });

  test('sem link no endereço e com todos os links vencidos, diz que o link expirou (e não que não existe)', async () => {
    // B1b: o último envio atrasado é de 03/12, com o prazo em 13/12.
    renderizar('', 'articulador', '2026-12-14');
    expect(await screen.findByText('Este link expirou.')).toBeInTheDocument();
    expect(screen.queryByText('Link não encontrado.')).toBeNull();
  });

  test('o Voltar do navegador volta uma tela da pesquisa, com as respostas guardadas', async () => {
    const user = userEvent.setup();
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    await comecar(user);
    await user.click(within(pergunta(1)).getByLabelText('3'));
    await user.click(botao('Próxima'));
    expect(pergunta(2)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(`?link=${LINK}&tela=2`);
    await user.click(botao('Voltar do navegador'));
    expect(within(pergunta(1)).getByLabelText('3')).toBeChecked();
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 2 de 7');
    await user.click(botao('Voltar do navegador'));
    expect(screen.getByLabelText('Sua função')).toHaveValue('Secretário(a)');
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(`?link=${LINK}`);
  });

  test('o endereço com uma tela adiante, sem as respostas de antes (recarregar a página), começa da identificação', async () => {
    renderizar(`?link=${LINK}&tela=3`);
    expect(await screen.findByText(`${NOME} · Ciclo 4 · 2026`)).toBeInTheDocument();
    expect(progresso()).toHaveAttribute('aria-valuetext', 'tela 1 de 7');
  });

  test('o endereço com uma tela adiante é acertado sem entrada nova no histórico: o 1º Voltar sai da pergunta 1', async () => {
    const user = userEvent.setup();
    renderizar(`?link=${LINK}&tela=3`);
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(new RegExp(`^\\?link=${LINK}$`));
    await comecar(user);
    expect(pergunta(1)).toBeInTheDocument();
    await user.click(botao('Voltar do navegador'));
    expect(screen.getByLabelText('Sua função')).toHaveValue('Secretário(a)');
  });

  test('WCAG 1.4.11: a parte cheia da barra de progresso tem 3:1 contra o trilho (o verde do botão escolhido)', async () => {
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    expect(progresso().firstElementChild).toHaveStyle({ background: '#218743' });
  });

  test('V3 p. 11: a barra de progresso é uma tira separada da faixa do celular por uma linha branca', async () => {
    renderizar();
    await screen.findByText(`${NOME} · Ciclo 4 · 2026`);
    expect(progresso().previousElementSibling).toHaveTextContent('Pesquisa da parceria');
    expect(progresso()).toHaveClass('mt-0.5');
  });

  test('o link que não existe diz que não foi encontrado', async () => {
    renderizar('?link=2026.4-999999-A');
    expect(await screen.findByText('Link não encontrado.')).toBeInTheDocument();
  });

  test('seção 4.2: a moldura do celular só a partir de 640 px; abaixo, a pesquisa ocupa a tela', async () => {
    renderizar();
    const celular = (await screen.findByText('Pesquisa da parceria')).closest('.sem-pesquisa-celular')!;
    expect(celular).toHaveClass('w-full', 'sm:max-w-[23rem]', 'sm:border-[10px]', 'sm:rounded-[2.5rem]');
    expect(celular).not.toHaveClass('border-[10px]');
    // O botão de cada tela com 48 px de altura (T10-04).
    expect(botao('Começar')).toHaveStyle({ minHeight: '48px' });
  });

  test('V2 p. 4: o coordenador que cair na pesquisa também não vê a cor na escolha do município', async () => {
    renderizar(`?link=${LINK}`, 'coordenador');
    const municipio = await screen.findByLabelText('Município do link');
    expect(within(municipio).queryAllByRole('option', { name: /em vigor/ })).toHaveLength(0);
  });

  test('pela rota: o articulador entra sem barra, com a faixa no celular, o "Como ler" da p11 e sem a cor', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`/integra/semaforo/pesquisa?link=${LINK}`);
    await screen.findByRole('heading', { level: 1, name: 'Pesquisa de satisfação no celular' });
    expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
    expect(screen.getByText('Pesquisa da parceria').closest('.sem-pesquisa-celular')).not.toBeNull();
    expect(screen.getByLabelText('Ver como')).toHaveValue('articulador');
    const comoLer = screen.getByText('Como ler esta tela').closest('details')!;
    // O número da bolinha vem antes de cada item (enfeite, fora do nome lido).
    expect(within(comoLer).getAllByRole('listitem').map((li) => li.textContent?.slice(1))).toEqual([
      'Identificação: o link já sabe o município e o ciclo. A pessoa só informa a função, e o nome é opcional.',
      'Seis itens: uma ou duas perguntas por tela, botões grandes de 1 a 4 e contador de progresso.',
      'Recomendação: a nota de 0 a 10, com os extremos explicados.',
      'Campo aberto: o que precisa melhorar com urgência, e o envio.',
      'Depois do envio: agradecimento, link expirado e regra de “respondeu”.',
    ]);
    expect(comoLer).toHaveTextContent(/Menos atrito, mais resposta: a meta é 80% ou mais\./);
    await user.selectOptions(screen.getByLabelText('Sua função'), 'Secretário(a)');
    await user.click(botao('Começar'));
    await responderNotas(user, '1', '0');
    await user.click(botao('Enviar respostas'));
    expect(screen.getByText('Obrigado! Sua resposta foi registrada.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Abrir a ficha de / })).toBeNull();
  });
});
