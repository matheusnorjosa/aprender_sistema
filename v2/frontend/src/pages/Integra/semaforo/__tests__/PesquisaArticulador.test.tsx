/**
 * Semáforo — Pesquisa do articulador, respondida na própria tela (sem link público). DADOS SIMULADOS.
 * Só o perfil dos articuladores chega a esta rota: ele vê a pesquisa do município do link e, depois do envio, só o
 * agradecimento; a cor sugerida do município é recalculada na hora no estado da sessão.
 */
import type { JSX } from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { QUEM_VE } from '../../quemVe';
import { PerfilContext, perfilPorChave, type ChavePerfil } from '../navegacao';
import PesquisaArticulador from '../PesquisaArticulador';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { avaliarMunicipio, gerarDadosSemaforo } from '../dados';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();

/** Um município verde (em vigor e sugerido) que ainda não respondeu no ciclo: o ponto de partida. */
const VERDE = (() => {
  const m = DADOS.municipios.find((x) => {
    const s = avaliarMunicipio(DADOS, x.id);
    const respondeu = DADOS.respostas.some((r) => r.municipio === x.id && r.ciclo === DADOS.ciclo_atual);
    return !respondeu && s.cor_vigente === 'verde' && s.ciclos.at(-1)?.resultado.cor === 'verde';
  });
  if (!m) throw new Error('sem município verde');
  return m;
})();
const NOME = `${VERDE.nome}-${VERDE.uf}`;
const LINK = 'Simular o link do município';

/** Lê do estado da sessão a cor sugerida, a média e o NPS do município e quantas respostas ele tem no ciclo. */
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

/** Revisão do B1: só o perfil dos articuladores chega à rota da pesquisa (`perfilDaRota`). */
function renderizar(perfil: ChavePerfil = 'articulador'): void {
  render(
    <MemoryRouter>
      <SemaforoDemoProvider>
        <PerfilContext.Provider value={{ perfil: perfilPorChave(perfil), escolher: () => undefined }}>
          <PesquisaArticulador />
          <Sonda />
        </PerfilContext.Provider>
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
}

const sonda = (): HTMLElement => screen.getByRole('status', { name: 'Sonda' });

/** Na demonstração, sem link: o município do link é escolhido fora da pesquisa. */
async function abrirLink(user: UserEvent, id = VERDE.id): Promise<void> {
  await user.selectOptions(await screen.findByLabelText(LINK), String(id));
}

/** Escolhe a função (V2 p. 7: obrigatória), marca a mesma nota nos 6 itens e a nota de recomendação. */
async function responder(user: UserEvent, item: string, nps: string): Promise<void> {
  await user.selectOptions(screen.getByLabelText('Sua função'), 'Secretário(a)');
  for (let i = 1; i <= 6; i++) {
    const grupo = screen.getByRole('group', { name: new RegExp(`^${i}\\.`) });
    await user.click(within(grupo).getByLabelText(item));
  }
  const recomendacao = screen.getByRole('group', { name: /recomendaria/ });
  await user.click(within(recomendacao).getByLabelText(nps));
}

const enviarRespostas = (user: UserEvent): Promise<void> => user.click(screen.getByRole('button', { name: 'Enviar respostas' }));

describe('Semáforo — Pesquisa do articulador', { timeout: 20000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('mostra quem vê na versão real, o ciclo e o prazo, e que aqui não há link', async () => {
    renderizar();
    // V3 p. 11, "Tela 10 · articuladores municipais (sem acesso ao sistema)": a tela é de quem responde; a SPE, as
    // gerentes e os superusuários veem as respostas na Ficha. A matriz do Para validar (QUEM_VE.pesquisa) não muda.
    const aviso = await screen.findByRole('note');
    expect(aviso).toHaveTextContent(/Na versão real, esta tela é só de quem responde/);
    expect(aviso).toHaveTextContent(/diretor\(a\) de ensino, técnico\(a\) que acompanha os projetos ou secretário\(a\)/);
    expect(aviso).toHaveTextContent(/aba Pesquisas da Ficha \(PR K\)/);
    expect(aviso).not.toHaveTextContent(/quem vê esta tela: SPE/);
    expect(screen.queryByText(QUEM_VE.pesquisa.aviso)).not.toBeInTheDocument();
    // Decisão 76: o link sai em 01/12 (1º dia útil do 2º mês) e a resposta vai até 10 dias úteis depois.
    expect(screen.getByText(/Ciclo 2026\.6 \(/)).toHaveTextContent(
      'Ciclo 2026.6 (novembro de 2026 e dezembro de 2026) · link enviado pela gestora de referência em 01/12/2026 · prazo para responder: 15/12/2026 (10 dias úteis)',
    );
    expect(screen.getByText(/sem link/)).toBeInTheDocument();
  });

  test('quem responde é o mesmo do começo ao fim: o articulador ou o secretário municipal', async () => {
    renderizar();
    const explicacao = await screen.findByText(/sem link/);
    expect(explicacao).toHaveTextContent(/como o articulador ou o secretário municipal veria/);
    // Decisões 73 e 74: a gestora de referência manda o link, sem o coordenador; a identificação é opcional.
    expect(explicacao).toHaveTextContent(
      /a gestora de referência manda o link a articuladores e secretários municipais, sem passar pelo coordenador/,
    );
    expect(explicacao).toHaveTextContent(/Dizer o nome é opcional/);
    expect(explicacao).not.toHaveTextContent(/a cor do município/);
  });

  test('revisão do B1 (V3 p. 11, passo 1): o link já sabe o município e o ciclo; a pesquisa só pede a função', async () => {
    const user = userEvent.setup();
    renderizar();
    // Sem o município do link, não há pesquisa.
    expect(await screen.findByText('Escolha acima o município do link.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar respostas' })).not.toBeInTheDocument();

    await abrirLink(user);
    const formulario = screen.getByRole('button', { name: 'Enviar respostas' }).closest('form')!;
    expect(within(formulario).queryByRole('combobox', { name: /Município/ })).not.toBeInTheDocument();
    expect(within(formulario).getByText(`${NOME} · Ciclo 2026.6`)).toHaveClass('font-bold');
    expect(screen.queryByText('Escolha acima o município do link.')).not.toBeInTheDocument();
  });

  test('responder mal num município verde: a cor sugerida vira vermelho na hora, e o articulador vê só o agradecimento', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    expect(sonda()).toHaveTextContent(/^verde \|/);
    await responder(user, '1', '0');
    await user.type(screen.getByLabelText(/O que precisamos melhorar/), 'As formações não acontecem.');
    await enviarRespostas(user);

    expect(sonda()).toHaveTextContent(/^vermelho \|/);
    const retorno = screen.getAllByRole('status').find((s) => s !== sonda())!;
    expect(retorno).toHaveTextContent('Obrigado! Sua resposta foi registrada.');
    expect(retorno).not.toHaveTextContent(/Cor sugerida|Cor em vigor|Alerta|Seria enviado|Vermelho|piorou/);
  });

  test('B1 (S10): a pesquisa é do município, sem projeto; outro articulador do mesmo município responde, e as duas contam', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    expect(screen.queryByLabelText('Projeto')).not.toBeInTheDocument();
    await responder(user, '4', '9');
    await enviarRespostas(user);
    expect(await screen.findByText('Obrigado! Sua resposta foi registrada.')).toBeInTheDocument();

    // Outro articulador abre o link do mesmo município: a resposta entra (sem recusa por projeto).
    await user.click(screen.getByRole('button', { name: 'Responder como outro articulador' }));
    await abrirLink(user);
    await responder(user, '3', '8');
    await enviarRespostas(user);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // S10 (V2 p. 9): a média dos itens (4 e 3) e o NPS (9 e 8) juntam as duas respostas.
    expect(sonda()).toHaveTextContent('3,50 | 8,50 | 2');
  });

  test('revisão do B1 (V3 p. 11, Z5): depois do envio, só o agradecimento; o link não aceita segunda resposta', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    await user.type(screen.getByLabelText('Nome (opcional)'), 'Maria Teste');
    await responder(user, '4', '9');
    await enviarRespostas(user);

    expect(screen.getByText('Obrigado! Sua resposta foi registrada.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar respostas' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nome (opcional)')).not.toBeInTheDocument();
    const outro = screen.getByRole('button', { name: 'Responder como outro articulador' });
    // O formulário saiu com o botão focado: o foco não se perde.
    expect(outro).toHaveFocus();
    expect(sonda()).toHaveTextContent(/\| 1$/);

    // Outra pessoa: o município, a função e o nome começam vazios.
    await user.click(outro);
    expect(screen.getByLabelText(LINK)).toHaveValue('');
    expect(screen.getByLabelText(LINK)).toHaveFocus();
    expect(screen.getByText('Escolha acima o município do link.')).toBeInTheDocument();
    await abrirLink(user);
    expect(screen.getByLabelText('Nome (opcional)')).toHaveValue('');
    expect(screen.getByLabelText('Sua função')).toHaveValue('');
  });

  test('sem notas: mostra o que falta, em português simples; sem a nota de recomendação, diz que ela falta', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    await enviarRespostas(user);
    const erros = await screen.findByRole('alert');
    expect(erros).toHaveTextContent('Escolha a sua função.');
    expect(erros).toHaveTextContent('Falta responder, com nota de 1 a 4: item 1, item 2, item 3, item 4, item 5 e item 6.');
    expect(erros).toHaveTextContent('Falta a nota de recomendação, de 0 a 10.');
    expect(erros).not.toHaveTextContent('A nota de recomendação vai de 0 a 10.');
  });

  test('revisão do B1: depois do envio recusado, o erro entra na tela, sem mudar o foco', async () => {
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    try {
      const user = userEvent.setup();
      renderizar();
      await abrirLink(user);
      await enviarRespostas(user);
      expect(rolar).toHaveBeenCalledWith({ block: 'nearest' });
      expect(rolar.mock.contexts.at(-1)).toContainElement(screen.getByRole('alert'));
    } finally {
      // @ts-expect-error: o jsdom não tem `scrollIntoView`; o teste devolve o protótipo como estava.
      delete Element.prototype.scrollIntoView;
    }
  });

  test('item sem resposta: o erro diz qual item falta e marca o grupo dele (WCAG 3.3.1)', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    for (const i of [1, 2, 3, 5]) {
      await user.click(within(screen.getByRole('group', { name: new RegExp(`^${i}\\.`) })).getByLabelText('4'));
    }
    await user.click(within(screen.getByRole('group', { name: /recomendaria/ })).getByLabelText('9'));
    await enviarRespostas(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Falta responder, com nota de 1 a 4: item 4 e item 6.');
    const item4 = screen.getByRole('group', { name: /^4\./ });
    expect(item4).toHaveAccessibleDescription(/Falta responder este item\./);
    for (const radio of within(item4).getAllByRole('radio')) expect(radio).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('group', { name: /^6\./ })).toHaveAccessibleDescription(/Falta responder este item\./);
    const item1 = screen.getByRole('group', { name: /^1\./ });
    expect(item1).not.toHaveAccessibleDescription(/Falta responder/);
    for (const radio of within(item1).getAllByRole('radio')) expect(radio).not.toHaveAttribute('aria-invalid');

    // Respondido o item, a marca de erro dele some.
    await user.click(within(item4).getByLabelText('3'));
    expect(item4).not.toHaveAccessibleDescription(/Falta responder/);
  });

  test('B1 (documento V2, p. 7, e V3, p. 11): cada item tem a escala de 1 a 4, com "discordo" e "concordo" embaixo das pontas', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    expect(screen.getByText(/^Para cada frase/)).toHaveTextContent('Para cada frase, marque de 1 a 4: 1 = discordo, 4 = concordo.');
    for (let i = 1; i <= 6; i++) {
      const grupo = screen.getByRole('group', { name: new RegExp(`^${i}\\.`) });
      const radios = within(grupo).getAllByRole('radio');
      expect(radios.map((r) => r.getAttribute('value'))).toEqual(['1', '2', '3', '4']);
      expect(grupo).toHaveAccessibleDescription('Para cada frase, marque de 1 a 4: 1 = discordo, 4 = concordo.');
      // WCAG 3.3.2: a instrução junto de cada item, embaixo do 1 e do 4; o leitor de tela já ouve a escala na descrição.
      const pontas = within(grupo).getByText('discordo').parentElement!;
      expect(pontas).toHaveAttribute('aria-hidden', 'true');
      expect(pontas).toHaveTextContent(/^discordoconcordo$/);
      expect(radios.at(-1)!.compareDocumentPosition(pontas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  test('os 6 itens e a recomendação perguntam o que o PDF do Semáforo pergunta, na ordem dele', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    // [item do V2 (p. 7, Formulário 1, Tela 2), frase da tela]: os itens 2 e 3 têm o texto exato do V3 (p. 11); os
    // outros seguem o mesmo jeito de frase, com o objeto do item do V2, e esperam o dono (Para validar). O item 4 fala da
    // parceria, como a nota de recomendação (S8).
    const doPdf: [string, string][] = [
      ['Cumprimento do cronograma acordado', 'O cronograma acordado é cumprido.'],
      ['Qualidade e pertinência das formações', 'As formações têm qualidade e são pertinentes à rede.'],
      ['Presença, disponibilidade e comunicação do coordenador', 'O coordenador está presente, disponível e se comunica bem.'],
      ['Apoio nas avaliações internas', 'A parceria apoia a rede nas avaliações internas.'],
      ['Uso das coleções e materiais em sala', 'Os professores usam as coleções e os materiais em sala.'],
      ['Percepção de avanço nas aprendizagens', 'Percebemos avanço nas aprendizagens.'],
    ];
    doPdf.forEach(([, frase], i) => {
      expect(screen.getByRole('group', { name: `${i + 1}. ${frase}` })).toBeInTheDocument();
    });
    // S8: a nota de recomendação pergunta pela parceria, com o texto do V3 (p. 11), sem número: não é um 7º item.
    const recomendacao = screen.getByRole('group', { name: 'De 0 a 10, quanto recomendaria a parceria com a Aprender Editora?' });
    const comentario = screen.getByLabelText('O que precisamos melhorar com urgência?');
    // V3 p. 11: os blocos "RECOMENDAÇÃO" e "ÚLTIMA PERGUNTA", cada um antes do seu campo.
    const blocoRecomendacao = screen.getByText('Recomendação');
    const ultima = screen.getByText('Última pergunta');
    const depois = (a: Node, b: Node): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(depois(screen.getByRole('group', { name: /^6\./ }), blocoRecomendacao)).toBe(true);
    expect(depois(blocoRecomendacao, recomendacao)).toBe(true);
    expect(depois(recomendacao, ultima)).toBe(true);
    expect(depois(ultima, comentario)).toBe(true);
  });

  test('B1: dentro do celular, a pesquisa não repete os títulos do h1 e da faixa', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    // O h1 (Pesquisa de satisfação no celular) e a faixa do celular (Pesquisa da parceria) já dizem o que é.
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText(/pensando no projeto/)).not.toBeInTheDocument();
  });

  test('rodada 5: trocar o município limpa o retorno anterior (o erro já resolvido e o agradecimento do outro município)', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    await enviarRespostas(user);
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha a sua função.');
    const outro = DADOS.municipios.find((m) => m.id !== VERDE.id)!;
    await abrirLink(user, outro.id);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // O grupo do item sem resposta também deixa de ficar marcado.
    expect(screen.getByRole('group', { name: /^1\./ })).not.toHaveAccessibleDescription(/Falta responder/);

    await abrirLink(user);
    await responder(user, '4', '9');
    await enviarRespostas(user);
    const retorno = screen.getAllByRole('status').find((s) => s !== sonda())!;
    expect(retorno).toHaveTextContent('Obrigado! Sua resposta foi registrada.');
    await abrirLink(user, outro.id);
    expect(retorno).toBeEmptyDOMElement();
  });

  test('o campo do nome declara a finalidade para o preenchimento automático (WCAG 1.3.5)', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    expect(screen.getByLabelText('Nome (opcional)')).toHaveAttribute('autocomplete', 'name');
  });

  test('V2 p. 7 e V3 p. 11: quem responde escolhe a função (o diretor de ensino, o técnico ou o secretário); nada vem marcado', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    const funcao = screen.getByLabelText('Sua função');
    expect(funcao).toHaveValue('');
    expect(within(funcao).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Escolha a sua função',
      'Diretor(a) de ensino',
      'Técnico(a) que acompanha os projetos',
      'Secretário(a)',
    ]);
    // WCAG 3.3.1: sem a função, a resposta é recusada, e o campo fica marcado como os itens sem resposta.
    await enviarRespostas(user);
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha a sua função.');
    expect(funcao).toHaveAttribute('aria-invalid', 'true');
    expect(funcao).toHaveAccessibleDescription('Escolha a sua função.');
    await user.selectOptions(funcao, 'Diretor(a) de ensino');
    expect(funcao).not.toHaveAttribute('aria-invalid');
  });

  test('V3 p. 11: a nota de recomendação explica as pontas da escala (WCAG 3.3.2)', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    expect(screen.getByRole('group', { name: /recomendaria a parceria/ })).toHaveAccessibleDescription(
      '0 = nada provável, 10 = muito provável.',
    );
  });

  test('V3 p. 11: a abertura, o aviso de uso das respostas e o botão principal da largura do celular', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    expect(screen.getByText('Leva cerca de 3 minutos. Sua identificação é opcional.')).toBeInTheDocument();
    expect(screen.getByText('Ao continuar, você concorda com o uso das respostas para o acompanhamento da parceria.')).toBeInTheDocument();
    expect(screen.getByText('Resposta aberta, opcional.')).toBeInTheDocument();
    // V3 p. 11: "Enviar respostas" é o botão verde cheio, da largura do celular (o `BotaoPrincipal` do desenho).
    const enviar = screen.getByRole('button', { name: 'Enviar respostas' });
    expect(enviar).toHaveClass('ant-btn-primary', 'ant-btn-lg', 'ant-btn-block');
  });

  test('V3 p. 11 e V2 p. 4: pela rota, entra o articulador, que não vê a cor, a contagem, a planilha nem o alerta', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo('/integra/semaforo/pesquisa');
    const municipio = await screen.findByLabelText(LINK);
    expect(within(municipio).queryAllByRole('option', { name: /em vigor/ })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Baixar planilha/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/respostas do ciclo/)).not.toBeInTheDocument();
    await user.selectOptions(municipio, String(VERDE.id));
    expect(screen.queryByText(/^Agora, /)).not.toBeInTheDocument();
    expect(screen.queryByText(/Respostas no ciclo atual/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Abrir a ficha/ })).not.toBeInTheDocument();

    await responder(user, '1', '0');
    await enviarRespostas(user);
    const retorno = screen.getByRole('status');
    expect(retorno).toHaveTextContent('Obrigado! Sua resposta foi registrada.');
    expect(retorno).not.toHaveTextContent(/Cor sugerida|Cor em vigor|Alerta|Seria enviado|Vermelho/);
  });

  test('V2 p. 4: uma regra só decide quem vê a cor; o coordenador que cair na pesquisa também não vê', async () => {
    const user = userEvent.setup();
    renderizar('coordenador');
    const municipio = await screen.findByLabelText(LINK);
    await user.selectOptions(municipio, String(VERDE.id));
    expect(within(municipio).queryAllByRole('option', { name: /em vigor/ })).toHaveLength(0);
    expect(screen.queryByText(/^Agora, /)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Baixar planilha/ })).not.toBeInTheDocument();
  });

  test('V3 p. 11: as pontas da escala ficam dentro da pergunta 7, embaixo dos botões de 0 a 10', async () => {
    const user = userEvent.setup();
    renderizar();
    await abrirLink(user);
    const grupo7 = screen.getByRole('group', { name: /recomendaria a parceria/ });
    const nota = within(grupo7).getByText('0 = nada provável, 10 = muito provável.');
    const ultimo = within(grupo7).getAllByRole('radio').at(-1)!;
    expect(ultimo.compareDocumentPosition(nota) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByRole('group', { name: /^6\./ })).queryByText(/nada provável/)).not.toBeInTheDocument();
  });

  test('o retorno entra numa região viva que já estava na tela, para o leitor de tela anunciar', async () => {
    const user = userEvent.setup();
    renderizar();
    const regiao = screen.getAllByRole('status').find((s) => s !== sonda())!;
    expect(regiao).toBeEmptyDOMElement();
    await abrirLink(user);
    await enviarRespostas(user);
    await responder(user, '4', '9');
    await enviarRespostas(user);
    expect(screen.getAllByRole('status')).toContain(regiao);
    expect(regiao).toHaveTextContent('Obrigado! Sua resposta foi registrada.');
  });
});
