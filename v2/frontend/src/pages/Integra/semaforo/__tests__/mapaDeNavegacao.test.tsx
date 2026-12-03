/**
 * Mapa de navegação do Semáforo, no desenho V3 (especificação de fidelidade de 02/12/2026, tabela 1.2 e seções 2.1 a
 * 2.3): para cada um dos 7 perfis, os itens do menu da barra verde na ordem e com o texto do desenho, o destino de cada
 * um e o item ativo (`aria-current="page"`); a porta de entrada de cada perfil; e os links do Mapa da plataforma (N47).
 */
import type { JSX } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { HISTORIAS_SEMAFORO, gerarDadosSemaforo } from '../dados';
import { itemAtivo, perfilDaRota, PERFIS } from '../navegacao';
import SemaforoRoutes from '../SemaforoRoutes';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const FICHA = DADOS.municipios.find(
  (m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome && m.uf === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.uf,
)!.id;

/** O endereço atual, para conferir os redirecionamentos e o destino dos links. */
function Endereco(): JSX.Element {
  const { pathname } = useLocation();
  return <output aria-label="Endereço">{pathname}</output>;
}

function abrir(rota: string): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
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
    </MemoryRouter>,
  );
}

const endereco = (): string => screen.getByRole('status', { name: 'Endereço' }).textContent ?? '';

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
      ['Administração', 'administracao/parametros'],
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
      ['Relatórios mensais', 'pedagogica/relatorios'],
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
      ['Meus relatórios', 'coordenador'],
      ['Resultados dos meus municípios', 'coordenador/resultados'],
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

function conferirMenu(menu: Menu, ativo: string): void {
  const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
  const links = within(nav).getAllByRole('link');
  expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual(menu.map(([t, r]) => [t, `${R}/${r}`]));
  for (const l of links) {
    if (l.textContent === ativo) expect(l, ativo).toHaveAttribute('aria-current', 'page');
    else expect(l, l.textContent ?? '').not.toHaveAttribute('aria-current');
  }
}

describe('Semáforo — menu de cada perfil (G2, tabela 1.2)', { timeout: 60000 }, () => {
  test.each(MENUS)('%s: "Ver como" abre a porta; cada item leva à rota e fica ativo', async (perfil, selo, porta, menu) => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    await user.selectOptions(screen.getByLabelText('Ver como'), perfil);

    expect(endereco()).toBe(`${R}/${porta}`);
    const ativoNaPorta = menu.find(([, r]) => r === porta)![0];
    conferirMenu(menu, ativoNaPorta);
    // G3: o selo do perfil à direita da barra.
    expect(screen.getByText(selo, { selector: '.sem-selo' })).toBeInTheDocument();

    for (const [texto, rota] of menu) {
      const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
      await user.click(within(nav).getByRole('link', { name: texto }));
      expect(endereco()).toBe(`${R}/${rota}`);
      await screen.findByRole('heading', { level: 1 });
      conferirMenu(menu, texto);
    }
  });

  test('Articuladores: a porta é a Tela 10, sem barra nem menu (G4)', async () => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    await user.selectOptions(screen.getByLabelText('Ver como'), 'Articuladores municipais');
    expect(endereco()).toBe(`${R}/pesquisa`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
  });

  test('o "Ver como" fica na faixa da demonstração, fora da barra verde (G9), com os 7 perfis na ordem da tabela 1.2', async () => {
    abrir(`${R}/comite`);
    const verComo = await screen.findByLabelText('Ver como');
    expect(verComo.closest('.sem-barra')).toBeNull();
    expect(within(verComo).getAllByRole('option').map((o) => o.textContent)).toEqual([...MENUS.map(([p]) => p), 'Articuladores municipais']);
    // Trocar o perfil muda de página: o aviso vem antes (WCAG 3.2.2).
    expect(verComo).toHaveAccessibleDescription(/abre a porta de entrada dele/);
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
    ['spe', 'administracao/cadastro', 'administracao'],
    ['pedagogica', 'pedagogica/relatorios', 'relatorios'],
    ['pedagogica', 'pedagogica', 'pedagogica'],
    ['coordenador', 'coordenador/devolutiva/3', 'coordenador'],
    ['coordenador', 'coordenador/resultados', 'resultados'],
    ['lider', 'tarefas', null],
    ['spe', '', null],
    ['spe', 'pesquisa', null],
  ] as const)('%s em "%s": %s', (perfil, caminho, ativo) => {
    const { menu } = PERFIS.find((p) => p.chave === perfil)!;
    expect(itemAtivo(menu, caminho)).toBe(ativo);
  });

  test('o endereço aberto direto escolhe o perfil da porta; sem porta, o primeiro perfil que tem o item', () => {
    expect(perfilDaRota('comite')).toBe('spe');
    expect(perfilDaRota('gestora')).toBe('gestora_referencia');
    expect(perfilDaRota('pedagogica')).toBe('pedagogica');
    expect(perfilDaRota('coordenador')).toBe('coordenador');
    expect(perfilDaRota('ocorrencia/nova')).toBe('relacionamento');
    expect(perfilDaRota('rede')).toBe('lider');
    expect(perfilDaRota('pesquisa')).toBe('articulador');
    expect(perfilDaRota(`municipio/${FICHA}`)).toBe('gestora_referencia');
    expect(perfilDaRota('pedagogica/relatorios')).toBe('pedagogica');
    expect(perfilDaRota('')).toBe('spe');
  });

  test('na Ficha aberta pela SPE, nenhum item do menu fica ativo (1.2)', async () => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    await user.click(within(screen.getByRole('listitem', { name: 'Ponto de encontro' })).getByRole('link'));
    expect(endereco()).toBe(`${R}/municipio/${FICHA}`);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    conferirMenu(MENUS[0]![3], '');
  });
});

describe('Semáforo — links do Mapa da plataforma (N47 e M-08)', { timeout: 60000 }, () => {
  /** [cartão, link, rota, selo do perfil depois do clique]. */
  const LINKS: readonly (readonly [string, string, string, string | null])[] = [
    ['SPE e gestora operacional', 'Tela 1 · Painel do Comitê', 'comite', 'SPE'],
    ['SPE e gestora operacional', 'Tela 4 · Indicadores para a SPE', 'indicadores', 'SPE'],
    ['SPE e gestora operacional', 'Tela 11 · Administração', 'administracao/parametros', 'SPE'],
    ['Gestora de referência', 'Tela 3 · Painel da gestora', 'gestora', 'Gestora de referência'],
    ['Gestora de referência', 'Tela 9 · Reunião de escuta', 'escuta/nova', 'Gestora de referência'],
    ['Gestora pedagógica', 'Tela 6 · Painel da gestora pedagógica', 'pedagogica', 'Gestora pedagógica'],
    ['Gestora pedagógica', 'Tela 1 · Comitê', 'comite', 'Gestora pedagógica'],
    ['Coordenador pedagógico', 'Tela 7 · Painel do coordenador', 'coordenador', 'Coordenador'],
    ['Relacionamento e distribuidores', 'Tela 8 · Registro de ocorrência', 'ocorrencia/nova', 'Relacionamento'],
    ['Líder do NFP', 'Tela 5 · Semáforo (consulta)', 'rede', 'Líder do NFP'],
    ['Líder do NFP', 'Tela 2 · Ficha do município', `municipio/${FICHA}`, 'Líder do NFP'],
    ['Articuladores municipais', 'Tela 10 · Pesquisa no celular', 'pesquisa', null],
  ];

  test.each(LINKS)('%s: "%s" leva a %s e troca o "Ver como"', async (cartao, link, rota, selo) => {
    const user = userEvent.setup();
    abrir(R);
    await screen.findByRole('heading', { level: 1, name: /^Mapa da plataforma/ });
    const alvo = within(screen.getByRole('listitem', { name: cartao })).getByRole('link', { name: link });
    expect(alvo).toHaveAttribute('href', `${R}/${rota}`);
    await user.click(alvo);
    expect(endereco()).toBe(`${R}/${rota}`);
    await screen.findByRole('heading', { level: 1 });
    if (selo) expect(screen.getByText(selo, { selector: '.sem-selo' })).toBeInTheDocument();
    else expect(screen.queryByRole('navigation', { name: 'Telas do Semáforo' })).toBeNull();
  });
});
