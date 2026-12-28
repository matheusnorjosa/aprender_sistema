/**
 * Categorias de demanda (policy `manage_demandas_municipio`): adicionar, renomear (Enter ou sair do
 * campo) e ativar ou desativar. Não há exclusão: a demanda já registrada guarda a categoria dela.
 */
import { useEffect, useRef, useState, type JSX } from 'react';
import { Button, Card, Form, Grid, Input, message } from 'antd';

import {
  NOME_CATEGORIA_MAX,
  atualizarCategoria,
  criarCategoria,
  listCategorias,
  type CategoriaDemanda,
} from '../../api/relacionamento';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { errosDosCampos, mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import { useCarga } from './comum';
import { Cabecalho, Confirmacao, Etiqueta } from './pecas';

const SEM_CATEGORIAS: CategoriaDemanda[] = [];
const SEM_NOME = 'Escreva o nome da categoria.';

/** O nome editável na própria linha; vazio ou recusado volta ao nome salvo. */
function NomeDaCategoria({
  categoria,
  onRenomear,
}: {
  categoria: CategoriaDemanda;
  onRenomear: (nome: string) => Promise<boolean>;
}): JSX.Element {
  const [nome, setNome] = useState(categoria.nome);
  const gravando = useRef(false);

  useEffect(() => setNome(categoria.nome), [categoria.nome]);

  const confirmar = async (): Promise<void> => {
    const novo = nome.trim();
    if (gravando.current || novo === categoria.nome) return;
    if (!novo) {
      message.warning(SEM_NOME);
      setNome(categoria.nome);
      return;
    }
    gravando.current = true;
    if (!(await onRenomear(novo))) setNome(categoria.nome);
    gravando.current = false;
  };

  return (
    // Área que cresce, e não linha única: a 360 px o nome aparecia cortado. O nome continua sem quebra de linha.
    <Input.TextArea
      aria-label={`Nome da categoria ${categoria.nome}`}
      size="large"
      autoSize
      maxLength={NOME_CATEGORIA_MAX}
      value={nome}
      onChange={(evento) => setNome(evento.target.value.replace(/[\r\n]+/g, ' '))}
      onPressEnter={(evento) => {
        evento.preventDefault();
        void confirmar();
      }}
      onBlur={() => void confirmar()}
      onKeyDown={(evento) => {
        if (evento.key === 'Escape') setNome(categoria.nome);
      }}
    />
  );
}

export default function CategoriasPage(): JSX.Element {
  const categorias = useCarga(listCategorias, SEM_CATEGORIAS);
  const [form] = Form.useForm<{ nome: string }>();
  const [adicionando, setAdicionando] = useState(false);
  const [alternando, setAlternando] = useState<number | null>(null);
  // Confirmação do "Adicionar": recebe o foco (a `n` nova a mostra de novo, mesmo com o mesmo texto).
  const [adicionada, setAdicionada] = useState<{ texto: string; n: number } | null>(null);
  const adicionadas = useRef(0);
  const compacto = !Grid.useBreakpoint().sm;

  /** A resposta da escrita não traz o total de demandas: o que já está na tela fica. */
  const aplicar = (salva: CategoriaDemanda): void => {
    categorias.setDados((atuais) => atuais.map((c) => (c.id === salva.id ? { ...c, ...salva } : c)));
  };

  const renomear = async (categoria: CategoriaDemanda, nome: string): Promise<boolean> => {
    try {
      aplicar(await atualizarCategoria(categoria.id, { nome }));
      message.success('Categoria renomeada.');
      return true;
    } catch (error) {
      message.error(`Não foi possível renomear: ${mensagemDoErro(error)}`);
      return false;
    }
  };

  const alternar = async (categoria: CategoriaDemanda): Promise<void> => {
    setAlternando(categoria.id);
    try {
      aplicar(await atualizarCategoria(categoria.id, { ativa: !categoria.ativa }));
      message.success(`Categoria “${categoria.nome}” ${categoria.ativa ? 'desativada' : 'ativada'}.`);
    } catch (error) {
      message.error(`Não foi possível mudar a categoria: ${mensagemDoErro(error)}`);
    } finally {
      setAlternando(null);
    }
  };

  const adicionar = async ({ nome }: { nome: string }): Promise<void> => {
    // A confirmação da categoria anterior sai: se esta tentativa for recusada, ela não pode ficar sob o erro do campo.
    setAdicionada(null);
    setAdicionando(true);
    try {
      await criarCategoria(nome.trim());
      form.setFieldValue('nome', '');
      setAdicionada({ texto: `Categoria “${nome.trim()}” adicionada.`, n: ++adicionadas.current });
      await categorias.recarregar();
    } catch (error) {
      const campos = errosDosCampos<{ nome: string }>(error);
      if (campos.length) form.setFields(campos);
      else message.error(`Não foi possível adicionar: ${mensagemDoErro(error)}`);
    } finally {
      setAdicionando(false);
    }
  };

  const colunas: ColunaResponsiva<CategoriaDemanda>[] = [
    {
      title: 'Categoria',
      key: 'nome',
      render: (_, categoria) => (
        <NomeDaCategoria categoria={categoria} onRenomear={(nome) => renomear(categoria, nome)} />
      ),
    },
    {
      title: 'Demandas',
      key: 'total',
      width: 120,
      responsive: VISIVEL_A_PARTIR.sm,
      className: 'tabular-nums',
      render: (_, categoria) => categoria.total_demandas ?? 0,
    },
    {
      title: 'Situação',
      key: 'situacao',
      width: compacto ? 112 : 200,
      render: (_, categoria) => (
        <div className="flex flex-wrap items-center gap-y-1">
          <Etiqueta cor={categoria.ativa ? 'green' : 'default'}>{categoria.ativa ? 'Ativa' : 'Inativa'}</Etiqueta>
          <Button
            aria-label={`${categoria.ativa ? 'Desativar' : 'Ativar'} a categoria ${categoria.nome}`}
            loading={alternando === categoria.id}
            onClick={() => void alternar(categoria)}
          >
            {categoria.ativa ? 'Desativar' : 'Ativar'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="categorias-titulo">
      <Card styles={{ body: { padding: compacto ? 12 : 24 } }}>
        <Cabecalho
          id="categorias-titulo"
          titulo="Categorias de demanda"
          subtitulo="As categorias organizam as demandas e alimentam o relatório mensal."
          voltar={{ para: '/relacionamento/demandas', texto: 'Voltar às demandas' }}
        />

        <ResponsiveTable<CategoriaDemanda>
          columns={colunas}
          dataSource={categorias.dados}
          rowKey="id"
          nomeDaLinha={(categoria) => categoria.nome}
          loading={categorias.carregando && categorias.dados.length === 0}
          erro={categorias.erro}
          onTentarDeNovo={() => void categorias.recarregar()}
          pagination={false}
          locale={{
            emptyText: categorias.carregando ? ' ' : 'Ainda não há categorias. Adicione a primeira para registrar demandas.',
          }}
        />

        <Form
          form={form}
          name="categoria"
          layout="vertical"
          onFinish={(v) => void adicionar(v)}
          // Campo vazio nem chega ao `adicionar`: a confirmação anterior não pode ficar sob o erro do campo.
          onFinishFailed={() => setAdicionada(null)}
          className="mt-4"
        >
          <h2 className="mb-2 text-base font-semibold">Nova categoria</h2>
          <Form.Item
            label="Nome da nova categoria"
            name="nome"
            rules={[{ required: true, whitespace: true, message: SEM_NOME }]}
          >
            <Input size="large" maxLength={NOME_CATEGORIA_MAX} placeholder="Ex.: Elogios e sugestões" />
          </Form.Item>
          <Button type="primary" size="large" htmlType="submit" loading={adicionando}>
            Adicionar categoria
          </Button>
          {adicionada && <Confirmacao key={adicionada.n} texto={adicionada.texto} className="mt-3" />}
        </Form>
      </Card>
    </section>
  );
}
