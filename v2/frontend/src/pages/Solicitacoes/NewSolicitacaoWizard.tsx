/**
 * Nova Solicitação — página única, com vários eventos (decisões do dono, 28/10/2026).
 *
 * Cada evento é um cartão (`CartaoEvento`) com os campos lado a lado. A página começa com 1 evento;
 * "+ Adicionar outro evento" acrescenta um em branco e cada evento extra tem "Remover". Nada é comum
 * entre os cartões. Dentro de um cartão, "+ horário" (decisão do dono, 03/11/2026) acrescenta um
 * horário: cada horário vira um evento do lote, com o que é do cartão repetido. O limite de 10 conta
 * eventos, isto é, horários. Um só botão no fim ("Criar solicitação" com 1 evento, "Criar N
 * eventos" com mais): o clique confere todos, na ordem; com campo faltando, nada é enviado, o
 * resumo do topo diz o que falta e o foco vai ao primeiro campo com problema. O envio é sempre o
 * lote (`createSolicitacoesEmLote`, tudo ou nada): no 400 `lote_invalido` cada item volta ao
 * cartão e ao horário que estavam naquela posição, e o choque entre os eventos quem confere é o servidor.
 */

import { useState, useCallback, useEffect, useMemo, useRef, JSX } from 'react';
import { flushSync } from 'react-dom';
import { useBlocker, useNavigate, type BlockerFunction } from 'react-router';
// antd - direct imports for tree-shaking (Issue #424)
import Button from 'antd/es/button';
import Card from 'antd/es/card';
import Alert from 'antd/es/alert';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import Modal from 'antd/es/modal';
import message from 'antd/es/message';
import theme from 'antd/es/theme';
import Typography from 'antd/es/typography';
// icons - direct imports for tree-shaking (Issue #425)
import ArrowLeftOutlined from '@ant-design/icons/ArrowLeftOutlined';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';

import { createSolicitacoesEmLote, type ErroDoEventoNoLote } from '../../api/solicitacoes';
import { optionalText } from './optionalText';
import { getGerencias, getMe } from '../../api/availability';
import { lookupTiposEvento, type LookupItem } from '../../api/lookup';
import { useAcesso } from '../../contexts/AcessoContext';
import logger from '../../utils/logger';
import { tipoExigeProjeto } from '../../utils/semProjeto';
import { lerAvisoDoLogin, storageKeys } from '../../utils/storage';
import type { ID, SolicitacaoPayload } from '../../types';
import CartaoEvento, { type CartaoEventoHandle } from './CartaoEvento';
import {
  acompanhaDoEvento,
  coordenadoresExtrasDo,
  ehSemProjetoDoCartao,
  estaEmBranco,
  eventoDoHorario,
  FORM_INICIAL,
  horarioEmBranco,
  MAX_EVENTOS,
  MSG_SEM_GERENCIA_ATIVA,
  MSG_SEM_SETOR,
  MSG_SETOR_CARREGANDO,
  MSG_SETOR_NAO_CARREGOU,
  ORDEM_DO_CARTAO,
  participantesDo,
  perguntaAvaliarDo,
  separarErrosDoServidor,
  setorDoEvento,
  TEXTO_DO_LIMITE,
  type EventoDeUmHorario,
  type FormDataType,
  type Horario,
  type QuemCria,
  type SetoresDoEvento,
} from './evento';

dayjs.extend(utc);

const { Title } = Typography;

/** Entrada achatada p/ montar o payload de criação de solicitação (validada em handleSubmit). */
export interface SolicitacaoWizardPayloadInput {
  municipioId: ID;
  projetoId: ID;
  /** O outro projeto do combo (#2036); vazio no evento de um projeto. */
  projeto2Id?: ID | null;
  tipoEventoId: ID;
  inicio: string;
  fim: string;
  encontro: string;
  segmento: string;
  observacoes: string;
  isOnline: boolean;
  formadorIds: ID[];
  /** #1666: FK do coordenador RESPONSÁVEL. null → backend usa quem cria, se for coordenador. */
  coordenadorResponsavelId: ID | null;
  /** Os coordenadores além do responsável, na ordem de escolha (decisão do dono, 03/11/2026). */
  coordenadorExtraIds: ID[];
  /** "O coordenador responsável vai acompanhar o evento?" */
  coordenadorAcompanha: boolean;
  /** "Você pretende avaliar o formador nesse evento?" — null quando a pergunta não foi feita. */
  avaliar: { pretende: boolean; formadorAvaliadoId: ID | null } | null;
}

/**
 * Monta o payload de criação de solicitação (co-locado + exportado p/ teste, como buildCompraPayload).
 * Em extra_participants: os formadores e os coordenadores além do responsável (03/11/2026).
 */
export function buildSolicitacaoPayload(input: SolicitacaoWizardPayloadInput): Record<string, unknown> {
  return {
    municipio: input.municipioId,
    projeto: input.projetoId,
    ...(input.projeto2Id ? { projeto_2: input.projeto2Id } : {}),
    tipo_evento: input.tipoEventoId,
    inicio: dayjs(input.inicio).utc().format(),
    fim: dayjs(input.fim).utc().format(),
    encontro: input.encontro || null,
    segmento: input.segmento || null,
    observacoes: optionalText(input.observacoes),
    is_online: input.isOnline,
    // #1666: FK do coordenador RESPONSÁVEL. Antes ausente → backend usava o criador.
    coordenador: input.coordenadorResponsavelId,
    coordenador_acompanha: input.coordenadorAcompanha,
    ...(input.avaliar
      ? {
          pretende_avaliar_formador: input.avaliar.pretende,
          formador_avaliado: input.avaliar.pretende ? input.avaliar.formadorAvaliadoId : null,
        }
      : {}),
    extra_participants: {
      formador_ids: input.formadorIds,
      coord_acompanha_ids: input.coordenadorExtraIds,
    },
  };
}

/** Entrada achatada p/ o payload do evento de tipo que não exige projeto (visita comercial e outros). */
export interface SolicitacaoSemProjetoPayloadInput {
  municipioId: ID;
  /** O setor a que o evento pertence (o servidor confere se é um dos da pessoa). */
  gerenciaId: ID;
  tipoEventoId: ID;
  inicio: string;
  fim: string;
  segmento: string;
  observacoes: string;
  isOnline: boolean;
}

/**
 * Payload do evento sem projeto (17/12/2026): o setor no lugar do projeto e nenhum campo de pessoas. Só quem cria
 * participa (o servidor o põe como responsável) e o Nº da formação não existe.
 */
export function buildSolicitacaoSemProjetoPayload(input: SolicitacaoSemProjetoPayloadInput): Record<string, unknown> {
  return {
    municipio: input.municipioId,
    gerencia: input.gerenciaId,
    tipo_evento: input.tipoEventoId,
    inicio: dayjs(input.inicio).utc().format(),
    fim: dayjs(input.fim).utc().format(),
    segmento: input.segmento || null,
    observacoes: optionalText(input.observacoes),
    is_online: input.isOnline,
  };
}

/**
 * Sem resposta (rede, ou 5xx do proxy): o lote pode ter sido criado e reenviar criaria de novo. Fica no
 * resumo do topo (não num toast que some) até o próximo clique ou a próxima mudança, e o próximo envio
 * pergunta antes de mandar (`confirmarReenvio`) até alguma resposta chegar.
 */
function semResposta(quantos: number): string {
  const oQue = quantos === 1 ? 'a solicitação foi criada' : `os ${quantos} eventos foram criados`;
  return `Não houve resposta, e não dá para saber se ${oQue}. Confira em Meus Eventos antes de enviar de novo.`;
}

/** Um evento da página: `chave` é estável (ids e React key); o número visível é a posição + 1. */
interface EventoDaPagina {
  chave: number;
  dados: FormDataType;
}

/**
 * Um item do lote: um horário de um cartão, com o que é do cartão. `chave` é a do horário (única na
 * página); `evento` é a chave do cartão.
 */
interface ItemDoLote {
  chave: number;
  evento: number;
  dados: EventoDeUmHorario;
}

/** Os itens do lote, na ordem da tela: cada horário de cada cartão. */
function itensDe(eventos: EventoDaPagina[]): ItemDoLote[] {
  return eventos.flatMap((e) =>
    e.dados.horarios.map((h) => ({ chave: h.chave, evento: e.chave, dados: eventoDoHorario(e.dados, h) })),
  );
}

/** Uma linha do resumo do topo: um problema de um evento (de um horário dele, ou do evento todo: null). */
interface LinhaDoResumo {
  chave: number;
  horario: number | null;
  texto: string;
}

/** Tira do resumo as linhas de "setor carregando / não carregado"; sem linha nenhuma, o resumo sai. */
function semEsperaDoSetor(atual: Resumo | null): Resumo | null {
  if (!atual) return atual;
  const linhas = atual.linhas.filter((l) => l.texto !== MSG_SETOR_CARREGANDO && l.texto !== MSG_SETOR_NAO_CARREGOU);
  if (linhas.length === atual.linhas.length) return atual;
  return linhas.length > 0 ? { ...atual, linhas } : null;
}

/** O resumo do clique em "Criar" com problema (da conferência da tela ou do servidor). */
interface Resumo {
  titulo: string;
  linhas: LinhaDoResumo[];
}

/**
 * O que o servidor recusou no envio, por chave do horário (cada horário é um item do lote), a agenda
 * de que cada recusa depende e os enviados.
 */
interface ErrosDoLote {
  agendas: Record<number, string>;
  enviados: number[];
  porChave: Record<number, ErroDoEventoNoLote>;
  /** O nome, na tela do envio, de cada posição do lote ("evento 2" ou "evento 1, horário 2,"). */
  rotulos: string[];
}

/**
 * O que pesa no choque de agenda, dos eventos (horários) enviados: horário, município, quem participa e,
 * desde o choque que só avisa (07/12/2026), os projetos e o online.
 * O que o servidor recusou só vale enquanto isso for o do envio (o choque pode ser com outro evento
 * enviado); um evento que não estava no envio não pesa, e um enviado que sai conta como mudança.
 */
function agendaDe(itens: ItemDoLote[], enviados: number[], me: QuemCria | null, soSemProjeto: boolean): string {
  return itens
    .filter((e) => enviados.includes(e.chave))
    .map(({ chave, dados }) =>
      [
        chave,
        dados.inicio,
        dados.fim,
        dados.municipio?.id,
        dados.projeto?.id,
        dados.projeto_2?.id,
        dados.is_online,
        participantesDo(dados, me, soSemProjeto).map((p) => p.id).sort((a, b) => Number(a) - Number(b)).join(','),
      ].join('|'),
    )
    .join(';');
}

/**
 * Os eventos de que o choque depende, por chave. O servidor cita "o evento N desta lista" (N = posição no
 * envio) em cada conflito com um irmão do lote (X e D): o choque depende dele e dos citados. Choque com o
 * banco depende só dele. Sem o detalhe por pessoa, ou "desta lista" sem o número, depende de todos os
 * enviados (a recusa sai com qualquer mudança).
 */
function eventosDoChoque(item: ErroDoEventoNoLote, chave: number, enviados: number[]): number[] {
  const detalhes =
    item.alertas?.map((a) => a.detail) ?? item.blocked_participants?.flatMap((p) => p.conflicts.map((c) => c.detail));
  if (!detalhes) return enviados;
  const citados = detalhes.flatMap((d) => [...d.matchAll(/evento (\d+) desta lista/g)].map((m) => enviados[Number(m[1]) - 1]));
  const semNumero = detalhes.some((d) => d.includes('desta lista') && !/evento \d+ desta lista/.test(d));
  if (semNumero || citados.some((c) => c === undefined)) return enviados;
  if (citados.length === 0 && item.detail.includes('desta lista')) return enviados;
  return [chave, ...(citados as number[])];
}

/** A agenda de que a recusa do evento depende: a dele e a dos eventos da lista com que ele choca. */
function agendaDoErro(
  item: ErroDoEventoNoLote,
  chave: number,
  itens: ItemDoLote[],
  enviados: number[],
  me: QuemCria | null,
  soSemProjeto: boolean,
): string {
  return agendaDe(itens, eventosDoChoque(item, chave, enviados), me, soSemProjeto);
}

/** Mudar outra coisa tira o que o servidor recusou, menos o conflito e o choque a confirmar, que continuam valendo. */
function soConflitos(erros: ErrosDoLote | null): ErrosDoLote | null {
  if (!erros) return null;
  const porChave = Object.fromEntries(
    Object.entries(erros.porChave).filter(([, item]) =>
      ['availability_conflict', 'alertas_a_confirmar'].includes(item.code),
    ),
  ) as Record<number, ErroDoEventoNoLote>;
  return Object.keys(porChave).length > 0 ? { ...erros, porChave } : null;
}

/**
 * O payload de um evento (um horário com o que é do cartão) conferido; null se faltar o que a
 * conferência já exige (só estreita o tipo).
 */
function payloadDo(dados: EventoDeUmHorario, setores: SetoresDoEvento, soSemProjeto: boolean): SolicitacaoPayload | null {
  if (ehSemProjetoDoCartao(dados, soSemProjeto)) {
    const setor = setorDoEvento(dados, setores.lista);
    if (!dados.tipoEvento || !dados.municipio || !dados.inicio || !dados.fim || setor === null) return null;
    return buildSolicitacaoSemProjetoPayload({
      municipioId: dados.municipio.id,
      gerenciaId: setor,
      tipoEventoId: dados.tipoEvento.id,
      inicio: dados.inicio,
      fim: dados.fim,
      segmento: dados.segmento,
      observacoes: dados.observacoes,
      isOnline: !!dados.is_online,
    });
  }
  // Onde o formador é opcional e não há nenhum, a resposta é Sim sozinha (decisão de 21/12/2026).
  const acompanha = acompanhaDoEvento(dados);
  if (
    !dados.projeto || !dados.tipoEvento || !dados.municipio || !dados.inicio || !dados.fim ||
    acompanha === null
  ) {
    return null;
  }
  return buildSolicitacaoPayload({
    municipioId: dados.municipio.id,
    projetoId: dados.projeto.id,
    projeto2Id: dados.projeto_2?.id ?? null,
    tipoEventoId: dados.tipoEvento.id,
    inicio: dados.inicio,
    fim: dados.fim,
    encontro: dados.encontro,
    segmento: dados.segmento,
    observacoes: dados.observacoes,
    // PR19: modalidade online/presencial
    isOnline: !!dados.is_online,
    formadorIds: dados.formadores.map((f) => f.id),
    // #1666: FK do coordenador responsável, o 1º da caixa (null → quem cria, se coordenador).
    coordenadorResponsavelId: dados.coordenadores[0]?.id ?? null,
    coordenadorExtraIds: coordenadoresExtrasDo(dados).map((c) => c.id),
    coordenadorAcompanha: acompanha,
    avaliar: perguntaAvaliarDo(dados)
      ? { pretende: dados.pretendeAvaliar === true, formadorAvaliadoId: dados.formadorAvaliado }
      : null,
  });
}

/** "2 eventos criados (1 vai para aprovação)"; no singular com 1. */
function mensagemDeSucesso(status: string[]): string {
  const criados = status.length === 1 ? '1 evento criado' : `${status.length} eventos criados`;
  const pendentes = status.filter((s) => s === 'pendente').length;
  if (pendentes === 0) return criados;
  return `${criados} (${pendentes} ${pendentes === 1 ? 'vai' : 'vão'} para aprovação)`;
}

/**
 * O servidor cita "o evento N desta lista" pela posição no lote, que conta horários; a tela numera por
 * cartão. Reescreve só o texto mostrado ("o evento 1, horário 2, desta lista"); `eventosDoChoque` usa o
 * original. `rotulos[i]` é o nome, na tela, do item i do envio.
 */
function comNumerosDaTela(texto: string, rotulos: string[]): string {
  return texto.replace(/\b(o|do) evento (\d+) desta lista/g, (trecho, artigo: string, numero: string) => {
    const rotulo = rotulos[Number(numero) - 1];
    return rotulo ? `${artigo} ${rotulo} desta lista` : trecho;
  });
}

/** A cópia do item recusado que a tela mostra, com os números da tela. */
function paraExibir(item: ErroDoEventoNoLote, rotulos: string[]): ErroDoEventoNoLote {
  return {
    ...item,
    detail: comNumerosDaTela(item.detail, rotulos),
    ...(item.alertas ? { alertas: item.alertas.map((a) => ({ ...a, detail: comNumerosDaTela(a.detail, rotulos) })) } : {}),
    ...(item.blocked_participants
      ? {
          blocked_participants: item.blocked_participants.map((p) => ({
            ...p,
            conflicts: p.conflicts.map((c) => ({ ...c, detail: comNumerosDaTela(c.detail, rotulos) })),
          })),
        }
      : {}),
  };
}

/** Campos do Form do cartão (os que valem para todos os horários dele). */
const ehCampoDoCartao = (campo: string): boolean => campo !== 'horarios' && ORDEM_DO_CARTAO.includes(campo);

/**
 * As linhas do resumo para um evento recusado pelo servidor: uma por mensagem. O que é de um campo do
 * cartão (município, projeto…) fica à parte: vale para o evento inteiro, não para um horário.
 */
function textosDoErro(item: ErroDoEventoNoLote): { doCartao: string[]; doHorario: string[] } {
  if (item.code === 'availability_conflict' || item.code === 'alertas_a_confirmar') {
    return { doCartao: [], doHorario: [item.detail] };
  }
  const separados = separarErrosDoServidor(item.errors ?? {}, ehCampoDoCartao);
  const doCartao = [...new Set(Object.values(separados.campos).flat())];
  const doHorario = [...new Set([...separados.horario, ...separados.topo])].filter((t) => !doCartao.includes(t));
  return doCartao.length + doHorario.length > 0 ? { doCartao, doHorario } : { doCartao: [], doHorario: [item.detail] };
}

export default function NewSolicitacaoWizard(): JSX.Element {
  const navigate = useNavigate();
  const { token } = theme.useToken();

  const [loading, setLoading] = useState<boolean>(false);
  // Regra da compra: quem tem create_solicitation_without_purchase (o superusuário e, desde o PR 10, o DAT)
  // escolhe projeto e município sem compra. A mesma capacidade que o backend aceita.
  const { caps, ehSuperusuario } = useAcesso();
  const dispensaCompra = caps.canCreateSolicitationWithoutPurchase;
  const { canCreateSolicitation: podeComProjeto, canCreateSolicitationWithoutProject: podeSemProjeto } = caps;
  // Quem só pode criar evento sem projeto vê só os tipos sem projeto: o cartão já abre assim, antes de escolher o tipo.
  const soSemProjeto = podeSemProjeto && !podeComProjeto;
  // Quem cria: é o responsável quando nenhum outro é escolhido (decisão do dono, 05/10/2026) se o
  // backend aceita o vazio para o projeto escolhido (`responsavel_padrao` do lookup de projetos: papel
  // COORDENADOR na gerência do projeto, PR 9). Só entra na checagem de agenda se acompanhar.
  const [me, setMe] = useState<QuemCria | null>(null);
  // Evento de tipo sem projeto (17/12/2026): os setores onde a pessoa pode criá-lo (os vínculos dela no /me; o
  // superusuário escolhe qualquer gerência ativa). Enquanto carregam ou se falharem, o cartão diz isso: "sem setor"
  // só vale com a lista pronta e vazia.
  const [carga, setCarga] = useState<Pick<SetoresDoEvento, 'estado' | 'lista' | 'erro'>>({
    estado: 'carregando',
    lista: [],
    erro: '',
  });
  // Só os tipos que a pessoa pode criar: o que exige projeto pede `create_solicitation`; o que não exige, a
  // capacidade de evento sem projeto. O servidor confere de novo.
  const lookupTipos = useCallback(
    async (q: string): Promise<LookupItem[]> =>
      (await lookupTiposEvento(q)).filter((t) => (tipoExigeProjeto(t) ? podeComProjeto : podeSemProjeto)),
    [podeComProjeto, podeSemProjeto],
  );

  // Os eventos da página: começa com 1 (com o horário de chave 1). As chaves dos eventos e as dos
  // horários nunca se repetem (nem depois de remover).
  const [eventos, setEventos] = useState<EventoDaPagina[]>([{ chave: 1, dados: FORM_INICIAL }]);
  const proximaChave = useRef(2);
  const proximaChaveDoHorario = useRef(2);
  const cartoes = useRef(new Map<number, CartaoEventoHandle>());
  // O que vai no lote: cada horário de cada cartão. O limite conta estes.
  const itens = useMemo(() => itensDe(eventos), [eventos]);
  // O que trava o "Criar", por horário: o id do alerta que diz o motivo.
  const [travas, setTravas] = useState<Record<number, string>>({});
  // Resumo do clique em "Criar" com problema e o anúncio de adicionar/remover: a região viva que interrompe (alerta).
  // O aviso de que a tela trocou campos ao escolher o tipo vai na outra, educada, que não interrompe a leitura.
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [anuncio, setAnuncio] = useState<{ texto: string; vez: number } | null>(null);
  const [avisoDoTipo, setAvisoDoTipo] = useState<{ texto: string; vez: number } | null>(null);
  // O que o servidor recusou no último envio. O conflito de agenda vale enquanto a agenda dos eventos
  // enviados for a do envio (o choque pode ser com outro evento); o resto sai com qualquer mudança.
  const [errosDoLote, setErrosDoLote] = useState<ErrosDoLote | null>(null);
  // Com o lote em voo, os eventos ficam inertes: o que mudasse agora não iria no envio que já saiu.
  const [emVoo, setEmVoo] = useState(false);
  // O que recebe o foco depois de um cartão ou horário entrar ou sair da tela: o título do cartão (ou
  // o subtítulo do horário) ou, com `data`, o campo Data do horário.
  const focarDepois = useRef<{ evento: number; horario?: number | undefined; data?: boolean } | null>(null);
  // O último envio ficou sem resposta: o lote pode ter sido gravado; o próximo envio pergunta antes.
  const talvezCriado = useRef(false);
  const perguntaDeReenvio = useRef<ReturnType<typeof Modal.confirm> | null>(null);

  // Sair da página descarta o que foi preenchido: com algo preenchido, pergunta antes,
  // começando no Cancelar (ação destrutiva, ux-principios). Toda saída para outra página passa
  // pelo `useBlocker` do data router (App.tsx): o botão do topo, o Voltar do navegador e o do
  // Android, o menu lateral e os outros links.
  // Um evento extra em branco não conta. Com o lote em voo, sair não descarta nada: o aviso diz isso.
  const preenchido = eventos.some((e) => !estaEmBranco(e.dados));
  // Depois do envio com sucesso, sai sem perguntar: o que foi preenchido virou a solicitação.
  const saidaLiberada = useRef(false);
  const deveSegurar = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      (preenchido || emVoo) && !saidaLiberada.current && currentLocation.pathname !== nextLocation.pathname,
    [preenchido, emVoo],
  );
  const bloqueio = useBlocker(deveSegurar);
  // O bloqueio da hora: outro Voltar com o aviso aberto bloqueia de novo, e "Sair" segue o último.
  const bloqueioAtual = useRef(bloqueio);
  // O aviso aberto: o `Modal.confirm` não é ligado ao componente, então ele é fechado à mão
  // quando a página sai da tela (não fica aberto sobre outra).
  const aviso = useRef<ReturnType<typeof Modal.confirm> | null>(null);
  useEffect(() => {
    bloqueioAtual.current = bloqueio;
    if (bloqueio.state !== 'blocked' || aviso.current) return;
    if (emVoo) {
      // O envio já saiu e não tem como cancelar: a página espera a resposta (ela fecha este aviso).
      aviso.current = Modal.info({
        title: 'Os eventos estão sendo criados',
        content: 'Sair agora não cancela o envio. Espere a resposta para saber se foram criados.',
        okText: 'Esperar a resposta',
        onOk: () => {
          aviso.current = null;
          if (bloqueioAtual.current.state === 'blocked') bloqueioAtual.current.reset();
        },
      });
      return;
    }
    aviso.current = Modal.confirm({
      title: 'Sair sem criar a solicitação?',
      content: 'O que você preencheu será perdido.',
      okText: 'Sair e descartar',
      okType: 'danger',
      cancelText: 'Continuar preenchendo',
      autoFocusButton: 'cancel',
      onOk: () => {
        aviso.current = null;
        if (bloqueioAtual.current.state === 'blocked') bloqueioAtual.current.proceed();
      },
      onCancel: () => {
        aviso.current = null;
        if (bloqueioAtual.current.state === 'blocked') bloqueioAtual.current.reset();
      },
    });
  }, [bloqueio, emVoo]);
  useEffect(
    () => () => {
      aviso.current?.destroy();
      perguntaDeReenvio.current?.destroy();
    },
    [],
  );
  // A resposta chegou: fecha o aviso de "sendo criados" e desfaz a saída segurada.
  const encerrarVoo = (): void => {
    aviso.current?.destroy();
    aviso.current = null;
    if (bloqueioAtual.current.state === 'blocked') bloqueioAtual.current.reset();
  };
  const sairDoAssistente = (): void => {
    void navigate('/solicitacoes/meus-eventos');
  };

  // Recarregar ou fechar a aba não passa pelo roteador: com algo preenchido, o aviso do próprio
  // navegador (`beforeunload`).
  useEffect(() => {
    if (!preenchido) return undefined;
    const aoDescarregar = (e: BeforeUnloadEvent): void => {
      // O reload do próprio app leva ao login e não é segurado: a sessão encerrada guarda o
      // motivo para o login; o "Sair" apaga o horário comum às abas (App.tsx). Com Cancelar, a
      // aba ficaria na página sem sessão e o app não a levaria mais ao login.
      if (lerAvisoDoLogin() !== null) return;
      try {
        if (localStorage.getItem(storageKeys.sessaoUltimaResposta) === null) return;
      } catch {
        // storage bloqueado: sem como saber, segue perguntando
      }
      e.preventDefault();
    };
    window.addEventListener('beforeunload', aoDescarregar);
    return () => window.removeEventListener('beforeunload', aoDescarregar);
  }, [preenchido]);

  // O /me (quem cria e os vínculos dela) e, para o superusuário, as gerências ativas. Devolve se carregou: a falha
  // fica na tela (com "Tentar de novo") até a resposta.
  const montada = useRef(true);
  const carregarSetores = useCallback(async (): Promise<boolean> => {
    try {
      const usuario = await getMe();
      if (!montada.current) return false;
      setMe({ id: usuario.id, nome: usuario.name || 'Você' });
      const setores = ehSuperusuario ? await getGerencias({ ativo: true }) : (usuario.lotacoes ?? []);
      if (!montada.current) return false;
      // Setor sem rótulo aparece pelo número, nunca em branco.
      setCarga({ estado: 'pronto', lista: setores.map(({ id, rotulo }) => ({ id, rotulo: rotulo || `#${id}` })), erro: '' });
      // O resumo do último "Criar" não continua a pedir os setores que acabaram de chegar.
      setResumo(semEsperaDoSetor);
      return true;
    } catch (error) {
      logger.warn('Falha ao carregar perfil e setores do usuário na Nova Solicitação:', error);
      if (montada.current) {
        setCarga({ estado: 'erro', lista: [], erro: (error as Error)?.message || 'Tente de novo em instantes.' });
      }
      return false;
    }
  }, [ehSuperusuario]);
  useEffect(() => {
    montada.current = true;
    void carregarSetores();
    return () => {
      montada.current = false;
    };
  }, [carregarSetores]);
  const setoresDoEvento: SetoresDoEvento = {
    ...carga,
    semSetor: ehSuperusuario ? MSG_SEM_GERENCIA_ATIVA : MSG_SEM_SETOR,
    recarregar: carregarSetores,
  };

  // Mexer em qualquer evento tira o resumo do último clique e o que o servidor recusou, menos o
  // conflito de agenda (ele sai quando a agenda muda); os erros de cada campo da conferência da tela
  // continuam junto do campo.
  const mudarEvento = useCallback((chave: number, parcial: Partial<FormDataType>): void => {
    setResumo(null);
    setErrosDoLote(soConflitos);
    setEventos((atuais) => atuais.map((e) => (e.chave === chave ? { ...e, dados: { ...e.dados, ...parcial } } : e)));
  }, []);
  const mudarHorario = useCallback((chave: number, chaveDoHorario: number, parcial: Partial<Horario>): void => {
    setResumo(null);
    setErrosDoLote(soConflitos);
    setEventos((atuais) =>
      atuais.map((e) =>
        e.chave === chave
          ? {
              ...e,
              dados: {
                ...e.dados,
                horarios: e.dados.horarios.map((h) => (h.chave === chaveDoHorario ? { ...h, ...parcial } : h)),
              },
            }
          : e,
      ),
    );
  }, []);

  const anunciar = (texto: string): void => setAnuncio((atual) => ({ texto, vez: (atual?.vez ?? 0) + 1 }));
  const avisar = (texto: string): void => setAvisoDoTipo((atual) => ({ texto, vez: (atual?.vez ?? 0) + 1 }));

  // O foco vai ao título do cartão (ou do horário), ou à Data do horário, depois de a lista mudar na tela.
  useEffect(() => {
    const alvo = focarDepois.current;
    if (alvo === null) return;
    const cartao = cartoes.current.get(alvo.evento);
    if (alvo.data && alvo.horario !== undefined) cartao?.focarData(alvo.horario);
    else cartao?.focarTitulo(alvo.horario);
    focarDepois.current = null;
  }, [eventos]);

  const adicionarEvento = (): void => {
    if (itens.length >= MAX_EVENTOS) return;
    const chave = proximaChave.current;
    proximaChave.current += 1;
    const chaveDoHorario = proximaChaveDoHorario.current;
    proximaChaveDoHorario.current += 1;
    setResumo(null);
    setErrosDoLote(soConflitos);
    setEventos([...eventos, { chave, dados: { ...FORM_INICIAL, horarios: [horarioEmBranco(chaveDoHorario)] } }]);
    focarDepois.current = { evento: chave };
    anunciar(`Evento ${eventos.length + 1} adicionado`);
  };

  const removerEvento = (chave: number): void => {
    const posicao = eventos.findIndex((e) => e.chave === chave);
    if (posicao <= 0) return;
    setResumo(null);
    setErrosDoLote(soConflitos);
    setEventos(eventos.filter((e) => e.chave !== chave));
    const anterior = eventos[posicao - 1];
    focarDepois.current = anterior ? { evento: anterior.chave } : null;
    anunciar(`Evento ${posicao + 1} removido`);
  };

  // "+ horário": um horário em branco no fim do cartão, com o foco na Data dele.
  const adicionarHorario = (chave: number): void => {
    const posicao = eventos.findIndex((e) => e.chave === chave);
    const evento = eventos[posicao];
    if (!evento || itens.length >= MAX_EVENTOS) return;
    const chaveDoHorario = proximaChaveDoHorario.current;
    proximaChaveDoHorario.current += 1;
    setResumo(null);
    setErrosDoLote(soConflitos);
    setEventos(
      eventos.map((e) =>
        e.chave === chave ? { ...e, dados: { ...e.dados, horarios: [...e.dados.horarios, horarioEmBranco(chaveDoHorario)] } } : e,
      ),
    );
    focarDepois.current = { evento: chave, horario: chaveDoHorario, data: true };
    anunciar(`Horário ${evento.dados.horarios.length + 1} adicionado ao evento ${posicao + 1}`);
  };

  // O 1º horário não sai; o foco vai ao horário anterior (com um só, ao título do cartão).
  const removerHorario = (chave: number, chaveDoHorario: number): void => {
    const posicao = eventos.findIndex((e) => e.chave === chave);
    const horarios = eventos[posicao]?.dados.horarios ?? [];
    const indice = horarios.findIndex((h) => h.chave === chaveDoHorario);
    if (indice <= 0) return;
    setResumo(null);
    setErrosDoLote(soConflitos);
    setEventos(
      eventos.map((e) =>
        e.chave === chave ? { ...e, dados: { ...e.dados, horarios: horarios.filter((h) => h.chave !== chaveDoHorario) } } : e,
      ),
    );
    focarDepois.current = { evento: chave, horario: horarios[indice - 1]?.chave };
    anunciar(`Horário ${indice + 1} do evento ${posicao + 1} removido`);
  };

  const marcarTrava = useCallback((chave: number, idDoMotivo: string | null): void => {
    setTravas((atuais) => {
      if ((atuais[chave] ?? null) === idDoMotivo) return atuais;
      const { [chave]: _antiga, ...outras } = atuais;
      return idDoMotivo ? { ...outras, [chave]: idDoMotivo } : outras;
    });
  }, []);
  // RD-01: as chaves dos choques de horário que a pessoa confirmou. A chave vale para o estado dos dois
  // eventos: mudou horário, cidade, online ou projeto, é outra chave e a caixa volta desmarcada.
  const [confirmadas, setConfirmadas] = useState<ReadonlySet<string>>(new Set());
  const confirmarChoques = useCallback((chaves: string[], confirmado: boolean): void => {
    setConfirmadas((atuais) => {
      const novas = new Set(atuais);
      for (const chave of chaves) {
        if (confirmado) novas.add(chave);
        else novas.delete(chave);
      }
      return novas;
    });
  }, []);

  // #1452: conflito antecipado ou recusado no envio trava o botão; ele aponta o primeiro motivo.
  const motivoDaTrava = itens.map((i) => travas[i.chave]).find((id): id is string => Boolean(id)) ?? null;

  // O servidor recusou o lote (tudo ou nada): cada item volta ao evento e ao horário que estavam naquela
  // posição no envio (`indice` conta do 0). Sem resposta ou 5xx: o aviso de conferir antes de reenviar.
  const tratarRecusa = (error: unknown, enviados: ItemDoLote[]): void => {
    logger.error('Erro ao criar os eventos:', error);
    const resposta = (error as { response?: { status?: number; data?: unknown } } | null)?.response;
    if (!resposta || (resposta.status ?? 0) >= 500) {
      talvezCriado.current = true;
      setResumo({ titulo: semResposta(enviados.length), linhas: [] });
      return;
    }
    talvezCriado.current = false;
    const data = resposta.data as { detail?: string; code?: string; errors?: { itens?: unknown } } | null | undefined;
    const recusados = Array.isArray(data?.errors?.itens) ? (data.errors.itens as ErroDoEventoNoLote[]) : null;
    if (data?.code !== 'lote_invalido' || !recusados) {
      // Recusa do envio inteiro (permissão, limite de envios): o motivo no resumo do topo.
      setResumo({ titulo: data?.detail || 'Não foi possível criar. Tente de novo.', linhas: [] });
      return;
    }
    // O nome de cada posição do lote na tela: o servidor cita "o evento N desta lista" pela posição.
    const rotulos = enviados.map((enviado) => {
      const posicao = eventos.findIndex((e) => e.chave === enviado.evento);
      const horarios = eventos[posicao]?.dados.horarios ?? [];
      const indice = horarios.findIndex((h) => h.chave === enviado.chave);
      return horarios.length > 1 ? `evento ${posicao + 1}, horário ${indice + 1},` : `evento ${posicao + 1}`;
    });
    const porChave: Record<number, ErroDoEventoNoLote> = {};
    const linhas: LinhaDoResumo[] = [];
    for (const item of recusados) {
      const enviado = enviados[item.indice];
      if (!enviado) continue;
      porChave[enviado.chave] = item;
      const { doCartao, doHorario } = textosDoErro(paraExibir(item, rotulos));
      // O que é de um campo do cartão entra uma vez por cartão, sem horário (vale para todos eles).
      const jaNoCartao = (texto: string): boolean =>
        linhas.some((l) => l.chave === enviado.evento && l.horario === null && l.texto === texto);
      linhas.push(
        ...doCartao.filter((texto) => !jaNoCartao(texto)).map((texto) => ({ chave: enviado.evento, horario: null, texto })),
        ...doHorario.map((texto) => ({ chave: enviado.evento, horario: enviado.chave, texto })),
      );
    }
    const chaves = enviados.map((e) => e.chave);
    const agendas = Object.fromEntries(
      Object.entries(porChave).map(([chave, item]) => [chave, agendaDoErro(item, Number(chave), enviados, chaves, me, soSemProjeto)]),
    );
    setErrosDoLote({ agendas, enviados: chaves, porChave, rotulos });
    // Com 1 evento, o "1 de 1 eventos" do servidor não diz nada a quem fez uma solicitação só.
    const titulo = recusados.every((item) => item.code === 'alertas_a_confirmar')
      ? 'Falta confirmar o choque de horário. Nada foi criado ainda.'
      : enviados.length === 1
        ? 'Não foi possível criar a solicitação. Nada foi criado.'
        : data.detail;
    setResumo({ titulo: titulo || 'Nada foi criado.', linhas });
    const primeiro = linhas[0];
    if (primeiro) cartoes.current.get(primeiro.chave)?.focarTitulo(primeiro.horario);
  };

  // Depois de um envio sem resposta, mandar de novo pode duplicar o lote: pergunta, começando no Cancelar.
  const confirmarReenvio = (quantos: number): Promise<boolean> =>
    new Promise((resolver) => {
      const responder = (sim: boolean): void => {
        perguntaDeReenvio.current = null;
        resolver(sim);
      };
      perguntaDeReenvio.current = Modal.confirm({
        title: 'Enviar de novo?',
        content: `${semResposta(quantos)} Enviar de novo pode criar em dobro.`,
        okText: 'Enviar de novo',
        cancelText: 'Cancelar',
        autoFocusButton: 'cancel',
        onOk: () => responder(true),
        onCancel: () => responder(false),
      });
    });

  const conferirEEnviar = async (): Promise<void> => {
    setResumo(null);
    setErrosDoLote(null);
    // A região viva lê tudo o que tem (role=alert é atômica): o anúncio velho sai antes do resumo.
    setAnuncio(null);
    // Confere os eventos na ordem da tela; o foco vai ao primeiro problema do primeiro evento.
    const linhas: LinhaDoResumo[] = [];
    for (const evento of eventos) {
      const motivos = (await cartoes.current.get(evento.chave)?.validar({ focar: linhas.length === 0 })) ?? [];
      linhas.push(...motivos.map(({ horario, texto }) => ({ chave: evento.chave, horario, texto })));
    }
    if (linhas.length > 0) {
      const titulo = itens.length === 1 ? 'Corrija antes de criar a solicitação' : 'Corrija antes de criar os eventos';
      setResumo({ titulo, linhas });
      return;
    }

    // Sempre o lote, também com 1 evento: tudo ou nada. Cada horário é um evento.
    const enviados = itens;
    const payloads = enviados.map((e) => payloadDo(e.dados, setoresDoEvento, soSemProjeto));
    if (payloads.some((p) => p === null)) return;
    if (talvezCriado.current && !(await confirmarReenvio(enviados.length))) return;
    setEmVoo(true);
    try {
      const criados = await createSolicitacoesEmLote(
        payloads.filter((p): p is SolicitacaoPayload => p !== null),
        [...confirmadas],
      );
      talvezCriado.current = false;
      encerrarVoo();
      message.success(mensagemDeSucesso(criados.eventos.map((e) => e.status)));
      saidaLiberada.current = true;
      void navigate('/solicitacoes/meus-eventos');
    } catch (error) {
      // Destrava antes de tratar: o foco vai ao título do evento com problema, que inerte não o recebe.
      flushSync(() => setEmVoo(false));
      encerrarVoo();
      tratarRecusa(error, enviados);
    }
  };

  // Um clique por vez: a conferência é assíncrona, e um segundo clique antes de ela (e o envio)
  // acabar mandaria o evento de novo.
  const enviando = useRef(false);
  const handleSubmit = async (): Promise<void> => {
    if (enviando.current) return;
    enviando.current = true;
    setLoading(true);
    try {
      await conferirEEnviar();
    } finally {
      enviando.current = false;
      setLoading(false);
    }
  };

  // De quem é a linha do resumo: "Evento 1" ou, com mais de um horário no evento, "Evento 1, horário 2"
  // (números da posição + 1, que mudam quando um evento ou horário sai). null: o evento ou o horário saiu.
  const rotuloDaLinha = (linha: LinhaDoResumo): string | null => {
    const posicao = eventos.findIndex((e) => e.chave === linha.chave);
    const horarios = eventos[posicao]?.dados.horarios;
    if (!horarios) return null;
    if (linha.horario === null) return `Evento ${posicao + 1}`;
    const indice = horarios.findIndex((h) => h.chave === linha.horario);
    if (indice < 0) return null;
    return horarios.length > 1 ? `Evento ${posicao + 1}, horário ${indice + 1}` : `Evento ${posicao + 1}`;
  };
  // Cada recusa vale enquanto a agenda de que ela depende for a do envio. Por chave do horário.
  // A conta usa o item original; o cartão recebe a cópia com os números da tela.
  const errosValidos = useMemo(
    () =>
      errosDoLote
        ? (Object.fromEntries(
            Object.entries(errosDoLote.porChave)
              .filter(
                ([chave, item]) =>
                  errosDoLote.agendas[Number(chave)] === agendaDoErro(item, Number(chave), itens, errosDoLote.enviados, me, soSemProjeto),
              )
              .map(([chave, item]) => [chave, paraExibir(item, errosDoLote.rotulos)]),
          ) as Record<number, ErroDoEventoNoLote>)
        : null,
    [errosDoLote, itens, me, soSemProjeto],
  );
  // RD-01: o choque já confirmado não é mais erro. Sai do resumo e da marca do cartão; a caixa fica.
  const confirmados = new Set(
    Object.entries(errosValidos ?? {})
      .filter(([, item]) => item.code === 'alertas_a_confirmar' && item.alertas?.every((a) => confirmadas.has(a.chave)))
      .map(([chave]) => Number(chave)),
  );
  const jaConfirmada = (l: LinhaDoResumo): boolean => l.horario !== null && confirmados.has(l.horario);
  const resumoResolvido = !!resumo?.linhas.length && resumo.linhas.every(jaConfirmada);
  const linhasDoResumo = (resumo?.linhas ?? []).flatMap((l) => {
    const rotulo = jaConfirmada(l) ? null : rotuloDaLinha(l);
    return rotulo ? [{ ...l, rotulo }] : [];
  });
  // Com problema: o que o resumo do clique aponta e o que o servidor recusou e ainda vale (o conflito).
  const eventoDoItem = new Map(itens.map((i) => [i.chave, i.evento]));
  const comProblema = new Set([
    ...linhasDoResumo.map((l) => l.chave),
    ...Object.keys(errosValidos ?? {}).flatMap((chave) =>
      confirmados.has(Number(chave)) ? [] : (eventoDoItem.get(Number(chave)) ?? []),
    ),
  ]);
  const noLimite = itens.length >= MAX_EVENTOS;

  return (
    <section className="p-6" aria-labelledby="nova-solicitacao-title">
      <Card>
        <header>
          {/* Sai da página: o texto diz para onde. */}
          <Button icon={<ArrowLeftOutlined />} onClick={sairDoAssistente} className="mb-4">
            Voltar para Meus Eventos
          </Button>

          <Title level={2} className="mb-2" id="nova-solicitacao-title">Nova Solicitação</Title>
        </header>

        {/* A região viva que interrompe: sempre montada (vazia sem problema), para o leitor de tela anunciar o
            resumo e o "Evento N adicionado/removido" quando eles entram. */}
        <div role="alert">
          {anuncio && (
            <span key={anuncio.vez} className="sr-only">
              {anuncio.texto}
            </span>
          )}
          {resumo && !resumoResolvido && (
            <Alert
              type="error"
              showIcon
              role="none"
              className="mt-4"
              message={resumo.titulo}
              description={
                linhasDoResumo.length > 0 ? (
                  <ul className="mb-0 pl-5">
                    {linhasDoResumo.map((linha, i) => (
                      <li key={`${linha.chave}-${i}`}>
                        {/* Cada linha leva ao evento. Quebra linha: nada passa da largura da tela. */}
                        <button
                          type="button"
                          className="cursor-pointer border-0 bg-transparent p-0 text-left underline break-words"
                          onClick={() => cartoes.current.get(linha.chave)?.focarTitulo(linha.horario)}
                        >
                          {linha.rotulo}: {linha.texto}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : undefined
              }
            />
          )}
        </div>

        {/* Região viva educada, sempre montada: o que mudou na tela ao escolher o tipo (campos que saem ou voltam e o
            setor do evento), sem interromper quem está lendo. */}
        <div id="aviso-do-tipo" aria-live="polite" aria-atomic="true" className="sr-only">
          {avisoDoTipo && <span key={avisoDoTipo.vez}>{avisoDoTipo.texto}</span>}
        </div>

        {/* Inerte com o lote em voo: no navegador, nem clique, nem teclado, nem foco entram. */}
        <div inert={emVoo}>
          {eventos.map((evento, indice) => (
            <CartaoEvento
              key={evento.chave}
              ref={(cartao: CartaoEventoHandle | null) => {
                if (cartao) cartoes.current.set(evento.chave, cartao);
                else cartoes.current.delete(evento.chave);
              }}
              chave={evento.chave}
              numero={indice + 1}
              dados={evento.dados}
              onChange={mudarEvento}
              onChangeHorario={mudarHorario}
              onAdicionarHorario={adicionarHorario}
              onRemoverHorario={removerHorario}
              noLimite={noLimite}
              me={me}
              dispensaCompra={dispensaCompra}
              lookupTipos={lookupTipos}
              setoresDoEvento={setoresDoEvento}
              soSemProjeto={soSemProjeto}
              onAvisar={avisar}
              onTrava={marcarTrava}
              confirmadas={confirmadas}
              onConfirmarChoques={confirmarChoques}
              errosDoLote={errosValidos}
              comProblema={comProblema.has(evento.chave)}
              onRemover={indice > 0 ? removerEvento : undefined}
              onAnunciar={anunciar}
            />
          ))}

          <div className="mt-4">
            <Button
              icon={<PlusOutlined aria-hidden />}
              onClick={adicionarEvento}
              disabled={noLimite}
              aria-describedby={noLimite ? undefined : 'dica-outro-evento'}
            >
              {noLimite ? TEXTO_DO_LIMITE : 'Adicionar outro evento'}
            </Button>
            {!noLimite && (
              <p id="dica-outro-evento" className="mb-0 mt-1" style={{ color: token.colorTextSecondary }}>
                {eventos.every((e) => ehSemProjetoDoCartao(e.dados, soSemProjeto))
                  ? 'Outro evento: outro município ou outro dia.'
                  : 'Outra formação: outro número, projeto ou município.'}
              </p>
            )}
          </div>
        </div>

        <footer className="mt-6 flex justify-end">
          <Button
            type="primary"
            onClick={() => void handleSubmit()}
            loading={loading}
            // #1452: não deixa criar com conflito antecipado nem após o 400 do backend.
            disabled={motivoDaTrava !== null}
            aria-describedby={motivoDaTrava ?? undefined}
          >
            {itens.length === 1 ? 'Criar solicitação' : `Criar ${itens.length} eventos`}
          </Button>
        </footer>
      </Card>
    </section>
  );
}
