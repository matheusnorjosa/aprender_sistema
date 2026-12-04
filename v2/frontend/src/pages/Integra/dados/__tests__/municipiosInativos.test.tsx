/**
 * Marca "Município Inativo" (03/12/2026): lida uma vez do cadastro real e casada pelo nome + UF sem acento e sem caixa.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { server } from '../../../../test/mocks/server';
import logger from '../../../../utils/logger';
import { gerarDadosSimulados } from '../gerador';
import {
  chaveDoMunicipio,
  definirMunicipiosInativos,
  esquecerMunicipiosInativos,
  marcarInativos,
  useMunicipiosInativos,
} from '../municipiosInativos';

const URL = '/api/integra/municipios-inativos/';

describe('chaveDoMunicipio', () => {
  it('ignora acento, maiúscula e espaço sobrando', () => {
    expect(chaveDoMunicipio('  TAMANDARE ', 'pe')).toBe(chaveDoMunicipio('Tamandaré', 'PE'));
    expect(chaveDoMunicipio('São  João do Jaguaribe', 'CE')).toBe(chaveDoMunicipio('sao joão do jaguaribe', 'ce'));
  });

  it('a UF faz parte da chave', () => {
    expect(chaveDoMunicipio('Itaparica', 'BA')).not.toBe(chaveDoMunicipio('Itaparica', 'PE'));
  });
});

describe('useMunicipiosInativos', () => {
  beforeEach(() => esquecerMunicipiosInativos());
  afterEach(() => vi.restoreAllMocks());

  it('lê a lista do cadastro uma vez só, mesmo com várias telas usando', async () => {
    let pedidos = 0;
    server.use(
      http.get(URL, () => {
        pedidos += 1;
        return HttpResponse.json([{ id: 7, nome: 'Itagi', uf: 'BA' }]);
      }),
    );
    const primeira = renderHook(() => useMunicipiosInativos());
    const segunda = renderHook(() => useMunicipiosInativos());
    expect(primeira.result.current.ehInativo('Itagi', 'BA')).toBe(false);

    await waitFor(() => expect(primeira.result.current.ehInativo('ITAGI', 'ba')).toBe(true));
    expect(segunda.result.current.ehInativo('Itagi', 'BA')).toBe(true);
    expect(primeira.result.current.ehInativo('Fortaleza', 'CE')).toBe(false);

    primeira.unmount();
    renderHook(() => useMunicipiosInativos());
    expect(pedidos).toBe(1);
  });

  it('cada entrada na Integra lê de novo: o que mudou no cadastro aparece ao voltar pelo menu, sem F5', async () => {
    let pedidos = 0;
    let lista = [{ id: 7, nome: 'Itagi', uf: 'BA' }];
    server.use(
      http.get(URL, () => {
        pedidos += 1;
        return HttpResponse.json(lista);
      }),
    );
    const primeira = renderHook(() => useMunicipiosInativos());
    await waitFor(() => expect(primeira.result.current.ehInativo('Itagi', 'BA')).toBe(true));
    primeira.unmount();

    // Saiu da Integra (ex.: foi a Cadastros > Municípios e desmarcou Capivari) e voltou pelo menu.
    lista = [...lista, { id: 9, nome: 'Capivari', uf: 'SP' }];
    const volta = renderHook(() => useMunicipiosInativos());
    // Até a nova leitura chegar, a marca de antes continua (a tela não pisca).
    expect(volta.result.current.ehInativo('Itagi', 'BA')).toBe(true);
    await waitFor(() => expect(volta.result.current.ehInativo('Capivari', 'SP')).toBe(true));
    expect(pedidos).toBe(2);
  });

  it('se a leitura falha, ninguém fica inativo e o erro vai para o log', async () => {
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    server.use(http.get(URL, () => new HttpResponse(null, { status: 500 })));
    const { result } = renderHook(() => useMunicipiosInativos());

    await waitFor(() => expect(log).toHaveBeenCalled());
    expect(result.current.ehInativo('Itagi', 'BA')).toBe(false);
  });

  it('a troca da lista chega às telas abertas', () => {
    definirMunicipiosInativos([]);
    const { result } = renderHook(() => useMunicipiosInativos());
    expect(result.current.ehInativo('Capivari', 'SP')).toBe(false);
    act(() => definirMunicipiosInativos([{ id: 1, nome: 'Capivari', uf: 'SP' }]));
    expect(result.current.ehInativo('Capivari', 'SP')).toBe(true);
  });
});

describe('marcarInativos', () => {
  const base = gerarDadosSimulados().base;

  it('o status da carteira vem só da marca do cadastro', () => {
    const marcada = marcarInativos(base, (nome, uf) => nome === 'Milagres' && uf === 'CE');
    const status = (nome: string) => marcada.municipios.find((m) => m.nome === nome)?.status;
    expect(status('Milagres')).toBe('suspenso');
    // Itagi-BA é inativo só no dado de teste do gerador: sem a marca do cadastro, conta como ativo.
    expect(status('Itagi')).toBe('ativo');
    expect(marcada.atendimentos).toBe(base.atendimentos);
  });
});
