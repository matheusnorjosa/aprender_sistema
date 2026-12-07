/**
 * Semáforo — a moldura do desenho V3 (PR M0): o Mapa da plataforma como índice, todas as rotas da seção 2.1 da
 * especificação de fidelidade, os redirecionamentos das rotas antigas, o aviso das telas que ainda não chegaram (D16),
 * a faixa da demonstração e o sino de alertas (G10, D18).
 */
import type { JSX } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { AcessoContext, montarAcesso } from '../../../../contexts/AcessoContext';
import IntegraLayout from '../../IntegraLayout';
import { avisosDaDemonstracao, avisosDoPerfil } from '../avisos';
import { aplicarVermelhoAutomatico, avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO } from '../dados';
import { gestoraDaDemonstracao } from '../rede';
import SemaforoRoutes from '../SemaforoRoutes';
import { POLICIES_DA_SPE, renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const idDe = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
const FICHA = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
/** Sem o vermelho na hora de Ibaretama (03/12), ninguém espera o Comitê: o sino fica sem alerta. */
const IBARETAMA = idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite);
const SEM_ALERTA = {
  ...DADOS,
  decisoes: DADOS.decisoes.filter((d) => !(d.municipio === IBARETAMA && d.origem === 'vermelho_automatico')),
};

function Endereco(): JSX.Element {
  const { pathname } = useLocation();
  return <output aria-label="Endereço">{pathname}</output>;
}

/** `policies`: o que o servidor entregaria; por padrão, a SPE, que abre as Configurações. */
function abrir(rota: string, dados = DADOS, policies: readonly string[] = POLICIES_DA_SPE): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <AcessoContext.Provider value={montarAcesso(policies, null)}>
        <Routes>
          <Route
            path={`${R}/*`}
            element={
              <>
                <SemaforoRoutes dados={dados} />
                <Endereco />
              </>
            }
          />
        </Routes>
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
}

const endereco = (): string => screen.getByRole('status', { name: 'Endereço' }).textContent ?? '';

describe('Semáforo — Mapa da plataforma como índice (v3_p01)', { timeout: 60000 }, () => {
  test('M-01 e M-02: linha de cima, título e a pergunta em negrito', async () => {
    renderTelaSemaforo(R, DADOS);
    const titulo = await screen.findByRole('heading', { level: 1, name: 'Mapa da plataforma: quem entra, por qual porta e para quê' });
    expect(titulo.previousElementSibling).toHaveTextContent('Semáforo de risco municipal · Módulo 2');
    expect(titulo.previousElementSibling).toHaveClass('uppercase');
    expect(screen.getByText('o que cada pessoa precisa resolver quando abre o sistema?').tagName).toBe('STRONG');
    // A10: sai o menu único de 6 itens; o Mapa não tem barra (p1).
    expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
  });

  test('M-03: o caminho do dado em 6 passos, com o "Comitê decide" em destaque', async () => {
    renderTelaSemaforo(R, DADOS);
    const secao = await screen.findByRole('region', { name: 'O caminho do dado: da escuta à ação' });
    const lista = within(secao).getByRole('list');
    // Em linha a partir de 1200 px, como no desenho; abaixo, um embaixo do outro, com a seta virada para baixo.
    expect(lista).toHaveClass('flex', 'flex-col', 'xl:flex-row');
    const passos = within(lista).getAllByRole('listitem');
    // As setas "→" entre os passos são enfeite (aria-hidden) e aparecem em toda largura.
    const setas = passos.map((p) => p.querySelector('[aria-hidden="true"]'));
    expect(setas.map((s) => s?.textContent ?? '')).toEqual(['→', '→', '→', '→', '→', '']);
    for (const seta of setas.slice(0, 5)) expect(seta).not.toHaveClass('hidden');
    expect(passos.map((p) => p.textContent?.replace('→', ''))).toEqual([
      'ColetasPesquisa, relatório, ocorrências, escuta, observação',
      '5 indicadoresCada um ganha uma cor por ciclo',
      'Cor sugeridaRegras: pior indicador, vermelho imediato, acúmulo, recuperação',
      'Comitê decide (em destaque)Confirma, justifica e publica',
      'Tarefas e alertasPrazos por cor, acompanhados até concluir',
      'PainéisCada perfil vê o que lhe cabe',
    ]);
    const destacados = passos.filter((p) => p.querySelector('[data-destaque]'));
    expect(destacados.map((p) => p.textContent?.replace('→', ''))).toEqual(['Comitê decide (em destaque)Confirma, justifica e publica']);
  });

  test('M-04 a M-06 (i4 p01, V-01 e V-02): os perfis e o ponto de encontro, com os textos do desenho', async () => {
    renderTelaSemaforo(R, DADOS);
    const secao = await screen.findByRole('region', { name: 'Os perfis e suas portas de entrada' });
    const cartoes = within(within(secao).getByRole('list')).getAllByRole('listitem');
    expect(cartoes.map((c) => c.textContent)).toEqual([
      'SPE e gestora operacional“Qual a cor de cada município neste ciclo?”Entra em: Tela 1 · Painel do ComitêTambém usa: Tela 4 · Indicadores para a SPE e Tela 11 · Configurações',
      'Gestora de referência“O que preciso fazer esta semana na minha carteira?”Entra em: Tela 3 · Painel da gestoraRegistra na Tela 9 · Reunião de escuta',
      'Gestora pedagógica“Quais formações observar e quais coordenadores precisam de apoio?”Entra em: Tela 6 · Painel da gestora pedagógicaParticipa da Tela 1 · Comitê',
      // O cartão do coordenador é também o do formador, sem o selo "sugestão".
      'Coordenador pedagógico e formador“O que preciso fazer para meus municípios fecharem o ciclo no verde?”Começa na Tela 7.0 · Início no municípioEntra em: Tela 7.1 · Painel do cicloRegistra na 7.2 e envia o relatório na 7.3',
      'Relacionamento e Comercial“Recebi um contato do município. Onde registro?”Entra em: Tela 8 · Registro de ocorrência',
      'Líder do NFP“Como está a rede como um todo?”Entra em: Tela 5 · Semáforo (consulta)Abre a Tela 2 · Ficha do município',
      'Articuladores municipais“Como avalio a parceria em poucos minutos?”Entra em: Tela 10 · Pesquisa no celularSem login, por link ou QR Code',
      'Ponto de encontroEm destaque.Tela 2 · Ficha do municípioUm clique no nome de qualquer município, em qualquer tela, abre a ficha completa.',
    ]);
    expect(cartoes.at(-1)).toHaveAttribute('data-destaque');
  });

  test('M-07: uma só linguagem visual, com as pílulas das telas', async () => {
    renderTelaSemaforo(R, DADOS);
    const secao = await screen.findByRole('region', { name: 'Uma só linguagem visual em todas as telas' });
    const blocos = within(secao).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(blocos).toEqual(['Cor sempre com nome e ícone', 'Tendência desde o ciclo anterior', 'Situação de prazos', 'Sempre presentes']);
    expect(secao).toHaveTextContent('● Verde● Amarelo● Vermelho— Sem dado');
    expect(secao).toHaveTextContent('▼ piorou▲ melhorouem recuperação');
    expect(secao).toHaveTextContent('no prazovence hojevencidaconcluída');
    expect(secao).toHaveTextContent('Filtros no topo · tabela ao lado de cada gráfico · exportar PDF e planilha · confidencial com cadeado');
  });

  test('as 3 seções levam as bolinhas 1, 2 e 3', async () => {
    renderTelaSemaforo(R, DADOS);
    await screen.findByRole('heading', { level: 1 });
    const titulos = screen.getAllByRole('heading', { level: 2 });
    expect(titulos.map((t) => t.textContent)).toEqual([
      '1O caminho do dado: da escuta à ação',
      '2Os perfis e suas portas de entrada',
      '3Uma só linguagem visual em todas as telas',
    ]);
  });
});

describe('Semáforo — rotas da seção 2.1', { timeout: 60000 }, () => {
  /** [rota, título (h1, o da página do PDF), aviso D16 ou null quando a tela já existe]. */
  const ROTAS: readonly (readonly [string, string, string | null])[] = [
    ['comite', 'Painel do Comitê de Satisfação', null],
    [`municipio/${FICHA}`, 'Ficha do município', null],
    [`municipio/${FICHA}/plano-acao`, 'Plano de ação', null],
    ['gestora', 'Painel da gestora de referência', null],
    ['indicadores', 'Indicadores para a SPE', null],
    ['rede', 'Semáforo · visão geral da rede', null],
    ['municipios', 'Municípios', null],
    ['tarefas', 'Tarefas', null],
    ['pedagogica', 'Painel da gestora pedagógica', null],
    ['pedagogica/relatorios', 'Relatórios do ciclo', null],
    ['coordenador', 'Painel do ciclo do coordenador', null],
    ['coordenador/relatorio', 'Relatório do ciclo: conferir e enviar', null],
    ['coordenador/resultados', 'Resultados dos meus municípios', null],
    ['coordenador/registros', 'Registros do ciclo', null],
    // A 7.0 e a 7.2 chegaram com a frente l2: a tela de verdade, e não o aviso do marco.
    ['coordenador/inicio/1', 'Início no município: articulação com a SME', null],
    ['coordenador/registrar', 'Registro rápido da atividade', null],
    ['ocorrencia/nova', 'Registro de ocorrência', null],
    ['ocorrencias', 'Minhas ocorrências', null],
    ['escuta/nova?municipio=5', 'Registro da reunião de escuta e do momento reservado', null],
    ['pesquisa', 'Pesquisa de satisfação no celular', null],
    // PR P2: a Tela 11 chegou. As outras 4 abas não têm desenho (D17): o título diz a aba. Desde 03/12/2026 ela se chama
    // Configurações (decisão do dono: o mesmo nome em cada ferramenta).
    ['configuracoes/parametros', 'Configurações · parâmetros do Semáforo', null],
    ['configuracoes/cadastro', 'Configurações · cadastro único (com o ICA)', null],
    ['configuracoes/mensagens', 'Configurações · modelos de mensagem', null],
    ['configuracoes/feriados', 'Configurações · feriados', null],
    ['configuracoes/auditoria', 'Configurações · auditoria', null],
  ];

  test.each(ROTAS)('%s: "%s", na moldura', async (rota, titulo, aviso) => {
    abrir(`${R}/${rota}`);
    await screen.findByRole('heading', { level: 1, name: titulo });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // G9: a faixa da demonstração em toda tela; G1 e G4: a barra em todas, menos na pesquisa (Tela 10). O endereço direto
    // da 7.2 é a porta do formador (D19), que tem a barra.
    expect(screen.getByLabelText('Ver como')).toBeInTheDocument();
    if (rota === 'pesquisa') expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
    else expect(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).toBeInTheDocument();
    if (aviso) expect(screen.getByText(aviso)).toBeInTheDocument();
    // O aviso do marco começa por "Esta tela".
    else expect(screen.queryByText(/^Esta tela .*entra no Marco/)).toBeNull();
  });

  /** G7: as telas que já existiam ganham o cabeçalho da página do PDF; o título antigo desce para h2 (ou sai, se repetia). */
  test.each([
    // A Tela 1 já está no desenho (PR E): o título antigo saiu.
    ['comite', 'Tela 1 · SPE e gestora operacional (gestoras pedagógicas participam)', 'qual cor cada município recebe neste ciclo, e por quê?', null],
    [`municipio/${FICHA}`, 'Tela 2 · Gestoras, SPE e Líder do NFP', 'o que está acontecendo com este município, desde quando e o que está sendo feito?', null],
    ['gestora', 'Tela 3 · Gestora de referência (cerca de 15 municípios)', 'o que eu preciso fazer, e em qual município, primeiro?', null],
    // A antiga Tela 7 saiu (V-08): a 7.1 e a 7.3, com a linha de cima literal, sem selo de sugestão (D25).
    ['coordenador', 'Tela 7.1 · Coordenador pedagógico · Proposta potencializada', 'o que preciso fazer para meus municípios fecharem o ciclo no verde?', null],
    ['coordenador/relatorio', 'Tela 7.3 · Coordenador pedagógico · Fim do ciclo', 'os números do ciclo estão certos e posso enviar?', null],
    // Cada porta tem o título da sua zona no desenho (WCAG 2.4.6). Na ocorrência, a seção "Nova ocorrência" é o próprio
    // formulário: um título acima dele repetiria o h1 (WCAG 1.3.1).
    ['ocorrencia/nova', 'Tela 8 · Relacionamento e Comercial', 'recebi um contato do município ou um município novo: como registro em menos de um minuto?', null],
    // A Tela 9 (PR J): o município e as zonas do desenho, sem título acima delas.
    ['escuta/nova', 'Tela 9 · Gestora de referência', 'o que o município disse na reunião, e o cronograma confere com o que foi relatado?', null],
    // Dentro do celular, só a pesquisa: a faixa já diz "Pesquisa da parceria".
    ['pesquisa', 'Tela 10 · Articuladores municipais (sem acesso ao sistema)', 'como o articulador avalia a parceria em poucos minutos, pelo celular?', null],
  ])('%s: o cabeçalho do desenho por cima da tela que já existia', async (rota, linhaDeCima, pergunta, antigo) => {
    abrir(`${R}/${rota}`);
    const titulo = await screen.findByRole('heading', { level: 1 });
    expect(titulo.previousElementSibling).toHaveTextContent(linhaDeCima);
    expect(screen.getByText('Pergunta que a tela responde:').closest('p')).toHaveTextContent(`Pergunta que a tela responde: ${pergunta}`);
    if (antigo) expect(screen.getByRole('heading', { level: 2, name: antigo })).toBeInTheDocument();
    else expect(screen.getAllByText(titulo.textContent ?? '')).toHaveLength(1);
  });

  test('G4: a Pesquisa não tem a barra; a faixa verde do celular, com o logo e "Pesquisa da parceria", fica no celular', async () => {
    abrir(`${R}/pesquisa`);
    await screen.findByRole('heading', { level: 1, name: 'Pesquisa de satisfação no celular' });
    const faixa = screen.getByText('Pesquisa da parceria');
    expect(faixa.closest('.sem-celular')).not.toBeNull();
    expect(faixa.closest('.sem-celular')?.querySelector('svg')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Alertas/ })).toBeNull();
  });

  test('as telas com desenho que ainda não chegaram trazem a linha de cima e a pergunta do PDF', async () => {
    abrir(`${R}/pedagogica`);
    const titulo = await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
    expect(titulo.previousElementSibling).toHaveTextContent('Tela 6 · Gestora pedagógica');
    expect(screen.getByText('Pergunta que a tela responde:').closest('p')).toHaveTextContent(
      'Pergunta que a tela responde: quais formações preciso observar e onde minha presença é necessária?',
    );
  });

  test.each([
    ['lider', 'indicadores'],
    ['relatorio-mensal', 'coordenador'],
    // D21: a devolutiva é lida no bloco de Resultados dos meus municípios.
    ['coordenador/devolutiva/1', 'coordenador/resultados'],
    ['configuracoes', 'configuracoes/parametros'],
    ['configuracoes/nao-existe', 'configuracoes/parametros'],
    // Os endereços antigos da Tela 11 levam às Configurações, com a aba (decisão do dono de 03/12/2026).
    ['administracao', 'configuracoes/parametros'],
    ['administracao/cadastro', 'configuracoes/cadastro'],
    ['administracao/auditoria', 'configuracoes/auditoria'],
    ['administracao/nao-existe', 'configuracoes/parametros'],
    ['nao-existe', ''],
  ])('%s vai para "%s"', async (antiga, nova) => {
    abrir(`${R}/${antiga}`);
    await screen.findByRole('heading', { level: 1 });
    expect(endereco()).toBe(nova ? `${R}/${nova}` : R);
  });
});

describe('Semáforo — faixa da demonstração (G9 e A11)', { timeout: 60000 }, () => {
  test('o caminho de volta, o aviso de que nada fica gravado e o "Ver como", fora da barra verde', async () => {
    abrir(`${R}/comite`);
    const verComo = await screen.findByLabelText('Ver como');
    const faixa = verComo.closest('[data-faixa-demonstracao]') as HTMLElement;
    expect(within(faixa).getByRole('link', { name: 'Integra' })).toHaveAttribute('href', '/integra');
    // A10: o caminho de volta ao Mapa (o índice) fica na faixa, não na barra verde.
    expect(within(faixa).getByRole('link', { name: 'Semáforo' })).toHaveAttribute('href', R);
    expect(faixa).toHaveTextContent(
      'O que você registrar ou publicar no Semáforo vale só enquanto estiver nele: ir para outra parte da Integra ou recarregar a página volta tudo ao original.',
    );
    expect(faixa.querySelector('.sem-barra')).toBeNull();
  });

  test('"Ver como" troca o perfil também na tela aberta direto pelo endereço', async () => {
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await userEvent.selectOptions(screen.getByLabelText('Ver como'), 'spe');
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel do Comitê de Satisfação' });
    expect(endereco()).toBe(`${R}/comite`);
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Comitê' })).toBeInTheDocument();
    expect(screen.getByLabelText('Ver como')).toHaveValue('spe');
  });

  test('no próprio Mapa, "Semáforo" é texto, marcado como a página atual', async () => {
    abrir(R);
    const faixa = (await screen.findByLabelText('Ver como')).closest('[data-faixa-demonstracao]') as HTMLElement;
    expect(within(faixa).queryByRole('link', { name: 'Semáforo' })).toBeNull();
    expect(within(faixa).getByText('Semáforo')).toHaveAttribute('aria-current', 'page');
  });

  test('na moldura da Integra: a faixa DADOS SIMULADOS, a paleta do desenho e fora do cartão do DFF', async () => {
    for (const rota of [R, `${R}/comite`, `${R}/municipio/${FICHA}`, `${R}/rede`]) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[rota]}>
          <Routes>
            <Route path="/integra/*" element={<IntegraLayout />} />
          </Routes>
        </MemoryRouter>,
      );
      const faixa = await screen.findByText('DADOS SIMULADOS');
      expect(faixa.closest('[role="note"]')).toHaveTextContent(/nada é gravado/i);
      const titulo = await screen.findByRole('heading', { level: 1 });
      // A5: a paleta do PDF fica presa a `.integra-semaforo`; o cartão branco do DFF é do ICA e do Deslocamento.
      expect(titulo.closest('.integra-semaforo')).not.toBeNull();
      expect(titulo.closest('.integra-cartao')).toBeNull();
      unmount();
    }
  });
});

describe('Semáforo — "Ver como" depois de abrir um endereço direto', { timeout: 60000 }, () => {
  // O endereço aberto direto chega como "voltar" (POP): a troca do "Ver como" não pode ser desfeita antes de a
  // navegação para a porta do novo perfil terminar. Um clique só em "Abrir" basta.
  test.each([
    ['ocorrencia/nova', 'spe', 'SPE', 'Painel do Comitê de Satisfação', 'Comitê'],
    ['comite', 'coordenador', 'Coordenador', 'Painel do ciclo do coordenador', 'Meu ciclo'],
    // D19: a porta do formador é a 7.2, que para ele tem a barra com o menu dele.
    ['comite', 'formador', 'Formador', 'Registro rápido da atividade', 'Registrar'],
  ])('%s → "%s": o perfil escolhido fica, com o menu e o selo dele', async (rota, chave, selo, titulo, ativo) => {
    const user = userEvent.setup();
    abrir(`${R}/${rota}`);
    await user.selectOptions(await screen.findByLabelText('Ver como'), chave);
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: titulo });
    expect(screen.getByText(selo, { selector: '.sem-selo span' })).toBeInTheDocument();
    expect(screen.getByLabelText('Ver como')).toHaveValue(chave);
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: ativo })).toHaveAttribute('aria-current', 'page');
  });
});

describe('Semáforo — D5: quem não abre a Ficha não ganha o link para ela', { timeout: 60000 }, () => {
  // A Tela 9 (`escuta/nova`) leva o nome do município como link para a Ficha: `RegistroEscuta.test.tsx`.
  test.each(['coordenador', 'coordenador/relatorio', 'coordenador/resultados', 'coordenador/registros'])(
    '%s (coordenador): os nomes dos municípios não levam à Ficha',
    async (rota) => {
      abrir(`${R}/${rota}`);
      await screen.findByRole('heading', { level: 1 });
      expect(screen.getAllByRole('link').filter((l) => /\/municipio\//.test(l.getAttribute('href') ?? ''))).toEqual([]);
    },
  );

  test('pesquisa (articulador): sem o link para a Ficha', async () => {
    const user = userEvent.setup();
    abrir(`${R}/pesquisa`);
    await user.selectOptions(await screen.findByLabelText('Município do link'), String(FICHA));
    expect(screen.queryByRole('link', { name: /^Abrir a ficha de / })).toBeNull();
  });
});

describe('Semáforo — sino de alertas na barra (G10, D18, d3 p20)', { timeout: 60000 }, () => {
  test('Esc fecha a lista e devolve o foco ao sino; clicar fora e trocar de tela também fecham', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    const sino = await screen.findByRole('button', { name: /^Alertas, \d+ novos?$/ });
    await user.click(sino);
    expect(sino).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(sino).toHaveAttribute('aria-expanded', 'false');
    expect(sino).toHaveFocus();

    await user.click(sino);
    fireEvent.mouseDown(document.body);
    expect(sino).toHaveAttribute('aria-expanded', 'false');

    await user.click(sino);
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Tarefas' }));
    await screen.findByRole('heading', { level: 1, name: 'Tarefas' });
    expect(screen.getByRole('button', { name: /^Alertas, / })).toHaveAttribute('aria-expanded', 'false');
  });

  test('o número escrito no nome; cada aviso diz para quem seria enviado; sem aviso, a lista diz que não há', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    const sino = await screen.findByRole('button', { name: /^Alertas, \d+ novos?$/ });
    const n = Number(/(\d+)/.exec(sino.getAttribute('aria-label') ?? '')![1]);
    expect(n).toBeGreaterThan(0);
    expect(sino).toHaveTextContent(String(n));
    await user.click(sino);
    const lista = screen.getByRole('region', { name: 'Alertas' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(Math.min(n, 10));
    // d3 p20: o e-mail é sugestão do desenho, com o selo.
    expect(within(lista).getByText(/^Demonstração: nada é enviado\./)).toHaveTextContent(
      'Demonstração: nada é enviado. Cada aviso diz para quem iria, no sino e por e-mail sugestão.',
    );
    expect(within(lista).getByText('sugestão')).toBeInTheDocument();
    // A SPE recebe o vermelho (d3 p20, 1ª linha) e o prazo de resposta à cor (3ª linha).
    expect(lista).toHaveTextContent('Horizonte-CE passou a vermelho em 30/11.');
    expect(lista).toHaveTextContent('Seria enviado para gestora de referência, gestora pedagógica, SPE, Líder do NFP e Diretoria, no sino e por e-mail.');
    expect(lista).toHaveTextContent('Reunião com a Secretaria de Horizonte-CE vence hoje.');
    // O Relacionamento não recebe nenhum dos avisos da tabela.
    await user.selectOptions(screen.getByLabelText('Ver como'), 'relacionamento');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const vazio = await screen.findByRole('button', { name: 'Alertas, 0 novos' });
    await user.click(vazio);
    expect(screen.getByRole('region', { name: 'Alertas' })).toHaveTextContent('Nenhum alerta novo.');
  });

  test('o coordenador: só os avisos dele, sem o próprio nome; na tela dele, sem link que não leva a lugar nenhum; de outra tela, o aviso leva a ela e a lista fecha', async () => {
    const user = userEvent.setup();
    abrir(`${R}/coordenador`);
    await user.click(await screen.findByRole('button', { name: /^Alertas, \d+ novos?$/ }));
    const lista = screen.getByRole('region', { name: 'Alertas' });
    expect(within(lista).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(lista).queryAllByRole('link')).toEqual([]);
    expect(lista).not.toHaveTextContent(/\(coordenador: /);
    expect(lista).not.toHaveTextContent(/Ação \d+ /);
    // Sem link na lista, o Tab sai da caixa: a lista fecha, como no clique fora (o Esc ali não a fecharia).
    const doCoordenador = screen.getByRole('button', { name: /^Alertas, / });
    expect(doCoordenador).toHaveFocus();
    await user.tab();
    expect(doCoordenador).toHaveAttribute('aria-expanded', 'false');

    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Resultados dos meus municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Resultados dos meus municípios' });
    const sino = screen.getByRole('button', { name: /^Alertas, / });
    await user.click(sino);
    await user.click(within(screen.getByRole('region', { name: 'Alertas' })).getAllByRole('link')[0]!);
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    expect(screen.getByRole('button', { name: /^Alertas, / })).toHaveAttribute('aria-expanded', 'false');
  });

  test('o vermelho na hora que aguarda o Comitê entra no sino, com o link para a Ficha (pergunta 17)', async () => {
    const user = userEvent.setup();
    const id = idDe(HISTORIAS_SEMAFORO.em_recuperacao);
    const comReclamacao = {
      ...SEM_ALERTA,
      ocorrencias: [
        ...DADOS.ocorrencias,
        {
          id: 999_001,
          municipio: id,
          data: DADOS.data_referencia,
          registrada_em: `${DADOS.data_referencia}T09:00:00-03:00`,
          respondida_em: null,
          origem: 'fluxo_unico' as const,
          tipo: 'reclamacao' as const,
        },
      ],
    };
    const dados = aplicarVermelhoAutomatico(comReclamacao, id, DADOS.data_referencia);
    expect(avaliarMunicipio(dados, id).aguardando_comite).toBe(true);
    abrir(`${R}/gestora`, dados);
    await user.click(await screen.findByRole('button', { name: /^Alertas, / }));
    const lista = screen.getByRole('region', { name: 'Alertas' });
    const [dia, mes] = DADOS.data_referencia.slice(5).split('-').reverse();
    const texto = `Sobral-CE: Vermelho provisório desde ${dia}/${mes}: aguarda o Comitê.`;
    expect(within(lista).getByRole('link', { name: texto })).toHaveAttribute('href', `${R}/municipio/${id}`);
  });

  test('decisão de 04/12 (C5): a gestora sem gestora escolhida (a Ficha aberta pelo endereço) recebe só os da carteira da gestora padrão', async () => {
    const todos = avisosDaDemonstracao(DADOS, DADOS.municipios.map((m) => avaliarMunicipio(DADOS, m.id)));
    const padrao = gestoraDaDemonstracao(DADOS, null)!;
    const carteira = new Set(DADOS.municipios.filter((m) => m.gestora_referencia === padrao.id).map((m) => m.id));
    const daCarteira = avisosDoPerfil(todos, 'gestora_referencia', carteira).length;
    // Sem o recorte, a gestora receberia também os das outras carteiras.
    expect(avisosDoPerfil(todos, 'gestora_referencia').length).toBeGreaterThan(daCarteira);
    abrir(`${R}/municipio/${FICHA}`);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    expect(screen.getByRole('button', { name: /^Alertas, / })).toHaveAccessibleName(`Alertas, ${daCarteira === 1 ? '1 novo' : `${daCarteira} novos`}`);
  });
});
