/**
 * Semáforo — Tela 10, a pesquisa do articulador no celular (PR K; V3 p. 11 e V2 p. 7). DADOS SIMULADOS.
 *
 * A pessoa abre o link do articulador (na demonstração, escolhido na faixa de cima) e responde em 4 passos, 1 ou 2
 * perguntas por tela: identificação, os 6 itens de 1 a 4, a nota de recomendação e o campo aberto. Depois do envio,
 * o agradecimento; o link usado mostra "já respondido", e o de um ciclo passado, "link expirado".
 */
import type { JSX } from 'react';
import { MemoryRouter, useNavigationType } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { avaliarMunicipio, cicloAnterior, gerarDadosSemaforo } from '../dados';
import { articuladoresDe, caminhoDoLink, estadoDoLink, linksDoMunicipio, tokenDoLink } from '../linkDaPesquisa';
import { PerfilContext, perfilPorChave, RAIZ } from '../navegacao';
import { PARAMETROS_PADRAO } from '../parametros';
import PesquisaArticulador, { DemonstracaoDaPesquisa } from '../PesquisaArticulador';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { VISUAL_SEMAFORO } from '../../visual';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const CICLO = DADOS.ciclo_atual;

/** Um município verde, com dois articuladores, que ainda não respondeu no ciclo: o ponto de partida. */
const VERDE = (() => {
  const m = DADOS.municipios.find((x) => {
    const s = avaliarMunicipio(DADOS, x.id);
    const respondeu = DADOS.respostas.some((r) => r.municipio === x.id && r.ciclo === CICLO);
    return !respondeu && articuladoresDe(x).length > 1 && s.cor_vigente === 'verde' && s.ciclos.at(-1)?.resultado.cor === 'verde';
  });
  if (!m) throw new Error('sem município verde com dois articuladores');
  return m;
})();
const NOME = `${VERDE.nome}-${VERDE.uf}`;
const [ART_A, ART_B] = articuladoresDe(VERDE) as [string, string];
const LINK_A = { ciclo: CICLO, municipio: VERDE.id, articulador: ART_A };
/** Outro município cujo primeiro link ainda aguarda resposta. */
const OUTRO = DADOS.municipios.find((m) => m.id !== VERDE.id && estadoDoLink(DADOS, linksDoMunicipio(DADOS, m)[0]!, PARAMETROS_PADRAO) === 'aberto')!;

/** Lê do estado da sessão a cor do município, a média, o NPS e quantas respostas ele tem no ciclo. */
function Sonda(): JSX.Element {
  const { dados, situacoes } = useSemaforoDemo();
  const resultado = situacoes.find((x) => x.municipio === VERDE.id)?.ciclos.at(-1)?.resultado;
  const respostas = dados.respostas.filter((r) => r.municipio === VERDE.id && r.ciclo === dados.ciclo_atual).length;
  return (
    <output aria-label="Sonda">
      {resultado?.cor} | {resultado?.avaliacoes.slice(0, 2).map((a) => a.texto).join(' | ')} | {respostas}
    </output>
  );
}

/** Como a última navegação entrou no histórico: PUSH cria uma entrada; REPLACE troca a atual. */
function Navegacao(): JSX.Element {
  return <output aria-label="Navegação">{useNavigationType()}</output>;
}

/** A faixa da demonstração e a tela, como a rota monta, abertas no endereço dado. */
function renderizar(endereco = `${RAIZ}/pesquisa`): void {
  render(
    <MemoryRouter initialEntries={[endereco]}>
      <SemaforoDemoProvider>
        <PerfilContext.Provider value={{ perfil: perfilPorChave('articulador'), escolher: () => undefined }}>
          <DemonstracaoDaPesquisa />
          <PesquisaArticulador />
          <Sonda />
          <Navegacao />
        </PerfilContext.Provider>
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
}

const sonda = (): HTMLElement => screen.getByRole('status', { name: 'Sonda' });
const botao = (nome: string): HTMLElement => screen.getByRole('button', { name: nome });
const progresso = (): HTMLElement => screen.getByRole('progressbar', { name: 'Progresso da pesquisa' });

const escapar = (texto: string): string => texto.replace(/[()]/g, '\\$&');
/** O link do ciclo atual na faixa: "Articulador(a) A · aguarda resposta" (ou "· respondido"; o do celular, "(na tela)"). */
const linkDoArticulador = (articulador: string, estado = '(aguarda resposta|respondido)'): RegExp =>
  new RegExp(`^${escapar(articulador)} · ${estado}( \\(na tela\\))?$`);

/** Na demonstração, o link é escolhido na faixa: o município e, nele, o link de um articulador. */
async function abrirLink(user: UserEvent, articulador = ART_A): Promise<void> {
  await user.selectOptions(await screen.findByLabelText('Município do link'), String(VERDE.id));
  await user.click(screen.getByRole('link', { name: linkDoArticulador(articulador) }));
}

/** Passo 1: escolhe a função e começa. */
async function comecar(user: UserEvent): Promise<void> {
  await user.selectOptions(screen.getByLabelText('Sua função'), 'Secretário(a)');
  await user.click(botao('Começar'));
}

/** As perguntas de cada tela de itens, como no V3 p. 11 (o 2º celular junta a 2 e a 3): 1 | 2 e 3 | 4 e 5 | 6. */
const GRUPOS = [[1], [2, 3], [4, 5], [6]] as const;
/** Identificação, 4 telas de itens, recomendação e campo aberto. */
const TELAS = 7;

/** Pula as telas de itens com a mesma nota em todos. */
async function passarItens(user: UserEvent, item = '4'): Promise<void> {
  for (let tela = 0; tela < GRUPOS.length; tela++) {
    for (const grupo of screen.getAllByRole('radiogroup')) await user.click(within(grupo).getByRole('radio', { name: item }));
    await user.click(botao('Próxima'));
  }
}

/**
 * O que o leitor de tela encontra no campo no instante em que o foco chega: ele lê a descrição nesse momento e não a relê
 * quando ela aparece depois.
 */
function vigiarFoco(): { lido: () => { invalido: string | null; descricao: string | null } | null; parar: () => void } {
  let lido: { invalido: string | null; descricao: string | null } | null = null;
  const ouvir = (e: FocusEvent): void => {
    const alvo = e.target as HTMLElement;
    lido = { invalido: alvo.getAttribute('aria-invalid'), descricao: alvo.getAttribute('aria-describedby') };
  };
  document.addEventListener('focusin', ouvir);
  return { lido: () => lido, parar: () => document.removeEventListener('focusin', ouvir) };
}

/** Os 4 passos: a mesma nota nos 6 itens, a nota de recomendação e, se vier, o comentário. */
async function responderTudo(user: UserEvent, item: string, nps: string, comentario = ''): Promise<void> {
  await comecar(user);
  await passarItens(user, item);
  await user.click(within(screen.getByRole('radiogroup', { name: /recomendaria/ })).getByRole('radio', { name: nps }));
  await user.click(botao('Próxima'));
  if (comentario) await user.type(screen.getByLabelText(/O que precisamos melhorar/), comentario);
  await user.click(botao('Enviar respostas'));
}

describe('Semáforo — Tela 10, pesquisa no celular', { timeout: 30000 }, () => {
  test('T10-02: a faixa da demonstração explica o link, o ciclo e o prazo, e lista um link por articulador', async () => {
    const user = userEvent.setup();
    renderizar();
    expect(screen.getByText(/Na versão real, esta tela é só de quem responde/)).toHaveTextContent(/aba Pesquisas da Ficha/);
    expect(screen.getByText(/link enviado pela gestora de referência em/)).toHaveTextContent(
      'Ciclo 4 · 2026 (20/10/2026 a 02/01/2027) · link enviado pela gestora de referência em 01/12/2026 · prazo para responder: 15/12/2026 (10 dias úteis) · hoje: 07/12/2026',
    );
    // Sem link no endereço (a porta do perfil e o cartão do Mapa), abre o primeiro link aberto: o celular já vem no passo 1.
    expect(await screen.findByRole('button', { name: 'Começar' })).toBeInTheDocument();
    expect(screen.getByLabelText('Município do link')).not.toHaveValue('');
    expect(screen.queryByText(/Escolha, na faixa de cima/)).toBeNull();

    // Escolher o município abre o primeiro link dele, marcado na lista com "(na tela)".
    await user.selectOptions(screen.getByLabelText('Município do link'), String(VERDE.id));
    expect(await screen.findByRole('heading', { level: 3, name: `${NOME} · Ciclo 4` })).toBeInTheDocument();
    const links = within(screen.getByRole('list', { name: 'Links do município' })).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      ...articuladoresDe(VERDE).map((a) => `${a} · aguarda resposta${a === ART_A ? ' (na tela)' : ''}`),
      `${ART_A} · Ciclo 3 · 2026 · expirado`,
    ]);
    expect(links[0]).toHaveAttribute('aria-current', 'page');
    // L6 e WCAG 1.4.1: verde e sublinhado, como os outros links do Semáforo, e não a cor do texto da faixa.
    for (const l of links) expect(l).toHaveClass('sem-link', 'underline');
    expect(links[0]).toHaveAttribute('href', caminhoDoLink(LINK_A));
    expect(links.at(-1)).toHaveAttribute('href', caminhoDoLink({ ...LINK_A, ciclo: cicloAnterior(CICLO) }));
  });

  test('T10-01 e G4: o painel com o título do fluxo e os selos; dentro do celular, a faixa verde e a barra de progresso', async () => {
    const user = userEvent.setup();
    renderizar();
    const titulo = screen.getByRole('heading', { level: 2, name: 'Fluxo da pesquisa no celular' });
    const selos = titulo.parentElement!;
    for (const selo of ['sem login', 'link ou QR Code enviado pela gestora', 'prazo de 10 dias']) expect(within(selos).getByText(selo)).toBeInTheDocument();

    await abrirLink(user);
    const celular = screen.getByText('Pesquisa da parceria').closest('.sem-celular')!;
    expect(celular.querySelector('svg')).not.toBeNull();
    // Crítica T10-01: 7 telas (1 + 4 + 1 + 1, os itens agrupados como no V3); a barra avança a cada uma.
    expect(progresso()).toHaveAttribute('aria-valuenow', '14');
    expect(progresso()).toHaveAttribute('aria-valuetext', `tela 1 de ${TELAS}`);
    // WCAG 1.4.11: o preenchimento no trilho com 3:1 (o verde do botão; o destaque dava 2,47:1).
    expect(progresso().firstElementChild).toHaveStyle({ background: VISUAL_SEMAFORO.principal });
  });

  test('T10-03: o passo 1 traz o município e o ciclo do link, a função, o nome opcional e o consentimento', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    expect(await screen.findByRole('heading', { level: 3, name: `${NOME} · Ciclo 4` })).toBeInTheDocument();
    expect(screen.getByText('Leva cerca de 3 minutos. Sua identificação é opcional.')).toBeInTheDocument();
    const funcao = screen.getByLabelText('Sua função');
    // V2 p. 7: as 3 funções; nada vem marcado.
    expect(within(funcao).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Escolha a sua função',
      'Diretor(a) de ensino',
      'Técnico(a) que acompanha os projetos',
      'Secretário(a)',
    ]);
    expect(funcao).toHaveValue('');
    expect(screen.getByLabelText('Nome (opcional)')).toHaveAttribute('autocomplete', 'name');
    expect(screen.getByText('Ao continuar, você concorda com o uso das respostas para o acompanhamento da parceria.')).toBeInTheDocument();
    // V3 p. 11: o município vem do link; a pessoa não escolhe.
    expect(screen.getByText('Pesquisa da parceria').closest('.sem-celular')!.parentElement!.querySelector('select[id="pesquisa-municipio"]')).toBeNull();

    // A função é obrigatória (V2 p. 7): sem ela, a tela fica e diz o que falta, já quando o foco chega à lista.
    const foco = vigiarFoco();
    await user.click(botao('Começar'));
    foco.parar();
    expect(foco.lido()).toEqual({ invalido: 'true', descricao: funcao.getAttribute('aria-describedby') });
    expect(funcao.getAttribute('aria-describedby')).toMatch(/-funcao-erro$/);
    expect(funcao).toHaveAttribute('aria-invalid', 'true');
    expect(funcao).toHaveAccessibleDescription('Escolha a sua função.');
    expect(funcao).toHaveFocus();
    await comecar(user);
    expect(screen.getByText('Pergunta 1 de 6')).toBeInTheDocument();
  });

  test('T10-04: 1 ou 2 itens por tela, agrupados como no V3 (a 2 e a 3 juntas), de 1 a 4, com "discordo" e "concordo" nas pontas; os textos do V2 p. 7', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    await comecar(user);
    const frases = [
      'O cronograma acordado é cumprido.',
      'As formações têm qualidade e são pertinentes à rede.',
      'O coordenador está presente, disponível e se comunica bem.',
      'A parceria apoia a rede nas avaliações internas.',
      'Os professores usam as coleções e os materiais em sala.',
      'Percebemos avanço nas aprendizagens.',
    ];
    for (let tela = 0; tela < GRUPOS.length; tela++) {
      const grupos = screen.getAllByRole('radiogroup');
      expect(grupos.map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual(
        GRUPOS[tela]!.map((n) => `Pergunta ${n} de 6 ${frases[n - 1]}`),
      );
      expect(progresso()).toHaveAttribute('aria-valuetext', `tela ${tela + 2} de ${TELAS}`);
      for (const grupo of grupos) {
        const radios = within(grupo).getAllByRole('radio');
        expect(radios.map((r) => r.getAttribute('value'))).toEqual(['1', '2', '3', '4']);
        // O número do quadrado é o nome do rádio; o leitor de tela não o lê duas vezes.
        for (const r of radios) expect(r.nextElementSibling).toHaveAttribute('aria-hidden', 'true');
        expect(grupo).toHaveAccessibleDescription('1 = discordo, 4 = concordo.');
        const pontas = within(grupo).getByText('discordo').parentElement!;
        expect(pontas).toHaveAttribute('aria-hidden', 'true');
        expect(pontas).toHaveTextContent(/^discordoconcordo$/);
      }
      // A 1ª pergunta começa no topo da tela, como no V3 (sem o espaço do texto escondido da escala acima dela).
      expect(grupos[0]!.closest('.pesquisa-topo')!.firstElementChild).toContainElement(grupos[0]!);
      if (tela === 0) {
        // A 1ª recusa da tela: o erro já está no rádio quando o foco chega a ele (o leitor de tela lê nesse instante).
        const foco = vigiarFoco();
        await user.click(botao('Próxima'));
        foco.parar();
        const unico = within(grupos[0]!).getAllByRole('radio')[0]!;
        expect(unico).toHaveFocus();
        expect(foco.lido()).toEqual({ invalido: 'true', descricao: unico.getAttribute('aria-describedby') });
        expect(unico).toHaveAccessibleDescription('Falta responder este item.');
      }
      if (tela === 1) {
        // Itens obrigatórios: sem resposta, a tela fica, e o grupo que falta diz o que falta (WCAG 3.3.1).
        await user.click(within(grupos[0]!).getByRole('radio', { name: '3' }));
        await user.click(botao('Próxima'));
        // O erro fica no rádio que recebe o foco, como na função do passo 1: o leitor de tela o anuncia ao entrar nele.
        const primeiro = within(grupos[1]!).getAllByRole('radio')[0];
        expect(primeiro).toHaveFocus();
        expect(primeiro).toHaveAccessibleDescription('Falta responder este item.');
        expect(within(grupos[0]!).getAllByRole('radio')[0]).not.toHaveAccessibleDescription(/Falta responder/);
      }
      for (const grupo of grupos) await user.click(within(grupo).getByRole('radio', { name: '4' }));
      await user.click(botao('Próxima'));
    }
    expect(screen.getByText('Recomendação')).toBeInTheDocument();
  });

  test('T10-05: a recomendação de 0 a 10, em duas linhas, com as pontas explicadas; obrigatória', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    await comecar(user);
    await passarItens(user);
    const grupo = screen.getByRole('radiogroup', { name: /^Recomendação De 0 a 10, quanto recomendaria a parceria com a Aprender Editora\?$/ });
    expect(within(grupo).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(grupo).toHaveAccessibleDescription('0 = nada provável 10 = muito provável');
    expect(progresso()).toHaveAttribute('aria-valuetext', `tela 6 de ${TELAS}`);
    const foco = vigiarFoco();
    await user.click(botao('Próxima'));
    foco.parar();
    const zero = within(grupo).getAllByRole('radio')[0]!;
    expect(zero).toHaveFocus();
    // O erro já está no rádio quando o foco chega.
    expect(foco.lido()).toEqual({ invalido: 'true', descricao: zero.getAttribute('aria-describedby') });
    expect(within(grupo).getAllByRole('radio')[0]).toHaveAccessibleDescription('Falta responder este item.');
    await user.click(within(grupo).getByRole('radio', { name: '9' }));
    await user.click(botao('Próxima'));
    expect(screen.getByText('Última pergunta')).toBeInTheDocument();
  });

  test('T10-06: a última pergunta é aberta e opcional, com "Enviar respostas"', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    await comecar(user);
    await passarItens(user);
    await user.click(within(screen.getByRole('radiogroup')).getByRole('radio', { name: '10' }));
    await user.click(botao('Próxima'));
    const campo = screen.getByRole('textbox', { name: 'O que precisamos melhorar com urgência?' });
    expect(campo).toHaveAccessibleDescription('Resposta aberta, opcional.');
    expect(progresso()).toHaveAttribute('aria-valuetext', `tela ${TELAS} de ${TELAS}`);
    expect(botao('Enviar respostas')).toHaveClass('ant-btn-primary', 'ant-btn-lg', 'ant-btn-block');
  });

  test('T10-07: responder mal num município verde muda a cor na hora; quem responde vê só o agradecimento', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    expect(sonda()).toHaveTextContent(/^verde \|/);
    await responderTudo(user, '1', '0', 'As formações não acontecem.');
    expect(sonda()).toHaveTextContent(/^vermelho \|.*\| 1$/);
    const obrigado = screen.getByRole('heading', { level: 3, name: 'Obrigado!' });
    expect(obrigado).toHaveFocus();
    const tela = obrigado.parentElement!;
    expect(tela).toHaveTextContent('Sua resposta foi registrada. Este link não aceita segunda resposta.');
    expect(tela).not.toHaveTextContent(/Cor|Alerta|Vermelho|piorou/);
    expect(progresso()).toHaveAttribute('aria-valuenow', '100');
    // V3 p. 11: as legendas embaixo do celular vão de 1 a 4; o 5 é só a Z5, que não se repete logo acima dela.
    expect(screen.queryByText('Depois do envio', { selector: 'p > span' })).toBeNull();
  });

  test('T10-07: o link usado abre "já respondido"; o do outro articulador continua aberto, e as duas respostas contam (S10)', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    await responderTudo(user, '4', '9');
    // A faixa já diz que este link foi usado.
    expect(screen.getByRole('link', { name: linkDoArticulador(ART_A, 'respondido') })).toBeInTheDocument();

    await abrirLink(user, ART_B);
    expect(screen.getByRole('heading', { level: 3, name: `${NOME} · Ciclo 4` })).toBeInTheDocument();
    await responderTudo(user, '3', '8');
    // S10 (V2 p. 9): a média dos itens (4 e 3) e o NPS (9 e 8) juntam as duas respostas.
    expect(sonda()).toHaveTextContent('3,50 | 8,50 | 2');

    await abrirLink(user);
    expect(screen.getByRole('heading', { level: 3, name: 'Esta pesquisa já foi respondida' })).toBeInTheDocument();
    expect(screen.getByText(/Cada link aceita uma resposta só/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Começar' })).toBeNull();
  });

  test('T10-07: depois do envio, clicar no mesmo link da faixa abre "já respondida" (Z5: o link não aceita segunda resposta)', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    await responderTudo(user, '4', '9');
    expect(screen.getByRole('heading', { level: 3, name: 'Obrigado!' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: linkDoArticulador(ART_A, 'respondido') }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Esta pesquisa já foi respondida' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Começar' })).toBeNull();
    expect(screen.queryByText('Depois do envio', { selector: 'p > span' })).toBeNull();
  });

  test('trocar o município da faixa no meio da pesquisa abre o primeiro link do município novo', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    await comecar(user);
    await user.selectOptions(screen.getByLabelText('Município do link'), String(OUTRO.id));
    expect(await screen.findByRole('heading', { level: 3, name: `${OUTRO.nome}-${OUTRO.uf} · Ciclo 4` })).toBeInTheDocument();
    expect(screen.getByLabelText('Município do link')).toHaveValue(String(OUTRO.id));
    // O select fechado muda a cada seta: trocar o município substitui a entrada do histórico, e não empilha uma por tecla.
    expect(screen.getByRole('status', { name: 'Navegação' })).toHaveTextContent('REPLACE');
    const atual = within(screen.getByRole('list', { name: 'Links do município' })).getAllByRole('link')[0];
    expect(atual).toHaveAttribute('aria-current', 'page');
    expect(atual).toHaveAttribute('href', caminhoDoLink(linksDoMunicipio(DADOS, OUTRO)[0]!));
  });

  test('T10-07: o link de um ciclo passado abre "link expirado", com o fim do prazo', async () => {
    renderizar(caminhoDoLink({ ...LINK_A, ciclo: cicloAnterior(CICLO) }));
    // A palavra do desenho (V3 p. 11, Z5 e Como ler: "o link expira", "link expirado").
    expect(await screen.findByRole('heading', { level: 3, name: 'Este link expirou' })).toBeInTheDocument();
    expect(screen.getByText(/O prazo para responder a pesquisa do Ciclo 3 · 2026 terminou em 01\/10\/2026\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Começar' })).toBeNull();
    // Não houve envio: sem a legenda "5 · Depois do envio" embaixo do celular.
    expect(screen.queryByText('Depois do envio', { selector: 'p > span' })).toBeNull();
  });

  test('um endereço com link que não existe não abre pesquisa', () => {
    renderizar(`${RAIZ}/pesquisa?link=${tokenDoLink({ ...LINK_A, articulador: 'Articulador(a) Z' })}`);
    // A faixa não lista links sem município escolhido: o texto manda escolher o município, que abre o primeiro link dele.
    expect(screen.queryByRole('list', { name: 'Links do município' })).toBeNull();
    expect(
      screen.getByText('Escolha, na faixa de cima, o município do link: a pesquisa abre no primeiro link dele, como o articulador veria no celular.'),
    ).toBeInTheDocument();
  });

  test('V3 p. 11: a legenda embaixo do celular diz o passo; a Z5 diz o que acontece depois do envio', async () => {
    const user = userEvent.setup();
    renderizar(caminhoDoLink(LINK_A));
    expect(screen.getByText('Identificação', { selector: 'p > span' })).toBeInTheDocument();
    await comecar(user);
    expect(screen.getByText('Seis itens de 1 a 4', { selector: 'p > span' })).toBeInTheDocument();
    expect(screen.getByText(/^Depois do envio:/).closest('p')).toHaveTextContent(
      'Depois do envio: tela de agradecimento; o link expira e não aceita segunda resposta. Para o sistema, o município “respondeu” quando ao menos um articulador responde no prazo.',
    );
  });

  test('V2 p. 4: pela rota, o articulador não vê a cor, a contagem nem o link para a Ficha', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${RAIZ}/pesquisa`);
    const municipio = await screen.findByLabelText('Município do link');
    expect(within(municipio).queryAllByRole('option', { name: /em vigor/ })).toHaveLength(0);
    await user.selectOptions(municipio, String(VERDE.id));
    await user.click(screen.getByRole('link', { name: linkDoArticulador(ART_A) }));
    expect(await screen.findByRole('heading', { level: 3, name: `${NOME} · Ciclo 4` })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Abrir a ficha/ })).toBeNull();
    expect(screen.queryByText(/Respostas no ciclo atual/)).toBeNull();
    // G8: o "Como ler esta tela" com os 5 pontos do desenho.
    expect(screen.getByText('Como ler esta tela')).toBeInTheDocument();
    expect(screen.getByText(/Menos atrito, mais resposta: a meta é 80% ou mais\./)).toBeInTheDocument();
  });
});
