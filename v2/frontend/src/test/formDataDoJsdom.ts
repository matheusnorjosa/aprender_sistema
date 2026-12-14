import { Blob as BlobDoNode } from 'node:buffer';

/**
 * Upload (`fetch` com `FormData`) nos testes, com o jsdom 31 e o Vitest 4.
 *
 * O jsdom não tem `fetch`: o do teste é o do Node. Para aceitar o `FormData` e o `File` do jsdom, o
 * Vitest 4 converte o arquivo lendo um campo interno do jsdom (`_buffer`), que o jsdom 28 renomeou e o
 * 31 escondeu. Sem isto, todo upload pelo MSW quebra com "Cannot read properties of undefined (reading
 * '_buffer')", e no navegador o mesmo código funciona.
 *
 * O conserto usa só API pública: antes do `fetch` do MSW, troca o `FormData` do jsdom pelo do Node,
 * lendo cada arquivo com `arrayBuffer()`. Sai quando o Vitest ler o `Blob` do jsdom 31 sozinho.
 *
 * @returns a função que devolve o `fetch` anterior (chamar antes de `server.close()`).
 */
export function aceitarFormDataDoJsdom(): () => void {
  const fetchAnterior = globalThis.fetch;
  globalThis.fetch = async (entrada, opcoes) => {
    if (opcoes?.body instanceof window.FormData) {
      return fetchAnterior(entrada, { ...opcoes, body: await formDataDoNode(opcoes.body) });
    }
    return fetchAnterior(entrada, opcoes);
  };
  return () => {
    globalThis.fetch = fetchAnterior;
  };
}

async function formDataDoNode(doJsdom: FormData): Promise<FormData> {
  // O construtor global é o do jsdom; o do Node sai de uma resposta do próprio Node.
  const vazio = await new Response('', { headers: { 'content-type': 'application/x-www-form-urlencoded' } }).formData();
  const corpo = new (vazio.constructor as typeof FormData)();
  for (const [chave, valor] of doJsdom.entries()) {
    if (valor instanceof window.Blob) {
      const arquivo = new BlobDoNode([await valor.arrayBuffer()], { type: valor.type }) as unknown as Blob;
      corpo.append(chave, arquivo, valor instanceof window.File ? valor.name : undefined);
    } else {
      corpo.append(chave, valor);
    }
  }
  return corpo;
}
