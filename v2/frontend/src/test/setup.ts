/**
 * Vitest setup file
 *
 * Configures testing environment with:
 * - jest-dom matchers for DOM assertions
 * - Global mocks for browser APIs not available in jsdom
 * - MSW server for intercepting HTTP traffic (see src/test/mocks/)
 */
import './cssDoNavegador'
import '@testing-library/jest-dom'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { LARGURA_PADRAO, definirLarguraTela, matchMediaDeTeste } from './larguraTela'
import { aceitarFormDataDoJsdom } from './formDataDoJsdom'
import { server } from './mocks/server'
import { storageKeys } from '../utils/storage'
import { definirMunicipiosInativos } from '../pages/Integra/dados/municipiosInativos'

// --- MSW lifecycle --------------------------------------------------------
// `onUnhandledRequest: 'bypass'` during rollout so tests that still rely on
// module-level mocks (vi.mock('../config'), injected callbacks) keep working
// without forcing every file to declare a handler. Flip to 'error' once
// coverage is broad enough. See v2/docs/TESTING_MSW.md.
// O upload com `FormData` do jsdom passa por fora do MSW: ver src/test/formDataDoJsdom.ts.
let devolverFetch = (): void => undefined
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
  devolverFetch = aceitarFormDataDoJsdom()
})
afterEach(() => server.resetHandlers())
afterAll(() => {
  devolverFetch()
  server.close()
})

// matchMedia por largura (Programa C, C1): avalia min-width/max-width contra 1280 px por
// padrão; `definirLarguraTela(px)` (src/test/larguraTela.ts) muda a largura no teste.
// Definido antes de qualquer componente do AntD ser importado.
vi.stubGlobal('matchMedia', matchMediaDeTeste)
definirLarguraTela(LARGURA_PADRAO)
beforeEach(() => definirLarguraTela(LARGURA_PADRAO))

// O monitor de sessão guarda no localStorage a última resposta do servidor (comum às abas), e o
// localStorage dura o arquivo de teste inteiro: sem isto, o horário de um teste (às vezes com o
// relógio falso adiantado horas) valeria no seguinte.
beforeEach(() => localStorage.removeItem(storageKeys.sessaoUltimaResposta))

// Integra: a marca "Município Inativo" vem do cadastro real (GET /api/integra/municipios-inativos/). Nos testes,
// inativos são os 4 com ações suspensas no relatório, o mesmo dado de teste do gerador; sem isso, cada tela da
// Integra iria à rede. Quem testa a leitura chama `esquecerMunicipiosInativos()`.
beforeEach(() =>
  definirMunicipiosInativos([
    { id: 1, nome: 'Itagi', uf: 'BA' },
    { id: 2, nome: 'Itaparica', uf: 'BA' },
    { id: 3, nome: 'Tamandaré', uf: 'PE' },
    { id: 4, nome: 'Capivari', uf: 'SP' },
  ]),
)

// Mock scrollTo for components that use it
Object.defineProperty(window, 'scrollTo', {
  writable: true,
  value: () => {},
})

// Mock ResizeObserver for Ant Design components
globalThis.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
