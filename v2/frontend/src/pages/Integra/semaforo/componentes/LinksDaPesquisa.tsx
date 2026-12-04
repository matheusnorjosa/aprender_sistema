/**
 * N19 (p4 Z5, "Enviar pesquisa do ciclo"): os links e o QR Code simulados do ciclo, um por articulador dos municípios da
 * carteira (decisão S10), com quem já respondeu. O link abre a Tela 10 (`pesquisa?link=`) com o perfil dos
 * articuladores. Na demonstração, nada é enviado; na versão real, a gestora manda cada link direto ao articulador, sem
 * o coordenador (decisão 73).
 */
import { useState, type JSX } from 'react';
import { Link } from 'react-router';
import { Button, Modal, QRCode } from 'antd';

import { formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { nomeDoCiclo, periodoDoCiclo, type MunicipioSemaforo } from '../dados';
import { caminhoDoLink, estadoDoLink, linksDoCiclo, tokenDoLink } from '../linkDaPesquisa';
import { usePerfil } from '../navegacao';
import { diasUteis } from '../regras';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import { nomeDoMunicipio } from './corEAlerta';
import { CLASSE_LINK, Selo } from './PecasDoDesenho';

const SITUACAO = {
  aberto: { tom: 'amarelo', texto: 'aguarda resposta' },
  respondido: { tom: 'verde', texto: 'respondeu' },
  vencido: { tom: 'neutro', texto: 'venceu' },
} as const;

/** L6: o diálogo abre fora da moldura do Semáforo (portal do antd), e o link não herda a cor dela. */
const COR_DO_LINK = { color: VISUAL_SEMAFORO.link };

interface DialogoDosLinksProps {
  aberto: boolean;
  /** Os municípios da carteira; a lista sai em ordem alfabética. */
  municipios: readonly MunicipioSemaforo[];
  aoFechar: () => void;
}

export function DialogoDosLinks({ aberto, municipios, aoFechar }: DialogoDosLinksProps): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const { escolher } = usePerfil();
  const [qr, setQr] = useState<string | null>(null);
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
        Um link por articulador, enviado direto a ele, sem o coordenador. Resposta até{' '}
        {formatarDia(periodoDoCiclo(ciclo, parametros).prazo_pesquisa)} ({diasUteis(parametros.dias_uteis_pesquisa)}). Na
        demonstração, nada é enviado: o link abre a pesquisa aqui mesmo.
      </p>
      <ul className="m-0 list-none p-0">
        {links.map((l) => {
          const token = tokenDoLink(l);
          const nome = nomeDoMunicipio(municipios.find((m) => m.id === l.municipio)!);
          const situacao = SITUACAO[estadoDoLink(dados, l, parametros)];
          const de = `${l.articulador}, ${nome}`;
          return (
            <li key={token} className="border-0 border-b border-solid border-[#dfece3] py-2">
              <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{nome}</span>
                <span>· {l.articulador}</span>
                <Selo tom={situacao.tom}>{situacao.texto}</Selo>
              </p>
              <p className="m-0 mt-1 flex flex-wrap gap-x-4">
                <Link to={caminhoDoLink(l)} aria-label={`abrir o link de ${de}`} className="underline" style={COR_DO_LINK} onClick={() => escolher('articulador')}>
                  abrir o link
                </Link>
                <button type="button" className={CLASSE_LINK} style={COR_DO_LINK} aria-label={`QR Code de ${de}`} aria-expanded={qr === token} onClick={() => setQr(qr === token ? null : token)}>
                  QR Code
                </button>
              </p>
              {qr === token && (
                <div role="img" aria-label={`QR Code do link de ${de}`} className="mt-2 w-fit">
                  {/* O svg do antd tem role="img" sem nome; o nome fica na caixa em volta (axe svg-img-alt). */}
                  <div aria-hidden="true">
                    <QRCode type="svg" value={`${window.location.origin}${caminhoDoLink(l)}`} size={128} bordered={false} />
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
