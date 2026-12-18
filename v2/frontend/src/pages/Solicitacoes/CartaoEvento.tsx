/**
 * CartaoEvento — um evento da Nova Solicitação, com os campos lado a lado (decisão do dono, 28/10/2026).
 *
 * Linha 1: Tipo de Evento | Projeto | Nº da formação | Município. O tipo vem primeiro porque diz se o evento leva
 * projeto; no evento sem projeto (17/12/2026) saem o projeto e o Nº da formação, e o setor ocupa o lugar do projeto
 * quando a pessoa tem mais de um (com um só, a tela diz de qual é). Depois, os horários
 * (`HorarioDoEvento`: Data | Início | Fim; Formadores | Coordenador(es), com "vai
 * acompanhar?"; a pergunta de avaliar o formador) e "+ horário" (decisão do dono, 03/11/2026: cada
 * horário vira um evento separado no Google; o que fica fora dos horários se preenche uma vez). Por
 * fim, Segmento | Evento online, e Observações, sempre à vista (14/12/2026; sem os campos livres Tipo e
 * Local do Evento desde 17/12/2026).
 * No celular os campos empilham; nenhuma linha passa da largura da tela.
 *
 * Controlado: os dados vêm da página (`dados`) e cada mudança volta por `onChange` (o que é do
 * evento) ou `onChangeHorario`. O Form do antd do cartão (nome `evento-<chave>`, que prefixa os ids)
 * tem os campos do evento; cada horário tem o seu. A página confere o cartão pelo `ref` (`validar`,
 * `focarTitulo`, `focarData`) e devolve a ele o que o servidor recusou no envio do lote, por horário
 * (`errosDoLote`): erro de campo vai ao campo (do evento ou do horário), conflito de agenda ao alerta
 * do horário e o resto ao topo do cartão. A página tira esse erro quando qualquer evento muda, menos o
 * conflito de agenda, que sai quando muda o horário, o município ou quem participa de algum evento.
 */

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type ReactNode,
  type Ref,
} from 'react';
// antd - direct imports for tree-shaking (Issue #424)
import Button from 'antd/es/button';
import Form from 'antd/es/form';
import Input from 'antd/es/input';
import Alert from 'antd/es/alert';
import Checkbox from 'antd/es/checkbox';
import type { CheckboxChangeEvent } from 'antd/es/checkbox';
import Modal from 'antd/es/modal';
import Select, { type RefSelectProps } from 'antd/es/select';
import theme from 'antd/es/theme';
import Typography from 'antd/es/typography';
// icons - direct imports for tree-shaking (Issue #425)
import ExclamationCircleOutlined from '@ant-design/icons/ExclamationCircleOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

import { lookupMunicipiosWithFilters, lookupProjetos, type LookupItem } from '../../api/lookup';
import ComboBox from '../../components/ComboBox';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import logger from '../../utils/logger';
import type { ID } from '../../types';
import type { ErroDoEventoNoLote, EventoAnterior } from '../../api/solicitacoes';
import EventosAnterioresModal from './EventosAnterioresModal';
import HorarioDoEvento, { type ErrosDoHorario, type HorarioDoEventoHandle, type Problema } from './HorarioDoEvento';
import {
  AVISO_SEM_COMPRA,
  avisoDaTrocaDeTipo,
  avisoDoSetor,
  ehSemProjetoDoCartao,
  estaEmBranco,
  eventoDoHorario,
  motivoDoSetor,
  MSG_NUMERO_DA_FORMACAO,
  numeroDaFormacaoObrigatorio,
  opcaoDoMunicipio,
  ORDEM_DO_CARTAO,
  ORDEM_DO_HORARIO,
  perguntaAvaliarDo,
  separarErrosDoServidor,
  TEXTO_DO_LIMITE,
  tipoEhOnline,
  type ComboBoxValue,
  type FormDataType,
  type Horario,
  type QuemCria,
  type SetoresDoEvento,
} from './evento';
import {
  cargaDoEventoAnterior,
  dataDoEvento,
  resumoDasPessoas,
  responsavelFicouDeFora,
  textosDeQuemFicouDeFora,
} from './eventoAnterior';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.tz.setDefault('America/Fortaleza');

const { TextArea } = Input;
const { Title } = Typography;

/** Ordem dos campos do evento na tela (a do resumo e a do foco). */
const ORDEM_DA_TELA = ORDEM_DO_CARTAO;

/** O evento de tipo sem projeto não tem estes campos na tela: o erro do servidor neles vai ao topo do cartão. */
const CAMPOS_DO_EVENTO_COM_PROJETO = [
  'projeto',
  'encontro',
  'formadores',
  'coordenadores',
  'coordenadorAcompanha',
  'pretendeAvaliar',
  'formadorAvaliado',
];

/** Um motivo de o evento não poder ser criado: de um horário (a chave dele) ou do evento (null). */
export interface MotivoDoCartao {
  horario: number | null;
  texto: string;
}

/** O que o servidor recusou no cartão: o que é do evento (campos e topo) e o que é de cada horário. */
interface ErrosDoCartao {
  campos: Record<string, string[]>;
  topo: string[];
  porHorario: Record<number, ErrosDoHorario>;
}

/** O que a página pede ao cartão. */
export interface CartaoEventoHandle {
  /**
   * Confere os campos do evento e os de cada horário. Com `focar`, leva o foco ao primeiro problema.
   * Devolve os motivos na ordem da tela; vazio = pode enviar.
   */
  validar: (opcoes: { focar: boolean }) => Promise<MotivoDoCartao[]>;
  /**
   * Leva o foco ao título do cartão ("Evento N") ou, com `horario` e mais de um horário no cartão, ao
   * subtítulo dele ("Horário 2").
   */
  focarTitulo: (horario?: number | null) => void;
  /** Leva o foco ao campo Data do horário (depois do "+ horário"). */
  focarData: (horario: number) => void;
}

export interface CartaoEventoProps {
  /** Identidade estável do evento na página (ids e React key). */
  chave: number;
  /** Número visível ("Evento 1"). */
  numero: number;
  dados: FormDataType;
  onChange: (chave: number, parcial: Partial<FormDataType>) => void;
  onChangeHorario: (chave: number, chaveDoHorario: number, parcial: Partial<Horario>) => void;
  /** "+ horário" e "Remover horário": a página guarda as chaves e o limite de eventos por envio. */
  onAdicionarHorario: (chave: number) => void;
  onRemoverHorario: (chave: number, chaveDoHorario: number) => void;
  /** O envio chegou ao limite de eventos (cada horário conta um): "+ horário" desabilita e diz o porquê. */
  noLimite: boolean;
  /** Quem cria (do /me): é o responsável quando o projeto aceita o vazio. */
  me: QuemCria | null;
  /** Regra da compra: quem tem create_solicitation_without_purchase escolhe projeto e município sem compra. */
  dispensaCompra: boolean;
  /** Os tipos que a pessoa pode criar (com ou sem projeto, conforme as capacidades dela). */
  lookupTipos: (q: string) => Promise<LookupItem[]>;
  /** Os setores onde a pessoa pode criar evento sem projeto e em que pé está a carga (um só: vai sem pergunta; vários: ela escolhe). */
  setoresDoEvento: SetoresDoEvento;
  /** Só pode criar evento sem projeto: o cartão abre já assim, antes de escolher o tipo (os tipos dela são todos sem projeto). */
  soSemProjeto: boolean;
  /** Aviso ao leitor de tela, em região viva educada: a tela trocou os campos ao escolher o tipo. */
  onAvisar: (texto: string) => void;
  /** O que trava o "Criar", por horário: o id do alerta que diz o motivo (para o `aria-describedby`), ou null. */
  onTrava: (chaveDoHorario: number, idDoMotivo: string | null) => void;
  /** Choques de horário confirmados (as chaves) e a caixa "Confirmo que é assim" (RD-01). */
  confirmadas: ReadonlySet<string>;
  onConfirmarChoques: (chaves: string[], confirmado: boolean) => void;
  /** O que o servidor recusou no último envio do lote, por chave do horário (null: nada). */
  errosDoLote: Record<number, ErroDoEventoNoLote> | null;
  /** O evento está no resumo de problemas do topo: o cartão fica vermelho e o título diz "com problema". */
  comProblema: boolean;
  /** Evento extra: "Remover". O primeiro evento não tem. */
  onRemover?: ((chave: number) => void) | undefined;
  /** A região viva da página: o que mudou sem a pessoa ver (o "Carregar de um evento que já aconteceu"). */
  onAnunciar?: ((texto: string) => void) | undefined;
  ref?: Ref<CartaoEventoHandle>;
}

/** O que o "Carregar de um evento que já aconteceu" fez, para a pessoa conferir (fica à vista no cartão). */
interface Carregado {
  titulo: string;
  avisos: string[];
}

export default function CartaoEvento({
  chave,
  numero,
  dados,
  onChange,
  onChangeHorario,
  onAdicionarHorario,
  onRemoverHorario,
  noLimite,
  me,
  dispensaCompra,
  lookupTipos,
  setoresDoEvento,
  soSemProjeto,
  onAvisar,
  onTrava,
  confirmadas,
  onConfirmarChoques,
  errosDoLote,
  comProblema,
  onRemover,
  onAnunciar,
  ref,
}: CartaoEventoProps): JSX.Element {
  const [form] = Form.useForm();
  // O tipo diz se o evento leva projeto. Sem projeto: sem Nº da formação, formadores, responsável nem avaliação,
  // e o município não depende do projeto (17/12/2026).
  const semProjeto = ehSemProjetoDoCartao(dados, soSemProjeto);
  const setorUnico = semProjeto && setoresDoEvento.lista.length === 1 ? setoresDoEvento.lista[0] : undefined;
  const escolheOSetor = semProjeto && !setorUnico;
  const campoDoSetor = useRef<RefSelectProps>(null);
  // O campo do setor (ou a frase, com um só) para quando o Select não recebe o foco.
  const blocoDoSetor = useRef<HTMLDivElement>(null);
  const fraseDoSetor = useRef<HTMLParagraphElement>(null);
  // "Tentar de novo" em curso neste cartão: ao carregar, o foco vai ao setor.
  const focarSetorAoCarregar = useRef(false);
  // O tipo sem projeto foi escolhido antes de os setores chegarem: o aviso ficou sem o setor.
  const setorPorAvisar = useRef(false);
  const [municipioLookupHasResults, setMunicipioLookupHasResults] = useState<boolean | null>(null);
  const horarios = useRef(new Map<number, HorarioDoEventoHandle>());
  // Horários que o conflito de agenda barra: enquanto houver um, o cartão não mostra o "Sem municípios com compra".
  const [barrados, setBarrados] = useState<Record<number, boolean>>({});
  const travar = useCallback(
    (chaveDoHorario: number, idDoMotivo: string | null, barrado: boolean): void => {
      onTrava(chaveDoHorario, idDoMotivo);
      setBarrados((atuais) =>
        (atuais[chaveDoHorario] ?? false) === barrado ? atuais : { ...atuais, [chaveDoHorario]: barrado },
      );
    },
    [onTrava],
  );

  const [carregarAberto, setCarregarAberto] = useState(false);
  const [carregado, setCarregado] = useState<Carregado | null>(null);

  const mudar = useCallback((parcial: Partial<FormDataType>): void => onChange(chave, parcial), [chave, onChange]);
  const mudarHorario = useCallback(
    (chaveDoHorario: number, parcial: Partial<Horario>): void => onChangeHorario(chave, chaveDoHorario, parcial),
    [chave, onChangeHorario],
  );
  const removerHorario = useCallback(
    (chaveDoHorario: number): void => onRemoverHorario(chave, chaveDoHorario),
    [chave, onRemoverHorario],
  );

  // A marca "sem compra" do município escolhido é dos projetos de antes: com os projetos novos, reconfere
  // só esse município. A resposta só vale se ninguém mexeu em projeto ou município no meio.
  const reconferencia = useRef(0);
  const reconferirMunicipio = (projeto: ComboBoxValue, projeto2: ComboBoxValue | null): void => {
    const vez = ++reconferencia.current;
    const municipio = dados.municipio;
    if (dispensaCompra || !municipio) return;
    lookupMunicipiosWithFilters({
      q: '',
      marcar_sem_compra: true,
      projeto_id: projeto.id,
      ...(projeto2 ? { projeto_2_id: projeto2.id } : {}),
      municipio_id: municipio.id,
    })
      .then(([item]) => {
        if (vez === reconferencia.current) mudar({ municipio: { ...municipio, sem_compra: item?.['sem_compra'] === true } });
      })
      .catch((err: unknown) => logger.warn('Não foi possível reconferir a compra do município:', err));
  };

  const handleProjetoChange = (value: ComboBoxValue | null): void => {
    reconferencia.current += 1;
    // Combo (#2036): a opção "A + B" traz os dois (quem diz quais existem é o servidor); um projeto sozinho
    // tira o 2º.
    const [projeto = null, projeto2 = null] = value?.projetos ?? (value ? [value] : []);
    const antes = [dados.projeto?.id, dados.projeto_2?.id];
    // Entrar num combo ou sair dele mantém um projeto, e então a gerência: pessoas e município ficam.
    const projetoChanged = projeto
      ? ![projeto, projeto2].some((p) => p && antes.includes(p.id))
      : dados.projeto != null;
    // Trocar o projeto pode trocar a gerência (PR 9, P9-5: só entram pessoas da gerência do projeto):
    // formadores, coordenadores e a resposta de avaliar escolhidos para o projeto anterior saem, em
    // todos os horários.
    mudar({
      projeto,
      projeto_2: projeto2,
      ...(projetoChanged
        ? {
            municipio: null,
            horarios: dados.horarios.map((h) => ({
              ...h,
              formadores: [],
              coordenadores: [],
              // A caixa ficou vazia: a resposta era do responsável que saiu.
              coordenadorAcompanha: null,
              pretendeAvaliar: null,
              formadorAvaliado: null,
            })),
          }
        : {}),
    });
    if (projetoChanged) {
      form.setFieldsValue({ municipio: null });
      horarios.current.forEach((h) => h.limparPessoas());
      setMunicipioLookupHasResults(null);
      setCarregado(null);
    } else if (projeto) {
      reconferirMunicipio(projeto, projeto2);
    }
  };

  // O tipo "Online" marca o Meet e outro tipo desmarca; só quando o tipo muda, então a marcação feita à mão
  // fica. O Form guarda o `checked` da caixa: sem o `setFieldsValue` ela não muda na tela.
  const handleTipoEventoChange = (value: ComboBoxValue | null): void => {
    if (value?.id === dados.tipoEvento?.id) {
      mudar({ tipoEvento: value });
      return;
    }
    const online = tipoEhOnline(value);
    form.setFieldsValue({ is_online: online });
    if (!semProjeto && ehSemProjetoDoCartao({ tipoEvento: value })) {
      // Passou a um tipo sem projeto: o que era do projeto (e as pessoas do setor dele) sai, em todos os horários.
      reconferencia.current += 1;
      mudar({
        tipoEvento: value,
        is_online: online,
        projeto: null,
        projeto_2: null,
        encontro: '',
        municipio: dados.municipio && { ...dados.municipio, sem_compra: false },
        horarios: dados.horarios.map((h) => ({
          ...h,
          formadores: [],
          coordenadores: [],
          coordenadorAcompanha: null,
          pretendeAvaliar: null,
          formadorAvaliado: null,
        })),
      });
      form.setFieldsValue({ projeto: null, encontro: '' });
      horarios.current.forEach((h) => h.limparPessoas());
      setMunicipioLookupHasResults(null);
      // O aviso "Carregado do evento de ..." era das pessoas que acabaram de sair.
      setCarregado(null);
      setorPorAvisar.current = setoresDoEvento.estado !== 'pronto';
      onAvisar(avisoDaTrocaDeTipo(true, setoresDoEvento));
      return;
    }
    // Quem só cria sem projeto não tem projeto a que voltar: o tipo dela nunca muda a classe do evento.
    if (semProjeto && !soSemProjeto && !ehSemProjetoDoCartao({ tipoEvento: value })) {
      // Voltou a um tipo com projeto: o setor escolhido não vale mais; projeto e pessoas começam vazios.
      mudar({ tipoEvento: value, is_online: online, gerencia: null });
      form.setFieldsValue({ gerencia: undefined });
      onAvisar(avisoDaTrocaDeTipo(false, setoresDoEvento));
      return;
    }
    mudar({ tipoEvento: value, is_online: online });
  };

  // "Carregar de um evento que já aconteceu" (17/12/2026): põe no cartão o tipo de evento, o segmento, o
  // online e as pessoas do evento escolhido; local, data, horário e Nº da formação ficam com a pessoa (o Nº ela
  // sempre digita). Os campos do Form do cartão e os do Form de cada horário são quem alimenta as caixas
  // e a conferência: por isso o `setFields`, e não só os dados.
  const carregarEvento = (evento: EventoAnterior): void => {
    const carga = cargaDoEventoAnterior(evento);
    const doCartao = {
      tipoEvento: carga.tipoEvento,
      segmento: carga.segmento,
      is_online: carga.is_online,
    };
    form.setFields(Object.entries(doCartao).map(([name, value]) => ({ name, value, errors: [] })));
    mudar(doCartao);
    horarios.current.forEach((h) => h.preencherPessoas(carga.formadores, carga.coordenadores));

    const naoVoltam = textosDeQuemFicouDeFora(evento.fora);
    const avisos = [
      ...(naoVoltam.length > 0
        ? [
            `Não foram carregados: ${naoVoltam.join('; ')}.${responsavelFicouDeFora(evento) ? ' Escolha o coordenador responsável.' : ''}`,
          ]
        : []),
      ...(evento.historico ? ['É um evento do histórico (dado antigo): confira as pessoas.'] : []),
    ];
    const titulo = `Carregado do evento de ${dataDoEvento(evento)}: ${resumoDasPessoas(carga)}, o tipo de evento e o segmento. Preencha a data e o horário.`;
    setCarregado({ titulo, avisos });
    setCarregarAberto(false);
    onAnunciar?.([titulo, ...avisos].join(' '));
  };
  const podeCarregar = dados.projeto != null && dados.municipio != null;
  const idDicaCarregar = `evento-${chave}-dica-carregar`;

  const projetoId = dados.projeto?.id;
  const projeto2Id = dados.projeto_2?.id;
  const lookupMunicipiosElegiveis = useCallback(async (q: string): Promise<LookupItem[]> => {
    // Evento sem projeto: não há compra a conferir, todo município serve.
    if (semProjeto) return lookupMunicipiosWithFilters({ q });
    // Para usuário comum, exige projeto: a lista marca os municípios sem compra para ele.
    if (!dispensaCompra && !projetoId) {
      setMunicipioLookupHasResults(false);
      return [];
    }
    // Pedido do dono (03/11/2026): o município sem compra também vem (com compra primeiro), marcado.
    const results = await lookupMunicipiosWithFilters(
      dispensaCompra
        ? { q }
        : { q, marcar_sem_compra: true, projeto_id: projetoId, ...(projeto2Id ? { projeto_2_id: projeto2Id } : {}) },
    );
    if (!q.trim()) {
      // Com compra primeiro: se nenhum da lista sem busca tem compra, nenhum tem.
      setMunicipioLookupHasResults(results.some((r) => r['sem_compra'] !== true));
    }
    return results;
  }, [projetoId, projeto2Id, dispensaCompra, semProjeto]);
  const semCompra = !dispensaCompra && !semProjeto && dados.municipio?.sem_compra === true;

  // Regra da compra: projeto sem compra que o libere ("em espera") some da lista. `para_criacao`: o servidor
  // põe os combos como opção "A + B" e tira os cadastros antigos deles.
  const lookupProjetosElegiveis = useCallback(
    (q: string): Promise<LookupItem[]> =>
      lookupProjetos(q, { ...(dispensaCompra ? {} : { com_compra: true }), para_criacao: true }),
    [dispensaCompra],
  );

  // O texto do setor do evento sem projeto: o que a pessoa lê no campo enquanto ele não está pronto.
  const placeholderDoSetor =
    setoresDoEvento.estado === 'carregando'
      ? 'Carregando os setores...'
      : setoresDoEvento.estado === 'erro'
        ? 'Setores não carregados'
        : setoresDoEvento.lista.length === 0
          ? 'Nenhum setor disponível'
          : 'Escolha o setor';
  const validarSetor = (valor: ID | null): Promise<void> => {
    const motivo = motivoDoSetor(setoresDoEvento, { gerencia: valor });
    return motivo ? Promise.reject(new Error(motivo)) : Promise.resolve();
  };
  // O setor carregou (ou falhou de novo) depois de a pessoa ver o erro dele: o erro velho sai ou muda.
  useEffect(() => {
    if (form.getFieldError('gerencia').length > 0) form.validateFields(['gerencia']).catch(() => undefined);
  }, [setoresDoEvento.estado, setoresDoEvento.lista, form]);

  const tentarOsSetores = async (): Promise<boolean> => {
    focarSetorAoCarregar.current = true;
    const carregou = await setoresDoEvento.recarregar();
    if (!carregou) focarSetorAoCarregar.current = false;
    return carregou;
  };
  // Os setores chegaram. Depois do "Tentar de novo", o botão saiu da tela (com um só setor, o campo também): o
  // foco vai ao setor, a menos que a pessoa já esteja em outro campo. E o que o aviso da troca de tipo não pôde
  // dizer é dito agora.
  useEffect(() => {
    if (setoresDoEvento.estado !== 'pronto') return;
    if (focarSetorAoCarregar.current) {
      focarSetorAoCarregar.current = false;
      const foco = document.activeElement;
      if (!foco || foco === document.body || blocoDoSetor.current?.contains(foco)) {
        if (escolheOSetor) campoDoSetor.current?.focus();
        else fraseDoSetor.current?.focus();
      }
    }
    if (setorPorAvisar.current) {
      setorPorAvisar.current = false;
      if (semProjeto) onAvisar(avisoDoSetor(setoresDoEvento) || setoresDoEvento.semSetor);
    }
    // Só a chegada dos setores dispara: o resto é lido como está nessa hora.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setoresDoEvento.estado]);

  // CON-09: com tipo de formação (marca do servidor) o "Nº da formação" é obrigatório. Trocar o tipo reconfere o
  // número que já mostra erro: o obrigatório pode ter saído.
  const numeroObrigatorio = numeroDaFormacaoObrigatorio(dados.tipoEvento);
  useEffect(() => {
    if (form.getFieldError('encontro').length > 0) form.validateFields(['encontro']).catch(() => undefined);
  }, [numeroObrigatorio, form]);

  // Confere o evento e os horários; a ordem é a da tela (os campos do evento antes e depois dos horários).
  const validar = async ({ focar }: { focar: boolean }): Promise<MotivoDoCartao[]> => {
    let errorFields: Array<{ name: Array<string | number>; errors: string[] }> = [];
    try {
      await form.validateFields();
    } catch (err) {
      logger.debug('Validação falhou:', err);
      errorFields = (err as { errorFields?: typeof errorFields }).errorFields ?? [];
    }
    const lugar = (p: Problema): number => ORDEM_DA_TELA.indexOf(p.campo);
    const doEvento: Problema[] = errorFields
      .map((f) => ({ campo: String(f.name[0]), motivos: f.errors }))
      .sort((a, b) => lugar(a) - lugar(b));
    const dosHorarios = await Promise.all(
      dados.horarios.map(async (h) => ({ chave: h.chave, problemas: (await horarios.current.get(h.chave)?.validar()) ?? [] })),
    );
    const meio = ORDEM_DA_TELA.indexOf('horarios');
    const problemas: Array<{ horario: number | null; problema: Problema }> = [
      ...doEvento.filter((p) => lugar(p) < meio).map((problema) => ({ horario: null, problema })),
      ...dosHorarios.flatMap(({ chave: horario, problemas: lista }) => lista.map((problema) => ({ horario, problema }))),
      ...doEvento.filter((p) => lugar(p) > meio).map((problema) => ({ horario: null, problema })),
    ];

    const primeiro = problemas[0];
    if (focar && primeiro) {
      // Nada de clique mudo: leva a tela e o foco ao primeiro problema.
      const { campo } = primeiro.problema;
      if (primeiro.horario !== null) {
        horarios.current.get(primeiro.horario)?.focar(campo);
      } else if (campo === 'gerencia' && setoresDoEvento.estado !== 'pronto') {
        // O Select desabilitado não recebe foco: vai ao "Tentar de novo" (falha) ou ao bloco do setor (carregando).
        const bloco = blocoDoSetor.current;
        bloco?.scrollIntoView?.({ block: 'center' });
        (bloco?.querySelector('button') ?? bloco)?.focus();
      } else {
        form.scrollToField(campo, { block: 'center', focus: true });
        // O antd não foca a caixa de marcar pelo id do Form.Item: o foco vai a ela.
        const elemento = document.getElementById(`evento-${chave}_${campo}`);
        if (elemento && !elemento.matches('input, textarea, select, button')) {
          elemento.querySelector<HTMLElement>('input[type="radio"], input[type="checkbox"]')?.focus();
        }
      }
    }
    return problemas.flatMap(({ horario, problema }) => problema.motivos.map((texto) => ({ horario, texto })));
  };

  // O que o servidor recusou, por horário (cada horário é um item do lote): o que é do horário vai ao
  // horário; o que é do evento, ao campo do cartão; o que não é de um campo à vista, ao topo do cartão
  // (com "Horário N:" quando há mais de um). Sem nada por campo, o `detail` do item vai ao topo.
  const errosDoEnvio = useMemo((): ErrosDoCartao => {
    const separados: ErrosDoCartao = { campos: {}, topo: [], porHorario: {} };
    dados.horarios.forEach((horario, indice) => {
      const item = errosDoLote?.[horario.chave];
      if (!item) return;
      // #1452: conflito recusado pelo servidor no envio (fecha o TOCTOU / cache). No lote,
      // `blocked_participants` vem no topo do item (formato do batch-approve).
      const bloqueados = item.code === 'availability_conflict' ? (item.blocked_participants ?? []) : [];
      if (bloqueados.length > 0) {
        separados.porHorario[horario.chave] = { campos: {}, horario: [], bloqueados };
        return;
      }
      if (item.code === 'alertas_a_confirmar') {
        separados.porHorario[horario.chave] = { campos: {}, horario: [], bloqueados: [], choques: item.alertas ?? [] };
        return;
      }
      const perguntaAvaliar = perguntaAvaliarDo(eventoDoHorario(dados, horario));
      const campoNaTela = (campo: string): boolean => {
        if (campo === 'gerencia') return escolheOSetor;
        if (semProjeto && CAMPOS_DO_EVENTO_COM_PROJETO.includes(campo)) return false;
        if (campo === 'pretendeAvaliar') return perguntaAvaliar;
        if (campo === 'formadorAvaliado') return perguntaAvaliar && horario.pretendeAvaliar === true;
        return (campo !== 'horarios' && ORDEM_DA_TELA.includes(campo)) || (campo !== 'horario' && ORDEM_DO_HORARIO.includes(campo));
      };
      const doItem = separarErrosDoServidor(item.errors ?? {}, campoNaTela);
      if (doItem.topo.length + doItem.horario.length + Object.keys(doItem.campos).length === 0) doItem.topo.push(item.detail);
      const prefixo = dados.horarios.length > 1 ? `Horário ${indice + 1}: ` : '';
      separados.topo.push(...doItem.topo.map((texto) => `${prefixo}${texto}`).filter((t) => !separados.topo.includes(t)));
      const doHorario: Record<string, string[]> = {};
      for (const [campo, mensagens] of Object.entries(doItem.campos)) {
        if (ORDEM_DO_HORARIO.includes(campo)) doHorario[campo] = mensagens;
        else separados.campos[campo] = [...new Set([...(separados.campos[campo] ?? []), ...mensagens])];
      }
      separados.porHorario[horario.chave] = { campos: doHorario, horario: doItem.horario, bloqueados: [] };
    });
    return separados;
  }, [errosDoLote, dados, semProjeto, escolheOSetor]);

  // Os erros de campo do envio entram no Form; quando saem (a página os tira ao mexer em qualquer
  // evento), saem do campo, a menos que a validação da tela já tenha posto outro no lugar.
  const marcadosPeloEnvio = useRef<Record<string, string[]>>({});
  useEffect(() => {
    const campos = errosDoEnvio.campos;
    const sair = Object.entries(marcadosPeloEnvio.current)
      .filter(([nome, erros]) => !(nome in campos) && JSON.stringify(form.getFieldError(nome)) === JSON.stringify(erros))
      .map(([nome]) => ({ name: nome, errors: [] }));
    const entrar = Object.entries(campos).map(([nome, erros]) => ({ name: nome, errors: erros }));
    if (sair.length + entrar.length > 0) form.setFields([...sair, ...entrar]);
    marcadosPeloEnvio.current = campos;
  }, [errosDoEnvio, form]);

  const idTitulo = `evento-${chave}-titulo`;
  const idDicaHorario = `evento-${chave}-dica-horario`;
  const { token } = theme.useToken();
  const variosHorarios = dados.horarios.length > 1;
  useImperativeHandle(ref, () => ({
    validar,
    focarTitulo: (horario?: number | null) => {
      if (horario != null && variosHorarios && horarios.current.has(horario)) horarios.current.get(horario)?.focarTitulo();
      else document.getElementById(idTitulo)?.focus();
    },
    focarData: (horario: number) => horarios.current.get(horario)?.focarData(),
  }));

  // "Remover": evento em branco sai direto; preenchido pergunta antes num diálogo de verdade
  // (role=dialog, foco preso, Esc em qualquer ponto e o foco de volta ao "Remover" ao fechar), que
  // abre no Cancelar. O balão do Popconfirm (role=tooltip) deixava o Tab sair com ele aberto.
  const [modal, contextoDoModal] = Modal.useModal();
  const botaoRemover = useRef<HTMLButtonElement>(null);
  const idAvisoRemocao = `remover-aviso-${chave}`;
  const perguntarRemocao = (remover: (chave: number) => void): void => {
    void modal.confirm({
      title: `Remover o evento ${numero}?`,
      content: <p id={idAvisoRemocao} className="mb-0">O que você preencheu nele será perdido.</p>,
      okText: 'Remover',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      // O foco começa no Cancelar: o leitor de tela lê com ele o que se perde.
      cancelButtonProps: { 'aria-describedby': idAvisoRemocao },
      autoFocusButton: 'cancel',
      onOk: () => remover(chave),
      // O antd devolve o foco a quem o tinha ao abrir, que nem sempre é o botão (o clique do mouse
      // não foca botão em todo navegador). Removido o evento, o botão sai e a página foca o anterior.
      afterClose: () => botaoRemover.current?.focus(),
    });
  };
  const renderRemover = (): ReactNode => {
    if (!onRemover) return null;
    return (
      <Button
        ref={botaoRemover}
        aria-label={`Remover evento ${numero}`}
        onClick={() => (estaEmBranco(dados) ? onRemover(chave) : perguntarRemocao(onRemover))}
      >
        Remover
      </Button>
    );
  };

  return (
    <section
      aria-labelledby={idTitulo}
      className={`mt-6 rounded-lg border-solid p-4 ${comProblema ? 'border-2 border-red-600' : 'border border-gray-200'}`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {/* O ícone fica fora do título: o nome do cartão é "Evento N com problema", sem o nome do ícone. */}
          {comProblema && <ExclamationCircleOutlined aria-hidden className="text-red-700" />}
          {/* Menor que o título da página (h2) em qualquer largura. Focável pelo código (adicionar,
              remover, linha do resumo), fora do Tab. "com problema" escrito: a cor não é o único sinal. */}
          <Title level={3} id={idTitulo} tabIndex={-1} style={{ marginTop: 0, marginBottom: 0, fontSize: '1.125rem' }}>
            {comProblema ? `Evento ${numero} ` : `Evento ${numero}`}
            {comProblema && <span className="text-base font-normal text-red-700">com problema</span>}
          </Title>
        </div>
        {renderRemover()}
      </div>

      {/* O que o servidor recusou e não é de um campo à vista. Sem região viva: quem anuncia é o resumo do topo. */}
      {errosDoEnvio.topo.length > 0 && (
        <Alert
          type="error"
          showIcon
          role="none"
          className="mb-4"
          message="Este evento não pode ser criado assim"
          description={
            <ul className="mb-0 pl-5">
              {errosDoEnvio.topo.map((texto) => (
                <li key={texto}>{texto}</li>
              ))}
            </ul>
          }
        />
      )}

      <Form form={form} name={`evento-${chave}`} layout="vertical" autoComplete="off">
        {/* Linha 1: Tipo de Evento | Projeto | Nº da formação | Município. O tipo vem antes porque diz se o evento
            leva projeto; sem projeto, o setor (quando a pessoa tem mais de um) ocupa o lugar dele e não há Nº da
            formação. */}
        <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0">
            <Form.Item
              label="Tipo de Evento"
              name="tipoEvento"
              rules={[{ required: true, message: 'Por favor selecione um tipo de evento' }]}
            >
              <ComboBox
                lookupFunction={lookupTipos}
                onChange={handleTipoEventoChange}
                value={dados.tipoEvento}
                placeholder="Busque ou selecione um tipo de evento"
                oQueCarrega="os tipos de evento"
                // Apagar o texto para buscar outro tipo não tira o escolhido: a tela troca de campos e perderia o setor
                // e o "online" no meio da digitação. Só ao sair da caixa vazia o tipo sai.
                tiraSoAoSair
              />
            </Form.Item>
          </div>
          {!semProjeto && (
            <div className="min-w-0">
              <Form.Item
                label="Projeto"
                name="projeto"
                rules={[{ required: true, message: 'Por favor selecione um projeto' }]}
                extra={dispensaCompra ? undefined : 'Projetos sem compra não aparecem.'}
              >
                <ComboBox
                  lookupFunction={lookupProjetosElegiveis}
                  onChange={handleProjetoChange}
                  value={dados.projeto}
                  placeholder="Busque ou selecione um projeto"
                  oQueCarrega="os projetos"
                  // Com um combo, apagar o texto para buscar um dos dois não tira nada: só ao sair da caixa vazia.
                  tiraSoAoSair={!!dados.projeto_2}
                />
              </Form.Item>
            </div>
          )}
          {escolheOSetor && (
            <div ref={blocoDoSetor} tabIndex={-1} className="min-w-0">
              {/* Carregando ou com falha, o campo diz isso (e o "Criar" também): lista vazia só vale depois de carregar. */}
              <Form.Item
                label="Setor"
                name="gerencia"
                rules={[{ validator: (_regra, valor: ID | null | undefined) => validarSetor(valor ?? null) }]}
                extra={
                  setoresDoEvento.estado === 'erro' ? (
                    <FalhaAoCarregar
                      oque="os setores"
                      erro={setoresDoEvento.erro}
                      onTentarDeNovo={tentarOsSetores}
                      campo={campoDoSetor}
                    />
                  ) : undefined
                }
              >
                <Select
                  ref={campoDoSetor}
                  placeholder={placeholderDoSetor}
                  loading={setoresDoEvento.estado === 'carregando'}
                  disabled={setoresDoEvento.estado !== 'pronto'}
                  notFoundContent={setoresDoEvento.semSetor}
                  options={setoresDoEvento.lista.map((s) => ({ value: s.id, label: s.rotulo }))}
                  value={dados.gerencia}
                  onChange={(valor: ID) => mudar({ gerencia: valor })}
                />
              </Form.Item>
            </div>
          )}
          {!semProjeto && (
            <div className="min-w-0">
              {/* O número da formação vai para o título do evento no Google ("4º EF", "2º Acompanhamento"). */}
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
                  value={dados.encontro}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => mudar({ encontro: e.target.value })}
                />
              </Form.Item>
            </div>
          )}
          <div className="min-w-0">
            {/* O aviso vai no `extra`: o antd o liga ao campo por aria-describedby. Sem região viva por cartão. */}
            <Form.Item
              label="Município"
              name="municipio"
              rules={[{ required: true, message: 'Por favor selecione um município' }]}
              extra={semCompra ? <Alert type="warning" showIcon role="none" message={AVISO_SEM_COMPRA} /> : undefined}
            >
              <ComboBox
                lookupFunction={lookupMunicipiosElegiveis}
                renderOption={dispensaCompra || semProjeto ? undefined : opcaoDoMunicipio}
                onChange={(value: ComboBoxValue | null) => mudar({ municipio: value })}
                value={dados.municipio}
                placeholder={
                  !dispensaCompra && !semProjeto && !dados.projeto
                    ? 'Selecione um projeto para carregar os municípios'
                    : 'Busque ou selecione um município'
                }
                disabled={!dispensaCompra && !semProjeto && !dados.projeto}
                oQueCarrega="os municípios"
                notFoundContent={
                  !dispensaCompra && !semProjeto && dados.projeto
                    ? 'Nenhum município encontrado'
                    : 'Nenhum resultado encontrado'
                }
              />
            </Form.Item>
          </div>
        </div>
        {/* Um só setor: vai sem pergunta, mas a pessoa vê de qual é. */}
        {setorUnico && (
          <p ref={fraseDoSetor} tabIndex={-1} className="mb-4 mt-0 break-words" style={{ color: token.colorTextSecondary }}>
            Este evento será do setor {setorUnico.rotulo}.
          </p>
        )}

        {/* "Carregar de um evento que já aconteceu": só com projeto e município (a lista é daquele par); o tipo sem
            projeto não tem par, então o botão nem aparece. */}
        {!semProjeto && (
        <div className="mb-4">
          <Button
            onClick={() => setCarregarAberto(true)}
            disabled={!podeCarregar}
            aria-describedby={idDicaCarregar}
            // Texto longo: no celular quebra linha em vez de alargar a página (como em PublicacaoSetorPage). O
            // `minHeight` e o `paddingBlock` mantêm os 32 px do botão de uma linha, que o `height: auto` tiraria.
            style={{ height: 'auto', minHeight: 32, paddingBlock: 4, whiteSpace: 'normal' }}
          >
            Carregar de um evento que já aconteceu
          </Button>
          <p id={idDicaCarregar} className="mb-0 mt-1" style={{ color: token.colorTextSecondary }}>
            {podeCarregar
              ? 'Repete o tipo de evento, o segmento e as pessoas de uma formação anterior.'
              : 'Escolha o projeto e o município para ver os eventos que já aconteceram.'}
          </p>
          {carregado && (
            <Alert
              type={carregado.avisos.length > 0 ? 'warning' : 'success'}
              showIcon
              role="none"
              className="mt-2"
              message={carregado.titulo}
              description={
                carregado.avisos.length > 0 ? (
                  <ul className="mb-0 pl-5">
                    {carregado.avisos.map((aviso) => (
                      <li key={aviso}>{aviso}</li>
                    ))}
                  </ul>
                ) : undefined
              }
            />
          )}
        </div>
        )}

        {/* Os horários: cada um vira um evento no Google, com o seu dia e as suas pessoas. */}
        {dados.horarios.map((horario, indice) => (
          <HorarioDoEvento
            key={horario.chave}
            ref={(h: HorarioDoEventoHandle | null) => {
              if (h) horarios.current.set(horario.chave, h);
              else horarios.current.delete(horario.chave);
            }}
            chaveDoEvento={chave}
            numeroDoEvento={numero}
            dados={dados}
            semProjeto={semProjeto}
            horario={horario}
            indice={indice}
            total={dados.horarios.length}
            onChange={mudarHorario}
            me={me}
            onTrava={travar}
            confirmadas={confirmadas}
            onConfirmarChoques={onConfirmarChoques}
            erroDoEnvio={errosDoEnvio.porHorario[horario.chave] ?? null}
            onRemover={indice > 0 ? removerHorario : undefined}
          />
        ))}

        {/* "+ horário": o nome acessível diz de qual evento (e contém o texto à vista). No limite, o
            mesmo texto do "+ evento". */}
        <div className="mb-4">
          <Button
            icon={<PlusOutlined aria-hidden />}
            onClick={() => onAdicionarHorario(chave)}
            disabled={noLimite}
            aria-label={
              noLimite
                ? `Adicionar horário ao evento ${numero}: ${TEXTO_DO_LIMITE.toLowerCase()}`
                : `Adicionar horário ao evento ${numero}`
            }
            aria-describedby={noLimite ? undefined : idDicaHorario}
          >
            {noLimite ? TEXTO_DO_LIMITE : 'Adicionar horário'}
          </Button>
          {!noLimite && (
            <p id={idDicaHorario} className="mb-0 mt-1" style={{ color: token.colorTextSecondary }}>
              {semProjeto ? 'Mesmo evento' : 'Mesma formação'} em outro turno ou dia (ex.: manhã e tarde).
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0">
            <Form.Item
              label="Segmento"
              name="segmento"
              rules={[{ max: 100, message: 'Máximo 100 caracteres' }]}
              extra={
                semProjeto
                  ? 'Não aparece no título nem na descrição do evento no Google.'
                  : 'Aparece no título do evento no Google.'
              }
            >
              <Input
                placeholder="Ex: Fundamental I, Fundamental II"
                value={dados.segmento}
                onChange={(e: ChangeEvent<HTMLInputElement>) => mudar({ segmento: e.target.value })}
              />
            </Form.Item>
          </div>
          {/* Sem rótulo em cima: o recuo (a altura de um rótulo) alinha a caixa com os campos ao lado. */}
          <div className="min-w-0 md:pt-[30px]">
            {/* PR19: Modalidade online/presencial. A explicação é texto fixo, não alerta. */}
            <Form.Item
              name="is_online"
              valuePropName="checked"
              extra={
                dados.is_online
                  ? 'Link do Google Meet será gerado automaticamente após publicação do evento no calendário.'
                  : 'Evento presencial: nenhum link de reunião será gerado.'
              }
            >
              <Checkbox
                checked={dados.is_online}
                onChange={(e: CheckboxChangeEvent) => mudar({ is_online: e.target.checked })}
              >
                Evento online (Google Meet)
              </Checkbox>
            </Form.Item>
          </div>
        </div>

        <Form.Item label="Observações" name="observacoes" rules={[{ max: 5000, message: 'Máximo 5000 caracteres' }]}>
          <TextArea
            rows={2}
            placeholder="Observações adicionais sobre o evento"
            value={dados.observacoes}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) => mudar({ observacoes: e.target.value })}
          />
        </Form.Item>
      </Form>

      {dados.projeto && dados.municipio && (
        <EventosAnterioresModal
          open={carregarAberto}
          onClose={() => setCarregarAberto(false)}
          municipio={dados.municipio}
          projeto={dados.projeto}
          projeto2={dados.projeto_2}
          onEscolher={carregarEvento}
        />
      )}

      {/* Explica a lista de municípios vazia. Texto fixo: sem região viva por cartão. */}
      {!dispensaCompra &&
        !semProjeto &&
        dados.projeto &&
        municipioLookupHasResults === false &&
        !Object.values(barrados).includes(true) && (
          <p className="mb-0">Sem municípios com compra para este projeto</p>
        )}
      {contextoDoModal}
    </section>
  );
}
