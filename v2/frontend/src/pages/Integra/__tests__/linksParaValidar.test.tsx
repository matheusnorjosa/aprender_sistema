/**
 * "Para validar no dia 21": cada pergunta em aberto leva à tela sobre a qual ela pergunta, em outra aba, e cada destino
 * abre a própria tela (sem redirecionar e sem "Sem acesso"), na zona e no perfil pedidos.
 */
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { AcessoContext, montarAcesso } from '../../../contexts/AcessoContext';
import IntegraLayout from '../IntegraLayout';
import ParaValidarPage from '../ParaValidarPage';

const TODAS = ['access_integra', 'access_ica', 'manage_ica_pesos'];

/** Endereço do link → o h1 da tela e, com `?perfil=`, o selo do perfil. */
const DESTINOS: readonly (readonly [href: string, h1: string, perfil?: string])[] = [
  ['/integra/ica', 'Painel do ICA'],
  ['/integra/ica/alertas', 'Alertas'],
  ['/integra/ica/historico#zona=Dispers%C3%A3o%20da%20equipe', 'Histórico semestral'],
  ['/integra/ica/simulador', 'Simulador de remanejamento'],
  ['/integra/deslocamento/regras#zona=Regras%20do%20c%C3%A1lculo', 'Como o tempo é calculado'],
  ['/integra/deslocamento/coordenadores', 'Soma por coordenador'],
  ['/integra/semaforo/comite', 'Painel do Comitê de Satisfação'],
  ['/integra/semaforo/configuracoes/parametros#zona=Vig%C3%AAncia%20e%20registro', 'Configurações · parâmetros do Semáforo'],
  ['/integra/semaforo/configuracoes/parametros#zona=Regras%20do%20Sem%C3%A1foro', 'Configurações · parâmetros do Semáforo'],
  ['/integra/semaforo/rede#zona=Encontros%20de%20balan%C3%A7o%20anual', 'Semáforo · visão geral da rede'],
  ['/integra/semaforo/rede', 'Semáforo · visão geral da rede'],
  ['/integra/semaforo/pesquisa', 'Pesquisa de satisfação no celular'],
  ['/integra/semaforo/ocorrencia/nova#zona=De%20onde%20veio', 'Registro de ocorrência', 'Relacionamento'],
  ['/integra/semaforo/ocorrencia/nova?perfil=gestora_referencia#zona=De%20onde%20veio', 'Registro de ocorrência', 'Gestora de referência'],
  ['/integra/semaforo/ocorrencia/nova#zona=In%C3%ADcio%20dos%2032%20passos', 'Registro de ocorrência', 'Relacionamento'],
  ['/integra/semaforo/pedagogica', 'Painel da gestora pedagógica'],
  ['/integra/semaforo/pedagogica#zona=Registro%20da%20observa%C3%A7%C3%A3o', 'Painel da gestora pedagógica'],
  ['/integra/semaforo/coordenador/inicio/72#zona=Seus%20registros%20de%20in%C3%ADcio', 'Início no município: da chegada ao plano'],
  ['/integra/semaforo/coordenador/inicio/72#zona=Prazos%20e%20situa%C3%A7%C3%A3o', 'Início no município: da chegada ao plano'],
  ['/integra/semaforo/coordenador', 'Painel do ciclo do coordenador'],
  ['/integra/semaforo/coordenador#zona=Pr%C3%A9via%20do%20Indicador%203', 'Painel do ciclo do coordenador'],
  ['/integra/semaforo/coordenador/registrar?perfil=coordenador', 'Registro rápido da atividade', 'Coordenador'],
  ['/integra/semaforo/coordenador/relatorio', 'Relatório do ciclo: conferir e enviar'],
  ['/integra/semaforo/coordenador/relatorio#zona=N%C3%A3o%20realizado', 'Relatório do ciclo: conferir e enviar'],
  ['/integra/semaforo/coordenador/resultados', 'Resultados dos meus municípios'],
  ['/integra/semaforo/coordenador/registros', 'Registros do ciclo'],
  ['/integra/semaforo/municipio/69?aba=ocorrencias', 'Ficha do município'],
  ['/integra/semaforo/municipio/24?aba=ocorrencias', 'Ficha do município'],
  ['/integra/semaforo/municipio/5#zona=Resposta%20ao%20vermelho', 'Ficha do município'],
  ['/integra/semaforo/municipio/10#zona=Resposta%20ao%20amarelo', 'Ficha do município'],
  ['/integra/semaforo/escuta/nova?municipio=5', 'Registro da reunião de escuta e do momento reservado'],
  ['/integra/semaforo/indicadores#zona=Metas%20do%20processo', 'Indicadores para a SPE'],
  ['/integra/semaforo/indicadores#zona=Satisfa%C3%A7%C3%A3o%20m%C3%A9dia%20por', 'Indicadores para a SPE'],
];

function Onde(): React.JSX.Element {
  const l = useLocation();
  return <output data-testid="onde">{l.pathname}</output>;
}

function abrir(href: string, policies: readonly string[] = TODAS): void {
  render(
    <MemoryRouter initialEntries={[href]}>
      <AcessoContext.Provider value={montarAcesso(policies, null)}>
        <Routes>
          <Route path="/integra/*" element={<IntegraLayout />} />
        </Routes>
        <Onde />
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
}

const NOME = /^Ver a tela: .+ \(abre em outra aba\)$/;

describe('Para validar: cada pergunta em aberto leva à tela', { timeout: 60000 }, () => {
  test('todo cartão e toda pergunta em aberto têm link, em outra aba; os destinos são os da lista', async () => {
    render(
      <MemoryRouter>
        <ParaValidarPage />
      </MemoryRouter>,
    );
    const cartoes = await screen.findAllByRole('article');
    const emAberto = within(screen.getByRole('heading', { level: 3, name: 'Em aberto: decidir no dia 21' }).closest('section')!);
    const perguntas = emAberto.getAllByRole('button', { name: /Enviar resposta/ }).map((b) => b.closest('li')!);
    expect(cartoes.length + perguntas.length).toBe(24);
    for (const c of [...cartoes, ...perguntas]) {
      const links = within(c).getAllByRole('link', { name: NOME });
      for (const a of links) expect(a).toHaveAttribute('target', '_blank');
    }
    const usados = new Set(screen.getAllByRole('link', { name: NOME }).map((a) => a.getAttribute('href')));
    expect([...usados].sort()).toEqual(DESTINOS.map(([href]) => href).sort());
  });

  test.each(DESTINOS)('%s abre a tela', async (href, h1, perfil) => {
    abrir(href);
    expect(await screen.findByRole('heading', { level: 1, name: h1 })).toBeInTheDocument();
    expect(screen.getByTestId('onde').textContent).toBe(href.split(/[?#]/)[0]);
    expect(document.body).not.toHaveTextContent(/Sem acesso|Município não encontrado/);
    if (perfil) expect(screen.getByText('Perfil:').parentElement).toHaveTextContent(`Perfil: ${perfil}`);
    const zona = new URLSearchParams(href.split('#')[1] ?? '').get('zona');
    // O foco tem de estar no título da zona (no `body`, o texto dela também aparece).
    if (zona)
      await waitFor(() => {
        expect(document.activeElement?.tagName).toMatch(/^H[23]$/);
        expect(document.activeElement).toHaveTextContent(zona);
      });
  });

  test('o `?perfil=` é só o "Ver como": não abre o que a conta não abre', async () => {
    abrir('/integra/semaforo/configuracoes/parametros?perfil=spe', ['access_integra']);
    expect(await screen.findByRole('heading', { name: /Sem acesso/ })).toBeInTheDocument();
  });

  test.each(['nao_existe', 'articulador'])('`?perfil=%s`, que a tela não tem, vale o perfil da própria tela', async (pedido) => {
    abrir(`/integra/semaforo/ocorrencia/nova?perfil=${pedido}`);
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    expect(screen.getByText('Perfil:').parentElement).toHaveTextContent('Perfil: Relacionamento');
  });
});
