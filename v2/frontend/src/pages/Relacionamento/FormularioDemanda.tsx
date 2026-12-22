/**
 * Formulário da demanda: a Nova demanda e a correção (no Drawer de detalhe) usam o mesmo.
 *
 * O prazo é sugerido (1 dia depois do contato; 7 com Logística ou Galpão) só na demanda nova e só
 * enquanto a pessoa não mexe nele. Quem valida é o servidor: o erro dele aparece no campo.
 */
import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { Alert, Button, Checkbox, DatePicker, Form, Input, Radio, Select, message, type RefSelectProps } from 'antd';
import type { RadioRef } from 'antd/es/radio';
import dayjs, { type Dayjs } from 'dayjs';

import {
  AREAS,
  CANAIS,
  CONTATO_MAX,
  DESCRICAO_MAX,
  OBSERVACAO_MAX,
  TIPOS_DEMANDA,
  listCategorias,
  type AreaDemanda,
  type CanalDemanda,
  type CategoriaDemanda,
  type DemandaDetalhe,
  type DemandaPayload,
  type TipoDemanda,
} from '../../api/relacionamento';
import { getMunicipiosOptions, getProjetosGeraisOptions, type ProjetoGeralOption } from '../../api/datModule';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import type { ID, MunicipioOption } from '../../types';
import { errosDosCampos, mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import { filtrarOpcao, hojeFortaleza, useCarga } from './comum';
import { AvisoDeSaida } from './pecas';

interface Valores {
  municipio?: ID;
  colecao?: ID | null;
  data_contato: Dayjs;
  canal: CanalDemanda;
  tipo?: TipoDemanda;
  categoria?: ID;
  prazo: Dayjs | null;
  descricao: string;
  areas: AreaDemanda[];
  contato_cargo: string;
  contato_nome: string;
  observacao_interna: string;
}

const CAMPOS: readonly string[] = [
  'municipio',
  'colecao',
  'data_contato',
  'canal',
  'tipo',
  'categoria',
  'prazo',
  'descricao',
  'areas',
  'contato_cargo',
  'contato_nome',
  'observacao_interna',
];

/** Os campos do bloco "Mais detalhes": com erro num deles, o bloco abre. */
const EM_MAIS_DETALHES: readonly string[] = ['contato_nome', 'observacao_interna'];

const SEM_MUNICIPIOS: MunicipioOption[] = [];
const SEM_COLECOES: ProjetoGeralOption[] = [];
const SEM_CATEGORIAS: CategoriaDemanda[] = [];

/** `role` não está no tipo dos grupos do AntD, mas vai para o elemento: sem ele o rótulo não nomeia o grupo. */
const grupo = (role: 'radiogroup' | 'group', rotulo: string) => ({ role, 'aria-labelledby': rotulo });

/** Três colunas quando cabem, uma no celular e no Drawer estreito: sem rolagem horizontal. */
const COLUNAS = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-x-4';

const pedeMaisPrazo = (areas: readonly AreaDemanda[]): boolean => areas.includes('LOGISTICA') || areas.includes('GALPAO');

const prazoSugerido = (contato: Dayjs, areas: readonly AreaDemanda[]): Dayjs =>
  contato.add(pedeMaisPrazo(areas) ? 7 : 1, 'day');

function valoresIniciais(demanda: DemandaDetalhe | undefined): Partial<Valores> {
  if (!demanda) {
    const hoje = dayjs(hojeFortaleza());
    return {
      data_contato: hoje,
      canal: 'WHATSAPP',
      prazo: prazoSugerido(hoje, []),
      descricao: '',
      areas: [],
      contato_cargo: '',
      contato_nome: '',
      observacao_interna: '',
    };
  }
  return {
    municipio: demanda.municipio,
    colecao: demanda.colecao,
    data_contato: dayjs(demanda.data_contato),
    canal: demanda.canal,
    tipo: demanda.tipo,
    ...(demanda.categoria !== null && { categoria: demanda.categoria }),
    prazo: demanda.prazo ? dayjs(demanda.prazo) : null,
    descricao: demanda.descricao,
    areas: demanda.areas,
    contato_cargo: demanda.contato_cargo,
    contato_nome: demanda.contato_nome ?? '',
    observacao_interna: demanda.observacao_interna ?? '',
  };
}

interface Props {
  /** A demanda a corrigir; sem ela, é uma nova. */
  inicial?: DemandaDetalhe;
  textoSalvar: string;
  onSalvar: (payload: DemandaPayload) => Promise<void>;
  onCancelar: () => void;
}

export default function FormularioDemanda({ inicial, textoSalvar, onSalvar, onCancelar }: Props): JSX.Element {
  const [form] = Form.useForm<Valores>();
  const [valores] = useState(() => valoresIniciais(inicial));
  const [salvando, setSalvando] = useState(false);
  const [mexeu, setMexeu] = useState(false);
  const prazoTocado = useRef(inicial !== undefined);
  const detalhes = useRef<HTMLDetailsElement>(null);
  const primeiroTipo = useRef<RadioRef>(null);
  const campoMunicipio = useRef<RefSelectProps>(null);
  const campoColecao = useRef<RefSelectProps>(null);
  const campoCategoria = useRef<RefSelectProps>(null);

  const municipios = useCarga(getMunicipiosOptions, SEM_MUNICIPIOS);
  const colecoes = useCarga(getProjetosGeraisOptions, SEM_COLECOES);
  const categorias = useCarga(listCategorias, SEM_CATEGORIAS);
  const areas = Form.useWatch('areas', form) ?? valores.areas ?? [];

  // Na correção, o que a demanda já tem continua na lista, mesmo desativado depois.
  const opcoesDeMunicipio = municipios.dados.map((m) => ({ value: m.id, label: `${m.nome} · ${m.uf}` }));
  if (inicial && !opcoesDeMunicipio.some((o) => o.value === inicial.municipio)) {
    opcoesDeMunicipio.push({ value: inicial.municipio, label: inicial.municipio_rotulo });
  }
  const opcoesDeColecao = colecoes.dados.map((c) => ({ value: c.id, label: c.nome }));
  if (inicial?.colecao != null && !opcoesDeColecao.some((o) => o.value === inicial.colecao)) {
    opcoesDeColecao.push({ value: inicial.colecao, label: inicial.colecao_nome ?? String(inicial.colecao) });
  }
  const ativas = categorias.dados.filter((c) => c.ativa);
  const opcoesDeCategoria = ativas.map((c) => ({ value: c.id, label: c.nome }));
  if (inicial?.categoria != null && !opcoesDeCategoria.some((o) => o.value === inicial.categoria)) {
    opcoesDeCategoria.push({ value: inicial.categoria, label: `${inicial.categoria_nome ?? ''} (inativa)` });
  }
  const hoje = hojeFortaleza();
  const semCategoria = !categorias.carregando && !categorias.erro && opcoesDeCategoria.length === 0;

  // Em outra aba, para não perder o que já foi escrito; a cada volta, a lista já traz a categoria criada lá.
  const { recarregar } = categorias;
  useEffect(() => {
    const aoVoltar = (): void => void recarregar();
    window.addEventListener('focus', aoVoltar);
    return () => window.removeEventListener('focus', aoVoltar);
  }, [recarregar]);
  const gerenciarCategorias = (
    <a
      href="/relacionamento/categorias"
      target="_blank"
      rel="noreferrer"
      className="underline"
    >
      Gerenciar categorias (abre em outra aba)
    </a>
  );

  // O calendário aberto fecha no Esc, mas deixa o evento subir: sem segurar, o mesmo Esc cancelaria a correção.
  // O Enter confirma a data: sem o `preventDefault`, ele também enviava (e gravava) o formulário.
  const calendarioAberto = useRef(false);
  const teclasDoCalendario = {
    onOpenChange: (aberto: boolean) => {
      calendarioAberto.current = aberto;
    },
    onKeyDown: (evento: KeyboardEvent) => {
      if (evento.key === 'Escape' && calendarioAberto.current) evento.stopPropagation();
      if (evento.key === 'Enter') evento.preventDefault();
    },
  };

  const aoMudar = (mudou: Partial<Valores>, todos: Valores): void => {
    setMexeu(true);
    // O erro do servidor em campo sem regra não sai sozinho: o que a pessoa mexeu fica sem erro (com regra, revalida).
    form.setFields((Object.keys(mudou) as (keyof Valores)[]).map((name) => ({ name, errors: [] })));
    if ('prazo' in mudou) {
      prazoTocado.current = true;
    } else if (!prazoTocado.current && ('areas' in mudou || 'data_contato' in mudou)) {
      form.setFieldValue('prazo', prazoSugerido(todos.data_contato, todos.areas));
    }
  };

  const focar = (campo: string): void => {
    // O Radio.Group não tem `focus()`: o foco vai na primeira opção.
    if (campo === 'tipo') primeiroTipo.current?.focus();
    else form.scrollToField(campo, { focus: true, block: 'center' });
  };

  const enviar = async (v: Valores): Promise<void> => {
    setSalvando(true);
    try {
      await onSalvar({
        municipio: v.municipio!,
        colecao: v.colecao ?? null,
        data_contato: v.data_contato.format('YYYY-MM-DD'),
        canal: v.canal,
        tipo: v.tipo!,
        categoria: v.categoria!,
        descricao: v.descricao.trim(),
        prazo: v.prazo ? v.prazo.format('YYYY-MM-DD') : null,
        areas: v.areas,
        contato_cargo: v.contato_cargo.trim(),
        contato_nome: v.contato_nome.trim(),
        observacao_interna: v.observacao_interna.trim(),
      });
    } catch (error) {
      const noFormulario = errosDosCampos<Valores>(error).filter((c) => CAMPOS.includes(String(c.name)));
      const primeiro = noFormulario[0];
      if (primeiro) {
        form.setFields(noFormulario);
        if (detalhes.current && noFormulario.some((c) => EM_MAIS_DETALHES.includes(String(c.name)))) {
          detalhes.current.open = true;
        }
        focar(String(primeiro.name));
      } else {
        message.error(`Não foi possível salvar: ${mensagemDoErro(error)}`);
      }
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Form<Valores>
      form={form}
      name="demanda"
      layout="vertical"
      initialValues={valores}
      onValuesChange={aoMudar}
      onFinish={(v) => void enviar(v)}
      onFinishFailed={({ errorFields }) => focar(String(errorFields[0]?.name[0]))}
    >
      <AvisoDeSaida quando={mexeu} />
      <div className={COLUNAS}>
        <Form.Item
          label="Município"
          name="municipio"
          rules={[{ required: true, message: 'Escolha o município.' }]}
          extra={
            municipios.erro && (
              <FalhaAoCarregar
                oque="os municípios"
                erro={municipios.erro}
                onTentarDeNovo={municipios.recarregar}
                campo={campoMunicipio}
              />
            )
          }
        >
          <Select
            ref={campoMunicipio}
            showSearch
            placeholder="Selecione"
            loading={municipios.carregando}
            disabled={municipios.carregando || municipios.erro !== null}
            options={opcoesDeMunicipio}
            filterOption={filtrarOpcao}
          />
        </Form.Item>
        <Form.Item
          label="Coleção"
          name="colecao"
          extra={
            colecoes.erro && (
              <FalhaAoCarregar
                oque="as coleções"
                erro={colecoes.erro}
                onTentarDeNovo={colecoes.recarregar}
                campo={campoColecao}
              />
            )
          }
        >
          <Select
            ref={campoColecao}
            showSearch
            allowClear
            placeholder="Não se aplica"
            filterOption={filtrarOpcao}
            loading={colecoes.carregando}
            disabled={colecoes.carregando || colecoes.erro !== null}
            options={opcoesDeColecao}
          />
        </Form.Item>
        <Form.Item label="Data do contato" name="data_contato">
          <DatePicker
            format="DD/MM/YYYY"
            allowClear={false}
            className="w-full"
            // O contato já aconteceu: sem data futura (o servidor também recusa).
            disabledDate={(dia) => dia.isAfter(hoje, 'day')}
            {...teclasDoCalendario}
          />
        </Form.Item>
      </div>

      <Form.Item label={<span id="demanda-canal-rotulo">Como chegou</span>} name="canal">
        <Radio.Group {...grupo('radiogroup', 'demanda-canal-rotulo')}>
          {CANAIS.map((c) => (
            <Radio key={c.value} value={c.value}>
              {c.label}
            </Radio>
          ))}
        </Radio.Group>
      </Form.Item>
      <Form.Item
        label={<span id="demanda-tipo-rotulo">Tipo</span>}
        name="tipo"
        rules={[{ required: true, message: 'Escolha o tipo da demanda.' }]}
      >
        <Radio.Group {...grupo('radiogroup', 'demanda-tipo-rotulo')}>
          {TIPOS_DEMANDA.map((t, i) => (
            <Radio key={t.value} value={t.value} {...(i === 0 && { ref: primeiroTipo })}>
              {t.label}
            </Radio>
          ))}
        </Radio.Group>
      </Form.Item>

      <div className={COLUNAS}>
        <Form.Item
          label="Categoria"
          name="categoria"
          rules={[{ required: true, message: 'Escolha a categoria.' }]}
          extra={
            <>
              {categorias.erro && (
                <FalhaAoCarregar
                  oque="as categorias"
                  erro={categorias.erro}
                  onTentarDeNovo={categorias.recarregar}
                  campo={campoCategoria}
                />
              )}
              {!semCategoria && gerenciarCategorias}
            </>
          }
        >
          <Select
            ref={campoCategoria}
            placeholder="Selecione"
            loading={categorias.carregando}
            disabled={(categorias.carregando && ativas.length === 0) || categorias.erro !== null || semCategoria}
            options={opcoesDeCategoria}
          />
        </Form.Item>
        <Form.Item
          label="Prazo para retornar ao município"
          name="prazo"
          {...(!inicial && {
            extra: pedeMaisPrazo(areas)
              ? 'Com Logística ou Galpão o prazo costuma ser maior: sugerimos 7 dias.'
              : 'Prazo imediato, como de costume.',
          })}
        >
          <DatePicker format="DD/MM/YYYY" className="w-full" {...teclasDoCalendario} />
        </Form.Item>
      </div>
      {semCategoria && (
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message={
            <>
              Ainda não há categoria ativa. Crie uma em {gerenciarCategorias}.
            </>
          }
        />
      )}

      <Form.Item
        label="O que o município pediu ou relatou"
        name="descricao"
        rules={[{ required: true, whitespace: true, message: 'Descreva o que o município pediu ou relatou.' }]}
      >
        <Input.TextArea
          rows={3}
          maxLength={DESCRICAO_MAX}
          placeholder="Ex.: O kit do 3º ano chegou sem o caderno de atividades."
        />
      </Form.Item>
      <Form.Item
        label={<span id="demanda-areas-rotulo">Áreas envolvidas</span>}
        name="areas"
        extra="Marque todas as áreas que precisam agir. Com Logística ou Galpão, o prazo sugerido sobe para 7 dias."
      >
        <Checkbox.Group {...grupo('group', 'demanda-areas-rotulo')} options={[...AREAS]} />
      </Form.Item>
      <Form.Item
        label="Cargo do contato no município"
        name="contato_cargo"
        rules={[{ required: true, whitespace: true, message: 'Informe o cargo do contato no município.' }]}
        extra="Nunca escreva telefone, e-mail ou CPF."
      >
        <Input maxLength={CONTATO_MAX} placeholder="Ex.: Secretária de Educação" autoComplete="off" />
      </Form.Item>

      <details
        ref={detalhes}
        className="mb-4"
        open={Boolean(inicial?.contato_nome || inicial?.observacao_interna)}
      >
        <summary className="cursor-pointer py-2 font-semibold">Mais detalhes</summary>
        <div className="mt-3">
          <Form.Item label="Pessoa de contato no município" name="contato_nome">
            <Input maxLength={CONTATO_MAX} placeholder="Nome, só se a pessoa quiser" autoComplete="off" />
          </Form.Item>
          <Form.Item label="Observação interna" name="observacao_interna">
            <Input.TextArea rows={2} maxLength={OBSERVACAO_MAX} placeholder="Visível só para a equipe" />
          </Form.Item>
        </div>
      </details>

      <div className="flex flex-wrap gap-2">
        <Button type="primary" htmlType="submit" size="large" loading={salvando}>
          {textoSalvar}
        </Button>
        <Button size="large" onClick={onCancelar} disabled={salvando}>
          Cancelar
        </Button>
      </div>
    </Form>
  );
}
