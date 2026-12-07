/**
 * Tela 8 · Registro de ocorrência (desenho V3, p. 9; V2 p. 8, 10 e 18), "Minhas ocorrências" (X-03, sem desenho no PDF)
 * e a revisão do tipo pela gestora de referência, que fica na Ficha do município (T8-08). PR I do Semáforo, pela
 * especificação de fidelidade de 02/12/2026 (T8-01 a T8-08, X-03, N21 e N42).
 *
 * A ocorrência entra no estado da demonstração (`registrarOcorrencia`): a cor sugerida é recalculada na hora e uma
 * reclamação muda o Semáforo na hora, pelo vermelho imediato que já existe (`aplicarVermelhoAutomatico`, decisão 38).
 * A revisão do tipo guarda o original e não tira o vermelho sozinha: a SPE é avisada e o Comitê decide (plano,
 * pergunta 16). DADOS SIMULADOS: nada é gravado nem enviado.
 */
import { useId, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useSearchParams } from 'react-router';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import type { ChaveTela } from '../quemVe';
import { VISUAL_SEMAFORO, type TomSemaforo } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { BotaoPrincipal, BotaoSecundario, CartaoZona, ComoLerEstaTela, PilulaCor, Selo } from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { periodoDoCiclo, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { somarDiasUteisComFeriados } from './feriados';
import { RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import { gestoraDaDemonstracao } from './rede';
import { iniciosEmAndamento, PRAZOS_DO_INICIO, registrarInicio } from './registroDoCoordenador';
import { horasEntre, JANELA_DAS_OCORRENCIAS, ROTULO_TRAZIDA_POR, statusDaOcorrencia, textoDataHora, textoHoras, textoOrigem } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { CanalOcorrencia, Ocorrencia, StatusOcorrencia, TipoOcorrencia } from './tipos';
import { useEstadoDaFicha } from './voltarDaFicha';

type TrazidaPor = NonNullable<Ocorrencia['trazida_por']>;

const CANAIS: readonly (readonly [CanalOcorrencia, string])[] = [
  ['telefone', 'Telefone'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'E-mail'],
  ['presencial', 'Presencial'],
];

const STATUS: readonly (readonly [StatusOcorrencia, string])[] = [
  ['aberta', 'Aberta'],
  ['encaminhada', 'Encaminhada'],
  ['respondida', 'Respondida'],
  ['encerrada', 'Encerrada'],
];

/** Os selos do desenho (p9 Z5): respondida verde, encaminhada âmbar, aberta cinza; a encerrada, cinza como "concluída". */
const TOM_DO_STATUS: Readonly<Record<StatusOcorrencia, TomSemaforo>> = {
  aberta: 'neutro',
  encaminhada: 'amarelo',
  respondida: 'verde',
  encerrada: 'neutro',
};

const ROTULO_TIPO: Readonly<Record<TipoOcorrencia, string>> = { leve: 'leve', reclamacao: 'reclamação' };

/**
 * Os dois cartões-rádio (T8-03). O escolhido ganha a borda de 2 px e o fundo na cor do efeito; o outro fica com a borda
 * fina e clara da sua cor. As bordas são as do desenho (#e3a008 e #d64541): quem diz qual está escolhido é o rádio
 * (verde, 5,38:1), e a borda não é a única marca.
 */
const TIPOS: Readonly<
  Record<TipoOcorrencia, { rotulo: string; exemplo: string; efeito: string; tom: TomSemaforo; borda: string; bordaClara: string; fundo: string }>
> = {
  leve: {
    rotulo: 'Leve',
    exemplo: 'Dúvida, ajuste de agenda ou pedido de material.',
    efeito: `1 leve ${JANELA_DAS_OCORRENCIAS.nome} = amarelo`,
    tom: 'amarelo',
    borda: '#e3a008',
    bordaClara: '#f3d9a0',
    fundo: '#fffbf0',
  },
  reclamacao: {
    rotulo: 'Reclamação',
    exemplo: 'Qualquer queixa sobre o coordenador ou a aplicação dos projetos.',
    efeito: '1 reclamação = vermelho',
    tom: 'vermelho',
    borda: '#d64541',
    bordaClara: '#f1c2c0',
    fundo: '#fff6f5',
  },
};

// Os cantos de 8 px do desenho (p9 Z1 e Z3). Depois do envio com falta, o campo errado ganha a borda vermelha de 2 px
// (#a52a26, 7:1 no branco): a cor não é a única marca, o erro fica escrito embaixo (WCAG 1.4.1).
const CAMPO = `${CLASSE_CAMPO} min-h-10 rounded-lg aria-[invalid=true]:border-2 aria-[invalid=true]:border-[#a52a26]`;
const GRADE = 'grid gap-3';
/** Um par de campos da zona 1: lado a lado a partir de 400 px; no celular, um embaixo do outro. */
const PAR = `${GRADE} min-[400px]:grid-cols-2`;

/** Os campos que a tela confere, na ordem dela (N42; WCAG 3.3.1): os obrigatórios e as duas datas. */
const OBRIGATORIOS = ['municipio', 'data', 'origem', 'tipo', 'descricao', 'resposta'] as const;
type Obrigatorio = (typeof OBRIGATORIOS)[number];

/** O que falta corrigir em cada campo. */
function textosDaFalta(inicioDoCiclo: string): Readonly<Record<Obrigatorio, string>> {
  return {
    municipio: 'Escolha um município da lista.',
    data: `A data do contato precisa ser do ciclo atual: de ${diaEMes(inicioDoCiclo)} até hoje.`,
    origem: 'Escolha a origem.',
    tipo: 'Escolha o tipo: leve ou reclamação.',
    descricao: 'Escreva o que o município relatou.',
    resposta: 'A data da resposta vai do dia do contato até hoje.',
  };
}

/** "Horizonte", "horizonte-ce" ou "Itapajé" sem acento: o nome como a pessoa digita. */
const semAcento = (texto: string): string => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

/** O município digitado: pelo nome com a UF ou só pelo nome, quando ele é único. */
function municipioPeloNome(texto: string, municipios: readonly MunicipioSemaforo[]): MunicipioSemaforo | undefined {
  const alvo = semAcento(texto);
  const achados = alvo === '' ? [] : municipios.filter((m) => semAcento(nomeDoMunicipio(m)) === alvo || semAcento(m.nome) === alvo);
  return achados.length === 1 ? achados[0] : undefined;
}

/** A hora de agora em Fortaleza (HH:MM): a tela não pede a hora (desenho), e o registro leva a hora em que foi feito. */
function horaAgora(): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(),
  );
}

const diaEMes = (data: string): string => formatarDia(data).slice(0, 5);

/** Plano, pergunta 17: o mesmo texto em todas as telas. */
const textoProvisorio = (desde: string): string => `Vermelho provisório desde ${diaEMes(desde)}: aguarda o Comitê`;

/** Quando o formulário foi salvo; as ocorrências dos dados simulados, pelo registro. */
const lancadaEm = (o: Ocorrencia): string => o.lancada_em ?? o.registrada_em;

/**
 * O que a pessoa registrou (V2 p4: criam o Relacionamento e a gestora de referência), do registro mais novo ao mais
 * antigo. Com `pessoa`, só o que aquela gestora registrou.
 */
function minhas(ocorrencias: readonly Ocorrencia[], perfil: ChavePerfil, pessoa?: number): Ocorrencia[] {
  return ocorrencias
    .filter((o) => o.registrada_por === perfil && (pessoa === undefined || o.registrada_por_pessoa === pessoa))
    .sort((a, b) => lancadaEm(b).localeCompare(lancadaEm(a)) || b.id - a.id);
}

/** O botão de linha da Ficha quebra o texto quando a célula estreita (a 320 px, "Rever para reclamação" não cabe). */
const BOTAO_QUE_QUEBRA = { height: 'auto', whiteSpace: 'normal', maxWidth: '100%', textAlign: 'left' } as const;

/** Traz para a tela o retorno anunciado (a 360 px ele fica abaixo da dobra); o foco não sai do botão. */
function trazerParaATela(rotulo: string): void {
  // O jsdom dos testes não tem `scrollIntoView`.
  document.querySelector(`[aria-label="${rotulo}"]`)?.scrollIntoView?.({ block: 'nearest' });
}

/** O nome do município; para quem abre a Ficha, o link para ela (L5). A D5 tira o link do Relacionamento. */
function NomeDoMunicipio({ municipio }: { municipio: MunicipioSemaforo }): JSX.Element {
  const { perfil } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  const nome = nomeDoMunicipio(municipio);
  if (!perfil.abreFicha) return <>{nome}</>;
  return (
    <Link to={`${RAIZ}/municipio/${municipio.id}`} state={estadoDaFicha}>
      {nome}
    </Link>
  );
}

/** O status no selo do desenho (p9 Z5). A Ficha e "Minhas ocorrências" usam o mesmo (T2-08). */
export function SeloStatus({ ocorrencia }: { ocorrencia: Ocorrencia }): JSX.Element {
  const status = statusDaOcorrencia(ocorrencia);
  return <Selo tom={TOM_DO_STATUS[status]}>{status}</Selo>;
}

/** O erro de um campo, escrito embaixo dele (`${id}-erro`): no celular, o "Falta corrigir" fica fora da tela. */
function Erro({ id, children }: { id: string; children: ReactNode }): JSX.Element {
  return (
    <p id={id} className="m-0 mt-1 text-sm font-semibold" style={{ color: VISUAL_SEMAFORO.tons.vermelho.texto }}>
      {children}
    </p>
  );
}

function Campo({ id, rotulo, erro, children }: { id: string; rotulo: string; erro?: string | undefined; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_ROTULO}>
        {rotulo}
      </label>
      {children}
      {erro && <Erro id={`${id}-erro`}>{erro}</Erro>}
    </div>
  );
}

interface Formulario {
  municipio: string;
  data: string;
  canal: CanalOcorrencia;
  trazida_por: TrazidaPor | '';
  tipo: TipoOcorrencia | '';
  descricao: string;
  status: StatusOcorrencia;
  dataResposta: string;
}

/**
 * Ninguém escolhe o tipo por quem registra: ele começa vazio e é obrigatório (V2 p8). A origem começa no
 * Relacionamento, como no desenho; para a gestora, que recebe o contato direto, começa vazia (para validar no dia 7).
 */
const formularioVazio = (hoje: string, origem: TrazidaPor | ''): Formulario => ({
  municipio: '',
  data: hoje,
  canal: 'telefone',
  trazida_por: origem,
  tipo: '',
  descricao: '',
  status: 'aberta',
  dataResposta: hoje,
});

interface Feito {
  municipio: number;
  data: string;
  aguardandoAntes: boolean;
  /** A gestora que registrou, quando a Tela 8 sabe quem é (`?gestora=`). */
  pessoa?: number;
}

/**
 * O que o registro fez, lido do estado depois dele: quem seria avisado e o que aconteceu com a cor (Z4). A cor só para
 * quem abre a Ficha: o Relacionamento não vê a cor do município (V2 p4, "Cor sugerida / publicada": sem acesso).
 */
function RegistroFeito({ municipio, data, aguardandoAntes, pessoa }: Feito): JSX.Element | null {
  const { dados, situacoes, parametros } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const m = dados.municipios.find((x) => x.id === municipio);
  const s = situacoes.find((x) => x.municipio === municipio);
  const sugerida = s?.ciclos.at(-1)?.resultado.cor;
  if (!m || !s || !sugerida) return null;
  const gestora = dados.pessoas.find((p) => p.id === m.gestora_referencia)?.nome ?? 'A gestora';
  const provisorio = s.aguardando_comite && s.decisao_vigente ? textoProvisorio(s.decisao_vigente.publicada_em) : null;
  return (
    <div className="mt-3 rounded-[10px] border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.caixaBorda, background: VISUAL_SEMAFORO.caixa }}>
      <p className="m-0 font-semibold">
        Ocorrência registrada: <NomeDoMunicipio municipio={m} /> · {diaEMes(data)}.
      </p>
      <p className="m-0 mt-1">
        {/* Quem registrou é a própria gestora de referência: não há a quem avisar. */}
        {pessoa === m.gestora_referencia
          ? `Na hora: você é a gestora de referência deste município; as ${parametros.meta_resposta_horas} h começam agora.`
          : `Na hora: ${gestora} (gestora de referência) seria avisada agora; no protótipo, nada é enviado.`}
      </p>
      <p className="m-0 mt-1">
        {!perfil.abreFicha ? (
          'O indicador de ocorrências do município foi recalculado.'
        ) : provisorio && !aguardandoAntes ? (
          `O indicador de ocorrências ficou vermelho e o Semáforo mudou na hora: ${provisorio}.`
        ) : (
          <>
            Cor sugerida, recalculada: <PilulaCor cor={sugerida} />
            {provisorio && ` · Cor em vigor: ${provisorio}.`}
          </>
        )}
      </p>
    </div>
  );
}

/** Um cartão dos passos 1 e 2 da zona 6: o número, o título, quem faz, o prazo e os campos. */
function PassoDoComercial({
  numero,
  titulo,
  quem,
  prazo,
  children,
}: {
  numero: number;
  titulo: string;
  quem: string;
  prazo: string;
  children: ReactNode;
}): JSX.Element {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="min-w-0 rounded-[10px] border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sm font-bold text-white"
          style={{ background: VISUAL_SEMAFORO.principal }}
        >
          {numero}
        </span>
        <h3 id={id} className="m-0 text-base font-bold">
          {titulo}
        </h3>
      </div>
      <p className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
        {quem}
      </p>
      <p className="m-0 mb-2 text-sm italic" style={{ color: VISUAL_SEMAFORO.link }}>
        <span aria-hidden="true">⏱</span> {prazo}
      </p>
      {/* Os dois campos alinhados embaixo, lado a lado quando cabem. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] items-end gap-2">{children}</div>
    </div>
  );
}

/** A seta entre os passos: para o lado a partir de 1280 px (os 3 em fila), para baixo antes. Enfeite. */
function SetaDoPasso({ cor }: { cor: string }): JSX.Element {
  return (
    <span aria-hidden="true" className="self-center justify-self-center text-xl font-bold" style={{ color: cor }}>
      <span className="xl:hidden">↓</span>
      <span className="hidden xl:inline">→</span>
    </span>
  );
}

const INICIO_VAZIO = { municipio: '', ordem: '', entrega: '', boas_vindas: '', coordenador: '' };

/**
 * Zona 6 (desenho de 07/12, p. 12), só do Relacionamento e Comercial: as ações 1 e 2 de um município novo ou de uma nova
 * venda. Registrar o passo 2 abre o início do município na Tela 7.0 e o aviso no sino do coordenador (`registrarInicio`).
 */
function InicioDos32Passos(): JSX.Element {
  const { dados, registrarDoCoordenador, parametros } = useSemaforoDemo();
  const hoje = dados.data_referencia;
  const id = useId();
  const [novaVenda, setNovaVenda] = useState(false);
  const [f, setF] = useState(INICIO_VAZIO);
  const [tentou, setTentou] = useState(false);
  const [feito, setFeito] = useState('');
  const mudar = (parte: Partial<typeof INICIO_VAZIO>): void => setF((atual) => ({ ...atual, ...parte }));

  const municipio = municipioPeloNome(f.municipio, dados.municipios);
  const coordenador = dados.coordenadores.find((c) => String(c.id) === f.coordenador);
  const jaAberto = municipio && coordenador && iniciosEmAndamento(dados, { municipio: municipio.id, coordenador: coordenador.id }).length > 0;
  const foraDoDia = (data: string): boolean => data === '' || data > hoje;
  const faltas: Readonly<Record<keyof typeof INICIO_VAZIO, string | false | undefined>> = {
    municipio: !municipio && 'Escolha um município da lista.',
    ordem: foraDoDia(f.ordem) && 'Informe o dia da ordem de fornecimento, até hoje.',
    entrega: foraDoDia(f.entrega) ? 'Informe o dia da entrega, até hoje.' : f.entrega < f.ordem && 'A entrega não pode ser antes da ordem de fornecimento.',
    boas_vindas: foraDoDia(f.boas_vindas)
      ? 'Informe o dia das boas-vindas, até hoje.'
      : f.boas_vindas < f.entrega && 'As boas-vindas não podem ser antes da entrega.',
    coordenador: !coordenador ? 'Escolha o(a) coordenador(a).' : jaAberto && 'Já há um início em andamento neste município com este(a) coordenador(a).',
  };
  const erro = (campo: keyof typeof faltas): string | undefined => (tentou && faltas[campo]) || undefined;
  /** O id, o valor e a marca de erro de cada campo. */
  const ligar = (campo: keyof typeof faltas) => ({
    id: `${id}-${campo}`,
    value: f[campo],
    onChange: (e: { target: { value: string } }) => mudar({ [campo]: e.target.value }),
    required: true,
    className: CAMPO,
    ...(erro(campo) && { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-erro` }),
  });

  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    setFeito('');
    const primeiro = (Object.keys(faltas) as (keyof typeof faltas)[]).find((c) => faltas[c]);
    if (!municipio || !coordenador || primeiro) {
      flushSync(() => setTentou(true));
      document.getElementById(`${id}-${primeiro}`)?.focus();
      return;
    }
    const { ordem, entrega, boas_vindas } = f;
    registrarDoCoordenador((c) =>
      registrarInicio(c, { municipio: municipio.id, coordenador: coordenador.id, ordem, entrega, boas_vindas, nova_venda: novaVenda }, hoje),
    );
    setFeito(
      `Início registrado: ${nomeDoMunicipio(municipio)} (${novaVenda ? 'nova venda' : 'novo município'}). ${coordenador.nome} seria avisado(a) agora, com o 1º contato com a SME até ${diaEMes(somarDiasUteisComFeriados(hoje, PRAZOS_DO_INICIO.contato))}; no protótipo, nada é enviado.`,
    );
    setTentou(false);
    setF(INICIO_VAZIO);
  };

  const azul = VISUAL_SEMAFORO.azul;
  return (
    <form noValidate onSubmit={enviar} className="min-w-0 basis-full">
      <CartaoZona
        numero={6}
        titulo="Início dos 32 passos"
        ajuda="novo município ou nova venda · ações 1 e 2 do Plano de Ação"
        acao={
          <div className="ml-auto flex min-w-0 flex-wrap items-start justify-end gap-3">
            {/* Botões de estado, e não rádios: o rótulo "Novo município" não pode competir com o campo "Município". */}
            <div role="group" aria-label="Tipo de início" className="flex">
              {([false, true] as const).map((venda) => (
                <button
                  key={String(venda)}
                  type="button"
                  aria-pressed={novaVenda === venda}
                  onClick={() => setNovaVenda(venda)}
                  className={`min-h-10 cursor-pointer border border-solid px-3 text-base font-semibold ${venda ? 'rounded-r-lg' : 'rounded-l-lg'}`}
                  style={{
                    borderColor: VISUAL_SEMAFORO.barra,
                    background: novaVenda === venda ? VISUAL_SEMAFORO.barra : VISUAL_SEMAFORO.caixa,
                    color: novaVenda === venda ? '#fff' : VISUAL_SEMAFORO.link,
                  }}
                >
                  {venda ? 'Nova venda' : 'Novo município'}
                </button>
              ))}
            </div>
            <div className="w-56 max-w-full">
              <input
                {...ligar('municipio')}
                type="text"
                list={`${id}-lista`}
                autoComplete="off"
                aria-label="Cidade: digite o nome"
                placeholder="Município: digite o nome"
              />
              <datalist id={`${id}-lista`}>
                {dados.municipios.map((m) => (
                  <option key={m.id} value={nomeDoMunicipio(m)} />
                ))}
              </datalist>
              {erro('municipio') && <Erro id={`${id}-municipio-erro`}>{erro('municipio')}</Erro>}
            </div>
          </div>
        }
      >
        <div className="grid gap-2 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
          <PassoDoComercial
            numero={1}
            titulo="Entrega dos materiais"
            quem="Comercial / Logística"
            prazo={`até ${parametros.prazos_plano.materiais} dias úteis após a ordem de fornecimento`}
          >
            <Campo id={`${id}-ordem`} rotulo="Ordem de fornec." erro={erro('ordem')}>
              <input {...ligar('ordem')} type="date" max={hoje} />
            </Campo>
            <Campo id={`${id}-entrega`} rotulo="Entrega" erro={erro('entrega')}>
              <input {...ligar('entrega')} type="date" max={hoje} />
            </Campo>
          </PassoDoComercial>
          <SetaDoPasso cor={VISUAL_SEMAFORO.destaque} />
          <PassoDoComercial
            numero={2}
            titulo="Boas-vindas"
            quem="Comercial / Gerência de Relacionamento"
            prazo={`até ${parametros.prazos_plano.boas_vindas} dias úteis após a entrega`}
          >
            <Campo id={`${id}-boas_vindas`} rotulo="Data" erro={erro('boas_vindas')}>
              <input {...ligar('boas_vindas')} type="date" max={hoje} />
            </Campo>
            <Campo id={`${id}-coordenador`} rotulo="Coordenador(a)" erro={erro('coordenador')}>
              <select {...ligar('coordenador')}>
                <option value="">Escolha</option>
                {[...dados.coordenadores]
                  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
              </select>
            </Campo>
          </PassoDoComercial>
          <SetaDoPasso cor={azul.texto} />
          {/* O passo 3 só se lê aqui: é da Tela 7.0. */}
          <div className="min-w-0 rounded-[10px] border border-dashed p-3" style={{ borderColor: azul.borda, background: azul.fundo }}>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-solid bg-white text-sm font-bold"
                style={{ borderColor: azul.texto, color: azul.texto }}
              >
                3
              </span>
              <h3 className="m-0 text-base font-bold" style={{ color: azul.texto }}>
                1º contato com a SME
              </h3>
            </div>
            <p className="m-0 mt-1 text-sm">Coordenador(a) / gestor(a) de referência</p>
            <p className="m-0 mb-2 text-sm italic" style={{ color: azul.texto }}>
              <span aria-hidden="true">⏱</span> até {parametros.primeiro_contato_sme} dias úteis após o coordenador ser informado
            </p>
            <p className="m-0 text-sm">
              <strong style={{ color: azul.texto }}>Abre na Tela 7.0 do coordenador</strong> quando o passo 2 é registrado. As ações 3 a 32
              seguem nas telas da coordenação pedagógica.
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 min-w-0 text-sm italic" style={{ color: VISUAL_SEMAFORO.apoio }}>
            Ao registrar o passo 2, o coordenador é avisado e o prazo do passo 3 começa a contar.
          </p>
          <BotaoPrincipal htmlType="submit" className="ml-auto">
            Registrar início
          </BotaoPrincipal>
        </div>
        {/* Sempre montada, como a do registro da ocorrência. */}
        <div role="status" aria-label="Registro do início">
          {feito && <p className="m-0 mt-2 font-semibold">{feito}</p>}
        </div>
      </CartaoZona>
    </form>
  );
}

/** Tela 8: o formulário (Z1 a Z3) à esquerda e, à direita, o que acontece ao registrar (Z4) e as últimas da pessoa (Z5). */
export default function RegistroDeOcorrencia(): JSX.Element {
  const { dados, situacoes, registrarOcorrencia, parametros } = useSemaforoDemo();
  const { perfil, gestoraDaDemo } = usePerfil();
  const hoje = dados.data_referencia;
  const inicioDoCiclo = periodoDoCiclo(dados.ciclo_atual).inicio;
  // N21: a gestora que abre a Tela 8 pelo painel dela registra como ela; quem mais chega aqui é o Relacionamento.
  const daGestora = perfil.chave === 'gestora_referencia';
  // V2 p4 e decisão de 04/12: a gestora registra e trata ocorrência só na carteira dela. Quem ela é vem do endereço
  // (`?gestora=<id>`), da gestora escolhida no painel dela (`gestoraDaDemo`, que o "Registrar ocorrência" do painel não
  // leva no endereço) ou, sem nenhum dos dois, da gestora padrão da demonstração: a mesma escolha de `gestoraDaDemonstracao`.
  const [busca] = useSearchParams();
  const pedida = busca.get('gestora') ?? gestoraDaDemo;
  const gestora = daGestora ? gestoraDaDemonstracao(dados, pedida)?.id : undefined;
  const carteira = gestora === undefined ? dados.municipios : dados.municipios.filter((m) => m.gestora_referencia === gestora);
  const origemInicial = daGestora ? '' : 'relacionamento';
  const [f, setF] = useState<Formulario>(() => formularioVazio(hoje, origemInicial));
  // WCAG 3.3.1 e 4.1.3: depois do 1º envio, o que falta é recalculado a cada mudança e o aviso encolhe com a correção.
  const [tentou, setTentou] = useState(false);
  const [errosDoRegistro, setErrosDoRegistro] = useState<string[]>([]);
  const [feito, setFeito] = useState<Feito | null>(null);
  const id = useId();
  const mudar = (parte: Partial<Formulario>): void => setF((atual) => ({ ...atual, ...parte }));

  const municipio = municipioPeloNome(f.municipio, carteira);
  const comResposta = f.status === 'respondida' || f.status === 'encerrada';
  // As 3 últimas registradas, pela data do contato, da mais antiga para a mais nova, como no desenho (p9 Z5): o status
  // "avança" de cima para baixo. A respondida de um contato antigo, que acabou de ser registrada, também aparece.
  const ultimas = minhas(dados.ocorrencias, perfil.chave, gestora)
    .slice(0, 3)
    .reverse()
    .sort((a, b) => a.data.localeCompare(b.data));
  const nomes = carteira.map(nomeDoMunicipio).sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const falta: Readonly<Record<Obrigatorio, boolean>> = {
    municipio: !municipio,
    // O formulário é `noValidate`: o min e o max do campo de data não impedem digitar outra data.
    data: f.data === '' || f.data < inicioDoCiclo || f.data > hoje,
    origem: f.trazida_por === '',
    tipo: f.tipo === '',
    descricao: f.descricao.trim() === '',
    resposta: comResposta && (f.dataResposta === '' || f.dataResposta < f.data || f.dataResposta > hoje),
  };
  const faltando = OBRIGATORIOS.filter((c) => falta[c]);
  const textoDaFalta = textosDaFalta(inicioDoCiclo);
  const mostrarFalta = tentou && faltando.length > 0;
  /** O campo de cada obrigatório que recebe o foco (no tipo, o 1º rádio). */
  const idDoCampo: Readonly<Record<Obrigatorio, string>> = {
    municipio: `${id}-municipio`,
    data: `${id}-data`,
    origem: `${id}-origem`,
    tipo: `${id}-leve`,
    descricao: `${id}-descricao`,
    resposta: `${id}-resposta`,
  };
  /** O erro escrito embaixo do campo (`Campo` e `Erro`). */
  const idDoErro = (campo: Obrigatorio): string => `${idDoCampo[campo]}-erro`;
  /** O texto do erro, só no campo que falta e depois do 1º envio. */
  const erroDe = (campo: Obrigatorio): string | undefined => (tentou && falta[campo] ? textoDaFalta[campo] : undefined);
  /** `aria-invalid` e o próprio erro como descrição, só no campo que falta e depois do 1º envio. */
  const marcar = (campo: Obrigatorio) => (erroDe(campo) ? { 'aria-invalid': true, 'aria-describedby': idDoErro(campo) } : {});

  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    setErrosDoRegistro([]);
    if (!municipio || f.tipo === '' || f.trazida_por === '' || faltando.length > 0) {
      // O aviso e as marcas entram antes do foco: quem usa leitor de tela ouve o campo já com o erro (WCAG 3.3.1).
      flushSync(() => setTentou(true));
      document.getElementById(idDoCampo[faltando[0] ?? 'municipio'])?.focus();
      return;
    }
    // A tela não pede a hora: o registro leva a de agora. V2 p8, "ao salvar, notifica a gestora e inicia as 48 h": a
    // aberta e a encaminhada ficam registradas hoje, e o dia do contato fica como o da ocorrência. A respondida ou
    // encerrada já no registro fica no dia do contato, para o tempo de resposta não sair negativo (Para validar); a
    // resposta leva a mesma hora, no dia dela.
    const hora = horaAgora();
    const aguardandoAntes = situacoes.find((s) => s.municipio === municipio.id)?.aguardando_comite ?? false;
    const r = registrarOcorrencia({
      municipio: municipio.id,
      origem: 'fluxo_unico',
      tipo: f.tipo,
      data: f.data,
      ...(!comResposta && { registrada_no_dia: hoje }),
      hora,
      canal: f.canal,
      trazida_por: f.trazida_por,
      descricao: f.descricao.trim(),
      status: f.status,
      registrada_por: daGestora ? 'gestora_referencia' : 'relacionamento',
      ...(gestora !== undefined && { registrada_por_pessoa: gestora }),
      respondida_em: comResposta && f.dataResposta !== '' ? `${f.dataResposta}T${hora}` : null,
    });
    if (!r.ok) {
      setErrosDoRegistro(r.erros);
      return;
    }
    setTentou(false);
    setFeito({ municipio: municipio.id, data: f.data, aguardandoAntes, ...(gestora !== undefined && { pessoa: gestora }) });
    setF(formularioVazio(hoje, origemInicial));
  };

  const cancelar = (): void => {
    setF(formularioVazio(hoje, origemInicial));
    setTentou(false);
    setErrosDoRegistro([]);
    setFeito(null);
  };

  return (
    <div className="flex flex-wrap items-start gap-4">
      {/* As duas colunas do desenho (cerca de 2 para 1) lado a lado quando cabem no painel; sem espaço, empilham (4.2). */}
      <form noValidate onSubmit={enviar} aria-labelledby={`${id}-titulo`} className="min-w-0 flex-[2_1_34rem] space-y-4">
        <h2 id={`${id}-titulo`} className="m-0 text-xl font-bold">
          Nova ocorrência
        </h2>

        <CartaoZona numero={1} titulo="De onde veio" nivel={3}>
          {/* Os 4 campos numa linha a 1280 px, como no desenho. Mais estreito, dois pares (nunca um campo sozinho na 2ª
              linha, nem "Relacionamento" cortado na lista); no celular, um embaixo do outro (4.2). */}
          <div className={`${GRADE} grid-cols-[repeat(auto-fit,minmax(17.25rem,1fr))]`}>
            <div className={PAR}>
              <Campo id={`${id}-municipio`} rotulo="Município" erro={erroDe('municipio')}>
                <input
                  id={`${id}-municipio`}
                  type="text"
                  list={`${id}-municipios`}
                  autoComplete="off"
                  placeholder="Digite o nome"
                  required
                  className={CAMPO}
                  value={f.municipio}
                  onChange={(e) => mudar({ municipio: e.target.value })}
                  {...marcar('municipio')}
                />
                <datalist id={`${id}-municipios`}>
                  {nomes.map((nome) => (
                    <option key={nome} value={nome} />
                  ))}
                </datalist>
              </Campo>
              <Campo id={`${id}-data`} rotulo="Data do contato" erro={erroDe('data')}>
                <input
                  id={`${id}-data`}
                  type="date"
                  required
                  min={inicioDoCiclo}
                  max={hoje}
                  className={CAMPO}
                  value={f.data}
                  onChange={(e) => mudar({ data: e.target.value })}
                  {...marcar('data')}
                />
              </Campo>
            </div>
            <div className={PAR}>
              <Campo id={`${id}-canal`} rotulo="Canal">
                <select id={`${id}-canal`} className={CAMPO} value={f.canal} onChange={(e) => mudar({ canal: e.target.value as CanalOcorrencia })}>
                  {CANAIS.map(([valor, texto]) => (
                    <option key={valor} value={valor}>
                      {texto}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo id={`${id}-origem`} rotulo="Origem" erro={erroDe('origem')}>
                <select
                  id={`${id}-origem`}
                  required
                  className={CAMPO}
                  value={f.trazida_por}
                  onChange={(e) => mudar({ trazida_por: e.target.value as TrazidaPor })}
                  {...marcar('origem')}
                >
                  {daGestora && <option value="">Escolha</option>}
                  {/* Desenho de 07/12 (p. 12): Relacionamento e Comercial. A escuta e o momento reservado entram pela Tela 9. */}
                  {Object.entries(ROTULO_TRAZIDA_POR).map(([valor, texto]) => (
                    <option key={valor} value={valor}>
                      {texto}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
          </div>
        </CartaoZona>

        <CartaoZona
          numero={2}
          nivel={3}
          titulo={
            <span>
              Que tipo de ocorrência é?{' '}
              <span className="block text-sm font-normal sm:inline" style={{ color: VISUAL_SEMAFORO.apoio }}>
                a gestora de referência pode rever depois
              </span>
            </span>
          }
        >
          <div
            role="radiogroup"
            aria-label="Que tipo de ocorrência é?"
            aria-required="true"
            className={`${GRADE} grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]`}
            {...marcar('tipo')}
          >
            {(Object.keys(TIPOS) as TipoOcorrencia[]).map((tipo) => {
              const t = TIPOS[tipo];
              const escolhido = f.tipo === tipo;
              const base = `${id}-${tipo}`;
              return (
                <label
                  key={tipo}
                  {...(escolhido && { 'data-escolhido': true })}
                  // O rádio no meio da altura do cartão, como no desenho (p9 Z2). O foco por Tab contorna o cartão inteiro,
                  // com o verde-escuro de 2 px dos outros campos, e não só o rádio de 16 px.
                  className="flex cursor-pointer items-center gap-3 rounded-[10px] border-solid has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-dark"
                  // A borda de 2 px come 1 px do respiro: o cartão não muda de tamanho ao ser escolhido.
                  style={{
                    borderWidth: escolhido ? 2 : 1,
                    padding: escolhido ? 15 : 16,
                    borderColor: escolhido ? t.borda : t.bordaClara,
                    background: escolhido ? t.fundo : '#fff',
                  }}
                >
                  <input
                    id={base}
                    type="radio"
                    name={`${id}-tipo`}
                    value={tipo}
                    checked={escolhido}
                    onChange={() => mudar({ tipo })}
                    aria-labelledby={`${base}-rotulo`}
                    // O rádio que recebe o foco leva o erro: nem todo leitor de tela lê o do radiogroup.
                    aria-describedby={`${base}-exemplo ${base}-efeito${tentou && falta.tipo ? ` ${idDoErro('tipo')}` : ''}`}
                    aria-invalid={(tentou && falta.tipo) || undefined}
                    className="size-4 shrink-0"
                  />
                  {/* O texto no alto do cartão, como no desenho; o rádio fica no meio da altura. */}
                  <span className="min-w-0 self-start">
                    <span id={`${base}-rotulo`} className="block text-base font-bold">
                      {t.rotulo}
                    </span>
                    <span id={`${base}-exemplo`} className="block" style={{ color: VISUAL_SEMAFORO.apoio }}>
                      {t.exemplo}
                    </span>
                    {/* Numa linha, a pílula do desenho; quando o cartão estreita (1024 px), cada linha vira uma pílula. */}
                    <span
                      id={`${base}-efeito`}
                      className="mt-2 block [&_.sem-selo]:inline [&_.sem-selo]:leading-6 [&_.sem-selo]:box-decoration-clone"
                    >
                      <Selo tom={t.tom}>{t.efeito}</Selo>
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          {erroDe('tipo') && <Erro id={idDoErro('tipo')}>{erroDe('tipo')}</Erro>}
        </CartaoZona>

        <CartaoZona numero={3} titulo="O que foi relatado" nivel={3}>
          <div className="space-y-3">
            <Campo id={`${id}-descricao`} rotulo="Descrição" erro={erroDe('descricao')}>
              <textarea
                id={`${id}-descricao`}
                rows={3}
                placeholder="[o que o município relatou, com as palavras dele]"
                required
                className={CAMPO}
                value={f.descricao}
                onChange={(e) => mudar({ descricao: e.target.value })}
                {...marcar('descricao')}
              />
            </Campo>
            {/* Os campos alinhados embaixo, mesmo quando o rótulo "Responsável pelo encaminhamento" quebra a linha. */}
            <div className={`${GRADE} grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] items-end`}>
              <Campo id={`${id}-responsavel`} rotulo="Responsável pelo encaminhamento">
                {/* Somente leitura, como no desenho, num <output> (rotulável): o nome longo quebra a linha em vez de
                    ficar cortado dentro do campo (WCAG 1.4.10). */}
                <output id={`${id}-responsavel`} className={`${CAMPO} block min-h-10 break-words py-[9px]`}>
                  {municipio ? (
                    `Gestora de referência de ${nomeDoMunicipio(municipio)}`
                  ) : (
                    <span style={{ color: VISUAL_SEMAFORO.apoio }}>Escolha o município</span>
                  )}
                </output>
              </Campo>
              <Campo id={`${id}-status`} rotulo="Status">
                <select id={`${id}-status`} className={CAMPO} value={f.status} onChange={(e) => mudar({ status: e.target.value as StatusOcorrencia })}>
                  {STATUS.map(([valor, texto]) => (
                    <option key={valor} value={valor}>
                      {texto}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            {/* T8-05 (V2 10.7): a data da resposta só quando já houve resposta, embaixo do Status, na metade da largura. */}
            {comResposta && (
              <div className="sm:ml-auto sm:w-1/2 sm:pl-1.5">
                <Campo id={`${id}-resposta`} rotulo="Data da resposta" erro={erroDe('resposta')}>
                  <input
                    id={`${id}-resposta`}
                    type="date"
                    required
                    min={f.data}
                    max={hoje}
                    className={CAMPO}
                    value={f.dataResposta}
                    onChange={(e) => mudar({ dataResposta: e.target.value })}
                    {...marcar('resposta')}
                  />
                </Campo>
              </div>
            )}
            {(mostrarFalta || errosDoRegistro.length > 0) && (
              <div
                role="alert"
                className="rounded-[10px] p-3"
                style={{ background: VISUAL_SEMAFORO.tons.vermelho.fundo, color: VISUAL_SEMAFORO.tons.vermelho.texto }}
              >
                <p className="m-0 font-semibold">Falta corrigir:</p>
                <ul className="m-0 pl-5">
                  {/* O resumo; cada campo é descrito só pelo erro escrito embaixo dele (`marcar`). */}
                  {mostrarFalta && faltando.map((c) => <li key={c}>{textoDaFalta[c]}</li>)}
                  {errosDoRegistro.map((erro) => (
                    <li key={erro}>{erro}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              <BotaoSecundario onClick={cancelar}>Cancelar</BotaoSecundario>
              <BotaoPrincipal htmlType="submit">Registrar ocorrência</BotaoPrincipal>
            </div>
            {/* Sempre montada: a região que nasce já com o texto pode não ser lida pelo leitor de tela. */}
            <div role="status" aria-label="Registro da ocorrência">
              {feito && <RegistroFeito {...feito} />}
            </div>
          </div>
        </CartaoZona>
      </form>

      <div className="min-w-0 flex-[1_1_17rem] space-y-4">
        <CartaoZona numero={4} titulo="O que acontece ao registrar" fundo={VISUAL_SEMAFORO.fundo}>
          <ul className="m-0 list-none space-y-2 p-0">
            {(
              [
                // O verde do desenho (#2aac55), e não o da correção C1: aqui não há número branco por cima. A bolinha é
                // enfeite (`aria-hidden`), e o "Na hora:" está escrito ao lado.
                ['#2aac55', 'Na hora:', 'a gestora de referência recebe o aviso.'],
                [
                  '#2aac55',
                  'Na hora:',
                  'o indicador de ocorrências do município é recalculado. Se ficar vermelho, o Semáforo muda imediatamente.',
                ],
                ['#e3a008', `Em ${parametros.meta_resposta_horas} h:`, 'se ninguém tratar, o sistema lembra a gestora.'],
              ] as const
            ).map(([cor, quando, texto]) => (
              <li key={texto} className="flex gap-2">
                {/* O círculo cheio de 12 px do desenho, na altura da 1ª linha. */}
                <span aria-hidden="true" className="mt-[5px] inline-block size-3 shrink-0 rounded-full" style={{ background: cor }} />
                <span>
                  <strong>{quando}</strong> {texto}
                </span>
              </li>
            ))}
          </ul>
        </CartaoZona>

        <CartaoZona numero={5} titulo="Minhas ocorrências">
          {ultimas.length === 0 ? (
            <p className="m-0">Você ainda não registrou nenhuma ocorrência.</p>
          ) : (
            <ul className="m-0 list-none space-y-2 p-0">
              {ultimas.map((o) => {
                const m = dados.municipios.find((x) => x.id === o.municipio);
                return (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span>
                      {m ? <NomeDoMunicipio municipio={m} /> : 'Município'} · {diaEMes(o.data)}
                    </span>
                    <SeloStatus ocorrencia={o} />
                  </li>
                );
              })}
            </ul>
          )}
        </CartaoZona>
      </div>

      {perfil.chave === 'relacionamento' && <InicioDos32Passos />}
    </div>
  );
}

/**
 * O aviso de quem vê na versão real, fora do painel do desenho (fica junto da moldura de apresentação). A Tela 8 e
 * "Minhas ocorrências" têm cada uma a sua linha na matriz.
 */
export function AvisoOcorrencia({ tela = 'ocorrencia' }: { tela?: Extract<ChaveTela, 'ocorrencia' | 'ocorrencias'> }): JSX.Element {
  return (
    <div className="mt-4 min-[1700px]:mt-0">
      <AvisoQuemVe tela={tela} />
    </div>
  );
}

/** G8 da Tela 8: "Como ler esta tela" e "Por que assim", com os textos da p9, e o aviso de quem vê. */
export function ComoLerOcorrencia(): JSX.Element {
  const { parametros } = useSemaforoDemo();
  // A zona 6 e o texto dela são só do Relacionamento e Comercial.
  const comInicio = usePerfil().perfil.chave === 'relacionamento';
  return (
    <div>
      <ComoLerEstaTela
        itens={[
          { titulo: 'De onde veio:', texto: 'município, data, canal e origem. O município é buscado pelo nome.' },
          {
            titulo: 'Que tipo é:',
            texto: 'duas opções grandes, com exemplos e o efeito no Semáforo, para a pessoa escolher com segurança.',
          },
          {
            titulo: 'O que foi relatado:',
            texto: 'descrição livre. O responsável é preenchido sozinho: a gestora de referência do município.',
          },
          { titulo: 'O que acontece depois:', texto: `mostra quem é avisado, o recálculo do indicador e o lembrete de ${parametros.meta_resposta_horas} h.` },
          { titulo: 'Minhas ocorrências:', texto: 'acompanhamento do que a pessoa já registrou.' },
          ...(comInicio
            ? [
                {
                  titulo: 'Início dos 32 passos:',
                  texto:
                    'registro das ações 1 e 2 de um novo município ou de uma nova venda. Ao concluir as boas-vindas, a ação 3 abre para o coordenador na Tela 7.0.',
                },
              ]
            : []),
        ]}
        porQue={`Quem registra não é da área pedagógica e não deve ter dúvida. Por isso o tipo vem com exemplos e consequência visível.${
          comInicio
            ? ' O início dos 32 passos fica aqui porque as ações 1 e 2 são do Relacionamento e do Comercial: a tela entrega o município ao coordenador com o prazo já correndo.'
            : ''
        }`}
      />
      <AvisoOcorrencia />
    </div>
  );
}

/** X-03 · Minhas ocorrências: a tabela da T2-08 (Data, Origem, Tipo, Descrição, Status, Resposta) só com as da pessoa. */
export function MinhasOcorrencias(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const { perfil } = usePerfil();
  // Pela data do contato, a coluna mostrada; no mesmo dia, a registrada por último primeiro (`minhas`).
  const lista = minhas(dados.ocorrencias, perfil.chave).sort((a, b) => b.data.localeCompare(a.data));
  const nomeDe = (o: Ocorrencia): string => {
    const m = dados.municipios.find((x) => x.id === o.municipio);
    return m ? nomeDoMunicipio(m) : 'Município';
  };
  // Largura fixa só nas colunas curtas; o Município e a Descrição dividem o resto (na T2-08, a Descrição é a mais larga).
  // Abaixo de 576 px, a Data vai para a linha expandida (o botão já diz a data), e o Município fica com o resto da linha.
  const colunas: ColunaResponsiva<Ocorrencia>[] = [
    { title: 'Data', key: 'data', width: 104, className: 'tabular-nums', responsive: VISIVEL_A_PARTIR.sm, render: (_v, o) => formatarDia(o.data) },
    // D5: só o Relacionamento chega aqui (navegacao.ts), e ele não abre a Ficha: o nome não é link.
    { title: 'Município', key: 'municipio', className: 'break-words', render: (_v, o) => nomeDe(o) },
    // A 1024 px, a Origem vai para a linha expandida e a Descrição, o conteúdo da ocorrência, fica (4.2; T2-08 do PR G).
    { title: 'Origem', key: 'origem', width: 128, className: 'break-words', responsive: VISIVEL_A_PARTIR.xl, render: (_v, o) => textoOrigem(o) },
    {
      title: 'Tipo',
      key: 'tipo',
      width: 124,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_v, o) => (
        <>
          <Selo tom={TIPOS[o.tipo].tom}>{ROTULO_TIPO[o.tipo]}</Selo>
          <TipoOriginal ocorrencia={o} />
        </>
      ),
    },
    { title: 'Descrição', key: 'descricao', className: 'break-words', responsive: VISIVEL_A_PARTIR.lg, render: (_v, o) => o.descricao ?? '—' },
    { title: 'Status', key: 'status', width: 120, render: (_v, o) => <SeloStatus ocorrencia={o} /> },
    {
      // T2-08: o tempo de resposta em horas.
      title: 'Resposta',
      key: 'resposta',
      width: 96,
      className: 'break-words',
      responsive: VISIVEL_A_PARTIR.lg,
      render: (_v, o) => (o.respondida_em === null ? '—' : textoHoras(horasEntre(o.registrada_em, o.respondida_em))),
    },
  ];
  return (
    // X-03: a tela sem desenho fica marcada no "Para validar", como as outras telas sem desenho.
    <CartaoZona titulo={`Registradas por você · ${lista.length}`}>
      <ResponsiveTable<Ocorrencia>
        rowKey="id"
        columns={colunas}
        dataSource={lista}
        pagination={false}
        // Dois contatos do mesmo município no mesmo dia: o registro desempata o nome do botão de expandir.
        nomeDaLinha={(o) => `${nomeDe(o)}, ${formatarDia(o.data)}, registrada em ${textoDataHora(lancadaEm(o))}`}
        locale={{ emptyText: 'Você ainda não registrou nenhuma ocorrência.' }}
      />
    </CartaoZona>
  );
}

/** A revisão feita na Ficha: a ocorrência e os dois tipos. */
export interface Revisao {
  id: number;
  de: TipoOcorrencia;
  para: TipoOcorrencia;
}

/** T8-08: a ação de linha da aba de ocorrências da Ficha, só para a gestora de referência (V2 p4). */
export function ReverTipo({ ocorrencia, aoRever }: { ocorrencia: Ocorrencia; aoRever: (revisao: Revisao) => void }): JSX.Element {
  const { reverTipo } = useSemaforoDemo();
  const para: TipoOcorrencia = ocorrencia.tipo === 'leve' ? 'reclamacao' : 'leve';
  return (
    <BotaoSecundario
      // O nome começa pelo texto visível (WCAG 2.5.3) e diz de qual ocorrência é: o botão se repete a cada linha.
      aria-label={`Rever para ${ROTULO_TIPO[para]} a ocorrência de ${textoDataHora(ocorrencia.registrada_em)}`}
      style={BOTAO_QUE_QUEBRA}
      onClick={() => {
        if (!reverTipo(ocorrencia.id, para).ok) return;
        flushSync(() => aoRever({ id: ocorrencia.id, de: ocorrencia.tipo, para }));
        trazerParaATela('Revisão do tipo');
      }}
    >
      Rever para {ROTULO_TIPO[para]}
    </BotaoSecundario>
  );
}

/**
 * "era reclamação · revista pela gestora em 07/12": o tipo original, quando a gestora reviu o tipo, com quem reviu e
 * quando (V2 p5: "tipo revisado por"). Só a gestora de referência revê: "gestora" basta, e a célula fica curta.
 */
export function TipoOriginal({ ocorrencia }: { ocorrencia: Ocorrencia }): JSX.Element | null {
  const { tipo_original: original, tipo_revisto_em: em } = ocorrencia;
  if (!original || original === ocorrencia.tipo) return null;
  return (
    <span className="block text-sm">
      era {ROTULO_TIPO[original]}
      {em && ` · revista pela gestora em ${diaEMes(em)}`}
    </span>
  );
}

/** A cor em vigor: o texto único do provisório (pergunta 17) ou a pílula com nome e ícone (L1). */
function corEmVigor(s: SituacaoMunicipio): ReactNode {
  return s.aguardando_comite && s.decisao_vigente ? textoProvisorio(s.decisao_vigente.publicada_em) : <PilulaCor cor={s.cor_vigente} />;
}

/** O próximo passo de cada status (V2 p8) e o texto do botão; a encerrada não anda mais. */
const PROXIMO: Readonly<Record<StatusOcorrencia, readonly [StatusOcorrencia, string] | null>> = {
  aberta: ['encaminhada', 'Encaminhar'],
  encaminhada: ['respondida', 'Marcar respondida'],
  respondida: ['encerrada', 'Encerrar'],
  encerrada: null,
};

/**
 * A gestora de referência avança o status na linha da ocorrência, na Ficha (V2 p4: Ocorrências, C, E e V; V2 p8). O
 * encaminhamento e a resposta levam o dia de hoje e a hora de agora, como o registro. `aoMudar` recebe o aviso do que
 * mudou (ou do erro), para a Ficha anunciar (WCAG 4.1.3).
 */
export function AvancarStatus({ ocorrencia, aoMudar }: { ocorrencia: Ocorrencia; aoMudar: (aviso: string) => void }): JSX.Element {
  const { dados, mudarStatus } = useSemaforoDemo();
  const selo = useRef<HTMLSpanElement>(null);
  const proximo = PROXIMO[statusDaOcorrencia(ocorrencia)];
  return (
    <span className="flex flex-wrap items-center gap-2">
      {/* Encerrada, o botão some: o foco vai para o selo, e não para o começo da página (WCAG 2.4.3). */}
      <span ref={selo} tabIndex={-1}>
        <SeloStatus ocorrencia={ocorrencia} />
      </span>
      {proximo && (
        <BotaoSecundario
          aria-label={`${proximo[1]} a ocorrência de ${textoDataHora(ocorrencia.registrada_em)}`}
          style={BOTAO_QUE_QUEBRA}
          onClick={() => {
            const [status] = proximo;
            const r = flushSync(() => mudarStatus(ocorrencia.id, status, `${dados.data_referencia}T${horaAgora()}`));
            aoMudar(r.ok ? `Ocorrência de ${textoDataHora(ocorrencia.registrada_em)}: ${status}.` : r.erros.join(' '));
            if (r.ok && status === 'encerrada') selo.current?.focus();
            else trazerParaATela('Status da ocorrência');
          }}
        >
          {proximo[1]}
        </BotaoSecundario>
      )}
    </span>
  );
}

/** O retorno da revisão, lido do estado depois dela: a sugerida recalculada e a cor em vigor, que fica com o Comitê. */
export function AvisoDaRevisao({ revisao }: { revisao: Revisao | null }): JSX.Element {
  const { dados, situacoes } = useSemaforoDemo();
  const o = revisao ? dados.ocorrencias.find((x) => x.id === revisao.id) : undefined;
  const s = o ? situacoes.find((x) => x.municipio === o.municipio) : undefined;
  const sugerida = s?.ciclos.at(-1)?.resultado.cor;
  return (
    <div role="status" aria-label="Revisão do tipo">
      {revisao && o && s && sugerida && (
        <div className="mt-3 rounded-[10px] border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.caixaBorda, background: VISUAL_SEMAFORO.caixa }}>
          <p className="m-0 font-semibold">
            Tipo revisto: a ocorrência de {textoDataHora(o.registrada_em)} era {ROTULO_TIPO[revisao.de]} e agora é {ROTULO_TIPO[revisao.para]}. O
            tipo original fica guardado.
          </p>
          <p className="m-0 mt-1">
            Cor sugerida, recalculada: <PilulaCor cor={sugerida} />
          </p>
          <p className="m-0 mt-1">
            Cor em vigor: {corEmVigor(s)}.
            {revisao.para === 'leve' &&
              (s.cor_vigente === 'vermelho' ? ' O vermelho não cai sozinho: a SPE seria avisada e o Comitê decide.' : ' A SPE seria avisada e o Comitê decide.')}{' '}
            No protótipo, nada é enviado.
          </p>
        </div>
      )}
    </div>
  );
}
