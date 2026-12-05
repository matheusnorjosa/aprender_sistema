/**
 * N19 (p4 Z5, "Enviar pesquisa do ciclo"): os links e o QR Code simulados do ciclo, um por articulador dos municípios da
 * carteira (decisão S10), com quem já respondeu. O endereço fica à vista, com "Copiar link", para a gestora mandar por
 * mensagem (V2 p. 7: "link único com token, ou QR Code"). O link abre a Tela 10 (`pesquisa?link=`) com o perfil dos
 * articuladores. Na demonstração, nada é enviado; na versão real, a gestora manda cada link direto ao articulador, sem
 * o coordenador (decisão 73).
 *
 * B1b (d3 p5 e p14): cada município mostra o envio registrado e o prazo (10 dias depois dele), ou "envio não registrado"
 * com o "Registrar envio", que só a gestora de referência daquele município vê (decisão de 04/12).
 */
import { useState, type JSX } from 'react';
import { Link } from 'react-router';
import { Button, Modal, QRCode } from 'antd';

import { formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { envioDaPesquisa, nomeDoCiclo, type MunicipioSemaforo } from '../dados';
import { caminhoDoLink, estadoDoLink, linksDoCiclo, tokenDoLink } from '../linkDaPesquisa';
import { usePerfil } from '../navegacao';
import { daReferencia } from '../rede';
import { diasCorridos, prazoDaPesquisa } from '../regras';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import { nomeDoMunicipio } from './corEAlerta';
import { CLASSE_LINK, Selo } from './PecasDoDesenho';

const SITUACAO = {
  aberto: { tom: 'amarelo', texto: 'aguarda resposta' },
  respondido: { tom: 'verde', texto: 'respondeu' },
  // A palavra do desenho ("link expirado", Como ler da p11), a mesma do celular.
  vencido: { tom: 'neutro', texto: 'expirou' },
  nao_enviado: { tom: 'neutro', texto: 'não enviado' },
} as const;

/** L6: o diálogo abre fora da moldura do Semáforo (portal do antd), e o link não herda a cor dela. */
const COR_DO_LINK = { color: VISUAL_SEMAFORO.link };
/**
 * WCAG 2.4.7: fora da moldura, a regra `.integra a:focus-visible` não chega, e o reset do antd zera o contorno do link. O
 * mesmo contorno de 2 px dos botões de nota da pesquisa.
 */
const FOCO = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark';

interface DialogoDosLinksProps {
  aberto: boolean;
  /** Os municípios da carteira; a lista sai em ordem alfabética. */
  municipios: readonly MunicipioSemaforo[];
  aoFechar: () => void;
}

export function DialogoDosLinks({ aberto, municipios, aoFechar }: DialogoDosLinksProps): JSX.Element {
  const { dados, parametros, registrarEnvio } = useSemaforoDemo();
  const { escolher, perfil, gestoraDaDemo } = usePerfil();
  const [qr, setQr] = useState<string | null>(null);
  /** O aviso do "Copiar link", na linha do link copiado. */
  const [aviso, setAviso] = useState<{ token: string; texto: string } | null>(null);
  const copiar = (token: string, endereco: string): void => {
    // Sem a área de transferência (endereço sem https, ou o navegador recusou), o endereço segue à vista para selecionar.
    // O aviso é limpo antes: na segunda cópia do mesmo link, o texto muda e o leitor de tela fala de novo.
    setAviso(null);
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(endereco))
      .then(
        () => setAviso({ token, texto: 'Link copiado' }),
        () => setAviso({ token, texto: 'Não foi possível copiar: selecione o endereço acima.' }),
      );
  };
  const ciclo = dados.ciclo_atual;
  const ordenados = [...municipios].sort((a, b) => nomeDoMunicipio(a).localeCompare(nomeDoMunicipio(b), 'pt-BR'));
  const links = linksDoCiclo(dados, ordenados);
  return (
    <Modal
      open={aberto}
      title={`Links da pesquisa · ${nomeDoCiclo(ciclo)}`}
      // Sem o nome, o "X" do antd se chama "Close", e o leitor de tela lê em inglês.
      closable={{ 'aria-label': 'Fechar' }}
      onCancel={aoFechar}
      footer={
        <Button size="large" onClick={aoFechar}>
          Fechar
        </Button>
      }
    >
      <p className="m-0 mb-3">
        Um link por articulador, enviado direto a ele, sem o coordenador. A resposta vai até{' '}
        {diasCorridos(parametros.dias_pesquisa)} depois do envio registrado no município. Na demonstração, nada é enviado:
        o link abre a pesquisa aqui mesmo.
      </p>
      <ul className="m-0 list-none p-0">
        {links.map((l, i) => {
          const token = tokenDoLink(l);
          const m = municipios.find((x) => x.id === l.municipio)!;
          const nome = nomeDoMunicipio(m);
          const envio = envioDaPesquisa(dados, m.id, ciclo, dados.data_referencia);
          // O "Registrar envio" vai uma vez por município, no primeiro link dele, e só para a gestora de referência dele.
          const primeiroDoMunicipio = links[i - 1]?.municipio !== m.id;
          const registra = envio === null && primeiroDoMunicipio && perfil.chave === 'gestora_referencia' && daReferencia(dados, perfil.chave, gestoraDaDemo, m);
          const situacao = SITUACAO[estadoDoLink(dados, l, parametros)];
          const de = `${l.articulador}, ${nome}`;
          const endereco = `${window.location.origin}${caminhoDoLink(l)}`;
          return (
            <li key={token} className="border-0 border-b border-solid border-[#dfece3] py-2">
              <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{nome}</span>
                <span>· {l.articulador}</span>
                <Selo tom={situacao.tom}>{situacao.texto}</Selo>
              </p>
              <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 text-sm">
                <span>
                  {envio === null
                    ? 'envio não registrado'
                    : `envio em ${formatarDia(envio).slice(0, 5)} · resposta até ${formatarDia(prazoDaPesquisa(envio, parametros)).slice(0, 5)}`}
                </span>
                {registra && (
                  <button
                    type="button"
                    className={`${CLASSE_LINK} ${FOCO}`}
                    style={COR_DO_LINK}
                    aria-label={`Registrar envio: ${nome}`}
                    onClick={() => {
                      // O botão sai da linha: o aviso, na região viva do link, diz o que foi feito.
                      if (registrarEnvio(m.id).ok) setAviso({ token, texto: 'Envio registrado.' });
                    }}
                  >
                    Registrar envio
                  </button>
                )}
              </p>
              <p className="m-0 mt-1 break-all text-sm">{endereco}</p>
              <p className="m-0 mt-1 flex flex-wrap gap-x-4">
                <Link to={caminhoDoLink(l)} aria-label={`abrir o link de ${de}`} className={`underline ${FOCO}`} style={COR_DO_LINK} onClick={() => escolher('articulador')}>
                  abrir o link
                </Link>
                <button
                  type="button"
                  className={`${CLASSE_LINK} ${FOCO}`}
                  style={COR_DO_LINK}
                  aria-label={`Copiar link de ${de}`}
                  onClick={() => copiar(token, endereco)}
                >
                  Copiar link
                </button>
                <button
                  type="button"
                  className={`${CLASSE_LINK} ${FOCO}`}
                  style={COR_DO_LINK}
                  aria-label={`QR Code de ${de}`}
                  aria-expanded={qr === token}
                  aria-controls={`qr-${token}`}
                  onClick={() => setQr(qr === token ? null : token)}
                >
                  QR Code
                </button>
                <span role="status">{aviso?.token === token ? aviso.texto : ''}</span>
              </p>
              {qr === token && (
                <div id={`qr-${token}`} role="img" aria-label={`QR Code do link de ${de}`} className="mt-2 w-fit">
                  {/* O svg do antd tem role="img" sem nome; o nome fica na caixa em volta (axe svg-img-alt). */}
                  <div aria-hidden="true">
                    <QRCode type="svg" value={endereco} size={128} bordered={false} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
