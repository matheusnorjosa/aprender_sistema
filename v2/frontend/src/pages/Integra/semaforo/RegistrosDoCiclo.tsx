/**
 * "Registros do ciclo" (`coordenador/registros?municipio=&familia=`; X-08 do adendo de 03/12): sem desenho no PDF,
 * aberta pelos números da Tela 7.3 (N56) e pelo "ver os N registros do ciclo" (N57). A tabela "Data | Família | Ação |
 * Município | Evidência | Presentes", no padrão da tabela de ocorrências da Ficha, com os filtros no topo (L4a). Os
 * nomes dos municípios não são link (D5).
 */
import type { JSX } from 'react';
import { useSearchParams } from 'react-router';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { formatarDia } from '../ica/componentes/estilos';
import { nomeDoCiclo } from './calendario';
import { coordenadorDaDemonstracao, municipiosDoCoordenador, registrosDoCiclo, type RegistroDoCiclo } from './cicloDoCoordenador';
import { ROTULO_FAMILIA } from './coordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { SeloFamilia } from './componentes/PecasDoCoordenador';
import { LinhaDeFiltros, Selo } from './componentes/PecasDoDesenho';
import { useDadosDoDia } from './diaDoDesenho';
import type { Familia } from './tipos';

export default function RegistrosDoCiclo(): JSX.Element {
  const { dados } = useDadosDoDia();
  const [busca, setBusca] = useSearchParams();
  const coordenador = coordenadorDaDemonstracao(dados);
  const municipios = municipiosDoCoordenador(dados, coordenador);
  // Só vale o que é uma das opções do filtro: um endereço antigo ou digitado não deixa a tela dizer "Todos" e filtrar outra coisa.
  const pedido = busca.get('municipio') ?? '';
  const municipio = municipios.some((m) => String(m.id) === pedido) ? pedido : '';
  const familia = Object.keys(ROTULO_FAMILIA).find((f) => f === busca.get('familia')) ?? '';
  // N56: o número de visitas da 7.3 abre só as visitas (as que contam no Indicador 3); mexer num filtro desfaz o recorte.
  const soI3 = busca.get('i3') === '1';
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };
  const todos = registrosDoCiclo(dados, coordenador, dados.ciclo_atual);
  const linhas = todos.filter((r) => (municipio === '' || String(r.municipio) === municipio) && (familia === '' || r.familia === familia) && (!soI3 || r.noIndicador3));
  const filtrar = (chave: string, valor: string): void => {
    const nova = new URLSearchParams(busca);
    if (valor === '') nova.delete(chave);
    else nova.set(chave, valor);
    nova.delete('i3');
    setBusca(nova, { replace: true });
  };

  const colunas: ColunaResponsiva<RegistroDoCiclo>[] = [
    { title: 'Data', key: 'data', width: 64, className: 'tabular-nums', render: (_v, r) => formatarDia(r.data).slice(0, 5) },
    { title: 'Família', key: 'familia', width: 72, render: (_v, r) => <SeloFamilia familia={r.familia} /> },
    { title: 'Ação', key: 'acao', className: 'break-words', render: (_v, r) => r.acao },
    { title: 'Município', key: 'municipio', className: 'break-words', responsive: VISIVEL_A_PARTIR.md, render: (_v, r) => nomeDe(r.municipio) },
    {
      title: 'Evidência',
      key: 'evidencia',
      width: 150,
      responsive: VISIVEL_A_PARTIR.lg,
      render: (_v, r) => (r.evidencia ? <Selo tom="verde">{r.evidencia}</Selo> : <Selo tom="amarelo">evidência faltando</Selo>),
    },
    { title: 'Presentes', key: 'presentes', width: 160, responsive: VISIVEL_A_PARTIR.lg, render: (_v, r) => r.presentes ?? '—' },
  ];

  return (
    <div className="grid gap-4">
      <p className="m-0">
        {nomeDoCiclo(dados.ciclo_atual)}: {todos.length} {todos.length === 1 ? 'registro' : 'registros'} no ciclo; {linhas.length} com os filtros{soI3 ? ' (só as visitas, que contam no Indicador 3)' : ''}.
      </p>
      <LinhaDeFiltros
        filtros={[
          {
            id: 'registros-municipio',
            rotulo: 'Município',
            valor: municipio,
            opcoes: [['', 'Todos'], ...municipios.map((m) => [String(m.id), nomeDoMunicipio(m)] as const)],
            aoMudar: (v) => filtrar('municipio', v),
          },
          {
            id: 'registros-familia',
            rotulo: 'Família',
            valor: familia,
            opcoes: [['', 'Todas'], ...(Object.keys(ROTULO_FAMILIA) as Familia[]).map((f) => [f, `${f} · ${ROTULO_FAMILIA[f]}`] as const)],
            aoMudar: (v) => filtrar('familia', v),
          },
        ]}
      />
      <ResponsiveTable<RegistroDoCiclo>
        caption={<span className="sr-only">Registros do ciclo</span>}
        rowKey={(r) => r.chave}
        columns={colunas}
        dataSource={linhas}
        pagination={false}
        nomeDaLinha={(r) => `${r.acao}, ${formatarDia(r.data)}`}
        locale={{ emptyText: 'Nenhum registro com estes filtros.' }}
      />
    </div>
  );
}
