/**
 * PR P2: os parâmetros da Tela 11 moram no estado da demonstração e valem só no ciclo aberto. A cor sugerida dele e as
 * tarefas que nascem seguem os números novos; os ciclos fechados ficam como foram publicados.
 */
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import Comite from '../Comite';
import { nomeDoMunicipio } from '../componentes/corEAlerta';
import { gerarDadosSemaforo, periodoDoCiclo } from '../dados';
import FichaMunicipio from '../FichaMunicipio';
import IndicadoresLider from '../IndicadoresLider';
import PainelGestora from '../PainelGestora';
import { PARAMETROS_PADRAO, type Parametros } from '../parametros';
import { horasEntre, somarDiasUteis, tempoDeResposta } from '../regras';
import RelatorioMensal from '../RelatorioMensal';
import { ALTERACOES_DE_EXEMPLO, SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';

const wrapper = ({ children }: { children: ReactNode }) => <SemaforoDemoProvider>{children}</SemaforoDemoProvider>;

const DADOS = gerarDadosSemaforo();

/** Salva `p` como a Tela 11 faria e só depois mostra a tela. */
function ComOsNovos({ p, children }: { p: Parametros; children: ReactNode }): ReactNode {
  const { parametros, salvarParametros } = useSemaforoDemo();
  useEffect(() => salvarParametros(p, [], 'SPE'), [p, salvarParametros]);
  return parametros === p ? children : null;
}

function mostrar(p: Parametros, tela: ReactNode, rota = '/tela', caminho = '/tela'): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <SemaforoDemoProvider>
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
    // Cronograma em vermelho abaixo de 999%: quem tem cronograma no ciclo aberto fica vermelho.
    const alvo = antes.find((s) => {
      const atual = s.ciclos.at(-1)!;
      const cronograma = atual.resultado.avaliacoes.find((a) => a.indicador === 'cronograma');
      return cronograma && cronograma.cor !== 'sem_dado' && cronograma.cor !== 'vermelho' && atual.resultado.cor !== 'vermelho';
    });
    expect(alvo).toBeDefined();
    const p = com((x) => {
      x.faixas.cronograma = { verde: 1000, amarelo: 999 };
    });
    act(() => result.current.salvarParametros(p, [{ oque: 'faixa amarela do cronograma', de: '70%', para: '99,9%' }], 'SPE'));
    const depois = result.current.situacoes.find((s) => s.municipio === alvo!.municipio)!;
    expect(depois.ciclos.at(-1)!.resultado.cor).toBe('vermelho');
    expect(depois.ciclos.slice(0, -1).map((c) => c.resultado)).toEqual(alvo!.ciclos.slice(0, -1).map((c) => c.resultado));
    expect(result.current.mudouNaSessao).toBe(true);
    expect(result.current.alteracoes[0]).toEqual({
      data: result.current.dados.data_referencia,
      quem: 'SPE',
      oque: 'faixa amarela do cronograma',
      de: '70%',
      para: '99,9%',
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
    const sugerida = s.ciclos.at(-1)!.resultado.cor;
    let ok = false;
    act(() => {
      ok = result.current.decidir(s.municipio, 'vermelho', sugerida === 'vermelho' ? null : 'Teste do prazo novo').ok;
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
    // Hoje (07/12) é depois do 1º dia útil do envio (01/12): com 1 dia útil de prazo, a resposta de hoje chega fora dele.
    act(() => result.current.salvarParametros(com((x) => void (x.dias_uteis_pesquisa = 1)), [], 'SPE'));
    const m = dados.municipios.find((x) => !dados.respostas.some((r) => r.municipio === x.id && r.ciclo === dados.ciclo_atual))!;
    act(() => {
      result.current.registrarResposta({
        municipio: m.id,
        projeto: m.projetos[0]!.id,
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
    const p = com((x) => void (x.dias_uteis_pesquisa = 2));
    const prazo = periodoDoCiclo(dados.ciclo_atual, p).prazo_pesquisa;
    const i5 = (municipio: number) =>
      result.current.situacoes
        .find((s) => s.municipio === municipio)!
        .ciclos.at(-1)!
        .resultado.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa')!.cor;
    // Respondeu no ciclo aberto, mas só depois do prazo novo: com o padrão (10 dias úteis), "respondeu".
    const doCiclo = (municipio: number) => dados.respostas.filter((r) => r.municipio === municipio && r.ciclo === dados.ciclo_atual);
    const alvo = dados.municipios.find((m) => doCiclo(m.id).length > 0 && doCiclo(m.id).every((r) => r.respondida_em > prazo) && i5(m.id) === 'verde');
    expect(alvo).toBeDefined();

    act(() => result.current.salvarParametros(p, [], 'SPE'));
    expect(i5(alvo!.id)).not.toBe('verde');
    const depois = result.current.dados.respostas;
    expect(depois.filter((r) => r.municipio === alvo!.id && r.ciclo === dados.ciclo_atual).map((r) => r.no_prazo)).not.toContain(true);
    // Os ciclos fechados ficam como foram publicados.
    expect(depois.filter((r) => r.ciclo !== dados.ciclo_atual)).toEqual(dados.respostas.filter((r) => r.ciclo !== dados.ciclo_atual));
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

describe('os textos das telas seguem os números salvos na Tela 11', { timeout: 20000 }, () => {
  const p = com((x) => {
    x.dias_uteis_ata = 8;
    x.dia_util_do_relatorio = 9;
    x.amarelos_para_vermelho = 2;
  });

  it('relatório mensal e reunião de escuta: o prazo do relatório e o da ata', async () => {
    mostrar(p, <RelatorioMensal />);
    const m = DADOS.municipios.find((x) => x.coordenador !== null)!;
    await userEvent.selectOptions(await screen.findByLabelText('Município'), String(m.id));
    const relatorio = screen.getByRole('region', { name: 'Relatório mensal do coordenador' });
    expect(within(relatorio).getByText(/^Prazo do relatório de/)).toHaveTextContent('(9º dia útil do mês seguinte)');
    expect(screen.getByText(/a ata é registrada depois, até 8 dias úteis após a reunião\.$/)).toBeInTheDocument();
    expect(screen.getByText(/^A ata entra no dia da reunião ou depois, até 8 dias úteis;/)).toBeInTheDocument();
  });

  it('painel da gestora: o prazo da ata', async () => {
    mostrar(p, <PainelGestora />);
    // Com 8 dias úteis, nenhuma ata da carteira passa do prazo: o selo das atas (Z4) diz o prazo novo.
    expect(await screen.findByText(/^\d+ · prazo 8 dias úteis$/)).toBeInTheDocument();
  });

  it('Comitê e indicadores: "dois amarelos", no masculino', async () => {
    mostrar(p, <Comite />);
    expect(await screen.findByText(/Um indicador em vermelho ou dois amarelos mudam a cor em vigor para/)).toBeInTheDocument();
  });

  it('indicadores para a SPE: "dois amarelos"', async () => {
    mostrar(p, <IndicadoresLider />);
    expect(await screen.findByText(/indicador em vermelho ou dois amarelos mudam a cor em vigor assim que o dado chega/)).toBeInTheDocument();
  });
});

describe('o parâmetro novo não muda o histórico: vale do ciclo aberto em diante', { timeout: 20000 }, () => {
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

  it('indicadores: o tempo de resposta do ano julga cada ocorrência pela meta do ciclo dela', async () => {
    mostrar(meta1, <IndicadoresLider />);
    const lista = await screen.findByRole('list', { name: 'Indicadores da seção 7 do PDF' });
    const tempo = within(lista).getAllByRole('listitem').find((li) => /Tempo médio de resposta/.test(li.textContent ?? ''))!;
    // A única fora da meta continua sendo a do ciclo aberto (54 h); as dos ciclos fechados seguem dentro das 48 h.
    const t = tempoDeResposta(DADOS.ocorrencias.filter((o) => o.data.startsWith('2026')));
    expect(tempo).toHaveTextContent(`${t.respondidas} respondidas: ${t.dentro_da_meta} dentro da meta e ${t.fora_da_meta} fora da meta`);
    // A média do ano contra a meta de hoje: a linha diz qual é.
    expect(tempo).toHaveTextContent(/Meta: 1 h corridas ou menos em média \(a meta do ciclo aberto\): fora da meta/);
    const fora = within(tempo).getByText(/^Fora da meta:/);
    expect(fora).toHaveTextContent(/^Fora da meta: Horizonte-CE \(54 h\)$/);
    expect(fora).not.toHaveTextContent(nomeDoMunicipio(DADOS.municipios.find((m) => m.id === fechada.municipio)!));
  });
});
