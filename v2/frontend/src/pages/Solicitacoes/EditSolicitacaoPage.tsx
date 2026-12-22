/**
 * Editar Solicitação - Formulário de Edição
 *
 * Permite editar solicitações existentes, inclusive as que já estão no Google Calendar.
 *
 * Regras:
 * - Apenas o criador ou usuários privilegiados (Superintendência/DAT) podem editar
 * - Evento no Google (11/12/2026): salvar não escreve lá, quem publica confirma a atualização; data,
 *   município, projetos, tipo e modalidade ficam travados, e o que já terminou não se edita
 * - Não é possível editar as que estão no Google pela planilha, as canceladas na agenda nem com a
 *   sincronização em andamento (PENDING)
 * - Não é possível editar solicitações reprovadas, salvo as reprovadas por decisão de pessoa (17/12/2026): quem
 *   criou (ou é o responsável) as corrige, lê o motivo aqui e "Salvar e reenviar" devolve o evento para aprovação
 */

import { useState, useEffect, useMemo, useCallback, useRef, ChangeEvent, JSX } from 'react';
import { useBlocker, useLocation, useNavigate, useParams, type BlockerFunction } from 'react-router';
// antd - direct imports for tree-shaking (Issue #424)
import Form from 'antd/es/form';
import Input from 'antd/es/input';
import Button from 'antd/es/button';
import Card from 'antd/es/card';
import Alert from 'antd/es/alert';
import message from 'antd/es/message';
import Modal from 'antd/es/modal';
import Typography from 'antd/es/typography';
import Spin from 'antd/es/spin';
import Checkbox from 'antd/es/checkbox';
import Result from 'antd/es/result';
import Radio from 'antd/es/radio';
import Select from 'antd/es/select';
import type { CheckboxChangeEvent } from 'antd/es/checkbox';
import type { RadioChangeEvent } from 'antd/es/radio';
// icons - direct imports for tree-shaking (Issue #425)
import ArrowLeftOutlined from '@ant-design/icons/ArrowLeftOutlined';
import SaveOutlined from '@ant-design/icons/SaveOutlined';
import CalendarOutlined from '@ant-design/icons/CalendarOutlined';
import StopOutlined from '@ant-design/icons/StopOutlined';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

import { getSolicitacao, reenviarSolicitacao, updateSolicitacao } from '../../api/solicitacoes';
import { useAcesso } from '../../contexts/AcessoContext';
import { optionalText } from './optionalText';
import { LinkPublicarNoGoogle } from './LinkPublicarNoGoogle';
import { useAvisoAoFechar } from './useAvisoAoFechar';
import { AJUDA_DO_COMBO, useTemParceiroDeCombo } from './combo';
import {
  AJUDA_DO_SEGMENTO_SEM_PROJETO,
  AVISO_SEM_COMPRA,
  MSG_NUMERO_DA_FORMACAO,
  MSG_PROJETO_EM_ESPERA,
  acompanhaAoMudarFormadores,
  acompanhaDoEvento,
  ajudaDosFormadoresDo,
  formadorOpcionalDo,
  numeroDaFormacaoObrigatorio,
  opcaoDoMunicipio,
  participantesDaAgenda,
} from './evento';
import {
  lookupMunicipiosWithFilters,
  lookupProjetos,
  lookupTiposEvento,
  type LookupItem,
} from '../../api/lookup';
import DateTimeRange from '../../components/DateTimeRange';
import ComboBox from '../../components/ComboBox';
import CoordenadoresPicker, { type CoordenadorItem } from '../../components/CoordenadoresPicker';
import FormadoresPicker from '../../components/FormadoresPicker';
import logger from '../../utils/logger';
import { ehSemProjeto, tipoExigeProjeto } from '../../utils/semProjeto';
import { ChoqueAConfirmar, PendentesDeAprovacao } from '../../components/AvailabilityConflictAlert';
import { useAvailabilityPreview } from '../../hooks/useAvailabilityPreview';
import type { AlertaDeChoque } from '../../types';
import {
  MOTIVO_NAO_PUBLICAVEL,
  MSG_CANCELADO_NA_AGENDA,
  QUEM_PUBLICA,
  motivoNaoPublicavel,
  publicadoNoGoogle,
} from '../../utils/gcalRowActions';
import type { ID, Solicitacao, SolicitacaoStatus, GCalStatus, Participation } from '../../types';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.tz.setDefault('America/Fortaleza');

const { TextArea } = Input;
const { Title, Text } = Typography;

const RANGE_TIMEZONE = 'America/Fortaleza';

/** Por que o campo está desabilitado no evento que está no Google (o servidor recusa a mudança). */
const MOTIVO_TRAVADO = 'Não muda enquanto o evento está no Google Agenda.';
const MOTIVO_DATA_TRAVADA = 'A data não muda enquanto o evento está no Google Agenda. O horário pode mudar.';

/** Opções das perguntas Sim/Não (decisão do dono, 05/10/2026). */
const SIM_NAO = [
  { label: 'Sim', value: true },
  { label: 'Não', value: false },
];

/** ComboBox value type */
interface ComboBoxValue {
  id: ID;
  label: string;
  fluxo?: string;
  /** Projeto: a gerência usa a pergunta "pretende avaliar o formador?". */
  pergunta_avaliar_formador?: boolean;
  /** Município escolhido na lista: sem compra para o projeto (o evento vai para aprovação). */
  sem_compra?: boolean;
  /** Município escolhido na lista: o projeto está em espera (sem compra em município nenhum). */
  projeto_em_espera?: boolean;
  /** Tipo de evento (lookup de tipos e detalhe, CON-09): é de formação e pede o "Nº da formação". */
  de_formacao?: boolean;
  /** Tipo de evento: `false` = o evento não leva projeto (17/12/2026). */
  exige_projeto?: boolean;
}

/** Formador type */
interface FormadorType {
  id: ID;
  label: string;
  email?: string;
  /** Função Formador sem a função Coordenador: pode ser avaliado. */
  avaliavel?: boolean;
}

/** Form data type */
interface FormDataType {
  projeto: ComboBoxValue | null;
  /** O outro projeto do combo (#2036): sem principal; mesma gerência e mesmo fluxo do 1º. */
  projeto_2: ComboBoxValue | null;
  tipoEvento: ComboBoxValue | null;
  municipio: ComboBoxValue | null;
  inicio: string | null;
  fim: string | null;
  encontro: string;
  segmento: string;
  observacoes: string;
  is_online: boolean;
  formadores: FormadorType[];
  /** A caixa "Coordenador(es)" (decisões do dono, 03/11/2026): o 1º é o responsável, os demais são COORD_ACOMPANHA. */
  coordenadores: CoordenadorItem[];
  /** null = o responsável mudou e ainda não respondeu. */
  coordenadorAcompanha: boolean | null;
  /** null = não informado (eventos antigos) ou pergunta que não se aplica. */
  pretendeAvaliar: boolean | null;
  formadorAvaliado: ID | null;
}

/** Range value type */
interface RangeValueType {
  date: string;
  start: string;
  end: string;
}

/** API error response type */
interface ApiErrorResponse {
  response?: {
    status?: number;
    data?: {
      non_field_errors?: string[];
      detail?: string;
      code?: string;
      errors?: Record<string, unknown>;
    };
  };
}

/** O responsável para o backend: `coordenador`; sem ele (evento antigo), quem criou. */
function responsavelEfetivoDe(s: Solicitacao): ID {
  return s.coordenador ?? s.usuario;
}

/** Nome na tela (D15): nome e sobrenome que existirem; sem nenhum, o número. Nunca o login (o servidor nem o manda). */
function nomeDe(u: { id: ID; first_name?: string; last_name?: string }): string {
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || `#${u.id}`;
}

const ROTULO_DO_STATUS: Record<SolicitacaoStatus, string> = {
  pendente: 'Pendente',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
};

const ROTULO_DO_GCAL: Record<GCalStatus, string> = {
  NONE: 'Não publicado',
  PENDING: 'Aguardando publicação',
  PUBLISHED: 'Publicado',
  ERROR: 'Erro ao publicar',
};

/**
 * Por que a tela não abre o formulário, ou null. Os mesmos travamentos do servidor (o salvar daria 400)
 * e os textos de Minhas Solicitações (D25, D27): o caminho que existe, não "cancele o evento".
 */
function travaDaEdicao(s: Solicitacao): { titulo: string; texto: string; publicado: boolean } | null {
  if (s.publicado_fora_do_sistema === true) {
    return {
      titulo: 'Evento na agenda pela planilha',
      texto: `Este evento ${MOTIVO_NAO_PUBLICAVEL.publicado_fora_do_sistema}; mudar aqui não muda a agenda. Para mudar, peça a ${QUEM_PUBLICA}.`,
      publicado: true,
    };
  }
  // CON-08: cancelado na agenda não se edita, nem no erro do cancelamento (o servidor recusa com este texto).
  if (s.cancelado_na_agenda === true) {
    return { titulo: 'Evento cancelado na agenda', texto: MSG_CANCELADO_NA_AGENDA, publicado: true };
  }
  if (publicadoNoGoogle(s) && motivoNaoPublicavel(s) === 'evento_passado') {
    return {
      titulo: 'Evento já terminou',
      texto:
        'Este evento está no Google Agenda e já terminou: não dá mais para editar, porque o sistema não atualiza evento passado no Google.',
      publicado: true,
    };
  }
  if (s.gcal_status === 'PENDING') {
    return {
      titulo: 'Sincronização em andamento',
      texto: 'A sincronização com o Google Agenda está em andamento. Aguarde e recarregue a página para editar.',
      publicado: true,
    };
  }
  // A reprovada por decisão de pessoa se corrige (`pode_reenviar`: o servidor diz quem pode); a outra não se edita.
  if (s.status === 'reprovado' && s.pode_reenviar !== true) {
    return {
      titulo: 'Solicitação reprovada',
      texto: 'Solicitações reprovadas não podem ser editadas. Crie uma nova solicitação se necessário.',
      publicado: false,
    };
  }
  return null;
}

/** De onde a pessoa veio (Meus Eventos manda o endereço com o filtro e a página); aberta direto, Meus Eventos. */
function origemDaEdicao(estado: unknown): string {
  const origem = (estado as { voltarPara?: unknown } | null)?.voltarPara;
  return typeof origem === 'string' ? origem : '/solicitacoes/meus-eventos';
}

/** O erro de um campo sem `name` (o antd não o liga sozinho): o texto leva id, para o `aria-describedby` do campo. */
function erroDoCampo(id: string, texto: string | false): { validateStatus?: 'error'; help?: JSX.Element } {
  return texto ? { validateStatus: 'error', help: <span id={`${id}-erro`}>{texto}</span> } : {};
}

/** O `aria-describedby` com os ids que valem agora (erro e ajuda do campo); sem nenhum, nada. */
function descritoPor(...ids: Array<string | false | null>): { 'aria-describedby'?: string } {
  const presentes = ids.filter(Boolean).join(' ');
  return presentes ? { 'aria-describedby': presentes } : {};
}

/** Os projetos do evento como conjunto (combo, #2036): a ordem das vagas não conta. */
function idsDosProjetos(...ids: Array<ID | null | undefined>): string {
  return ids.filter(i => i != null).map(String).sort().join(',');
}

/**
 * O que a aprovação SUPER aprovou (`_campos_materiais` do backend): projeto, município, início e fim
 * (como instante), formadores, os coordenadores além do responsável e o responsável que acompanha.
 */
function camposMateriais(d: FormDataType): string {
  const ids = (lista: Array<{ id: ID }>): string => lista.map(p => String(p.id)).sort().join(',');
  const instante = (iso: string | null): number | null => (iso ? dayjs(iso).valueOf() : null);
  return JSON.stringify([
    // Os projetos como conjunto (#2036): inverter as vagas não muda o que foi aprovado.
    idsDosProjetos(d.projeto?.id, d.projeto_2?.id),
    d.municipio?.id ?? null,
    instante(d.inicio),
    instante(d.fim),
    ids(d.formadores),
    ids(d.coordenadores.slice(1)),
    acompanhaDoEvento(d) ? (d.coordenadores[0]?.id ?? null) : null,
  ]);
}

/** O formulário inteiro pelo valor, não pelo texto: 08:00-03:00 e 11:00Z são o mesmo horário. */
function valoresDoFormulario(d: FormDataType): string {
  return JSON.stringify([
    camposMateriais(d),
    [d.projeto, d.projeto_2, d.tipoEvento].map((item) => item?.id ?? null),
    d.coordenadores.map((c) => c.id),
    d.coordenadorAcompanha,
    [d.encontro, d.segmento, d.observacoes, d.is_online, d.pretendeAvaliar, d.formadorAvaliado],
  ]);
}

const SEM_CHOQUES: AlertaDeChoque[] = [];

export default function EditSolicitacaoPage(): JSX.Element {
  const navigate = useNavigate();
  const voltarPara = origemDaEdicao(useLocation().state);
  const { id } = useParams<{ id: string }>();
  const [form] = Form.useForm();

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  // RD-01: o que barra e o choque a confirmar chegam só no salvar (400/409), junto do formulário recusado; a
  // Edição não os antecipa. Da prévia ela lê só o evento pendente no mesmo horário (`pendentes`), que não impede.
  const [recusa, setRecusa] = useState<{ alertas: AlertaDeChoque[]; dados: FormDataType } | null>(null);
  const [confirmadas, setConfirmadas] = useState<ReadonlySet<string>>(new Set());
  const blocoDosChoques = useRef<HTMLDivElement>(null);
  const [solicitacao, setSolicitacao] = useState<Solicitacao | null>(null);
  const [error, setError] = useState<string | null>(null);
  // O formulário como veio do servidor: a régua do aviso "volta para aprovação".
  const [carregado, setCarregado] = useState<FormDataType | null>(null);
  // O erro do servidor no 2º projeto (Combo): fica no campo (o Form.Item dele não tem `name`).
  const [erroDaVaga, setErroDaVaga] = useState<string | undefined>(undefined);

  // Estado do formulário
  const [formData, setFormData] = useState<FormDataType>({
    projeto: null,
    projeto_2: null,
    tipoEvento: null,
    municipio: null,
    inicio: null,
    fim: null,
    encontro: '',
    segmento: '',
    observacoes: '',
    is_online: false,
    formadores: [],
    coordenadores: [],
    coordenadorAcompanha: false,
    pretendeAvaliar: null,
    formadorAvaliado: null,
  });

  // Sair descarta o que mudou: pergunta antes, como a Nova Solicitação. Toda saída para outra página passa pelo
  // `useBlocker` do data router (App.tsx): os botões da tela, o Voltar do navegador, o menu e os outros links.
  const mudou = carregado !== null && valoresDoFormulario(formData) !== valoresDoFormulario(carregado);
  // Depois de salvar, sai sem perguntar.
  const saidaLiberada = useRef(false);
  const deveSegurar = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      mudou && !saidaLiberada.current && currentLocation.pathname !== nextLocation.pathname,
    [mudou],
  );
  const bloqueio = useBlocker(deveSegurar);
  useAvisoAoFechar(mudou);
  const sairDepoisDeSalvar = (): void => {
    saidaLiberada.current = true;
    void navigate(voltarPara);
  };

  // O que falta para salvar, no próprio campo, desde a 1ª tentativa; some quando o campo é preenchido.
  // Só mostra: quem barra o envio é o `handleSubmit`.
  const [tentouSalvar, setTentouSalvar] = useState<boolean>(false);

  // Mudou um campo, o aviso era de outro horário/lugar: ele sai, e o próximo salvar traz o atual.
  const choques = recusa?.dados === formData ? recusa.alertas : SEM_CHOQUES;
  const faltaConfirmar = choques.some((c) => !confirmadas.has(c.chave));
  // O foco vai à caixa quando os avisos chegam: quem usa teclado ou leitor de tela os encontra ali.
  useEffect(() => {
    blocoDosChoques.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
  }, [choques]);

  // Decisão de 21/12/2026: em Gestão Escolar + Acompanhamento o formador é opcional e, sem ele, o coordenador acompanha.
  const formadorOpcional = formadorOpcionalDo(formData);
  const acompanha = acompanhaDoEvento(formData);
  const ajudaDosFormadores = ajudaDosFormadoresDo(formData);

  // Aviso antecipado do que NÃO impede salvar: alguém do evento já está em outro evento pendente de aprovação no
  // mesmo horário. `excluirSolicitacaoId`: este evento não conta como pendente dele mesmo. Só os pendentes são
  // lidos da prévia (conflito, choque e erro da checagem não aparecem aqui nem travam o "Salvar").
  const [responsavelDaAgenda, ...coordenadoresExtras] = formData.coordenadores;
  const previa = useAvailabilityPreview({
    inicio: formData.inicio,
    fim: formData.fim,
    municipioId: formData.municipio?.id ?? null,
    participantes: participantesDaAgenda(
      responsavelDaAgenda ? { id: responsavelDaAgenda.id, nome: responsavelDaAgenda.label } : null,
      acompanha === true,
      formData.formadores,
      coordenadoresExtras,
    ),
    excluirSolicitacaoId: solicitacao?.id,
    enabled: solicitacao !== null && travaDaEdicao(solicitacao) === null,
  });
  const pendentes = previa.status === 'ok' || previa.status === 'conflito' ? (previa.pendentes ?? []) : [];

  // Carregar dados da solicitação
  useEffect(() => {
    const fetchSolicitacao = async (): Promise<void> => {
      try {
        setLoading(true);
        const data = await getSolicitacao(Number(id));
        setSolicitacao(data);

        // Extrair formadores e os coordenadores além do responsável das participations
        // (avaliável = está em `avaliaveis_ids` do detalhe)
        const avaliaveis = new Set(data.avaliaveis_ids ?? []);
        const pessoasDoPapel = (papel: Participation['role']): FormadorType[] =>
          (data.participations || [])
            .filter((p: Participation) => p.role === papel && p.usuario)
            .map((p: Participation) => ({
              id: p.usuario!.id,
              label: nomeDe(p.usuario!),
              avaliavel: avaliaveis.has(p.usuario!.id),
            }));
        const formadores = pessoasDoPapel('FORMADOR');
        // A caixa "Coordenador(es)": o responsável EFETIVO em 1º e os demais depois. Sem `coordenador`
        // gravado (evento antigo), o responsável para o backend é quem criou (`coordenador_id or
        // usuario_id`); o nome vem de `coordenador_nome`, que o detalhe já preenche com quem criou
        // quando não há `coordenador` (sem o login, que é o CPF), ou da linha COORDENADOR dele. A linha
        // COORD_ACOMPANHA que repete o responsável não vira outra tag (nem vai em `coord_acompanha_ids`).
        const efetivoId = responsavelEfetivoDe(data);
        const linhaDoResponsavel = (data.participations || []).find(
          (p: Participation) => p.role === 'COORDENADOR' && p.usuario?.id === efetivoId,
        );
        const nomeDaLinha = linhaDoResponsavel?.usuario ? nomeDe(linhaDoResponsavel.usuario) : '';
        const responsavelEfetivo: CoordenadorItem = {
          id: efetivoId,
          label: data.coordenador_nome || nomeDaLinha || `#${efetivoId}`,
        };
        const coordenadores: CoordenadorItem[] = [
          responsavelEfetivo,
          ...pessoasDoPapel('COORD_ACOMPANHA').filter(c => c.id !== efetivoId),
        ];

        // Preencher o formData com os dados existentes. Cada campo mostra um projeto: no combo,
        // `projeto_nome` é o rótulo dos dois juntos. A pergunta de avaliar é da gerência, a mesma para o
        // par: vai nas duas vagas, e o projeto que sobe para 1º a leva.
        const pergunta_avaliar_formador = data.projeto_pergunta_avaliar_formador ?? true;
        const vaga = (id: ID | null | undefined, i: number): ComboBoxValue | null =>
          id ? { id, label: data.projetos?.[i]?.nome ?? (i === 0 ? data.projeto_nome || '' : ''), pergunta_avaliar_formador } : null;
        const inicial: FormDataType = {
          projeto: vaga(data.projeto, 0),
          projeto_2: vaga(data.projeto_2, 1),
          tipoEvento: data.tipo_evento
            ? {
                id: data.tipo_evento,
                label: data.tipo_evento_nome || '',
                de_formacao: data.tipo_evento_de_formacao === true,
                exige_projeto: data.tipo_evento_exige_projeto !== false,
              }
            : null,
          municipio: data.municipio ? { id: data.municipio, label: data.municipio_nome || '' } : null,
          inicio: data.inicio,
          fim: data.fim,
          encontro: data.encontro || '',
          segmento: data.segmento || '',
          observacoes: data.observacoes || '',
          is_online: data.is_online || false,
          formadores,
          coordenadores,
          coordenadorAcompanha: data.coordenador_acompanha,
          pretendeAvaliar: data.pretende_avaliar_formador ?? null,
          formadorAvaliado: data.formador_avaliado ?? null,
        };
        setFormData(inicial);
        setCarregado(inicial);

        // Preencher o form do Ant Design
        form.setFieldsValue({
          encontro: data.encontro || '',
          segmento: data.segmento || '',
          observacoes: data.observacoes || '',
          is_online: data.is_online || false,
        });
      } catch (err) {
        logger.error('Erro ao carregar solicitação:', err);
        const apiErr = err as ApiErrorResponse;
        if (apiErr.response?.status === 404) {
          setError('Solicitação não encontrada.');
        } else if (apiErr.response?.status === 403) {
          setError('Você não tem permissão para editar esta solicitação.');
        } else {
          setError('Erro ao carregar solicitação. Tente novamente.');
        }
      } finally {
        setLoading(false);
      }
    };

    if (id) {
      void fetchSolicitacao();
    }
  }, [id, form]);

  // Handler para DateTimeRange (Issue #428)
  const handleRangeChange = useCallback((range: RangeValueType | null): void => {
    if (!range || !range.date || !range.start || !range.end) {
      setFormData(prev => ({ ...prev, inicio: null, fim: null }));
      return;
    }

    try {
      const dateStr = range.date;
      const startTime = range.start;
      const endTime = range.end;

      const inicioLocal = dayjs.tz(`${dateStr} ${startTime}`, RANGE_TIMEZONE);
      const fimLocal = dayjs.tz(`${dateStr} ${endTime}`, RANGE_TIMEZONE);

      const isoInicio = inicioLocal.utc().format();
      const isoFim = fimLocal.utc().format();

      setFormData(prev => ({ ...prev, inicio: isoInicio, fim: isoFim }));
    } catch (error) {
      logger.error('Erro ao converter data/hora:', error);
      setFormData(prev => ({ ...prev, inicio: null, fim: null }));
    }
  }, []);

  // Derivar rangeValue memoizado (Issue #428)
  const rangeValue = useMemo((): RangeValueType => {
    if (!formData.inicio || !formData.fim) {
      return { date: '', start: '', end: '' };
    }
    return {
      date: dayjs(formData.inicio).tz(RANGE_TIMEZONE).format('YYYY-MM-DD'),
      start: dayjs(formData.inicio).tz(RANGE_TIMEZONE).format('HH:mm'),
      end: dayjs(formData.fim).tz(RANGE_TIMEZONE).format('HH:mm'),
    };
  }, [formData.inicio, formData.fim]);

  // Evento sem projeto (17/12/2026): do setor de quem criou, sem projeto, Nº da formação nem pessoas. A fronteira não
  // se cruza: ele só troca para tipo que não exige projeto, e o com projeto só para tipo que exige.
  const semProjeto = solicitacao !== null && ehSemProjeto(solicitacao);
  const faltaProjeto = tentouSalvar && !semProjeto && !formData.projeto && 'Selecione um projeto.';
  const faltaTipo = tentouSalvar && !formData.tipoEvento && 'Selecione um tipo de evento.';
  const faltaMunicipio = tentouSalvar && !formData.municipio && 'Selecione um município.';
  const faltaFormador =
    tentouSalvar && !formadorOpcional && formData.formadores.length === 0 && 'Selecione pelo menos um formador.';
  const faltaCoordenador =
    tentouSalvar && formData.coordenadores.length === 0 && 'Escolha o coordenador responsável pelo evento.';
  const faltaHorario = tentouSalvar && (!formData.inicio || !formData.fim) && 'Preencha a data, o início e o fim.';
  const lookupTiposDaMesmaClasse = useCallback(
    async (q: string): Promise<LookupItem[]> =>
      (await lookupTiposEvento(q)).filter((t) => tipoExigeProjeto(t) !== semProjeto),
    [semProjeto],
  );

  // Regra da compra: o projeto "em espera" some da lista. A de municípios traz também os sem compra
  // para o projeto, marcados (pedido do dono, 03/11/2026: o evento ali vai para aprovação). Quem é
  // isento (superusuário ou a capacidade) recebe tudo do servidor, sem marca. O par já gravado
  // continua como valor, e salvar com o mesmo par segue livre.
  const lookupProjetosElegiveis = useCallback(
    (q: string): Promise<LookupItem[]> => lookupProjetos(q, { com_compra: true }),
    [],
  );
  const projetoId = formData.projeto?.id;
  const projeto2Id = formData.projeto_2?.id;
  // Combo (VIR-17 F): o 2º só pode ser o parceiro do combo do 1º (o servidor filtra). O campo aparece com
  // parceiro, ou com o 2º gravado: o evento antigo com par fora dos combos mostra o que tem e salva sem mexer.
  const lookupProjetosCompativeis = useCallback(
    (q: string): Promise<LookupItem[]> => lookupProjetos(q, { com_compra: true, mesmo_grupo_de: projetoId }),
    [projetoId],
  );
  const temParceiroDeCombo = useTemParceiroDeCombo(lookupProjetosCompativeis, projetoId);
  const lookupMunicipiosElegiveis = useCallback(
    (q: string): Promise<LookupItem[]> =>
      // Sem projeto não há compra a conferir: todo município serve.
      semProjeto
        ? lookupMunicipiosWithFilters({ q })
        : lookupMunicipiosWithFilters({
            q,
            com_compra: true,
            marcar_sem_compra: true,
            projeto_id: projetoId,
            ...(projeto2Id ? { projeto_2_id: projeto2Id } : {}),
          }),
    [projetoId, projeto2Id, semProjeto],
  );
  // A marca vem do município escolhido na lista, ou da reconferência ao trocar o projeto. Só avisa
  // quando o par difere do gravado: salvar com o mesmo par não muda o status.
  const { caps } = useAcesso();
  const dispensaCompra = caps.canCreateSolicitationWithoutPurchase;
  const noGoogle = solicitacao !== null && publicadoNoGoogle(solicitacao);
  // O link para publicar segue a policy da rota de publicação.
  const abrePublicacao = caps.canPublishSetorSolicitacao || caps.canCreateSolicitationWithoutProject;
  // Evento sem projeto de quem publica o próprio: os textos dizem o que fazer, em vez de "peça a quem publica".
  const publicaOProprio = semProjeto && abrePublicacao && solicitacao?.pode_tirar_do_google === true;
  const parDiferente =
    solicitacao !== null &&
    !semProjeto &&
    (formData.municipio?.id !== solicitacao.municipio ||
      idsDosProjetos(formData.projeto?.id, formData.projeto_2?.id) !==
        idsDosProjetos(solicitacao.projeto, solicitacao.projeto_2));
  // Projeto em espera: o servidor recusa o par novo (não vai para aprovação), e a tela diz isso.
  const emEspera = parDiferente && formData.municipio?.projeto_em_espera === true;
  const semCompra = parDiferente && !emEspera && formData.municipio?.sem_compra === true;
  // SUPER aprovada: mudar o que a aprovação aprovou a devolve para aprovação (decisões do dono de 14/10,
  // 03/11 e 04/11/2026). A tela avisa antes do Salvar; o par sem compra ou em espera já tem o aviso dele.
  const voltaParaAprovacao =
    solicitacao?.status === 'aprovado' &&
    !semProjeto &&
    (formData.projeto?.fluxo ?? solicitacao.fluxo) === 'SUPER' &&
    !semCompra &&
    !emEspera &&
    carregado !== null &&
    camposMateriais(formData) !== camposMateriais(carregado);
  // RD-01: virar online com choque também reabre a SUPER aprovada. "Pode": o servidor não reabre quando o
  // outro evento já era online, e a tela não sabe disso.
  const podeVoltarPeloChoque =
    !voltaParaAprovacao &&
    !semProjeto &&
    solicitacao?.status === 'aprovado' &&
    (formData.projeto?.fluxo ?? solicitacao.fluxo) === 'SUPER' &&
    formData.is_online &&
    !solicitacao.is_online &&
    choques.some((c) => c.caso === 'online');
  const descricaoDoSalvar = [
    voltaParaAprovacao && 'edit-volta-aprovacao',
    choques.length > 0 && 'edit-choques',
    podeVoltarPeloChoque && 'edit-choque-volta',
  ]
    .filter(Boolean)
    .join(' ');

  // Trocar o projeto: a marca era do par antigo. Com município escolhido, reconfere o par novo pelo
  // mesmo lookup (só esse município); a resposta só vale se o par ainda é o mesmo.
  // Combo (#2036): tirar o 1º sobe o 2º; trocar o 1º limpa o 2º (ele só vale com o 1º que o escolheu). O 1º só
  // avisa `null` ao sair da caixa vazia (`tiraSoAoSair`): apagar o texto para buscar outro não sobe o 2º.
  const handleProjetoChange = (value: ComboBoxValue | null): void => {
    setErroDaVaga(undefined); // O erro do servidor era do par que estava nas vagas.
    const sobe = !value && formData.projeto_2 ? formData.projeto_2 : null;
    reconferirPar(sobe ?? value, sobe ? null : value?.id === formData.projeto?.id ? formData.projeto_2 : null);
  };
  const handleProjeto2Change = (value: ComboBoxValue | null): void => {
    setErroDaVaga(undefined);
    reconferirPar(formData.projeto, value);
  };

  const reconferirPar = (projeto: ComboBoxValue | null, projeto2: ComboBoxValue | null): void => {
    const municipioId = formData.municipio?.id;
    setFormData({
      ...formData,
      projeto,
      projeto_2: projeto2,
      municipio: formData.municipio && { ...formData.municipio, sem_compra: false, projeto_em_espera: false },
    });
    if (!projeto || municipioId == null) return;
    lookupMunicipiosWithFilters({
      q: '',
      com_compra: true,
      marcar_sem_compra: true,
      projeto_id: projeto.id,
      ...(projeto2 ? { projeto_2_id: projeto2.id } : {}),
      municipio_id: municipioId,
    })
      .then(([item]) => {
        setFormData(prev =>
          prev.projeto?.id === projeto.id && prev.projeto_2?.id === projeto2?.id && prev.municipio?.id === municipioId
            ? {
                ...prev,
                municipio: {
                  ...prev.municipio,
                  sem_compra: item?.['sem_compra'] === true,
                  projeto_em_espera: item?.['projeto_em_espera'] === true,
                },
              }
            : prev,
        );
      })
      .catch((err: unknown) => logger.warn('Não foi possível reconferir a compra do par:', err));
  };

  // "Você pretende avaliar o formador?" só quando a gerência do projeto pergunta e há formador
  // avaliável na lista (mesma regra do backend, decisão do dono de 05/10/2026).
  const formadoresAvaliaveis = formData.formadores.filter(f => f.avaliavel);
  const perguntaAvaliar = formData.projeto?.pergunta_avaliar_formador !== false && formadoresAvaliaveis.length > 0;
  // Resposta obrigatória (mesma regra do backend): quem já respondeu, ou evento em que a pergunta
  // passa a valer agora. Só o evento antigo (pergunta já valia, sem resposta) segue "Não informado".
  const avaliarAplicavaAoCarregar =
    solicitacao !== null &&
    solicitacao.projeto_pergunta_avaliar_formador !== false &&
    (solicitacao.avaliaveis_ids ?? []).length > 0;
  const avaliarObrigatoria =
    perguntaAvaliar && (solicitacao?.pretende_avaliar_formador != null || !avaliarAplicavaAoCarregar);
  const faltaAcompanha =
    tentouSalvar && acompanha === null && 'Responda se o coordenador responsável vai acompanhar o evento.';
  const faltaAvaliar =
    tentouSalvar && avaliarObrigatoria && formData.pretendeAvaliar === null && 'Informe se você pretende avaliar o formador.';
  const faltaAvaliado = tentouSalvar && formData.formadorAvaliado === null && 'Escolha o formador que você pretende avaliar.';

  // CON-09 (a regra do servidor): o "Nº da formação" é obrigatório no evento de formação (marca do servidor) que
  // ainda não terminou. Trocar o tipo ou a data reconfere o número que já mostra erro.
  const numeroObrigatorio =
    numeroDaFormacaoObrigatorio(formData.tipoEvento) && (!formData.fim || !dayjs(formData.fim).isBefore(dayjs()));
  useEffect(() => {
    if (form.getFieldError('encontro').length > 0) form.validateFields(['encontro']).catch(() => undefined);
  }, [numeroObrigatorio, form]);

  // Trocar o 1º coordenador troca o responsável: a resposta de acompanhar era do anterior e é apagada.
  const handleCoordenadoresChange = (value: CoordenadorItem[]): void => {
    setFormData(prev => ({
      ...prev,
      coordenadores: value,
      coordenadorAcompanha: value[0]?.id === prev.coordenadores[0]?.id ? prev.coordenadorAcompanha : null,
    }));
  };

  // Trocar a lista de formadores: se o escolhido para avaliação saiu, a escolha é limpa.
  const handleFormadoresChange = (value: FormadorType[]): void => {
    setFormData(prev => ({
      ...prev,
      formadores: value,
      formadorAvaliado: value.some(f => f.avaliavel && f.id === prev.formadorAvaliado) ? prev.formadorAvaliado : null,
      coordenadorAcompanha: acompanhaAoMudarFormadores(prev, value),
    }));
  };

  // Submit
  const handleSubmit = async (): Promise<void> => {
    setSaving(true);
    setTentouSalvar(true);
    try {
      // Validações
      if (!formData.inicio || !formData.fim) {
        message.error('Por favor, selecione data/hora de início e fim');
        setSaving(false);
        return;
      }

      if (!formData.municipio) {
        message.error('Por favor, selecione um município');
        setSaving(false);
        return;
      }

      // Evento sem projeto: só tipo, município, horário, segmento, observações e online. O setor e quem participa
      // (só quem criou) não mudam por aqui.
      if (semProjeto) {
        if (!formData.tipoEvento) {
          message.error('Por favor, selecione um tipo de evento');
          setSaving(false);
          return;
        }
        const chavesDoEvento = choques.map((c) => c.chave).filter((chave) => confirmadas.has(chave));
        const payloadSemProjeto = {
          municipio: formData.municipio.id,
          tipo_evento: formData.tipoEvento.id,
          inicio: dayjs(formData.inicio).utc().format(),
          fim: dayjs(formData.fim).utc().format(),
          segmento: formData.segmento || null,
          observacoes: optionalText(formData.observacoes),
          is_online: !!formData.is_online,
        };
        const salva = chavesDoEvento.length
          ? await updateSolicitacao(Number(id), payloadSemProjeto, chavesDoEvento)
          : await updateSolicitacao(Number(id), payloadSemProjeto);
        if (salva.atualizacao_pendente) {
          const quando = publicaOProprio ? 'você atualizar em Publicar na agenda' : `${QUEM_PUBLICA} confirmar`;
          message.success(`Solicitação salva. A agenda do Google muda quando ${quando}.`, 8);
        } else {
          message.success('Solicitação atualizada com sucesso!');
        }
        sairDepoisDeSalvar();
        return;
      }

      if (!formData.projeto) {
        message.error('Por favor, selecione um projeto');
        setSaving(false);
        return;
      }

      if (!formData.tipoEvento) {
        message.error('Por favor, selecione um tipo de evento');
        setSaving(false);
        return;
      }

      // CON-09: o "Nº da formação" (obrigatório no evento de formação que não terminou). O erro fica no campo.
      const erroDoNumero = await form
        .validateFields(['encontro'])
        .then(() => null)
        .catch((err: { errorFields?: Array<{ errors: string[] }> }) => err.errorFields?.[0]?.errors[0] ?? MSG_NUMERO_DA_FORMACAO);
      if (erroDoNumero) {
        message.error(erroDoNumero);
        form.scrollToField('encontro', { block: 'center', focus: true });
        setSaving(false);
        return;
      }

      // Garantir que formadores é um array
      const formadores = Array.isArray(formData.formadores) ? formData.formadores : [];

      if (formadores.length === 0 && !formadorOpcional) {
        message.error('Por favor, selecione pelo menos um formador');
        setSaving(false);
        return;
      }

      // A API não deixa esvaziar o responsável (no evento antigo sem `coordenador`, é quem criou).
      const [responsavel, ...demaisCoordenadores] = formData.coordenadores;
      if (!responsavel) {
        message.error('Escolha o coordenador responsável pelo evento.');
        setSaving(false);
        return;
      }

      if (acompanha === null) {
        message.error('Responda se o coordenador responsável vai acompanhar o evento.');
        setSaving(false);
        return;
      }

      if (avaliarObrigatoria && formData.pretendeAvaliar === null) {
        message.error('Informe se você pretende avaliar o formador neste evento.');
        setSaving(false);
        return;
      }

      if (perguntaAvaliar && formData.pretendeAvaliar === true && formData.formadorAvaliado === null) {
        message.error('Escolha qual formador você pretende avaliar.');
        setSaving(false);
        return;
      }

      const payload = {
        municipio: formData.municipio.id,
        projeto: formData.projeto.id,
        // Combo (#2036): manda o 2º quando há ou havia um (null tira); o evento de um projeto não o manda.
        ...((formData.projeto_2 || solicitacao?.projeto_2) && { projeto_2: formData.projeto_2?.id ?? null }),
        tipo_evento: formData.tipoEvento.id,
        inicio: dayjs(formData.inicio).utc().format(),
        fim: dayjs(formData.fim).utc().format(),
        encontro: formData.encontro || null,
        segmento: formData.segmento || null,
        observacoes: optionalText(formData.observacoes),
        is_online: !!formData.is_online,
        // O 1º da caixa é o responsável (trocar o 1º troca o responsável; a API confere a gerência). O
        // evento antigo sem `coordenador` salvo sem trocar o 1º segue sem (o backend já usa quem criou).
        ...((solicitacao?.coordenador || (solicitacao && responsavel.id !== responsavelEfetivoDe(solicitacao))) && {
          coordenador: responsavel.id,
        }),
        coordenador_acompanha: acompanha,
        // Pergunta que não se aplica: a resposta não vai (a gravada fica; o backend recusa
        // apagá-la e recusa tirar da lista o formador escolhido).
        ...(perguntaAvaliar && {
          pretende_avaliar_formador: formData.pretendeAvaliar,
          formador_avaliado: formData.pretendeAvaliar === true ? formData.formadorAvaliado : null,
        }),
        extra_participants: {
          formador_ids: formadores.map(f => f.id),
          coord_acompanha_ids: demaisCoordenadores.map(c => c.id),
        },
      };

      const chaves = choques.map((c) => c.chave).filter((chave) => confirmadas.has(chave));
      const atualizada = chaves.length
        ? await updateSolicitacao(Number(id), payload, chaves)
        : await updateSolicitacao(Number(id), payload);
      // A reprovada por pessoa: salvar corrige, e o reenvio a devolve para aprovação.
      if (solicitacao?.status === 'reprovado') {
        try {
          await reenviarSolicitacao(Number(id), chaves);
        } catch (erroDoReenvio) {
          // As alterações já foram gravadas: a página segue aberta para tentar de novo, e sair não perde nada.
          setCarregado(formData);
          message.error(`As alterações foram salvas, mas o reenvio para aprovação falhou: ${(erroDoReenvio as Error).message}`);
          return;
        }
        message.success('Solicitação corrigida e reenviada para aprovação.');
        sairDepoisDeSalvar();
        return;
      }
      // RD-01: virar online com choque confirmado manda a SUPER aprovada para aprovação.
      const virouOnlineComChoque = chaves.length > 0 && !!formData.is_online && !solicitacao?.is_online;
      // Decisão do dono (14/10/2026): o backend devolve a SUPER aprovada para pendente quando
      // muda data, horário, município, projeto, formadores, coordenadores (03/11/2026) ou o responsável que acompanha (04/11/2026). A tela só
      // avisa o que a API fez.
      // Par novo sem compra (pedido do dono, 03/11/2026): volta para aprovação em qualquer fluxo. A
      // mensagem segue a marca do par escolhido na tela (`semCompra`: par diferente do gravado e marcado).
      if (solicitacao?.status === 'aprovado' && atualizada.status === 'pendente') {
        message.warning(
          virouOnlineComChoque && !voltaParaAprovacao
            ? 'Solicitação atualizada. Online com choque de horário: o evento voltou para aprovação.'
            : !dispensaCompra && semCompra
            ? 'Solicitação atualizada. Sem compra neste município para este projeto: o evento voltou para aprovação.'
            : 'Solicitação atualizada. A mudança de data, horário, município, projeto, formadores, coordenadores ou da resposta "vai acompanhar?" voltou o evento para aprovação.',
        );
      } else if (atualizada.atualizacao_pendente) {
        message.success(
          `Solicitação salva. A agenda do Google muda quando ${QUEM_PUBLICA} confirmar.`,
          8,
        );
      } else {
        message.success('Solicitação atualizada com sucesso!');
      }
      sairDepoisDeSalvar();
    } catch (err) {
      logger.error('Erro ao atualizar solicitação:', err);
      const apiErr = err as ApiErrorResponse;

      // Tratar erros específicos do backend. O motivo vem no `detail` (403) ou no campo (400,
      // ex.: `errors.projeto` ao mover para fora do escopo da aprovadora — regra do dono, 30/09).
      const data = apiErr.response?.data;
      // Vários campos podem ser recusados juntos, às vezes com a mesma frase: cada uma aparece uma vez.
      const motivosDosCampos = [
        ...new Set(
          Object.values(data?.errors ?? {})
            .flat()
            .filter((texto): texto is string => typeof texto === 'string'),
        ),
      ].join(' ');
      // A recusa do número (CON-09) vai também ao campo, onde o leitor de tela a encontra.
      const errosDoNumero = data?.errors?.['encontro'];
      if (Array.isArray(errosDoNumero)) {
        form.setFields([{ name: 'encontro', errors: errosDoNumero.filter((texto): texto is string => typeof texto === 'string') }]);
      }
      // A recusa do 2º projeto (o combo, o grupo, a compra) vai também ao campo Combo.
      const errosDoCombo = data?.errors?.['projeto_2'];
      setErroDaVaga(
        Array.isArray(errosDoCombo) ? errosDoCombo.find((texto): texto is string => typeof texto === 'string') : undefined,
      );
      const alertas = data?.code === 'alertas_a_confirmar' ? data.errors?.['alertas'] : undefined;
      setRecusa(Array.isArray(alertas) ? { alertas: alertas as AlertaDeChoque[], dados: formData } : null);
      // Toda recusa volta com a caixa desmarcada: nada é aceito sem ser visto de novo.
      setConfirmadas(new Set());
      if (Array.isArray(alertas)) {
        // A caixa de confirmação é o aviso: sem toast.
      } else if (data?.code === 'availability_conflict' && data.detail) {
        // Conflito de agenda: o motivo está no `detail`. `errors` traz objetos e os e-mails dos
        // convidados externos (`skipped_guests`), que não são a mensagem.
        message.error(data.detail);
      } else if (data?.non_field_errors) {
        message.error(data.non_field_errors[0]);
      } else if (apiErr.response?.status === 403) {
        message.error(data?.detail || 'Você não tem permissão para editar esta solicitação.');
      } else if (apiErr.response?.status === 400 && motivosDosCampos) {
        // As frases do evento no Google dizem o que fazer e são longas: ficam mais tempo na tela.
        if (noGoogle) message.error(motivosDosCampos, 10);
        else message.error(motivosDosCampos);
      } else {
        message.error('Erro ao atualizar solicitação. Verifique os dados e tente novamente.');
      }
    } finally {
      setSaving(false);
    }
  };

  // Estados de loading e erro
  if (loading) {
    return (
      <div className="p-6 max-w-4xl mx-auto flex justify-center items-center min-h-96">
        <Spin size="large" tip="Carregando solicitação..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <Result
          status="error"
          title="Erro ao carregar"
          subTitle={error}
          extra={[
            <Button key="back" onClick={() => navigate(voltarPara)}>
              Voltar para Meus Eventos
            </Button>,
          ]}
        />
      </div>
    );
  }

  // Verificar se pode editar
  const trava = solicitacao && travaDaEdicao(solicitacao);

  if (trava) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <Card>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate(voltarPara)}
            className="mb-4"
          >
            Voltar
          </Button>

          <Result
            status="warning"
            icon={trava.publicado ? <CalendarOutlined /> : <StopOutlined />}
            title={trava.titulo}
            subTitle={trava.texto}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <Card>
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(voltarPara)}
          className="mb-4"
        >
          Voltar
        </Button>

        <Title level={2} className="mb-2">Editar Solicitação #{id}</Title>
        <Text type="secondary">
          Status: <strong>{solicitacao && (ROTULO_DO_STATUS[solicitacao.status] ?? solicitacao.status)}</strong>
          {solicitacao?.gcal_status && solicitacao.gcal_status !== ('NONE' as GCalStatus) && (
            <> | Google Agenda: <strong>{ROTULO_DO_GCAL[solicitacao.gcal_status] ?? solicitacao.gcal_status}</strong></>
          )}
        </Text>
        {solicitacao?.pode_publicar && abrePublicacao ? (
          <p className="mb-0 mt-2">
            <LinkPublicarNoGoogle />
          </p>
        ) : null}

        {noGoogle && (
          <Alert
            message="Este evento está no Google Agenda"
            description={
              publicaOProprio
                ? 'Depois de salvar, atualize a agenda em Publicar na agenda. Para mudar um campo travado, tire o evento só do Google lá.'
                : `Depois de salvar, ${QUEM_PUBLICA} atualiza a agenda. Para mudar um campo travado, peça a um deles que tire o evento só do Google.`
            }
            type="info"
            showIcon
            className="mt-4"
          />
        )}

        {solicitacao?.status === 'reprovado' && (
          <Alert
            id="edit-reprovada"
            type="warning"
            showIcon
            role="status"
            message="Esta solicitação foi reprovada. Corrija e reenvie para aprovação."
            description={
              solicitacao.motivo_reprovacao ? (
                <>
                  <strong>Motivo:</strong>{' '}
                  <span className="whitespace-pre-wrap break-words">{solicitacao.motivo_reprovacao}</span>
                </>
              ) : (
                'A reprovação não trouxe um motivo escrito.'
              )
            }
            className="mt-4"
          />
        )}

        <Form form={form} layout="vertical" autoComplete="off" className="mt-6">
          {!semProjeto && (
          <Form.Item
            label="Projeto"
            htmlFor="edit-projeto"
            required
            {...erroDoCampo('edit-projeto', faltaProjeto)}
            extra={noGoogle ? <span id="edit-projeto-travado">{MOTIVO_TRAVADO}</span> : undefined}
          >
            <ComboBox
              id="edit-projeto"
              disabled={noGoogle}
              {...descritoPor(faltaProjeto && 'edit-projeto-erro', noGoogle && 'edit-projeto-travado')}
              aria-invalid={!!faltaProjeto}
              lookupFunction={lookupProjetosElegiveis}
              onChange={handleProjetoChange}
              value={formData.projeto as unknown as { id: ID; label: string; [key: string]: unknown } | null}
              placeholder="Busque ou selecione um projeto"
              // Só com 2º a caixa vazia espera a saída (o 2º sobe). Sem 2º, o Combo some enquanto ela digita, não
              // no Tab que ia para ele.
              tiraSoAoSair={!!formData.projeto_2}
            />
          </Form.Item>
          )}

          {/* Combo (#2036; VIR-17 F, decisão do dono de 02/12/2026): os dois projetos juntos, sem principal, só nos
              combos. Sem `name`, o antd não liga a ajuda nem o erro ao campo: os ids vão no aria-describedby. */}
          {formData.projeto && (formData.projeto_2 || (!noGoogle && temParceiroDeCombo)) && (
            <Form.Item
              label="Combo"
              htmlFor="edit-projeto-2"
              validateStatus={erroDaVaga ? 'error' : ''}
              help={erroDaVaga && <span id="edit-projeto-2-erro">{erroDaVaga}</span>}
              extra={<span id="edit-projeto-2-explica">{noGoogle ? MOTIVO_TRAVADO : AJUDA_DO_COMBO}</span>}
            >
              <ComboBox
                id="edit-projeto-2"
                disabled={noGoogle}
                aria-describedby={`${erroDaVaga ? 'edit-projeto-2-erro ' : ''}edit-projeto-2-explica`}
                aria-invalid={!!erroDaVaga}
                lookupFunction={lookupProjetosCompativeis}
                onChange={handleProjeto2Change}
                value={formData.projeto_2 as LookupItem | null}
                placeholder="Opcional: o outro projeto do combo"
                // Sem parceiro, só o valor gravado mantém o campo à vista: o `null` a cada caixa vazia o
                // tiraria da tela com o foco dentro.
                tiraSoAoSair
              />
            </Form.Item>
          )}

          {/* Evento sem projeto: o setor é de quem criou e não muda por aqui. Campo só de leitura, com o rótulo
              ligado a ele: o leitor de tela diz "Setor, ..., somente leitura". */}
          {semProjeto && (
            <Form.Item label="Setor" htmlFor="edit-setor">
              <Input id="edit-setor" readOnly value={solicitacao?.gerencia_nome || '-'} />
            </Form.Item>
          )}

          <Form.Item
            label="Tipo de Evento"
            htmlFor="edit-tipo-evento"
            required
            {...erroDoCampo('edit-tipo-evento', faltaTipo)}
            extra={noGoogle ? <span id="edit-tipo-travado">{MOTIVO_TRAVADO}</span> : undefined}
          >
            <ComboBox
              id="edit-tipo-evento"
              disabled={noGoogle}
              {...descritoPor(faltaTipo && 'edit-tipo-evento-erro', noGoogle && 'edit-tipo-travado')}
              aria-invalid={!!faltaTipo}
              lookupFunction={lookupTiposDaMesmaClasse}
              onChange={(value: ComboBoxValue | null) => setFormData({ ...formData, tipoEvento: value })}
              value={formData.tipoEvento as unknown as { id: ID; label: string; [key: string]: unknown } | null}
              placeholder="Busque ou selecione um tipo de evento"
            />
          </Form.Item>

          <Form.Item
            label="Município"
            htmlFor="edit-municipio"
            required
            {...erroDoCampo('edit-municipio', faltaMunicipio)}
            extra={
              noGoogle ? (
                <span id="edit-municipio-travado">{MOTIVO_TRAVADO}</span>
              ) : emEspera ? (
                <Alert id="edit-municipio-sem-compra" type="error" showIcon role="none" message={MSG_PROJETO_EM_ESPERA} />
              ) : semCompra ? (
                <Alert id="edit-municipio-sem-compra" type="warning" showIcon role="none" message={AVISO_SEM_COMPRA} />
              ) : undefined
            }
          >
            <ComboBox
              id="edit-municipio"
              disabled={noGoogle}
              lookupFunction={lookupMunicipiosElegiveis}
              renderOption={semProjeto ? undefined : opcaoDoMunicipio}
              {...descritoPor(
                faltaMunicipio && 'edit-municipio-erro',
                noGoogle ? 'edit-municipio-travado' : (semCompra || emEspera) && 'edit-municipio-sem-compra',
              )}
              aria-invalid={!!faltaMunicipio}
              onChange={(value: ComboBoxValue | null) => setFormData({ ...formData, municipio: value })}
              value={formData.municipio as unknown as { id: ID; label: string; [key: string]: unknown } | null}
              placeholder="Busque ou selecione um município"
            />
          </Form.Item>

          {!semProjeto && (<>
          <Form.Item
            label="Formadores"
            htmlFor="edit-formadores"
            required={!formadorOpcional}
            {...erroDoCampo('edit-formadores', faltaFormador)}
            {...(ajudaDosFormadores && { extra: <span id="edit-formadores-explica">{ajudaDosFormadores}</span> })}
          >
            <FormadoresPicker
              id="edit-formadores"
              {...descritoPor(
                faltaFormador && 'edit-formadores-erro',
                ajudaDosFormadores && 'edit-formadores-explica',
              )}
              aria-invalid={!!faltaFormador}
              value={formData.formadores}
              onChange={handleFormadoresChange}
              projetoId={projetoId}
            />
          </Form.Item>

          {/* Decisões do dono (03/11/2026): a caixa única da criação. O 1º é o responsável; os demais ocupam
              a agenda e recebem o convite. */}
          <Form.Item
            label="Coordenador(es)"
            htmlFor="edit-coordenadores"
            required
            {...erroDoCampo('edit-coordenadores', faltaCoordenador)}
            extra={<span id="edit-coordenadores-explica">O 1º escolhido é o coordenador responsável.</span>}
          >
            <CoordenadoresPicker
              id="edit-coordenadores"
              {...descritoPor(faltaCoordenador && 'edit-coordenadores-erro', 'edit-coordenadores-explica')}
              aria-invalid={!!faltaCoordenador}
              value={formData.coordenadores}
              onChange={handleCoordenadoresChange}
              projetoId={projetoId}
            />
          </Form.Item>

          <Form.Item
            label={<span id="edit-pergunta-acompanha">O coordenador responsável vai acompanhar o evento?</span>}
            required
            {...erroDoCampo('edit-acompanha', faltaAcompanha)}
          >
            <Radio.Group
              // role e aria-* vão ao <div> do grupo (o tipo do antd não declara role)
              {...{ role: 'radiogroup' }}
              aria-labelledby="edit-pergunta-acompanha"
              {...descritoPor(faltaAcompanha && 'edit-acompanha-erro')}
              name="coordenador_acompanha"
              options={SIM_NAO}
              value={acompanha}
              onChange={(e: RadioChangeEvent) =>
                setFormData(prev => ({ ...prev, coordenadorAcompanha: e.target.value as boolean }))
              }
            />
          </Form.Item>

          {perguntaAvaliar && (
            <Form.Item
              label={<span id="edit-pergunta-avaliar">Você pretende avaliar o formador nesse evento?</span>}
              required={avaliarObrigatoria}
              {...erroDoCampo('edit-avaliar', faltaAvaliar)}
              extra={formData.pretendeAvaliar === null && !avaliarObrigatoria ? 'Não informado' : undefined}
            >
              <Radio.Group
                {...{ role: 'radiogroup' }}
                aria-labelledby="edit-pergunta-avaliar"
                {...descritoPor(faltaAvaliar && 'edit-avaliar-erro')}
                name="pretende_avaliar_formador"
                options={SIM_NAO}
                value={formData.pretendeAvaliar}
                onChange={(e: RadioChangeEvent) =>
                  setFormData(prev => ({ ...prev, pretendeAvaliar: e.target.value as boolean }))
                }
              />
            </Form.Item>
          )}

          {perguntaAvaliar && formData.pretendeAvaliar === true && (
            <Form.Item
              label="Qual formador você pretende avaliar?"
              htmlFor="edit-formador-avaliado"
              required
              {...erroDoCampo('edit-formador-avaliado', faltaAvaliado)}
            >
              <Select
                id="edit-formador-avaliado"
                {...descritoPor(faltaAvaliado && 'edit-formador-avaliado-erro')}
                placeholder="Escolha um formador"
                {...(formData.formadorAvaliado !== null && { value: formData.formadorAvaliado })}
                options={formadoresAvaliaveis.map(f => ({ value: f.id, label: f.label }))}
                onChange={(value: ID) => setFormData(prev => ({ ...prev, formadorAvaliado: value }))}
              />
            </Form.Item>
          )}
          </>)}

          <DateTimeRange
            value={rangeValue}
            onChange={handleRangeChange as unknown as (value: { date?: string | null; start?: string | null; end?: string | null }) => void}
            motivoDaDataTravada={noGoogle ? MOTIVO_DATA_TRAVADA : undefined}
            obrigatorio
            erro={faltaHorario || null}
          />

          {!semProjeto && (
          <Form.Item
            label="Nº da formação"
            name="encontro"
            rules={[
              { required: numeroObrigatorio, whitespace: numeroObrigatorio, message: MSG_NUMERO_DA_FORMACAO },
              { max: 100, message: 'Máximo 100 caracteres' },
            ]}
            extra={numeroObrigatorio ? 'Obrigatório neste tipo de evento. Só o número (ex.: 4).' : undefined}
          >
            <Input
              placeholder="Ex: 4"
              value={formData.encontro}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, encontro: e.target.value })}
            />
          </Form.Item>
          )}

          <Form.Item
            label="Segmento"
            name="segmento"
            rules={[{ max: 100, message: 'Máximo 100 caracteres' }]}
            // O evento sem projeto tem título próprio: o servidor não manda o segmento para o título nem para a descrição.
            extra={semProjeto ? AJUDA_DO_SEGMENTO_SEM_PROJETO : 'Aparece no título do evento no Google.'}
          >
            <Input
              placeholder="Ex: Fundamental I, Fundamental II"
              value={formData.segmento}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, segmento: e.target.value })}
            />
          </Form.Item>

          <Form.Item
            label="Observações"
            name="observacoes"
            rules={[{ max: 5000, message: 'Máximo 5000 caracteres' }]}
          >
            <TextArea
              rows={4}
              placeholder="Observações adicionais sobre o evento"
              value={formData.observacoes}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setFormData({ ...formData, observacoes: e.target.value })}
            />
          </Form.Item>

          <Form.Item
            name="is_online"
            valuePropName="checked"
            extra={
              noGoogle
                ? MOTIVO_TRAVADO
                : formData.is_online
                  ? 'Link do Google Meet será gerado automaticamente após publicação do evento no calendário.'
                  : 'Evento presencial: nenhum link de reunião será gerado.'
            }
          >
            <Checkbox
              disabled={noGoogle}
              checked={formData.is_online}
              onChange={(e: CheckboxChangeEvent) => setFormData({ ...formData, is_online: e.target.checked })}
            >
              Evento online (Google Meet)
            </Checkbox>
          </Form.Item>

          {voltaParaAprovacao && (
            <Alert
              id="edit-volta-aprovacao"
              type="warning"
              showIcon
              role="status"
              message={
                noGoogle
                  ? 'Esta mudança voltaria o evento para aprovação e não será salva, porque ele está no Google Agenda.'
                  : 'Esta mudança volta o evento para aprovação.'
              }
              className="mb-4"
            />
          )}

          <PendentesDeAprovacao pendentes={pendentes} />

          <div ref={blocoDosChoques}>
            <ChoqueAConfirmar
              alertas={choques}
              confirmadas={confirmadas}
              onConfirmar={(chaves, sim) => setConfirmadas(new Set(sim ? chaves : []))}
              id="edit-choques"
            />
          </div>

          {podeVoltarPeloChoque && (
            <Alert
              id="edit-choque-volta"
              type="warning"
              showIcon
              role="status"
              message="Ao salvar, o evento pode voltar para aprovação."
              className="mb-4"
            />
          )}

          <div className="flex flex-wrap gap-2 justify-end">
            <Button onClick={() => navigate(voltarPara)}>
              Voltar sem salvar
            </Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              onClick={handleSubmit}
              loading={saving}
              disabled={faltaConfirmar}
              aria-describedby={descricaoDoSalvar || undefined}
            >
              {solicitacao?.status === 'reprovado'
                ? choques.length > 0 ? 'Salvar e reenviar mesmo assim' : 'Salvar e reenviar para aprovação'
                : choques.length > 0 ? 'Salvar mesmo assim' : 'Salvar Alterações'}
            </Button>
          </div>
        </Form>
      </Card>

      {/* Ação destrutiva: começa em "Continuar editando" (ux-principios). Com o envio em curso, sair não o cancela. */}
      <Modal
        open={bloqueio.state === 'blocked'}
        title={saving ? 'As mudanças estão sendo salvas' : 'Sair sem salvar?'}
        okText="Sair e descartar"
        okButtonProps={{ danger: true, disabled: saving }}
        cancelText="Continuar editando"
        cancelButtonProps={{ id: 'edit-continuar' }}
        afterOpenChange={(aberta) => {
          if (aberta) document.getElementById('edit-continuar')?.focus();
        }}
        destroyOnHidden
        onOk={() => bloqueio.proceed?.()}
        onCancel={() => bloqueio.reset?.()}
      >
        {saving ? 'Sair agora não cancela o envio. Espere a resposta.' : 'O que você mudou será perdido.'}
      </Modal>
    </div>
  );
}
