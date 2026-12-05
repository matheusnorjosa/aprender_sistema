/**
 * Plano de ação do município (`municipio/:id/plano-acao`, X-06; N14 da Ficha). Sem desenho no PDF: montado só com as
 * peças do desenho. O plano é um cadastro próprio (Desenho V3, p. 5 e 15): as ações, o responsável, o prazo e a data de
 * pactuação com a Secretaria. As gestoras de referência e pedagógica cadastram (d3 p14, "Quem age"); cadastrar conclui a
 * tarefa "Plano de ação pactuado" ("Plano cadastrado"). A SPE e a Líder consultam.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { Alert, Grid } from 'antd';

import ResponsiveTable, { type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { BotaoPrincipal, BotaoSecundario, CartaoZona } from './componentes/PecasDoDesenho';
import { SituacaoDaTarefa } from './componentes/SituacaoDaTarefa';
import { RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import { daReferencia } from './rede';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { AcaoDoPlanoDeAcao } from './tipos';

/** d3 p14: o plano de ação pactuado é da gestora de referência e da gestora pedagógica. */
const CADASTRAM: readonly ChavePerfil[] = ['gestora_referencia', 'pedagogica'];

const VAZIA: AcaoDoPlanoDeAcao = { descricao: '', responsavel: '', prazo: '' };

/** X-06: "as colunas ações, responsável, prazo"; a data de pactuação vai na linha de cima, uma vez por plano. */
const COLUNAS: ColunaResponsiva<AcaoDoPlanoDeAcao & { n: number }>[] = [
  { title: 'Ações', dataIndex: 'descricao', key: 'descricao', className: 'break-words' },
  { title: 'Responsável', dataIndex: 'responsavel', key: 'responsavel', className: 'break-words' },
  { title: 'Prazo', key: 'prazo', width: 112, className: 'tabular-nums', render: (_v, a) => formatarDia(a.prazo) },
];

export default function PlanoDeAcao(): JSX.Element {
  const { id } = useParams();
  const { dados, planos, registrarPlanoDeAcao } = useSemaforoDemo();
  const { perfil, gestoraDaDemo } = usePerfil();
  const telas = Grid.useBreakpoint();
  // A tela de onde a Ficha foi aberta (`voltarDaFicha`) vai e volta junto.
  const estado: unknown = useLocation().state;
  const [pactuadoEm, setPactuadoEm] = useState('');
  const [acoes, setAcoes] = useState<AcaoDoPlanoDeAcao[]>([{ ...VAZIA }]);
  const [erros, setErros] = useState<string[]>([]);
  // `vez` muda a cada cadastro: o mesmo texto no 2º cadastro seguido não mudaria o estado, e o foco não voltaria ao aviso.
  const [aviso, setAviso] = useState<{ texto: string; vez: number } | null>(null);
  // O campo que recebe o foco depois da próxima pintura: o da ação nova ou o da anterior à que saiu.
  const [foco, setFoco] = useState<string | null>(null);
  const refAviso = useRef<HTMLParagraphElement>(null);
  const refErros = useRef<HTMLDivElement>(null);
  const base = useId();

  useEffect(() => {
    if (aviso) refAviso.current?.focus();
  }, [aviso]);
  useEffect(() => {
    if (erros.length > 0) refErros.current?.focus();
  }, [erros]);
  useEffect(() => {
    if (foco === null) return;
    document.getElementById(foco)?.focus();
    setFoco(null);
  }, [foco]);

  const m = dados.municipios.find((x) => String(x.id) === id);
  if (!m) return <Alert type="warning" showIcon message="Município não encontrado." />;

  const nome = nomeDoMunicipio(m);
  // A última tarefa do plano: a da vez em que o município ficou vermelho por último.
  const tarefa = dados.tarefas.filter((t) => t.municipio === m.id && t.chave === 'plano_acao').at(-1);
  const plano = planos.filter((p) => p.municipio === m.id).at(-1);
  // A gestora de referência cadastra só nos municípios da carteira dela (também a gestora padrão da demonstração, sem
  // escolha: `daReferencia`, a mesma regra da Ficha); a gestora pedagógica, em todos (Para validar).
  const foraDaCarteira = !daReferencia(dados, perfil.chave, gestoraDaDemo, m);
  const podeCadastrar = CADASTRAM.includes(perfil.chave) && tarefa !== undefined && !foraDaCarteira;

  const mudar = (i: number, campo: keyof AcaoDoPlanoDeAcao, valor: string): void =>
    setAcoes((lista) => lista.map((a, k) => (k === i ? { ...a, [campo]: valor } : a)));

  const cadastrar = (e: FormEvent): void => {
    e.preventDefault();
    const r = registrarPlanoDeAcao(m.id, pactuadoEm, acoes, perfil.selo ?? perfil.nome);
    if (!r.ok) {
      setErros(r.erros);
      return;
    }
    setErros([]);
    setAcoes([{ ...VAZIA }]);
    setPactuadoEm('');
    setAviso((a) => ({ texto: `Plano cadastrado para ${nome}. A tarefa "Plano de ação pactuado" foi concluída com ele.`, vez: (a?.vez ?? 0) + 1 }));
  };

  /** O erro do campo (o mesmo do resumo), ligado a ele por `aria-describedby` (WCAG 3.3.1). */
  const erroDe = (...inicios: string[]): string | undefined => erros.find((x) => inicios.some((i) => x.startsWith(i)));
  const erroDoCampo = (idDoErro: string, texto: string | undefined): JSX.Element | null =>
    texto ? (
      <p id={idDoErro} className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.tons.vermelho.texto }}>
        {texto}
      </p>
    ) : null;
  const ligacao = (idDoCampo: string, texto: string | undefined) => (texto ? { 'aria-invalid': true, 'aria-describedby': `${idDoCampo}-erro` } : {});

  const adicionar = (): void => {
    setAcoes((lista) => [...lista, { ...VAZIA }]);
    setFoco(`${base}-d${acoes.length}`);
  };
  const remover = (i: number): void => {
    setAcoes((lista) => lista.filter((_, k) => k !== i));
    // Os números das ações mudam: os erros de antes deixariam de bater com elas.
    setErros([]);
    setFoco(`${base}-d${Math.max(0, i - 1)}`);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0">
        <Link to={`${RAIZ}/municipio/${m.id}`} state={estado}>
          Ficha de {nome}
        </Link>
      </p>
      {/* Sem `role="status"`: o aviso recebe o foco e é lido por ele (com os dois, era lido duas vezes). */}
      <p ref={refAviso} tabIndex={-1} className={aviso ? 'm-0 font-semibold' : 'sr-only'}>
        {aviso?.texto}
      </p>
      <CartaoZona titulo={`Plano de ação · ${nome}`}>
        <p className="m-0 mb-3 flex flex-wrap items-center gap-2">
          {tarefa ? (
            <>
              Prazo para pactuar o plano: {formatarDia(tarefa.prazo_em.slice(0, 10))} <SituacaoDaTarefa tarefa={tarefa} hoje={dados.data_referencia} />
            </>
          ) : (
            'O município não ficou vermelho: não há plano de ação a pactuar.'
          )}
        </p>
        {plano ? (
          <>
            <p className="m-0 mb-3">
              Pactuado com a Secretaria em {formatarDia(plano.pactuado_em)} · cadastrado por {plano.registrado_por} em {formatarDia(plano.registrado_em)}
            </p>
            {/* 4.2: abaixo de 768 px, um cartão por ação, como na tabela de tarefas (as 3 colunas partiam as palavras). */}
            {telas.md ? (
              <ResponsiveTable<AcaoDoPlanoDeAcao & { n: number }>
                caption={<span className="sr-only">Ações do plano de ação de {nome}</span>}
                rowKey={(a) => String(a.n)}
                columns={COLUNAS}
                dataSource={plano.acoes.map((a, n) => ({ ...a, n }))}
                pagination={false}
                nomeDaLinha={(a) => a.descricao}
              />
            ) : (
              <ol aria-label={`Ações do plano de ação de ${nome}`} className="m-0 list-none space-y-2 p-0">
                {plano.acoes.map((a, n) => (
                  <li key={n} className="rounded-[10px] border border-solid bg-white p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
                    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                      <dt className="font-semibold">Ações</dt>
                      <dd className="m-0 break-words">{a.descricao}</dd>
                      <dt className="font-semibold">Responsável</dt>
                      <dd className="m-0 break-words">{a.responsavel}</dd>
                      <dt className="font-semibold">Prazo</dt>
                      <dd className="m-0 tabular-nums">{formatarDia(a.prazo)}</dd>
                    </dl>
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : (
          <p className="m-0">Nenhum plano cadastrado.</p>
        )}
      </CartaoZona>

      {foraDaCarteira && tarefa && <p className="m-0">Este município não é da sua carteira: o plano é cadastrado pela gestora de referência dele ou pela gestora pedagógica.</p>}

      {podeCadastrar && (
        <CartaoZona titulo={plano ? 'Cadastrar um novo plano' : 'Cadastrar o plano'}>
          <form noValidate onSubmit={cadastrar} className="flex flex-col gap-3">
            {/* Sem `role="alert"`: a caixa recebe o foco e é lida por ele (com os dois, era lida duas vezes). */}
            {erros.length > 0 && (
              <div ref={refErros} tabIndex={-1} className="rounded border border-solid p-2 text-sm" style={{ borderColor: VISUAL_SEMAFORO.tons.vermelho.texto, color: VISUAL_SEMAFORO.tons.vermelho.texto }}>
                <p className="m-0 font-semibold">Corrija para cadastrar:</p>
                <ul className="m-0 pl-5">
                  {erros.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="max-w-xs">
              <label htmlFor={`${base}-pactuado`} className={CLASSE_ROTULO}>
                Data de pactuação com a Secretaria
              </label>
              <input
                id={`${base}-pactuado`}
                type="date"
                max={dados.data_referencia}
                value={pactuadoEm}
                onChange={(e) => setPactuadoEm(e.target.value)}
                {...ligacao(`${base}-pactuado`, erroDe('Data de pactuação'))}
                className={CLASSE_CAMPO}
              />
              {erroDoCampo(`${base}-pactuado-erro`, erroDe('Data de pactuação'))}
            </div>
            <fieldset className="m-0 border-0 p-0">
              <legend className={CLASSE_ROTULO}>Ações</legend>
              <ol className="m-0 list-none space-y-3 p-0">
                {acoes.map((a, i) => {
                  const n = `Ação ${i + 1}`;
                  const [d, r, p] = [`${base}-d${i}`, `${base}-r${i}`, `${base}-p${i}`];
                  const [erroD, erroR, erroP] = [erroDe(`${n}: escreva a ação`), erroDe(`${n}: escreva o responsável`), erroDe(`${n}: informe o prazo`, `${n}: o prazo`)];
                  return (
                    <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_10rem_auto] sm:items-start">
                      <div>
                        <label htmlFor={d} className={CLASSE_ROTULO}>
                          {n}: o que fazer
                        </label>
                        <input id={d} value={a.descricao} onChange={(e) => mudar(i, 'descricao', e.target.value)} {...ligacao(d, erroD)} className={CLASSE_CAMPO} />
                        {erroDoCampo(`${d}-erro`, erroD)}
                      </div>
                      {/* WCAG 2.4.6: o nome lido diz de qual ação é o campo ("Ação 2: Responsável"). */}
                      <div>
                        <label htmlFor={r} className={CLASSE_ROTULO}>
                          <span className="sr-only">{n}: </span>Responsável
                        </label>
                        <input id={r} value={a.responsavel} onChange={(e) => mudar(i, 'responsavel', e.target.value)} {...ligacao(r, erroR)} className={CLASSE_CAMPO} />
                        {erroDoCampo(`${r}-erro`, erroR)}
                      </div>
                      <div>
                        <label htmlFor={p} className={CLASSE_ROTULO}>
                          <span className="sr-only">{n}: </span>Prazo
                        </label>
                        <input id={p} type="date" value={a.prazo} onChange={(e) => mudar(i, 'prazo', e.target.value)} {...ligacao(p, erroP)} className={CLASSE_CAMPO} />
                        {erroDoCampo(`${p}-erro`, erroP)}
                      </div>
                      {acoes.length > 1 && (
                        // Os campos se alinham pelo topo (o erro embaixo de um campo não o sobe); o botão desce a altura do rótulo.
                        <div className="sm:pt-6">
                          {/* O nome lido começa pelo texto visível (WCAG 2.5.3); o antd apara o texto dentro do botão. */}
                          <BotaoSecundario aria-label={`Remover a ação ${i + 1}`} onClick={() => remover(i)}>
                            Remover
                          </BotaoSecundario>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <BotaoSecundario onClick={adicionar}>+ Adicionar ação</BotaoSecundario>
              <BotaoPrincipal htmlType="submit">Cadastrar plano</BotaoPrincipal>
            </div>
          </form>
        </CartaoZona>
      )}
    </div>
  );
}
