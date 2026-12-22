/**
 * TodosEventosPage — /solicitacoes/todos-eventos
 *
 * Pedido de Matheus (22/12/2026): uma tela como "Meus Eventos", mas com TODOS os eventos criados, de todos os setores e
 * projetos, com filtro para cada informação da lista. Só o superusuário e o DAT (policy `manage_admin_registries`, a
 * mesma das telas de administração do DAT); o Controle não entra.
 *
 * - `GET /api/solicitacoes/`: o servidor decide o que cada pessoa vê (`scope_solicitacoes`); superusuário e DAT têm o
 *   escopo global. Os filtros novos (`services/solicitacao_filtros_lista.py`) só restringem o que o escopo mostra.
 * - Só leitura: ver, filtrar e abrir o evento. Excluir, editar e publicar ficam onde sempre estiveram (Meus Eventos, a
 *   edição e Publicar na agenda), com as regras e os avisos de cada uma.
 * - Filtros, página, tamanho e ordem ficam no endereço (voltar da edição, recarregar e compartilhar não recomeçam).
 * - Tabela sem rolagem horizontal (ResponsiveTable), paginada e ordenada (por data) no servidor.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
// antd - direct imports for tree-shaking (Issue #424)
import Card from 'antd/es/card';
import Grid from 'antd/es/grid';
import Modal from 'antd/es/modal';
import Space from 'antd/es/space';
import Tag from 'antd/es/tag';
import Typography from 'antd/es/typography';
import type { TableProps } from 'antd/es/table';
import EyeOutlined from '@ant-design/icons/EyeOutlined';

import { listSolicitacoes } from '../../api/solicitacoes';
import { AcoesLinha, larguraAcoesLinha } from '../../components/AcoesLinha';
import { MeetLink } from '../../components/MeetLink';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import type { Solicitacao } from '../../types';
import { mensagemDoErro } from '../../utils/errors';
import { formatFortaleza } from '../../utils/datetime';
import { coordenadoresTexto, extrasLabels, formadoresLabel } from '../../utils/participants';
import { etiquetaSemProjeto, rotuloDoProjeto } from '../../utils/semProjeto';
import FiltrosDeTodosEventos from './FiltrosDeTodosEventos';
import { StatusDoEvento } from './StatusDoEvento';
import {
  FILTROS_VAZIOS,
  TAMANHOS_DE_PAGINA,
  contarFiltros,
  gravarEndereco,
  lerEndereco,
  paraOServidor,
  type EstadoDaLista,
  type FiltrosDeEventos,
} from './todosEventosFiltros';

const { Title, Text, Paragraph } = Typography;

const ENDERECO = '/solicitacoes/todos-eventos';
/** Espera depois da última letra antes de buscar (uma requisição por termo, não por letra). */
const ESPERA_BUSCA_MS = 350;

/** Quem a linha representa: a data e o município ("Abrir: 10/05/2026 · Crato"). */
function nomeDoEvento(evento: Solicitacao): string {
  return `${formatFortaleza(evento.inicio, 'DD/MM/YYYY')} · ${evento.municipio_nome || 'sem município'}`;
}

export default function TodosEventosPage(): JSX.Element {
  const navigate = useNavigate();
  // Celular (< 576 px): o município sobe para a célula da data. Abaixo de `md` (768 px), a coluna Projeto vai para a linha
  // expandida, e o setor do evento sem projeto fica à vista na célula da data.
  const telas = Grid.useBreakpoint();
  const celular = !telas.sm;
  const semColunaProjeto = !telas.md;
  const [parametros, setParametros] = useSearchParams();
  const [estado, setEstado] = useState<EstadoDaLista>(() => lerEndereco(parametros));
  // O que está escrito na busca livre; vira filtro quando a pessoa para de digitar (ou aperta Enter).
  const [busca, setBusca] = useState<string>(estado.filtros.q);
  const [linhas, setLinhas] = useState<Solicitacao[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [carregando, setCarregando] = useState<boolean>(false);
  const [carregou, setCarregou] = useState<boolean>(false);
  // Falha ao carregar: o motivo e "Tentar de novo" no lugar das linhas (não as da carga anterior).
  const [erro, setErro] = useState<string | null>(null);
  // A última carga vence: uma resposta antiga não substitui a lista do filtro atual.
  const sequencia = useRef(0);
  const jaCarregou = useRef(false);

  const endereco = useMemo(() => gravarEndereco(estado), [estado]);
  const enderecoGravado = useRef(endereco);

  // O endereço acompanha a lista (sem criar entrada no histórico); só o que saiu do padrão aparece nele.
  useEffect(() => {
    if (endereco === enderecoGravado.current) return;
    enderecoGravado.current = endereco;
    setParametros(endereco, { replace: true });
  }, [endereco, setParametros]);

  // O endereço mudou por fora da lista (ex.: "Todos os Eventos" no menu, voltar da edição): a lista acompanha.
  useEffect(() => {
    const pedido = lerEndereco(parametros);
    // Comparação pela forma canônica: o endereço que a pessoa digitou (outra ordem, valor inválido) não é mudança.
    const canonico = gravarEndereco(pedido);
    if (canonico === enderecoGravado.current) return;
    enderecoGravado.current = canonico;
    setEstado(pedido);
    setBusca(pedido.filtros.q);
  }, [parametros]);

  // A busca livre vira filtro quando a pessoa para de digitar.
  useEffect(() => {
    const termo = busca.trim();
    const espera = setTimeout(() => {
      setEstado((atual) =>
        atual.filtros.q === termo ? atual : { ...atual, filtros: { ...atual.filtros, q: termo }, pagina: 1 },
      );
    }, ESPERA_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [busca]);

  const carregar = useCallback(async (): Promise<void> => {
    const minha = ++sequencia.current;
    try {
      setCarregando(true);
      const dados = await listSolicitacoes(paraOServidor(estado));
      if (minha !== sequencia.current) return;
      jaCarregou.current = true;
      setLinhas(dados.results);
      setTotal(dados.count);
      setErro(null);
      setCarregou(true);
    } catch (error) {
      if (minha !== sequencia.current) return;
      // A página deixou de existir (ex.: o filtro mudou por fora e a lista encolheu): volta à primeira.
      if ((error as { status?: number }).status === 404 && estado.pagina > 1) {
        setEstado((atual) => ({ ...atual, pagina: 1 }));
        return;
      }
      setErro(mensagemDoErro(error) || 'Tente de novo em instantes.');
    } finally {
      if (minha === sequencia.current) setCarregando(false);
    }
  }, [estado]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const mudarFiltro = useCallback((parcial: Partial<FiltrosDeEventos>): void => {
    setEstado((atual) => ({ ...atual, filtros: { ...atual.filtros, ...parcial }, pagina: 1 }));
  }, []);

  const buscarAgora = useCallback((texto: string): void => {
    setBusca(texto);
    mudarFiltro({ q: texto.trim() });
  }, [mudarFiltro]);

  const limpar = useCallback((): void => {
    setBusca('');
    setEstado((atual) => ({ ...atual, filtros: FILTROS_VAZIOS, pagina: 1 }));
  }, []);

  const aoMudarTabela: NonNullable<TableProps<Solicitacao>['onChange']> = (paginacao, _filtros, ordenacao, extra) => {
    if (extra.action === 'sort') {
      const coluna = Array.isArray(ordenacao) ? ordenacao[0] : ordenacao;
      setEstado((atual) => ({ ...atual, ordem: coluna?.order === 'ascend' ? 'antigos' : 'recentes', pagina: 1 }));
      return;
    }
    const porPagina = paginacao.pageSize ?? estado.porPagina;
    setEstado((atual) => ({
      ...atual,
      porPagina,
      pagina: porPagina !== atual.porPagina ? 1 : (paginacao.current ?? 1),
    }));
  };

  // O motivo de quem reprovou, em texto corrido (o servidor limita a 500 caracteres): um diálogo, não a célula.
  const verMotivo = useCallback((motivo: string): void => {
    Modal.info({
      title: 'Motivo da reprovação',
      content: <Paragraph className="whitespace-pre-wrap break-words mb-0">{motivo}</Paragraph>,
      okText: 'Entendi',
    });
  }, []);

  const abrir = useCallback(
    (evento: Solicitacao): void => {
      // A edição já sabe de onde veio (`voltarPara`): voltar cai na lista com os mesmos filtros e a mesma página.
      void navigate(`/solicitacoes/${evento.id}/editar`, {
        state: { voltarPara: `${ENDERECO}${endereco ? `?${endereco}` : ''}` },
      });
    },
    [endereco, navigate],
  );

  // Sem rolagem horizontal (padrão responsivo): sempre na linha a data, o status e a ação; o município também
  // (no celular, junto da data). O resto sobe por largura e, abaixo dela, vai para a linha expandida.
  const colunas: ColunaResponsiva<Solicitacao>[] = useMemo(
    () => [
      {
        title: 'Data e horário',
        dataIndex: 'inicio',
        key: 'inicio',
        // No celular a coluna leva também o município: fica com a largura que sobra.
        ...(celular ? {} : { width: 116 }),
        // Ordenação do servidor: de A a Z não existe aqui, só do mais novo ao mais antigo e o contrário.
        sorter: true,
        sortOrder: estado.ordem === 'recentes' ? 'descend' : 'ascend',
        sortDirections: ['descend', 'ascend'],
        render: (_, evento) => (
          <>
            {formatFortaleza(evento.inicio, 'DD/MM/YYYY')}
            <br />
            <Text type="secondary">{`${formatFortaleza(evento.inicio, 'HH:mm')} – ${formatFortaleza(evento.fim, 'HH:mm')}`}</Text>
            {celular ? (
              <>
                <br />
                <Text className="min-w-0 max-w-full break-words">{evento.municipio_nome || '-'}</Text>
              </>
            ) : null}
            {semColunaProjeto && etiquetaSemProjeto(evento) ? (
              <>
                <br />
                <Text type="secondary" className="min-w-0 max-w-full break-words">
                  {etiquetaSemProjeto(evento)}
                </Text>
              </>
            ) : null}
          </>
        ),
      },
      {
        title: 'Município',
        dataIndex: 'municipio_nome',
        key: 'municipio',
        responsive: VISIVEL_A_PARTIR.sm,
        render: (_, evento) => <Text className="min-w-0 max-w-full break-words">{evento.municipio_nome || '-'}</Text>,
      },
      {
        title: 'Projeto',
        dataIndex: 'projeto_nome',
        key: 'projeto',
        responsive: VISIVEL_A_PARTIR.md,
        // Quebra linha: o setor de "Sem projeto (setor)" e os combos "A / B" são longos.
        render: (_, evento) => <Text className="min-w-0 max-w-full break-words">{rotuloDoProjeto(evento)}</Text>,
      },
      {
        title: 'Tipo',
        dataIndex: 'tipo_evento_nome',
        key: 'tipo_evento',
        responsive: VISIVEL_A_PARTIR.xxl,
        ellipsis: true,
        render: (_, evento) => evento.tipo_evento_nome || '-',
      },
      {
        title: 'Local',
        dataIndex: 'local',
        key: 'local',
        responsive: VISIVEL_A_PARTIR.xl,
        ellipsis: true,
        render: (_, evento) => (evento.is_online ? <Tag color="blue">Online</Tag> : evento.local || '-'),
      },
      {
        title: 'Formadores',
        dataIndex: 'participations',
        key: 'formadores',
        responsive: VISIVEL_A_PARTIR.xl,
        ellipsis: true,
        // Nome do formador (inclui convidados "que saíram" via guest_nome, sem FK). Ver utils/participants.
        render: (_, evento) => formadoresLabel(evento.participations) || '-',
      },
      {
        title: 'Coordenador(es)',
        dataIndex: 'coordenador_nome',
        key: 'coordenadores',
        responsive: VISIVEL_A_PARTIR.xl,
        ellipsis: true,
        // O responsável e os extras (COORD_ACOMPANHA). Ver utils/participants.
        render: (_, evento) => coordenadoresTexto(evento.coordenador_nome, extrasLabels(evento.participations)) || '-',
      },
      {
        title: 'Status',
        dataIndex: 'status',
        key: 'status',
        width: 104,
        render: (_, evento) => <StatusDoEvento evento={evento} nome={nomeDoEvento(evento)} onVerMotivo={verMotivo} />,
      },
      {
        title: 'Reunião',
        dataIndex: 'meet_link',
        key: 'meet_link',
        responsive: VISIVEL_A_PARTIR.xxl,
        width: 200,
        // Sem link, "—" como as outras colunas vazias (o rótulo ficava sozinho na linha expandida).
        render: (_, evento) => (evento.meet_link ? <MeetLink href={evento.meet_link} /> : <Text type="secondary">—</Text>),
      },
      {
        title: 'Ações',
        key: 'acoes',
        width: larguraAcoesLinha(1),
        render: (_, evento) => (
          <AcoesLinha
            alvo={nomeDoEvento(evento)}
            acoes={[{ chave: 'abrir', rotulo: 'Abrir', icone: <EyeOutlined />, onClick: () => abrir(evento) }]}
          />
        ),
      },
    ],
    [abrir, celular, estado.ordem, semColunaProjeto, verMotivo],
  );

  const filtrando = contarFiltros(estado.filtros) > 0;
  const resultado = !carregou || carregando || erro
    ? ''
    : total === 0
      ? 'Nenhum evento encontrado'
      : `${total.toLocaleString('pt-BR')} ${total === 1 ? 'evento encontrado' : 'eventos encontrados'}`;

  return (
    <section className="p-6" aria-labelledby="todos-eventos-title">
      <Card>
        <Space direction="vertical" style={{ width: '100%' }} size="large">
          <header className="min-w-0">
            <Title level={2} className="m-0" id="todos-eventos-title">
              Todos os Eventos
            </Title>
            <Paragraph type="secondary" className="mb-0">
              Os eventos de todos os setores e projetos, para ver e filtrar. Para mudar um evento, abra-o.
            </Paragraph>
          </header>

          <FiltrosDeTodosEventos
            filtros={estado.filtros}
            busca={busca}
            onBusca={setBusca}
            onBuscar={buscarAgora}
            onFiltro={mudarFiltro}
            onLimpar={limpar}
            linhas={linhas}
          />

          <section aria-label="Lista de eventos">
            {/* Anuncia o resultado para o leitor de tela quando o filtro muda (o ícone de carregando não diz nada). */}
            <p role="status" className="mb-2 mt-0 text-sm">
              {resultado}
            </p>
            <ResponsiveTable<Solicitacao>
              columns={colunas}
              dataSource={linhas}
              loading={carregando}
              rowKey="id"
              nomeDaLinha={nomeDoEvento}
              erro={erro}
              onTentarDeNovo={() => void carregar()}
              onChange={aoMudarTabela}
              locale={{ emptyText: filtrando ? 'Nenhum evento com estes filtros.' : 'Nenhum evento encontrado.' }}
              pagination={{
                current: estado.pagina,
                pageSize: estado.porPagina,
                total,
                showSizeChanger: true,
                pageSizeOptions: TAMANHOS_DE_PAGINA,
              }}
            />
          </section>
        </Space>
      </Card>
    </section>
  );
}
