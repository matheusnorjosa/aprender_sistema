/**
 * Os filtros de "Todos os Eventos" (22/12/2026): um para cada informação da lista.
 *
 * - Os rótulos são `<label>` visíveis ligados ao campo (leitor de tela, clique no rótulo, foco).
 * - Setor, projeto e tipo de evento são listas curtas, carregadas uma vez, com busca sem acento. Município,
 *   formador e coordenador buscam no servidor (`ComboBox`): são milhares, e o servidor casa sem acento.
 * - O filtro guarda só o id. Quem chega de um endereço (voltar da edição, link compartilhado) só tem o id, então o
 *   nome vem do que dá: o município tem consulta por id; a pessoa, das linhas que o filtro trouxe. Sem nenhum
 *   dos dois, "Pessoa nº 21" (nunca o campo em branco com o filtro aplicado).
 * - Os filtros de uso menos frequente ficam em "Mais filtros", aberto quando algum deles está ativo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type JSX, type ReactNode } from 'react';
import Button from 'antd/es/button';
import Input from 'antd/es/input';
import Select from 'antd/es/select';
import type { RefSelectProps } from 'antd/es/select';
import ClearOutlined from '@ant-design/icons/ClearOutlined';
import SearchOutlined from '@ant-design/icons/SearchOutlined';

import { getGerencias } from '../../api/availability';
import { lookupMunicipiosWithFilters, lookupProjetos, lookupTiposEvento, lookupUsuarios } from '../../api/lookup';
import ComboBox, { type LookupItem } from '../../components/ComboBox';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import { UF_OPTIONS } from '../../constants';
import type { ID, Solicitacao } from '../../types';
import { participantLabel } from '../../utils/participants';
import { contarFiltros, semAcento, type FiltrosDeEventos } from './todosEventosFiltros';

const OPCOES_DE_STATUS = [
  { value: 'pendente', label: 'Pendentes' },
  { value: 'aprovado', label: 'Aprovados' },
  { value: 'reprovado', label: 'Reprovados' },
];
const OPCOES_DE_FLUXO = [
  { value: 'SUPER', label: 'SUPER (aprovação manual)' },
  { value: 'NAO_SUPER', label: 'NÃO SUPER (aprova na criação)' },
  { value: 'SEM_PROJETO', label: 'Sem projeto (do setor)' },
];
const OPCOES_DE_GOOGLE = [
  { value: 'sim', label: 'Na agenda' },
  { value: 'nao', label: 'Fora da agenda' },
  { value: 'cancelado', label: 'Cancelado na agenda' },
  { value: 'pendente', label: 'Edição pendente de envio' },
];
const OPCOES_DE_MODALIDADE = [
  { value: 'online', label: 'Online' },
  { value: 'presencial', label: 'Presencial' },
];

interface Opcao {
  value: ID;
  label: string;
}

/** Busca na lista de opções sem acento nem caixa: "formacao" acha "Formação". */
const filtrarOpcao = (digitado: string, opcao?: { label?: unknown }): boolean =>
  semAcento(String(opcao?.label ?? '')).includes(semAcento(digitado));

// Fora do componente: a identidade estável da função é o que impede o ComboBox de recarregar a cada render.
const buscarMunicipios = (q: string): Promise<LookupItem[]> => lookupMunicipiosWithFilters({ q });
// Projeto inativo e pessoa desligada também: "todos os eventos" inclui o evento antigo, e só dá para filtrar por quem a lista
// oferece. O servidor marca o rótulo ("(inativo)", "(desligado)") e só atende DAT e superusuário (a tela já é só deles).
const buscarPessoas = (q: string): Promise<LookupItem[]> => lookupUsuarios(q, '', undefined, { incluirInativos: true });
// O município tem consulta por id (`municipio_id`); a pessoa não, e o nome sai das linhas.
const nomeDoMunicipio = async (id: ID): Promise<string | null> =>
  (await lookupMunicipiosWithFilters({ municipio_id: id }))[0]?.label ?? null;

/** O id que a lista curta não tem (ex.: projeto inativo) ainda mostra um nome, e não o número cru. */
function comReserva(opcoes: Opcao[], id: ID | null, rotulo: string): Opcao[] {
  return id === null || opcoes.some((o) => o.value === id) ? opcoes : [{ value: id, label: `${rotulo} nº ${id}` }, ...opcoes];
}

function Campo({ id, rotulo, children }: { id: string; rotulo: string; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {rotulo}
      </label>
      {children}
    </div>
  );
}

/** O nome da pessoa do filtro, tirado das linhas que ele trouxe (o servidor só devolve eventos em que ela está). */
function nomeNasLinhas(linhas: readonly Solicitacao[], pessoaId: ID | null, papeis: readonly string[]): string | null {
  if (pessoaId === null) return null;
  for (const linha of linhas) {
    if (papeis.includes('COORDENADOR') && linha.coordenador === pessoaId && linha.coordenador_nome) {
      return linha.coordenador_nome;
    }
    const participacao = linha.participations.find((p) => p.usuario?.id === pessoaId && papeis.includes(p.role));
    if (participacao) return participantLabel(participacao);
  }
  return null;
}

interface BuscaDoFiltroProps {
  id: string;
  /** O id do filtro; `null` = sem filtro. */
  valor: ID | null;
  onChange: (id: ID | null) => void;
  buscar: (q: string) => Promise<LookupItem[]>;
  /** Nome do que já está no filtro (ex.: tirado das linhas) quando a escolha não foi feita nesta tela. */
  rotuloConhecido: string | null;
  /** Consulta o nome pelo id (o município); sem ela, vale `rotuloConhecido`. */
  resolver?: (id: ID) => Promise<string | null>;
  semRotulo: string;
  placeholder: string;
  oQueCarrega: string;
}

function BuscaDoFiltro({
  id,
  valor,
  onChange,
  buscar,
  rotuloConhecido,
  resolver,
  semRotulo,
  placeholder,
  oQueCarrega,
}: BuscaDoFiltroProps): JSX.Element {
  // O que a pessoa escolheu nesta tela, ou o que a consulta por id achou.
  const [escolhido, setEscolhido] = useState<LookupItem | null>(null);

  useEffect(() => {
    if (valor === null || !resolver || escolhido?.id === valor) return;
    let vivo = true;
    resolver(valor)
      .then((rotulo) => {
        if (vivo && rotulo) setEscolhido({ id: valor, label: rotulo });
      })
      .catch(() => undefined); // sem o nome, a caixa mostra o rótulo de reserva; o filtro vale do mesmo jeito
    return () => {
      vivo = false;
    };
  }, [valor, resolver, escolhido?.id]);

  // Objeto estável: o ComboBox reescreve o texto da caixa a cada `value` novo, e apagaria o que se digita.
  const rotulo = escolhido?.id === valor ? escolhido.label : (rotuloConhecido ?? `${semRotulo} nº ${valor}`);
  const item = useMemo<LookupItem | null>(() => (valor === null ? null : { id: valor, label: rotulo }), [valor, rotulo]);

  return (
    <ComboBox
      id={id}
      value={item}
      lookupFunction={buscar}
      placeholder={placeholder}
      oQueCarrega={oQueCarrega}
      onChange={(novo) => {
        setEscolhido(novo);
        onChange(novo ? novo.id : null);
      }}
    />
  );
}

interface FiltrosDeTodosEventosProps {
  filtros: FiltrosDeEventos;
  /** O que está escrito na busca livre (ainda sem esperar a pessoa parar de digitar). */
  busca: string;
  onBusca: (texto: string) => void;
  /** Enter ou o botão: busca na hora. */
  onBuscar: (texto: string) => void;
  onFiltro: (parcial: Partial<FiltrosDeEventos>) => void;
  onLimpar: () => void;
  /** As linhas da lista: delas vem o nome da pessoa que só chegou como id. */
  linhas: readonly Solicitacao[];
}

export default function FiltrosDeTodosEventos({
  filtros,
  busca,
  onBusca,
  onBuscar,
  onFiltro,
  onLimpar,
  linhas,
}: FiltrosDeTodosEventosProps): JSX.Element {
  const [setores, setSetores] = useState<Opcao[]>([]);
  const [projetos, setProjetos] = useState<Opcao[]>([]);
  const [tipos, setTipos] = useState<Opcao[]>([]);
  const [erroDasOpcoes, setErroDasOpcoes] = useState<string | null>(null);
  const campoSetor = useRef<RefSelectProps>(null);

  const carregarOpcoes = useCallback(async (): Promise<boolean> => {
    try {
      const [gerencias, projetosLidos, tiposLidos] = await Promise.all([
        getGerencias(),
        lookupProjetos('', { incluir_inativos: true }),
        lookupTiposEvento(''),
      ]);
      setSetores(gerencias.map((g) => ({ value: g.id, label: g.rotulo || g.nome })));
      setProjetos(projetosLidos.map((p) => ({ value: p.id, label: p.label })));
      setTipos(tiposLidos.map((t) => ({ value: t.id, label: t.label })));
      setErroDasOpcoes(null);
      return true;
    } catch (error) {
      setErroDasOpcoes((error as Error).message || 'Tente de novo em instantes.');
      return false;
    }
  }, []);

  useEffect(() => {
    void carregarOpcoes();
  }, [carregarOpcoes]);

  const ativos = contarFiltros(filtros);
  const ativosEmMais = [filtros.uf, filtros.tipo, filtros.coordenador, filtros.fluxo, filtros.google, filtros.modalidade].filter(
    (valor) => valor !== '' && valor !== null,
  ).length;
  const [maisAberto, setMaisAberto] = useState(ativosEmMais > 0);
  // Um filtro de "Mais filtros" que chega ligado (endereço, voltar da edição) abre o bloco.
  useEffect(() => {
    if (ativosEmMais > 0) setMaisAberto(true);
  }, [ativosEmMais]);

  return (
    <form role="search" aria-label="Filtros dos eventos" onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo id="filtro-busca" rotulo="Buscar">
          <Input.Search
            id="filtro-busca"
            value={busca}
            placeholder="Município, projeto, setor…"
            allowClear
            enterButton={<Button type="primary" icon={<SearchOutlined />} aria-label="Aplicar a busca" />}
            onChange={(e: ChangeEvent<HTMLInputElement>) => onBusca(e.target.value)}
            onSearch={onBuscar}
          />
        </Campo>
        <Campo id="filtro-de" rotulo="Evento a partir de">
          <Input id="filtro-de" type="date" value={filtros.de} max={filtros.ate || undefined} onChange={(e) => onFiltro({ de: e.target.value })} />
        </Campo>
        <Campo id="filtro-ate" rotulo="Evento até">
          <Input id="filtro-ate" type="date" value={filtros.ate} min={filtros.de || undefined} onChange={(e) => onFiltro({ ate: e.target.value })} />
        </Campo>
        <Campo id="filtro-status" rotulo="Status">
          <Select
            id="filtro-status"
            className="w-full"
            allowClear
            placeholder="Todos"
            value={filtros.status || undefined}
            options={OPCOES_DE_STATUS}
            onChange={(valor) => onFiltro({ status: valor ?? '' })}
          />
        </Campo>
        <Campo id="filtro-setor" rotulo="Setor">
          <Select
            id="filtro-setor"
            ref={campoSetor}
            className="w-full"
            allowClear
            showSearch
            placeholder="Todos"
            value={filtros.setor ?? undefined}
            options={comReserva(setores, filtros.setor, 'Setor')}
            filterOption={filtrarOpcao}
            onChange={(valor) => onFiltro({ setor: valor ?? null })}
          />
        </Campo>
        <Campo id="filtro-projeto" rotulo="Projeto">
          <Select
            id="filtro-projeto"
            className="w-full"
            allowClear
            showSearch
            placeholder="Todos"
            value={filtros.projeto ?? undefined}
            options={comReserva(projetos, filtros.projeto, 'Projeto')}
            filterOption={filtrarOpcao}
            onChange={(valor) => onFiltro({ projeto: valor ?? null })}
          />
        </Campo>
        <Campo id="filtro-municipio" rotulo="Município">
          <BuscaDoFiltro
            id="filtro-municipio"
            valor={filtros.municipio}
            onChange={(id) => onFiltro({ municipio: id })}
            buscar={buscarMunicipios}
            rotuloConhecido={null}
            resolver={nomeDoMunicipio}
            semRotulo="Município"
            placeholder="Digite o município"
            oQueCarrega="os municípios"
          />
        </Campo>
        <Campo id="filtro-formador" rotulo="Formador">
          <BuscaDoFiltro
            id="filtro-formador"
            valor={filtros.formador}
            onChange={(id) => onFiltro({ formador: id })}
            buscar={buscarPessoas}
            rotuloConhecido={nomeNasLinhas(linhas, filtros.formador, ['FORMADOR'])}
            semRotulo="Pessoa"
            placeholder="Digite o nome"
            oQueCarrega="as pessoas"
          />
        </Campo>
      </div>

      {erroDasOpcoes ? (
        <FalhaAoCarregar
          oque="as opções de setor, projeto e tipo de evento"
          erro={erroDasOpcoes}
          onTentarDeNovo={carregarOpcoes}
          campo={campoSetor}
        />
      ) : null}

      <details open={maisAberto}>
        {/* Controlado: o clique (e Enter e Espaço, que o navegador transforma em clique) alterna o estado. */}
        <summary
          className="cursor-pointer text-sm font-medium"
          onClick={(e) => {
            e.preventDefault();
            setMaisAberto((aberto) => !aberto);
          }}
        >
          Mais filtros{ativosEmMais > 0 ? ` (${ativosEmMais} ${ativosEmMais === 1 ? 'ativo' : 'ativos'})` : ''}
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Campo id="filtro-uf" rotulo="UF">
            <Select
              id="filtro-uf"
              className="w-full"
              allowClear
              showSearch
              placeholder="Todas"
              value={filtros.uf || undefined}
              options={UF_OPTIONS}
              onChange={(valor) => onFiltro({ uf: valor ?? '' })}
            />
          </Campo>
          <Campo id="filtro-tipo" rotulo="Tipo de evento">
            <Select
              id="filtro-tipo"
              className="w-full"
              allowClear
              showSearch
              placeholder="Todos"
              value={filtros.tipo ?? undefined}
              options={comReserva(tipos, filtros.tipo, 'Tipo')}
              filterOption={filtrarOpcao}
              onChange={(valor) => onFiltro({ tipo: valor ?? null })}
            />
          </Campo>
          <Campo id="filtro-coordenador" rotulo="Coordenador">
            <BuscaDoFiltro
              id="filtro-coordenador"
              valor={filtros.coordenador}
              onChange={(id) => onFiltro({ coordenador: id })}
              buscar={buscarPessoas}
              rotuloConhecido={nomeNasLinhas(linhas, filtros.coordenador, ['COORDENADOR', 'COORD_ACOMPANHA'])}
              semRotulo="Pessoa"
              placeholder="Digite o nome"
              oQueCarrega="as pessoas"
            />
          </Campo>
          <Campo id="filtro-fluxo" rotulo="Fluxo">
            <Select
              id="filtro-fluxo"
              className="w-full"
              allowClear
              placeholder="Todos"
              value={filtros.fluxo || undefined}
              options={OPCOES_DE_FLUXO}
              onChange={(valor) => onFiltro({ fluxo: valor ?? '' })}
            />
          </Campo>
          <Campo id="filtro-google" rotulo="Google Agenda">
            <Select
              id="filtro-google"
              className="w-full"
              allowClear
              placeholder="Todos"
              value={filtros.google || undefined}
              options={OPCOES_DE_GOOGLE}
              onChange={(valor) => onFiltro({ google: valor ?? '' })}
            />
          </Campo>
          <Campo id="filtro-modalidade" rotulo="Modalidade">
            <Select
              id="filtro-modalidade"
              className="w-full"
              allowClear
              placeholder="Todas"
              value={filtros.modalidade || undefined}
              options={OPCOES_DE_MODALIDADE}
              onChange={(valor) => onFiltro({ modalidade: valor ?? '' })}
            />
          </Campo>
        </div>
      </details>

      {ativos > 0 ? (
        <div>
          <Button icon={<ClearOutlined aria-hidden="true" />} onClick={onLimpar}>
            Limpar filtros
          </Button>
        </div>
      ) : null}
    </form>
  );
}
