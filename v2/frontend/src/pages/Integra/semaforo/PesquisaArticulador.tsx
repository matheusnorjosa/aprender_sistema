/**
 * Semáforo — Pesquisa do articulador (coleta 1 do PDF do Semáforo): os 6 itens de 1 a 4 (B1), a nota de
 * recomendação de 0 a 10 e o campo aberto, como o articulador ou o secretário municipal veria.
 *
 * Na versão real, a gestora de referência manda o link, sem o coordenador (decisão 73), e articuladores e
 * secretários municipais respondem sem conta; dizer o nome é opcional (decisão 74). O link sai no 1º dia útil do
 * 2º mês do ciclo e a resposta vai até 10 dias úteis depois (decisão 76). No protótipo não há link: a pesquisa é
 * respondida nesta tela, entra no ciclo atual com a data de "hoje" da demonstração e a cor sugerida do
 * município é recalculada na hora (`useSemaforoDemo`). DADOS SIMULADOS; nada é gravado.
 *
 * Revisão do B1 (03/12): o link já sabe o município e o ciclo (V3 p. 11, passo 1); na demonstração, o município do link é
 * escolhido fora da pesquisa ("Simular o link do município"), e a pesquisa abre com "Município · Ciclo". Só o perfil
 * dos articuladores chega a esta rota: a tela não mostra a cor, a contagem nem a planilha (a planilha das respostas volta
 * na aba Pesquisas da Ficha, no PR K). Depois do envio, fica só o agradecimento: o link não aceita segunda resposta.
 *
 * PR B1 (decisões S8 e S10 de 02/12/2026): a pesquisa é do município, sem projeto. Cada articulador responde uma vez,
 * e todas as respostas no prazo contam (a média e o NPS juntam todas as do prazo, V2 p. 9; o município respondeu quando
 * ao menos um respondeu no prazo). A nota de recomendação pergunta pela parceria, com o texto do documento V3 (p. 11).
 *
 * Dentro do celular, só a pesquisa: o h1 e a faixa ("Pesquisa da parceria") já dizem o que é. A explicação da
 * demonstração e o aviso de quem vê ainda ficam no painel; saem para o texto de apresentação, com os selos do desenho,
 * no PR K (T10-02).
 */
import { useEffect, useState, type FormEvent, type JSX } from 'react';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { nomeDoMunicipio, type Retorno } from './componentes/corEAlerta';
import { BotaoPrincipal, BotaoSecundario } from './componentes/PecasDoDesenho';
import { AvisoQuemVe, CampoMunicipio, RetornoDoRegistro } from './componentes/PecasDoRegistro';
import { FUNCOES_RESPONDENTE, nomeDoMes, periodoDoCiclo } from './dados';
import { PARAMETROS_PADRAO } from './parametros';
import { diasUteis } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';

/**
 * Os 6 itens do documento V2 (p. 7, Formulário 1, Tela 2), na ordem dele, escritos como frase para a escala de
 * concordância. Os itens 2 e 3 têm o texto exato do V3 (p. 11); os outros mantêm o objeto do item do V2 (no
 * comentário ao lado), no mesmo jeito de frase, e esperam o dono aprovar (Para validar, "Texto dos 6 itens da pesquisa").
 */
const ITENS: readonly string[] = [
  // Cumprimento do cronograma acordado
  'O cronograma acordado é cumprido.',
  // Qualidade e pertinência das formações
  'As formações têm qualidade e são pertinentes à rede.',
  // Presença, disponibilidade e comunicação do coordenador
  'O coordenador está presente, disponível e se comunica bem.',
  // Apoio nas avaliações internas; o sujeito é a parceria, como na nota de recomendação (S8)
  'A parceria apoia a rede nas avaliações internas.',
  // Uso das coleções e materiais em sala
  'Os professores usam as coleções e os materiais em sala.',
  // Percepção de avanço nas aprendizagens
  'Percebemos avanço nas aprendizagens.',
];
const { minima: NOTA_MINIMA, maxima: NOTA_MAXIMA } = PARAMETROS_PADRAO.nota_item;
const NOTAS_ITEM = Array.from({ length: NOTA_MAXIMA - NOTA_MINIMA + 1 }, (_, i) => NOTA_MINIMA + i);
const NOTAS_NPS = Array.from({ length: 11 }, (_, i) => i);

/** 0 = item sem resposta; -1 = nota de recomendação sem resposta (o contexto recusa os dois). */
const ITENS_VAZIOS: readonly number[] = ITENS.map(() => 0);

/** V3 p. 11: o nome do bloco em versalete, acima da pergunta ("RECOMENDAÇÃO", "ÚLTIMA PERGUNTA"). */
const CLASSE_BLOCO = 'm-0 text-sm uppercase tracking-wide';

const CLASSE_RADIO =
  'h-4 w-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark';

/** '2026-12' → 'dezembro de 2026'. */
function mesPorExtenso(mes: string): string {
  return `${nomeDoMes(mes)} de ${mes.slice(0, 4)}`;
}

interface EscolhaProps {
  legenda: string;
  nome: string;
  opcoes: readonly number[];
  valor: number;
  aoEscolher: (n: number) => void;
  descricao?: string;
  /** Texto embaixo das opções, dentro do grupo, que também descreve o grupo (V3 p. 11: as pontas do 0 a 10). */
  nota?: string;
  /**
   * V3 p. 11: "discordo" embaixo do 1 e "concordo" embaixo do 4, só para a vista; o leitor de tela ouve a escala pela
   * `descricao` (WCAG 3.3.2).
   */
  pontas?: boolean;
  /** Depois de um envio recusado, o grupo sem resposta diz que falta (WCAG 3.3.1). */
  semResposta?: boolean;
}

function Escolha({ legenda, nome, opcoes, valor, aoEscolher, descricao, nota, pontas = false, semResposta = false }: EscolhaProps): JSX.Element {
  const idErro = `${nome}-erro`;
  const idNota = `${nome}-nota`;
  const descritoPor = [descricao, nota ? idNota : undefined, semResposta ? idErro : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <fieldset
      className={`m-0 rounded border p-3 ${semResposta ? 'border-2 border-[#D9473B]' : 'border-[#d9d9d9]'}`}
      aria-describedby={descritoPor}
    >
      <legend className="px-1 font-semibold">{legenda}</legend>
      {semResposta && (
        <p id={idErro} className="mb-2 mt-0 font-semibold text-[#C0392B]">
          Falta responder este item.
        </p>
      )}
      <div className="w-fit">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {opcoes.map((n) => (
            <label key={n} className="flex items-center gap-1">
              <input
                type="radio"
                name={nome}
                value={n}
                className={CLASSE_RADIO}
                checked={valor === n}
                onChange={() => aoEscolher(n)}
                aria-invalid={semResposta || undefined}
              />
              {n}
            </label>
          ))}
        </div>
        {pontas && (
          <p aria-hidden="true" className="m-0 mt-1 flex justify-between gap-4 text-sm">
            <span>discordo</span>
            <span>concordo</span>
          </p>
        )}
      </div>
      {nota && (
        <p id={idNota} className="m-0 mt-2 text-sm">
          {nota}
        </p>
      )}
    </fieldset>
  );
}

export default function PesquisaArticulador(): JSX.Element {
  const { dados, registrarResposta, parametros } = useSemaforoDemo();
  const [municipio, setMunicipio] = useState('');
  // V2 p. 7: a função é escolhida por quem responde; nada vem marcado.
  const [funcao, setFuncao] = useState('');
  const [identificacao, setIdentificacao] = useState('');
  const [itens, setItens] = useState<readonly number[]>(ITENS_VAZIOS);
  const [nps, setNps] = useState(-1);
  const [comentario, setComentario] = useState('');
  const [retorno, setRetorno] = useState<Retorno | null>(null);
  const [recusado, setRecusado] = useState(false);
  /** V3 p. 11 (Z5) e V2 p. 7: uma resposta por link; depois do envio, fica só o agradecimento. */
  const [enviada, setEnviada] = useState(false);
  // O formulário sai da tela com o botão focado: o foco vai para "Responder como outro articulador".
  useEffect(() => {
    if (enviada) document.getElementById('pesquisa-outro')?.focus();
  }, [enviada]);

  const ciclo = dados.ciclo_atual;
  const periodo = periodoDoCiclo(ciclo, parametros);
  const id = Number(municipio);
  const escolhido = dados.municipios.find((m) => m.id === id);
  const semFuncao = recusado && funcao === '';

  const escolherMunicipio = (valor: string): void => {
    setMunicipio(valor);
    // Rodada 5: o retorno e as marcas de erro eram do município anterior (ou de um erro que a escolha resolveu).
    setRetorno(null);
    setRecusado(false);
    setEnviada(false);
  };

  /** Na demonstração, outra pessoa abre outro link: o município, a função e o nome começam vazios. */
  const responderOutro = (): void => {
    escolherMunicipio('');
    setFuncao('');
    setIdentificacao('');
    document.getElementById('pesquisa-municipio')?.focus();
  };

  const enviar = (e: FormEvent): void => {
    e.preventDefault();
    const r = registrarResposta({
      municipio: id,
      funcao_respondente: funcao,
      identificacao: identificacao.trim() === '' ? null : identificacao.trim(),
      itens,
      nps,
      comentario: comentario.trim(),
    });
    if (!r.ok) {
      setRetorno({ ok: false, erros: r.erros });
      setRecusado(true);
      return;
    }
    setRecusado(false);
    // V3 p. 11 (Z5): depois do envio, o agradecimento; a tela própria vem no PR K (T10-07).
    setRetorno({ ok: true, municipio: id, titulo: 'Obrigado! Sua resposta foi registrada.' });
    setEnviada(true);
    // O nome e a função eram de quem respondeu: não passam para a próxima resposta.
    setFuncao('');
    setIdentificacao('');
    setItens(ITENS_VAZIOS);
    setNps(-1);
    setComentario('');
  };

  return (
    // O título é o h1 do cabeçalho do desenho (Tela 10, `SemaforoRoutes`). O `pb-16` deixa espaço no fim da página: o
    // "Falta corrigir" é a última coisa dela, e sem esse espaço o botão fixo "Dar feedback" ficava por cima dele.
    <section className="pb-16">
      {/* V3 p. 11: "Tela 10 · articuladores municipais (sem acesso ao sistema)". A tela é de quem responde; a matriz
          do Para validar (`QUEM_VE.pesquisa`) diz quem vê as respostas. */}
      <AvisoQuemVe
        tela="pesquisa"
        texto="Na versão real, esta tela é só de quem responde (diretor(a) de ensino, técnico(a) que acompanha os projetos ou secretário(a)): abre pelo link ou QR Code que a gestora de referência envia, sem conta, uma vez por ciclo. A SPE, as gerentes e os superusuários veem as respostas na aba Pesquisas da Ficha (PR K)."
      />
      <p className="mb-2">
        Na demonstração, sem link: você responde nesta mesma tela, como o articulador ou o secretário municipal veria.
        Na versão real, a gestora de referência manda o link a articuladores e secretários municipais, sem passar pelo
        coordenador, e eles respondem sem conta. Dizer o nome é opcional.
      </p>
      <p className="mb-4 text-sm">
        Ciclo {ciclo} ({mesPorExtenso(periodo.meses[0])} e {mesPorExtenso(periodo.meses[1])}) · link enviado pela gestora de
        referência em {formatarDia(periodo.envio_pesquisa)} · prazo para responder: {formatarDia(periodo.prazo_pesquisa)} (
        {diasUteis(parametros.dias_uteis_pesquisa)}) · hoje: {formatarDia(dados.data_referencia)}
      </p>
      {/* V3 p. 11: o link já sabe o município e o ciclo; a pessoa só informa a função. Sem link, a demonstração escolhe
          o município do link aqui, fora da pesquisa. */}
      <div className="mb-4 max-w-md">
        <CampoMunicipio id="pesquisa-municipio" rotulo="Simular o link do município" valor={municipio} aoMudar={escolherMunicipio} />
      </div>

      <div className="max-w-3xl">
        {!escolhido ? (
          <p className="m-0">Escolha acima o município do link.</p>
        ) : (
          !enviada && (
            <form onSubmit={enviar} noValidate className="rounded border border-[#8c8c8c] bg-white p-4">
              <p className="m-0 mb-1 text-lg font-bold">
                {nomeDoMunicipio(escolhido)} · Ciclo {ciclo}
              </p>
              <p className="mb-3 text-sm">Leva cerca de 3 minutos. Sua identificação é opcional.</p>
              <div className="mb-3">
                <label htmlFor="pesquisa-funcao" className={CLASSE_ROTULO}>
                  Sua função
                </label>
                <select
                  id="pesquisa-funcao"
                  className={`${CLASSE_CAMPO} ${semFuncao ? 'border-2 border-[#D9473B]' : ''}`}
                  value={funcao}
                  onChange={(e) => setFuncao(e.target.value)}
                  {...(semFuncao && { 'aria-invalid': true, 'aria-describedby': 'pesquisa-funcao-erro' })}
                >
                  <option value="">Escolha a sua função</option>
                  {FUNCOES_RESPONDENTE.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                {semFuncao && (
                  <p id="pesquisa-funcao-erro" className="m-0 mt-1 text-sm font-semibold text-[#C0392B]">
                    Escolha a sua função.
                  </p>
                )}
              </div>
              <div className="mb-3">
                <label htmlFor="pesquisa-identificacao" className={CLASSE_ROTULO}>
                  Nome (opcional)
                </label>
                <input
                  id="pesquisa-identificacao"
                  type="text"
                  autoComplete="name"
                  className={CLASSE_CAMPO}
                  value={identificacao}
                  onChange={(e) => setIdentificacao(e.target.value)}
                />
              </div>

              <p id="pesquisa-escala" className="mb-2">
                Para cada frase, marque de {NOTA_MINIMA} a {NOTA_MAXIMA}: {NOTA_MINIMA} = discordo, {NOTA_MAXIMA} = concordo.
              </p>
              <div className="space-y-3">
                {ITENS.map((pergunta, i) => (
                  <Escolha
                    key={pergunta}
                    legenda={`${i + 1}. ${pergunta}`}
                    nome={`pesquisa-item-${i + 1}`}
                    opcoes={NOTAS_ITEM}
                    valor={itens[i] ?? 0}
                    aoEscolher={(n) => setItens((atuais) => atuais.map((v, k) => (k === i ? n : v)))}
                    descricao="pesquisa-escala"
                    pontas
                    semResposta={recusado && (itens[i] ?? 0) === 0}
                  />
                ))}
                {/* V3 p. 11: os blocos "RECOMENDAÇÃO" e "ÚLTIMA PERGUNTA" depois dos 6 itens; a nota não é um 7º item. */}
                <p className={CLASSE_BLOCO}>Recomendação</p>
                <Escolha
                  legenda="De 0 a 10, quanto recomendaria a parceria com a Aprender Editora?"
                  nome="pesquisa-nps"
                  opcoes={NOTAS_NPS}
                  valor={nps}
                  aoEscolher={setNps}
                  // V3 (p. 11): os extremos explicados embaixo dos botões (WCAG 3.3.2).
                  nota="0 = nada provável, 10 = muito provável."
                  semResposta={recusado && nps === -1}
                />
              </div>

              <div className="mb-3 mt-3">
                <p className={CLASSE_BLOCO}>Última pergunta</p>
                <label htmlFor="pesquisa-comentario" className={CLASSE_ROTULO}>
                  O que precisamos melhorar com urgência?
                </label>
                <textarea
                  id="pesquisa-comentario"
                  rows={3}
                  aria-describedby="pesquisa-comentario-nota"
                  className={CLASSE_CAMPO}
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                />
                <p id="pesquisa-comentario-nota" className="m-0 mt-1 text-sm">
                  Resposta aberta, opcional.
                </p>
              </div>
              <p className="text-sm">Ao continuar, você concorda com o uso das respostas para o acompanhamento da parceria.</p>
              {/* V3 p. 11: o botão principal, da largura do celular. */}
              <BotaoPrincipal htmlType="submit" block>
                Enviar respostas
              </BotaoPrincipal>
            </form>
          )
        )}
        <RetornoDoRegistro retorno={retorno} />
        {enviada && (
          <BotaoSecundario id="pesquisa-outro" className="mt-3" onClick={responderOutro}>
            Responder como outro articulador
          </BotaoSecundario>
        )}
      </div>
    </section>
  );
}
