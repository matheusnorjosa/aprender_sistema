/**
 * Formulário da visita da Expedição Aprender: a Nova visita e a correção usam o mesmo. O parceiro é texto, com os
 * nomes já usados como sugestão (o sistema ainda não tem cadastro de parceiros). Quem valida é o servidor.
 */
import { useRef, useState, type JSX } from 'react';
import { AutoComplete, Button, DatePicker, Form, Select, message, type RefSelectProps } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';

import { getMunicipiosOptions, getProjetosGeraisOptions, type ProjetoGeralOption } from '../../api/datModule';
import {
  CONTATO_MAX,
  getParceirosDasVisitas,
  type VisitaDetalhe,
  type VisitaPayload,
} from '../../api/relacionamento';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import type { ID, MunicipioOption } from '../../types';
import { errosDosCampos, mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import { filtrarOpcao, useCarga } from './comum';
import { AvisoDeSaida } from './pecas';

interface Valores {
  parceiro: string;
  data: Dayjs | null;
  municipios: ID[];
  colecoes: ID[];
}

const CAMPOS: readonly string[] = ['parceiro', 'data', 'municipios', 'colecoes'];
const SEM_MUNICIPIOS: MunicipioOption[] = [];
const SEM_COLECOES: ProjetoGeralOption[] = [];
const SEM_PARCEIROS: string[] = [];

interface Opcao {
  value: ID;
  label: string;
}

/** O que a visita já tem continua na lista, mesmo desativado depois. */
const comOsAtuais = (opcoes: Opcao[], atuais: Opcao[]): Opcao[] => [
  ...opcoes,
  ...atuais.filter((atual) => !opcoes.some((o) => o.value === atual.value)),
];

interface Props {
  /** A visita a corrigir; sem ela, é uma nova. */
  inicial?: VisitaDetalhe;
  textoSalvar: string;
  /** Há texto não salvo em outra parte da página (o relatório): sair também pergunta. */
  faltaSalvarFora?: boolean;
  onSalvar: (payload: VisitaPayload) => Promise<void>;
  onCancelar: () => void;
}

export default function FormularioVisita({
  inicial,
  textoSalvar,
  faltaSalvarFora = false,
  onSalvar,
  onCancelar,
}: Props): JSX.Element {
  const [form] = Form.useForm<Valores>();
  const [salvando, setSalvando] = useState(false);
  const [mexeu, setMexeu] = useState(false);
  const campoMunicipios = useRef<RefSelectProps>(null);
  const campoColecoes = useRef<RefSelectProps>(null);
  const municipios = useCarga(getMunicipiosOptions, SEM_MUNICIPIOS);
  const colecoes = useCarga(getProjetosGeraisOptions, SEM_COLECOES);
  // Só sugestão: se falhar, o campo segue como texto livre.
  const parceiros = useCarga(getParceirosDasVisitas, SEM_PARCEIROS);

  const opcoesDeMunicipio = comOsAtuais(
    municipios.dados.map((m) => ({ value: m.id, label: `${m.nome} · ${m.uf}` })),
    inicial?.municipios.map((m) => ({ value: m.municipio, label: m.rotulo })) ?? [],
  );
  const opcoesDeColecao = comOsAtuais(
    colecoes.dados.map((c) => ({ value: c.id, label: c.nome })),
    inicial?.colecoes.map((c) => ({ value: c.id, label: c.nome })) ?? [],
  );

  const focar = (campo: string): void => form.scrollToField(campo, { focus: true, block: 'center' });

  const enviar = async (v: Valores): Promise<void> => {
    setSalvando(true);
    try {
      await onSalvar({
        parceiro: v.parceiro.trim(),
        data: v.data ? v.data.format('YYYY-MM-DD') : null,
        municipios: v.municipios,
        colecoes: v.colecoes,
      });
    } catch (error) {
      const noFormulario = errosDosCampos<Valores>(error).filter((c) => CAMPOS.includes(String(c.name)));
      if (noFormulario[0]) {
        form.setFields(noFormulario);
        focar(String(noFormulario[0].name));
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
      name="visita"
      layout="vertical"
      initialValues={{
        parceiro: inicial?.parceiro ?? '',
        data: inicial?.data ? dayjs(inicial.data) : null,
        municipios: inicial?.municipios.map((m) => m.municipio) ?? [],
        colecoes: inicial?.colecoes.map((c) => c.id) ?? [],
      }}
      // O erro do servidor em campo sem regra não sai sozinho: o que a pessoa mexeu fica sem erro.
      onValuesChange={(mudou: Partial<Valores>) => {
        setMexeu(true);
        form.setFields((Object.keys(mudou) as (keyof Valores)[]).map((name) => ({ name, errors: [] })));
      }}
      onFinish={(v) => void enviar(v)}
      onFinishFailed={({ errorFields }) => focar(String(errorFields[0]?.name[0]))}
    >
      <AvisoDeSaida quando={mexeu || faltaSalvarFora} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-4">
        <Form.Item
          label="Parceiro"
          name="parceiro"
          rules={[{ required: true, whitespace: true, message: 'Informe o parceiro.' }]}
          extra="Quem traz os municípios. Digite o nome ou escolha um já usado."
        >
          <AutoComplete
            maxLength={CONTATO_MAX}
            options={parceiros.dados.map((nome) => ({ value: nome, label: nome }))}
            filterOption={filtrarOpcao}
          />
        </Form.Item>
        <Form.Item label="Data da visita" name="data" extra="Ainda sem data? Deixe em branco: fica “a combinar”.">
          <DatePicker
            format="DD/MM/YYYY"
            className="w-full"
            placeholder="A combinar"
            // O Enter confirma a data; sem o `preventDefault`, ele também enviava o formulário.
            onKeyDown={(evento) => {
              if (evento.key === 'Enter') evento.preventDefault();
            }}
          />
        </Form.Item>
      </div>
      <Form.Item
        label="Municípios que vão participar"
        name="municipios"
        rules={[{ required: true, type: 'array', message: 'Escolha ao menos um município.' }]}
        extra={
          municipios.erro && (
            <FalhaAoCarregar
              oque="os municípios"
              erro={municipios.erro}
              onTentarDeNovo={municipios.recarregar}
              campo={campoMunicipios}
            />
          )
        }
      >
        <Select<ID[]>
          ref={campoMunicipios}
          mode="multiple"
          placeholder="Digite o nome do município"
          loading={municipios.carregando}
          disabled={municipios.carregando || municipios.erro !== null}
          options={opcoesDeMunicipio}
          filterOption={filtrarOpcao}
        />
      </Form.Item>
      <Form.Item
        label="Coleções de interesse"
        name="colecoes"
        extra={
          colecoes.erro ? (
            <FalhaAoCarregar
              oque="as coleções"
              erro={colecoes.erro}
              onTentarDeNovo={colecoes.recarregar}
              campo={campoColecoes}
            />
          ) : (
            'A programação da visita é montada a partir delas.'
          )
        }
      >
        <Select<ID[]>
          ref={campoColecoes}
          mode="multiple"
          placeholder="Selecione, se já souber"
          loading={colecoes.carregando}
          disabled={colecoes.carregando || colecoes.erro !== null}
          options={opcoesDeColecao}
          filterOption={filtrarOpcao}
        />
      </Form.Item>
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
