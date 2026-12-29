/**
 * Tela 11, aba "Parâmetros" (V3 p. 12; especificação de fidelidade T11-03 a T11-07, D13): as faixas de cor (Z2), os
 * prazos (Z3), as regras do Semáforo (Z4) e a vigência com as últimas alterações (Z5).
 *
 * Edita uma cópia dos `Parametros` na memória da demonstração (`salvarParametros`), que vale só no ciclo aberto: a cor
 * sugerida dele, as tarefas que nascem e os prazos dos registros novos. Os ciclos já publicados não mudam. "Salvar"
 * confere tudo (amarelo abaixo do verde, número inteiro nos prazos) e, com erro, leva o foco ao primeiro campo errado.
 *
 * Abaixo de 768 px, cada linha das tabelas vira um cartão, com o nome da coluna junto de cada valor (4.2): entre 576 e
 * 768 px, a tabela da Z2 não cabia e a página rolava na horizontal.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';

import { CLASSE_CAMPO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import {
  CAMPOS,
  conferirRascunho,
  escreverNumero,
  lerNumero,
  mudancas,
  rascunhoDe,
  UNIDADE_DO_PRAZO,
  type IdCampo,
  type Rascunho,
} from './camposDosParametros';
import { BotaoPrincipal, CartaoZona, PilulaCor, Selo } from './componentes/PecasDoDesenho';
import { CICLOS_POR_ANO, nomeDoCiclo, periodoDoCiclo } from './dados';
import { usePerfil } from './navegacao';
import type { Parametros } from './parametros';
import { JANELA_DAS_OCORRENCIAS, ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { ChaveTarefa } from './tipos';

const { tons, apoio, borda } = VISUAL_SEMAFORO;

/** O selo âmbar "sugestão" do desenho: o item espera validação da gestão. */
function Sugestao(): JSX.Element {
  return <Selo tom="amarelo">sugestão</Selo>;
}

const idDo = (campo: IdCampo): string => `adm-${campo}`;
const idDoErro = (campo: IdCampo): string => `adm-${campo}-erro`;

/** As tabelas do desenho; abaixo de 768 px, uma linha por cartão. */
const TABELA = 'w-full border-collapse text-left text-sm max-md:block';
const CABECA = 'max-md:hidden';
/** O fio de 2 px sob o cabeçalho, na cor da borda (V3 p. 12 e p. 4). */
const LINHA_DO_CABECALHO = 'border-0 border-b-2 border-solid';
const CORPO = 'max-md:block';
/** As colunas das 3 cores da Z2 na largura da pílula, para sobrar espaço ao nome do indicador. */
const CABECALHO_DA_COR = 'w-px whitespace-nowrap px-1.5 py-2 [&_.sem-selo]:px-2';
const LINHA = 'border-0 border-b border-solid align-top max-md:block max-md:py-3';
const CELULA = 'px-2 py-2.5 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:px-0 max-md:py-1';
const ROTULO_DA_LINHA = 'px-2 py-2.5 text-left font-normal max-md:block max-md:px-0 max-md:pb-1 max-md:font-semibold';

/** O nome da coluna junto do valor, só no cartão do celular, onde o cabeçalho da tabela some. */
function NoCelular({ children }: { children: ReactNode }): JSX.Element {
  return (
    <span className="font-semibold md:hidden" style={{ color: tons.neutro.texto }}>
      {children}
    </span>
  );
}

/** Na Z2, o nome da coluna é uma cor: no cartão do celular, com a pílula e o ● do cabeçalho (L1). */
function CorNoCelular({ cor, children }: { cor: 'verde' | 'amarelo' | 'vermelho'; children: string }): JSX.Element {
  return (
    <span className="md:hidden">
      <PilulaCor cor={cor}>{children}</PilulaCor>
    </span>
  );
}

interface CampoProps {
  campo: IdCampo;
  rotulo: string;
  rascunho: Rascunho;
  erros: Partial<Record<IdCampo, string>>;
  aoMudar: (campo: IdCampo, valor: string) => void;
  /** Escrito depois do campo ("dias"). */
  depois?: string;
  /** Dentro do campo, colado ao número, como o "5º" do desenho; o `rotulo` já o diz ao leitor de tela. */
  colado?: string;
  /** Com `!`: o `CLASSE_CAMPO` traz `w-full`. */
  largura?: '!w-20' | '!w-12';
  /** A Z4 mostra o erro numa linha própria da grade, para os rótulos não encolherem. */
  erroFora?: boolean;
}

/** O erro do campo, em vermelho (WCAG 3.3.1); o `id` liga o erro ao campo (`aria-describedby`). */
function ErroDoCampo({ campo, erro, className = '' }: { campo: IdCampo; erro: string; className?: string }): JSX.Element {
  return (
    <span id={idDoErro(campo)} className={`text-sm ${className}`} style={{ color: tons.vermelho.texto }}>
      {erro}
    </span>
  );
}

/** No celular, a letra de 16 px: com menos, o Safari do iPhone dá zoom na página ao tocar no campo. */
const LETRA_NO_CELULAR = 'max-md:text-base';

/** Campo de número do desenho (o valor com vírgula), com o erro embaixo dele e a borda vermelha (WCAG 3.3.1). */
function CampoNumero({ campo, rotulo, rascunho, erros, aoMudar, depois, colado, largura = '!w-20', erroFora }: CampoProps): JSX.Element {
  const erro = erros[campo];
  const valor = rascunho[campo];
  return (
    <span className="inline-flex flex-col">
      <span className="inline-flex items-center gap-1.5">
        <span className="relative inline-flex">
          <input
            id={idDo(campo)}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-label={rotulo}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? idDoErro(campo) : undefined}
            className={`${CLASSE_CAMPO} min-h-10 ${largura} tabular-nums ${LETRA_NO_CELULAR}`}
            // Todo campo errado com a borda vermelha, não só o que recebe o foco (7,2:1 no branco).
            style={erro ? { borderColor: tons.vermelho.texto, borderWidth: 2 } : undefined}
            value={valor}
            onChange={(e) => aoMudar(campo, e.target.value)}
          />
          {/* Logo depois dos algarismos: uma cópia invisível do número, com o recuo do campo (px-2 e a borda), empurra o
              "º" e acompanha qualquer espaçamento entre letras (WCAG 1.4.12). Com o campo vazio, nada. */}
          {colado && valor !== '' && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-0 flex items-center pl-[calc(0.5rem+1px)] text-sm tabular-nums text-[#1f1f1f] ${LETRA_NO_CELULAR}`}
            >
              <span className="invisible whitespace-pre">{valor}</span>
              {colado}
            </span>
          )}
        </span>
        {depois && <span>{depois}</span>}
      </span>
      {erro && !erroFora && <ErroDoCampo campo={campo} erro={erro} className="mt-1 max-w-48" />}
    </span>
  );
}

type PropsDosCampos = Pick<CampoProps, 'rascunho' | 'erros' | 'aoMudar'>;

/** O número do rascunho, escrito; enquanto o campo não tem número, "—". */
function abaixoDe(campo: IdCampo, rascunho: Rascunho): string {
  const n = lerNumero(rascunho[campo]);
  return `abaixo de ${Number.isFinite(n) ? escreverNumero(campo, n) : '—'}`;
}

/** Z2 (T11-03): as três faixas editáveis e as duas linhas de texto fixo. */
function FaixasDeCor({ parametros, ...campos }: PropsDosCampos & { parametros: Parametros }): JSX.Element {
  const { minima, maxima } = parametros.nota_item;
  const leves = parametros.leves_para_vermelho - 1;
  const linhas = [
    { chave: 'media', nome: `Média da pesquisa (escala de ${minima} a ${maxima})`, sugestao: true },
    { chave: 'nps', nome: 'NPS (média das notas)', sugestao: true },
    { chave: 'cronograma', nome: 'Cronograma cumprido (%)', sugestao: false },
  ] as const;
  const fixas = [
    {
      // "No trimestre", como o desenho: a conta usa os 3 meses até o fim do ciclo, e a Z4 mostra a mesma janela.
      nome: `Ocorrências ${JANELA_DAS_OCORRENCIAS.nome}`,
      textos: ['nenhuma', leves < 1 ? '—' : leves === 1 ? '1 leve' : `1 a ${leves} leves`, `reclamação ou ${parametros.leves_para_vermelho}+`],
    },
    { nome: 'Resposta à pesquisa', textos: ['respondeu', '1 ciclo sem resposta', '2 ciclos seguidos'] },
  ];
  const colunas = ['Verde a partir de', 'Amarelo a partir de', 'Vermelho'] as const;
  const cores = ['verde', 'amarelo', 'vermelho'] as const;
  return (
    <CartaoZona numero={2} titulo="Faixas de cor dos indicadores">
      <table className={TABELA}>
        <thead className={CABECA}>
          <tr className={LINHA_DO_CABECALHO} style={{ borderColor: borda }}>
            {/* As pílulas do cabeçalho não quebram (i4 p15). As 3 colunas delas ficam na largura da pílula (`w-px`), com
                menos espaço dos lados, e o Indicador fica com o resto: a 1280 px, com 34% fixos, ele tinha 131 px, e
                "Média da pesquisa (escala de 1 a 4)" ia a 3 linhas e o selo a uma 4ª (medido em 04/12). */}
            <th scope="col" className="px-2 py-2">
              Indicador
            </th>
            <th scope="col" className={CABECALHO_DA_COR}>
              <PilulaCor cor="verde">{colunas[0]}</PilulaCor>
            </th>
            <th scope="col" className={CABECALHO_DA_COR}>
              <PilulaCor cor="amarelo">{colunas[1]}</PilulaCor>
            </th>
            <th scope="col" className={CABECALHO_DA_COR}>
              <PilulaCor cor="vermelho">{colunas[2]}</PilulaCor>
            </th>
          </tr>
        </thead>
        <tbody className={CORPO}>
          {linhas.map(({ chave, nome, sugestao }) => (
            <tr key={chave} className={LINHA} style={{ borderColor: borda }}>
              <th scope="row" className={ROTULO_DA_LINHA}>
                {nome}
                {sugestao && (
                  <>
                    {' '}
                    <Sugestao />
                  </>
                )}
              </th>
              <td className={CELULA}>
                <CorNoCelular cor="verde">{colunas[0]}</CorNoCelular>
                <CampoNumero campo={`${chave}_verde`} rotulo={`${nome}: verde a partir de`} {...campos} />
              </td>
              <td className={CELULA}>
                <CorNoCelular cor="amarelo">{colunas[1]}</CorNoCelular>
                <CampoNumero campo={`${chave}_amarelo`} rotulo={`${nome}: amarelo a partir de`} {...campos} />
              </td>
              {/* A coluna Vermelho se ajusta sozinha ao amarelo. */}
              <td className={CELULA}>
                <CorNoCelular cor="vermelho">{colunas[2]}</CorNoCelular>
                <span>{abaixoDe(`${chave}_amarelo`, campos.rascunho)}</span>
              </td>
            </tr>
          ))}
          {fixas.map(({ nome, textos }) => (
            <tr key={nome} className={LINHA} style={{ borderColor: borda }}>
              <th scope="row" className={ROTULO_DA_LINHA}>
                {nome}
              </th>
              {textos.map((t, i) => (
                <td key={colunas[i]} className={CELULA}>
                  {/* Texto fixo, sem número: só o nome da cor ("Verde a partir de nenhuma" não se lê). */}
                  <CorNoCelular cor={cores[i]!}>{ROTULO_COR[cores[i]!]}</CorNoCelular>
                  <span>{t}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </CartaoZona>
  );
}

/** Os 4 prazos do vermelho, na ordem do desenho: o campo, a tarefa e o nome lido ("prazo do contato"). */
const VERMELHO: readonly (readonly [IdCampo, ChaveTarefa, string])[] = [
  ['vermelho_contato', 'contato_48h', 'do contato'],
  ['vermelho_reuniao', 'reuniao_secretaria', 'da reunião'],
  ['vermelho_plano', 'plano_acao', 'do plano'],
  ['vermelho_devolutiva', 'devolutiva', 'da devolutiva'],
];

/** "dias" e "meses" ao lado de cada um dos 4 prazos do vermelho (D13); a coluna Contagem diz se são úteis. */
const UNIDADE_CURTA = { horas: 'h', dias: 'dias', dias_uteis: 'dias', meses: 'meses', comite: '' } as const;

/**
 * Z3 (T11-04 e T11-05; adendo de 03/12, i4 p15): os 8 prazos, na ordem do desenho; o do vermelho em 4 campos, cada um com a sua unidade, na mesma linha (D13). Os 4
 * não cabiam só na coluna do Valor (o "30 dias" descia sozinho até ~1500 px): nessa linha, a célula do Valor e a da
 * Contagem são uma só, com a contagem logo depois dos campos. Assim cabem numa linha a partir de 768 px (o cartão do
 * celular, abaixo disso, põe 2 + 2). Os erros dos 4 vão numa linha própria, embaixo deles: dentro da caixa de cada
 * campo, alargavam a linha (a página rolava na horizontal a 360 px) e tiravam os campos da mesma linha.
 */
function Prazos({ parametros, ...campos }: PropsDosCampos & { parametros: Parametros }): JSX.Element {
  const tipos = parametros.prazos_tarefas;
  const unidadesDoVermelho = [...new Set(VERMELHO.map(([, chave]) => UNIDADE_DO_PRAZO[tipos[chave].tipo]))].join(' · ');
  // Sem `contagem`, a contagem vai dentro do `valor`, que ocupa as duas colunas.
  const linhas: readonly { nome: string; sugestao?: boolean; valor: ReactNode; contagem?: ReactNode }[] = [
    {
      nome: 'Resposta à pesquisa',
      sugestao: true,
      valor: <CampoNumero campo="prazo_pesquisa" rotulo="Resposta à pesquisa: prazo, em dias após o envio" {...campos} />,
      contagem: 'dias após o envio',
    },
    // i4 p15: era "Relatório mensal · dia útil do mês seguinte", com o selo; agora é regra, sem selo.
    {
      nome: 'Relatório do ciclo do coordenador',
      valor: (
        <CampoNumero
          campo="prazo_relatorio"
          rotulo="Relatório do ciclo do coordenador: prazo, em dia útil após o fim do ciclo"
          colado="º"
          {...campos}
        />
      ),
      contagem: 'dia útil após o fim do ciclo',
    },
    // i4 p15: as duas linhas novas, sem selo. Os valores ficam em `Parametros` para o motor2 e a Tela 7.0 lerem.
    {
      nome: 'Ações do Plano de Ação: “atenção”',
      valor: <CampoNumero campo="prazo_atencao_plano" rotulo="Ações do Plano de Ação, atenção: dias úteis antes do prazo" {...campos} />,
      contagem: 'dias úteis antes do prazo',
    },
    {
      nome: '1º contato com a SME',
      valor: (
        <CampoNumero
          campo="prazo_contato_sme"
          rotulo="1º contato com a SME: prazo, em dias úteis após ser informado pelos gestores de relacionamento e comercial"
          {...campos}
        />
      ),
      contagem: 'dias úteis após ser informado pelos gestores de relacionamento e comercial',
    },
    {
      nome: 'Ata da reunião de escuta',
      sugestao: true,
      valor: <CampoNumero campo="prazo_ata" rotulo="Ata da reunião de escuta: prazo, em dias úteis" {...campos} />,
      contagem: 'dias úteis',
    },
    {
      nome: 'Encaminhamento de ocorrência',
      valor: <CampoNumero campo="prazo_ocorrencia" rotulo="Encaminhamento de ocorrência: prazo, em horas corridas" {...campos} />,
      contagem: 'horas corridas',
    },
    {
      nome: 'Vermelho: contato · reunião · plano · devolutiva',
      valor: (
        <>
          {/* As colunas encolhem (minmax 0): com "Contagem: horas corridas · dias corridos" (motor2), a de conteúdo alargava a página a 360 px. */}
          {/* No cartão do celular, dois campos por linha (2 + 2, nunca 3 + 1), e a contagem embaixo. */}
          <span className="flex flex-wrap items-start gap-x-2 gap-y-2 max-md:grid max-md:grid-cols-[repeat(2,minmax(0,max-content))]">
            {VERMELHO.map(([campo, chave, nome]) => (
              <span key={campo}>
                <CampoNumero
                  campo={campo}
                  rotulo={`Vermelho: prazo ${nome}, em ${UNIDADE_DO_PRAZO[tipos[chave].tipo]}`}
                  depois={UNIDADE_CURTA[tipos[chave].tipo]}
                  largura="!w-12"
                  erroFora
                  {...campos}
                />
              </span>
            ))}
            {/* Na altura dos campos (min-h-10). "Contagem:" em toda largura: sem ele, lia-se "30 dias dias úteis". */}
            <span className="inline-flex min-h-10 flex-wrap items-center gap-x-2 max-md:col-span-2">
              <span className="font-semibold" style={{ color: tons.neutro.texto }}>
                Contagem:
              </span>
              <span>{unidadesDoVermelho}</span>
              <Sugestao />
            </span>
          </span>
          {/* Fora da grade do celular: lá, as colunas do tamanho do conteúdo cresceriam até o erro caber numa linha. */}
          {VERMELHO.some(([campo]) => campos.erros[campo]) && (
            <span className="mt-1 block">
              {VERMELHO.map(([campo, , nome]) => {
                const erro = campos.erros[campo];
                return erro ? <ErroDoCampo key={campo} campo={campo} erro={`Prazo ${nome}: ${erro}`} className="block" /> : null;
              })}
            </span>
          )}
        </>
      ),
    },
    {
      nome: 'Amarelo: contato com o articulador',
      valor: <CampoNumero campo="amarelo_contato" rotulo={`Amarelo: contato com o articulador, em ${UNIDADE_DO_PRAZO[tipos.contato_articulador.tipo]}`} {...campos} />,
      contagem: UNIDADE_DO_PRAZO[tipos.contato_articulador.tipo],
    },
  ];
  return (
    <CartaoZona numero={3} titulo="Prazos">
      <table className={TABELA}>
        <thead className={CABECA}>
          <tr className={LINHA_DO_CABECALHO} style={{ borderColor: borda }}>
            <th scope="col" className="w-[30%] px-2 py-2">
              Prazo
            </th>
            <th scope="col" className="px-2 py-2">
              Valor
            </th>
            {/* i4 p15: a Contagem mais larga e o Valor mais estreito; os textos longos quebram linha, como no desenho. */}
            <th scope="col" className="w-[40%] px-2 py-2">
              Contagem
            </th>
          </tr>
        </thead>
        <tbody className={CORPO}>
          {linhas.map(({ nome, sugestao, valor, contagem }) => (
            <tr key={nome} className={LINHA} style={{ borderColor: borda }}>
              <th scope="row" className={ROTULO_DA_LINHA}>
                {nome}
                {/* i4 p15: nos Prazos, o selo fica embaixo do rótulo. O espaço separa os dois no nome lido. */}
                {sugestao && (
                  <>
                    {' '}
                    <span className="mt-1 block">
                      <Sugestao />
                    </span>
                  </>
                )}
              </th>
              {/* Com as duas colunas juntas, no cartão do celular o "Valor" fica numa linha, e os campos embaixo dele. */}
              <td className={contagem === undefined ? `${CELULA} max-md:!block` : CELULA} colSpan={contagem === undefined ? 2 : undefined}>
                <NoCelular>Valor</NoCelular>
                {valor}
              </td>
              {contagem !== undefined && (
                <td className={CELULA}>
                  <NoCelular>Contagem</NoCelular>
                  <span>{contagem}</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </CartaoZona>
  );
}

/**
 * Z4 (T11-06): as 5 regras, com o rótulo em negrito. Ciclos por ano, duração e janela saem da conta (`CICLOS_POR_ANO`,
 * `periodoDoCiclo` e `JANELA_DAS_OCORRENCIAS`): 4 ciclos de 75 dias, numa tabela de calendário (D30), e a janela de 3
 * meses das ocorrências. Ficam sem edição: o calendário é uma tabela, e a janela muda junto com o I4. A Para validar
 * diz isso.
 */
function RegrasDoSemaforo({ diasDoCiclo, ...campos }: PropsDosCampos & { diasDoCiclo: number }): JSX.Element {
  const idNota = useId();
  const soLeitura = (id: string, rotulo: string, valor: number): JSX.Element => (
    <>
      <label htmlFor={id} className="font-semibold">
        {rotulo}
      </label>
      {/* Fundo neutro e cursor comum: quem vê sabe que não edita (14,4:1 no texto). No contraste alto do Windows, o fundo
          some: a borda tracejada diz o mesmo. */}
      <input
        id={id}
        type="text"
        readOnly
        aria-describedby={idNota}
        className={`${CLASSE_CAMPO} min-h-10 !w-20 cursor-default tabular-nums forced-colors:border-dashed ${LETRA_NO_CELULAR}`}
        style={{ background: tons.neutro.fundo }}
        value={String(valor)}
      />
    </>
  );
  const editavel = (campo: IdCampo, rotulo: string): JSX.Element => {
    const erro = campos.erros[campo];
    return (
      <>
        <label htmlFor={idDo(campo)} className="font-semibold">
          {rotulo}
        </label>
        <CampoNumero campo={campo} rotulo={rotulo} erroFora {...campos} />
        {erro && <ErroDoCampo campo={campo} erro={erro} className="col-span-2 -mt-1" />}
      </>
    );
  };
  return (
    <CartaoZona numero={4} titulo="Regras do Semáforo">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 text-sm">
        {soLeitura('adm-ciclos-por-ano', 'Ciclos por ano', CICLOS_POR_ANO)}
        {soLeitura('adm-dias-do-ciclo', 'Duração do ciclo (dias)', diasDoCiclo)}
        {editavel('amarelos_para_vermelho', 'Amarelos que valem vermelho')}
        {editavel('ciclos_para_voltar_ao_verde', 'Ciclos limpos para voltar ao verde')}
        {soLeitura('adm-janela', 'Janela das ocorrências (meses)', JANELA_DAS_OCORRENCIAS.meses)}
      </div>
      <p id={idNota} className="m-0 mt-3 text-sm" style={{ color: apoio }}>
        Sem edição: os ciclos seguem a tabela do calendário (4 de 75 dias), e as ocorrências contam nos 3 meses até o fim
        do ciclo.
      </p>
    </CartaoZona>
  );
}

/** "28/11 · SPE · prazo da pesquisa 7 → 10 dias": a unidade, quando é a mesma nos dois lados, só no fim (Z5). */
function textoDaAlteracao(a: { data: string; quem: string; oque: string; de?: string; para?: string }): string {
  const numero = a.de?.replace(/ .*/, '') ?? '';
  const de = a.de && a.de !== numero && a.para?.endsWith(a.de.slice(numero.length)) ? numero : a.de;
  const mudanca = de !== undefined && a.para !== undefined ? ` ${de} → ${a.para}` : '';
  return `${formatarDia(a.data).slice(0, 5)} · ${a.quem} · ${a.oque}${mudanca}`;
}

/** Quantas alterações a Z5 mostra; a lista inteira fica na aba Auditoria. */
const ULTIMAS = 4;

export default function ParametrosDoSemaforo(): JSX.Element {
  const { dados, parametros, alteracoes, salvarParametros } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoDe(parametros));
  const [erros, setErros] = useState<Partial<Record<IdCampo, string>>>({});
  const [aviso, setAviso] = useState('');
  // Depois de "Salvar" com erro, o foco vai ao primeiro campo errado (WCAG 3.3.1).
  const focar = useRef<string | null>(null);
  useEffect(() => {
    if (focar.current === null) return;
    document.getElementById(focar.current)?.focus();
    focar.current = null;
  });

  const ciclo = nomeDoCiclo(dados.ciclo_atual);
  const { inicio, fim } = periodoDoCiclo(dados.ciclo_atual);
  const diasDoCiclo = (Date.parse(fim) - Date.parse(inicio)) / 86_400_000 + 1;

  const aoMudar = (campo: IdCampo, valor: string): void => {
    setRascunho((r) => ({ ...r, [campo]: valor }));
    setAviso('');
  };

  const salvar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const conferencia = conferirRascunho(rascunho, parametros);
    setErros(conferencia.erros);
    if (!conferencia.parametros) {
      const errados = Object.keys(conferencia.erros);
      setAviso(`Não salvou: ${errados.length === 1 ? '1 campo precisa' : `${errados.length} campos precisam`} de correção.`);
      // O primeiro na ordem da tela (a conferência do amarelo entra por último na lista de erros).
      focar.current = idDo((Object.keys(CAMPOS) as IdCampo[]).find((id) => conferencia.erros[id]) ?? (errados[0] as IdCampo));
      return;
    }
    const lista = mudancas(parametros, conferencia.parametros);
    if (lista.length === 0) {
      setAviso('Nada mudou: os valores são os que já valem.');
      return;
    }
    salvarParametros(conferencia.parametros, lista, perfil.selo ?? perfil.nome);
    setRascunho(rascunhoDe(conferencia.parametros));
    setAviso(
      `Parâmetros salvos: valem a partir do ${ciclo}. A cor sugerida do ciclo aberto já usa os valores novos. A cor em vigor não muda na hora: quem decide é o Comitê.`,
    );
  };

  const campos = { rascunho, erros, aoMudar };
  const erro = Object.keys(erros).length > 0;
  return (
    <form noValidate onSubmit={salvar} aria-label="Parâmetros do Semáforo">
      {/* A partir do lg, 2 colunas de 2 para 1. A da esquerda nunca abaixo da largura mínima das tabelas (as pílulas do
          cabeçalho da Z2): com a letra maior ou o espaçamento da WCAG 1.4.12, a da direita (Z4 e Z5) desce para baixo dela,
          em vez de a página rolar para o lado. A da direita também só no mínimo do conteúdo: com 224 px fixos, a 992 px
          as duas não cabiam lado a lado com a fonte do Linux da CI (591 + 16 + 224 > 822 px) e a Z4 descia. No
          computador, a Z4 e a Z5 ficam sempre à direita, como no desenho. */}
      <div className="grid gap-4 lg:flex lg:flex-wrap lg:items-start">
        <div className="grid min-w-0 gap-4 lg:min-w-min lg:flex-[2_1_0]">
          <FaixasDeCor parametros={parametros} {...campos} />
          <Prazos parametros={parametros} {...campos} />
        </div>
        <div className="grid min-w-0 gap-4 lg:min-w-min lg:flex-[1_1_0]">
          <RegrasDoSemaforo diasDoCiclo={diasDoCiclo} {...campos} />
          {/* No desenho, o cartão da Z5 tem o fundo claro da página; os campos continuam brancos. */}
          <CartaoZona numero={5} titulo="Vigência e registro" fundo={VISUAL_SEMAFORO.fundo}>
            <label htmlFor="adm-vigencia" className="mb-1 block text-sm font-semibold">
              Novos valores valem a partir do
            </label>
            {/* Na demonstração, só o ciclo aberto (plano de 02/12): a tabela de parâmetros por ciclo fica para a versão real. */}
            <select
              id="adm-vigencia"
              aria-describedby="adm-vigencia-ajuda"
              className={`${CLASSE_CAMPO} min-h-10 ${LETRA_NO_CELULAR}`}
              defaultValue={dados.ciclo_atual}
            >
              <option value={dados.ciclo_atual}>{ciclo}</option>
            </select>
            <p id="adm-vigencia-ajuda" className="m-0 mt-2 border-0 border-b border-solid pb-3 text-sm" style={{ color: apoio, borderColor: borda }}>
              Ciclos já publicados não mudam. Toda alteração fica na auditoria. Na demonstração, vale só o ciclo aberto.
            </p>
            <h3 className="m-0 mt-3 text-sm font-bold">Últimas alterações</h3>
            {/* `role`: sem ele, o VoiceOver não anuncia como lista um `ul` com `list-style: none` (como no `ComoLerEstaTela`). */}
            <ul role="list" className="m-0 mt-1 list-none space-y-1 p-0 text-sm" style={{ color: apoio }}>
              {alteracoes.slice(0, ULTIMAS).map((a, i) => (
                <li key={`${alteracoes.length - i}`}>{textoDaAlteracao(a)}</li>
              ))}
            </ul>
            <div className="mt-3">
              <BotaoPrincipal htmlType="submit" block>
                Salvar parâmetros
              </BotaoPrincipal>
            </div>
            <p role="status" className="m-0 mt-2 text-sm font-semibold" style={{ color: erro ? tons.vermelho.texto : tons.verde.texto }}>
              {aviso}
            </p>
          </CartaoZona>
        </div>
      </div>
    </form>
  );
}
