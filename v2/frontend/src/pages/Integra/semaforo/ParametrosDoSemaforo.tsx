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
import { periodoDoCiclo } from './dados';
import { usePerfil } from './navegacao';
import type { Parametros } from './parametros';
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
const CORPO = 'max-md:block';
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
            className={`${CLASSE_CAMPO} min-h-10 ${largura} tabular-nums`}
            // Todo campo errado com a borda vermelha, não só o que recebe o foco (7,2:1 no branco).
            style={erro ? { borderColor: tons.vermelho.texto, borderWidth: 2 } : undefined}
            value={valor}
            onChange={(e) => aoMudar(campo, e.target.value)}
          />
          {/* Logo depois dos algarismos: o recuo do campo (px-2 e a borda) mais um "ch" por caractere. */}
          {colado && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-sm tabular-nums text-[#1f1f1f]"
              style={{ left: `calc(0.5rem + 1px + ${valor.length}ch)` }}
            >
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
      // O desenho diz "no trimestre"; a conta usa o ano até o I4 de 3 meses (PR C), e a Z4 mostra a mesma janela.
      nome: 'Ocorrências no ano',
      textos: ['nenhuma', leves < 1 ? '—' : leves === 1 ? '1 leve' : `1 a ${leves} leves`, `reclamação ou ${parametros.leves_para_vermelho}+`],
    },
    { nome: 'Resposta à pesquisa', textos: ['respondeu', '1 ciclo sem resposta', '2 ciclos seguidos'] },
  ];
  const colunas = ['Verde a partir de', 'Amarelo a partir de', 'Vermelho'] as const;
  return (
    <CartaoZona numero={2} titulo="Faixas de cor dos indicadores">
      <table className={TABELA}>
        <thead className={CABECA}>
          <tr>
            <th scope="col" className="w-[34%] px-2 py-2">
              Indicador
            </th>
            <th scope="col" className="whitespace-nowrap px-2 py-2">
              <PilulaCor cor="verde">{colunas[0]}</PilulaCor>
            </th>
            <th scope="col" className="whitespace-nowrap px-2 py-2">
              <PilulaCor cor="amarelo">{colunas[1]}</PilulaCor>
            </th>
            <th scope="col" className="whitespace-nowrap px-2 py-2">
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
                <NoCelular>{colunas[0]}</NoCelular>
                <CampoNumero campo={`${chave}_verde`} rotulo={`${nome}: verde a partir de`} {...campos} />
              </td>
              <td className={CELULA}>
                <NoCelular>{colunas[1]}</NoCelular>
                <CampoNumero campo={`${chave}_amarelo`} rotulo={`${nome}: amarelo a partir de`} {...campos} />
              </td>
              {/* A coluna Vermelho se ajusta sozinha ao amarelo. */}
              <td className={CELULA}>
                <NoCelular>{colunas[2]}</NoCelular>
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
                  <NoCelular>{colunas[i]}</NoCelular>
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
const UNIDADE_CURTA = { dias_uteis: 'dias', meses: 'meses' } as const;

/** Z3 (T11-04 e T11-05): os 6 prazos; o do vermelho em 4 campos, cada um com a sua unidade (D13). */
function Prazos({ parametros, ...campos }: PropsDosCampos & { parametros: Parametros }): JSX.Element {
  const tipos = parametros.prazos_tarefas;
  const unidadesDoVermelho = [...new Set(VERMELHO.map(([, chave]) => UNIDADE_DO_PRAZO[tipos[chave].tipo]))].join(' · ');
  const linhas: readonly { nome: string; sugestao?: boolean; valor: ReactNode; contagem: ReactNode }[] = [
    {
      nome: 'Resposta à pesquisa',
      sugestao: true,
      valor: <CampoNumero campo="prazo_pesquisa" rotulo="Resposta à pesquisa: prazo, em dias úteis após o envio" {...campos} />,
      contagem: 'dias úteis após o envio',
    },
    {
      nome: 'Relatório mensal',
      sugestao: true,
      valor: <CampoNumero campo="prazo_relatorio" rotulo="Relatório mensal: prazo, em dia útil do mês seguinte" colado="º" {...campos} />,
      contagem: 'dia útil do mês seguinte',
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
        <span className="flex flex-wrap items-start gap-x-2 gap-y-2">
          {VERMELHO.map(([campo, chave, nome]) => (
            <span key={campo}>
              <CampoNumero
                campo={campo}
                rotulo={`Vermelho: prazo ${nome}, em ${UNIDADE_DO_PRAZO[tipos[chave].tipo]}`}
                depois={UNIDADE_CURTA[tipos[chave].tipo]}
                largura="!w-12"
                {...campos}
              />
            </span>
          ))}
        </span>
      ),
      contagem: (
        <>
          {unidadesDoVermelho} <Sugestao />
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
          <tr>
            <th scope="col" className="w-[30%] px-2 py-2">
              Prazo
            </th>
            <th scope="col" className="px-2 py-2">
              Valor
            </th>
            <th scope="col" className="w-[20%] px-2 py-2">
              Contagem
            </th>
          </tr>
        </thead>
        <tbody className={CORPO}>
          {linhas.map(({ nome, sugestao, valor, contagem }) => (
            <tr key={nome} className={LINHA} style={{ borderColor: borda }}>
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
                <NoCelular>Valor</NoCelular>
                {valor}
              </td>
              <td className={CELULA}>
                <NoCelular>Contagem</NoCelular>
                <span>{contagem}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </CartaoZona>
  );
}

/**
 * Ciclos por ano e janela das ocorrências como a conta usa hoje: ciclos de 2 meses e as ocorrências do ano. O plano de
 * 02/12 pede 4 ciclos de 75 dias e 3 meses: entram editáveis com o calendário dos ciclos (PR B2) e o I4 de 3 meses
 * (PR C), no Marco 1. A Para validar diz isso.
 */
const CICLOS_POR_ANO_HOJE = 6;
const MESES_DA_JANELA_HOJE = 12;

/** Z4 (T11-06): as 5 regras, com o rótulo em negrito. Ciclos por ano, duração e janela, sem edição até o Marco 1. */
function RegrasDoSemaforo({ diasDoCiclo, ...campos }: PropsDosCampos & { diasDoCiclo: number }): JSX.Element {
  const idNota = useId();
  const soLeitura = (id: string, rotulo: string, valor: number): JSX.Element => (
    <>
      <label htmlFor={id} className="font-semibold">
        {rotulo}
      </label>
      {/* Fundo neutro e cursor comum: quem vê sabe que não edita (14,4:1 no texto). */}
      <input
        id={id}
        type="text"
        readOnly
        aria-describedby={idNota}
        className={`${CLASSE_CAMPO} min-h-10 !w-20 cursor-default tabular-nums`}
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
      <div className="grid max-w-md grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 text-sm">
        {soLeitura('adm-ciclos-por-ano', 'Ciclos por ano', CICLOS_POR_ANO_HOJE)}
        {soLeitura('adm-dias-do-ciclo', 'Duração do ciclo (dias)', diasDoCiclo)}
        {editavel('amarelos_para_vermelho', 'Amarelos que valem vermelho')}
        {editavel('ciclos_para_voltar_ao_verde', 'Ciclos limpos para voltar ao verde')}
        {soLeitura('adm-janela', 'Janela das ocorrências (meses)', MESES_DA_JANELA_HOJE)}
      </div>
      <p id={idNota} className="m-0 mt-3 text-sm" style={{ color: apoio }}>
        Sem edição até o Marco 1.
      </p>
    </CartaoZona>
  );
}

/** "28/11 · SPE · prazo da pesquisa 7 → 10 dias úteis". */
function textoDaAlteracao(a: { data: string; quem: string; oque: string; de?: string; para?: string }): string {
  const mudanca = a.de !== undefined && a.para !== undefined ? ` ${a.de} → ${a.para}` : '';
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

  const [ano, numero] = dados.ciclo_atual.split('.');
  const ciclo = `Ciclo ${numero} · ${ano}`;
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
    setAviso(`Parâmetros salvos: valem a partir do ${ciclo}. A cor sugerida do ciclo aberto já usa os valores novos.`);
  };

  const campos = { rascunho, erros, aoMudar };
  const erro = Object.keys(erros).length > 0;
  return (
    <form noValidate onSubmit={salvar} aria-label="Parâmetros do Semáforo">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <div className="grid min-w-0 gap-4">
          <FaixasDeCor parametros={parametros} {...campos} />
          <Prazos parametros={parametros} {...campos} />
        </div>
        <div className="grid min-w-0 gap-4">
          <RegrasDoSemaforo diasDoCiclo={diasDoCiclo} {...campos} />
          <CartaoZona numero={5} titulo="Vigência e registro">
            <label htmlFor="adm-vigencia" className="mb-1 block text-sm font-semibold">
              Novos valores valem a partir do
            </label>
            {/* Na demonstração, só o ciclo aberto (plano de 02/12): a tabela de parâmetros por ciclo fica para a versão real. */}
            <select id="adm-vigencia" aria-describedby="adm-vigencia-ajuda" className={`${CLASSE_CAMPO} min-h-10`} defaultValue={dados.ciclo_atual}>
              <option value={dados.ciclo_atual}>{ciclo}</option>
            </select>
            <p id="adm-vigencia-ajuda" className="m-0 mt-2 border-0 border-b border-solid pb-3 text-sm" style={{ color: apoio, borderColor: borda }}>
              Ciclos já publicados não mudam. Toda alteração fica na auditoria.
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
