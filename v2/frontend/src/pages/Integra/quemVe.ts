/**
 * Quem vê cada tela da Integra na versão real: a matriz de cargos × telas.
 *
 * Fonte: o mapa dos cargos de 24/11/2026 (documentos de requisitos do ICA e do Semáforo, ata de 23/11) e
 * as decisões do dono 19 a 22 e 29 (as de 25/11 e 26/11, 30 a 93, entram em `DECIDIDO`; a 94 caiu no plano de 02/12). No protótipo vale outra
 * regra (decisão Q8): quem entra na Integra vê tudo. Esta matriz alimenta a seção "Quem vê o quê na versão real" da tela "Para validar no dia 21" e o
 * aviso que cada tela pode mostrar no topo (`QUEM_VE[tela].aviso`).
 *
 * Só papéis, nunca nomes de pessoa: a ata veio de transcrição automática e erra os nomes.
 *
 * Desde 02/12/2026 o Semáforo segue o desenho V3 (moldura, menus por perfil e rotas da especificação de fidelidade).
 * As chaves do Semáforo continuam as das telas que já existiam, agora nas rotas novas: `lider` é a tela de
 * `indicadores` (Tela 4); `ciclo-coordenador` é a das telas do coordenador do Interfaces v4 (7.1, 7.3, Resultados dos meus
 * municípios e Registros do ciclo), no lugar da antiga Tela 7 com o relatório mensal. Cada tela refeita no desenho troca a
 * sua linha pela matriz do d3 (p4 e p5), com o OK do dono: `ocorrencia` é a da Tela 8, `ocorrencias` a de "Minhas
 * ocorrências" e `escuta` a da Tela 9; a Tela 4 é da SPE e da Gerente Operacional, o mesmo perfil (d3 p4 e p17).
 *
 * Em 07/12/2026 o dono mandou seguir os documentos do ICA e do MOBILIZA (o antigo Deslocamento) e o d3 na Tela 11:
 * mudam as linhas do ICA, `deslocamento` e `administracao`. É só o texto da versão real: nenhuma trava muda.
 */

export type Papel = 'spe' | 'operacional' | 'pedagogica' | 'lider' | 'coordenador' | 'formador' | 'comercial' | 'diretoria' | 'superusuario';

/** O que o papel faz na tela. */
export type Acao = 've' | 'propoe' | 'aplica' | 'registra' | 'nada';

/** Perguntas do mapa ainda sem resposta do dono (as outras foram respondidas em 26/11). */
export type IdPergunta = 'P1' | 'P13';

export interface Celula {
  /** Ausente quando tudo depende da pergunta em aberto. */
  faz?: Acao;
  aberta?: IdPergunta;
  /** Recorte ou detalhe, em linguagem simples. */
  nota?: string;
  /** Número da decisão do dono que fixou esta célula. */
  decisao?: number;
  /**
   * Age por fora, sem abrir esta tela: registra numa tela à parte ou por link, ou vê o mesmo dado em outra tela.
   * Fica fora de "quem vê esta tela".
   */
  foraDaTela?: boolean;
}

export type Modulo = 'ICA' | 'Semáforo' | 'MOBILIZA' | 'DFF';

/**
 * ICA: os caminhos de `ica/IcaRoutes.tsx` (`painel` é o índice, `coordenador` a ficha). Semáforo: as telas de
 * `semaforo/SemaforoRoutes.tsx` que já existiam (ver o cabeçalho deste arquivo para `lider` e `ciclo-coordenador`).
 */
export type ChaveTela =
  | 'painel'
  | 'coordenador'
  | 'simulador'
  | 'pesos'
  | 'gerencias'
  | 'comparativo'
  | 'historico'
  | 'alertas'
  | 'comite'
  | 'municipio'
  | 'gestora'
  | 'tarefas'
  | 'planoAcao'
  | 'pesquisa'
  | 'lider'
  | 'escuta'
  | 'ciclo-coordenador'
  | 'inicio'
  | 'ocorrencia'
  | 'ocorrencias'
  | 'administracao'
  | 'rede'
  | 'pedagogica'
  | 'deslocamento'
  | 'dff';

export interface TelaQuemVe {
  modulo: Modulo;
  titulo: string;
  quem: Record<Papel, Celula>;
  /** "Na versão real, quem vê esta tela: …" */
  aviso: string;
}

export const PAPEIS: readonly { chave: Papel; nome: string; naFrase: string }[] = [
  { chave: 'spe', nome: 'SPE', naFrase: 'SPE' },
  // Decisão 87: os cargos na Integra se chamam Gerente Operacional e Gerente Pedagógica.
  { chave: 'operacional', nome: 'Gerente Operacional', naFrase: 'Gerente Operacional' },
  { chave: 'pedagogica', nome: 'Gerente Pedagógica', naFrase: 'Gerentes Pedagógicas' },
  { chave: 'lider', nome: 'Líder do NFP', naFrase: 'Líder do NFP' },
  { chave: 'coordenador', nome: 'Coordenador', naFrase: 'coordenadores' },
  // D19 (03/12) e d3 p4 e p5: o formador entra nas telas 7.x, só nas formações e acompanhamentos que conduz.
  { chave: 'formador', nome: 'Formador', naFrase: 'formadores' },
  // No aviso, os dois nomes (desenho de 07/12, p. 12): só entram em "quem vê" na Tela 8, que é deles.
  { chave: 'comercial', nome: 'Relacionamento e Comercial', naFrase: 'Relacionamento, Comercial' },
  { chave: 'diretoria', nome: 'Diretoria', naFrase: 'Diretoria' },
  { chave: 'superusuario', nome: 'Superusuário', naFrase: 'superusuários' },
];

export const ACOES: Record<Acao, string> = {
  ve: 'Vê',
  propoe: 'Propõe',
  aplica: 'Aplica',
  registra: 'Registra',
  nada: 'Nada',
};

export const PERGUNTAS_EM_ABERTO: readonly { id: IdPergunta; rotulo: string; pergunta: string; porque?: string }[] = [
  {
    id: 'P1',
    rotulo: 'P1',
    pergunta: 'Entre as 5 gerentes da Superintendência, quem é gestora pedagógica e quem é a Líder do NFP?',
    porque: 'A marca de cargo na Integra já foi decidida (decisão 87); falta dizer quem fica com cada marca.',
  },
  {
    id: 'P13',
    rotulo: 'P13',
    pergunta: 'O superusuário (acesso técnico do sistema) lê o momento reservado?',
    porque:
      'A decisão 78, revista em 04/12, diz que leem a gestora de referência do município, a SPE, a Gerente Operacional, a Líder do NFP e a Diretoria, e ninguém mais. O superusuário vê a Ficha do município. Recomendação: não, por padrão (d3 p4).',
  },
];

export const DECIDIDO: readonly { numero: number; texto: string }[] = [
  {
    numero: 19,
    texto:
      'A SPE e a Gestão Operacional são duas gerências, cada uma com direitos próprios. A Gerente Operacional não mexe em pesos. Revista em 04/12 (d3 p5, coluna "SPE / Oper."): ela vê o momento reservado.',
  },
  {
    numero: 20,
    texto:
      'No remanejamento do ICA, a gestora pedagógica propõe e a SPE aplica. O histórico guarda quem propôs e quem aplicou. A Líder do NFP só consulta. Revista em 07/12 (documento do ICA): a Gerente Operacional também aprova e aplica.',
  },
  {
    numero: 21,
    texto:
      'O coordenador não entra na Integra e não vê o ICA, nem a própria ficha. O relatório mensal e as tarefas dele no amarelo ficam numa tela à parte do sistema. Revista no Semáforo (03/12, D22; d3 p4 e p17): o coordenador e o formador entram com login nas Telas 7.0 a 7.3, só com os municípios que atendem, sem a Ficha e sem a cor; registram ocorrência pela ficha. Continuam fora do ICA.',
  },
  {
    numero: 22,
    texto:
      'Relacionamento, Comercial e distribuidores registram ocorrências por link, sem conta. O distribuidor registra pelo Comercial. Revista em 02/12 (plano aprovado, pergunta 3): o Relacionamento registra com login (Tela 8). Revista em 07/12 (desenho da Tela 8): o Relacionamento e o Comercial registram, e a origem "Distribuidor" passa a se chamar "Comercial".',
  },
  {
    numero: 29,
    texto: 'O MOBILIZA (antes Deslocamento) e a tela de viagens viram um módulo só, com os tempos de referência no cadastro de municípios.',
  },
  // Respostas do dono de 25/11/2026 às perguntas 28 a 41 do guia (`liberacao/relatorios/integra_decisoes_2026-11-24.md`).
  {
    numero: 30,
    texto:
      'A cor sai do número exato, não do arredondado: 3,95 era amarelo na escala de 1 a 5; na de 1 a 4, desde 02/12, 3,24 é amarelo. 89,5% é amarelo. A tela mostra 2 casas.',
  },
  { numero: 31, texto: 'Nota de recomendação (NPS): a tela mostra a maior nota, a menor e a média; a cor sai da média.' },
  {
    numero: 32,
    texto:
      'As ocorrências contam desde a 1ª formação do ano no município e zeram no ano seguinte; o histórico fica. Substituída em 02/12 pelo Desenho V3 (p. 11): janela de 3 meses até o fim do ciclo.',
  },
  {
    numero: 33,
    texto:
      'Prazos em dias úteis (segunda a sexta): reunião com a Secretaria em 5, plano de ação em 15, devolutiva em 30. Revista em 02/12 (plano aprovado, pergunta 3): "48 h" em horas corridas, "dias" corridos e "dias úteis" com os feriados nacionais e do Ceará (d3 p14, regra 1).',
  },
  { numero: 34, texto: 'O "contato em 48 h" vira 2 dias úteis. Revista em 02/12 (plano aprovado, pergunta 3): cai; o contato com a Secretaria é em 48 h corridas (d3 p14).' },
  {
    numero: 35,
    texto:
      '"No bimestre" e "no semestre" contam a partir da publicação da cor (2 e 6 meses). Revista em 02/12 (plano aprovado, pergunta 3): a observação de formação vale no ciclo (75 dias, d3 p14); a visita técnica continua no semestre (6 meses depois da publicação).',
  },
  {
    numero: 36,
    texto:
      'As tarefas do vermelho ficam com as duas gestoras juntas (a de referência e a pedagógica). Revista em 04/12: segue a coluna Quem age do d3 p14: contato, devolutiva e quinzenal são só da gestora de referência; reunião, plano e visita, das duas.',
  },
  { numero: 37, texto: 'O contato inicial do vermelho é com o articulador municipal. Revista em 02/12 (plano aprovado, pergunta 3): cai; o contato é com a Secretaria, em 48 h (d3 p14).' },
  {
    numero: 38,
    texto: 'Vermelho imediato muda a cor oficial na hora, e as tarefas começam; o Comitê confirma ou desfaz depois.',
  },
  { numero: 39, texto: 'Três amarelos no mesmo ciclo também viram vermelho na hora.' },
  { numero: 40, texto: 'O Comitê ordinário se reúne em data marcada pela SPE a cada ciclo.' },
  { numero: 41, texto: 'O Comitê extraordinário é convocado a critério da SPE.' },
  {
    numero: 42,
    texto:
      'Se o Comitê desfaz um vermelho, as tarefas abertas dele ficam "canceladas pelo Comitê"; as feitas continuam registradas. Revista em 02/12 (plano aprovado, pergunta 3): cai; as abertas continuam até serem concluídas ou canceladas pela SPE, com justificativa (d3 p14, regra 3).',
  },
  {
    numero: 43,
    texto:
      'A mesma cor confirmada de novo reabre todas as tarefas da cor. Revista em 02/12 (plano aprovado, pergunta 3): cai; as abertas continuam até serem concluídas ou canceladas pela SPE (d3 p14, regra 3), e não se cria outra do mesmo tipo (regra 5).',
  },
  { numero: 44, texto: 'O amarelo "em recuperação" recebe as tarefas do amarelo.' },
  { numero: 45, texto: 'Volta ao verde depois de 2 ciclos fechados seguidos sem alerta, contados da cor publicada.' },
  {
    numero: 46,
    texto:
      'A palavra certa é "projeto": cada projeto da Aprender Editora contratado pelo município tem o seu coordenador. Revista em 02/12 (documentos V2 e V3) e em 03/12 (Desenho V3 novo): o relatório do ciclo é do coordenador no município, gerado pelo sistema a partir dos registros do dia, e o cronograma do município soma todos os coordenadores; não há mais cor por projeto.',
  },
  {
    numero: 47,
    texto:
      'Formação adiada de comum acordo é só observação: não muda o número do cronograma. Revista em 03/12 (D24): o reprogramado conta como não realizado no ciclo.',
  },
  {
    numero: 48,
    texto: 'A reunião de escuta é marcada antes, e a ata registrada até 5 dias úteis depois; passado o prazo, "ata atrasada".',
  },
  { numero: 49, texto: 'Medir a convergência entre a pesquisa e as ocorrências e listar os municípios em que elas divergem.' },
  { numero: 50, texto: 'Medir o tempo de resposta às ocorrências: a ocorrência guarda quando foi respondida; a meta é 48 h.' },
  {
    numero: 51,
    texto:
      'A pesquisa era por projeto. Revista em 02/12 (S10): é do município; todas as respostas no prazo contam, e o município respondeu quando pelo menos um articulador respondeu no prazo.',
  },
  { numero: 52, texto: 'Manter o aviso quando o município piora para amarelo. Revista em 04/12: cai; o d3 p20 só avisa quando o município passa a vermelho.' },
  { numero: 53, texto: 'Valem os 23 municípios por terra da lista do relatório.' },
  { numero: 54, texto: 'Craíbas-AL é "Longo" (18h00, pelo limite do próprio relatório).' },
  { numero: 55, texto: 'O tempo do meio é 17h45, o número do relatório.' },
  {
    numero: 56,
    texto: 'Amigos do Bem segue o sistema: o local é o de cada formação (pode ser em AL, CE ou PE).',
  },
  {
    numero: 57,
    texto: 'Zerar uma contagem nunca apaga dado: todo o histórico de todas as ferramentas e do sistema fica guardado.',
  },
  // Respostas do dono de 26/11/2026 às perguntas 4 a 8, 10 a 18, 20 a 27, 36 e 37 do guia (mesmo arquivo).
  { numero: 58, texto: 'A Gerente Operacional mantém a carteira; na ausência dela, a SPE registra.' },
  {
    numero: 59,
    texto:
      'Frente é cada ano (segmento) de cada coleção no município, como foi dito na reunião de 23/11 (Novo Lendo 1º e 2º ano, Tema 1º e 2º ano e Infantil 1, 2 e 3 = 7 frentes), e não município × coleção, como no PDF.',
  },
  {
    numero: 60,
    texto: 'O calendário da carteira de 2027 (quando fecha e quando começa o 2027.1) é definido pela SPE dentro do sistema.',
  },
  {
    numero: 61,
    texto: 'A lista de gestora de referência de cada município: a Gerente Operacional monta e propõe a troca; a SPE aprova.',
  },
  {
    numero: 62,
    texto:
      'No município com gestora principal e compartilhada, só a principal lê o momento reservado. Revista em 04/12: cada município tem 1 gestora de referência (d3 p5). As outras gestoras veem todos os municípios, mas momento reservado, tarefas, alertas, escuta, pesquisa e tratar ocorrência são só da de referência.',
  },
  { numero: 63, texto: 'Coordenador não pode ser referência de município: a referência é sempre uma gestora.' },
  {
    numero: 64,
    texto: 'O vínculo de cada coordenador com a sua gestora pedagógica é mantido pela Gerente Operacional, como diz o PDF do ICA.',
  },
  { numero: 65, texto: 'As faixas do ICA são fixas, como no protótipo.' },
  { numero: 66, texto: 'A gestora da gerência AMMA fica com os 29 municípios sozinha.' },
  {
    numero: 67,
    texto:
      'A Diretoria não entra na Integra com login próprio (como hoje, decisão 17). Revista em 04/12: a Diretoria tem os mesmos acessos da Líder do NFP, no Semáforo e no ICA.',
  },
  {
    numero: 68,
    texto:
      'Depois da remodelagem das gerências, só a Gerente Operacional aprova os eventos da Superintendência. Isso muda o poder de aprovar no sistema inteiro: plano próprio, com a medição de quem perde, depois da validação de 21/12.',
  },
  {
    numero: 69,
    texto:
      'O alerta de Sobrecarga sai a cada recálculo enquanto o coordenador continuar na faixa, para a SPE, a gestora pedagógica dele e a Líder do NFP.',
  },
  { numero: 70, texto: 'Coordenador sem municípios fica à parte, fora das faixas e da média, como no protótipo.' },
  {
    numero: 71,
    texto:
      'Ao aplicar um remanejamento, a SPE escolhe a data em que ele passa a valer. Revista em 07/12 (documento do ICA): quem aplica, a SPE ou a Gerente Operacional, escolhe a data.',
  },
  { numero: 72, texto: 'A SPE confere o cálculo, e o ICA é publicado em até 5 dias úteis depois da conferência.' },
  { numero: 73, texto: 'A gestora de referência manda o link da pesquisa ao articulador, sem o coordenador, como no PDF.' },
  { numero: 74, texto: 'A identificação do articulador na pesquisa é opcional.' },
  {
    numero: 75,
    texto: '"Não respondeu": 1 ciclo sem resposta deixa o indicador amarelo; 2 seguidos, vermelho, como no PDF.',
  },
  { numero: 76, texto: 'O articulador responde a pesquisa em até 10 dias úteis. Revista em 04/12: 10 dias corridos depois do envio (d3 p7; d3 p14, regra 1).' },
  {
    numero: 77,
    texto:
      'O relatório mensal vence no 5º dia útil do mês seguinte. Caiu em 03/12 (D22; Desenho V3, p. 22, "decisão já tomada"): não há mais relatório mensal; o relatório é do ciclo, gerado pelo sistema, e vence no 5º dia útil depois do fim (Tela 7.3).',
  },
  {
    numero: 78,
    texto:
      'O momento reservado é lido pela gestora de referência principal, pela Líder do NFP e pela SPE; ninguém mais. Revista em 04/12: leem a gestora de referência do município, a SPE, a Gerente Operacional, a Líder do NFP e a Diretoria.',
  },
  { numero: 79, texto: 'Indicador sem dado fica fora da conta da cor, como no protótipo.' },
  {
    numero: 80,
    texto:
      'A tela à parte do coordenador mostra o resultado juntado da pesquisa dos seus projetos, sem o momento reservado e sem saber quem respondeu.',
  },
  {
    numero: 81,
    texto:
      'O relatório mensal vem pré-preenchido com as formações do sistema; o coordenador confere e justifica. Revista em 03/12 (D22): a ficha A (formação) vem pré-preenchida com o evento do sistema (data, modalidade, horas, formador), e o coordenador completa inscritos, presentes e a evidência; o relatório do ciclo é montado desses registros.',
  },
  {
    numero: 82,
    texto:
      'As visitas do relatório mensal vêm da Logística e do pedido de viagem (FRV). Revista em 03/12 (D22): a ficha C (visita) vem pré-preenchida com o pedido de viagem, e o coordenador completa o registro.',
  },
  {
    numero: 83,
    texto: 'Os alertas chegam dentro do sistema e por e-mail institucional (o e-mail depende da TI da empresa).',
  },
  {
    numero: 84,
    texto:
      'Outras ferramentas entram só como botões de atalho para as plataformas delas, como a DFF. Por agora, Formar e Avaliar.',
  },
  { numero: 85, texto: 'O nome "Integra" e o item próprio no menu ficam.' },
  { numero: 86, texto: 'A Avaliação do Coordenador se chama "Tríade".' },
  {
    numero: 87,
    texto:
      'Cargo na Integra: as gerentes continuam com a mesma conta e a mesma gerência e ganham uma marca de cargo na Integra (Gerente Operacional, Gerente Pedagógica, Líder do NFP). A marca abre a Integra e define o que cada uma vê; aprovar eventos fica separado (decisão 68).',
  },
  { numero: 88, texto: 'A parte subjetiva da gerência na Tríade usa só os 4 níveis: a marcação de cada indicador.' },
  { numero: 89, texto: 'Na Tríade, a avaliação completa de um coordenador é vista pela gestora dele e pela SPE.' },
  {
    numero: 90,
    texto:
      'A Gerente Operacional vê os painéis (Painel e Ficha do ICA, Por gerência e ficha do município), sem mexer em pesos. Revista em 04/12: vê também o momento reservado (d3 p5).',
  },
  {
    numero: 91,
    texto:
      'As Gerentes Pedagógicas e a Líder do NFP veem o tempo de deslocamento só pela ficha do ICA; a tela do Deslocamento fica com a SPE. Revista em 07/12 (documento do MOBILIZA): a tela também é da Gerente Operacional e das Gerentes Pedagógicas; a Líder do NFP segue pela ficha do ICA.',
  },
  { numero: 92, texto: 'A DFF fica à parte, com um botão na Integra, até migrar para dentro do sistema.' },
  {
    numero: 93,
    texto: 'A lista de formadores de cada coordenador vem da DFF, e a gerente confirma, acrescenta ou tira, com registro de quem mudou.',
  },
  // A 94 (a observação de formação registrada na DFF) caiu no plano de 02/12, pergunta 3: a queda fica no cartão
  // "Observação de formação: registrada no Semáforo ou feita na DFF?", sem o selo verde de decidida.
];

// ---------------------------------------------------------------- a matriz

const NADA: Celula = { faz: 'nada' };

/**
 * Papel não citado não faz nada na tela. A Diretoria não citada recebe a célula da Líder do NFP: decisão do dono de
 * 04/12/2026, "a Diretoria tem os mesmos acessos que a Líder do NFP", no Semáforo e no ICA. Nenhuma linha põe célula
 * própria para a Diretoria; o teste do invariante trava isso.
 */
function quem(celulas: Partial<Record<Papel, Celula>>): Record<Papel, Celula> {
  return Object.fromEntries(
    PAPEIS.map((p) => [p.chave, celulas[p.chave] ?? (p.chave === 'diretoria' ? celulas.lider : undefined) ?? NADA]),
  ) as Record<Papel, Celula>;
}

const COORDENADOR_FORA: Celula = { faz: 'nada', decisao: 21 };
/** No Semáforo, o coordenador entra só nas telas dele (decisão 21 revista; d3 p17): nas outras, "—" na matriz (d3 p5). */
const COORDENADOR_SEM_ESTA_TELA: Celula = { faz: 'nada', nota: 'fora do menu dele (d3 p17; "—" na matriz, d3 p5)' };
const OPERACIONAL_VE: Celula = { faz: 've', decisao: 90 };
const SUPER_VE: Celula = { faz: 've' };
/**
 * Documento do ICA de 07/12/2026, no lugar da decisão de 03/12 que tirava a Líder do NFP do ICA: a SPE e as Lideranças do
 * NFP veem os dados do ICA (a Diretoria segue a Líder, decisão do dono de 04/12), e cada Gerente Pedagógica, só os
 * coordenadores dela. Configurar (pesos) e o Comparativo continuam da SPE. A trava (`access_ica`) não muda e não faz o
 * recorte da Gerente Pedagógica: depende da marca de cargo (decisão 87).
 */
const LIDER_VE_O_ICA: Celula = { faz: 've', nota: 'acesso aos dados do ICA (documento do ICA, 07/12)' };
const PEDAGOGICA_VE_OS_DELA: Celula = { faz: 've', nota: 'só os coordenadores dela' };

interface Linha {
  modulo: Modulo;
  titulo: string;
  quem: Record<Papel, Celula>;
  /** Frase que completa o aviso. */
  complemento?: string;
}

const LINHAS: Record<ChaveTela, Linha> = {
  painel: {
    modulo: 'ICA',
    titulo: 'Painel',
    quem: quem({
      spe: { faz: 've' },
      operacional: OPERACIONAL_VE,
      pedagogica: PEDAGOGICA_VE_OS_DELA,
      lider: LIDER_VE_O_ICA,
      coordenador: COORDENADOR_FORA,
      superusuario: SUPER_VE,
    }),
  },
  coordenador: {
    modulo: 'ICA',
    titulo: 'Ficha do coordenador',
    quem: quem({
      spe: { faz: 've' },
      operacional: OPERACIONAL_VE,
      pedagogica: PEDAGOGICA_VE_OS_DELA,
      lider: LIDER_VE_O_ICA,
      coordenador: { faz: 'nada', nota: 'nem a própria ficha', decisao: 21 },
      superusuario: SUPER_VE,
    }),
  },
  simulador: {
    modulo: 'ICA',
    titulo: 'Simulador',
    quem: quem({
      spe: { faz: 'aplica', nota: 'aprova e aplica o remanejamento', decisao: 20 },
      operacional: { faz: 'aplica', nota: 'aprova e aplica o remanejamento, como a SPE (documento do ICA, 07/12)', decisao: 20 },
      pedagogica: { faz: 'propoe', nota: 'simula e propõe o remanejamento', decisao: 20 },
      lider: { faz: 've', nota: 'só consulta', decisao: 20 },
      coordenador: COORDENADOR_FORA,
      superusuario: { faz: 'aplica' },
    }),
  },
  // A tela de pesos e faixas se chama Configurações do ICA desde a decisão do dono de 03/12/2026.
  pesos: {
    modulo: 'ICA',
    titulo: 'Configurações do ICA',
    quem: quem({
      spe: { faz: 'aplica', nota: 'só a SPE' },
      operacional: { faz: 'nada', decisao: 19 },
      coordenador: COORDENADOR_FORA,
      superusuario: { faz: 'aplica' },
    }),
  },
  gerencias: {
    modulo: 'ICA',
    titulo: 'Por gerência',
    quem: quem({
      spe: { faz: 've' },
      operacional: OPERACIONAL_VE,
      pedagogica: { faz: 've', nota: 'só os coordenadores da gerência dela; sem ICA médio e resumo' },
      lider: LIDER_VE_O_ICA,
      coordenador: COORDENADOR_FORA,
      superusuario: SUPER_VE,
    }),
  },
  comparativo: {
    modulo: 'ICA',
    titulo: 'Comparativo',
    quem: quem({
      spe: { faz: 've', nota: 'só a SPE' },
      coordenador: COORDENADOR_FORA,
      superusuario: SUPER_VE,
    }),
  },
  historico: {
    modulo: 'ICA',
    titulo: 'Histórico',
    quem: quem({
      spe: { faz: 've' },
      operacional: { faz: 've', nota: 'o Histórico segue o ICA (decisão do dono de 03/12/2026)' },
      pedagogica: { faz: 've', nota: 'o Histórico segue o ICA (decisão do dono de 03/12/2026)' },
      lider: LIDER_VE_O_ICA,
      coordenador: COORDENADOR_FORA,
      superusuario: SUPER_VE,
    }),
  },
  alertas: {
    modulo: 'ICA',
    titulo: 'Alertas e exportação',
    quem: quem({
      spe: { faz: 've', nota: 'todos os alertas' },
      pedagogica: { faz: 've', nota: 'só a Sobrecarga dos coordenadores que respondem a ela', decisao: 69 },
      operacional: { faz: 've', nota: 'recebe os alertas de dado incompleto, dado improvável e projeto sem coordenador' },
      lider: { faz: 've', nota: 'recebe o alerta de Sobrecarga (decisão 69) e o de coordenador sem municípios' },
      coordenador: COORDENADOR_FORA,
      superusuario: SUPER_VE,
    }),
  },
  comite: {
    modulo: 'Semáforo',
    titulo: 'Comitê',
    quem: quem({
      spe: {
        faz: 'aplica',
        nota: 'confere o ciclo e abre o Comitê ("Conferi: abrir o Comitê"), confirma ou desfaz cada cor e publica o Semáforo em lote; convoca o extraordinário',
        decisao: 41,
      },
      operacional: { faz: 'aplica', nota: 'conduz com a SPE', decisao: 19 },
      // D4 do plano de 02/12, aprovada pelo dono: a gestora pedagógica e a Líder veem o Comitê só para ler.
      pedagogica: { faz: 've', nota: 'participa do Comitê e só lê (D4)' },
      lider: { faz: 've', nota: 'só lê (D4)' },
      coordenador: COORDENADOR_SEM_ESTA_TELA,
      superusuario: { faz: 'aplica' },
    }),
  },
  municipio: {
    modulo: 'Semáforo',
    titulo: 'Ficha do município',
    quem: quem({
      spe: { faz: 've', nota: 'inclusive o momento reservado' },
      operacional: { faz: 've', nota: 'inclusive o momento reservado (d3 p5, coluna "SPE / Oper."; decisão do dono de 04/12)' },
      pedagogica: {
        faz: 'registra',
        nota: 'todas as gestoras veem todos os municípios; escuta, tarefas e o momento reservado, só a gestora de referência do município (a única de cada município)',
        decisao: 62,
      },
      lider: { faz: 've', nota: 'inclusive o momento reservado', decisao: 78 },
      coordenador: COORDENADOR_SEM_ESTA_TELA,
      superusuario: { faz: 've', aberta: 'P13', nota: 'o momento reservado: decidir no dia 21' },
    }),
    complemento:
      'O momento reservado só é lido pela gestora de referência do município, pela SPE, pela Gerente Operacional, pela Líder do NFP e pela Diretoria (d3 p4 e p5; decisões 62 e 78, revistas em 04/12).',
  },
  // Tela 3 refeita no desenho (PR H): o d3 p18 (10.4, "Público: cada gestora") e a linha "Tarefas de resposta" da matriz
  // do d3 (p5). Quem só vê as tarefas vê pela tela Tarefas ou pela Ficha, não por este painel.
  gestora: {
    modulo: 'Semáforo',
    titulo: 'Painel da gestora de referência',
    quem: quem({
      spe: {
        faz: 've',
        nota: 'as tarefas de todas as carteiras, na tela Tarefas; só ela e a Gerente Operacional cancelam (o mesmo perfil, d3 p4)',
        foraDaTela: true,
      },
      operacional: { faz: 've', nota: 'as tarefas de todas as carteiras, na tela Tarefas (o mesmo perfil da SPE)', foraDaTela: true },
      pedagogica: {
        faz: 'registra',
        nota: 'a gestora de referência registra as tarefas da própria carteira; a gestora pedagógica registra as do vermelho que o d3 p14 dá às duas na tela Tarefas (decisão 36, revista em 04/12), só nos municípios dos projetos e coordenadores sob a gestão dela, e consulta os outros (d3 p4)',
      },
      lider: { faz: 've', nota: 'as tarefas de cada município, na Ficha', foraDaTela: true },
      coordenador: { faz: 'nada', nota: 'as tarefas dele (a matriz diz "E (suas)", d3 p5) ficam nas telas dele, não neste painel' },
      superusuario: SUPER_VE,
    }),
    complemento:
      'Cada gestora de referência vê o painel da própria carteira (cerca de 15 municípios). A SPE e a Gerente Operacional veem as tarefas de todas as carteiras na tela Tarefas; a Líder do NFP e a Diretoria, na Ficha do município.',
  },
  // Tarefas (X-01, sem desenho no PDF): a tabela da Tela 3 para os municípios do perfil. Matriz do d3 (p5, "Tarefas de
  // resposta") e coluna "Quem age" do d3 p14.
  tarefas: {
    modulo: 'Semáforo',
    titulo: 'Tarefas',
    quem: quem({
      spe: { faz: 'aplica', nota: 'vê as tarefas de todas as carteiras e cancela com justificativa (d3 p14, regra 3)' },
      operacional: {
        faz: 'aplica',
        nota: 'vê as tarefas de todas as carteiras e cancela com justificativa: é o mesmo perfil da SPE (d3 p4 e p17; d3 p14, regra 3)',
      },
      pedagogica: {
        faz: 'registra',
        nota: 'a gestora de referência registra as tarefas da própria carteira; a gestora pedagógica, as do vermelho que o d3 p14 dá às duas (decisão 36, revista em 04/12) e a observação de formação (d3 p14), só nos municípios dos projetos e coordenadores sob a gestão dela, e consulta os outros (d3 p4; a demonstração não faz esse recorte)',
      },
      lider: { faz: 've', nota: 'as tarefas de cada município, na Ficha', foraDaTela: true },
      coordenador: { faz: 'registra', foraDaTela: true, nota: 'só as suas, nas telas dele (d3 p5, "E (suas)")' },
      superusuario: SUPER_VE,
    }),
    complemento:
      'Cada gestora de referência vê só a própria carteira; a SPE e a Gerente Operacional, todas. Cancelar é da SPE e da Gerente Operacional, o mesmo perfil (d3 p4; d3 p14, regra 3).',
  },
  // Plano de ação (X-06, sem desenho no PDF): d3 p14, "Quem age" do plano de ação pactuado.
  planoAcao: {
    modulo: 'Semáforo',
    titulo: 'Plano de ação',
    quem: quem({
      spe: { faz: 've' },
      operacional: OPERACIONAL_VE,
      pedagogica: { faz: 'registra', nota: 'a gestora de referência, nos municípios da própria carteira, e a gestora pedagógica cadastram o plano (d3 p14)' },
      lider: { faz: 've' },
      coordenador: COORDENADOR_SEM_ESTA_TELA,
      superusuario: SUPER_VE,
    }),
    complemento:
      'A gestora de referência, nos municípios da carteira dela, e a gestora pedagógica cadastram o plano (d3 p14); cadastrar conclui a tarefa "Plano de ação pactuado". A SPE, a Líder do NFP e a Diretoria consultam.',
  },
  pesquisa: {
    modulo: 'Semáforo',
    titulo: 'Pesquisa do articulador',
    quem: quem({
      spe: { faz: 've' },
      pedagogica: { faz: 'registra', nota: 'a gestora de referência manda o link, sem o coordenador', decisao: 73 },
      operacional: { faz: 've', nota: 'as respostas, com quem respondeu, na aba Pesquisas da Ficha', decisao: 90, foraDaTela: true },
      lider: { faz: 've', nota: 'as respostas, com quem respondeu, na aba Pesquisas da Ficha', foraDaTela: true },
      coordenador: {
        faz: 've',
        foraDaTela: true,
        nota: 'só o resultado juntado da pesquisa, sem quem respondeu e sem o momento reservado, em "Resultados dos meus municípios" (d3 p4, sugestão; d3 p19); nunca gera o link',
        decisao: 80,
      },
      superusuario: SUPER_VE,
    }),
    complemento:
      'Cada articulador do município responde por link, sem conta, uma vez por ciclo. Fora desta tela, a Gerente Operacional, a Líder do NFP e a Diretoria veem as respostas, com quem respondeu, na aba Pesquisas da Ficha.',
  },
  // Tela 4, refeita no desenho V3: é da SPE e da Gerente Operacional, o mesmo perfil (d3 p4); o menu das duas tem
  // "Indicadores para a SPE", e o da Líder e o da gestora pedagógica não (d3 p17).
  lider: {
    modulo: 'Semáforo',
    titulo: 'Indicadores para a SPE',
    quem: quem({
      spe: { faz: 've' },
      operacional: { faz: 've', nota: 'o mesmo perfil da SPE (d3 p4); o menu dela tem "Indicadores para a SPE" (d3 p17)' },
      pedagogica: { faz: 'nada', nota: 'Público: SPE (d3 p18); fora do menu dela (d3 p17)' },
      lider: { faz: 'nada', nota: 'fora do menu dela (d3 p17)' },
      coordenador: COORDENADOR_SEM_ESTA_TELA,
      superusuario: SUPER_VE,
    }),
  },
  // Tela 9 refeita no desenho (PR J): a linha da matriz do d3 (p5) para a reunião de escuta e o momento reservado.
  escuta: {
    modulo: 'Semáforo',
    titulo: 'Registro da reunião de escuta e do momento reservado',
    quem: quem({
      spe: { faz: 've', nota: 'a ata e o momento reservado' },
      operacional: { faz: 've', nota: 'a ata e o momento reservado (d3 p5, coluna "SPE / Oper."; decisão do dono de 04/12)' },
      pedagogica: {
        faz: 'registra',
        nota: 'a gestora de referência do município registra a ata e o momento reservado; as outras gestoras e a gestora pedagógica veem só a ata; o momento reservado, só a gestora de referência do município',
        decisao: 62,
      },
      lider: { faz: 've', nota: 'a ata e o momento reservado', decisao: 78 },
      coordenador: {
        faz: 've',
        foraDaTela: true,
        nota: 'só a parte da ata de que participou, fora desta tela (d3 p5, "V (parte)"); nunca o momento reservado',
      },
      superusuario: { faz: 've', aberta: 'P13' },
    }),
    complemento:
      'Só a gestora de referência do município registra. O momento reservado só é lido pela gestora de referência do município, pela SPE, pela Gerente Operacional, pela Líder do NFP e pela Diretoria (d3 p4 e p5; decisões 62 e 78, revistas em 04/12).',
  },
  // As telas do coordenador do Interfaces v4 (7.1, 7.3, Resultados dos meus municípios e Registros do ciclo), pela matriz
  // do Desenho V3 novo (d3 p04 e p05, "Relatório do ciclo do coordenador" e "Registros de atividades"). A 7.0 tem linha
  // própria (`inicio`); na 7.2 o coordenador e o formador (D19) registram, e o formador não tem relatório.
  'ciclo-coordenador': {
    modulo: 'Semáforo',
    titulo: 'Telas do coordenador (7.1 e 7.3)',
    quem: quem({
      spe: { faz: 've', nota: 'o relatório do ciclo e os registros de cada coordenador' },
      operacional: { faz: 've', nota: 'o relatório do ciclo e os registros de cada coordenador (a mesma coluna da SPE na d3 p05)' },
      pedagogica: {
        faz: 've',
        nota: 'a gestora pedagógica lê o relatório dos coordenadores que respondem a ela e é a única que reabre um relatório enviado (Tela 6); a gestora de referência confirma o cronograma na escuta (Tela 9)',
      },
      lider: { faz: 've', nota: 'o relatório do ciclo e os registros, pela Ficha', foraDaTela: true },
      coordenador: {
        faz: 'registra',
        nota: 'registra no dia (fichas A, B, C e E), acompanha a prévia do Indicador 3 e envia o relatório do ciclo, numa tela à parte do sistema, com login; só os municípios dele, sem a Ficha (D5)',
        foraDaTela: true,
      },
      formador: {
        faz: 'registra',
        foraDaTela: true,
        nota: 'as fichas A e C das formações e acompanhamentos que conduz (d3 p4), na Tela 7.2 (D19)',
      },
      superusuario: SUPER_VE,
    }),
    complemento:
      'O coordenador registra e envia o relatório do ciclo numa tela à parte do sistema, com login; o formador registra só as formações e os acompanhamentos que conduz (fichas A e C). Em Resultados dos meus municípios, o coordenador vê o resultado juntado da pesquisa, sem saber quem respondeu e sem o momento reservado.',
  },
  // Tela 7.0 (Interfaces v4 p08): a linha "Datas-âncora e plano do município" da matriz do d3 (p4).
  inicio: {
    modulo: 'Semáforo',
    titulo: 'Início no município e datas-âncora (Tela 7.0)',
    quem: quem({
      spe: { faz: 'registra', nota: 'edita as datas-âncora (d3 p4, "E, V")' },
      operacional: { faz: 'registra', nota: 'edita as datas-âncora (d3 p4, "E, V")' },
      pedagogica: {
        faz: 'registra',
        nota: 'a gestora de referência cria e edita as datas-âncora e registra o 1º contato e a reunião de articulação (desenho de 07/12); a gestora pedagógica só vê (d3 p4)',
      },
      lider: { faz: 've' },
      coordenador: { faz: 'registra', foraDaTela: true, nota: 'registra o 1º contato e a reunião de articulação, confirma as datas e vê o plano' },
      formador: { faz: 've', foraDaTela: true },
      superusuario: SUPER_VE,
    }),
  },
  // Tela 8 refeita no desenho (PR I): a linha da matriz do d3 (p5) para o objeto "Ocorrências".
  ocorrencia: {
    modulo: 'Semáforo',
    titulo: 'Registro de ocorrência',
    quem: quem({
      spe: { faz: 've', nota: 'as ocorrências, na Ficha do município', foraDaTela: true },
      operacional: { faz: 've', nota: 'as ocorrências, na Ficha do município', foraDaTela: true },
      pedagogica: {
        faz: 'registra',
        nota: 'a gestora de referência registra, recebe o aviso e revê o tipo na Ficha (o original fica guardado); as outras veem na Ficha',
      },
      lider: { faz: 've', nota: 'as ocorrências, na Ficha do município', foraDaTela: true },
      // d3 p5: "C (pela ficha)". O campo "Houve ocorrência?" das fichas da Tela 7.2 (D26).
      coordenador: { faz: 'registra', foraDaTela: true, nota: 'pela ficha ("Houve ocorrência?", Tela 7.2), sem ver a lista (d3 p5)' },
      formador: { faz: 'registra', foraDaTela: true, nota: 'pela ficha (d3 p5)' },
      // Plano de 02/12, pergunta 3: a decisão 22 caiu. d3 p4 e p5, Ocorrências C e V; o desenho de 07/12 (p. 12) diz
      // "Relacionamento e Comercial" e põe na Tela 8 o início dos 32 passos.
      comercial: {
        faz: 'registra',
        nota: 'com login: o Relacionamento e o Comercial registram a ocorrência e o início dos 32 passos, e veem só o que registraram ("Minhas ocorrências"), sem a cor do município',
      },
      superusuario: { faz: 'registra' },
    }),
    complemento:
      'O Relacionamento e o Comercial entram com login e registram. A decisão 22 (registro por link, sem conta) caiu no plano de 02/12. A SPE, a Gerente Operacional, a Líder do NFP e a Diretoria veem as ocorrências na Ficha do município.',
  },
  // "Minhas ocorrências" (X-03, sem desenho): pela navegação, só o Relacionamento tem a tela no menu.
  ocorrencias: {
    modulo: 'Semáforo',
    titulo: 'Minhas ocorrências',
    quem: quem({
      pedagogica: { faz: 've', nota: 'a gestora de referência vê as que registrou, na zona 5 da Tela 8', foraDaTela: true },
      coordenador: COORDENADOR_SEM_ESTA_TELA,
      comercial: { faz: 've', nota: 'só o que registrou, sem a cor do município' },
      superusuario: SUPER_VE,
    }),
    complemento: 'A gestora de referência acompanha as que registrou na zona 5 da Tela 8.',
  },
  // Tela 11 (d3 p19, 10.8: o d3 dá a Administração à SPE e à gestora operacional). Chama-se Configurações do Semáforo
  // desde 03/12/2026. Em 07/12 o dono mandou seguir o documento (antes, só a SPE). No protótipo, a trava continua só da
  // SPE e dos superusuários (`manage_ica_pesos`).
  administracao: {
    modulo: 'Semáforo',
    titulo: 'Configurações do Semáforo',
    quem: quem({
      spe: { faz: 'aplica' },
      operacional: { faz: 'aplica', nota: '07/12: segue o documento' },
      superusuario: { faz: 'aplica' },
    }),
  },
  // Tela 5 refeita no desenho (PR N), com a tela Municípios (o modo Lista dela): a linha "Cor sugerida / publicada" da
  // matriz do d3 (p5) e o escopo de cada perfil. O desenho (p. 6) diz "Líder do NFP e gestoras (consulta)".
  rede: {
    modulo: 'Semáforo',
    titulo: 'Semáforo · visão geral da rede e Municípios',
    quem: quem({
      spe: { faz: 've' },
      operacional: { faz: 've', nota: 'o mesmo perfil da SPE no desenho (d3 p4)' },
      pedagogica: {
        faz: 've',
        nota: 'todas as gestoras consultam todos os municípios; a de referência age (decisão do dono de 04/12)',
      },
      lider: { faz: 've', nota: 'todos os municípios, em consulta' },
      coordenador: COORDENADOR_SEM_ESTA_TELA,
      superusuario: SUPER_VE,
    }),
    complemento: 'Todas as gestoras consultam todos os municípios; a de referência age (decisão do dono de 04/12).',
  },
  // Tela 6 do desenho V3 (p. 7), pela matriz do d3 (p5): observação de formação e relatório do ciclo.
  pedagogica: {
    modulo: 'Semáforo',
    titulo: 'Painel da gestora pedagógica',
    quem: quem({
      spe: { faz: 've' },
      operacional: OPERACIONAL_VE,
      pedagogica: {
        faz: 'registra',
        nota: 'a observação de formação dos coordenadores que respondem a ela; só ela reabre um relatório do ciclo enviado',
      },
      lider: { faz: 've' },
      coordenador: {
        faz: 've',
        foraDaTela: true,
        nota: 'só a observação dele, como devolutiva em "Resultados dos meus municípios" (d3 p5, "V (a sua)")',
      },
      formador: { faz: 've', foraDaTela: true, nota: 'só a observação dele (d3 p5, "V (a sua)")' },
      superusuario: SUPER_VE,
    }),
  },
  deslocamento: {
    modulo: 'MOBILIZA',
    titulo: 'Tempos de deslocamento',
    quem: quem({
      spe: { faz: 'aplica', nota: 'cuida do tempo de referência de cada município', decisao: 29 },
      operacional: { faz: 've', nota: '07/12: segue o documento' },
      pedagogica: { faz: 've', nota: '07/12: segue o documento', decisao: 91 },
      lider: { faz: 've', nota: 'o tempo de cada município, pela ficha do ICA', decisao: 91, foraDaTela: true },
      coordenador: {
        faz: 'nada',
        nota: 'registra as próprias viagens na tela de viagens do sistema, fora da Integra, com o tempo esperado ao lado do registrado',
        decisao: 21,
      },
      superusuario: { faz: 'aplica' },
    }),
    complemento:
      'Esta tela e a tela de viagens do sistema viram um módulo só. A Líder do NFP e a Diretoria veem o tempo de cada município pela ficha do ICA. O coordenador registra as próprias viagens na tela de viagens, fora da Integra.',
  },
  dff: {
    modulo: 'DFF',
    titulo: 'DFF (no link atual)',
    quem: quem({
      pedagogica: {
        faz: 'nada',
        nota: 'registra a observação de formação na Tela 6 (d3 p4, p5 e p7, coleta 6); ela vai como insumo para o PDI na DFF (d3 p8 e p20)',
      },
      coordenador: { faz: 'registra', nota: 'avalia os formadores' },
    }),
    complemento:
      'A DFF tem acesso próprio, fora do Aprender Sistema, até migrar para dentro dele (decisão 92). A lista de formadores de cada coordenador vem da DFF, e a gerente confirma, acrescenta ou tira (decisão 93).',
  },
};

/** "a", "a e b", "a, b e c". */
function juntar(itens: string[]): string {
  return itens.length <= 1 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

function montarAviso({ quem: celulas, complemento }: Linha): string {
  const fazAlgo = PAPEIS.filter((p) => (celulas[p.chave].faz ?? 'nada') !== 'nada' && !celulas[p.chave].foraDaTela).map(
    (p) => p.naFrase,
  );
  const emAberto = PAPEIS.filter((p) => celulas[p.chave].faz === undefined).map((p) => p.naFrase);
  const partes = [`Na versão real, quem vê esta tela: ${juntar(fazAlgo)}.`];
  if (emAberto.length > 0) partes.push(`Em aberto, para decidir no dia 21: ${juntar(emAberto)}.`);
  if (complemento) partes.push(complemento);
  return partes.join(' ');
}

export const TELAS = Object.keys(LINHAS) as ChaveTela[];

export const QUEM_VE: Record<ChaveTela, TelaQuemVe> = Object.fromEntries(
  TELAS.map((t) => [t, { modulo: LINHAS[t].modulo, titulo: LINHAS[t].titulo, quem: LINHAS[t].quem, aviso: montarAviso(LINHAS[t]) }]),
) as Record<ChaveTela, TelaQuemVe>;
