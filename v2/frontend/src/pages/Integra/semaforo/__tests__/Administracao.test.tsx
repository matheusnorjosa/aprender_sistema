/**
 * Tela 11 · Administração (V3 p. 12; especificação de fidelidade T11-01 a T11-08, N46 e D13): as 5 abas como rotas,
 * as zonas do desenho com o texto exato, a coluna Vermelho que se ajusta sozinha, a conferência ao salvar e o registro
 * nas últimas alterações e na auditoria.
 */
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import Administracao from '../Administracao';
import { nomeDoMunicipio } from '../componentes/corEAlerta';
import { cicloAnterior, gerarDadosSemaforo } from '../dados';
import { JANELA_DAS_OCORRENCIAS, ROTULO_COR } from '../regras';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo/administracao';

async function abrir(aba = 'parametros'): Promise<void> {
  renderTelaSemaforo(`${R}/${aba}`, DADOS);
  await screen.findByRole('heading', { level: 1 });
}

const abas = () => screen.getByRole('navigation', { name: 'Áreas da administração' });
const bolinhaDasAbas = () => abas().parentElement!.querySelector(':scope > [aria-hidden="true"]');

describe('Tela 11 · Administração', { timeout: 20000 }, () => {
  test('T11-01 e T11-02: cabeçalho do desenho, "Administração" ativo na barra e as 5 abas (N46)', async () => {
    await abrir();
    expect(screen.getByRole('heading', { level: 1, name: 'Administração · parâmetros do Semáforo' })).toBeInTheDocument();
    expect(screen.getByText('Tela 11 · SPE e gestora operacional')).toBeInTheDocument();
    expect(screen.getByText('como ajustar limites e prazos sem reprogramar o sistema?')).toBeInTheDocument();
    const barra = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(barra).getByRole('link', { name: 'Administração' })).toHaveAttribute('aria-current', 'page');
    const links = within(abas()).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Cadastro único (com o ICA)', `${R}/cadastro`],
      ['Parâmetros', `${R}/parametros`],
      ['Modelos de mensagem', `${R}/mensagens`],
      ['Feriados', `${R}/feriados`],
      ['Auditoria', `${R}/auditoria`],
    ]);
    expect(within(abas()).getByRole('link', { name: 'Parâmetros' })).toHaveAttribute('aria-current', 'page');
    // No contraste alto do Windows, a sombra some: a aba ativa ganha o sublinhado.
    expect(within(abas()).getByRole('link', { name: 'Parâmetros' })).toHaveClass('forced-colors:underline');
    expect(within(abas()).getByRole('link', { name: 'Feriados' })).not.toHaveClass('forced-colors:underline');
    // G8: a bolinha "1" vem junto com o "Como ler esta tela".
    expect(bolinhaDasAbas()).toHaveTextContent('1');
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
  });

  test('T11-03 a T11-07: as zonas, as linhas e os textos do desenho', async () => {
    await abrir();
    const zonas = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(zonas).toEqual(expect.arrayContaining(['2Faixas de cor dos indicadores', '3Prazos', '4Regras do Semáforo', '5Vigência e registro']));
    const faixas = screen.getByRole('region', { name: /Faixas de cor dos indicadores/ });
    expect(within(faixas).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Indicador',
      '● Verde a partir de',
      '● Amarelo a partir de',
      '● Vermelho',
    ]);
    expect(within(faixas).getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Média da pesquisa (escala de 1 a 5) sugestão',
      'NPS (média das notas) sugestão',
      'Cronograma cumprido (%)',
      // A conta usa as ocorrências do ano até o PR C (3 meses): a Z2 diz o mesmo que a Z4.
      'Ocorrências no ano',
      'Resposta à pesquisa',
    ]);
    expect(within(faixas).getByText('reclamação ou 2+')).toBeInTheDocument();
    expect(within(faixas).getByText('2 ciclos seguidos')).toBeInTheDocument();
    expect(screen.getByLabelText('NPS (média das notas): verde a partir de')).toHaveValue('9,0');

    const prazos = screen.getByRole('region', { name: /Prazos/ });
    expect(within(prazos).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Prazo', 'Valor', 'Contagem']);
    expect(within(prazos).getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Resposta à pesquisa sugestão',
      'Relatório mensal sugestão',
      'Ata da reunião de escuta sugestão',
      'Encaminhamento de ocorrência',
      'Vermelho: contato · reunião · plano · devolutiva',
      'Amarelo: contato com o articulador',
    ]);
    // D13: o prazo do vermelho em 4 campos, cada um com a sua unidade.
    for (const nome of ['do contato', 'da reunião', 'do plano', 'da devolutiva']) {
      expect(within(prazos).getByLabelText(`Vermelho: prazo ${nome}, em dias úteis`)).toBeInTheDocument();
    }

    const regras = screen.getByRole('region', { name: /Regras do Semáforo/ });
    for (const rotulo of ['Ciclos por ano', 'Duração do ciclo (dias)', 'Amarelos que valem vermelho', 'Ciclos limpos para voltar ao verde', 'Janela das ocorrências (meses)']) {
      expect(within(regras).getByLabelText(rotulo)).toBeInTheDocument();
    }
    // O que a conta usa hoje (ciclo de 2 meses, ocorrências do ano), de acordo com o "Ciclo 6 · 2026" da Z5. Sem
    // edição, e com cara de sem edição: fundo neutro e cursor comum (tracejado no contraste alto do Windows).
    const valores = ['Ciclos por ano', 'Duração do ciclo (dias)', 'Janela das ocorrências (meses)'].map((r) => within(regras).getByLabelText(r));
    expect(valores.map((c) => (c as HTMLInputElement).value)).toEqual(['6', '61', '12']);
    for (const c of valores) {
      expect(c).toHaveAttribute('readonly');
      expect(c).toHaveStyle({ backgroundColor: '#eef0ee' });
      expect(c).toHaveClass('cursor-default', 'forced-colors:border-dashed');
      expect(c).toHaveAccessibleDescription('Sem edição até o calendário novo dos ciclos e a janela de 3 meses das ocorrências.');
    }

    const vigencia = screen.getByRole('region', { name: /Vigência e registro/ });
    // No desenho, o cartão da Z5 tem o fundo claro da página; os outros são brancos.
    expect(vigencia).toHaveStyle({ backgroundColor: '#f7faf8' });
    expect(regras.getAttribute('style') ?? '').not.toMatch(/background/);
    expect(within(vigencia).getByLabelText('Novos valores valem a partir do')).toHaveDisplayValue('Ciclo 6 · 2026');
    expect(within(vigencia).getByText('Ciclos já publicados não mudam. Toda alteração fica na auditoria.')).toBeInTheDocument();
    // VoiceOver não anuncia como lista um `ul` com `list-style: none` sem o `role` (como no `ComoLerEstaTela`).
    expect(within(vigencia).getByRole('list')).toHaveAttribute('role', 'list');
    expect(within(abas()).getByRole('list')).toHaveAttribute('role', 'list');
    expect(within(vigencia).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      '28/11 · SPE · prazo da pesquisa 7 → 10 dias úteis',
      '14/11 · SPE · feriado estadual incluído',
    ]);
    expect(within(vigencia).getByRole('button', { name: 'Salvar parâmetros' })).toBeInTheDocument();
    // 6 selos "sugestão": média, NPS, pesquisa, relatório, ata e a contagem do vermelho.
    expect(screen.getAllByText('sugestão')).toHaveLength(6);
  });

  test('Z4 e Z2: ciclos por ano e janela das ocorrências saem da conta, não da tela', async () => {
    await abrir();
    const regras = screen.getByRole('region', { name: /Regras do Semáforo/ });
    const ciclos = Number(within(regras).getByLabelText<HTMLInputElement>('Ciclos por ano').value);
    // O calendário novo dos ciclos muda a conta e quebra aqui se esquecer a tela.
    expect(cicloAnterior('2027.1')).toBe(`2026.${ciclos}`);
    expect(ciclos).toBe(DADOS.ciclos.filter((c) => c.startsWith('2026.')).length);
    expect(within(regras).getByLabelText('Janela das ocorrências (meses)')).toHaveValue(String(JANELA_DAS_OCORRENCIAS.meses));
    expect(screen.getByRole('rowheader', { name: `Ocorrências ${JANELA_DAS_OCORRENCIAS.nome}` })).toBeInTheDocument();
  });

  test('L1: no cartão do celular da Z2, cada cor com a pílula e o ●, como no cabeçalho', async () => {
    await abrir();
    const faixas = screen.getByRole('region', { name: /Faixas de cor dos indicadores/ });
    for (const linha of within(faixas).getAllByRole('rowheader').map((h) => h.closest('tr')!)) {
      expect(within(linha).getAllByRole('cell').map((c) => c.querySelector('.sem-selo')?.textContent)).toEqual([
        '● Verde a partir de',
        '● Amarelo a partir de',
        '● Vermelho',
      ]);
    }
  });

  test('D13: os 4 prazos do vermelho dividem a célula do Valor e a da Contagem, com a contagem logo depois deles', async () => {
    await abrir();
    const prazos = screen.getByRole('region', { name: /Prazos/ });
    const linha = within(prazos).getByRole('rowheader', { name: /^Vermelho:/ }).closest('tr')!;
    const celulas = within(linha).getAllByRole('cell');
    expect(celulas).toHaveLength(1);
    expect(celulas[0]).toHaveAttribute('colspan', '2');
    expect(celulas[0]).toHaveTextContent(/Contagem\s*dias úteis\s*sugestão$/);
  });

  test('a coluna Vermelho se ajusta sozinha ao amarelo', async () => {
    await abrir();
    const campo = screen.getByLabelText('Média da pesquisa (escala de 1 a 5): amarelo a partir de');
    expect(screen.getByText('abaixo de 3,0')).toBeInTheDocument();
    await userEvent.clear(campo);
    await userEvent.type(campo, '2,5');
    expect(screen.getByText('abaixo de 2,5')).toBeInTheDocument();
  });

  test('salvar com o amarelo acima do verde: não salva, diz o erro no campo e leva o foco a ele', async () => {
    await abrir();
    const amarelo = screen.getByLabelText('NPS (média das notas): amarelo a partir de');
    await userEvent.clear(amarelo);
    await userEvent.type(amarelo, '9,5');
    // Um erro mais abaixo na tela: o foco vai ao primeiro na ordem da tela, o do NPS.
    const amarelos = screen.getByLabelText('Amarelos que valem vermelho');
    await userEvent.clear(amarelos);
    await userEvent.type(amarelos, '9');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    expect(amarelo).toHaveAttribute('aria-invalid', 'true');
    expect(amarelo).toHaveAccessibleDescription('O amarelo precisa ficar abaixo do verde (9,0).');
    expect(amarelos).toHaveAccessibleDescription('Use um número inteiro de 2 a 5 (são 5 indicadores).');
    expect(amarelo).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Não salvou: 2 campos precisam de correção.');
    // Todo campo errado muda de borda, não só o que tem o foco; o certo continua cinza.
    expect(amarelo).toHaveStyle({ borderColor: '#a52a26', borderWidth: '2px' });
    expect(amarelos).toHaveStyle({ borderColor: '#a52a26', borderWidth: '2px' });
    expect(screen.getByLabelText('NPS (média das notas): verde a partir de').getAttribute('style') ?? '').not.toMatch(/border/);
    // Na Z4, o erro ocupa uma linha da grade, embaixo do campo: os rótulos das regras não encolhem.
    const erro = document.getElementById('adm-amarelos_para_vermelho-erro')!;
    expect(erro.parentElement).toBe(screen.getByText('Amarelos que valem vermelho', { selector: 'label' }).parentElement);
    expect(erro).toHaveClass('col-span-2');
  });

  test('o "º" do relatório mensal fica dentro do campo, colado ao número, e some com o campo vazio', async () => {
    await abrir();
    const campo = screen.getByLabelText('Relatório mensal: prazo, em dia útil do mês seguinte');
    const caixa = campo.parentElement!;
    expect(caixa).toHaveClass('relative');
    // Uma cópia invisível do número empurra o "º": acompanha qualquer espaçamento entre letras (WCAG 1.4.12).
    const espelho = () => caixa.querySelector('[aria-hidden="true"]');
    expect(espelho()).toHaveTextContent('5º');
    expect(espelho()?.firstElementChild).toHaveClass('invisible');
    expect(espelho()?.firstElementChild).toHaveTextContent('5');
    await userEvent.clear(campo);
    expect(espelho()).toBeNull();
  });

  test('salvar registra nas últimas alterações e na auditoria, e o valor vale nas outras telas', async () => {
    await abrir();
    const ciclos = screen.getByLabelText('Ciclos limpos para voltar ao verde');
    await userEvent.clear(ciclos);
    await userEvent.type(ciclos, '3');
    const meta = screen.getByLabelText('Encaminhamento de ocorrência: prazo, em horas corridas');
    await userEvent.clear(meta);
    await userEvent.type(meta, '24');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Parâmetros salvos: valem a partir do Ciclo 6 · 2026. A cor sugerida do ciclo aberto já usa os valores novos. A cor em vigor não muda na hora: quem decide é o Comitê.',
    );
    const vigencia = screen.getByRole('region', { name: /Vigência e registro/ });
    expect(within(vigencia).getAllByRole('listitem').map((l) => l.textContent).slice(0, 2)).toEqual([
      '07/12 · SPE · prazo de encaminhamento da ocorrência 48 → 24 horas corridas',
      '07/12 · SPE · ciclos limpos para voltar ao verde 2 → 3',
    ]);

    // Salvar de novo sem mudar nada não cria linha.
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    expect(screen.getByRole('status')).toHaveTextContent('Nada mudou: os valores são os que já valem.');

    await userEvent.click(within(abas()).getByRole('link', { name: 'Auditoria' }));
    await screen.findByRole('heading', { level: 1, name: 'Administração · auditoria' });
    expect(screen.getAllByText('07/12/2026')).toHaveLength(2);
    expect(screen.getByText('ciclos limpos para voltar ao verde')).toBeInTheDocument();
    // V2 p. 19: a trilha de toda alteração, não só dos parâmetros. Logo abaixo, a última cor publicada (02/12).
    const ultima = [...DADOS.decisoes].sort((a, b) => b.publicada_em.localeCompare(a.publicada_em))[0]!;
    const municipio = DADOS.municipios.find((m) => m.id === ultima.municipio)!;
    // O ciclo escrito como na Z5 ("Ciclo 6 · 2026"), não o código "2026.6".
    const oque = `cor de ${nomeDoMunicipio(municipio)} (Ciclo 6 · 2026)`;
    const linhas = screen
      .getAllByText((_, el) => el?.tagName === 'TD' && (el.textContent ?? '').startsWith(oque))
      .map((c) => c.closest('tr')!);
    // O vermelho na hora (30/11) e a confirmação do Comitê extraordinário (02/12), a mais nova em cima.
    expect(linhas.map((l) => l.textContent?.match(/\d{2}\/\d{2}\/\d{4}/)?.[0])).toEqual(['02/12/2026', '30/11/2026']);
    expect(linhas[0]).toHaveTextContent('Comitê extraordinário');
    expect(linhas[1]).toHaveTextContent('Sistema (vermelho na hora)');
    // L5: o nome do município abre a Ficha.
    expect(within(linhas[0]!).getByRole('link', { name: nomeDoMunicipio(municipio) })).toHaveAttribute(
      'href',
      `/integra/semaforo/municipio/${municipio.id}`,
    );
    // L1: a cor com a pílula e o ●, no De e no Para; abaixo de 576 px, a mudança também no "O quê", sem abrir a linha.
    const [, , celulaOque, de, para] = within(linhas[1]!).getAllByRole('cell');
    const anterior = DADOS.decisoes.filter((d) => d.municipio === municipio.id && d.publicada_em < '2026-11-30').at(-1)!;
    expect(de!.querySelector('.sem-selo')).toHaveTextContent(`● ${ROTULO_COR[anterior.cor_publicada]}`);
    expect(para!.querySelector('.sem-selo')).toHaveTextContent('● Vermelho');
    const mudanca = celulaOque!.querySelector('.min-\\[576px\\]\\:hidden')!;
    expect(mudanca).toHaveTextContent(`● ${ROTULO_COR[anterior.cor_publicada]} → ● Vermelho`);

    // A mensagem do alerta de ocorrência lê a meta nova; o "h" não fica sozinho na linha de baixo.
    await userEvent.click(within(abas()).getByRole('link', { name: 'Modelos de mensagem' }));
    await screen.findByRole('heading', { level: 1, name: 'Administração · modelos de mensagem' });
    expect(screen.getByText(/^Nova ocorrência de/).textContent).toBe('Nova ocorrência de {município} ({tipo}). Encaminhe em até 24 h: {link}');
    expect(screen.getByText(/^Na hora; lembrete/).textContent).toBe('Na hora; lembrete se não tratada em 24 h');
  });

  test('T11-08: as 4 abas sem desenho, no padrão de tabela', async () => {
    await abrir('cadastro');
    expect(screen.getByRole('heading', { level: 1, name: 'Administração · cadastro único (com o ICA)' })).toBeInTheDocument();
    expect(within(abas()).getByRole('link', { name: 'Cadastro único (com o ICA)' })).toHaveAttribute('aria-current', 'page');
    // "Administração" na barra leva às Parâmetros: aqui ele é a seção ("true"), e só a aba da Z1 é a página atual.
    const barra = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(barra).getByRole('link', { name: 'Administração' })).toHaveAttribute('aria-current', 'true');
    // Sem desenho, sem "Como ler esta tela": sem a bolinha "1" (G8) e sem a pergunta, que é a dos Parâmetros.
    expect(bolinhaDasAbas()).toBeNull();
    expect(screen.queryByText(/Pergunta que a tela responde/)).toBeNull();
    const primeiro = DADOS.municipios[0]!;
    // L5: o nome do município abre a Ficha.
    expect(screen.getByRole('link', { name: `${primeiro.nome}-${primeiro.uf}` })).toHaveAttribute('href', `/integra/semaforo/municipio/${primeiro.id}`);

    await userEvent.click(within(abas()).getByRole('link', { name: 'Feriados' }));
    await screen.findByRole('heading', { level: 1, name: 'Administração · feriados' });
    expect(screen.getAllByText('Data Magna do Ceará')).toHaveLength(2);
    expect(screen.getByText('25/03/2027')).toBeInTheDocument();
  });

  test('a auditoria junta os registros da sessão às alterações e às cores publicadas, da mais nova à mais antiga', async () => {
    function Anotar(): null {
      const { anotar } = useSemaforoDemo();
      useEffect(() => anotar('07/12/2026 · Ocorrência leve · Teste', 'Coordenador'), [anotar]);
      return null;
    }
    render(
      <MemoryRouter initialEntries={[`${R}/auditoria`]}>
        <SemaforoDemoProvider dados={DADOS}>
          <Anotar />
          <Routes>
            <Route path="/integra/semaforo/administracao/:aba" element={<Administracao />} />
          </Routes>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    const registro = (await screen.findByText('registro: 07/12/2026 · Ocorrência leve · Teste')).closest('tr')!;
    expect(registro).toHaveTextContent('07/12/2026');
    // Quem registrou, como a nota da aba promete.
    expect(within(registro).getAllByRole('cell')[1]).toHaveTextContent('Coordenador');
    const datas = screen.getAllByRole('row').slice(1, 6).map((r) => r.textContent?.match(/\d{2}\/\d{2}\/\d{4}/)?.[0]);
    expect(datas).toEqual(['07/12/2026', '02/12/2026', '30/11/2026', '28/11/2026', '14/11/2026']);
    // As 2 linhas ilustrativas do desenho (Z5) não passam por trilha real.
    for (const oque of ['prazo da pesquisa', 'feriado estadual incluído']) {
      expect(within(screen.getByText(oque).closest('tr')!).getAllByRole('cell')[1]).toHaveTextContent('SPE (exemplo do desenho)');
    }
  });
});
