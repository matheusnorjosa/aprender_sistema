/**
 * Peças das telas do coordenador e do formador (Interfaces v4, telas 7.0 e 7.2): o "Houve
 * ocorrência?" das fichas (D26) e a ficha E da articulação com a SME, que a Tela 7.0 mostra na zona 3 e a Tela 7.2 abre
 * pela família E (T7.2-07).
 */
/* eslint-disable react-refresh/only-export-components */
import { useId, useState, type FormEvent, type JSX, type ReactNode } from 'react';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { usePerfil } from '../navegacao';
import {
  gerarPlano,
  passosDoInicio,
  PRAZOS_DO_INICIO,
  registrarAtividade,
  type InicioNoMunicipio,
} from '../registroDoCoordenador';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import type { Modalidade, TipoOcorrencia } from '../tipos';
import { nomeDoMunicipio } from './corEAlerta';
import { BotaoPrincipal, Selo } from './PecasDoDesenho';

/** Campo de formulário das fichas: borda do desenho e altura de toque de 44 px. */
export const CAMPO_DA_FICHA = `${CLASSE_CAMPO} min-h-11 rounded-lg aria-[invalid=true]:border-2 aria-[invalid=true]:border-[#a52a26]`;

/** O erro escrito embaixo do campo (WCAG 3.3.1): a cor não é a única marca. */
export function ErroDoCampo({ id, children }: { id: string; children: ReactNode }): JSX.Element {
  return (
    <p id={id} className="m-0 mt-1 text-sm font-semibold" style={{ color: VISUAL_SEMAFORO.tons.vermelho.texto }}>
      {children}
    </p>
  );
}

// ---------------------------------------------------------------- "Houve ocorrência?" (D26)

/** Os dois tipos, com o texto e o efeito da Tela 8 (T8-03). */
const TIPOS: Readonly<Record<TipoOcorrencia, { rotulo: string; exemplo: string; efeito: string; tom: 'amarelo' | 'vermelho'; borda: string; fundo: string }>> = {
  leve: { rotulo: 'Leve', exemplo: 'Dúvida, ajuste de agenda ou pedido de material.', efeito: '1 leve no trimestre = amarelo', tom: 'amarelo', borda: '#b37d00', fundo: '#fffbf0' },
  reclamacao: {
    rotulo: 'Reclamação',
    exemplo: 'Qualquer queixa sobre o coordenador ou a aplicação dos projetos.',
    efeito: '1 reclamação = vermelho',
    tom: 'vermelho',
    borda: '#d34340',
    fundo: '#fff6f5',
  },
};

export interface OcorrenciaDaFicha {
  houve: boolean;
  tipo: TipoOcorrencia | null;
  descricao: string;
}

export const SEM_OCORRENCIA: OcorrenciaDaFicha = { houve: false, tipo: null, descricao: '' };

/** O que falta na ocorrência marcada: o tipo e a descrição. */
export function faltasDaOcorrencia(o: OcorrenciaDaFicha): { tipo?: string; descricao?: string } {
  if (!o.houve) return {};
  return {
    ...(o.tipo === null && { tipo: 'Escolha o tipo da ocorrência.' }),
    ...(o.descricao.trim() === '' && { descricao: 'Descreva a ocorrência em uma frase.' }),
  };
}

/**
 * D26: "Houve ocorrência?" abre ali mesmo o tipo (os cartões leve e reclamação da Tela 8) e a descrição. Ao salvar, a
 * ocorrência entra no fluxo único com a origem "ficha do coordenador" e avisa a gestora de referência (`useOcorrenciaDaFicha`).
 */
export function HouveOcorrencia({
  valor,
  aoMudar,
  mostrarErros,
}: {
  valor: OcorrenciaDaFicha;
  aoMudar: (novo: OcorrenciaDaFicha) => void;
  mostrarErros: boolean;
}): JSX.Element {
  const id = useId();
  const faltas = mostrarErros ? faltasDaOcorrencia(valor) : {};
  return (
    <div>
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
        {/* A caixa abre o tipo e a descrição logo embaixo: o leitor de tela ouve que abriu (ARIA 1.2, aria-expanded). */}
        <input
          type="checkbox"
          className="size-4"
          checked={valor.houve}
          onChange={(e) => aoMudar({ ...valor, houve: e.target.checked })}
          aria-expanded={valor.houve}
          aria-controls={valor.houve ? `${id}-detalhe` : undefined}
        />
        <span>Houve ocorrência?</span>
      </label>
      {valor.houve && (
        <div id={`${id}-detalhe`} className="mt-2 space-y-3 rounded-lg border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
          <div
            role="radiogroup"
            aria-labelledby={`${id}-tipo`}
            aria-required="true"
            aria-describedby={faltas.tipo ? `${id}-tipo-erro` : undefined}
            className="grid gap-2"
          >
            <p id={`${id}-tipo`} className="m-0 font-semibold">
              Que tipo de ocorrência é?
            </p>
            {(Object.keys(TIPOS) as TipoOcorrencia[]).map((tipo) => {
              const t = TIPOS[tipo];
              const escolhido = valor.tipo === tipo;
              return (
                <label
                  key={tipo}
                  className="flex cursor-pointer items-start gap-3 rounded-[10px] border-solid has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-dark"
                  style={{ borderWidth: escolhido ? 2 : 1, padding: escolhido ? 11 : 12, borderColor: escolhido ? t.borda : VISUAL_SEMAFORO.borda, background: escolhido ? t.fundo : '#fff' }}
                >
                  <input
                    type="radio"
                    name={`${id}-tipo`}
                    className="mt-1 size-4 shrink-0"
                    checked={escolhido}
                    onChange={() => aoMudar({ ...valor, tipo })}
                    // O nome é só o tipo: o exemplo e o efeito vão uma vez, na descrição (o <label> envolve o cartão inteiro).
                    aria-labelledby={`${id}-${tipo}-rotulo`}
                    // Focado pelo "Salvar", o rádio diz o erro: no foco por script, a descrição do grupo não é lida (WCAG 3.3.1).
                    aria-describedby={`${id}-${tipo}-ex${faltas.tipo ? ` ${id}-tipo-erro` : ''}`}
                    aria-invalid={faltas.tipo ? true : undefined}
                  />
                  <span className="min-w-0">
                    <span id={`${id}-${tipo}-rotulo`} className="block font-bold">
                      {t.rotulo}
                    </span>
                    <span id={`${id}-${tipo}-ex`} className="block text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                      {t.exemplo} <Selo tom={t.tom}>{t.efeito}</Selo>
                    </span>
                  </span>
                </label>
              );
            })}
            {faltas.tipo && <ErroDoCampo id={`${id}-tipo-erro`}>{faltas.tipo}</ErroDoCampo>}
          </div>
          <div>
            <label htmlFor={`${id}-descricao`} className={CLASSE_ROTULO}>
              Descrição
            </label>
            <textarea
              id={`${id}-descricao`}
              rows={2}
              className={CAMPO_DA_FICHA}
              value={valor.descricao}
              onChange={(e) => aoMudar({ ...valor, descricao: e.target.value })}
              aria-required="true"
              aria-invalid={faltas.descricao ? true : undefined}
              // O erro vem antes da ajuda: focado pelo "Salvar", o campo diz primeiro o que corrigir.
              aria-describedby={`${faltas.descricao ? `${id}-descricao-erro ` : ''}${id}-origem`}
            />
            {faltas.descricao && <ErroDoCampo id={`${id}-descricao-erro`}>{faltas.descricao}</ErroDoCampo>}
            <p id={`${id}-origem`} className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
              Entra no fluxo único com a origem &quot;ficha do coordenador&quot; e avisa a gestora de referência.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Grava a ocorrência da ficha (D26): fluxo único, origem `ficha_coordenador`, na data da atividade. A descrição fica nas
 * anotações da sessão. Devolve o aviso para a confirmação ("A gestora de referência … foi avisada.") ou os erros.
 */
export function useOcorrenciaDaFicha(): (municipio: number, data: string, o: OcorrenciaDaFicha) => { ok: true; aviso: string | null } | { ok: false; erros: string[] } {
  const { dados, registrarOcorrencia, anotar } = useSemaforoDemo();
  const { perfil } = usePerfil();
  return (municipio, data, o) => {
    if (!o.houve || o.tipo === null) return { ok: true, aviso: null };
    const r = registrarOcorrencia({ municipio, origem: 'ficha_coordenador', tipo: o.tipo, data });
    if (!r.ok) return r;
    const m = dados.municipios.find((x) => x.id === municipio);
    const gestora = dados.pessoas.find((p) => p.id === m?.gestora_referencia)?.nome ?? 'a gestora de referência';
    anotar(`${m ? nomeDoMunicipio(m) : ''} · ${TIPOS[o.tipo].rotulo.toLowerCase()} · ${o.descricao.trim()}`, 'ocorrencia', perfil.nome);
    return { ok: true, aviso: `Ocorrência registrada (${TIPOS[o.tipo].rotulo.toLowerCase()}), com a origem "ficha do coordenador". A gestora de referência, ${gestora}, foi avisada.` };
  };
}

// ---------------------------------------------------------------- a ficha E (7.0 Z3; 7.2, família E)

type TipoE = 'contato' | 'reuniao';
const FORMATOS: Readonly<Record<'remota' | 'presencial', string>> = {
  remota: `Virtual · prazo ${PRAZOS_DO_INICIO.articulacao.remota} dias úteis`,
  presencial: `Presencial · prazo ${PRAZOS_DO_INICIO.articulacao.presencial} dias úteis`,
};

/** O que a ficha E grava, para a tela dizer o que aconteceu. */
export interface RegistroDaFichaE {
  tipo: TipoE;
  data: string;
  aviso: string | null;
}

/**
 * A ficha E (i4 p08 Z3). Registra o 1º contato (ação 3) ou a reunião de articulação (ação 4); a reunião grava o início
 * do trabalho em sala e gera o plano (N48). A gestora de referência registra só o 1º contato (o passo 1 é "coordenador /
 * gestora de referência"); a reunião de articulação é do coordenador (matriz d3 p04, F-2) e só abre com o alinhamento
 * confirmado (passo 2): o plano conta as datas dele.
 */
export function FichaE({
  inicio,
  soContato,
  noCelular = false,
  aoMudarInicioEmSala,
  aoRegistrar,
}: {
  inicio: InicioNoMunicipio;
  soContato: boolean;
  /** Na Tela 7.2, dentro do celular: um campo embaixo do outro, em qualquer largura. */
  noCelular?: boolean;
  aoMudarInicioEmSala?: (data: string) => void;
  aoRegistrar: (r: RegistroDaFichaE) => void;
}): JSX.Element {
  const { dados, registrarDoCoordenador } = useSemaforoDemo();
  const ocorrenciaDaFicha = useOcorrenciaDaFicha();
  const hoje = dados.data_referencia;
  const id = useId();
  const alinhado = passosDoInicio(inicio, hoje)[1] === 'feito';
  const tipos: TipoE[] = inicio.contatoFeito === null ? ['contato'] : soContato || !alinhado ? [] : ['reuniao'];
  const [tipo, setTipo] = useState<TipoE | undefined>(tipos[0]);
  const [data, setData] = useState(hoje);
  const [formato, setFormato] = useState<Modalidade>('remota');
  const [quem, setQuem] = useState('');
  const [linha, setLinha] = useState('');
  const [inicioEmSala, setInicioEmSala] = useState('');
  const [ocorrencia, setOcorrencia] = useState<OcorrenciaDaFicha>(SEM_OCORRENCIA);
  const [tentou, setTentou] = useState(false);
  const [erroGeral, setErroGeral] = useState<string[]>([]);

  if (tipo === undefined) {
    return (
      <p className="m-0">
        {soContato
          ? 'A reunião de articulação com a SME é registrada pelo coordenador. Aqui você acompanha o caminho e as datas-âncora.'
          : inicio.alinhamento?.confirmada_em
            ? `A reunião de articulação abre depois da reunião de alinhamento, em ${formatarDia(inicio.alinhamento.data)}.`
            : 'A reunião de articulação abre depois que a data do alinhamento (passo 2) estiver confirmada.'}
      </p>
    );
  }
  const reuniao = tipo === 'reuniao';
  const desde = reuniao ? (inicio.alinhamento?.data ?? inicio.informado.data) : inicio.informado.data;
  const faltas = {
    ...(!/^\d{4}-\d{2}-\d{2}$/.test(data)
      ? { data: 'Informe a data (dia, mês e ano).' }
      : data > hoje
        ? { data: `A data não pode ser depois de hoje (${formatarDia(hoje)}).` }
        : data < desde && { data: `A data não pode ser antes de ${formatarDia(desde)} (${reuniao ? 'o alinhamento' : 'o dia em que o coordenador foi informado'}).` }),
    ...(reuniao && inicioEmSala === '' && { inicioEmSala: 'Informe o início do trabalho em sala com o material.' }),
    ...(reuniao && inicioEmSala !== '' && inicioEmSala < data && { inicioEmSala: 'O início em sala não pode ser antes da reunião.' }),
    ...faltasDaOcorrencia(ocorrencia),
  };
  const erro = (campo: keyof typeof faltas): string | undefined => (tentou ? faltas[campo] : undefined);

  const enviar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setTentou(true);
    if (Object.keys(faltas).length > 0) {
      // O foco vai ao primeiro campo com erro (WCAG 3.3.1), depois que o React marca o `aria-invalid`.
      const form = e.currentTarget;
      window.setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
      return;
    }
    const oc = ocorrenciaDaFicha(inicio.municipio, data, ocorrencia);
    if (!oc.ok) {
      setErroGeral(oc.erros);
      return;
    }
    const registro = {
      data,
      modalidade: formato,
      conduzido_por: 'coordenador' as const,
      evidencia: [linha.trim(), quem.trim()].filter(Boolean).join(' · ') || (reuniao ? 'ata da reunião' : 'registro do contato'),
      houve_ocorrencia: ocorrencia.houve,
    };
    registrarDoCoordenador((c) => (reuniao ? gerarPlano(c, inicio, inicioEmSala, registro) : registrarAtividade(c, inicio.contato, registro, hoje)));
    aoRegistrar({ tipo, data, aviso: oc.aviso });
  };

  return (
    <form noValidate onSubmit={enviar} className="space-y-3">
      {/* Três colunas só a partir de 1280 px: entre 768 e 1279, a zona 3 é estreita e as listas cortavam o texto. */}
      <div className={`grid gap-3 ${noCelular ? '' : 'md:grid-cols-2 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.35fr)]'}`}>
        <div>
          <label htmlFor={`${id}-tipo`} className={CLASSE_ROTULO}>
            Tipo *
          </label>
          <select id={`${id}-tipo`} className={CAMPO_DA_FICHA} value={tipo} onChange={(e) => setTipo(e.target.value as TipoE)} aria-required="true">
            {tipos.map((t) => (
              <option key={t} value={t}>
                {t === 'contato' ? '1º contato com a SME' : 'Reunião de articulação'}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-data`} className={CLASSE_ROTULO}>
            Data *
          </label>
          <input
            id={`${id}-data`}
            type="date"
            className={CAMPO_DA_FICHA}
            value={data}
            max={hoje}
            onChange={(e) => setData(e.target.value)}
            aria-required="true"
            aria-invalid={erro('data') ? true : undefined}
            aria-describedby={erro('data') ? `${id}-data-erro` : undefined}
          />
          {erro('data') && <ErroDoCampo id={`${id}-data-erro`}>{erro('data')}</ErroDoCampo>}
        </div>
        <div className={noCelular ? '' : 'md:col-span-2 xl:col-span-1'}>
          <label htmlFor={`${id}-formato`} className={CLASSE_ROTULO}>
            Formato *
          </label>
          <select id={`${id}-formato`} className={CAMPO_DA_FICHA} value={formato} onChange={(e) => setFormato(e.target.value as Modalidade)} aria-required="true">
            {(['remota', 'presencial'] as const).map((f) => (
              <option key={f} value={f}>
                {reuniao ? FORMATOS[f] : f === 'remota' ? 'Virtual' : 'Presencial'}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-quem`} className={CLASSE_ROTULO}>
          Quem participou pela SME
        </label>
        {/* O exemplo fica escrito, e não no placeholder: no celular, o campo cortava o texto, que some ao digitar. */}
        <p id={`${id}-quem-ajuda`} className="m-0 mb-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
          Ex.: secretário(a), diretor(a) de ensino, técnico(a) dos projetos
        </p>
        <input id={`${id}-quem`} className={CAMPO_DA_FICHA} value={quem} onChange={(e) => setQuem(e.target.value)} aria-describedby={`${id}-quem-ajuda`} />
      </div>
      <div>
        <label htmlFor={`${id}-linha`} className={CLASSE_ROTULO}>
          Registro (uma linha)
        </label>
        <p id={`${id}-linha-ajuda`} className="m-0 mb-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
          {reuniao ? 'Ex.: cronograma pactuado e início do trabalho em sala' : 'Ex.: como foi o contato'}
        </p>
        <input
          id={`${id}-linha`}
          className={CAMPO_DA_FICHA}
          value={linha}
          maxLength={140}
          onChange={(e) => setLinha(e.target.value)}
          aria-describedby={`${id}-linha-ajuda`}
        />
      </div>
      <div className={`grid items-start gap-3 ${noCelular ? '' : 'md:grid-cols-[minmax(0,1fr)_auto]'}`}>
        {reuniao ? (
          <div>
            <label htmlFor={`${id}-sala`} className={CLASSE_ROTULO}>
              Início do trabalho em sala com o material *
            </label>
            <input
              id={`${id}-sala`}
              type="date"
              className={CAMPO_DA_FICHA}
              value={inicioEmSala}
              min={data}
              onChange={(e) => {
                setInicioEmSala(e.target.value);
                aoMudarInicioEmSala?.(e.target.value);
              }}
              aria-required="true"
              aria-invalid={erro('inicioEmSala') ? true : undefined}
              aria-describedby={erro('inicioEmSala') ? `${id}-sala-erro` : undefined}
            />
            {erro('inicioEmSala') && <ErroDoCampo id={`${id}-sala-erro`}>{erro('inicioEmSala')}</ErroDoCampo>}
          </div>
        ) : (
          <span />
        )}
        {/* Aberta, a ocorrência ganha a linha inteira: na coluna `auto`, os cartões dela esmagavam o início em sala. */}
        <div className={noCelular ? '' : ocorrencia.houve ? 'md:col-span-2' : 'md:pt-6'}>
          <HouveOcorrencia valor={ocorrencia} aoMudar={setOcorrencia} mostrarErros={tentou} />
        </div>
      </div>
      {erroGeral.length > 0 && (
        <div role="alert">
          {erroGeral.map((x, i) => (
            <ErroDoCampo key={x} id={`${id}-geral-${i}`}>
              {x}
            </ErroDoCampo>
          ))}
        </div>
      )}
      <div className="flex justify-end">
        <BotaoPrincipal htmlType="submit" className={`min-h-11 w-full ${noCelular ? '' : 'sm:w-auto'}`}>
          {reuniao ? 'Registrar e gerar o plano' : 'Registrar o 1º contato'}
        </BotaoPrincipal>
      </div>
    </form>
  );
}
