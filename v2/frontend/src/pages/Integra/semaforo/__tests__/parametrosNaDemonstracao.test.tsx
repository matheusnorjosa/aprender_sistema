/**
 * PR P2: os parâmetros da Tela 11 moram no estado da demonstração e valem só no ciclo aberto. A cor sugerida dele e as
 * tarefas que nascem seguem os números novos; os ciclos fechados ficam como foram publicados.
 */
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { avisosDaDemonstracao } from '../avisos';
import { conferirRascunho, rascunhoDe, type Rascunho } from '../camposDosParametros';
import Comite from '../Comite';
import { BarraDoTopo } from '../componentes/Moldura';
import { RespostaACadaCor } from '../componentes/RespostaACadaCor';
import { somarDiasUteisComFeriados } from '../feriados';
import { aplicarVermelhoAutomatico, gerarDadosSemaforo, periodoDoCiclo, prazoDaPesquisaNoMunicipio, type DadosSemaforo } from '../dados';
import FichaMunicipio from '../FichaMunicipio';
import IndicadoresSpe from '../IndicadoresSpe';
import { PerfilContext, perfilPorChave } from '../navegacao';
import PainelGestora from '../PainelGestora';
import { RelatoriosDoCicloDaPedagogica } from '../PainelPedagogica';
import { PARAMETROS_PADRAO, type Parametros } from '../parametros';
import { corNps, horasEntre, ROTULO_COR, somarDiasUteis } from '../regras';
import PainelDoCiclo, { ComoLerDoCiclo } from '../PainelDoCiclo';
import RegistroEscuta from '../RegistroEscuta';
import { prazoDe, registrarInicio } from '../registroDoCoordenador';
import RegistroRapido from '../RegistroRapido';
import RelatorioDoCiclo, { ComoLerDoRelatorio } from '../RelatorioDoCiclo';
import { ResultadosDosMeusMunicipios } from '../ResultadosDoCoordenador';
import { ALTERACOES_DE_EXEMPLO, corConfirmada, SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';

const wrapper = ({ children }: { children: ReactNode }) => <SemaforoDemoProvider>{children}</SemaforoDemoProvider>;

const DADOS = gerarDadosSemaforo();

/** Salva `p` como a Tela 11 faria e só depois mostra a tela. */
function ComOsNovos({ p, children }: { p: Parametros; children: ReactNode }): ReactNode {
  const { parametros, salvarParametros } = useSemaforoDemo();
  useEffect(() => salvarParametros(p, [], 'SPE'), [p, salvarParametros]);
  return parametros === p ? children : null;
}

function mostrar(p: Parametros, tela: ReactNode, rota = '/tela', caminho = '/tela', dados?: DadosSemaforo): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <SemaforoDemoProvider {...(dados && { dados })}>
        <ComOsNovos p={p}>
          <Routes>
            <Route path={caminho} element={tela} />
          </Routes>
        </ComOsNovos>
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
}

const com = (mudar: (p: Parametros) => void): Parametros => {
  const p = structuredClone(PARAMETROS_PADRAO);
  mudar(p);
  return p;
};

describe('parâmetros da Tela 11 na demonstração', () => {
  it('começa no padrão, com as duas alterações de exemplo do desenho', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    expect(result.current.parametros).toBe(PARAMETROS_PADRAO);
    expect(result.current.alteracoes).toEqual(ALTERACOES_DE_EXEMPLO);
    expect(result.current.mudouNaSessao).toBe(false);
  });

  it('a faixa nova muda a cor sugerida do ciclo aberto e não mexe nos ciclos fechados', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const antes = result.current.situacoes;
    // NPS em vermelho abaixo de 10,5: quem tem NPS no ciclo aberto fica vermelho. (O cronograma do ciclo aberto fica
    // "pendente" até o relatório do ciclo, d3 p10, e não serve de exemplo.)
    const alvo = antes.find((s) => {
      const atual = s.ciclos.at(-1)!;
      const nps = atual.resultado.avaliacoes.find((a) => a.indicador === 'nps');
      return nps && nps.cor !== 'sem_dado' && nps.cor !== 'vermelho' && atual.resultado.cor !== 'vermelho';
    });
    expect(alvo).toBeDefined();
    const p = com((x) => {
      x.faixas.nps = { verde: 11, amarelo: 10.5 };
    });
    act(() => result.current.salvarParametros(p, [{ oque: 'faixa amarela do NPS', de: '7', para: '10,5' }], 'SPE'));
    const depois = result.current.situacoes.find((s) => s.municipio === alvo!.municipio)!;
    expect(depois.ciclos.at(-1)!.resultado.cor).toBe('vermelho');
    expect(depois.ciclos.slice(0, -1).map((c) => c.resultado)).toEqual(alvo!.ciclos.slice(0, -1).map((c) => c.resultado));
    expect(result.current.mudouNaSessao).toBe(true);
    expect(result.current.alteracoes[0]).toEqual({
      data: result.current.dados.data_referencia,
      quem: 'SPE',
      oque: 'faixa amarela do NPS',
      de: '7',
      para: '10,5',
    });
  });

  it('as tarefas que nascem depois de salvar usam o prazo novo; restaurar volta ao padrão', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const hoje = result.current.dados.data_referencia;
    const p = com((x) => {
      x.prazos_tarefas.plano_acao.valor = 1;
    });
    act(() => result.current.salvarParametros(p, [{ oque: 'prazo do plano de ação', de: '15', para: '1 dias úteis' }], 'SPE'));
    const s = result.current.situacoes.find((x) => x.cor_vigente !== 'vermelho')!;
    // A Tela 1: a SPE confere e abre o Comitê, que confirma todas as cores (esta em vermelho) e publica; as tarefas nascem
    // na publicação.
    act(() => void result.current.conferirComite('SPE'));
    for (const x of result.current.situacoes) {
      if (x.municipio !== s.municipio && corConfirmada(x, result.current.confirmacoes) !== null) continue;
      const sugerida = x.ciclos.at(-1)!.resultado.cor;
      const cor = x.municipio === s.municipio ? 'vermelho' : sugerida;
      act(() => void result.current.confirmarCor(x.municipio, cor, cor === sugerida ? null : 'Teste do prazo novo'));
    }
    let ok = false;
    act(() => {
      ok = result.current.publicarSemaforo().ok;
    });
    expect(ok).toBe(true);
    const plano = result.current.dados.tarefas.filter((t) => t.municipio === s.municipio && t.chave === 'plano_acao').at(-1)!;
    expect(plano.criada_em).toBe(hoje);
    expect(plano.prazo_em).toBe(somarDiasUteis(hoje, 1));

    act(() => result.current.restaurar());
    expect(result.current.parametros).toBe(PARAMETROS_PADRAO);
    expect(result.current.alteracoes).toEqual(ALTERACOES_DE_EXEMPLO);
  });

  it('a resposta à pesquisa registrada depois de salvar usa o prazo novo da pesquisa', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const { dados } = result.current;
    // Hoje (07/12) é depois do dia seguinte ao envio (01/12): com 1 dia de prazo, a resposta de hoje chega fora dele.
    act(() => result.current.salvarParametros(com((x) => void (x.dias_pesquisa = 1)), [], 'SPE'));
    const m = dados.municipios.find((x) => !dados.respostas.some((r) => r.municipio === x.id && r.ciclo === dados.ciclo_atual))!;
    act(() => {
      result.current.registrarResposta({
        municipio: m.id,
        funcao_respondente: 'Técnico(a)',
        identificacao: null,
        itens: [3, 3, 3, 3, 3, 3],
        nps: 9,
        comentario: '',
      });
    });
    expect(result.current.dados.respostas.at(-1)).toMatchObject({ municipio: m.id, no_prazo: false });
  });

  it('o prazo novo da pesquisa vale também para as respostas que já estavam no ciclo aberto', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const { dados } = result.current;
    const p = com((x) => void (x.dias_pesquisa = 2));
    const prazoDe = (municipio: number) => prazoDaPesquisaNoMunicipio(dados, municipio, dados.ciclo_atual, p)!;
    const i5 = (municipio: number) =>
      result.current.situacoes
        .find((s) => s.municipio === municipio)!
        .ciclos.at(-1)!
        .resultado.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa')!.cor;
    // Respondeu no ciclo aberto, mas só depois do prazo novo (2 dias depois do envio do município): com o padrão (10 dias), "respondeu".
    const doCiclo = (municipio: number) => dados.respostas.filter((r) => r.municipio === municipio && r.ciclo === dados.ciclo_atual);
    const alvo = dados.municipios.find((m) => doCiclo(m.id).length > 0 && doCiclo(m.id).every((r) => r.respondida_em > prazoDe(m.id)) && i5(m.id) === 'verde');
    expect(alvo).toBeDefined();

    act(() => result.current.salvarParametros(p, [], 'SPE'));
    expect(i5(alvo!.id)).not.toBe('verde');
    const depois = result.current.dados.respostas;
    expect(depois.filter((r) => r.municipio === alvo!.id && r.ciclo === dados.ciclo_atual).map((r) => r.no_prazo)).not.toContain(true);
    // Os ciclos fechados ficam como foram publicados.
    expect(depois.filter((r) => r.ciclo !== dados.ciclo_atual)).toEqual(dados.respostas.filter((r) => r.ciclo !== dados.ciclo_atual));
  });

  it('a cor já confirmada cuja sugerida muda com o parâmetro novo volta a pedir confirmação; as outras seguem', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const confirmadas = () => result.current.situacoes.filter((s) => corConfirmada(s, result.current.confirmacoes) !== null);
    const antes = confirmadas().length;
    const sugerida = (id: number) => result.current.situacoes.find((s) => s.municipio === id)!.ciclos.at(-1)!.resultado.cor;
    const de = new Map(result.current.situacoes.map((s) => [s.municipio, s.ciclos.at(-1)!.resultado.cor]));
    // Cronograma em vermelho abaixo de 999%: quem tem cronograma no ciclo aberto passa a vermelho.
    act(() => result.current.salvarParametros(com((x) => void (x.faixas.cronograma = { verde: 1000, amarelo: 999 })), [], 'SPE'));
    const mudou = [...de].filter(([id, cor]) => sugerida(id) !== cor).map(([id]) => id);
    const confirmadaQueMudou = mudou.filter((id) => result.current.confirmacoes[id] !== undefined);
    expect(mudou.length).toBeGreaterThan(0);
    expect(confirmadaQueMudou).toEqual([]);
    expect(confirmadas().length).toBeLessThan(antes);
    // Quem não mudou de sugerida segue confirmado.
    const seguiu = Object.keys(result.current.confirmacoes).map(Number);
    expect(seguiu.length).toBeGreaterThan(0);
    for (const id of seguiu) expect(result.current.confirmacoes[id]!.cor).toBe(sugerida(id));
  });

  it('salvar não muda a cor em vigor na hora, nem com o vermelho imediato sugerido: quem decide é o Comitê', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const vigentes = result.current.situacoes.map((s) => s.cor_vigente);
    const { decisoes, tarefas } = result.current.dados;
    const p = com((x) => {
      x.faixas.nps = { verde: 10, amarelo: 9.9 };
      x.faixas.media_pesquisa = { verde: 5, amarelo: 4.5 };
    });
    act(() => result.current.salvarParametros(p, [], 'SPE'));
    const imediatos = result.current.situacoes.filter((s) => s.ciclos.at(-1)!.resultado.vermelho_imediato && s.cor_vigente !== 'vermelho');
    expect(imediatos.length).toBeGreaterThan(0);
    expect(result.current.situacoes.map((s) => s.cor_vigente)).toEqual(vigentes);
    expect(result.current.dados.decisoes).toBe(decisoes);
    expect(result.current.dados.tarefas).toBe(tarefas);
  });
});

describe('os textos das telas seguem os números salvos na Tela 11', { timeout: 60000 }, () => {
  const p = com((x) => {
    x.dias_uteis_ata = 8;
    x.dia_util_do_relatorio = 9;
    x.amarelos_para_vermelho = 2;
  });

  /** A tela com a gestora de referência: só ela marca a reunião de escuta e registra a ata (V2 p. 4). */
  const daGestora = (tela: ReactNode): ReactNode => (
    <PerfilContext.Provider value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined }}>{tela}</PerfilContext.Provider>
  );

  it('Tela 7.1: o prazo do relatório do ciclo em andamento', async () => {
    mostrar(p, <PainelDoCiclo />);
    const prazo = periodoDoCiclo(DADOS.ciclo_atual, p).prazo_relatorio.split('-').reverse().join('/').slice(0, 5);
    expect(await screen.findByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').includes(`relatório do ciclo até ${prazo} (9º dia útil após o fim)`))).toBeInTheDocument();
  });

  it('Tela 9: o prazo da ata da reunião nova', async () => {
    mostrar(p, daGestora(<RegistroEscuta />));
    expect(await screen.findByText(/^Ata até/)).toHaveTextContent(/\(8 dias úteis\)$/);
  });

  it('painel da gestora: o prazo da ata', async () => {
    mostrar(p, <PainelGestora />);
    // Com 8 dias úteis, nenhuma ata da carteira passa do prazo: o selo das atas (Z4) diz o prazo novo.
    expect(await screen.findByText(/^\d+ · prazo 8 dias úteis$/)).toBeInTheDocument();
  });

  it('Comitê: a faixa do vermelho imediato diz o limite salvo ("NPS abaixo de 6")', async () => {
    // Acopiara responde com NPS 2 (no lugar das respostas que tinha no ciclo), no prazo dele (envio em 20/10, até 30/10):
    // vermelho na hora, à espera do Comitê.
    const m = DADOS.municipios.find((x) => x.nome === 'Acopiara' && x.uf === 'CE')!;
    const resposta = {
      id: Math.max(...DADOS.respostas.map((r) => r.id)) + 1,
      municipio: m.id,
      ciclo: DADOS.ciclo_atual,
      respondida_em: '2026-10-25',
      no_prazo: true,
      funcao_respondente: 'Articulador(a) municipal',
      identificacao: null,
      itens: [4, 4, 4, 4, 4, 4],
      nps: 2,
      comentario: '',
    };
    const outras = DADOS.respostas.filter((r) => !(r.municipio === m.id && r.ciclo === DADOS.ciclo_atual));
    const dados = aplicarVermelhoAutomatico({ ...DADOS, respostas: [...outras, resposta] }, m.id, DADOS.data_referencia);
    mostrar(com((x) => void (x.faixas.nps = { verde: 9, amarelo: 6 })), <Comite />, '/tela', '/tela', dados);
    expect(await screen.findByText(/passaram a vermelho fora do ciclo/)).toHaveTextContent('Acopiara-CE (NPS abaixo de 6)');
  });
});

describe('o parâmetro novo não muda o histórico: vale do ciclo aberto em diante', { timeout: 60000 }, () => {
  const inicio = periodoDoCiclo(DADOS.ciclo_atual).inicio;
  const respondidas = DADOS.ocorrencias.filter((o) => o.respondida_em !== null);
  // Uma ocorrência de ciclo fechado, respondida entre 1 h e 48 h, a única respondida do município.
  const fechada = respondidas.find((o) => {
    const horas = horasEntre(o.registrada_em, o.respondida_em!);
    return o.data < inicio && o.data.startsWith('2026-') && horas > 1 && horas <= 48 && respondidas.filter((x) => x.municipio === o.municipio).length === 1;
  })!;
  const meta1 = com((x) => void (x.meta_resposta_horas = 1));

  it('parametrosDaData: o salvo a partir do início do ciclo aberto; antes, o padrão', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    act(() => result.current.salvarParametros(meta1, [], 'SPE'));
    expect(result.current.parametrosDaData(inicio)).toBe(meta1);
    expect(result.current.parametrosDaData(DADOS.data_referencia)).toBe(meta1);
    expect(result.current.parametrosDaData(fechada.data)).toBe(PARAMETROS_PADRAO);
  });

  it('ficha do município: a ocorrência do ciclo fechado não é julgada pela meta nova', async () => {
    expect(fechada).toBeDefined();
    mostrar(meta1, <FichaMunicipio />, `/integra/semaforo/municipio/${fechada.municipio}`, '/integra/semaforo/municipio/:id');
    // No desenho V3 (PR G), a coluna Resposta da Ficha mostra só as horas corridas (decisão 50), sem julgar a meta.
    const tabela = await screen.findByRole('table', { name: 'Ocorrências' });
    expect(tabela).not.toHaveTextContent('fora da meta');
    expect(tabela).not.toHaveTextContent('meta de 1 h');
  });

  it('indicadores para a SPE: o ciclo publicado segue a meta de 48 h; o ciclo aberto, a da Tela 11', async () => {
    const user = userEvent.setup();
    const rota = '/integra/semaforo/indicadores';
    mostrar(meta1, <IndicadoresSpe />, rota, rota);
    const metaDoTempo = (): string | null | undefined =>
      within(screen.getByRole('region', { name: 'Metas do processo' })).getByText(/^meta ≤/).firstChild?.textContent;
    // Abre no último ciclo fechado (o publicado): a meta dele é a de antes.
    expect(await screen.findByRole('region', { name: 'Metas do processo' })).toBeInTheDocument();
    expect(metaDoTempo()).toMatch(/^meta ≤\s48\sh$/);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Período' }), DADOS.ciclo_atual);
    expect(metaDoTempo()).toMatch(/^meta ≤\s1\sh$/);
  });

  it('relatórios do ciclo: o prazo novo vale do ciclo aberto em diante; o texto, a data e o selo dizem o mesmo', async () => {
    const sete = com((x) => void (x.dia_util_do_relatorio = 7));
    mostrar(sete, <RelatoriosDoCicloDaPedagogica />);
    // O Ciclo 4 · 2026 fecha no sábado 02/01/2027: o 7º dia útil é 12/01.
    const ciclo4 = await screen.findByRole('region', { name: 'Ciclo 4 · 2026' });
    expect(within(ciclo4).getByText('Prazo: 7º dia útil após o fim do ciclo (12/01)')).toBeInTheDocument();
    // O Ciclo 3 fechou antes do ciclo aberto: segue o prazo de antes.
    expect(within(screen.getByRole('region', { name: 'Ciclo 3 · 2026' })).getByText('Prazo: 5º dia útil após o fim do ciclo (26/10)')).toBeInTheDocument();
  });

  it('7.3: o Indicador 3 do ciclo fechado segue a faixa de antes', async () => {
    // Uma faixa que nenhum número alcança: com ela, o 100% do Ciclo 3 sairia do verde.
    const inalcancavel = com((x) => void (x.faixas.cronograma.verde = 101));
    mostrar(inalcancavel, <RelatorioDoCiclo />);
    const resumo = await screen.findByRole('region', { name: /Resumo por município/ });
    const linhas = within(resumo).getAllByRole('row').filter((r) => /Indicador 3:\d+%/.test(r.textContent ?? ''));
    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) expect(l).toHaveTextContent('100% · Verde');
  });

  it('Resultados: a média e o NPS do ciclo fechado seguem as faixas de antes', async () => {
    const inalcancavel = com((x) => {
      x.faixas.nps.verde = 11;
      x.faixas.nps.amarelo = 10.5;
    });
    // B1b: a pesquisa do ciclo aberto já fechou nos municípios que enviaram no início (20/10). Sem os envios do ciclo
    // aberto, o último ciclo com a pesquisa encerrada é o 2026.3, já fechado.
    const semEnvioNoAberto: DadosSemaforo = { ...DADOS, envios: DADOS.envios.filter((e) => e.ciclo !== DADOS.ciclo_atual) };
    mostrar(inalcancavel, <ResultadosDosMeusMunicipios />, '/tela', '/tela', semEnvioNoAberto);
    const z1 = await screen.findByRole('region', { name: /Como meus municípios avaliam/ });
    const nps = within(z1).getByText(/^(Verde|Amarelo|Vermelho) \d+,\d\d$/);
    const valor = Number(nps.textContent.split(' ')[1]?.replace(',', '.'));
    expect(nps.textContent).toMatch(new RegExp(`^${ROTULO_COR[corNps(valor, PARAMETROS_PADRAO)]} `));
  });
});

describe('o que a Tela 11 grava é o que as telas leem', () => {
  /** Os parâmetros como a Tela 11 os grava: pelo rascunho dos campos dela. */
  const daTela11 = (mudar: Partial<Rascunho>): Parametros => conferirRascunho({ ...rascunhoDe(PARAMETROS_PADRAO), ...mudar }, PARAMETROS_PADRAO).parametros!;
  const doCoordenador = (tela: ReactNode): ReactNode => (
    <PerfilContext.Provider value={{ perfil: perfilPorChave('coordenador'), escolher: () => undefined }}>{tela}</PerfilContext.Provider>
  );

  it('o prazo de "atenção" vale nas ações abertas, também nas do registro feito depois, e volta com o padrão', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const hoje = result.current.dados.data_referencia;
    const situacaoDe = (id: number) => result.current.dados.acoes_plano.find((a) => a.id === id)!.situacao;
    const longe = result.current.dados.acoes_plano.find((a) => a.situacao === 'no_prazo' && prazoDe(a) <= somarDiasUteisComFeriados(hoje, 30))!;
    expect(longe).toBeDefined();
    const p = daTela11({ prazo_atencao_plano: '30' });
    act(() => result.current.salvarParametros(p, [], 'SPE'));
    expect(situacaoDe(longe.id)).toBe('atencao');

    // A ação 4 provisória do início novo vence em 10 dias úteis: no padrão seria "no prazo".
    const sobral = result.current.dados.municipios.find((m) => m.nome === 'Sobral')!.id;
    const pedido = { municipio: sobral, coordenador: result.current.dados.coordenador_da_porta, ordem: '2026-11-03', entrega: '2026-11-23', boas_vindas: '2026-12-04', nova_venda: false };
    act(() => result.current.registrarDoCoordenador((c) => registrarInicio(c, pedido, hoje, p)));
    expect(result.current.dados.acoes_plano.at(-1)!.situacao).toBe('atencao');

    act(() => result.current.salvarParametros(PARAMETROS_PADRAO, [], 'SPE'));
    expect(situacaoDe(longe.id)).toBe('no_prazo');
  });

  it('Tela 7.2: a cor da prévia na confirmação segue a faixa salva do cronograma', async () => {
    const user = userEvent.setup();
    mostrar(daTela11({ cronograma_verde: '40', cronograma_amarelo: '30' }), doCoordenador(<RegistroRapido />));
    await user.click(await screen.findByRole('button', { name: 'Registrar esta' }));
    await user.type(screen.getByLabelText('Inscritos'), '32');
    await user.type(screen.getByLabelText('Presentes'), '28');
    await user.upload(screen.getByLabelText('+ Foto da lista ou print da sala'), new File(['x'], 'lista.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: 'Salvar · 2 min' }));
    const previa = await screen.findByRole('region', { name: /^Prévia do Indicador 3/ });
    expect(previa).toHaveTextContent('50% (Verde)');
    expect(previa).not.toHaveTextContent('Vermelho');
  });

  it('o "Como ler" das telas 7.1 e 7.3 diz a faixa e o prazo salvos', async () => {
    mostrar(daTela11({ cronograma_verde: '80' }), doCoordenador(<ComoLerDoCiclo />));
    expect(await screen.findByText(/o que falta para chegar a 80%/)).toBeInTheDocument();
    mostrar(daTela11({ prazo_relatorio: '9' }), <ComoLerDoRelatorio />);
    expect(await screen.findByText(/o prazo de envio \(9º dia útil após o fim do ciclo\)/)).toBeInTheDocument();
  });

  it('o contato do vermelho aparece com o número salvo no cartão do Comitê e nas regras do motor', async () => {
    const p = daTela11({ vermelho_contato: '24' });
    // Nos dados da demonstração, nenhum cartão tem o contato como a próxima tarefa: uma aberta do vermelho vira ele, vencida.
    const alvo = DADOS.tarefas.find((t) => t.cor === 'vermelho' && t.concluida_em === null && t.encerramento === null)!;
    const dados: DadosSemaforo = { ...DADOS, tarefas: DADOS.tarefas.map((t) => (t === alvo ? { ...t, chave: 'contato_48h', prazo_em: '2026-01-05' } : t)) };
    mostrar(p, <Comite />, '/tela', '/tela', dados);
    expect(await screen.findByText('contato 24 h vencida')).toBeInTheDocument();
    expect(screen.queryByText(/^contato 48 h/)).not.toBeInTheDocument();
    mostrar(p, <RespostaACadaCor />);
    expect(await screen.findByText(/"24 h" em horas corridas/)).toBeInTheDocument();
  });

  it('o sino chama a situação da prévia pela faixa salva', async () => {
    const aviso = avisosDaDemonstracao(DADOS, [], daTela11({ cronograma_verde: '80' })).find((a) => a.gatilho === 'previa')!;
    render(
      <MemoryRouter>
        <BarraDoTopo perfil={perfilPorChave('coordenador')} alertas={[aviso]} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Alertas, 1 novo' }));
    expect(screen.getByRole('region', { name: 'Alertas' })).toHaveTextContent('· Prévia do Indicador 3 abaixo de 80% ·');
  });
});
