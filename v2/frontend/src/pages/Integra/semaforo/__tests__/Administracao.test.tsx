/**
 * Tela 11 · Configurações (V3 p. 12; especificação de fidelidade T11-01 a T11-08, N46 e D13): as 5 abas como rotas,
 * as zonas do desenho com o texto exato, a coluna Vermelho que se ajusta sozinha, a conferência ao salvar e o registro
 * nas últimas alterações e na auditoria.
 */
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import * as exportar from '../../ica/exportar';
import Administracao from '../Administracao';
import { nomeDoMunicipio } from '../componentes/corEAlerta';
import { cicloAnterior, gerarDadosSemaforo } from '../dados';
import { ROTULO_COR } from '../regras';
import { VISUAL_SEMAFORO } from '../../visual';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo/configuracoes';

async function abrir(aba = 'parametros'): Promise<void> {
  renderTelaSemaforo(`${R}/${aba}`, DADOS);
  await screen.findByRole('heading', { level: 1 });
}

const abas = () => screen.getByRole('navigation', { name: 'Áreas das configurações' });
/** O lugar da bolinha "1", à esquerda das abas; nas abas sem desenho, vazio. */
const bolinhaDasAbas = () => abas().parentElement!.querySelector(':scope > [aria-hidden="true"]');
const SEM_DESENHO = 'Sem desenho no PDF: montada com as peças do desenho.';

describe('Tela 11 · Configurações', { timeout: 60000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('T11-01 e T11-02: cabeçalho do desenho, "Configurações" ativo na barra e as 5 abas (N46)', async () => {
    await abrir();
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações · parâmetros do Semáforo' })).toBeInTheDocument();
    // Exceção ao d3 p19, decisão do dono de 03/12/2026 confirmada em 04/12/2026: só a SPE edita.
    expect(screen.getByText('Tela 11 · SPE e gestora operacional')).toBeInTheDocument();
    expect(screen.getByText('como ajustar limites e prazos sem reprogramar o sistema?')).toBeInTheDocument();
    const barra = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    // "Configurações" é a seção ("true") em todas as abas: o "página atual" é só da aba ativa da Z1, sem repetir.
    expect(within(barra).getByRole('link', { name: 'Configurações' })).toHaveAttribute('aria-current', 'true');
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
    expect(screen.queryByText(SEM_DESENHO)).toBeNull();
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
      'Média da pesquisa (escala de 1 a 4) sugestão',
      'NPS (média das notas) sugestão',
      'Cronograma cumprido (%)',
      // I4: os 3 meses até o fim do ciclo; a Z2 diz o mesmo que a Z4.
      'Ocorrências no trimestre',
      'Resposta à pesquisa',
    ]);
    expect(within(faixas).getByText('reclamação ou 2+')).toBeInTheDocument();
    expect(within(faixas).getByText('2 ciclos seguidos')).toBeInTheDocument();
    expect(screen.getByLabelText('NPS (média das notas): verde a partir de')).toHaveValue('9,0');

    const prazos = screen.getByRole('region', { name: /Prazos/ });
    expect(within(prazos).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Prazo', 'Valor', 'Contagem']);
    expect(within(prazos).getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Resposta à pesquisa sugestão',
      'Relatório do ciclo do coordenador',
      'Ações do Plano de Ação: “atenção”',
      '1º contato com a SME',
      'Ata da reunião de escuta sugestão',
      'Encaminhamento de ocorrência',
      'Vermelho: contato · reunião · plano · devolutiva',
      'Amarelo: contato com o articulador',
    ]);
    // i4 p15: as duas linhas novas, com o padrão 5 e a contagem do desenho.
    const linhaDe = (nome: string) => within(prazos).getByRole('rowheader', { name: nome }).closest('tr')!;
    expect(linhaDe('Ações do Plano de Ação: “atenção”')).toHaveTextContent(/dias úteis antes do prazo$/);
    expect(within(prazos).getByLabelText('Ações do Plano de Ação, atenção: dias úteis antes do prazo')).toHaveValue('5');
    expect(linhaDe('1º contato com a SME')).toHaveTextContent(/dias úteis após ser informado pelos gestores de relacionamento e comercial$/);
    expect(
      within(prazos).getByLabelText('1º contato com a SME: prazo, em dias úteis após ser informado pelos gestores de relacionamento e comercial'),
    ).toHaveValue('5');
    expect(linhaDe('Relatório do ciclo do coordenador')).toHaveTextContent(/dia útil após o fim do ciclo$/);
    // Nos Prazos, o selo "sugestão" fica embaixo do rótulo (i4 p15).
    expect(within(linhaDe('Resposta à pesquisa sugestão')).getByText('sugestão').closest('span.block')).not.toBeNull();
    // D13: o prazo do vermelho em 4 campos, cada um com a sua unidade (motor2, d3 p14: 48 h corridas e dias corridos).
    for (const [nome, unidade] of [['do contato', 'horas corridas'], ['da reunião', 'dias corridos'], ['do plano', 'dias corridos'], ['da devolutiva', 'dias corridos']]) {
      expect(within(prazos).getByLabelText(`Vermelho: prazo ${nome}, em ${unidade}`)).toBeInTheDocument();
    }

    const regras = screen.getByRole('region', { name: /Regras do Semáforo/ });
    for (const rotulo of ['Ciclos por ano', 'Duração do ciclo (dias)', 'Amarelos que valem vermelho', 'Ciclos limpos para voltar ao verde', 'Janela das ocorrências (meses)']) {
      expect(within(regras).getByLabelText(rotulo)).toBeInTheDocument();
    }
    // O que a conta usa hoje (4 ciclos de 75 dias, ocorrências do ano), de acordo com o "Ciclo 4 · 2026" da Z5. Sem
    // edição, e com cara de sem edição: fundo neutro e cursor comum (tracejado no contraste alto do Windows).
    const valores = ['Ciclos por ano', 'Duração do ciclo (dias)', 'Janela das ocorrências (meses)'].map((r) => within(regras).getByLabelText(r));
    expect(valores.map((c) => (c as HTMLInputElement).value)).toEqual(['4', '75', '3']);
    for (const c of valores) {
      expect(c).toHaveAttribute('readonly');
      expect(c).toHaveStyle({ backgroundColor: '#eef0ee' });
      expect(c).toHaveClass('cursor-default', 'forced-colors:border-dashed');
      expect(c).toHaveAccessibleDescription(
        'Sem edição: os ciclos seguem a tabela do calendário (4 de 75 dias), e as ocorrências contam nos 3 meses até o fim do ciclo.',
      );
    }

    const vigencia = screen.getByRole('region', { name: /Vigência e registro/ });
    // No desenho, o cartão da Z5 tem o fundo claro da página; os outros são brancos.
    expect(vigencia).toHaveStyle({ backgroundColor: '#f7faf8' });
    expect(regras.getAttribute('style') ?? '').not.toMatch(/background/);
    const lista = within(vigencia).getByLabelText('Novos valores valem a partir do');
    expect(lista).toHaveDisplayValue('Ciclo 4 · 2026');
    // Uma opção só: a ajuda diz por quê, para a lista não parecer quebrada.
    expect(lista).toHaveAccessibleDescription(
      'Ciclos já publicados não mudam. Toda alteração fica na auditoria. Na demonstração, vale só o ciclo aberto.',
    );
    // No celular, 16 px, como os outros campos: com menos, o Safari do iPhone dá zoom ao tocar na lista.
    expect(lista).toHaveClass('max-md:text-base');
    // VoiceOver não anuncia como lista um `ul` com `list-style: none` sem o `role` (como no `ComoLerEstaTela`).
    expect(within(vigencia).getByRole('list')).toHaveAttribute('role', 'list');
    expect(within(abas()).getByRole('list')).toHaveAttribute('role', 'list');
    expect(within(vigencia).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      '28/11 · SPE · prazo da pesquisa 7 → 10 dias',
      '14/11 · SPE · feriado estadual incluído',
    ]);
    expect(within(vigencia).getByRole('button', { name: 'Salvar parâmetros' })).toBeInTheDocument();
    // i4 p15: 5 selos "sugestão": média e NPS (Z2); pesquisa, ata e a contagem do vermelho (Z3). O relatório do ciclo
    // deixou de ser sugestão.
    expect(screen.getAllByText('sugestão')).toHaveLength(5);
    expect(within(prazos).getAllByText('sugestão')).toHaveLength(3);
  });

  test('Z4: ciclos por ano sai da conta; a nota diz como a janela das ocorrências conta hoje', async () => {
    await abrir();
    const regras = screen.getByRole('region', { name: /Regras do Semáforo/ });
    const ciclos = Number(within(regras).getByLabelText<HTMLInputElement>('Ciclos por ano').value);
    // O calendário novo dos ciclos muda a conta e quebra aqui se esquecer a tela.
    expect(cicloAnterior('2027.1')).toBe(`2026.${ciclos}`);
    expect(ciclos).toBe(DADOS.ciclos.filter((c) => c.startsWith('2026.')).length);
    // A janela de 3 meses do I4 (a regra está em `regras.test.ts`).
    expect(within(regras).getByLabelText('Janela das ocorrências (meses)')).toHaveValue('3');
    expect(within(regras).getByLabelText('Janela das ocorrências (meses)')).toHaveAccessibleDescription(/as ocorrências contam nos 3 meses até o fim do ciclo\./);
  });

  test('Z2 e Z3: o fio de 2 px sob o cabeçalho das tabelas, como no desenho', async () => {
    await abrir();
    for (const zona of [/Faixas de cor dos indicadores/, /Prazos/]) {
      const cabecalho = within(screen.getByRole('region', { name: zona })).getAllByRole('columnheader')[0]!.closest('tr')!;
      expect(cabecalho).toHaveClass('border-b-2', 'border-solid');
      expect(cabecalho).toHaveStyle({ borderColor: VISUAL_SEMAFORO.borda });
    }
  });

  test('L1: no cartão do celular da Z2, cada cor com a pílula e o ●, como no cabeçalho', async () => {
    await abrir();
    const faixas = screen.getByRole('region', { name: /Faixas de cor dos indicadores/ });
    for (const linha of within(faixas).getAllByRole('rowheader').map((h) => h.closest('tr')!)) {
      // "a partir de" só nas linhas com número: nas de texto fixo, lia-se "Verde a partir de nenhuma".
      const comNumero = within(linha).queryAllByRole('textbox').length > 0;
      expect(within(linha).getAllByRole('cell').map((c) => c.querySelector('.sem-selo')?.textContent)).toEqual(
        comNumero ? ['● Verde a partir de', '● Amarelo a partir de', '● Vermelho'] : ['● Verde', '● Amarelo', '● Vermelho'],
      );
    }
  });

  test('D13: os 4 prazos do vermelho dividem a célula do Valor e a da Contagem, com a contagem logo depois deles', async () => {
    await abrir();
    const prazos = screen.getByRole('region', { name: /Prazos/ });
    const linha = within(prazos).getByRole('rowheader', { name: /^Vermelho:/ }).closest('tr')!;
    const celulas = within(linha).getAllByRole('cell');
    expect(celulas).toHaveLength(1);
    expect(celulas[0]).toHaveAttribute('colspan', '2');
    // "Contagem:" em toda largura: sem ele, a 1280 px lia-se "30 dias dias corridos".
    expect(celulas[0]).toHaveTextContent(/dias\s*Contagem:\s*horas corridas · dias corridos\s*sugestão$/);
    expect(within(celulas[0]!).getByText('Contagem:')).not.toHaveClass('md:hidden');
  });

  test('D13 com erro: os erros do vermelho numa linha própria, embaixo dos 4 campos (sem rolar e sem tirar os campos da linha)', async () => {
    await abrir();
    for (const [nome, unidade] of [['do contato', 'horas corridas'], ['da reunião', 'dias corridos']]) {
      const campo = screen.getByLabelText(`Vermelho: prazo ${nome}, em ${unidade}`);
      await userEvent.clear(campo);
      await userEvent.type(campo, '0');
    }
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    const contato = screen.getByLabelText('Vermelho: prazo do contato, em horas corridas');
    const reuniao = screen.getByLabelText('Vermelho: prazo da reunião, em dias corridos');
    // O nome do prazo vai junto, porque o erro fica longe do campo; o `aria-describedby` continua ligando um ao outro.
    // As 48 h vão até 30 dias delas (720 h).
    expect(contato).toHaveAccessibleDescription('Prazo do contato: Use um número inteiro de 1 a 720.');
    expect(reuniao).toHaveAccessibleDescription('Prazo da reunião: Use um número inteiro de 1 a 90.');
    const erroDoContato = document.getElementById('adm-vermelho_contato-erro')!;
    const erroDaReuniao = document.getElementById('adm-vermelho_reuniao-erro')!;
    // Fora da caixa de cada campo (que encolhia a linha e rolava a página a 360 px), os dois na mesma linha de erros.
    expect(erroDoContato.parentElement).toBe(erroDaReuniao.parentElement);
    const linhaDosCampos = contato.closest('.flex-wrap')!;
    expect(linhaDosCampos.contains(erroDoContato)).toBe(false);
    expect(linhaDosCampos.compareDocumentPosition(erroDoContato) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('a coluna Vermelho se ajusta sozinha ao amarelo', async () => {
    await abrir();
    const campo = screen.getByLabelText('Média da pesquisa (escala de 1 a 4): amarelo a partir de');
    expect(screen.getByText('abaixo de 2,5')).toBeInTheDocument();
    await userEvent.clear(campo);
    await userEvent.type(campo, '2,25');
    expect(screen.getByText('abaixo de 2,25')).toBeInTheDocument();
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

  test('o "º" do relatório do ciclo fica dentro do campo, colado ao número, e some com o campo vazio', async () => {
    await abrir();
    const campo = screen.getByLabelText('Relatório do ciclo do coordenador: prazo, em dia útil após o fim do ciclo');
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
      'Parâmetros salvos: valem a partir do Ciclo 4 · 2026. A cor sugerida do ciclo aberto já usa os valores novos. A cor em vigor não muda na hora: quem decide é o Comitê.',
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
    await screen.findByRole('heading', { level: 1, name: 'Configurações · auditoria' });
    expect(screen.getAllByText('07/12/2026')).toHaveLength(2);
    expect(screen.getByText('ciclos limpos para voltar ao verde')).toBeInTheDocument();
    // V2 p. 19: a trilha de toda alteração, não só dos parâmetros. Logo abaixo, a última cor publicada por um Comitê (02/12;
    // o vermelho na hora de Ibaretama, de 03/12, ainda espera o Comitê).
    const ultima = [...DADOS.decisoes]
      .filter((d) => d.origem !== 'vermelho_automatico')
      .sort((a, b) => b.publicada_em.localeCompare(a.publicada_em))[0]!;
    const municipio = DADOS.municipios.find((m) => m.id === ultima.municipio)!;
    // O ciclo escrito como na Z5 ("Ciclo 4 · 2026"), não o código "2026.4".
    const oque = `cor publicada de ${nomeDoMunicipio(municipio)} (Ciclo 4 · 2026)`;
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
    await screen.findByRole('heading', { level: 1, name: 'Configurações · modelos de mensagem' });
    expect(screen.getByText(/^Nova ocorrência de/).textContent).toBe('Nova ocorrência de {município} ({tipo}). Encaminhe em até 24 h: {link}');
    expect(screen.getByText(/^Na hora; lembrete/).textContent).toBe('Na hora; lembrete se não tratada em 24 h');
  });

  test('T11-08: as 4 abas sem desenho, no padrão de tabela', async () => {
    await abrir('cadastro');
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações · cadastro único (com o ICA)' })).toBeInTheDocument();
    expect(within(abas()).getByRole('link', { name: 'Cadastro único (com o ICA)' })).toHaveAttribute('aria-current', 'page');
    // "Configurações" na barra leva às Parâmetros: aqui ele é a seção ("true"), e só a aba da Z1 é a página atual.
    const barra = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(barra).getByRole('link', { name: 'Configurações' })).toHaveAttribute('aria-current', 'true');
    // Sem desenho, sem "Como ler esta tela": sem a bolinha "1" (G8) e sem a pergunta, que é a dos Parâmetros. O lugar
    // da bolinha fica vazio: as abas não pulam 32 px ao trocar de aba.
    expect(bolinhaDasAbas()).toBeEmptyDOMElement();
    expect(bolinhaDasAbas()).toHaveClass('w-6', 'shrink-0');
    expect(screen.queryByText(/Pergunta que a tela responde/)).toBeNull();
    // Sem a linha "Sem desenho no PDF" nesta aba.
    expect(screen.queryByText(SEM_DESENHO)).toBeNull();
    const primeiro = DADOS.municipios[0]!;
    // L5: o nome do município abre a Ficha.
    expect(screen.getByRole('link', { name: `${primeiro.nome}-${primeiro.uf}` })).toHaveAttribute('href', `/integra/semaforo/municipio/${primeiro.id}`);

    await userEvent.click(within(abas()).getByRole('link', { name: 'Feriados' }));
    await screen.findByRole('heading', { level: 1, name: 'Configurações · feriados' });
    expect(screen.getAllByText('Data Magna do Ceará')).toHaveLength(2);
    expect(screen.getByText('25/03/2027')).toBeInTheDocument();
    expect(screen.queryByText(SEM_DESENHO)).toBeNull();
    for (const [aba, titulo] of [
      ['Modelos de mensagem', 'Configurações · modelos de mensagem'],
      ['Auditoria', 'Configurações · auditoria'],
    ] as const) {
      await userEvent.click(within(abas()).getByRole('link', { name: aba }));
      await screen.findByRole('heading', { level: 1, name: titulo });
      expect(screen.queryByText(SEM_DESENHO)).toBeNull();
    }
  });

  test('V2 p. 19: o PDF (a impressão) leva a tabela inteira do cadastro e da auditoria, sem a paginação', async () => {
    await abrir('cadastro');
    const linhas = () => screen.getAllByRole('row').slice(1);
    expect(linhas()).toHaveLength(20);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(linhas()).toHaveLength(DADOS.municipios.length);
    expect(document.querySelector('.ant-pagination')).toBeNull();
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(linhas()).toHaveLength(20);

    await userEvent.click(within(abas()).getByRole('link', { name: 'Auditoria' }));
    await screen.findByRole('heading', { level: 1, name: 'Configurações · auditoria' });
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'parametros');
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    // As linhas do filtro, todas: as 2 alterações de exemplo.
    expect(linhas()).toHaveLength(2);
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'todos');
    expect(linhas()).toHaveLength(2 + DADOS.decisoes.length);
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });

  test('L4a: o cadastro filtra por gestora de referência e UF, e a planilha baixa só as linhas filtradas', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await abrir('cadastro');
    const gestora = screen.getByLabelText<HTMLSelectElement>('Gestora de referência');
    const uf = screen.getByLabelText<HTMLSelectElement>('UF');
    expect(gestora.options[0]!.text).toBe('Todas');
    expect(uf.options[0]!.text).toBe('Todas');
    const pessoa = DADOS.pessoas.find((p) => DADOS.municipios.some((m) => m.gestora_referencia === p.id))!;
    await userEvent.selectOptions(gestora, String(pessoa.id));
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    const daGestora = DADOS.municipios.filter((m) => m.gestora_referencia === pessoa.id);
    expect(baixar.mock.lastCall![2].map((l) => l[0])).toEqual(daGestora.map(nomeDoMunicipio));

    const estado = daGestora[0]!.uf;
    await userEvent.selectOptions(uf, estado);
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    expect(baixar.mock.lastCall![2].map((l) => l[0])).toEqual(daGestora.filter((m) => m.uf === estado).map(nomeDoMunicipio));
  });

  test('V2 p. 19: feriados e modelos de mensagem também exportam a tabela em planilha', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await abrir('feriados');
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    const [nome, cabecalho, linhas] = baixar.mock.lastCall!;
    expect(nome).toBe('semaforo_feriados.csv');
    expect(cabecalho).toEqual(['Data', 'Nome', 'Abrangência']);
    expect(linhas).toContainEqual(['25/03/2027', 'Data Magna do Ceará', expect.any(String)]);

    await userEvent.click(within(abas()).getByRole('link', { name: 'Modelos de mensagem' }));
    await screen.findByRole('heading', { level: 1, name: 'Configurações · modelos de mensagem' });
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    const [nomeM, cabecalhoM, linhasM] = baixar.mock.lastCall!;
    expect(nomeM).toBe('semaforo_modelos_de_mensagem.csv');
    expect(cabecalhoM).toEqual(['Modelo', 'Quem recebe', 'Quando', 'Gatilho técnico', 'Texto']);
    expect(linhasM).toHaveLength(11);
  });

  test('B3 (d3 p20): a aba Mensagens tem as 10 situações do desenho e a "Metade do ciclo" (D29), com a lista nova no vermelho', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await abrir('mensagens');
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    const linhas = baixar.mock.lastCall![2];
    expect(linhas.map((l) => l[0])).toEqual([
      'Município passa a vermelho',
      'Ocorrência registrada',
      'Prazo de resposta à cor vencendo ou vencido',
      'Pesquisa sem resposta',
      'Relatório do ciclo não enviado',
      'Ação do Plano de Ação vencendo ou atrasada',
      'Prévia do Indicador 3 abaixo de 90%',
      'Fim do ciclo se aproximando',
      'Metade do ciclo',
      'Município novo na carteira',
      'Reunião de escuta fora do período',
    ]);
    expect(linhas[0]![1]).toBe('Gestora de referência, gestora pedagógica, SPE, Líder do NFP e Diretoria');
    expect([5, 6, 7, 9].map((i) => linhas[i]!.slice(1, 4))).toEqual([
      ['Coordenador ou formador; gestora pedagógica se atrasada', 'Na véspera e no dia seguinte ao prazo', 'Job diário'],
      ['Coordenador e gestora pedagógica', 'Durante o ciclo', 'Recálculo a cada registro'],
      ['Coordenador', '5 dias antes do fim do ciclo', 'Job diário'],
      ['Coordenador', 'Ao ser informado pelos gestores de relacionamento e comercial', 'Evento; inicia o prazo do 1º contato'],
    ]);
  });

  test('V2 p. 19: os modelos de mensagem têm o gatilho, que lê os parâmetros, e o e-mail com o selo "sugestão"', async () => {
    await abrir('mensagens');
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toContain('Gatilho técnico');
    // O acúmulo de amarelos é parâmetro da Z4: a mensagem segue o valor salvo.
    expect(screen.getByText('Indicador vermelho ou acúmulo de 3 amarelos')).toBeInTheDocument();
    expect(screen.getByText('Job diário (6º dia útil após o fim do ciclo)')).toBeInTheDocument();
    const nota = screen.getByText(/^Os alertas vão pelo sino e por e-mail/);
    expect(within(nota).getByText('sugestão')).toBeInTheDocument();
  });

  test('o filtro "Tipo" da auditoria fica no endereço e volta com a Ficha', async () => {
    await abrir('auditoria?tipo=cores');
    const tipo = () => screen.getByLabelText('Tipo');
    expect(tipo()).toHaveDisplayValue('Cores publicadas');
    const ficha = screen.getAllByRole('link').find((l) => l.getAttribute('href')?.startsWith('/integra/semaforo/municipio/'))!;
    await userEvent.click(ficha);
    await userEvent.click(await screen.findByRole('link', { name: 'Voltar à auditoria' }));
    await screen.findByRole('heading', { level: 1, name: 'Configurações · auditoria' });
    expect(tipo()).toHaveDisplayValue('Cores publicadas');
  });

  test('V2 p. 19 e L4: o cadastro exporta a lista em planilha', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await abrir('cadastro');
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    expect(screen.getByRole('button', { name: 'PDF' })).toBeInTheDocument();
    expect(baixar).toHaveBeenCalledTimes(1);
    const [nome, cabecalho, linhas] = baixar.mock.calls[0]!;
    expect(nome).toBe('semaforo_cadastro.csv');
    expect(cabecalho).toEqual(['Município', 'Gestora de referência', 'Projetos e coordenadores']);
    expect(linhas).toHaveLength(DADOS.municipios.length);
    const primeiro = DADOS.municipios[0]!;
    expect(linhas[0]![0]).toBe(nomeDoMunicipio(primeiro));
    expect(linhas[0]![1]).toBe(DADOS.pessoas.find((p) => p.id === primeiro.gestora_referencia)!.nome);
    expect(linhas[0]![2]).toContain(primeiro.projetos[0]!.nome);
  });

  test('V2 p. 19 e L4: a auditoria filtra por tipo, e a planilha baixa só as linhas filtradas', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await abrir('auditoria');
    const linhas = () => screen.getAllByRole('row').slice(1);
    expect(linhas()).toHaveLength(20);
    const tipo = screen.getByLabelText('Tipo');
    expect([...(tipo as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Todos', 'Parâmetros', 'Cores publicadas', 'Registros']);

    await userEvent.selectOptions(tipo, 'parametros');
    expect(linhas()).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    expect(baixar).toHaveBeenLastCalledWith(
      'semaforo_auditoria.csv',
      ['Data', 'Quem', 'O quê', 'De', 'Para'],
      [
        // A unidade dos dois lados: nas colunas, o "7" sozinho não diz de quê.
        ['28/11/2026', 'SPE (exemplo do desenho)', 'prazo da pesquisa', '7 dias', '10 dias'],
        ['14/11/2026', 'SPE (exemplo do desenho)', 'feriado estadual incluído', '', ''],
      ],
    );

    // A cor confirmada sem mudança ("Verde → Verde") é a cor publicada, não uma alteração.
    await userEvent.selectOptions(tipo, 'cores');
    for (const linha of linhas()) expect(within(linha).getAllByRole('cell')[2]).toHaveTextContent(/^cor publicada de /);
    await userEvent.click(screen.getByRole('button', { name: 'planilha' }));
    const cores = baixar.mock.lastCall![2];
    expect(cores).toHaveLength(DADOS.decisoes.length);
    const rotulos = Object.values(ROTULO_COR);
    for (const [, , oque, de, para] of cores) {
      expect(oque).toMatch(/^cor publicada de .+ \(Ciclo \d · \d{4}\)$/);
      expect(['', ...rotulos]).toContain(de);
      expect(rotulos).toContain(para);
    }
  });

  test('a auditoria junta os registros da sessão às alterações e às cores publicadas, da mais nova à mais antiga', async () => {
    function Anotar(): null {
      const { anotar } = useSemaforoDemo();
      useEffect(() => anotar('07/12/2026 · Ocorrência leve · Teste', 'ocorrencia', 'Coordenador'), [anotar]);
      return null;
    }
    render(
      <MemoryRouter initialEntries={[`${R}/auditoria`]}>
        <SemaforoDemoProvider dados={DADOS}>
          <Anotar />
          <Routes>
            <Route path="/integra/semaforo/configuracoes/:aba" element={<Administracao />} />
          </Routes>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    const registro = (await screen.findByText('registro: 07/12/2026 · Ocorrência leve · Teste')).closest('tr')!;
    expect(registro).toHaveTextContent('07/12/2026');
    // Quem registrou, como a nota da aba promete.
    expect(within(registro).getAllByRole('cell')[1]).toHaveTextContent('Coordenador');
    const datas = screen.getAllByRole('row').slice(1, 6).map((r) => r.textContent?.match(/\d{2}\/\d{2}\/\d{4}/)?.[0]);
    // O vermelho na hora de Ibaretama (03/12), a decisão do extraordinário (02/12) e o vermelho na hora de Horizonte (30/11).
    expect(datas).toEqual(['07/12/2026', '03/12/2026', '02/12/2026', '30/11/2026', '28/11/2026']);
    // As 2 linhas ilustrativas do desenho (Z5) não passam por trilha real.
    for (const oque of ['prazo da pesquisa', 'feriado estadual incluído']) {
      expect(within(screen.getByText(oque).closest('tr')!).getAllByRole('cell')[1]).toHaveTextContent('SPE (exemplo do desenho)');
    }
  });

  test('a reabertura de um relatório do ciclo (Tela 6) entra na auditoria, como a nota da Tela 6 promete', async () => {
    const coordenador = DADOS.coordenadores[0]!;
    function Reabrir(): null {
      const { reabrirRelatorio } = useSemaforoDemo();
      useEffect(() => void reabrirRelatorio(coordenador.id, cicloAnterior(DADOS.ciclo_atual), 'Faltou a frequência.'), [reabrirRelatorio]);
      return null;
    }
    render(
      <MemoryRouter initialEntries={[`${R}/auditoria`]}>
        <SemaforoDemoProvider dados={DADOS}>
          <Reabrir />
          <Routes>
            <Route path="/integra/semaforo/configuracoes/:aba" element={<Administracao />} />
          </Routes>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    const linha = (await screen.findByText(`reabertura do relatório de ${coordenador.nome} do Ciclo 3 · 2026: Faltou a frequência.`)).closest('tr')!;
    expect(linha).toHaveTextContent('07/12/2026');
    expect(within(linha).getAllByRole('cell')[1]).toHaveTextContent('Gestora pedagógica');
  });
});
