/**
 * Mapa de navegação do Semáforo, no desenho V3 (especificação de fidelidade de 02/12/2026, tabela 1.2 e seções 2.1 a
 * 2.3, e o adendo de 03/12 com as Interfaces v4): para cada um dos 8 perfis (o Formador é o 8º, D19), os itens do menu da barra verde na ordem e com o texto do desenho, o destino de cada
 * um e o item ativo (`aria-current="page"`); a porta de entrada de cada perfil; e os links do Mapa da plataforma (N47).
 */
import type { JSX } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { AcessoContext, montarAcesso } from '../../../../contexts/AcessoContext';
import { HISTORIAS_SEMAFORO, gerarDadosSemaforo } from '../dados';
import { BarraDoTopo } from '../componentes/Moldura';
import { ehPropriaTela, itemAtivo, perfilDaRota, perfilPorChave, perfilServe, PERFIS } from '../navegacao';
import SemaforoRoutes from '../SemaforoRoutes';
import { POLICIES_DA_SPE } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const FICHA = DADOS.municipios.find(
  (m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome && m.uf === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.uf,
)!.id;

/** O endereço atual, para conferir os redirecionamentos e o destino dos links, e o "voltar" do navegador. */
function Endereco(): JSX.Element {
  const { pathname } = useLocation();
  const navegar = useNavigate();
  return (
    <>
      <output aria-label="Endereço">{pathname}</output>
      <button type="button" onClick={() => void navegar(-1)}>
        Voltar do navegador
      </button>
    </>
  );
}

/** Com as policies da SPE, que abre as Configurações (só ela e os superusuários; `configuracoes.test.tsx`). */
function abrir(rota: string): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <AcessoContext.Provider value={montarAcesso(POLICIES_DA_SPE, null)}>
        <Routes>
          <Route
            path={`${R}/*`}
            element={
              <>
                <SemaforoRoutes dados={DADOS} />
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

/** Escolhe o perfil no "Ver como" e abre a porta dele. */
async function verComo(user: ReturnType<typeof userEvent.setup>, perfil: string): Promise<void> {
  await user.selectOptions(screen.getByLabelText('Ver como'), perfil);
  await user.click(screen.getByRole('button', { name: 'Abrir' }));
}

type Menu = readonly (readonly [texto: string, rota: string])[];

/** Tabela 1.2 e 2.2: [perfil no "Ver como", selo, porta, menu na ordem do desenho]. */
const MENUS: readonly (readonly [string, string, string, Menu])[] = [
  [
    'SPE e gestora operacional',
    'SPE',
    'comite',
    [
      ['Comitê', 'comite'],
      ['Semáforo', 'rede'],
      ['Indicadores para a SPE', 'indicadores'],
      ['Tarefas', 'tarefas'],
      // Configurações (a Tela 11) é o último item, como em cada ferramenta (decisão do dono de 03/12/2026).
      ['Configurações', 'configuracoes/parametros'],
    ],
  ],
  [
    'Gestora de referência',
    'Gestora de referência',
    'gestora',
    [
      ['Meu painel', 'gestora'],
      ['Municípios', 'municipios'],
      ['Registrar', 'escuta/nova'],
      ['Tarefas', 'tarefas'],
      ['Semáforo', 'rede'],
    ],
  ],
  [
    'Gestora pedagógica',
    'Gestora pedagógica',
    'pedagogica',
    [
      ['Observações', 'pedagogica'],
      ['Relatórios do ciclo', 'pedagogica/relatorios'],
      ['Tarefas', 'tarefas'],
      ['Comitê', 'comite'],
      ['Semáforo', 'rede'],
      ['Municípios', 'municipios'],
    ],
  ],
  [
    'Coordenador pedagógico',
    'Coordenador',
    'coordenador',
    [
      ['Meu ciclo', 'coordenador'],
      ['Registrar', 'coordenador/registrar'],
      ['Relatório do ciclo', 'coordenador/relatorio'],
      ['Resultados dos meus municípios', 'coordenador/resultados'],
    ],
  ],
  // D19: o Formador entra pela Tela 7.2, com "Meu ciclo · Registrar".
  [
    'Formador',
    'Formador',
    'coordenador/registrar',
    [
      ['Meu ciclo', 'coordenador'],
      ['Registrar', 'coordenador/registrar'],
    ],
  ],
  [
    'Relacionamento e distribuidores',
    'Relacionamento',
    'ocorrencia/nova',
    [
      ['Nova ocorrência', 'ocorrencia/nova'],
      ['Minhas ocorrências', 'ocorrencias'],
    ],
  ],
  [
    'Líder do NFP',
    'Líder do NFP',
    'rede',
    [
      ['Semáforo', 'rede'],
      ['Comitê', 'comite'],
      ['Municípios', 'municipios'],
    ],
  ],
];

/** Os links do menu, na ordem, com o destino; o ativo com `aria-current` ("page" na própria tela, "true" numa subtela). */
function conferirMenu(menu: Menu, ativo: string, atual: 'page' | 'true' = 'page'): void {
  const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
  const links = within(nav).getAllByRole('link');
  // Na demonstração, "Meu painel" e "Tarefas" da gestora levam a gestora escolhida (`?gestora=`; PainelGestora.test).
  expect(links.map((l) => [l.textContent, l.getAttribute('href')?.split('?')[0]])).toEqual(menu.map(([t, r]) => [t, `${R}/${r}`]));
  for (const l of links) {
    if (l.textContent === ativo) expect(l, ativo).toHaveAttribute('aria-current', atual);
    else expect(l, l.textContent ?? '').not.toHaveAttribute('aria-current');
  }
}

describe('Semáforo — menu de cada perfil (G2, tabela 1.2)', { timeout: 60000 }, () => {
  test.each(MENUS)('%s: "Ver como" abre a porta; cada item leva à rota e fica ativo', async (perfil, selo, porta, menu) => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    await verComo(user, perfil);

    expect(endereco()).toBe(`${R}/${porta}`);
    const ativoNaPorta = menu.find(([, r]) => r === porta)![0];
    conferirMenu(menu, ativoNaPorta);
    // G3: o selo do perfil à direita da barra, lido como "Perfil: …".
    expect(screen.getByText(selo, { selector: '.sem-selo span' }).closest('.sem-selo')).toHaveTextContent(`Perfil: ${selo}`);

    for (const [texto, rota] of menu) {
      const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
      await user.click(within(nav).getByRole('link', { name: texto }));
      expect(endereco()).toBe(`${R}/${rota}`);
      await screen.findByRole('heading', { level: 1 });
      // "Configurações" é a seção: o "page" fica com a aba ativa da Z1.
      conferirMenu(menu, texto, texto === 'Configurações' ? 'true' : 'page');
    }
  });

  test('Articuladores: a porta é a Tela 10, sem barra nem menu (G4)', async () => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    await verComo(user, 'Articuladores municipais');
    expect(endereco()).toBe(`${R}/pesquisa`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
  });

  test('o "Ver como" fica na faixa da demonstração, fora da barra verde (G9), com os 8 perfis na ordem da tabela 1.2', async () => {
    abrir(`${R}/comite`);
    const verComo = await screen.findByLabelText('Ver como');
    expect(verComo.closest('.sem-barra')).toBeNull();
    expect(within(verComo).getAllByRole('option').map((o) => o.textContent)).toEqual([...MENUS.map(([p]) => p), 'Articuladores municipais']);
    // Trocar o perfil muda de página: o aviso vem antes (WCAG 3.2.2).
    expect(verComo).toHaveAccessibleDescription(/abre a porta de entrada dele/);
  });

  test('percorrer o "Ver como" não troca de tela: só o "Abrir" troca', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    const select = await screen.findByLabelText('Ver como');
    // No Chrome, cada seta num select fechado já dispara o `change`: a escolha sozinha não pode navegar.
    await user.selectOptions(select, 'Gestora de referência');
    await user.selectOptions(select, 'Coordenador pedagógico');
    expect(endereco()).toBe(`${R}/comite`);
    expect(select).toHaveValue('coordenador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(endereco()).toBe(`${R}/coordenador`);
  });

  // A Tela 5 é a porta da Líder: quem abre o endereço direto troca o perfil na primeira tentativa, e não na segunda.
  test.each([
    ['rede', 'Coordenador pedagógico', 'coordenador', 'Meu ciclo'],
    ['comite', 'Coordenador pedagógico', 'coordenador', 'Meu ciclo'],
    ['comite', 'Formador', 'formador', 'Registrar'],
    ['comite', 'Relacionamento e distribuidores', 'relacionamento', 'Minhas ocorrências'],
  ] as const)('aberto %s direto, o "Ver como" troca para %s na primeira tentativa', async (rota, perfil, chave, item) => {
    const user = userEvent.setup();
    abrir(`${R}/${rota}`);
    await screen.findByRole('heading', { level: 1 });
    await verComo(user, perfil);
    expect(endereco()).toBe(`${R}/${perfilPorChave(chave).porta}`);
    expect(screen.getByLabelText('Ver como')).toHaveValue(chave);
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: item })).toBeInTheDocument();
  });

  // A 1ª carga da página (endereço digitado, recarga, voltar) é navegação POP: o "Abrir" não pode ser desfeito por ela.
  test.each([
    ['comite', 4],
    [`municipio/${FICHA}`, 4],
    ['rede', 4],
    ['comite', 3],
  ] as const)('aberto direto em %s, o "Abrir" troca de perfil (%i) e não volta ao perfil da rota', async (inicio, indice) => {
    const user = userEvent.setup();
    abrir(`${R}/${inicio}`);
    await screen.findByRole('heading', { level: 1 });
    const [perfil, selo, porta, menu] = MENUS[indice]!;
    await verComo(user, perfil);
    expect(endereco()).toBe(`${R}/${porta}`);
    await screen.findByRole('heading', { level: 1 });
    conferirMenu(menu, menu.find(([, r]) => r === porta)![0]);
    expect(screen.getByText(selo, { selector: '.sem-selo span' })).toBeInTheDocument();
  });

  test('o "voltar" do navegador recalcula o perfil quando o de agora não tem a tela', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    await screen.findByRole('heading', { level: 1 });
    await verComo(user, 'Coordenador pedagógico');
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    await user.click(screen.getByRole('button', { name: 'Voltar do navegador' }));
    expect(endereco()).toBe(`${R}/comite`);
    await screen.findByRole('heading', { level: 1, name: 'Painel do Comitê de Satisfação' });
    conferirMenu(MENUS[0]![3], 'Comitê');
    expect(screen.getByLabelText('Ver como')).toHaveValue('spe');
  });

  test('o "voltar" do navegador mantém o perfil quando ele tem a tela', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    await user.click(within(nav).getByRole('link', { name: 'Comitê' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Municípios' }));
    await user.click(screen.getByRole('button', { name: 'Voltar do navegador' }));
    expect(endereco()).toBe(`${R}/comite`);
    expect(screen.getByLabelText('Ver como')).toHaveValue('lider');
  });

  test('V2 p. 4: a SPE, a Líder e a gestora pedagógica leem a Tela 9 sem registrar; o "voltar" não as troca pela gestora', () => {
    for (const chave of ['gestora_referencia', 'spe', 'lider', 'pedagogica'] as const) {
      expect(perfilServe(perfilPorChave(chave), 'escuta/nova'), chave).toBe(true);
    }
    for (const chave of ['coordenador', 'relacionamento', 'articulador'] as const) {
      expect(perfilServe(perfilPorChave(chave), 'escuta/nova'), chave).toBe(false);
    }
    // Quem abre o endereço direto continua entrando como a gestora de referência, a dona do "Registrar".
    expect(perfilDaRota('escuta/nova')).toBe('gestora_referencia');
  });
});

describe('Semáforo — item ativo fora da porta', { timeout: 20000 }, () => {
  test.each([
    // [perfil, caminho, item ativo]. Na Ficha, "Municípios" quando o perfil tem esse item; senão, nenhum (1.2).
    ['gestora_referencia', `municipio/${FICHA}`, 'municipios'],
    ['lider', `municipio/${FICHA}/plano-acao`, 'municipios'],
    ['spe', `municipio/${FICHA}`, null],
    // N21: a "Nova ocorrência" aberta pela gestora deixa "Registrar" ativo.
    ['gestora_referencia', 'ocorrencia/nova', 'registrar'],
    ['relacionamento', 'ocorrencia/nova', 'ocorrencia'],
    ['spe', 'configuracoes/cadastro', 'administracao'],
    ['pedagogica', 'pedagogica/relatorios', 'relatorios'],
    ['pedagogica', 'pedagogica', 'pedagogica'],
    // Adendo de 03/12: a devolutiva é um bloco de Resultados (D21); a 7.0 acende "Meu ciclo"; os registros, o relatório.
    ['coordenador', 'coordenador/devolutiva/3', 'resultados'],
    ['coordenador', 'coordenador/resultados', 'resultados'],
    ['coordenador', 'coordenador/inicio/3', 'coordenador'],
    ['coordenador', 'coordenador/registrar', 'registrarCiclo'],
    ['coordenador', 'coordenador/relatorio', 'relatorioCiclo'],
    ['coordenador', 'coordenador/registros', 'relatorioCiclo'],
    ['formador', 'coordenador/registrar', 'registrarCiclo'],
    ['formador', 'coordenador', 'coordenador'],
    ['formador', 'coordenador/relatorio', null],
    ['formador', 'coordenador/resultados', null],
    ['lider', 'tarefas', null],
    ['spe', '', null],
    ['spe', 'pesquisa', null],
    ['spe', 'relatorio-mensal', null],
  ] as const)('%s em "%s": %s', (perfil, caminho, ativo) => {
    const { menu } = PERFIS.find((p) => p.chave === perfil)!;
    expect(itemAtivo(menu, caminho)).toBe(ativo);
  });

  test('o endereço aberto direto escolhe o perfil da porta; sem porta, o primeiro perfil que tem o item', () => {
    expect(perfilDaRota('comite')).toBe('spe');
    expect(perfilDaRota('gestora')).toBe('gestora_referencia');
    expect(perfilDaRota('pedagogica')).toBe('pedagogica');
    expect(perfilDaRota('coordenador')).toBe('coordenador');
    expect(perfilDaRota('coordenador/relatorio')).toBe('coordenador');
    expect(perfilDaRota('coordenador/registrar')).toBe('formador');
    expect(perfilDaRota('ocorrencia/nova')).toBe('relacionamento');
    expect(perfilDaRota('rede')).toBe('lider');
    expect(perfilDaRota('pesquisa')).toBe('articulador');
    expect(perfilDaRota(`municipio/${FICHA}`)).toBe('gestora_referencia');
    expect(perfilDaRota('pedagogica/relatorios')).toBe('pedagogica');
    expect(perfilDaRota('')).toBe('spe');
    expect(perfilDaRota('configuracoes/parametros')).toBe('spe');
    // As rotas antigas: o endereço `relatorio-mensal` é a porta do coordenador; `lider`, a tela da SPE.
    expect(perfilDaRota('relatorio-mensal')).toBe('coordenador');
    expect(perfilDaRota('lider')).toBe('spe');
  });

  test('aria-current="page" só na própria tela do item; numa subtela (Ficha, plano, 7.0, registros do ciclo, N21), "true"', () => {
    expect(ehPropriaTela('municipios', 'municipios')).toBe(true);
    expect(ehPropriaTela('municipios', `municipio/${FICHA}`)).toBe(false);
    expect(ehPropriaTela('municipios', `municipio/${FICHA}/plano-acao`)).toBe(false);
    expect(ehPropriaTela('coordenador', 'coordenador/inicio/3')).toBe(false);
    expect(ehPropriaTela('relatorioCiclo', 'coordenador/registros')).toBe(false);
    expect(ehPropriaTela('relatorioCiclo', 'coordenador/relatorio')).toBe(true);
    expect(ehPropriaTela('registrar', 'ocorrencia/nova')).toBe(false);
    // "Configurações" é a seção em todas as abas, também nas Parâmetros: o "page" é só da aba ativa da Z1.
    expect(ehPropriaTela('administracao', 'configuracoes/parametros')).toBe(false);
    expect(ehPropriaTela('administracao', 'configuracoes/cadastro')).toBe(false);
  });

  test('o articulador não tem menu: a barra fica sem a navegação', () => {
    render(
      <MemoryRouter initialEntries={[`${R}/comite`]}>
        <BarraDoTopo perfil={perfilPorChave('articulador')} alertas={[]} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  test('na Ficha aberta pela SPE, nenhum item do menu fica ativo (1.2); com a gestora, "Municípios" fica, como subtela', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    await screen.findByRole('heading', { level: 1 });
    const daFicha = (await screen.findAllByRole('link')).find((l) => /\/municipio\/\d+$/.test(l.getAttribute('href') ?? ''))!;
    await user.click(daFicha);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    conferirMenu(MENUS[0]![3], '');
  });

  test('na Ficha aberta pela gestora de referência, "Municípios" acende com aria-current="true"', async () => {
    abrir(`${R}/municipio/${FICHA}`);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    conferirMenu(MENUS[1]![3], 'Municípios', 'true');
  });
});

describe('Semáforo — links do Mapa da plataforma (N47 e M-08)', { timeout: 60000 }, () => {
  /**
   * [cartão, link, rota, selo do perfil depois do clique]. A p1 do PDF não tem nenhum link (`links.md`): só a linha
   * "Entra em" vira link, pela proposta N47 (M-08); a segunda linha e o ponto de encontro ficam em texto, como no desenho.
   */
  const LINKS: readonly (readonly [string, string, string, string | null])[] = [
    ['SPE e gestora operacional', 'Tela 1 · Painel do Comitê', 'comite', 'SPE'],
    ['Gestora de referência', 'Tela 3 · Painel da gestora', 'gestora', 'Gestora de referência'],
    ['Gestora pedagógica', 'Tela 6 · Painel da gestora pedagógica', 'pedagogica', 'Gestora pedagógica'],
    ['Coordenador pedagógico e formador', 'Tela 7.1 · Painel do ciclo', 'coordenador', 'Coordenador'],
    ['Relacionamento e distribuidores', 'Tela 8 · Registro de ocorrência', 'ocorrencia/nova', 'Relacionamento'],
    ['Líder do NFP', 'Tela 5 · Semáforo (consulta)', 'rede', 'Líder do NFP'],
    ['Articuladores municipais', 'Tela 10 · Pesquisa no celular', 'pesquisa', null],
  ];

  test.each(LINKS)('%s: "%s" leva a %s e troca o "Ver como"', async (cartao, link, rota, selo) => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    const cartaoEl = screen.getByRole('listitem', { name: cartao });
    // Um link só por cartão, o da linha "Entra em"; no do coordenador e formador, também o "Começa na Tela 7.0" (inferido,
    // em Para validar). "Registra na 7.2 e envia o relatório na 7.3" fica em texto, como no i4 p01.
    const links = cartao === 'Coordenador pedagógico e formador' ? ['Tela 7.0 · Início no município', link] : [link];
    expect(within(cartaoEl).getAllByRole('link').map((l) => l.textContent)).toEqual(links);
    const alvo = within(cartaoEl).getByRole('link', { name: link });
    expect(alvo).toHaveAttribute('href', `${R}/${rota}`);
    await user.click(alvo);
    expect(endereco()).toBe(`${R}/${rota}`);
    await screen.findByRole('heading', { level: 1 });
    if (selo) expect(screen.getByText(selo, { selector: '.sem-selo span' })).toBeInTheDocument();
    else expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
  });

  test('cartão do coordenador: "Tela 7.0 · Início no município" abre a tela com o perfil do coordenador', async () => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    const cartao = screen.getByRole('listitem', { name: 'Coordenador pedagógico e formador' });
    expect(cartao).toHaveTextContent('Registra na 7.2 e envia o relatório na 7.3');
    await user.click(within(cartao).getByRole('link', { name: 'Tela 7.0 · Início no município' }));
    expect(endereco()).toMatch(/^\/integra\/semaforo\/coordenador\/inicio\/\d+$/);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByLabelText('Ver como')).toHaveValue('coordenador');
  });

  test('decisão do dono de 03/12: o cartão da SPE diz "Tela 11 · Configurações", por cima do "Administração" do i4 p01', async () => {
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    const cartao = screen.getByRole('listitem', { name: 'SPE e gestora operacional' });
    expect(cartao).toHaveTextContent('Também usa: Tela 4 · Indicadores para a SPE e Tela 11 · Configurações');
    expect(cartao).not.toHaveTextContent('Administração');
  });

  test('o ponto de encontro fica em texto: abrir a Ficha sem trocar o perfil feriria a D5', async () => {
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    const encontro = screen.getByRole('listitem', { name: 'Ponto de encontro' });
    expect(within(encontro).queryByRole('link')).toBeNull();
    expect(within(encontro).getByText('Tela 2 · Ficha do município')).toHaveClass('font-bold');
  });
});
