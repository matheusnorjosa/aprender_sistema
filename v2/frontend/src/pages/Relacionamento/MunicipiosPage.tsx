/**
 * Municípios (18/12/2026): escolher um município para abrir o histórico dele (demandas, compras, formações e
 * eventos). Para quem lê as demandas (`access_demandas_municipio`).
 */
import { useRef, type JSX } from 'react';
import { Card, Select, type RefSelectProps } from 'antd';
import { useNavigate } from 'react-router';

import { getMunicipiosDoRelacionamento } from '../../api/relacionamento';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import type { ID, MunicipioOption } from '../../types';
import { filtrarOpcao, useCarga } from './comum';
import { Cabecalho } from './pecas';

const SEM_MUNICIPIOS: MunicipioOption[] = [];

export default function MunicipiosPage(): JSX.Element {
  const navigate = useNavigate();
  const campo = useRef<RefSelectProps>(null);
  const municipios = useCarga(getMunicipiosDoRelacionamento, SEM_MUNICIPIOS);

  return (
    <section
      className="p-3 sm:p-6 bg-gray-100"
      style={{ minHeight: 'calc(100vh - 64px)' }}
      aria-labelledby="municipios-titulo"
    >
      <Card>
        <Cabecalho
          id="municipios-titulo"
          titulo="Municípios"
          subtitulo="Escolha um município para ver, num lugar só, as demandas, as compras, as formações e os eventos dele."
        />
        <label htmlFor="municipio-busca" className="mb-1 block">
          Município
        </label>
        <Select<ID>
          id="municipio-busca"
          ref={campo}
          showSearch
          placeholder="Digite o nome do município"
          className="w-full max-w-md"
          loading={municipios.carregando}
          disabled={municipios.carregando || municipios.erro !== null}
          options={municipios.dados.map((m) => ({ value: m.id, label: `${m.nome} · ${m.uf}` }))}
          filterOption={filtrarOpcao}
          onChange={(id) => void navigate(`/relacionamento/municipios/${id}`)}
        />
        {municipios.erro && (
          <FalhaAoCarregar
            oque="os municípios"
            erro={municipios.erro}
            onTentarDeNovo={municipios.recarregar}
            campo={campo}
            className="mt-3"
          />
        )}
      </Card>
    </section>
  );
}
