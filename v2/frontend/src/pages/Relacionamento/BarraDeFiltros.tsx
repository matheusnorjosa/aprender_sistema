/**
 * Os filtros de uma aba do histórico do município: busca, um campo por coluna que filtra, período, o aviso da
 * contagem (região viva educada) e "Limpar filtros". Quem monta a aba decide se mostra: sem linha, não há o que filtrar.
 */
import { useMemo, useRef, type JSX } from 'react';
import { Button, Input, Select, type InputRef } from 'antd';

import { filtrarOpcao } from './comum';
import { SEM_FILTROS, opcoesDoCampo, textoDaContagem, type FiltroDaAba, type Filtros } from './filtrosDoMunicipio';

export default function BarraDeFiltros<T>({ filtro }: { filtro: FiltroDaAba<T> }): JSX.Element {
  const { aba, registros, filtros, setFiltros, ativo } = filtro;
  const campoDaBusca = useRef<InputRef>(null);
  // Cada aba visitada fica montada: o id leva o nome da aba, para o rótulo achar o campo certo.
  const id = (parte: string): string => `filtro-${aba.id}-${parte}`;
  const opcoes = useMemo(() => aba.campos.map((campo) => opcoesDoCampo(registros, campo)), [aba, registros]);

  const mudar = (parte: Partial<Filtros>): void => setFiltros((atuais) => ({ ...atuais, ...parte }));
  const escolher = (chave: string, valor: string | undefined): void =>
    setFiltros(({ escolhas: { [chave]: _antes, ...demais }, ...resto }) => ({
      ...resto,
      escolhas: valor === undefined ? demais : { ...demais, [chave]: valor },
    }));
  const limpar = (): void => {
    setFiltros(SEM_FILTROS);
    campoDaBusca.current?.focus();
  };

  return (
    <>
      <div role="search" aria-label={aba.titulo} className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2">
          <label htmlFor={id('busca')} className="mb-1 block">
            Buscar
          </label>
          <Input
            id={id('busca')}
            ref={campoDaBusca}
            type="search"
            value={filtros.texto}
            onChange={(evento) => mudar({ texto: evento.target.value })}
            placeholder={aba.busca}
          />
        </div>
        {aba.campos.map((campo, i) => (
          <div key={campo.chave}>
            <label htmlFor={id(campo.chave)} className="mb-1 block">
              {campo.rotulo}
            </label>
            <Select<string>
              id={id(campo.chave)}
              allowClear
              // Opção fixa é curta e dá para ler toda; a tirada dos dados pode ser longa ou ter muitas.
              showSearch={campo.opcoes === undefined}
              virtual={campo.opcoes === undefined}
              filterOption={filtrarOpcao}
              // O menu abre na largura do nome mais comprido: no celular o campo é estreito e cortaria "Novo Lendo 1" de "Novo Lendo 2".
              popupMatchSelectWidth={false}
              placeholder={campo.todos}
              className="w-full"
              value={filtros.escolhas[campo.chave] ?? null}
              onChange={(valor: string | undefined) => escolher(campo.chave, valor)}
              options={opcoes[i] ?? []}
            />
          </div>
        ))}
        <fieldset className="col-span-2 m-0 min-w-0 border-0 p-0">
          <legend className="mb-1 p-0">{aba.periodo}</legend>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={id('de')} className="mb-1 block">
                De
              </label>
              <Input id={id('de')} type="date" value={filtros.de} max={filtros.ate || undefined} onChange={(evento) => mudar({ de: evento.target.value })} />
            </div>
            <div>
              <label htmlFor={id('ate')} className="mb-1 block">
                Até
              </label>
              <Input id={id('ate')} type="date" value={filtros.ate} min={filtros.de || undefined} onChange={(evento) => mudar({ ate: evento.target.value })} />
            </div>
          </div>
        </fieldset>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p aria-live="polite" className="m-0 tabular-nums">
          {textoDaContagem(filtro)}
        </p>
        {ativo && <Button onClick={limpar}>Limpar filtros</Button>}
      </div>
    </>
  );
}
