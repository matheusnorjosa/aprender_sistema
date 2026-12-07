/**
 * "Para validar no dia 21" (decisão do dono Q14, 24/11/2026): pauta da reunião de validação, que passou de 07/12 para
 * 21/12/2026 (decisão do dono de 04/12). O "hoje" da demonstração continua 07/12/2026.
 *
 * Quatro partes:
 * 1. "Para decidir": só o que o Desenho da Plataforma V3 (d3, 03/12) deixa em aberto e o que o dono ainda não decidiu
 *    (itens marcados "sugestão" nos PDFs, pontos em aberto da ata de 23/11, leituras do protótipo e contradições do
 *    relatório de deslocamento), com o que o protótipo fez por enquanto;
 * 2. quem vê o quê na versão real: a matriz de cargos × telas de `quemVe.ts`, com o que já foi decidido e
 *    as perguntas do mapa de cargos que ainda estão em aberto;
 * 3. de onde virá cada dado (o Aprender Sistema junta os dados de todos os módulos; nenhuma ferramenta
 *    mantém cadastro próprio);
 * 4. para quem vai cada resultado.
 *
 * Texto fixo, sem dado simulado. Sem nomes de pessoas reais: a ata veio de transcrição automática e o
 * protótipo só usa nomes fictícios; a matriz usa só papéis. Só listas e cartões (a matriz também: um
 * cartão por tela), e a página nunca rola para o lado.
 *
 * Desde 07/12/2026 a tela mostra só o que está em aberto: o cartão respondido (campo `decidido`, com a resposta e o
 * número da decisão ou a fonte) continua neste arquivo e não aparece. Para reabrir, tire o `decidido`.
 */
import type { JSX } from 'react';
import { Link } from 'react-router';
import { Typography } from 'antd';
import { BRAND_COLORS } from '../../contexts/ThemeContext';
import { ACOES, DECIDIDO, PAPEIS, PERGUNTAS_EM_ABERTO, QUEM_VE, TELAS, type Acao, type Celula, type Modulo } from './quemVe';

const { Title } = Typography;

// ---------------------------------------------------------------- 1. sugestões e pontos em aberto

interface Ponto {
  titulo: string;
  /** Que tipo de item é e de onde saiu (PDF e seção, ou a ata). */
  origem: string;
  oQueDiz: string;
  prototipo: string;
  paraDecidir: string;
  /** A resposta, pelo número da decisão do dono ou pela fonte. O cartão com ela fica guardado aqui e não aparece. */
  decidido?: { numero: number; resposta: string } | { fonte: string; resposta: string };
}

interface Tema {
  id: string;
  titulo: string;
  pontos: Ponto[];
}

const TEMAS: Tema[] = [
  {
    id: 'tema-acesso',
    titulo: 'Quem vê e quem decide',
    pontos: [
      {
        titulo: 'O coordenador vê a própria ficha do ICA?',
        origem: 'Sugestão do PDF do ICA (seção 1) que a reunião de 23/11 contrariou',
        oQueDiz:
          'O PDF sugere que o coordenador consulte o próprio ICA e a composição da carteira. Na reunião, ficou decidido que o ICA é só para gestores: o coordenador não vê nem a própria ficha.',
        prototipo:
          'Segue a decisão 21 (em "Já decidido", abaixo): o coordenador não vê o ICA, nem a própria ficha. Revista no Semáforo (03/12, D22; d3 p4 e p17): o coordenador e o formador entram com login nas Telas 7.0 a 7.3, só com os municípios que atendem, sem a Ficha e sem a cor; registram ocorrência pela ficha. Continuam fora do ICA. Hoje, só entram na Integra os superusuários, as gerentes da Superintendência (NFP) e quem está lotado como Equipe ou Gerente na gerência SPE ou na gerência Diretoria. A Diretoria segue a Líder do NFP e abre o ICA pelo vínculo na gerência Diretoria, sem Pesos, Comparativo nem Configurações (decisão do dono de 04/12); em produção, essa gerência ainda não existe. Por enquanto, a Diretoria não entra com login próprio (decisão 67), e a direção vê pelo login de quem apresenta (decisão 17). Na versão real, cada gerente ganha uma marca de cargo na Integra, que abre a Integra e define o que ela vê (decisão 87), e aprovar eventos fica separado (decisão 68).',
        paraDecidir: 'Nada: a decisão 21 já fechou este ponto. Ele fica na lista porque tira uma sugestão do PDF.',
        decidido: {
          numero: 21,
          resposta:
            'O coordenador não vê o ICA, nem a própria ficha; o ICA é só para gestores. No Semáforo, a decisão 21 foi revista (d3 p4 e p17): o coordenador e o formador entram com login nas Telas 7.0 a 7.3.',
        },
      },
      {
        titulo: 'ICA: quem vê os dados; Pesos e Comparativo só para a SPE',
        origem: 'Documento do ICA de 07/12/2026, no lugar do pedido do dono de 03/12',
        oQueDiz:
          'A SPE e as Lideranças do NFP veem os dados do ICA, e cada gestor vê a carga só dos coordenadores dele. A decisão de 03/12, que tirava a Líder do NFP do ICA, fica substituída.',
        prototipo:
          'A trava não muda e é decidida pelo servidor: o ICA abre para a SPE, as 5 gerentes da Superintendência, a Diretoria e os superusuários; as Configurações do ICA e o Comparativo, só para a SPE e os superusuários. A demonstração não faz o recorte da Gerente Pedagógica, que depende da marca de cargo (decisão 87).',
        paraDecidir: 'A Líder do NFP e a Diretoria continuam vendo o tempo de cada município?',
        decidido: {
          fonte: 'Segue o documento (ICA e MOBILIZA, 07/12)',
          resposta: 'Sim, pela ficha do ICA; a tela do MOBILIZA é da SPE, da Gerente Operacional, das Gerentes Pedagógicas e dos superusuários.',
        },
      },
      {
        titulo: 'Configurações: quem edita os parâmetros do Semáforo',
        origem: 'Decisão do dono de 07/12/2026 (segue o documento) × decisões de 03/12 e 04/12; d3 p19 (10.8, Administração)',
        oQueDiz:
          'O d3 (p19, 10.8) dá a Administração (Tela 11), com os parâmetros, à SPE e à gestora operacional. O dono tinha deixado só a SPE (03/12 e 04/12) e em 07/12 mandou seguir o documento.',
        prototipo:
          'As Configurações do ICA, do Semáforo e do MOBILIZA são o último item do menu de cada ferramenta e abrem só para a SPE e os superusuários; quem digita o endereço sem poder vê "Sem acesso a esta tela". As do Semáforo são a antiga Administração (Tela 11), com as mesmas abas; as do ICA, os pesos e as faixas; as do MOBILIZA, só leitura. Na demonstração, a mudança vale até recarregar a página: gravar de verdade entra na versão real.',
        paraDecidir: 'Quem edita os parâmetros do Semáforo na versão real?',
        decidido: {
          fonte: 'Decidido pelo dono (07/12)',
          resposta: 'Na versão real, a SPE e a Gerente Operacional (d3 p19, 10.8). No protótipo, a trava continua: só a SPE e os superusuários.',
        },
      },
      {
        titulo: 'A Líder do NFP é avisada do remanejamento aplicado?',
        origem: 'PDF do ICA (seções 1 e 4) × decisão da reunião de 23/11',
        oQueDiz:
          'O PDF diz que a Líder do NFP aprova os remanejamentos. Na reunião, a Líder ficou só com papel consultivo, sem aprovação.',
        prototipo:
          'Segue a decisão 20, revista em 07/12 (documento do ICA; em "Já decidido", abaixo): a gestora pedagógica propõe; a SPE e a Gerente Operacional aprovam e aplicam; a Líder do NFP só consulta, e a Diretoria também (04/12). No simulador, o botão é "Aprovar (SPE ou Gerente Operacional)", e quem tem acesso aparece como "Você (demonstração)". Ao aplicar, quem aplica escolhe a data em que o remanejamento passa a valer (decisão 71). Nos remanejamentos simulados dos semestres anteriores, quem aprovou ainda aparece como "Líder do NFP", como no PDF.',
        paraDecidir:
          'Quem aprova já está decidido. Falta só: a Líder do NFP é avisada de cada remanejamento aplicado? A resposta vale também para a Diretoria (04/12).',
      },
      {
        titulo: 'ICA: a Gerente Pedagógica vê as médias da equipe?',
        origem: 'Documento do ICA de 07/12/2026',
        oQueDiz:
          'Cada Gerente Pedagógica vê só os coordenadores dela e, na tela Por gerência, sem o ICA médio e o resumo. O documento não fala da média e da dispersão (o quanto o ICA varia de um coordenador para outro) que aparecem no Painel, no Histórico e no Simulador.',
        prototipo:
          'A demonstração não esconde nada: quem abre o ICA vê a média e a dispersão nas três telas. O recorte da Gerente Pedagógica depende da marca de cargo (decisão 87) e entra na versão real.',
        paraDecidir:
          'Na versão real, a média e a dispersão somem para a Gerente Pedagógica nessas três telas, continuam sendo as da equipe toda ou são calculadas só com os coordenadores dela?',
      },
      {
        titulo: 'Quem vê o registro do momento reservado com a Secretaria',
        origem: 'Sugestão do d3 (p4, "Confidencialidade"; p5, matriz de permissões)',
        oQueDiz:
          'O registro é confidencial: a gestora de referência e a SPE veem; a sugestão é que a Líder do NFP também veja. Na matriz (p5), a coluna única "SPE / Oper." vê. O coordenador do município nunca vê.',
        prototipo:
          'A queixa do momento reservado entra na Tela 9 (Registrar), na aba "Momento reservado · confidencial", registrada à parte da ata. Ela conta nas ocorrências do município sem o texto. Na Ficha do município, a ocorrência aparece com a origem "Momento reservado" e "confidencial", com o cadeado, na descrição; no "Ver como", a aba e a ocorrência só aparecem para a gestora de referência do município, o perfil "SPE e gestora operacional" e o perfil "Líder do NFP e Diretoria" (d3 p5; decisão de 04/12). A ata e o alerta dizem que só leem a gestora de referência, a SPE, a Gerente Operacional, a Líder do NFP e a Diretoria.',
        paraDecidir: 'A Líder do NFP vê o momento reservado?',
        decidido: {
          fonte: 'Segue o documento (d3 p4 e p5) e decisão de 04/12',
          resposta:
            'Leem a gestora de referência do município, a SPE e a Gerente Operacional (coluna única "SPE / Oper.", d3 p5), a Líder do NFP e a Diretoria (04/12). Nunca o coordenador. As outras gestoras não leem.',
        },
      },
      {
        titulo: 'Painel do coordenador no Semáforo',
        origem: 'Sugestão do PDF do Semáforo (seção 7)',
        oQueDiz:
          'O coordenador veria os relatórios mensais a preencher e o resultado agregado da pesquisa dos seus municípios, sem o momento reservado e sem saber quem respondeu.',
        prototipo:
          'O coordenador entra com login nas telas 7.0 a 7.3 (d3 p17 e p19; a decisão 21 foi revista no Semáforo e continua no ICA). Na demonstração, a antiga Tela 7 saiu (Interfaces v4) e virou as telas 7.0 a 7.3: a porta é o Painel do ciclo (7.1), e o relatório do ciclo é conferido e enviado na 7.3. Em "Resultados dos meus municípios" (sem desenho no PDF) ficam o resultado juntado da pesquisa dos municípios dele e as devolutivas recebidas (D21). O resultado só aparece com 3 respostas ou mais: o mínimo é decisão do dono de 02/12, que o d3 não tem.',
        paraDecidir: 'O que mais entra na tela do coordenador? Por exemplo, o resultado agregado da pesquisa dos municípios dele, sem o momento reservado e sem saber quem respondeu.',
        decidido: {
          numero: 80,
          resposta:
            'Em "Resultados dos meus municípios", o coordenador vê o resultado juntado da pesquisa dos seus municípios, sem o momento reservado e sem saber quem respondeu (d3 p4, sugestão, e p19).',
        },
      },
    ],
  },
  {
    id: 'tema-conta',
    titulo: 'A conta do ICA',
    pontos: [
      {
        titulo: 'Coordenador que vai dirigindo até o município',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz: 'A conta atual não considera se o coordenador vai dirigindo.',
        prototipo:
          'O tempo de deslocamento é do município (ida e volta a partir de Fortaleza, de avião ou de carro) e vale igual para qualquer coordenador. Petrolina-PE e Milagres-CE já estão como carro. Dirigir não soma nada a mais.',
        paraDecidir: 'Dirigir deve pesar mais? Por exemplo, as horas ao volante contarem em dobro, ou um campo próprio.',
      },
      {
        titulo: 'Frente é município × coleção ou município × coleção × segmento?',
        origem: 'Diferença entre o PDF do ICA (seção 2) e a ata de 23/11',
        oQueDiz:
          'O PDF conta 1 frente para cada município com cada coleção. A tabela de pesos da ata fala em município × coleção × segmento.',
        prototipo:
          'Cada ano de cada coleção no município é uma frente: Novo Lendo com 1º e 2º ano, Tema com 1º e 2º ano e Infantil com 1, 2 e 3 dão 7 frentes. No ICA, a linha se chama "Frentes (cada ano de cada coleção)". Os anos de AMMA, Superativar e Primeiros Passos não foram ditos na reunião: o protótipo usa 1 ano por segmento, e na versão real os anos vêm do cadastro. No Histórico do protótipo, os semestres anteriores também foram refeitos com essa regra.',
        paraDecidir: 'Qual das duas vale?',
        decidido: {
          numero: 59,
          resposta:
            'Frente é cada ano (segmento) de cada coleção no município, como foi dito na reunião de 23/11, e não município × coleção, como no PDF.',
        },
      },
      {
        titulo: 'Quem está sem municípios entra na conta de "Capacidade disponível"?',
        origem: 'Diferença entre o PDF do ICA (seção 3) e a ata de 23/11',
        oQueDiz:
          'O PDF diz que quem não tem município ativo fica com ICA 0 e aparece como "sem municípios", fora da média da equipe. A ata conta 17 coordenadores: 3 em Sobrecarga, 2 em Atenção, 6 adequados e 6 com capacidade disponível.',
        prototipo:
          'Segue o PDF: quem está sem municípios fica fora das faixas de carga e tem um cartão próprio no Painel (nos dados simulados, 1 dos 17).',
        paraDecidir: 'Confirmar que quem está sem municípios fica fora das faixas de carga. Na equipe real, alguém está sem municípios hoje?',
        decidido: {
          numero: 70,
          resposta: 'Coordenador sem municípios fica à parte, fora das faixas e da média, como no protótipo.',
        },
      },
      {
        titulo: 'Alerta de Sobrecarga: só quem entra, ou também quem continua?',
        origem: 'PDF do ICA (seção 6) × fala da reunião de 23/11',
        oQueDiz:
          'O PDF manda avisar quando o coordenador entra em Sobrecarga (130 ou mais). Na reunião, o alerta foi lido como "coordenador em Sobrecarga".',
        prototipo:
          'O alerta "está em Sobrecarga" sai a cada recálculo enquanto o coordenador estiver na faixa (130 ou mais), para a SPE, a gestora pedagógica dele e a Líder do NFP, e a Diretoria (04/12). Quem está em Sobrecarga não recebe também o alerta "Fora da meta", que fica para quem está abaixo de 70 e vai só para a SPE. Com 130 exato, o coordenador está dentro da meta, mas na faixa de Sobrecarga: recebe o alerta de Sobrecarga.',
        paraDecidir: 'Quem continua em Sobrecarga recebe o aviso de novo a cada recálculo? A gestora pedagógica e a Líder do NFP também recebem?',
        decidido: {
          numero: 69,
          resposta:
            'O alerta de Sobrecarga sai a cada recálculo enquanto o coordenador continuar na faixa, para a SPE, a gestora pedagógica dele e a Líder do NFP, e a Diretoria (04/12).',
        },
      },
      {
        titulo: 'Publicação em até 5 dias úteis, depois da conferência da SPE',
        origem: 'Sugestão do PDF do ICA (seção 4)',
        oQueDiz:
          'Quando muda um projeto, uma coleção ou um status, o ICA é refeito na hora e publicado depois que a SPE confere, em até 5 dias úteis.',
        prototipo:
          'Não há etapa de publicação: a conta é refeita na hora, a cada mudança na tela. A tela Histórico diz que, na versão real, a SPE confere o cálculo e o ICA é publicado em até 5 dias úteis depois da conferência.',
        paraDecidir: 'Manter a conferência da SPE antes de publicar? E o prazo de 5 dias úteis?',
        decidido: {
          numero: 72,
          resposta: 'A SPE confere o cálculo, e o ICA é publicado em até 5 dias úteis depois da conferência.',
        },
      },
      {
        titulo: 'Município inativo: ⚠️ ao lado do nome',
        origem: 'Pedido do dono de 03/12/2026 (itens 7 e 8)',
        oQueDiz:
          'O município inativo continua na carteira do coordenador, mas sem peso. Onde ele aparece, um ⚠️ ao lado do nome, com "Município Inativo" ao passar o mouse. Um lugar só para informar, que alimenta todas as ferramentas.',
        prototipo:
          'A marca vem do cadastro real: a caixa "Município ativo" em Cadastros > Municípios. Ela alimenta o ICA (o inativo fica na carteira e não pesa) e o MOBILIZA (fica fora da soma). O ⚠️ aparece ao lado do nome na Ficha do coordenador, no Simulador, no Histórico, nos Tempos por município e na Soma por coordenador; com o teclado, o aviso aparece ao chegar no ⚠️. O Painel, os Alertas e a visão Por gerência não mostram nome de município inativo. Para mostrar na reunião, é preciso mudar o cadastro de produção, que todos estão usando: só com o OK do dono na hora. Combinar antes qual município (um que esteja numa carteira, sem evento nem pedido no dia e com o Código IBGE preenchido, que o formulário exige, e com o nome e a UF iguais aos da Ficha (o ⚠️ casa pelo nome e pela UF)). Na reunião, desmarcar "Município ativo" dele em Cadastros > Municípios e abrir a Ficha do coordenador. Enquanto estiver desmarcado, ele some das listas de escolha do sistema (ex.: Nova Solicitação): marcar de novo logo depois e conferir que voltou. Os 4 municípios com ações suspensas no relatório (Itagi, Itaparica, Tamandaré e Capivari) só ficam sem peso se estiverem inativos no cadastro. Com o cadastro de produção de 03/12 (nenhum inativo), eles pesam, e o Painel mostra 3 em Sobrecarga, 4 em Atenção, 3 em Adequada, 6 em Capacidade disponível e 1 sem municípios, e não a conta da ata.',
        paraDecidir: 'Nada a decidir: pedido do dono em 03/12.',
        decidido: {
          fonte: 'Decidido pelo dono (03/12)',
          resposta:
            'O Semáforo recebe o ⚠️ com as telas novas dele; o DFF e a Tríade, quando existirem dentro do sistema. Até lá, os indicadores da Líder e a lista de municípios do Semáforo seguem as "Ações suspensas" do relatório e podem não bater com o Painel do ICA; passam a seguir o cadastro no mesmo PR do ⚠️ do Semáforo.',
        },
      },
    ],
  },
  {
    id: 'tema-pessoas',
    titulo: 'Pessoas e carteiras',
    pontos: [
      {
        titulo: 'Quem é a gestora de referência de cada município, e o acesso compartilhado',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz:
          'Cada município terá uma gestora de referência, responsável pelo relacionamento. Duas gestoras (Tema e Novo Lendo) dividiriam o acesso a parte dos municípios.',
        prototipo:
          'Cada município tem uma gestora de referência só (nomes fictícios). Desde 04/12, as outras gestoras abrem a Ficha e a rede inteira para acompanhar, com o aviso "Você acompanha este município", sem o momento reservado e sem registrar.',
        paraDecidir: 'Um município pode ter duas gestoras? Ou uma responde e a outra só consulta?',
        decidido: {
          numero: 61,
          resposta:
            'Cada município tem 1 gestora de referência (d3 p5; dono 04/12). As outras gestoras veem os dados de todos os municípios. Momento reservado, tarefas, alertas, escuta, envio da pesquisa e tratar ocorrência ficam só com a de referência. A Gerente Operacional monta a lista, e a SPE aprova (61). Coordenador não é referência (63).',
        },
      },
      {
        titulo: 'Gestora compartilhada: o que ela faz no município?',
        origem: 'Leitura do protótipo: decisões 61 e 62 (a pergunta do acesso compartilhado foi respondida em parte)',
        oQueDiz:
          'No município com gestora principal e compartilhada, só a principal lê o momento reservado (decisão 62). Nenhuma decisão dizia o que a compartilhada faz: as tarefas, a reunião de escuta, o link da pesquisa e o painel. O d3 (p5) prevê 1 gestora de referência por município.',
        prototipo:
          'Cada município tem uma gestora de referência só (nomes fictícios). A gestora de referência faz tudo no município; as outras abrem a Ficha para acompanhar, sem o momento reservado e sem registrar.',
        paraDecidir:
          'A gestora compartilhada recebe as tarefas e os alertas do município, faz a reunião de escuta, manda o link da pesquisa e vê o município no painel dela? Ou só consulta?',
        decidido: {
          fonte: 'Decidido pelo dono (04/12)',
          resposta:
            'Não há gestora compartilhada (substitui a decisão 62): a gestora de referência, a que faz o contato com o município, recebe as tarefas e os alertas, faz a reunião de escuta, manda o link da pesquisa e trata as ocorrências. As outras gestoras veem os dados do município para acompanhar e, se for o caso, propor ajuda à de referência; propor ajuda fica fora do sistema.',
        },
      },
      {
        titulo: 'Quem grava na carteira o remanejamento aplicado?',
        origem: 'Leitura do protótipo: decisões 20 e 58',
        oQueDiz:
          'A Gerente Operacional mantém a carteira; na ausência dela, a SPE registra (decisão 58). No remanejamento do ICA, a SPE aplica (decisão 20), e o remanejamento aplicado volta para a carteira no Aprender Sistema.',
        prototipo:
          'No Simulador, quem aplica o remanejamento escolhe a data em que ele passa a valer (decisão 71). No protótipo, a carteira muda na hora; na versão real, muda nessa data.',
        paraDecidir:
          'Ao aplicar, a SPE já grava a mudança na carteira (decisão 20), ou a Gerente Operacional, que mantém a carteira, é quem grava (decisão 58)?',
        decidido: {
          fonte: 'Segue o documento (ICA, 07/12)',
          resposta: 'A SPE e a Gerente Operacional aprovam e aplicam: quem aplica grava a mudança na carteira.',
        },
      },
      {
        titulo: 'A gestora com 29 municípios fica sozinha?',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz: 'Uma gestora ficaria com 29 municípios; falou-se em ter um coordenador de referência para apoiar.',
        prototipo: 'Não existe o papel de coordenador de referência; cada município tem uma gestora só.',
        paraDecidir: 'Criar o papel de apoio ou dividir a carteira?',
        decidido: {
          numero: 66,
          resposta: 'A gestora da gerência AMMA fica com os 29 municípios sozinha; não há coordenador de referência (decisão 63).',
        },
      },
    ],
  },
  {
    // Especificação de fidelidade de 02/12/2026 (liberacao/relatorios/integra_semaforo_fidelidade_especificacao_2026-12-02.md).
    id: 'tema-semaforo-desenho',
    titulo: 'Semáforo: o desenho V3 (documentos de 02/12)',
    pontos: [
      {
        titulo: 'O Semáforo segue o desenho V3',
        origem: 'Documentos do Semáforo: o PDF de telas (Interfaces, 02/12; v4 de 03/12) e o Desenho da Plataforma (d3, 03/12)',
        oQueDiz:
          'O PDF de telas desenha cada tela com a mesma moldura: a barra verde com o menu de cada perfil e o selo dele, as zonas numeradas, as pílulas de cor e as palavras com link de atalho. O d3 completa as funções que o PDF de telas não desenha.',
        prototipo:
          'O índice do Semáforo é o Mapa da plataforma. Cada perfil entra pela sua porta, com o menu do desenho; na demonstração, o "Ver como" troca o perfil. As cores são as do PDF só no Semáforo; o ICA continua com o desenho do DFF. As telas que já existiam ganharam o cabeçalho da página do PDF (título, linha de cima e pergunta) e continuam com o conteúdo de antes, até cada uma ser refeita; as que ainda não chegaram mostram a barra e em que marco entram.',
        paraDecidir: 'Nada a decidir: o dono mandou seguir o desenho em 02/12. Conferir na prévia o menu e a porta de cada perfil.',
        decidido: {
          fonte: 'Decidido pelo dono (02/12)',
          resposta: 'O Semáforo segue o desenho. Conferir na prévia o menu e a porta de cada perfil.',
        },
      },
      {
        titulo: 'Setas de tendência: ▲ melhorou e ▼ piorou',
        origem: 'O d3 (p17, 10.1, padrão visual) e o PDF de telas (p. 1 e p. 2) desenham ▲ piorou e ▼ melhorou',
        oQueDiz: 'Na legenda do PDF de telas (p. 1 e p. 2) e no padrão visual do d3 (p17), a seta para cima marca o município que piorou, e a seta para baixo, o que melhorou.',
        prototipo:
          '▲ melhorou em verde e ▼ piorou em vermelho, em todas as telas do Semáforo: no Comitê, na Ficha, no Painel da gestora, nos Indicadores e no retorno do registro.',
        paraDecidir: 'Decidido pelo dono em 03/12, por cima do PDF.',
        decidido: { fonte: 'Decidido pelo dono (03/12)', resposta: '▲ melhorou e ▼ piorou, por cima do PDF.' },
      },
      {
        titulo: 'Tela 11: dias corridos ou úteis nos prazos do vermelho e da pesquisa',
        origem: 'O desenho da Tela 11 (PDF de telas) mostra o ritmo do plano de 02/12; o d3 (p7, p14 e p21) diz como contar',
        oQueDiz:
          'O desenho da Tela 11 mostra 4 ciclos de 75 dias por ano, a janela de 3 meses das ocorrências ("Ocorrências no trimestre") e os prazos do vermelho em dias corridos ("48 h · 5 · 15 · 30"). O d3 conta "dias úteis" com feriados, "48 h" em horas corridas e "dias" em dias corridos (p14, regra 1), e a resposta à pesquisa em 10 dias após o envio (p7 e p21).',
        prototipo:
          'A tela mostra o que a conta usa: 4 ciclos de 75 dias por ano, numa tabela de calendário (o exemplo de 2026 é o da D30: 09/03, 23/05, 06/08 e 20/10; a data fora de ciclo, de janeiro ao começo de março, entra no Ciclo 1), as ocorrências dos 3 meses até o fim do ciclo ("Ocorrências no trimestre"), o contato do vermelho em 48 h corridas e a reunião (5), o plano (15) e a devolutiva (30) em dias corridos, cada um dos 4 prazos do vermelho num campo com a sua unidade (D13), e a resposta à pesquisa em 10 dias corridos depois do envio. O envio é registrado por município pela gestora de referência, e a tarefa "Enviar a pesquisa do ciclo" vence no início do ciclo (d3 p14). Ciclos por ano, duração do ciclo e janela ficam sem edição (o calendário é uma tabela; a janela é a do I4). Pendência: o d3 (p19) põe a janela das ocorrências na tabela de parâmetros, editável; na demonstração, ela fica fixa. Pendência: o mesmo número ainda vale para encaminhar a ocorrência e para a meta do tempo médio até a resposta, que a decisão de 02/12 separa.',
        paraDecidir: 'Os prazos do vermelho e o da pesquisa contam em dias corridos ou úteis?',
        decidido: {
          fonte: 'Segue o documento (d3 p7, p14, p15, p16 e p21)',
          resposta:
            'Os prazos contam como no d3: o contato do vermelho em 48 h corridas; a reunião (5), o plano (15) e a devolutiva (30) em dias corridos; a resposta à pesquisa em 10 dias corridos depois do envio. O link sai na abertura do ciclo ("Abre o ciclo e gera os links", p15), e o envio fica registrado por município.',
        },
      },
      {
        titulo: 'Tela 11: feriados e mensagens editáveis já na demonstração?',
        origem: 'Plano de 02/12 (P2); o PDF de telas desenha só a aba de parâmetros; o d3 (p19, 10.8) põe feriados e mensagens na Administração',
        oQueDiz:
          'O plano põe os feriados e os modelos de mensagem entre os parâmetros da Tela 11. O d3 (p19, 10.8) dá à Administração a tabela de parâmetros (com os feriados), os modelos de mensagem e a consulta à auditoria; a p20 pede a trilha de toda alteração e a exportação das tabelas em planilha.',
        prototipo:
          'As abas de cadastro, mensagens, feriados e auditoria não têm desenho no PDF: dizem isso no topo, foram montadas com as peças do desenho e são só consulta. A auditoria junta as alterações dos parâmetros, as cores publicadas e os registros da sessão, com quem registrou, e filtra por tipo; as 2 linhas de exemplo do desenho ("prazo da pesquisa 7 → 10" e "feriado estadual incluído") aparecem lá marcadas como exemplo. As 4 abas exportam em PDF e planilha; o PDF leva a tabela inteira, sem a paginação da tela. O cadastro filtra por gestora de referência e UF. Os dias úteis descontam os feriados nacionais e do Ceará; os estaduais das outras UFs ficam pendentes.',
        paraDecidir:
          'Feriados e modelos de mensagem: editáveis já na demonstração (incluir ou tirar um feriado, mudar o texto de uma mensagem) ou só consulta até a versão real?',
        decidido: {
          fonte: 'Segue o documento (d3 p19, 10.8)',
          resposta:
            'Feriados e modelos de mensagem são da Administração (Tela 11), que a SPE edita. Pendência: na demonstração, as duas abas ainda são só consulta; editar entra na versão real.',
        },
      },
      {
        titulo: 'Tela 11: parâmetro novo muda a cor em vigor na hora?',
        origem: 'Interfaces v4 (p. 15, zona 5: os valores novos "valem a partir do Ciclo X") e d3 p13 (a cor em vigor só muda sozinha no vermelho provisório)',
        oQueDiz:
          'A tela da administração ajusta limites e prazos, e o sistema passa a calcular com o valor novo no ciclo escolhido, sem afetar o histórico. No d3 (p13), a cor em vigor só muda sem o Comitê quando uma coleta registrada deixa a sugerida vermelha (vermelho provisório). Nenhum dos dois diz o que acontece com a cor em vigor quando muda o parâmetro.',
        prototipo:
          'Um valor salvo vale do ciclo aberto em diante: as ocorrências e as atas dos ciclos já publicados seguem julgadas pelos valores de antes, e o prazo novo da pesquisa vale também para as respostas que já estavam no ciclo aberto. Salvar muda a cor sugerida na hora, mas não a cor em vigor: quem decide é o Comitê.',
        paraDecidir:
          'Um parâmetro novo que acende o vermelho num município muda a cor em vigor na hora, como faz um dado novo, ou espera o Comitê, como a tela faz hoje? Recomendação: espera o Comitê (no d3 p13, o vermelho provisório nasce de uma coleta registrada, e não de um parâmetro).',
      },
      {
        titulo: 'Tela 11: os prazos das ações e do 1º contato com a SME',
        origem: 'Desenho V3, i4 p. 15 (zona 3, Prazos; item E-3 da especificação de fidelidade); desenho de 07/12 (p. 8 e p. 12)',
        oQueDiz:
          'A zona 3 do desenho tem 8 linhas: além das 6 da tela, "Ações do Plano de Ação: \'atenção\'", 5 dias úteis antes do prazo, e "1º contato com a SME", 5 dias úteis depois de o coordenador ser informado pelos gestores de relacionamento e comercial. No desenho de 07/12, o aviso ao coordenador sai do registro das boas-vindas na Tela 8, e há mais dois prazos: os materiais até 21 dias úteis depois da ordem de fornecimento e as boas-vindas até 7 dias úteis depois da entrega.',
        prototipo:
          'A zona 3 tem as 8 linhas do desenho, com as duas linhas novas, sem selo: a ação fica em "atenção" 5 dias úteis antes do prazo, e o 1º contato com a SME vence 5 dias úteis depois de o coordenador ser informado. O prazo do 1º contato salvo ali vale nas Telas 7.0, 8, nas Tarefas e no aviso do sino; o de "atenção" ainda não muda o que as telas mostram. Os prazos de 21 e 7 dias úteis aparecem na Tela 8; a Tela 11 ainda não tem linha para eles.',
        paraDecidir:
          'As linhas "Ações do Plano de Ação: \'atenção\'" e "1º contato com a SME" entram na zona 3 já na demonstração, mesmo sem efeito visível?',
        decidido: {
          fonte: 'Segue o documento (Interfaces v4 p. 15; d3 p2)',
          resposta:
            'A zona 3 tem as 8 linhas do desenho, com "Ações do Plano de Ação: \'atenção\'" e "1º contato com a SME". Todo item marcado sugestão vira parâmetro (d3 p2).',
        },
      },
      {
        titulo: 'Tela 11: as chaves das sugestões',
        origem: 'Plano de 02/12 (P2) e d3 p2 (todo item SUGESTÃO é parâmetro configurável); o desenho da Tela 11 (Interfaces v4 p. 15) não as desenha',
        oQueDiz:
          'O plano põe na Tela 11, como chaves, os comportamentos marcados SUGESTÃO: o NPS como média, o "respondeu" com 1 articulador ou mais e as tarefas na hora no vermelho. O d3 (p2) manda que todo item SUGESTÃO seja parâmetro configurável, e não regra fixa no código.',
        prototipo: 'As 3 chaves ficam fixas no código: o desenho da Tela 11 não as desenha, e nenhum corte sai sem o seu OK.',
        paraDecidir: 'Onde ficam as 3 chaves na Tela 11 (NPS como média, respondeu com 1 articulador, tarefas na hora no vermelho)?',
      },
      {
        titulo: 'Escopo da gestora de referência na Tela 5 e em Municípios',
        origem: 'Desenho da Tela 5 (PDF de telas, p. 6) e tabela de perfis do d3 (p4)',
        oQueDiz:
          'O desenho da Tela 5 diz "Líder do NFP e gestoras (consulta)". O d3 (p4) dá a cada perfil um escopo: a gestora de referência vê "Sua carteira (cerca de 15 municípios)"; a gestora pedagógica consulta todos os municípios; a SPE e a Líder do NFP, todos.',
        prototipo:
          'Desde 04/12, na Tela 5 e em Municípios, a gestora de referência vê a rede inteira, com o filtro "Gestora de referência" e a coluna "Gestora", como a SPE, a Líder do NFP e a gestora pedagógica. O painel dela, a lista de Tarefas e o sino ficam só com a carteira dela.',
        paraDecidir: 'Confirmar: a gestora de referência consulta só a carteira dela, como diz o d3 (p4), ou a rede inteira?',
        decidido: {
          fonte: 'Decidido pelo dono (04/12)',
          resposta: 'A gestora de referência consulta a rede inteira; ações, tarefas e alertas só na carteira dela.',
        },
      },
      {
        titulo: 'Encontro de balanço anual: quem registra e onde',
        origem: 'Desenho V3 p.4 e p.16 (d3); Interfaces v4 p.6',
        oQueDiz:
          'O d3 diz que a Líder do NFP conduz, com a gestora de referência, o encontro de balanço anual (p4) e que um job anual gera a tarefa do encontro (p16). A Tela 5 (Interfaces v4 p. 6) mostra quantos encontros do ano já aconteceram e quais faltam, só para ler. Nenhuma tela desenha o registro do encontro.',
        prototipo:
          'A zona 4 da Tela 5 mostra uma lista simulada, só leitura: o dia do encontro (realizado ou agendado) ou "agendar". No protótipo, ninguém registra o encontro.',
        paraDecidir: 'Decidir quem registra (a gestora de referência ou a Líder do NFP) e em que tela.',
      },
      {
        titulo: 'Texto dos 6 itens da pesquisa',
        origem: 'V3 p. 11 dá só os itens 2 e 3; d3 p7 dá os assuntos',
        oQueDiz:
          'O PDF de telas (V3 p. 11) escreve só o texto dos itens 2 e 3 ("As formações têm qualidade e são pertinentes à rede." e "O coordenador está presente, disponível e se comunica bem."). O d3 (p7) dá o assunto dos outros: cumprimento do cronograma acordado, apoio nas avaliações internas, uso das coleções e materiais em sala e percepção de avanço nas aprendizagens.',
        prototipo:
          'Os itens 1, 4, 5 e 6 foram escritos no mesmo jeito de frase: "O cronograma acordado é cumprido.", "A parceria apoia a rede nas avaliações internas.", "Os professores usam as coleções e os materiais em sala." e "Percebemos avanço nas aprendizagens.". O item 4 fala da parceria, como a nota de recomendação (S8).',
        paraDecidir: 'Aprovar as frases dos itens 1, 4, 5 e 6?',
      },
      {
        titulo: 'Tela 8: registro de ocorrência',
        origem: 'Desenho V3 (p. 9) e d3 (p5, p6, p8, p10 e p19); plano de 02/12, perguntas 16 e 17; desenho de 07/12 (p. 12)',
        oQueDiz:
          'Registrar o contato do município em menos de um minuto: de onde veio (município, data, canal e origem), o tipo em dois cartões grandes (leve ou reclamação, com o efeito na cor), a descrição, o responsável (a gestora de referência, preenchido sozinho) e o status: aberta, encaminhada, respondida e encerrada. A gestora pode rever o tipo, e o original fica guardado. O desenho de 07/12 chama o perfil de "Relacionamento e Comercial", troca a origem "Distribuidor" por "Comercial" e acrescenta o "Início dos 32 passos" (cartão próprio, mais abaixo).',
        prototipo:
          'A tela segue o desenho. O canal tem Telefone, WhatsApp, E-mail e Presencial: o PDF só mostra "Telefone". O tipo começa sem escolha, para ninguém registrar uma reclamação como leve sem querer. A tela não pede a hora. A aberta e a encaminhada ficam registradas no dia e na hora em que foram salvas (d3 p8: ao salvar, começam as 48 h), e a Ficha mostra o dia do contato. A respondida ou encerrada já no registro fica no dia do contato, com a hora de agora, e a data da resposta leva a mesma hora: assim o tempo de resposta conta do contato e nunca sai negativo. Pendência: o d3 (p8) conta as 48 h do registro (ao salvar), em horas corridas; a ocorrência registrada já respondida ainda conta do dia do contato. O encaminhamento guarda quando aconteceu ("tratada em 48 h" é a encaminhada, pergunta 12). A revisão do tipo e o status (encaminhar, marcar respondida, encerrar) ficam na Ficha do município, na linha da ocorrência, só para a gestora de referência; o tipo só é revisto na ocorrência do ciclo atual, porque o ciclo publicado não muda (d3 p16). Na Ficha, só a gestora de referência do município trata as ocorrências dele (decisão de 04/12). Rever uma reclamação para leve recalcula a cor sugerida, mas não tira o vermelho; a SPE é avisada e o Comitê decide. O Relacionamento não vê a cor do município no retorno do registro (d3 p5). "Minhas ocorrências" já está montada (sem desenho no PDF) e mostra o que cada perfil registrou; as dos dados simulados são do Relacionamento: as antigas respondidas (uma já encerrada) e as duas mais novas sem resposta, uma encaminhada e uma aberta, como no desenho. A encaminhada é de Petrolina-PE, fora das histórias e da pauta do Comitê; a aberta é a de Candeias-BA, a "ocorrência a tratar" do painel da gestora. Os dois estão no amarelo publicado. A leve deixa o indicador de ocorrências em amarelo, e a cor continua amarela, pela janela de 3 meses (d3 p11); a Tela 4 conta as duas como sem resposta. A zona 5 mostra as 3 últimas que a pessoa registrou, na ordem da data do contato: a respondida de um contato antigo, que acabou de ser registrada, também aparece. A tabela de "Minhas ocorrências" vai da data do contato mais nova para a mais antiga. A 1024 px, os 4 campos da zona 1 ficam em 2 linhas (2 + 2): numa linha só, a lista "Origem" cortaria "Relacionamento". O "Registrar ocorrência" do painel da gestora (N21) abre a Tela 8 com o perfil dela: a lista só tem os municípios da carteira da gestora escolhida no painel, e a zona 5 só mostra o que ela registrou; sem gestora escolhida, a da gestora padrão da demonstração. Quem abre a Tela 8 pelo endereço entra como Relacionamento. Pendência: o d3 (p19, 10.7) pede rascunho automático e resumo antes de enviar em todo formulário; a Tela 8 ainda não tem os dois.',
        paraDecidir:
          'Qual é a lista de canais (o d3 p6 só tem o campo "canal")? Quando a gestora registra pela Tela 8, qual é a origem? O d3 (p10) só prevê Relacionamento, distribuidor (no desenho de 07/12, "Comercial"), escuta e momento reservado; na demonstração, a origem começa vazia para ela.',
      },
      {
        titulo: 'Sino de alertas na barra',
        origem: 'O d3 (p3 e p20) cita; o desenho de 07/12 mostra o sino na barra (p. 8 e p. 12)',
        oQueDiz:
          'Os avisos vão "no sino do sistema e por e-mail, sempre com link direto para o município ou a tarefa".',
        prototipo:
          'O sino fica na barra verde, antes do selo do perfil, com o número escrito ("Alertas, N novos"). Desde o motor2, mostra os avisos das duas últimas semanas que seriam enviados ao perfil do "Ver como" (a gestora de referência, só os da carteira dela; o coordenador, só os dele e dos municípios dele, o mesmo coordenador da Tela 7): as 10 situações do Desenho V3 (p. 20) e a "metade do ciclo" ao coordenador (D29), cada um com "Seria enviado para …, no sino e por e-mail" e o link para a Ficha do município; o e-mail leva o selo de sugestão do desenho. O coordenador não abre a Ficha (D5): o aviso de município novo leva à Tela 7.0 do município; os outros avisos dele levam ao Painel do ciclo e, quando ele já está lá, ficam como texto, sem link. A ação do plano vem pelo nome ("Feedback da 4ª formação", i4 p09). A lista mostra os 10 mais novos. Desde 04/12, os avisos contam em dia corrido (d3 p14, regra 1): o "um dia antes" do prazo é o dia anterior, e o prazo de 48 h que vence no domingo é avisado no sábado; o aviso da ação do plano sai na véspera, no vencimento (F-7) e, atrasada, no dia seguinte ao prazo, com a gestora pedagógica (d3 p20); a prévia do Indicador 3 abaixo de 90% sai uma vez por coordenador, com os municípios. O aviso de piora sai só quando o município passa a vermelho, para a gestora de referência, a gestora pedagógica, a SPE, a Líder do NFP e a Diretoria. Pendência: o lembrete da ocorrência "não tratada em 48 h" ainda conta até a resposta, e não até o encaminhamento (pergunta 12: tratada é a encaminhada). Nada é enviado.',
        paraDecidir: 'O sino entrou (plano de 02/12, D18). Conferir na prévia as leituras dos avisos acima.',
        decidido: {
          fonte: 'Segue o documento (d3 p14 e p20)',
          resposta:
            'Os avisos vão no sino e por e-mail, com link direto para o município ou a tarefa: as 10 situações da tabela de alertas do d3 (p20), mais a "metade do ciclo" ao coordenador (D29). "Dias" são corridos (p14, regra 1).',
        },
      },
      {
        titulo: 'Coordenador e Relacionamento com login no desenho',
        origem: 'O desenho V3 (Telas 7 e 8) e as decisões 21 e 22 dizem coisas diferentes',
        oQueDiz:
          'O desenho dá ao coordenador as próprias telas (7.0 a 7.3 no Interfaces v4; o selo de sugestão saiu) e ao Relacionamento a Tela 8, os dois com menu, como quem entra no sistema. O formador virou o 8º perfil (D19). A decisão 21 diz que o coordenador não entra na Integra, e a decisão 22, que o Relacionamento registra a ocorrência por link, sem conta.',
        prototipo:
          'Na demonstração, o "Ver como" mostra os dois perfis como no desenho, com o menu de cada um, sem o link para a Ficha e sem a cor do município (matriz do d3, p5). A decisão 22 caiu com o plano de 02/12 (pergunta 3): o Relacionamento registra a ocorrência com login, e a Tela 8 e a matriz de quem vê, abaixo, já dizem isso. A decisão 21 foi revista no Semáforo (d3 p4 e p17): a matriz de quem vê, abaixo, põe o coordenador e o formador nas telas 7.0 a 7.3; no ICA, a decisão 21 continua. O formador (D19) entra pelo "Registrar" (Tela 7.2), com o menu "Meu ciclo · Registrar", e no "Meu ciclo" vê só as formações e os acompanhamentos que conduz.',
        paraDecidir: 'As telas 7.0 a 7.3 substituem a decisão 21? Com elas, o coordenador e o formador entram com login.',
        decidido: {
          fonte: 'Segue o documento (d3 p4, p17) e D19 (03/12)',
          resposta: 'No Semáforo, o coordenador e o formador entram com login; no ICA, a decisão 21 continua.',
        },
      },
      {
        titulo: 'A Líder do NFP no Comitê',
        origem: 'O menu da Líder no d3 (p17) tem "Comitê"; a D4 do plano de 02/12 respondeu a antiga pergunta P11',
        oQueDiz:
          'No d3 (p17, 10.1), o menu da Líder do NFP é Semáforo, Comitê e Municípios. Na matriz do d3 (p5), a Líder e a gestora pedagógica só veem ("V") a cor sugerida e a publicada; quem confirma e publica é a coluna "SPE / Oper." ("E, P").',
        prototipo:
          'Na tela nova do Comitê, a Líder e a gestora pedagógica só leem: sem os rádios, a justificativa, "Confirmar cor", "Publicar Semáforo" e "Convocar Comitê extraordinário". Na matriz de quem vê, abaixo, as duas ficam com "Vê", e a Diretoria segue a Líder (04/12).',
        paraDecidir: 'Nada a decidir: o dono aprovou a D4 em 02/12 (a Líder do NFP e a gestora pedagógica veem o Comitê só para ler). Conferir na prévia.',
        decidido: {
          fonte: 'Segue o documento (d3 p5 e p17) e D4 (02/12)',
          resposta:
            'A Líder do NFP, a Diretoria (que segue a Líder, 04/12) e a gestora pedagógica veem o Comitê só para ler. Conferir na prévia.',
        },
      },
      {
        titulo: 'A Tela 1 com o ciclo ainda aberto',
        origem: 'Revisões do PR E (03/12): a data da demonstração cai antes do fim do ciclo',
        oQueDiz:
          'No d3 (p15 e p16), o Comitê confirma as cores do ciclo que fechou, com os dados congelados ("Em consolidação" vem antes de "Em Comitê"): com o ciclo aberto, não há "Confirmar cor". O desenho da Tela 1 tem 5 regras para a cor: vermelho imediato, vermelho por acúmulo, pior indicador, em recuperação e todos verdes.',
        prototipo:
          'Na demonstração, hoje é 07/12/2026 e o Ciclo 4 · 2026 vai até 02/01/2027 (o relatório do ciclo vence em 08/01). Fase: em consolidação; a trava vale só na prévia (S3). A demonstração abre com o ciclo levado ao dia 75, "em consolidação", e a SPE abre o Comitê com o "Conferi: abrir o Comitê". Fora da fase aberta, a cor sugerida segue as 5 regras do desenho, como num ciclo fechado: Mucambo-CE e Jequié-BA saem do vermelho para amarelo em recuperação, Sobral-CE volta ao verde (2 ciclos limpos), e os amarelos publicados sem alerta no ciclo ficam em recuperação. A trava (a 6ª regra, que o desenho não tem: "cor publicada mantida até o ciclo fechar", com a cor sugerida que só muda para pior) fica só na prévia, com o ciclo aberto, pela decisão S3 do dono (02/12: melhorar espera o ciclo fechar); nela, o cartão diz o indicador que definiu a cor no ciclo que a publicou, como em "Ciclo 3: sem resposta em 2 ciclos · cor mantida até o ciclo fechar". O verde com indicador fora da regra diz "Sem alerta · N sem dado" no cartão e "todos verdes com dado (N sem dado)" na regra, com o "pendente" contado à parte (d3 p10: o I3 até o relatório do ciclo e o I5 com a pesquisa enviada e no prazo), como "Sem alerta · 2 pendentes · 2 sem dado".',
        paraDecidir:
          'A Tela 1 julga o último ciclo fechado, ou a data da demonstração passa para depois de 08/01/2027, com o Ciclo 4 · 2026 de fato em Comitê?',
        decidido: {
          fonte: 'Segue o documento (d3 p12, p15 e p16)',
          resposta:
            'O Comitê ordinário julga o ciclo depois do "Em consolidação", com os dados congelados (p16), pelas 5 regras (p12). A data da demonstração é escolha nossa: ela abre com o ciclo em consolidação.',
        },
      },
      {
        titulo: 'O nome da cor na pílula da decisão',
        origem: 'Revisão de acessibilidade do PR E (03/12): no desenho, a cor de cada indicador aparece só pela cor da pílula (WCAG 1.4.1, nível A)',
        oQueDiz:
          'Na decisão do Comitê (Tela 1, zona 6), cada indicador traz o valor numa pílula da cor, como "4,33" ou "1 reclamação", sem o nome da cor. Quem não distingue o vermelho do verde não sabe a cor de cada indicador.',
        prototipo:
          'A pílula traz o valor e o nome da cor: "100,00% · verde", "1 reclamação · vermelho", "respondeu · verde". É a mesma saída da A1 da especificação de fidelidade, que escreve o nome ao lado do "●". É a única mudança no desenho da zona 6.',
        paraDecidir: 'Fica o nome da cor escrito na pílula, ou uma forma para cada cor (● ◆ ■)? As formas mudam o desenho e pedem o seu OK, como diz a A1.',
        decidido: {
          fonte: 'Segue o documento (d3 p17 e p20)',
          resposta: 'A cor vai sempre com o ícone e o nome ("● Verde"): a pílula traz o valor e o nome da cor, sem forma nova.',
        },
      },
      {
        titulo: 'Item ativo do menu',
        origem: 'O desenho reprova no contraste (WCAG AA)',
        oQueDiz: 'No desenho, o item ativo é texto branco numa pílula verde-clara: 2,95:1, abaixo do mínimo de 4,5:1.',
        prototipo:
          'O item ativo fica numa pílula verde bem clara com o texto verde-escuro em negrito, o mesmo par do selo do perfil (4,74:1). O botão principal fica num verde um pouco mais escuro que o do desenho, pelo mesmo motivo.',
        paraDecidir: 'Confirmar na prévia.',
        decidido: {
          fonte: 'Segue o documento (d3 p20, acessibilidade)',
          resposta: 'Contraste suficiente (WCAG AA, 4,5:1): o item ativo e o botão principal ficam num verde mais escuro que o do desenho.',
        },
      },
      {
        titulo: 'Ficha do município: avisar a cor que o ciclo em andamento já sugere?',
        origem: 'Leitura do protótipo: o d3 (p18, 10.3) e o desenho V3 (p. 3) mostram só a cor publicada',
        oQueDiz: 'A Ficha mostra a cor publicada pelo Comitê e os 5 indicadores do ciclo dessa cor.',
        prototipo:
          'Quando o ciclo em andamento já sugere outra cor (nos dados simulados, Maringá-PR está verde e o ciclo atual sugere amarelo), a Ficha não avisa; a cor sugerida aparece na tela do Comitê.',
        paraDecidir: 'A Ficha avisa quando o ciclo em andamento já sugere outra cor? Por exemplo, um selo "C4 · 2026 sugere amarelo: aguarda o Comitê".',
        decidido: {
          fonte: 'Segue o documento (d3 p16 e p18)',
          resposta:
            'A Ficha mostra a cor atual, a publicada (p18, 10.3); a cor sugerida aparece no Comitê, depois do "Em consolidação" (p16). A Ficha não avisa a cor sugerida.',
        },
      },
      {
        titulo: 'Ficha do município: a linha do tempo com 7 pontos, e não 8',
        origem: 'Desenho V3 (i4 p03, zona 2) e o calendário de 4 ciclos por ano (motor1)',
        oQueDiz: 'A linha do tempo das cores tem 8 pontos, de C1 · 2025 a C4 · 2026: dois anos.',
        prototipo:
          'Os dados simulados começam no Ciclo 2 · 2025, e a linha do tempo tem 7 pontos (C2 · 2025 a C4 · 2026). Acrescentar o Ciclo 1 · 2025 muda o sorteio de toda a história simulada (as cores, as ocorrências e as tarefas de todos os municípios), que as histórias da demonstração na reunião de 21/12 usam; por isso fica para depois.',
        paraDecidir: 'Acrescentar o C1 · 2025 depois de 21/12, para a linha do tempo ter os dois anos do desenho?',
        decidido: {
          fonte: 'Segue o documento (d3 p18, 10.3)',
          resposta:
            'Um marcador por ciclo publicado, com a decisão do Comitê. Pendência: o C1 · 2025 entra depois da demonstração na reunião de 21/12, para a linha do tempo ter os dois anos do desenho.',
        },
      },
      {
        titulo: 'Ficha do município: a zona 5 com a reunião de escuta trimestral',
        origem: 'Desenho V3: a Ficha (i4 p03, T2-10) e as tarefas por cor (d3 p14) diferem',
        oQueDiz:
          'A zona 5 da Ficha, "Resposta ao vermelho", tem 6 linhas (contato 48 h, reunião 5 dias, plano 15 dias, devolutiva 30 dias, acompanhamento quinzenal e visita técnica) e o "Abrir plano de ação". O d3 p14, mais novo, põe também a reunião de escuta trimestral no vermelho.',
        prototipo:
          'A zona 5 segue o d3 p14 e ganha a 7ª linha, "Reunião de escuta trimestral · a cada 3 meses", que o desenho da Ficha não mostra (Horizonte-CE, nos dados simulados).',
        paraDecidir: 'A Ficha mostra a reunião de escuta trimestral na zona 5, como está, ou só na tela Tarefas, como no desenho da Ficha?',
        decidido: {
          fonte: 'Segue o documento (d3 p14)',
          resposta: 'A reunião de escuta trimestral é tarefa do vermelho no d3 (p14), mais novo que o desenho da Ficha: a zona 5 mostra a 7ª linha.',
        },
      },
      {
        titulo: 'Tela 6: observações e relatórios do ciclo da gestora pedagógica',
        origem: 'Desenho V3 (p. 7), d3 (p7, p8 e p14) e especificação de fidelidade de 02/12 (T6-01 a T6-07 e D11)',
        oQueDiz:
          'A gestora pedagógica observa uma formação por coordenador por semestre, com prioridade para amarelo e vermelho, e registra a observação com roteiro, pontos fortes, aspectos a melhorar e devolutiva, que vai para o PDI na Plataforma DFF. Ela acompanha os relatórios do ciclo dos coordenadores (quem enviou, quem está atrasado e a prévia do Indicador 3) e é a única que reabre um relatório enviado (i4 p07).',
        prototipo:
          'Os coordenadores dela são os de uma gerência (na demonstração, a primeira com município em vermelho). Quem tem município em amarelo ou vermelho precisa de uma observação no ciclo atual e vem primeiro; os outros entram pela amostra do semestre. Na amostra, é uma observação por coordenador por semestre (d3 p7); a tarefa do amarelo é do município (d3 p14). Por isso a Z1 conta os municípios em amarelo das linhas que faltam observar (7 na demonstração; o número cai a cada observação concluída) e a Z2 mostra uma linha por coordenador, com o pior município; os outros ficam na lista "Município" do registro. Na amostra do semestre, a observação vale em qualquer formação do coordenador: a linha mostra o primeiro município dele (por nome), e a gestora escolhe no registro em qual observou. Os itens do roteiro não estão no PDF: são sugestão, e a tela diz isso. O "N de M" segue a mesma regra da lista: quem tem observação de agosto, mas está em alerta, só conta depois da observação do ciclo; quem não tem município fica fora da conta. O prazo da linha em alerta é o fim do ciclo (d3 p14, "No ciclo (75 dias)"); com o calendário de 75 dias, o Ciclo 4 · 2026 termina em 02/01/2027, e a tela mostra "até 02/01" (o desenho mostra "até 31/12"); a tarefa "observação de formação" do amarelo vence no ciclo, 75 dias depois da publicação (20/01, d3 p14), e a Tela 3 e a Ficha mostram essa data. Concluir a observação conclui essa tarefa do município (d3 p14, "Observação registrada"), no dia da observação. Concluir a observação do coordenador fecha só a tarefa do município observado; em Sobral a tarefa do amarelo segue aberta na Tela 3 até alguém observar ali. As tarefas "observação de formação" que os dados simulados já trazem concluídas não contam como observação na Tela 6: São Lourenço-MG, só da Jucélia Montenegro, tem a dela concluída em 07/07/2026, e a Tela 6 ainda põe a Jucélia na amostra do semestre. O que ela escreve no registro fica guardado como rascunho ao trocar de linha ou ir à Ficha (d3 p19, 10.7). A Z5 mostra as tarefas abertas do vermelho nos municípios dela, também a visita técnica de Sobral, que saiu do vermelho mas segue aberta até a conclusão (d3 p14, regra 3). Relatórios do ciclo (i4 p07, adendo de 03/12): um por coordenador e ciclo, gerado pelo sistema a partir dos registros do dia (o relatório do ciclo de cada município dele, montado no último dia do ciclo). A Z4 é o último ciclo fechado, como no desenho: o Ciclo 3 · 2026 (06/08 a 19/10), com o prazo de 26/10 já vencido; na demonstração, quatro "enviado", cada um com o "Reabrir", e um "não enviado" (o coordenador cujo relatório do Ciclo 3 ficou em rascunho). O relatório fica "enviado" quando o coordenador enviou o de todos os municípios dele e "não enviado" passado o prazo (o 5º dia útil após o fim, ou o que a Tela 11 mandar para o ciclo aberto em diante; o texto da Z4 escreve o número que vale para o ciclo); o de um ciclo anterior que não chegou entra na Z4 com o ciclo embaixo do nome. Durante o ciclo, cada coordenador tem a "prévia NN%" do Indicador 3 (formações e visitas realizadas até hoje ÷ previstas no ciclo, pelos registros do coordenador), com a cor pela faixa 90/70 (D23): ela aparece no cartão 2 da Z1, que conta os coordenadores com a prévia abaixo de 90%, e no cartão do ciclo em andamento em "Ver todos os ciclos". Na demonstração, o cartão 2 fica em 1 (a coordenadora da história do Ciclo 4 · 2026); o desenho mostra 2. No Ciclo 1 de cada ano, o Ciclo 4 do ano anterior continua na lista até o relatório dele ser fechado. Coordenador sem município não aparece: não tem formação nem relatório. A reabertura pede o motivo, fica registrada na linha e só vale no último ciclo fechado; o coordenador reenvia o relatório reaberto pela Tela 7.3, e ele volta a "enviado" (a reabertura fica na auditoria). A reabertura entra também na auditoria da Tela 11. O desenho põe uma "prévia 67%" em amarelo no meio do Ciclo 3 já fechado; pela regra (E-7), a prévia só existe durante o ciclo, e 67% seria vermelho na faixa 90/70: no ciclo fechado, o protótipo mostra só enviado e não enviado. A devolutiva da observação aparece em "Devolutivas recebidas", em Resultados dos meus municípios (D21).',
        paraDecidir:
          'Quais são os itens do roteiro da observação? O d3 (p8) só diz "roteiro estruturado"; os do protótipo são sugestão. A observação feita fora da Tela 6 (a tarefa já concluída) conta como a da amostra do semestre (d3 p7, "1 por coordenador por semestre")?',
      },
      {
        titulo: 'Tela 6: editar uma observação já concluída',
        origem: 'Especificação de fidelidade de 02/12, seção 6 (PR M), e plano aprovado, item M',
        oQueDiz:
          'A aba "Observações" da Ficha do município é do mesmo pacote da Tela 6: ela mostra as observações feitas no município, e a gestora pedagógica cria, edita e vê (d3 p5).',
        prototipo:
          'A aba "Observações" da Ficha lê as observações registradas na Tela 6 (também as da amostra, que não têm tarefa) e as tarefas "observação de formação" concluídas, sem repetir, da mais nova à mais antiga, com a origem "Registrada pela gestora pedagógica (Tela 6)". Ainda falta editar uma observação já concluída (d3 p5: a gestora pedagógica cria, edita e vê).',
        paraDecidir: 'Nada a decidir: falta o editar da observação concluída.',
        decidido: {
          fonte: 'Segue o documento (d3 p5)',
          resposta: 'A gestora pedagógica cria, edita e vê a observação ("C, E, V"). Pendência: editar uma observação já concluída entra na versão real.',
        },
      },
    ],
  },
  {
    id: 'tema-semaforo-coordenador',
    titulo: 'Semáforo: o coordenador nos documentos de 03/12',
    pontos: [
      {
        titulo: 'Gestão do coordenador: as propostas do d3 p21 a validar com a gestão',
        origem: 'd3 p21, "Decisões a validar com a gestão": a validar · Gestão do coordenador',
        oQueDiz:
          'O d3 (p21) traz como proposta, que o desenho adota até a validação, com a origem "Gestão do coordenador": as telas do coordenador são as 7.0 a 7.3, com o resultado agregado da pesquisa sem identificação; visita é o acompanhamento de sala (as ações 12 e 19 contam como visita no Indicador 3); a atividade de estudo (ação 31) conta como formação, por ter carga horária (4 h/aula); o feedback das ações 8 e 30 é contado da formação imediatamente anterior (a 2ª e a 7ª); e a distribuição das ações nos 4 ciclos é referência, com as datas reais vindas das datas-âncora.',
        prototipo:
          'O protótipo segue as cinco propostas. A demonstração tem a 7.1 (Painel do ciclo, a porta) e a 7.3 (conferir e enviar), com a linha de cima literal do PDF e sem selo de sugestão (D25). A 7.0 (início no município) e a 7.2 (registro rápido no celular) também estão, com a mesma coordenadora da porta. As telas sem desenho no PDF, Resultados dos meus municípios (X-05) e Registros do ciclo (X-08), estão marcadas "Sem desenho no PDF" no topo. O formador é o 8º perfil (D19). O professor(a) da rede não entra na demonstração (D20): a etapa dele aparece como "aguarda professor(a) da rede", e o coordenador registra a conclusão. O Indicador 3 conta como visita só a etapa 1 dos cartões C (ações 12 e 19); a compilação e o relatório ao município (13, 14, 20 e 21) não contam. A ação 31 conta como formação e aparece como "Atividade de estudo · remota · 4 h/aula" nas telas 7.1 e 7.3. O feedback vence 5 dias úteis depois da formação imediatamente anterior; na Tela 7.1, ele só entra em "feedbacks abertos" depois de a formação acontecer. O plano de referência do gerador distribui as ações pelas datas-âncora (alinhamento, início em sala, início do semestre). Na demonstração, a coordenadora da porta tem 4 municípios em vermelho no Ciclo 4 · 2026 (uma atividade de estudo vencida em Cianorte-PR, outra prevista para 16/12 em Centenário do Sul-PR, a de hoje em Canarana-BA, que é o "previsto para hoje" da 7.2, e uma visita atrasada em Guarapuava-PR), um cartão C e um cartão D em andamento e 1 evidência faltando. As próximas ações só trazem o que já pode ser feito: o feedback espera a formação dele, e a etapa 2 ou 3 do cartão, a etapa anterior.',
        paraDecidir:
          'Proposta do documento (d3 p21): validar com a gestão as cinco propostas e as duas telas sem desenho (Resultados dos meus municípios e Registros do ciclo). O peso do Indicador 3 com poucas atividades, também do d3 p21, está no cartão do Indicador 3, em "Semáforo: como o protótipo leu o PDF".',
      },
    ],
  },
  {
    id: 'tema-semaforo-inicio',
    titulo: 'Semáforo: o início no município (desenho de 07/12)',
    pontos: [
      {
        titulo: 'Tela 8: quem registra o início dos 32 passos, e como',
        origem: 'Desenho de 07/12/2026, p. 12 (Tela 8)',
        oQueDiz:
          'O Relacionamento e o Comercial registram a entrega dos materiais (ação 1) e as boas-vindas (ação 2) de um município novo ou de uma nova venda. Registradas as boas-vindas, o coordenador é avisado.',
        prototipo:
          'O bloco aparece só para o perfil Relacionamento e Comercial: a gestora de referência, que também abre a Tela 8, não o vê. "Nova venda" pede os mesmos campos de "Novo município". As ações 1 e 2 são registradas juntas, de uma vez. A tela não aceita um segundo início em andamento do mesmo município com o mesmo coordenador. Se o coordenador ainda não tem projeto naquele município, o projeto entra como "a definir". Na Tela 7.0, "Informado em" é o dia em que o registro foi feito, e não o dia das boas-vindas.',
        paraDecidir:
          'A gestora de referência também registra o início? "Nova venda" precisa de algum campo diferente? A entrega dos materiais pode ser registrada antes das boas-vindas? "Informado em" é o dia do registro ou o das boas-vindas?',
      },
      {
        titulo: 'Início no município: prazos e avisos de atraso',
        origem: 'Desenho de 07/12/2026, p. 8 e p. 12',
        oQueDiz:
          'O desenho dá os prazos: materiais em até 21 dias úteis, boas-vindas em até 7, 1º contato em até 5 e reunião de articulação em 5 (virtual) ou 10 (presencial) dias úteis depois do alinhamento. Não diz o que a tela faz quando falta a data do alinhamento nem quando os dois primeiros prazos estouram.',
        prototipo:
          'Os prazos de 21 e 7 dias aparecem só como texto: a tela não avisa atraso. Enquanto não há data de alinhamento, a reunião de articulação fica com um prazo provisório de 10 dias úteis a partir do registro, trocado quando a data é informada. Na linha do tempo, o selo "no prazo" aparece só na etapa de agora; nas outras, o selo só aparece quando o prazo vence.',
        paraDecidir:
          'O atraso dos materiais e das boas-vindas deve ser avisado, e a quem? O prazo provisório de 10 dias úteis serve? O selo "no prazo" fica só na etapa de agora?',
      },
      {
        titulo: 'Tela 7.0: o 1º contato e a reunião de articulação',
        origem: 'Desenho de 07/12/2026, p. 8; a data do alinhamento (E-4)',
        oQueDiz:
          'A reunião de articulação libera depois do 1º contato. O desenho não diz se "Sem contato" conclui o 1º contato nem onde se informa a data do alinhamento.',
        prototipo:
          '"Sem contato" guarda a tentativa, não exige "Com quem falou" e deixa o 1º contato em aberto. A data do alinhamento fica dentro de "Prazos e situação": a gestora de referência (ou a SPE) informa, e o coordenador confirma. As duas telas liberam a reunião de articulação de jeitos diferentes: na Tela 7.0, bastam o 1º contato e uma data de alinhamento, mesmo sem confirmação, e a data do alinhamento e a da reunião marcada já precisam ter chegado; na Tela 7.2, a data do alinhamento precisa estar confirmada e já ter chegado, e a reunião marcada não segura o registro.',
        paraDecidir:
          '"Sem contato" deve mesmo deixar o 1º contato em aberto? A data do alinhamento fica em "Prazos e situação"? Qual regra libera a reunião de articulação: a da Tela 7.0 ou a da Tela 7.2?',
      },
    ],
  },
  {
    id: 'tema-semaforo-prazos',
    titulo: 'Semáforo: coletas e prazos',
    pontos: [
      {
        titulo: 'Pesquisa respondida em até 10 dias após o envio',
        origem: 'Sugestão do d3 (p7; p21, "10 dias após o envio")',
        oQueDiz: 'A pesquisa do articulador é uma vez por ciclo, e a resposta vale se chegar em até 10 dias depois do envio.',
        prototipo:
          'Desde 04/12, o prazo é de 10 dias corridos depois do envio, que a gestora de referência registra por município (ver o ponto abaixo). A tela da pesquisa mostra a data do envio e o prazo; o painel da gestora mostra o dia do prazo em Pendências, e os avisos de pesquisa sem resposta saem nos dias 5 e 10 (d3 p20).',
        paraDecidir: 'Confirmar os 10 dias a partir do envio.',
        decidido: {
          fonte: 'Segue o documento (d3 p7 e p21)',
          resposta:
            'A resposta vale se chegar em até 10 dias corridos depois do envio. Os 10 dias úteis da decisão 76 caíram em 02/12 (plano, pergunta 3), seguindo o documento.',
        },
      },
      {
        titulo: 'Quando a gestora manda o link da pesquisa?',
        origem: 'Leitura do protótipo: decisão 73 (a gestora de referência manda o link) e d3 p14 a p16',
        oQueDiz:
          'A gestora de referência manda o link ao articulador, sem o coordenador (decisão 73). O d3 manda na abertura do ciclo: a tarefa verde "Enviar a pesquisa do ciclo" vence no "Início de cada ciclo", com o "Envio registrado" (p14); a rotina do ciclo "Abre o ciclo e gera os links" (p15); "Aberto: links gerados e pesquisa enviada" (p16).',
        prototipo:
          'Desde 04/12, a gestora de referência registra o envio de cada município, e o prazo de 10 dias conta dele. A tarefa "Enviar a pesquisa do ciclo" vence no início do ciclo; sem envio no ciclo, o I5 fica sem dado (d3 p10). Na demonstração (hoje, 07/12), a maioria dos municípios enviou em 20/10, na abertura do Ciclo 4 · 2026, e já respondeu; as histórias sem resposta e dois municípios de outra carteira enviaram depois, com a pesquisa ainda aberta, e um não enviou.',
        paraDecidir: 'O link sai na abertura do ciclo, como no desenho, ou em outro dia? É uma data fixa para todas, ou cada gestora escolhe?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, p15 e p16)',
          resposta: 'O link sai na abertura do ciclo, e o envio fica registrado por município, pela gestora de referência.',
        },
      },
      {
        titulo: 'Relatório do ciclo até o 5º dia útil depois do fim',
        origem: 'Sugestão do PDF do Semáforo (seção 2); Desenho V3 novo (p. 7, p. 21 e p. 22) e Interfaces v4 (Tela 7.3)',
        oQueDiz:
          'Antes: o coordenador manda o relatório mensal até o 5º dia útil do mês seguinte. Desde 03/12: o relatório é do ciclo, gerado pelo sistema a partir dos registros do dia, e vence no 5º dia útil depois do fim do ciclo.',
        prototipo:
          'Não há mais relatório mensal: a tela antiga saiu. O sistema monta o relatório do ciclo no último dia do ciclo, com as formações, as visitas, a frequência, as avaliações e as ocorrências tiradas dos registros. O coordenador confere na Tela 7.3, escreve uma frase por atividade não realizada (com a nova data, que entra no ciclo seguinte, D24) e envia; o selo diz quantos dias úteis faltam, ou "prazo vencido". Na demonstração, a 7.3 abre o relatório do Ciclo 3 · 2026 (06/08 a 19/10), que venceu em 26/10 e ainda está em rascunho; depois do envio, a Tela 6 passa a mostrá-lo como "enviado". O prazo segue a Tela 11 ("Relatório do ciclo do coordenador").',
        paraDecidir: 'Confirmar o prazo (no Desenho V3 novo, ele ainda está em "decisões a validar", com origem "Gestão do coordenador").',
        decidido: {
          fonte: 'Segue o documento (d3 p7 e p22)',
          resposta:
            'O relatório mensal vencia no 5º dia útil do mês seguinte (decisão 77). Caiu em 03/12 (D22; d3 p22, decisão já tomada pela gestão): o relatório é do ciclo, gerado pelo sistema, e vence no 5º dia útil depois do fim (p7).',
        },
      },
      {
        titulo: 'Ata da reunião de escuta em até 5 dias úteis',
        origem: 'Sugestão do d3 (p7; p21, "5 dias úteis")',
        oQueDiz: 'A gestora de referência registra a ata da reunião de escuta em até 5 dias úteis.',
        prototipo:
          'Na demonstração, a reunião marcada para depois de hoje vem dos dados simulados; marcar uma reunião nova ficou sem tela desde que o relatório mensal saiu (entra com o painel da gestora). A ata é registrada na Tela 9, até 5 dias úteis após a reunião; o momento reservado, à parte, no dia da reunião. Passado o prazo, a ficha do município e o painel da gestora mostram "ata atrasada".',
        paraDecidir: 'Confirmar o prazo.',
        decidido: {
          fonte: 'Segue o documento (d3 p7 e p21)',
          resposta: 'A ata é registrada até 5 dias úteis depois da reunião, que é marcada antes (decisão 48); passado o prazo, "ata atrasada".',
        },
      },
    ],
  },
  {
    id: 'tema-semaforo-regras',
    titulo: 'Semáforo: regras da cor',
    pontos: [
      {
        titulo: 'Vários articuladores no mesmo município',
        origem: 'Sugestão do PDF do Semáforo (seção 3)',
        oQueDiz:
          'Com mais de uma resposta no município, o NPS é a média das notas, e o município conta como "respondeu" quando pelo menos um articulador responde no prazo.',
        prototipo:
          'A pesquisa é do município, sem projeto (documentos de 02/12): cada articulador responde uma vez, e todas as respostas no prazo entram. A média dos 6 itens (de 1 a 4) e o NPS são a média das respostas no prazo, e a tela mostra também a maior e a menor nota do NPS. O município respondeu quando pelo menos um articulador respondeu no prazo.',
        paraDecidir: 'Confirmar a média e o "pelo menos um".',
        decidido: {
          fonte: 'Segue o documento (d3 p9 e p10); decisão 51',
          resposta:
            'Revista em 02/12 (S10), seguindo os documentos de 02/12: a pesquisa é do município, e não mais por projeto. Todas as respostas do ciclo entram, com a média dos 6 itens e a média do NPS; o município respondeu quando pelo menos um articulador respondeu no prazo. O NPS mostra a maior nota, a menor e a média, e a cor sai da média (decisão 31).',
        },
      },
      {
        titulo: 'Indicador sem dado fica fora da regra do pior',
        origem: 'Sugestão do PDF do Semáforo (seção 3)',
        oQueDiz:
          'Se um indicador não tem dado no ciclo (por exemplo, nenhuma formação prevista), ele fica "sem dado" e não puxa a cor para baixo.',
        prototipo:
          'Segue esta regra: o indicador sem dado aparece escrito "Sem dado" e não conta para a cor. Isso vale para a média, o NPS, o cronograma (nada previsto no período) e a resposta à pesquisa. Ocorrências nunca ficam sem dado: nenhuma ocorrência é verde.',
        paraDecidir: 'Confirmar.',
        decidido: {
          fonte: 'Segue o documento (d3 p12, p13 e p21); decisão 79',
          resposta: 'Indicador sem dado fica fora da conta da cor, como no protótipo.',
        },
      },
      {
        titulo: 'Município que não responde à pesquisa',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz:
          'Não responder é falta de compromisso ou insatisfação? Pelo PDF, não responder em um ciclo deixa o indicador amarelo; em dois ciclos seguidos, vermelho.',
        prototipo:
          'Segue o PDF: um ciclo sem resposta deixa o indicador "Resposta à pesquisa" amarelo; dois seguidos, vermelho. Enquanto o prazo está aberto (10 dias corridos depois do envio do link) e ninguém respondeu, ele fica "pendente", e não amarelo; sem envio no ciclo, fica "sem dado" (d3 p10). Sem resposta, a média e o NPS também ficam sem dado, para a mesma falta não pesar duas vezes. O Comitê confirma a cor e pode mudá-la, com justificativa.',
        paraDecidir: 'A regra do PDF basta, ou o "não respondeu" pede outro tratamento?',
        decidido: {
          fonte: 'Segue o documento (d3 p9); decisão 75',
          resposta: '1 ciclo sem resposta deixa o indicador amarelo; 2 seguidos, vermelho, como no PDF.',
        },
      },
      {
        titulo: 'Ocorrência de um ciclo já fechado, registrada depois: entra em qual ciclo?',
        origem: 'Pergunta que o d3 não cobre: a janela do I4 vai até o fim do ciclo (p11), e o ciclo publicado fica sem edição (p16)',
        oQueDiz:
          'O I4 conta as ocorrências dos 3 meses até o fim do ciclo (d3 p11), e o ciclo publicado fica gravado no histórico sem edição (p16). Nada diz em que ciclo entra a ocorrência que aconteceu num ciclo já fechado e só foi registrada depois.',
        prototipo:
          'A ocorrência fica com a data do contato e conta em toda janela de 3 meses que alcança essa data, inclusive a do ciclo em andamento. A cor já publicada não muda.',
        paraDecidir: 'A ocorrência de um ciclo já fechado, registrada depois, entra pela data do contato (como na demonstração) ou no ciclo em que foi registrada?',
      },
    ],
  },
  {
    // Leituras de `semaforo/regras.ts` onde o PDF não fecha a conta.
    id: 'tema-semaforo-leituras',
    titulo: 'Semáforo: como o protótipo leu o PDF',
    pontos: [
      {
        titulo: 'Média, NPS e cronograma: a cor sai do número exato',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 3) não fecha a conta',
        oQueDiz:
          'O PDF dá as faixas com números redondos (média 4,0 ou mais é verde e 3,0 a 3,9 é amarelo; cronograma 90% ou mais é verde e 70% a 89% é amarelo) e não diz o que fazer com um valor no meio, como 3,95 ou 89,5%. O d3 (p9) passa a média para a escala de 1 a 4, com as faixas 3,25 e 2,5.',
        prototipo:
          'A cor sai do número exato, sem arredondar. Na escala de 1 a 4, 3,24 é amarelo e 3,25 é verde; no cronograma, 89,9% é amarelo (os casos de prova do d3, p23). A tela mostra 2 casas (3,24 e 89,90%), para o número que aparece ser o que deu a cor. As faixas ficam escritas sem buraco: de 2,5 a menos de 3,25; de 70% a menos de 90%.',
        paraDecidir: 'Confirmar que vale o número que aparece na tela.',
        decidido: {
          fonte: 'Segue o documento (d3 p9); decisão 30',
          resposta: 'A cor sai do número exato, não do arredondado: 3,95 era amarelo na escala de 1 a 5; na de 1 a 4, desde 02/12, 3,24 é amarelo. 89,5% é amarelo. A tela mostra 2 casas.',
        },
      },
      {
        titulo: 'NPS: média das notas, e as notas quebradas',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 3) não fecha a conta',
        oQueDiz:
          'O PDF usa a média das notas de 0 a 10, e não o NPS de costume (quem dá 9 ou 10 menos quem dá 0 a 6). As faixas são: 9 ou 10 é verde, 7 ou 8 é amarelo, 0 a 6 é vermelho.',
        prototipo:
          'Segue a média do PDF, com o número exato: 8,5 é amarelo; 6,9 é vermelho. A ficha do município e a planilha da Tela 4 mostram a maior nota, a menor e a média.',
        paraDecidir: 'Confirmar a média e o corte das notas quebradas.',
        decidido: {
          fonte: 'Segue o documento (d3 p9); decisão 31',
          resposta: 'A tela mostra a maior nota, a menor e a média; a cor sai da média (8,5 é amarelo).',
        },
      },
      {
        titulo: 'Ocorrências no trimestre: que trimestre?',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 3) não fecha a conta',
        oQueDiz: 'O indicador conta as ocorrências "no trimestre", e o ciclo do Semáforo tem 75 dias.',
        prototipo:
          'Desde o motor do plano de 02/12, contam as dos 3 meses até o fim do ciclo (Desenho V3, p. 11), de todas as origens, inclusive a ficha do coordenador, pelo tipo revisado pela gestora; no ciclo aberto, até hoje. Nada é apagado: as de fora da janela continuam na ficha do município, marcadas como "não conta na cor".',
        paraDecidir: '3 meses corridos ou trimestre do calendário?',
        decidido: {
          fonte: 'Segue o documento (d3 p10, p11 e p21)',
          resposta:
            'As ocorrências contam desde a 1ª formação do ano no município e zeram no ano seguinte; o histórico fica guardado (decisão 57: zerar uma contagem nunca apaga dado). Substituída em 02/12 pelo Desenho V3 (p. 11): a janela passou a ser de 3 meses até o fim do ciclo (decisão 32 revista).',
        },
      },
      {
        titulo: 'Prazos das tarefas: horas, dias corridos e dias úteis',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 5) não fecha a conta',
        oQueDiz:
          'No vermelho: contato em 48 h, reunião com a Secretaria em 5 dias, plano de ação em 15 dias e devolutiva em 30 dias. No amarelo: contato com o articulador em até 10 dias úteis.',
        prototipo:
          'Desde o motor de tarefas do Desenho V3 (p. 14; motor2), os prazos contam a partir do dia em que a cor é publicada: o contato com a Secretaria em 48 h corridas (com a hora; a publicação conta às 9h); a reunião com a Secretaria em 5 dias, o plano de ação em 15 e a devolutiva em 30 dias corridos; o contato com o articulador do amarelo em 10 dias úteis, descontando os feriados nacionais e do Ceará (os do business_calendar_service.py). O prazo em dias corridos que cai no fim de semana ou no feriado passa para o dia útil seguinte. Nos dados simulados, o vermelho de Horizonte-CE (30/11/2026) dá o contato em 02/12 às 9h e a reunião com a Secretaria em 05/12, um sábado: vence na segunda, 07/12.',
        paraDecidir: 'Os prazos em dias são corridos ou úteis? Feriados contam?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regra 1)',
          resposta:
            'Revista em 02/12 (plano aprovado, pergunta 3), seguindo o Desenho V3 (p. 14): "48 h" em horas corridas, "dias" corridos e "dias úteis" com os feriados nacionais e do Ceará. Caem as decisões 33, 34 e 37: o contato do vermelho é com a Secretaria, em 48 h. Pendência: o d3 desconta também os feriados estaduais de cada UF; a demonstração só tem os do Ceará.',
        },
      },
      {
        titulo: 'Visita técnica no vermelho: 6 meses depois da publicação ou até o fim do semestre do calendário (d3 p14 × p15)?',
        origem: 'Leitura do protótipo: o d3 diz "No semestre" na tabela de tarefas (p14) e põe as visitas técnicas no período semestral do calendário (p15)',
        oQueDiz:
          'A observação de uma formação (amarelo) valia "no bimestre", e a visita técnica (vermelho), "no semestre"; a decisão 35 contava os dois a partir da publicação da cor (2 e 6 meses). Revista em 02/12 (plano aprovado, pergunta 3): a observação de formação vale no ciclo (75 dias, d3 p14). Para a visita técnica, o d3 diz "No semestre" (p14) e põe as "visitas técnicas a amarelos e vermelhos" no período semestral do calendário (p15).',
        prototipo:
          'A observação de formação vale no ciclo (75 dias, d3 p14); a visita técnica, 6 meses depois da publicação. Quando o dia não existe no mês final, vale o último dia do mês: 31/08/2026 mais 6 meses dá 28/02/2027, um domingo, e o prazo passa para a segunda, 01/03/2027 (ver o ponto do prazo em meses que cai no fim de semana, abaixo).',
        paraDecidir:
          'A visita técnica do vermelho vence 6 meses depois da publicação da cor (como na demonstração) ou no fim do semestre do calendário (d3 p15)?',
      },
      {
        titulo: 'Visita técnica: só no vermelho ou também no amarelo?',
        origem: 'Com os idealizadores: o d3 se contradiz entre a tabela de tarefas (p14) e o calendário (p15)',
        oQueDiz:
          'A tabela de tarefas (p14) põe a visita técnica só no vermelho. O calendário (p15) fala em "visitas técnicas a amarelos e vermelhos" no período semestral.',
        prototipo: 'Segue a tabela da p14: a tarefa da visita técnica nasce só no vermelho.',
        paraDecidir: 'O município amarelo também recebe a visita técnica no semestre?',
      },
      {
        titulo: 'Três amarelos também mudam a cor na hora?',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 4) não fecha a conta',
        oQueDiz:
          'Um indicador em vermelho deixa o município vermelho na hora, e três amarelos no mesmo ciclo também valem vermelho. A tabela de alertas diz "Município passa a vermelho: na hora", sem separar os dois casos.',
        prototipo:
          'Três amarelos no mesmo ciclo mudam a cor em vigor para vermelho na hora, como um indicador em vermelho: o alerta sai e as tarefas do vermelho começam. A SPE decide se convoca o Comitê extraordinário; o Comitê confirma ou desfaz depois.',
        paraDecidir: 'Três amarelos também chamam o Comitê extraordinário, ou esperam o fim do ciclo?',
        decidido: {
          fonte: 'Segue o documento (d3 p12 e p13); decisão 39',
          resposta:
            'Três amarelos no mesmo ciclo também viram vermelho na hora, e todo vermelho habilita o Comitê extraordinário (p13); convocar continua a critério da SPE (decisão 41).',
        },
      },
      {
        titulo: 'A volta ao verde depois de um alerta',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 4) não fecha a conta',
        oQueDiz: 'O município só volta ao verde depois de 2 ciclos seguidos sem alerta.',
        prototipo:
          'A contagem parte da cor que o Comitê publicou no ciclo anterior. Se foi amarelo ou vermelho, o município fica amarelo "em recuperação" até somar 2 ciclos seguidos sem alerta. Só conta ciclo fechado: o ciclo em andamento (com a pesquisa ainda no prazo) não soma como ciclo sem alerta, e até ele fechar continua sugerida a cor publicada. No ciclo em andamento, a cor sugerida só muda na hora para piorar: um vermelho, ou três amarelos, vale na hora (e muda também a cor em vigor), e um amarelo também, se a cor publicada era verde. Sair do vermelho espera o ciclo fechar. Se o Comitê publicou verde, volta direto. Indicador sem dado não conta como alerta.',
        paraDecidir:
          'Confirmar os 2 ciclos, que a contagem parte da cor publicada pelo Comitê e que o ciclo em andamento só conta quando fechar.',
        decidido: {
          fonte: 'Segue o documento (d3 p12 e p13); decisão 45',
          resposta:
            'Volta ao verde depois de 2 ciclos fechados seguidos sem alerta, contados da cor publicada; o ciclo em andamento só conta ao fechar.',
        },
      },
      {
        titulo: 'Saída do vermelho: um ciclo "em recuperação" ou dois?',
        origem: 'd3: a p12 e p13 e a p23 não dizem o mesmo',
        oQueDiz:
          'O pseudocódigo do d3 (p13) dá verde quando o ciclo anterior também foi limpo: um ciclo amarelo "em recuperação" e, no 2º ciclo limpo seguido, verde. Os testes essenciais do mesmo d3 (p23) falam em "saída do vermelho (amarelo em recuperação por dois ciclos e depois verde)".',
        prototipo:
          'Segue a p12 e p13, o plano aprovado e a decisão 45: depois do vermelho, o 1º ciclo limpo fica amarelo "em recuperação" e o 2º ciclo limpo seguido já é verde. O teste do caso da p23 usa essa conta.',
        paraDecidir: 'Confirmar um ciclo "em recuperação" (p13), ou passar para dois (p23), com o verde só no 3º ciclo limpo?',
        decidido: {
          fonte: 'Segue o documento (d3 p12 e p13)',
          resposta: '1 ciclo em recuperação; verde no 2º ciclo limpo seguido. A frase da p23 é só o nome de um teste.',
        },
      },
      {
        titulo: 'Quem faz cada tarefa de cada cor',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 5) não fecha a conta; o d3 (p14) tem a coluna Quem age',
        oQueDiz:
          'O PDF diz quem age em cada cor, e não em cada tarefa. No vermelho, o "contato em 48 h" não diz com quem. O d3 (p14) põe "Quem age" em cada tarefa e o contato com a Secretaria.',
        prototipo:
          'Cada tarefa tem "quem age" e a "evidência que conclui" do Desenho V3 (p. 14): no vermelho, o contato com a Secretaria (48 h) e a devolutiva são da gestora de referência; a reunião com a Secretaria, o plano de ação e a visita técnica, das duas gestoras juntas; o acompanhamento quinzenal, da gestora de referência, em série até sair do vermelho. No amarelo, o contato com o articulador é da gestora de referência; a observação de formação, da gestora pedagógica e dos coordenadores; acompanhar o caso, do Comitê (a decisão registrada a conclui). A tabela de tarefas mostra a hora do prazo ("hoje 17h") e põe primeiro, entre as que vencem hoje, as que têm hora. A reunião de escuta tem situação: o painel da gestora mostra a próxima a agendar como tarefa, quando vence até o fim do ciclo (6 meses no verde, 3 no amarelo e no vermelho), e a Líder mede quem está em dia. A evidência que conclui a reunião de escuta é a ata registrada (p. 14); a linha sai da lista de tarefas quando a reunião é marcada, e a ata passa a ser cobrada pelo prazo da ata da Tela 9 (5 dias úteis). Por isso, na tela Tarefas, a SPE lê "sai quando a reunião for marcada; a ata a conclui".',
        paraDecidir: 'Quem faz cada tarefa? O contato em 48 h é com quem?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, coluna Quem age)',
          resposta:
            'Segue a coluna Quem age do d3 (p14); a decisão 36, que dava todas as tarefas do vermelho às duas gestoras juntas, foi revista. O contato do vermelho é com a Secretaria, em 48 h (decisão 37 revista em 02/12).',
        },
      },
      {
        titulo: 'Aviso quando o município piora para amarelo',
        origem: 'Leitura do protótipo: a tabela de alertas do d3 (p20) não tem essa linha',
        oQueDiz:
          'A tabela de alertas do PDF diz quem recebe o aviso quando o município passa a vermelho, mas não tem linha para quando ele passa a amarelo.',
        prototipo:
          'Desde 04/12, a tela de registro só mostra o aviso quando o município passa a vermelho, para a gestora de referência, a gestora pedagógica, a SPE, a Líder do NFP e a Diretoria (d3 p13 e p20). Nada é enviado no protótipo.',
        paraDecidir: 'Manter o aviso de piora para amarelo?',
        decidido: {
          fonte: 'Segue o documento (d3 p20); a decisão 52 caiu em 02/12',
          resposta: 'Sem aviso de piora para amarelo: a tabela de alertas do d3 (p20) só avisa quando o município passa a vermelho.',
        },
      },
      {
        titulo: 'Quando o Comitê publica a cor',
        origem: 'Escolha do protótipo: o PDF do Semáforo (seção 6) não marca o dia',
        oQueDiz:
          'O Comitê ordinário se reúne depois que a pesquisa do ciclo fecha. No vermelho imediato, o sistema muda a cor na hora, avisa a gestora de referência e a SPE e permite convocar o Comitê em caráter extraordinário.',
        prototipo:
          'O ciclo passa por 4 fases (PR D): aberto; em consolidação, a partir do dia 75 (pergunta 7); em Comitê, depois que a SPE aperta "Conferi: abrir o Comitê", que guarda quem conferiu e quando (pergunta 8); e publicado. Em Comitê, a SPE confirma a cor de cada município (confirmar não publica) e aperta "Publicar Semáforo" uma vez, só com todas as cores confirmadas; as tarefas nascem aí, salvo as do vermelho imediato, e o ciclo publicado não se edita mais. O extraordinário é convocado a critério da SPE, só com os municípios do vermelho imediato que esperam o Comitê, e publica só eles (pergunta 9). Nos dados simulados, cada ciclo fechado foi publicado numa sexta-feira depois do fim do ciclo (o de agosto a outubro, em 06/11/2026), e o vermelho na hora de Horizonte-CE foi confirmado em reunião extraordinária em 02/12/2026. Na demonstração de 07/12, o Ciclo 4 · 2026 ainda estaria aberto (a consolidação começa no dia 75, 02/01/2027): a demonstração abre com o ciclo levado ao dia 75, "em consolidação", com o "Conferi: abrir o Comitê" da SPE. Aberto e em consolidação, a tela não mostra o contador, o "Publicar Semáforo" nem cor confirmada: o Comitê ainda não abriu (d3 p16). O campo "Fase do ciclo", na faixa da demonstração, mostra o ciclo aberto (como hoje), em consolidação ou em Comitê (como o desenho), até a publicação. Para o "Publicar Semáforo" ficar a poucas confirmações depois do "Conferi", como o "42 de 60" do desenho, a cor sugerida dos municípios fora do topo da fila já vem confirmada (como no PR E) e aparece com o Comitê aberto. Os registros novos continuam entrando no ciclo (os dados não ficam congelados).',
        paraDecidir: 'Em que dia o Comitê publica? Todo vermelho imediato chama reunião extraordinária?',
        decidido: {
          fonte: 'Segue o documento (d3 p12, p13 e p16); decisão 40',
          resposta:
            'O Comitê ordinário se reúne em data marcada pela SPE a cada ciclo. O extraordinário é convocado a critério da SPE (decisão 41).',
        },
      },
      {
        titulo: 'Vermelho imediato: a cor em vigor muda na hora ou espera o Comitê?',
        origem: 'Leitura do protótipo: o PDF do Semáforo (seção 4) diz as duas coisas',
        oQueDiz:
          'No vermelho imediato, o PDF diz: "O sistema muda a cor na hora, avisa a gestora de referência e a SPE e permite convocar o Comitê em caráter extraordinário". Na atualização da cor, diz: "O sistema calcula uma cor sugerida; o Comitê confirma e publica".',
        prototipo:
          'A cor em vigor muda na hora para vermelho, no dia em que é registrado o dado que disparou (um indicador em vermelho ou três amarelos), e as tarefas do vermelho começam nesse dia (d3 p13; p14, regra 2). O Comitê confirma (as tarefas seguem) ou desfaz: nesse caso, as tarefas abertas do vermelho continuam até a conclusão ou o cancelamento da SPE, e a série do acompanhamento quinzenal acaba.',
        paraDecidir: 'No vermelho imediato, a cor em vigor muda sozinha, antes do Comitê? Se sim, as tarefas do vermelho já nascem nessa hora?',
        decidido: {
          fonte: 'Segue o documento (d3 p12 a p14); decisão 38',
          resposta:
            'O vermelho imediato muda a cor oficial na hora, e as tarefas começam; o Comitê confirma ou desfaz depois. Se desfaz, as tarefas abertas continuam até a conclusão ou o cancelamento justificado pela SPE (Desenho V3, p. 14, regra 3; a decisão 42, que as cancelava, caiu em 02/12); só a série do acompanhamento quinzenal acaba ao sair do vermelho (pergunta 13).',
        },
      },
      {
        titulo: 'Mesma cor confirmada de novo: as tarefas abrem de novo?',
        origem: 'Escolha do protótipo: o PDF do Semáforo (seção 5) não fecha a conta',
        oQueDiz:
          'O PDF lista as tarefas de cada cor, mas não diz o que acontece quando o Comitê confirma a mesma cor no ciclo seguinte.',
        prototipo:
          'Desde o motor de tarefas (Desenho V3, p. 14, regras 3 e 5): a cor publicada de novo só cria as tarefas da cor que não estão abertas (sem tarefa repetida), e as abertas de antes continuam até a conclusão ou o cancelamento justificado pela SPE. No mesmo ciclo, confirmar a cor que já vale não mexe nas tarefas.',
        paraDecidir: 'Confirmar a mesma cor abre de novo as tarefas da cor?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regras 3 e 5)',
          resposta:
            'Revista em 02/12 (plano aprovado, pergunta 3), seguindo o Desenho V3 (p. 14): não nasce tarefa repetida enquanto houver outra igual aberta, e as abertas continuam.',
        },
      },
      {
        titulo: 'O amarelo "em recuperação" recebe as tarefas do amarelo',
        origem: 'Escolha do protótipo: o PDF do Semáforo (seções 4 e 5) não fecha a conta',
        oQueDiz:
          'O município que sai do vermelho fica amarelo "em recuperação" até somar 2 ciclos sem alerta. O PDF dá as tarefas do amarelo, mas não diz se elas valem também para quem está em recuperação.',
        prototipo:
          'O amarelo "em recuperação" recebe as mesmas tarefas do amarelo: contato com o articulador em até 10 dias úteis e observação de formação no ciclo (75 dias, d3 p14).',
        paraDecidir: 'O amarelo em recuperação tem as tarefas do amarelo, outras mais leves ou nenhuma?',
        decidido: { numero: 44, resposta: 'O amarelo "em recuperação" recebe as tarefas do amarelo.' },
      },
      {
        titulo: 'Um relatório por município ou por coordenador?',
        origem: 'Escolha do protótipo: o PDF do Semáforo (seção 2) não fecha a conta',
        oQueDiz:
          'O relatório mensal é do coordenador. Alguns municípios têm mais de um projeto, cada um com o seu coordenador.',
        prototipo:
          'O relatório é do coordenador no município e no ciclo (desde 03/12, o relatório do ciclo, gerado pelo sistema a partir dos registros do dia), somando as formações e as visitas dos projetos dele ali. O cronograma do município soma os relatórios de todos os coordenadores: não vale mais o pior projeto. O total do município aparece no indicador Cronograma da Ficha; a Tela 7.3 mostra o do coordenador, município a município.',
        paraDecidir: 'Cada coordenador manda o seu relatório? Se sim, como juntar os números no cronograma do município?',
        decidido: {
          numero: 46,
          resposta:
            'Revista em 02/12 (plano aprovado, pergunta 3), seguindo os documentos de 02/12 (d3 p6: relatório do ciclo por coordenador, município e ciclo): cada projeto tem o seu coordenador, mas o relatório é do coordenador no município (desde 03/12, o relatório do ciclo), e o cronograma do município soma os relatórios de todos os coordenadores. Não há mais cronograma nem cor por projeto.',
        },
      },
      {
        titulo: 'O "cronograma confirmado" da reunião de escuta entra na conta?',
        origem: 'Leitura do protótipo: o PDF do Semáforo (coleta 4) não fecha a conta',
        oQueDiz: 'Na reunião de escuta (coleta 4), a gestora registra se o cronograma foi confirmado com a Secretaria.',
        prototipo:
          'Desde a Tela 9 (PR J), vale o confirmado: os números confirmados com o município na reunião de escuta entram no cronograma no lugar dos registros do coordenador, com os que chegam depois da ata, e o cartão da Ficha diz "confirmado na escuta". A formação reprogramada conta como não realizada no ciclo (D24, aprovada em 03/12: a decisão 47 é revista). Vale o confirmado, com a origem (d3 p10). A reprogramação justificada no mesmo ciclo está no cartão do Indicador 3.',
        paraDecidir: 'A reprogramação justificada no mesmo ciclo conta como realizada?',
        decidido: {
          numero: 47,
          resposta:
            'Formação adiada de comum acordo é só observação: não muda o número do cronograma. Revista em 03/12 (D24): o reprogramado conta como não realizado no ciclo.',
        },
      },
      {
        titulo: 'Os indicadores de gestão que o protótipo não media',
        origem: 'Lacuna do protótipo: o PDF do Semáforo (seção 7) lista, o protótipo não calculava',
        oQueDiz:
          'Para a Líder do NFP, o PDF lista: satisfação média e NPS por município, coordenador, gestora e projeto; reuniões de escuta no período (meta 100%); taxa de resposta à pesquisa (meta 80% ou mais); tempo médio de resposta a ocorrências (meta 48 h ou menos); municípios em vermelho com plano de ação no prazo; convergência entre a pesquisa e as ocorrências; e a distribuição do ICA (meta entre 70 e 130).',
        prototipo:
          'A Tela 4 (Indicadores para a SPE, no desenho V3) mostra todos: as 4 metas (as reuniões no período, a taxa de resposta, o tempo médio de resposta a ocorrências contra a meta de 48 h e os vermelhos com o plano de ação no prazo), a satisfação média e o NPS por coordenador, gestora, por projeto e por município, as cores da rede por ciclo, a convergência entre a pesquisa e as ocorrências, numa matriz com a tabela dos municípios que divergem, e a distribuição do ICA. A ocorrência guarda quando foi registrada e quando foi respondida.',
        paraDecidir:
          'Como medir a convergência? A ocorrência passa a guardar quando foi respondida? A pesquisa pergunta o projeto avaliado?',
        decidido: {
          fonte: 'Segue o documento (d3 p18 e p19); decisão 49',
          resposta:
            'Medir a convergência e listar os municípios que divergem. Medir o tempo de resposta: a ocorrência guarda quando foi respondida, e a meta é 48 h (decisão 50). A pesquisa era por projeto (decisão 51); desde 02/12, é do município (S10).',
        },
      },
      {
        titulo: 'Painel da gestora: atas a registrar',
        origem: 'Lacuna do protótipo: o PDF do Semáforo (seção 7) lista, o protótipo não acompanha',
        oQueDiz:
          'O painel da gestora de referência mostra as pendências da carteira: pesquisas sem resposta, reuniões a agendar e atas a registrar.',
        prototipo:
          'Em Pendências, o painel mostra quantos municípios da carteira estão sem resposta à pesquisa (com o dia do prazo, "dia 4 de 10"), quantas reuniões de escuta estão a agendar e quantas atas estão a registrar, dizendo quantas já atrasaram (a ata vai até 5 dias úteis depois da reunião). Cada item abre a lista de Tarefas filtrada; as atas abrem o registro da reunião, no município da atrasada.',
        paraDecidir: 'A reunião de escuta é marcada antes e a ata registrada depois (com o prazo de 5 dias úteis)?',
        decidido: {
          fonte: 'Segue o documento (d3 p7 e p18); decisão 48',
          resposta: 'A reunião de escuta é marcada antes e a ata registrada até 5 dias úteis depois; passado o prazo, o painel mostra "ata atrasada".',
        },
      },
      // Leituras do protótipo para as decisões de 25/11 (32, 38 a 43, 46 e 49), onde a resposta não fecha um detalhe.
      {
        titulo: 'Ocorrências: a janela de 3 meses é maior que o ciclo de 75 dias',
        origem: 'Leitura do protótipo: Desenho V3, p. 11 ("ocorrências de fim − 3 meses a fim")',
        oQueDiz: 'O indicador de ocorrências conta os 3 meses até o fim do ciclo; o ciclo tem 75 dias.',
        prototipo:
          'A janela vai do dia seguinte a "fim do ciclo menos 3 meses" até o fim. Como 3 meses têm cerca de 92 dias, a ocorrência das últimas duas semanas e meia do ciclo anterior ainda conta no seguinte, e entra como um dos três amarelos "no mesmo ciclo" (decisão 39). No Ciclo 4 · 2026, que termina em 02/01/2027, contam as de 03/10/2026 em diante.',
        paraDecidir: 'A ocorrência que já contou no ciclo anterior deve contar de novo no seguinte, ou a janela deve ser a do próprio ciclo?',
        decidido: {
          fonte: 'Segue o documento (d3 p10, p11 e p21)',
          resposta:
            'A janela é a dos últimos 3 meses até o fechamento do ciclo (p21, proposta "deste desenho"). A sobreposição com o ciclo anterior é do desenho: a ocorrência das últimas semanas do ciclo anterior conta de novo.',
        },
      },
      {
        titulo: 'Indicador 3: "pendente", prévia e atividade reprogramada',
        origem: 'Leitura do protótipo: d3 p10, p21 e p22 ("a validar" com a gestão), e as decisões D24 e D31',
        oQueDiz:
          'O cronograma conta formações e visitas pela data dentro do ciclo, nos registros do coordenador; fica "pendente" até o 5º dia útil depois do fim do ciclo; durante o ciclo, o coordenador vê a prévia. O reprogramado conta como não realizado no ciclo e entra no seguinte (D24). O d3 (p21) põe como proposta "avaliar considerar reprogramação justificada no mesmo ciclo" (peso do Indicador 3 com poucas atividades), e a p22 deixa a validar a contagem pela data dentro de cada ciclo.',
        prototipo:
          'Na cor, o Indicador 3 fica fora da regra enquanto está pendente: durante o ciclo e, depois do fim, até o prazo do relatório (com feriados) ou até todos os coordenadores do município com formação ou visita prevista enviarem o relatório. Com a escuta do ciclo confirmando os números, vale o confirmado já no ciclo aberto, sem "Pendente", como no desenho da Tela 2 (i4 p03: "confirmado na escuta" no ciclo em vigor); as previstas depois da reunião entram pelos registros, até hoje. A prévia é "feitas até hoje ÷ previstas no ciclo inteiro". A visita conta só pelas ações 12 e 19, e a atividade de estudo (31) conta como formação. Com 3 formações e visitas previstas ou menos (o caso da maioria dos municípios com um coordenador), faltar uma já dá vermelho: o amarelo só existe a partir de 4. Só conta a ação feita com a data dentro do ciclo (d3 p10): a feita antes do começo do ciclo previsto não conta nele, e a feita depois, sem reprogramação, não conta em nenhum. Na Ficha, o cartão do cronograma pendente mostra a prévia como o número do cartão ("100%"), com a pílula "◷ Pendente" e a linha "prévia · relatório do ciclo até 08/01" (d3 p16: no ciclo aberto, os indicadores aparecem como prévia; i4 p03: número no cartão do ciclo em vigor); sem nada previsto, fica o "—". O I5 com a pesquisa enviada e ainda no prazo também fica "◷ Pendente", fora da regra; "— Sem dado" fica só para a pesquisa não enviada (d3 p10). Vale o confirmado na escuta, com a origem (d3 p10), e, com o ciclo aberto, os indicadores aparecem como prévia (d3 p16). O reprogramado segue a D24 (aprovada em 03/12): conta como não realizado no ciclo e entra no ciclo da nova data; na Tela 7.3, a nova data mostra em que ciclo a atividade entra.',
        paraDecidir:
          'Validar com a gestão (d3 p21 e p22): a reprogramação justificada no mesmo ciclo conta como realizada? Com poucas atividades, o Indicador 3 pesa igual? A ação feita atrasada, no ciclo seguinte, sem reprogramação, deve contar lá? A formação ou visita prevista antes da reunião de escuta e feita depois dela, no mesmo ciclo, conta como realizada, ou vale o que a reunião confirmou? A ação feita antes do começo do ciclo previsto (adiantada) deveria contar nele?',
      },
      {
        titulo: 'Indicador 3 acima de 100%: tem teto?',
        origem: 'Pergunta que o d3 não cobre: a fórmula do I3 não tem teto (p10)',
        oQueDiz:
          'O I3 é "(formações + visitas realizadas) ÷ (previstas) × 100" (d3 p10). Nada diz o que fazer quando há mais realizadas que previstas, por exemplo com os números confirmados na escuta.',
        prototipo: 'A conta do protótipo segue a fórmula do d3, sem teto.',
        paraDecidir: 'O I3 fica limitado a 100% quando há mais formações e visitas realizadas que previstas?',
      },
      {
        titulo: 'Média e NPS do município: juntar os projetos ou valer o pior?',
        origem: 'Leitura do protótipo: decisões 46 e 51 (cada projeto tem a sua cor e a sua pesquisa)',
        oQueDiz:
          'Cada projeto tem o seu cronograma e a sua cor; na cor do município entra o pior (decisão 46). A pesquisa é por projeto (decisão 51).',
        prototipo:
          'Tudo é do município: a média e o NPS juntam as respostas no prazo de todos os articuladores, o cronograma soma os relatórios de todos os coordenadores, e a resposta à pesquisa vale com um articulador no prazo. A nota de recomendação pergunta pela parceria com a Aprender Editora, como no documento V3.',
        paraDecidir:
          'A média e o NPS do município juntam as respostas de todos os projetos, ou vale o pior projeto, como no cronograma (decisão 46)? A nota de recomendação é sobre o projeto ou sobre a parceria inteira?',
        decidido: {
          fonte: 'Segue o documento (d3 p7 e p9); decisão 51',
          resposta:
            'Revista em 02/12 (S8 e S10): a média e o NPS juntam todas as respostas no prazo do município, e a nota de recomendação é sobre a parceria. O "pior projeto" da decisão 46 caiu.',
        },
      },
      {
        titulo: 'Aviso e alerta de prazo: para qual coordenador?',
        origem: 'Leitura do protótipo: decisões 46 e 52 (cada projeto tem o seu coordenador; aviso de piora para amarelo) e d3 p20 (alertas)',
        oQueDiz:
          'No amarelo, agem a gestora de referência e os coordenadores. Cada projeto do município tem o seu coordenador, e há municípios com projetos de coordenadores diferentes. Na tabela de alertas do d3 (p20), o prazo de resposta à cor vencendo ou vencido vai ao "Responsável pela tarefa e SPE", e não há aviso de piora para amarelo.',
        prototipo:
          'A cor e as tarefas são do município. O alerta de prazo das tarefas vai a quem age na tarefa (a coluna Quem age do d3 p14) e à SPE, um dia antes e no vencimento; o aviso de piora sai só no vermelho. Na planilha da Tela 4 (Indicadores para a SPE), a linha do município lista todos os coordenadores dos seus projetos.',
        paraDecidir: 'O aviso vai para os coordenadores de todos os projetos do município, ou só para o do projeto que piorou?',
        decidido: {
          fonte: 'Segue o documento (d3 p20)',
          resposta: 'O alerta de prazo vai ao responsável pela tarefa e à SPE (d3 p20); não há aviso de amarelo.',
        },
      },
      {
        titulo: 'Cronograma por projeto: qual régua até o critério de cada projeto?',
        origem: 'Leitura do protótipo: decisão 46 (o critério de cada projeto o dono define depois)',
        oQueDiz: 'Cada projeto tem o seu cronograma e a sua cor; na cor do município entra o pior projeto.',
        prototipo:
          'Não há mais cronograma por projeto: o cronograma é do município, somando os relatórios de todos os coordenadores, com a régua do d3 (p9): 90% ou mais é verde, de 70% a menos de 90% é amarelo, menos de 70% é vermelho.',
        paraDecidir: 'Qual o critério de cada projeto?',
        decidido: {
          fonte: 'Segue o documento (d3 p10); decisão 46',
          resposta: 'Revista em 02/12 (plano, pergunta 3): o cronograma é do município, e não há critério por projeto.',
        },
      },
      {
        titulo: 'Depois que o Comitê desfaz um vermelho, o que faz a cor mudar de novo?',
        origem: 'Leitura do protótipo: decisões 38, 39 e 42 (vermelho na hora; o Comitê confirma ou desfaz)',
        oQueDiz: 'Um indicador em vermelho ou três amarelos mudam a cor oficial na hora. O Comitê confirma ou desfaz depois.',
        prototipo:
          'Desde 04/12, a cada coleta registrada, se a cor sugerida for vermelha e a vigente não, o vermelho provisório volta, como no d3 (p13). Depois que o Comitê desfaz um vermelho, ele volta no próximo registro, enquanto a sugerida continuar vermelha.',
        paraDecidir: 'Confirmar: só um alerta novo refaz o vermelho que o Comitê desfez?',
        decidido: {
          fonte: 'Segue o documento (d3 p13)',
          resposta: 'A cada coleta registrada, se a cor sugerida for vermelha e a vigente não, o vermelho provisório volta.',
        },
      },
      {
        titulo: 'Confirmar o vermelho na hora não reabre as tarefas',
        origem: 'Leitura do protótipo: decisões 38 e 43 (o Comitê confirma; a mesma cor reabre as tarefas)',
        oQueDiz:
          'Quando o Comitê confirma o vermelho na hora, as tarefas seguem. Quando a mesma cor é confirmada de novo, todas as tarefas da cor reabrem.',
        prototipo:
          'No mesmo ciclo, confirmar a cor que já vale não mexe nas tarefas (é a confirmação). Em qualquer publicação, nascem só as tarefas da cor que não estão abertas, e as abertas de qualquer cor continuam (Desenho V3, p. 14, regras 3 e 5): a decisão 42 (cancelar as do vermelho desfeito) e a 43 (substituir as da mesma cor) caíram em 02/12.',
        paraDecidir:
          'Confirmar as três leituras, em especial as tarefas do amarelo quando o município vai para o vermelho, e quando o Comitê muda o amarelo no mesmo ciclo.',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regras 3 e 5)',
          resposta:
            'Na mudança de cor, nascem as tarefas da cor nova, e as abertas continuam até a conclusão ou o cancelamento justificado pela SPE (regra 3); não nasce outra tarefa do mesmo tipo enquanto houver uma aberta (regra 5).',
        },
      },
      {
        titulo: 'A decisão registrada na tela do Comitê é do ordinário ou do extraordinário?',
        origem: 'Leitura do protótipo: decisões 40 e 41 (data marcada pela SPE; extraordinário a critério da SPE)',
        oQueDiz: 'O Comitê ordinário se reúne na data marcada pela SPE; o extraordinário, quando a SPE convoca.',
        prototipo:
          'Desde as fases do ciclo (PR D), a tela do Comitê confirma as cores do Comitê em curso e publica em lote: o ordinário, com o ciclo em Comitê ("Conferi: abrir o Comitê"), publica todos os municípios; o extraordinário, convocado pela SPE, só os municípios do vermelho imediato que esperavam o Comitê na convocação (pergunta 9). A data da publicação é a de hoje.',
        paraDecidir: 'Na versão real, a tela do Comitê só registra decisões no dia de uma reunião marcada ou convocada?',
        decidido: {
          fonte: 'Segue o documento (d3 p12 e p16)',
          resposta:
            'A tela registra a decisão do Comitê em curso: o ordinário, a cada ciclo, na fase "Em Comitê" (p16); o extraordinário, quando a SPE convoca (p12: "mensal, em reunião extraordinária, se for o caso").',
        },
      },
      {
        titulo: 'Indicadores para a SPE: como o protótipo faz as contas',
        origem: 'Leitura do protótipo: decisão 50 (tempo de resposta), decisão S10 de 02/12 (a pesquisa é do município) e o filtro "Período" da Tela 4',
        oQueDiz:
          'A Tela 4 mostra a satisfação por coordenador, gestora, projeto e município e o tempo médio de resposta às ocorrências. A pesquisa é do município (S10). O desenho V3 escolhe o ciclo no filtro "Período".',
        prototipo:
          'A satisfação de cada grupo conta só as respostas no prazo dos municípios em que ele está: por projeto, junta, pelo nome do projeto, as de todos os municípios que têm aquele projeto; por coordenador, as dos municípios em que ele tem projeto. O tempo médio de resposta usa as ocorrências registradas no ciclo do Período, do início do ciclo até o fim dele (no ciclo aberto, até hoje). Na taxa de resposta à pesquisa, o município conta como "respondeu" quando ao menos um articulador respondeu no prazo (S10); no ciclo com a pesquisa ainda aberta, conta quem já respondeu, e o cartão diz até quando vai o prazo. Pendência: o d3 (p19) pede o tempo médio de resposta a ocorrências numa "linha por mês com a meta"; a Tela 4 mostra o do ciclo do Período.',
        paraDecidir: 'As respostas do município contam para cada coordenador que tem projeto nele?',
      },
      {
        titulo: 'Convergência: quem entra na conta e o que é "concordar"',
        origem: 'Leitura do protótipo: decisão 49 (medir e listar a convergência) e d3 p19 (matriz cor da pesquisa × cor das ocorrências)',
        oQueDiz: 'Medir a porcentagem de municípios em que a pesquisa e as ocorrências concordam e listar os que divergem.',
        prototipo:
          'No último ciclo fechado, a cor da pesquisa é a pior entre a média e o NPS. Divergem quando uma está verde e a outra vermelha; o resto conta como "concorda" (amarelo com verde também). O município sem resposta à pesquisa no ciclo fica fora da conta. A cor das ocorrências é a do I4 do ciclo: as ocorrências dos 3 meses até o fim do ciclo (d3 p10-11). A matriz 3 × 3 cruza essa cor com a da pesquisa (d3 p19).',
        paraDecidir: 'Confirmar a régua: amarelo com verde conta como concordar?',
        decidido: {
          fonte: 'Segue o documento (d3 p10, p11 e p19)',
          resposta:
            'A convergência é a matriz cor da pesquisa × cor das ocorrências (p19); a cor das ocorrências é a do I4, nos 3 meses até o fim do ciclo (p10-11).',
        },
      },
      // Rodada 2 de revisão: leituras do protótipo que a pauta não registrava.
      {
        titulo: 'Acompanhamento quinzenal do vermelho: acaba ao sair do vermelho ou só quando o município volta a verde?',
        origem: 'Com os idealizadores: o d3 (p14) se contradiz entre a tabela de tarefas e a regra 4 do motor',
        oQueDiz:
          'A tabela de tarefas diz "A cada 15 dias, até sair do vermelho". A regra 4 diz que o acompanhamento quinzenal e a escuta trimestral são geradas em série e "encerradas quando o município volta a verde".',
        prototipo:
          'Segue a tabela: a série do acompanhamento quinzenal acaba quando o município sai do vermelho (plano de 02/12, pergunta 13). As outras tarefas abertas do vermelho continuam até a conclusão ou o cancelamento justificado pela SPE (d3 p14, regra 3), e o alerta de prazo delas segue para quem age no vermelho. Nos dados simulados, Sobral-CE (em recuperação, amarelo desde 06/11/2026) ainda tem aberta a visita técnica do vermelho. Nada é apagado (decisão 57).',
        paraDecidir: 'A série acaba ao sair do vermelho (no amarelo em recuperação) ou só quando o município volta a verde?',
      },
      {
        titulo: 'Feriados contam como dia útil nos prazos?',
        origem: 'Pergunta 29 (a) das perguntas para a validação: prazos em dias corridos ou úteis, e se feriado conta',
        oQueDiz:
          'A pergunta tinha quatro opções. A 3 era "Dias úteis (segunda a sexta)"; a 4, "Dias úteis descontando também os feriados". O dono escolheu a 3.',
        prototipo:
          'Desde o motor de tarefas (motor2), os feriados nacionais e do Ceará não contam como dia útil nos prazos das tarefas: o contato com o articulador de uma cor publicada em 06/11/2026 vence em 23/11, e não em 20/11 (Dia da Consciência Negra). Desde 04/12, a ata e todo prazo em dias úteis também descontam os feriados nacionais e do Ceará; a pesquisa conta 10 dias corridos. Pendência: os feriados estaduais das outras UFs.',
        paraDecidir: 'Os feriados devem ser descontados dos prazos?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regra 1)',
          resposta:
            'Revista em 02/12 (plano aprovado, pergunta 3; decisão 33): os dias úteis descontam os feriados, como no d3 (p14, regra 1). Pendência: o d3 fala em feriados nacionais e estaduais; a demonstração só tem os do Ceará.',
        },
      },
      {
        titulo: 'Prazo em dias corridos ou "no semestre" que cai no fim de semana ou feriado: vence no dia ou no dia útil seguinte?',
        origem: 'Leitura do protótipo por cima do d3 (p14, regra 1): o d3 conta "dias" corridos e a visita técnica "no semestre", sem dizer o que fazer no fim de semana; a releitura de 04/12 (R4 e R13) segue o d3 e deixa a pergunta só para a visita técnica',
        oQueDiz:
          'Os prazos em "dias" são dias corridos (d3 p14, regra 1; a decisão 33, de dias úteis, foi revista em 02/12). A observação de uma formação (2 meses) e a visita técnica (6 meses) contam da publicação (decisão 35), e a conta em meses pode cair no fim de semana. Revista em 02/12: a observação de formação vale no ciclo; só a visita técnica (6 meses) conta em meses.',
        prototipo:
          'O prazo em meses ou em dias corridos que cai no sábado, no domingo ou num feriado passa para o dia útil seguinte. Nos dados simulados, a visita técnica de Horizonte-CE, com a cor de 30/11/2026, vence em 31/05/2027 (30/05 é domingo), e a reunião com a Secretaria, em 07/12/2026 (05/12 é sábado).',
        paraDecidir:
          'Prazo em dias corridos ou "no semestre" que cai no fim de semana ou feriado: vence no dia ou no dia útil seguinte (como na demonstração, que passa para a segunda-feira)?',
      },
      {
        titulo: 'Uma resposta por projeto: e se outra pessoa do mesmo projeto já respondeu?',
        origem: 'Leitura do protótipo: decisão 51 (a pesquisa é por projeto)',
        oQueDiz:
          'Cada projeto pode ter o seu articulador; se for o mesmo, ele responde uma pesquisa por projeto. A decisão não fala de duas pessoas respondendo pelo mesmo projeto.',
        prototipo:
          'Não há mais recusa: a pesquisa é do município, e cada pessoa que responde (diretor(a) de ensino, técnico(a) que acompanha os projetos ou secretário(a)) entra na média do ciclo.',
        paraDecidir:
          'Pode haver mais de uma resposta por projeto no ciclo (por exemplo, a do articulador e a do secretário), com a média das notas, como sugeria o PDF?',
        decidido: {
          fonte: 'Segue o documento (d3 p7 e p9); decisão 51',
          resposta:
            'Revista em 02/12 (S10): todas as respostas no prazo entram, com a média das notas. Na versão real, o link é um por articulador e aceita uma resposta só (d3 p7: "uma resposta por token").',
        },
      },
      {
        titulo: 'Meta de 48 h da resposta à ocorrência: horas corridas ou dias úteis?',
        origem: 'Leitura do protótipo: decisões 34 e 50 (o "contato em 48 h" virou 2 dias úteis; a resposta à ocorrência tem meta de 48 h)',
        oQueDiz:
          'O PDF usa "48 h" em dois lugares. O contato do vermelho virou 2 dias úteis (decisão 34), revista em 02/12: voltou a 48 h corridas (d3 p14). A meta do tempo de resposta às ocorrências ficou em 48 h (decisão 50).',
        prototipo:
          'A meta da resposta conta horas corridas, com sábado e domingo; a ficha do município e o formulário da ocorrência dizem "48 h corridas", e a Tela 4, "meta ≤ 48 h", como o desenho. Uma ocorrência registrada na sexta às 16h e respondida na segunda às 10h leva 66 h e fica "fora da meta", mesmo respondida no 1º dia útil.',
        paraDecidir: 'A meta de 48 h da resposta conta horas corridas, como o contato do vermelho, ou dias úteis?',
        decidido: {
          fonte: 'Segue o documento (d3 p8, p14 e p19)',
          resposta:
            'A meta de 48 h conta horas corridas, como toda "48 h" do d3 (p14, regra 1), a partir do registro (p8: "Ao salvar, notifica a gestora e inicia as 48 h").',
        },
      },
      {
        titulo: 'Observação de formação do amarelo: quem faz e quem recebe o alerta do prazo?',
        origem: 'Leitura do protótipo: decisão 36 (quem faz as tarefas) e o PDF do Semáforo (seção 5 e coleta 6)',
        oQueDiz:
          'O PDF põe a observação de uma formação entre as tarefas do amarelo, em que agem a gestora de referência e os coordenadores (seção 5). Na coleta 6, quem registra a observação é a gestora pedagógica. A decisão 36 respondeu só pelas tarefas do vermelho.',
        prototipo:
          'A observação de formação nasce no sistema (plano, pergunta 3), vai como insumo para o PDI na Plataforma DFF e é da gestora pedagógica (d3 p14): sai das tarefas da gestora de referência (Tela 3 e Tarefas), e o "Registrar" fica com a gestora pedagógica na tela Tarefas. Ela registra a observação inteira na Tela 6, o que conclui a tarefa; na tela Tarefas, ainda pode concluí-la num diálogo, com a evidência. O alerta do prazo vai a quem age na tarefa e à SPE (d3 p20): à gestora pedagógica, aos coordenadores do município e à SPE, um dia antes e no vencimento.',
        paraDecidir: 'Quem recebe o alerta do prazo da observação de formação?',
        decidido: {
          fonte: 'Segue o documento (d3 p14 e p20)',
          resposta:
            'A observação de formação do amarelo é da gestora pedagógica, com o coordenador ou o formador observado (p14). O alerta do prazo vai ao responsável pela tarefa e à SPE, um dia antes e no vencimento (p20).',
        },
      },
      {
        titulo: 'Reunião com a Secretaria do vermelho: a ata de qualquer reunião com o município a conclui?',
        origem: 'Leitura do protótipo: d3 p14 (a reunião com a Secretaria e a reunião de escuta são tarefas separadas)',
        oQueDiz:
          'O d3 (p14) põe a "Reunião com a Secretaria (5 dias)" do vermelho e a "Reunião de escuta trimestral" como tarefas separadas, e nenhuma decisão diz se uma reunião só cumpre as duas.',
        prototipo:
          'A ata de qualquer reunião com o município, inclusive a de escuta já marcada, feita do dia em que a tarefa nasceu em diante, conclui a reunião com a Secretaria do vermelho. Exigir uma reunião marcada depois do vermelho pede guardar o dia em que ela foi marcada, o que fica para o motor (PR F) ou para a Tela 9 (PR J).',
        paraDecidir: 'Uma reunião só pode cumprir as duas tarefas (escuta e reunião do vermelho)?',
      },
      {
        titulo: 'Dado registrado com atraso: as tarefas contam do dia do dado ou do dia do registro?',
        origem: 'Leitura do protótipo: decisão 38 (o vermelho imediato muda a cor na hora)',
        oQueDiz:
          'O vermelho imediato muda a cor oficial na hora, e as tarefas começam. O PDF e a decisão não dizem de que dia contam as tarefas quando o dado é registrado dias depois de acontecer.',
        prototipo:
          'Desde 04/12, o vermelho na hora e as tarefas contam do dia em que o dado é registrado, e não do dia em que ele aconteceu: o dado registrado com atraso não cria tarefa que já nasce vencida.',
        paraDecidir: 'Quando o dado é registrado com atraso, as tarefas contam do dia do dado ou do dia em que ele foi registrado?',
        decidido: {
          fonte: 'Segue o documento (d3 p13 e p14, regra 2)',
          resposta: 'As tarefas contam do registro: o vermelho dispara ao registrar a coleta, sem esperar o Comitê.',
        },
      },
      {
        titulo: 'Queixa feita na reunião e registrada com a ata: de onde conta o tempo de resposta?',
        origem: 'Leitura do protótipo: decisões 48 e 50 (a ata vai até 5 dias úteis depois da reunião; meta de 48 h para responder)',
        oQueDiz:
          'A ata da reunião de escuta pode ser registrada até 5 dias úteis depois da reunião (decisão 48). O tempo de resposta às ocorrências tem a meta de 48 h (decisão 50). Nenhuma das duas diz de onde conta o tempo da queixa feita no momento reservado.',
        prototipo:
          'A queixa fica com a data da reunião, que é quando foi feita e o dia que conta na cor. O tempo de resposta conta do dia e da hora em que a ata (ou o momento reservado) é registrada na Tela 9, que é quando a queixa chega a quem responde: a tela guarda a hora do registro. Assim, a ata registrada no prazo não põe a queixa fora da meta antes de alguém saber dela. Na demonstração, a queixa do momento reservado ainda fica sem resposta nas portas: a resposta a ela ainda não tem tela.',
        paraDecidir: 'O tempo de resposta da queixa do momento reservado conta da reunião ou do registro da ata?',
        decidido: {
          fonte: 'Segue o documento (d3 p8)',
          resposta: 'Conta do registro: "Ao salvar, notifica a gestora e inicia as 48 h" (p8), em horas corridas.',
        },
      },
      // Rodada 4 de revisão: leituras que as decisões de 25/11 não cobrem.
      {
        titulo: 'Amigos do Bem no Semáforo: entra?',
        origem: 'Leitura do protótipo: decisões 46, 51 e 56 (cada projeto com o seu cronograma e a sua pesquisa; o Amigos do Bem usa o local de cada formação)',
        oQueDiz:
          'No Semáforo, o relatório é do coordenador no município, e a pesquisa e o cronograma são do município (documentos de 02/12, no lugar das decisões 46 e 51). O Amigos do Bem é uma ONG, sem articulador municipal, e o local dele é o de cada formação (decisão 56). Nenhuma decisão diz se ele entra no Semáforo.',
        prototipo:
          'O Amigos do Bem conta na carga do coordenador no ICA, mas fica fora do Semáforo: não tem relatório do ciclo, pesquisa, cronograma nem cor. Nas fichas de Petrolina-PE e Santana do Ipanema-AL aparecem só os outros projetos do município, e Mauriti-CE não está no Semáforo.',
        paraDecidir: 'O Amigos do Bem entra no Semáforo como um projeto do município de cada local de formação? Quem responderia a pesquisa dele?',
      },
      {
        titulo: 'Relatório do ciclo: o que vem pronto do sistema e o que o coordenador escreve?',
        origem: 'Decisões 81 e 82 contra o registro do dia (Desenho V3 novo, p. 7 e 8; Interfaces v4, telas 7.2 e 7.3)',
        oQueDiz:
          'As decisões 81 e 82 diziam: o relatório mensal vem pré-preenchido com as formações do sistema, e as visitas vêm da Logística e do pedido de viagem (FRV). Os documentos novos trocam o relatório mensal pelo registro de cada atividade no dia, em fichas (A a E), e pelo relatório do ciclo gerado pelo sistema.',
        prototipo:
          'Segue a D22 (aprovada em 03/12): a ficha A (formação) vem pré-preenchida com o evento do sistema (data, modalidade, horas, formador), e a ficha C (visita), com o pedido de viagem; o coordenador completa inscritos, presentes e a evidência. O relatório do ciclo sai desses registros: o coordenador não digita número, só escreve uma frase por atividade não realizada (Tela 7.3). As fichas chegam com a Tela 7.2, no PR seguinte.',
        paraDecidir: 'Confirmar: o coordenador só escreve sobre o que não foi realizado, e os números vêm dos registros (decisões 81 e 82, revistas pela D22)?',
        decidido: {
          fonte: 'Segue o documento (d3 p8 e p19) e D22 (03/12)',
          resposta:
            'O coordenador só justifica o não realizado; os números vêm dos registros do dia (as decisões 81 e 82 foram revistas pela D22).',
        },
      },
      {
        titulo: 'Alerta de prazo "um dia antes": dia corrido ou dia útil?',
        origem: 'Leitura do protótipo: decisões 33 e 34 (prazos em dias úteis) e seção 8 do PDF (alerta um dia antes e no vencimento)',
        oQueDiz:
          'O PDF manda o alerta de prazo um dia antes e no dia do vencimento. Os prazos são em dias úteis, de segunda a sexta (decisões 33 e 34).',
        prototipo:
          'Desde 04/12, o "um dia antes" conta o dia corrido: o aviso da tarefa que vence na segunda sai no domingo, e o prazo de 48 h que vence no domingo é avisado no sábado.',
        paraDecidir: 'O alerta de "um dia antes" sai no dia útil anterior (a sexta, para o prazo de segunda)?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regra 1, e p20)',
          resposta: 'O "um dia antes" é o dia corrido anterior: no d3, "dias" são corridos.',
        },
      },
      // Rodada 5 de revisão: leituras que as decisões de 25/11 não cobrem.
      {
        titulo: 'Ocorrência sem resposta há mais de 48 h: conta como fora da meta?',
        origem: 'Leitura do protótipo: decisão 50 (medir o tempo de resposta às ocorrências; meta de 48 h)',
        oQueDiz: 'A ocorrência guarda quando foi respondida, e o tempo de resposta é medido contra a meta de 48 h.',
        prototipo:
          'A média e o "fora da meta" usam só as ocorrências já respondidas. A ocorrência ainda sem resposta aparece à parte, como "Sem resposta", mesmo registrada há dias: ela não piora a média do tempo de resposta na Tela 4.',
        paraDecidir: 'A ocorrência sem resposta que já passou de 48 h do registro deve contar como fora da meta?',
      },
      {
        titulo: 'Reunião de escuta: uma por vez, a 30 dias ou mais da outra?',
        origem: 'Leitura do protótipo: decisão 48 (a reunião é marcada antes) e seção 5 do PDF do Semáforo (a cada 6 meses no verde, a cada 3 no amarelo e no vermelho)',
        oQueDiz:
          'A reunião de escuta é semestral no verde e trimestral no amarelo e no vermelho. Ela é marcada antes, e a ata vem depois (decisão 48). Nada diz se pode haver duas reuniões perto uma da outra.',
        prototipo:
          'Nos dados simulados e na tela, a periodicidade sai da cor em vigor do município, e fica uma reunião por vez: a tela recusa marcar uma reunião a menos de 30 dias de outra. Jequié-BA, com a reunião de 10/12/2026 marcada, não aceita outra em 11/12/2026. A reunião já marcada não muda de periodicidade quando a cor muda.',
        paraDecidir: 'Pode haver mais de uma reunião de escuta marcada perto uma da outra? Quando a cor muda, a reunião já marcada muda de periodicidade?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regras 4 e 5)',
          resposta:
            'Uma reunião de escuta por vez: não nasce outra tarefa do mesmo tipo enquanto houver uma aberta (regra 5). A periodicidade segue a cor: semestral no verde, trimestral no amarelo e no vermelho, em série (regra 4).',
        },
      },
      {
        titulo: 'O Comitê desfaz o vermelho na hora: a tarefa que ele substituiu volta?',
        origem: 'Leitura do protótipo: decisões 42, 43 e 57 (desfazer cancela as tarefas do vermelho; a mesma cor reabre as tarefas; nada some)',
        oQueDiz:
          'O vermelho na hora reabre todas as tarefas do vermelho, e as abertas de antes ficam "substituídas" (decisão 43). Quando o Comitê desfaz o vermelho, as tarefas abertas dele ficam "canceladas pelo Comitê" (decisão 42). Nenhuma das duas diz o que acontece com a tarefa que o vermelho desfeito tinha substituído.',
        prototipo:
          'Caiu com o motor de tarefas (Desenho V3, p. 14, regras 3 e 5): o vermelho na hora não substitui mais nenhuma tarefa (não cria a que já está aberta), e desfazer o vermelho não cancela nada. Sobral-CE mostra isso: com uma reclamação hoje, a visita técnica do vermelho de 14/08/2026 continua aberta, e não nasce outra; se o Comitê desfaz esse vermelho, as tarefas novas seguem abertas, e o acompanhamento quinzenal fica "série encerrada".',
        paraDecidir:
          'Confirmar: ao desfazer o vermelho, a tarefa que ele tinha substituído volta a ficar aberta? A substituição desfeita deve ficar anotada no histórico da tarefa (decisão 57)?',
        decidido: {
          fonte: 'Segue o documento (d3 p14, regras 3 e 5)',
          resposta:
            'Não há tarefa "substituída" nem "cancelada pelo Comitê": as abertas continuam até a conclusão ou o cancelamento justificado pela SPE, e não nasce tarefa repetida.',
        },
      },
    ],
  },
  {
    id: 'tema-deslocamento-pdf',
    titulo: 'MOBILIZA: o relatório de deslocamento se contradiz ou não diz',
    pontos: [
      {
        titulo: '16 ou 23 municípios só por terra?',
        origem: 'Contradição dentro do PDF do Deslocamento (página 1 e regra "Escolha do modal")',
        oQueDiz:
          'O relatório diz que 16 municípios vão só por terra por decisão da gestão. Mas o grupo que ele lista (Ceará, Paraíba, Afrânio, Lagoa Grande, Petrolina e Filadélfia) soma 23: 17 do Ceará, 2 da Paraíba e 4 avulsos.',
        prototipo: 'Marca os 23 do grupo listado como "só por terra, por decisão da gestão".',
        paraDecidir: 'Quais são os 16? Ou o número certo é 23?',
        decidido: { numero: 53, resposta: 'Valem os 23 municípios por terra da lista do relatório.' },
      },
      {
        titulo: 'Craíbas-AL: Longo ou Muito longo?',
        origem: 'Contradição dentro do PDF do Deslocamento (lista de municípios × limite das faixas)',
        oQueDiz:
          'Craíbas-AL tem 18h00 de ida e volta e o relatório a põe em "Muito longo". Pelo limite do próprio relatório (Longo até 18h), seria "Longo", como Cairu-BA e Indianópolis-MG, que também têm 18h00.',
        prototipo:
          'Craíbas-AL fica em "Longo", pelo limite do próprio relatório (18h00, como Cairu-BA e Indianópolis-MG). A correção fica registrada no roteiro que lê o relatório, para não voltar quando ele for lido de novo.',
        paraDecidir: 'Craíbas-AL é Longo ou Muito longo?',
        decidido: { numero: 54, resposta: 'Craíbas-AL é "Longo" (18h00, pelo limite do próprio relatório).' },
      },
      {
        titulo: 'Mediana: coluna Ida (17h45) ou coluna Ida e volta (17h48)?',
        origem: 'Diferença dentro do PDF do Deslocamento (página 1 × tabela de municípios)',
        oQueDiz:
          'A página 1 informa a mediana de 17h45 de ida e volta. O relatório calcula a mediana pela coluna Ida e dobra: dá exatamente 17h45. Com a coluna Ida e volta da mesma tabela, que o relatório arredondou à parte, a mediana dá 17h47min30s, que arredonda para 17h48.',
        prototipo:
          'O ICA usa 17h45 (a coluna Ida dobrada, o número do relatório), marcado como estimado, para o município sem localidade definida, e as telas mostram só esse número.',
        paraDecidir: 'Qual coluna o ICA usa para o município sem localidade: a Ida dobrada (17h45, como o relatório) ou a Ida e volta (17h48)?',
        decidido: { numero: 55, resposta: 'O tempo do meio é 17h45, o número do relatório.' },
      },
      {
        titulo: 'Amigos do Bem: em que município e estado?',
        origem: 'Lacuna do PDF do Deslocamento (lista de projetos)',
        oQueDiz: 'O relatório lista o projeto Amigos do Bem sem município e, por isso, sem tempo de deslocamento.',
        prototipo:
          'Segue o Aprender Sistema: o Amigos do Bem não tem um município fixo, e cada local de formação é uma linha de município. No protótipo, os locais (simulados) são Mauriti-CE, Santana do Ipanema-AL e Petrolina-PE. O tempo é o do local no relatório. Mauriti-CE não está no relatório (ver o ponto "Local de formação conhecido que não está no relatório", abaixo).',
        paraDecidir: 'Em que município e estado fica o Amigos do Bem? Que tempo de referência ele usa?',
        decidido: {
          numero: 56,
          resposta: 'Amigos do Bem segue o sistema: o local é o de cada formação (pode ser em AL, CE ou PE).',
        },
      },
      {
        titulo: 'Amigos do Bem no ICA: como o protótipo contou',
        origem: 'Leitura do protótipo ao aplicar a decisão 56',
        oQueDiz: 'O tempo do Amigos do Bem é o do local de cada formação, que pode ser em AL, CE ou PE (decisão 56).',
        prototipo:
          'Na carga do coordenador, cada local de formação conta como um município: entra na contagem de municípios e de frentes e soma uma ida e volta no deslocamento, como qualquer outro município da carteira. A exceção é o local que não está no relatório (Mauriti-CE): entra com o tempo do meio (ver o ponto abaixo).',
        paraDecidir: 'Cada local de formação do Amigos do Bem conta como um município na carga do coordenador?',
      },
      // Rodada 3 de revisão: a decisão 55 respondeu pelo município sem localidade; o local conhecido ficou sem resposta.
      {
        titulo: 'Local de formação conhecido que não está no relatório: que tempo usar?',
        origem: 'Leitura do protótipo: decisões 55 e 56 (o tempo do meio; o Amigos do Bem usa o local de cada formação)',
        oQueDiz:
          'A pergunta 40 era sobre o município sem localidade definida, como um projeto novo ainda sem local, e a resposta foi o tempo do meio, 17h45 (decisão 55). A decisão 56 diz que o tempo do Amigos do Bem depende do local de cada formação. Nenhuma das duas diz que tempo usar quando o local é conhecido, mas não está no relatório.',
        prototipo:
          'Mauriti-CE, um local (simulado) do Amigos do Bem, não está no relatório. O protótipo usa para ele o tempo do meio, 17h45, marcado como estimado, como para o município sem localidade.',
        paraDecidir:
          'Para o local conhecido que não está no relatório, vale o tempo do meio até alguém calcular o tempo real?',
        decidido: {
          fonte: 'Segue o documento (Requisitos ICA p.2)',
          resposta:
            'O Requisitos do ICA (p.2) trata o caso do Amigos do Bem: o tempo de deslocamento usa a mediana de ida e volta de todos os municípios, com a marca visível de valor estimado. Vale o tempo do meio, 17h45, até alguém calcular o tempo real.',
        },
      },
    ],
  },
  {
    id: 'tema-integra',
    titulo: 'A Integra e as outras ferramentas',
    pontos: [
      {
        titulo: 'Que outras ferramentas entram na Integra',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz: 'Os gerentes já usam outras ferramentas, como o Formar, o Avaliar e a frequência.',
        prototipo:
          'A Integra tem 7 cartões: ICA, Semáforo, MOBILIZA, DFF, Formar, Avaliar e Tríade (em breve). DFF, Formar e Avaliar são atalhos que abrem a plataforma em outra aba. A frequência e a ferramenta do formador ainda não têm endereço no sistema e ficam de fora por enquanto. Desde 03/12/2026, quem não abre o ICA (a Diretoria) vê 6: o cartão do ICA some. Desde 04/12/2026, a Diretoria abre o ICA, como a Líder do NFP, e vê os 7.',
        paraDecidir: 'Quais entram, e em que ordem?',
        decidido: {
          numero: 84,
          resposta:
            'Outras ferramentas (Formar, Avaliar, frequência, ferramenta do formador) entram só como botões de atalho para as plataformas delas, como a DFF. Por agora, só Formar e Avaliar.',
        },
      },
      {
        titulo: 'Como avaliar a parte subjetiva da avaliação do gestor',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz: 'A avaliação do gestor tem uma parte objetiva (prazos e entregas) e uma subjetiva (qualidade das entregas).',
        prototipo:
          'A Avaliação do Coordenador agora se chama Tríade (decisão 86). Ela fica para depois do ICA e do Semáforo; o cartão aparece como "em breve".',
        paraDecidir: 'Notas, conceitos ou indicadores?',
        decidido: {
          numero: 88,
          resposta:
            'A parte subjetiva da gerência na Tríade usa só os 4 níveis: a marcação de cada indicador. A avaliação completa de um coordenador é vista pela gestora dele e pela SPE (decisão 89).',
        },
      },
      {
        titulo: 'Filtrar na DFF os formadores que cada coordenador acompanhou',
        origem: 'Ponto em aberto da reunião de 23/11',
        oQueDiz: 'A ideia é mandar o link da avaliação só para os formadores que cada coordenador acompanhou.',
        prototipo: 'Não entra nesta entrega: a DFF abre no link atual, em outra aba.',
        paraDecidir: 'A DFF registra quem acompanhou quem? Se sim, o Aprender Sistema pode ler esse vínculo.',
        decidido: {
          numero: 93,
          resposta:
            'A DFF fica à parte, com um botão na Integra, até migrar para dentro do sistema (decisão 92). A lista de formadores de cada coordenador vem da DFF, e a gerente confirma, acrescenta ou tira, com registro de quem mudou.',
        },
      },
      {
        titulo: 'Observação de formação: registrada no Semáforo ou feita na DFF?',
        origem: 'O PDF do Semáforo (coleta 6 e seção 9) e o cartão da DFF na Integra diziam coisas diferentes',
        oQueDiz:
          'Pelo PDF do Semáforo, a gestora pedagógica registra as observações de formação num formulário do sistema, e elas vão para o PDI do coordenador na Plataforma DFF. Até 02/12, o cartão da DFF, na página da Integra, dizia que a observação de formação era feita lá. O d3 diz que ela nasce no Semáforo e vai para o PDI (p3, p6, p8 e p20).',
        prototipo:
          'Desde o plano de 02/12 (pergunta 3), a observação nasce no sistema, como no d3 (p3 e p8): a gestora pedagógica a registra na Tela 6 (Observações), e ela iria como insumo para o PDI do coordenador na Plataforma DFF; na demonstração, nada é enviado. A Ficha do município (aba Observações) mostra, só para leitura, as observações já feitas no município, com a data. A devolutiva ao coordenador, como a trimestral, vai para o bloco "Devolutivas recebidas" de "Resultados dos meus municípios" (D21, aprovada em 03/12), com o texto dela.',
        // A decisão 94 (registrada na DFF, lida pelo Aprender Sistema) caiu no plano de 02/12, pergunta 3.
        paraDecidir:
          'Confirmar: a observação nasce no sistema (Tela 6) e vai como insumo para o PDI na Plataforma DFF, como no plano de 02/12 (pergunta 3)?',
        decidido: {
          fonte: 'Segue o documento (d3 p3, p6, p8 e p20)',
          resposta:
            'A observação nasce no Semáforo: a gestora pedagógica a registra (Tela 6), e ela vai como insumo para o PDI do coordenador na Plataforma DFF.',
        },
      },
    ],
  },
  {
    // Releitura do d3 (04/12, D5): o que é de desenho e de demonstração fica longe das regras.
    id: 'tema-desenho-demonstracao',
    titulo: 'Desenho e demonstração',
    pontos: [
      {
        titulo: 'Telas sem desenho no PDF',
        origem: 'Os menus do V3 levam a telas que o PDF não desenha',
        oQueDiz:
          'Sete telas estão nos menus ou nos links e não têm desenho: Tarefas, Municípios, Minhas ocorrências, Relatórios do ciclo, Resultados dos meus municípios, Plano de ação e Ler devolutiva.',
        prototipo:
          'Cada uma fica marcada como "sem desenho no PDF" e vai ser montada só com as peças do desenho (as mesmas tabelas, pílulas e filtros). Tarefas já chegou, com a marca "Sem desenho no PDF" no topo: é a tabela da Tela 3 com os municípios do perfil (a gestora de referência vê só a carteira dela, e os filtros só oferecem o que há nela; a SPE e a gestora pedagógica, todos), os filtros no topo e a ação de cada perfil (as gestoras registram; a SPE cancela com justificativa). Na versão real, a gestora pedagógica registra só nos municípios dos projetos e coordenadores sob a gestão dela e consulta os outros (d3 p4); a demonstração não faz esse recorte. A observação de formação se registra inteira na Tela 6; na tela Tarefas, ela também se conclui no diálogo, com a evidência "observação registrada" (d3 p14). Relatórios do ciclo já chegou: é a zona 4 da Tela 6 com todos os ciclos do ano (pedagogica/relatorios). Municípios já chegou: é o modo Lista da Tela 5, com a mesma tabela. Minhas ocorrências já está montada (PR I). O Plano de ação é um cadastro próprio (Desenho V3, p. 5 e 15): a data de pactuação e as ações, cada uma com o responsável e o prazo; as gestoras de referência e pedagógica cadastram, e o cadastro conclui a tarefa "Plano de ação pactuado" ("Plano cadastrado", p. 14). Tarefas ganhou a coluna "Evidência que conclui" (p. 14), a partir de 1200 px; abaixo disso, ela vai no cartão e no diálogo de "Registrar". Embaixo da lista, a tela mostra a referência do d3 p14: "Resposta a cada cor: motor de tarefas", com a situação da tarefa e as 5 regras do motor (as 3 primeiras com o selo de sugestão), e os prazos e as reuniões da Tela 11. Cancelar um acompanhamento quinzenal encerra só aquele: no vermelho, nasce o seguinte, 15 dias depois do prazo dele (regra 4). O plano de ação mostra as ações numa tabela (Ações, Responsável, Prazo), com a data de pactuação na linha de cima. Resultados dos meus municípios já chegou (X-05): a forma da antiga v3 p. 8, zona 3, com o resultado juntado da pesquisa (com menos de 3 respostas, nada aparece, para ninguém adivinhar quem respondeu) e o bloco "Devolutivas recebidas", com a devolutiva da observação de formação e a trimestral (D21). Registros do ciclo também chegou (X-08): a tabela dos registros do ciclo do relatório, filtrável por município e família, aberta pelos números da Tela 7.3. A antiga "Ler devolutiva" virou o bloco de Resultados (D21), e o endereço dela leva para lá.',
        paraDecidir: 'Validar cada uma quando chegar, sem um desenho para comparar.',
      },
      {
        titulo: 'Telas 7.0 e 7.2: o que o protótipo fez sem desenho',
        origem: 'Interfaces v4, p. 10; Interfaces v6, p. 8 (07/12); Desenho V3, p. 7, 15 e 19; decisões D19 a D27 de 03/12',
        oQueDiz:
          'O desenho de 07/12 refez a Tela 7.0, com o 1º contato e a reunião de articulação. Na Tela 7.2, só a ficha A (formação) e a B (feedback) têm desenho. O desenho mostra a 7.2 com uma atividade "prevista para hoje" e diz que cada pessoa só vê a etapa que é sua.',
        prototipo:
          'As fichas C (acompanhamento) e D (avaliação) não têm desenho no PDF: seguem a forma da ficha A, uma etapa do cartão por vez, com a data, uma evidência e "Houve ocorrência?". A Tela 7.0 segue o desenho de 07/12, com formulários próprios; a ficha E da 7.2 continua a anterior. Quando nada está previsto para hoje, a caixa mostra a atividade atrasada ("Atrasada · era para dd/mm") ou a próxima ("Próxima · dd/mm"). O formador registra a formação e a compilação do acompanhamento; o coordenador, o resto, com a inserção do professor(a) da rede (D20); o feedback é só do coordenador. A gestora de referência abre a 7.0 pela lista Tarefas (D27): antes do 1º contato, pela tarefa "1º contato com a SME (5 dias úteis)", com prazo e situação; depois, pelo bloco "Início em município novo", que fica fora da tabela e da planilha. Na 7.0, o coordenador e a gestora de referência registram o 1º contato e a reunião de articulação, que gera o plano; a gestora cria a data do alinhamento, e o coordenador a confirma (E-4). A gestora pedagógica só consulta a 7.0 (d3 p4: V nas datas-âncora). A SPE e a gestora operacional editam as datas-âncora (d3 p4, "E, V"): na 7.0, elas informam a data do alinhamento, como a gestora de referência, e o coordenador confirma. A ocorrência marcada numa ficha entra no fluxo único com a origem "ficha do coordenador" e avisa a gestora de referência (D26). Nas fichas A, C e D, a evidência é obrigatória. Sem desenho também: o botão "Escolher outra atividade" embaixo do Salvar das fichas A, C e D (volta ao passo 1, para a tela não virar beco sem saída) e o campo "Atividade", que só aparece quando a ficha é aberta pela família e há mais de uma atividade dela; aberta por uma atividade ("Registrar esta" ou o "Registrar" da 7.1), a ficha segue o celular 2 do desenho, sem a escolha. O "Registrar" da 7.1 numa etapa que não é do perfil (a compilação, do formador) abre o passo 1 com um aviso. A porta do formador é a 7.2 (D19): quem abre a 7.2 pelo endereço, ou recarrega a página (F5) nela, entra como Formador, com as famílias A e C; o coordenador chega à 7.2 pelo menu ou pela 7.1. Trocar o "Ver como" recomeça a 7.2 no passo 1. O 1º contato: o Interfaces v6, p. 8 (07/12), diz que o(a) coordenador(a) ou o(a) gestor(a) de referência registram.',
        paraDecidir:
          'Validar as fichas C e D e a caixa do "previsto" quando nada está marcado para hoje: o PDF não as desenha. A ficha E da Tela 7.2 deve ficar igual à Tela 7.0 nova?',
      },
      {
        titulo: 'Município novo e atividade de hoje na demonstração',
        origem: 'D27 de 03/12; desenho de 07/12 (p. 8 e p. 12): o "coordenador informado" vem do registro na Tela 8 (na demonstração, o exemplo já vem pronto)',
        oQueDiz: 'O desenho da Tela 7.0 mostra um município novo na carteira, com a data em que o coordenador foi informado pela Gerência de Relacionamento (Tela 8) e as ações 1 e 2 já feitas.',
        prototipo:
          'Na demonstração, a coordenadora da porta (a mesma da 7.1) recebe Campo Largo-PR (projeto TEMA): os materiais chegaram em 23/11, as boas-vindas e o aviso a ela são de 02/12, e o alinhamento de 04/12, marcado pela gestora de referência, já está confirmado; o 1º contato com a SME é o "fazer agora", e o aviso está no sino dela. A atividade de estudo de Canarana-BA ficou para hoje, para a Tela 7.2 abrir com uma atividade prevista: o desenho mostra a 4ª formação remota, mas nenhuma formação numerada remota da coordenadora cai no ciclo atual, e trazer uma de um ciclo fechado mudaria um ciclo já publicado. O projeto TEMA de Campo Largo existe só no Semáforo: no ICA, a carteira da coordenadora continua com 9 municípios, e no Semáforo, com 10. O plano gerado usa as datas do plano de referência (a 1ª formação 20 dias úteis depois do alinhamento; a 2ª, 30 depois da 1ª), com os feriados nacionais e do Ceará: por isso o 10/03 do desenho daria a 1ª formação em 10/04, e não em 08/04. O 2º semestre começa na 1ª semana útil de agosto depois da última ação do 1º semestre: com o início em sala em dezembro, ele vai para agosto do ano seguinte; com o início em sala em julho ou agosto, para agosto do outro ano, para o 2º acompanhamento não vir antes do 1º. Com a atividade de hoje, a 7.1 mostra Canarana-BA fora do verde (1 de 2), ao lado dos três municípios da história do Ciclo 4. As fichas C e D usam a mesma história da 7.1: a visita atrasada do 2º acompanhamento de Guarapuava-PR e a inserção da avaliação de Bom Jesus da Lapa-BA (o coordenador registra pelo professor(a) da rede, D20), e a compilação do acompanhamento de Mandaguari-PR, para o formador. O desenho mostra a 7.2 só com os celulares, sem a barra; a demonstração mantém a barra com o menu (o "Registrar" do coordenador leva a ela, e ela é a porta do formador, D19), e a faixa "Registrar · Ciclo N · dia D" fica dentro de cada celular. Na Tela 4, a satisfação por coordenador e por projeto do ciclo fechado não conta Campo Largo para a coordenadora nem para o TEMA, que chegaram lá depois. Um município da carteira desde antes não abre a 7.0 como "novo": ela mostra só o início em andamento (ou o que terminou neste ciclo). Os prazos validados do plano entram com o motor das ações.',
        paraDecidir:
          'O projeto novo de Campo Largo entra também no ICA, para as duas carteiras ficarem iguais? A 7.2 fica com a barra e o menu, ou só com os celulares, como no desenho (aí o formador e o coordenador precisam de outro caminho de volta)?',
      },
      {
        titulo: 'Tela 11: a contagem do vermelho depois dos 4 campos (D13)',
        origem: 'O desenho V3 (p. 12) × a decisão D13 da especificação de fidelidade',
        oQueDiz:
          'O desenho põe os prazos do vermelho num campo só ("48 h · 5 · 15 · 30"), na coluna Valor, e a contagem na coluna Contagem. A D13 separa o campo em 4, cada um com a sua unidade, na mesma linha.',
        prototipo:
          'Os 4 campos do vermelho ficam numa linha a partir de 768 px: só cabem porque, nessa linha, a célula do Valor e a da Contagem viram uma só, e a contagem ("Contagem: horas corridas · dias corridos", com o selo "sugestão"; o desenho diz só "dias corridos") vem logo depois dos campos, e não na coluna Contagem do desenho; no celular, ficam em duas linhas de dois. Com erro, as mensagens dos 4 vão numa linha própria, embaixo deles.',
        paraDecidir: 'A contagem do vermelho logo depois dos 4 campos, para eles caberem numa linha (D13), pode ficar?',
      },
      {
        titulo: 'Tela 5: onde o protótipo saiu do desenho',
        origem: 'Especificação de fidelidade de 02/12, seção 4.2 (sem rolagem horizontal) e T5-10 (nome sem quebra no meio)',
        oQueDiz:
          'O desenho da Tela 5 (p. 6) põe 6 quadros por linha no mosaico, com os encontros de balanço e "Mudaram de cor" ao lado, a 1024 e a 1280 px, e os filtros numa linha só.',
        prototipo:
          'Com os nomes reais, 6 quadros por linha e as zonas ao lado dão quadros de 102 px a 1280 px, e 18 dos 24 primeiros nomes quebram no meio da palavra ("Horizont/e-CE"), o que a T5-10 proíbe. O mosaico põe tantos quadros quantos cabem com o nome inteiro, até os 6 do desenho: 3 por linha a 1024 px, 4 a 1280, 5 a 1440 e 6 entre ~1545 e 1699 px; a partir de 1700 px a coluna "Como ler esta tela" vai para o lado e o mosaico volta a 4 (5 a 1800 e 6 a 1920). As listas Gestora de referência, Coordenador e Projeto têm, no computador, a largura de "Todas ▾", como no desenho (fechada, a lista corta o fim de um nome longo; aberta, mostra o nome inteiro): os filtros ficam numa linha só a 1920 px, com o Como ler ao lado, e em 2 linhas de 1024 a ~1900 px. No modo Lista, a tabela mostra 24 linhas e "ver todos", como o mosaico, e os encontros de balanço e "Mudaram de cor" vêm logo abaixo; a tela Municípios mostra a lista inteira. A zona 4 mostra os 3 primeiros que faltam e o link "ver os N que faltam", que o desenho não tem (ele mostra 2 e nenhum link). O motivo no quadro tem 2 casas ("NPS 5,80"), pela decisão 30; o desenho mostra 1. Os encontros de balanço anual são os do ano de hoje (2026), também com um ciclo de 2025 escolhido no filtro.',
        paraDecidir:
          'Escolher: (a) como está, com as zonas 4 e 5 ao lado e 4 quadros por linha a 1280 px; ou (b) as zonas 4 e 5 abaixo do mosaico, lado a lado, como no modo Lista, e 6 quadros por linha a 1280 px. A 1024 px há um meio-termo: a coluna das zonas mais estreita dá 4 quadros por linha sem nome quebrado, mas em "Mudaram de cor" as pílulas descem para baixo do nome.',
      },
      {
        titulo: 'Tela 9: registro da reunião de escuta',
        origem: 'Desenho V3 (p. 10), o d3 (p5, p7 e p19) e o plano de 02/12 (I3)',
        oQueDiz:
          'No desenho, a Z1 vem logo abaixo da barra verde, com o município da reunião. Na Z5, "vale o confirmado": os números confirmados com o município valem no lugar dos do relatório (I3 do plano, "somando os coordenadores do município"). Na matriz do d3 (p5), a gestora de referência registra e edita ("C, E, V") a ata e o momento reservado.',
        prototipo:
          'Acima da Z1 há um seletor "Município", fora do desenho, só com a carteira da gestora: a que vem do painel dela ou, sem ela, a da ata mais urgente. Pelo menu "Registrar", a tela abre como na p10: uma reunião nova, com a data de hoje, no primeiro município da carteira sem reunião esperando a ata nem reunião nos últimos 30 dias (a reunião é uma por vez, como em "Marcar a reunião"); o município com reunião nos últimos 30 dias, escolhido no seletor ou vindo pelo endereço, abre essa reunião, só para leitura, com a data a partir da qual a próxima entra. A reunião marcada abre pelo "Atas a registrar". O "Registrar reunião de escuta" do painel da gestora (N20) leva a carteira dela no endereço, e o "Atas a registrar" (N24) leva o município da ata mais urgente da carteira dela. A SPE, a Líder do NFP e a gestora pedagógica leem a tela sem registrar (d3 p5): chegam pelas abas "Escutas" e "Momento reservado" da Ficha do município (a pedagógica, só pela aba "Escutas", e também pelo "Ver" da tela Tarefas), e o "voltar" do navegador não as troca pela gestora; quem abre o endereço direto entra como a gestora. Desde 04/12, a gestora que abre pelo endereço um município que não é da carteira dela lê a tela sem registrar e sem a aba do momento reservado. O confirmado vale pelos relatórios que a reunião viu (os do rascunho, quando ele volta); os que chegam depois da ata somam. Registradas, a ata e o momento reservado ficam só para leitura. O momento reservado registrado depois do dia da reunião entra, com o aviso do atraso. A ata e o momento reservado só entram aqui: saíram da tela do relatório mensal. Na Z5, a 1024 px, com o menu lateral, a coluna do cartão é estreita (78 px para os rótulos) e os 4 rótulos do cronograma quebram em duas linhas, também "Visitas previstas" e "Visitas realizadas"; o desenho (i4 p13) só quebra as Formações (exceção da seção 4.2): presos numa linha, a tabela passava da borda do cartão. De 1280 px em diante, as visitas ficam numa linha, como no desenho. Com o espaçamento de texto da WCAG 1.4.12, as palavras da tabela podem partir, e a tabela fica dentro do cartão. Pendência: editar a ata e o momento reservado (d3 p5, "C, E, V") e o resumo antes de enviar (d3 p19, 10.7) entram na versão real; hoje a Tela 9 registra direto (D22). Pendência: o d3 (p7) pede o registro do momento reservado no mesmo dia da reunião; a demonstração ainda aceita com atraso, com o aviso.',
        paraDecidir: 'O seletor de município fica (só com a carteira da gestora) ou sai?',
      },
      {
        titulo: 'O Comitê da demonstração começa pela metade',
        origem: 'Revisão do PR E (03/12): com o Comitê começando do zero, o "Publicar Semáforo" em lote só acende depois de 87 confirmações',
        oQueDiz:
          'O desenho da Tela 1 mostra o Comitê ordinário no meio do trabalho: "42 de 60 cores confirmadas", com o "Publicar Semáforo" ainda desligado.',
        prototipo:
          'A demonstração abre em "80 de 88 cores confirmadas": a cor sugerida já vem confirmada, menos nos cartões que aparecem ao abrir (os 3 primeiros de cada cor, sem o selo "confirmada", como no desenho), no topo da fila (quem espera o Comitê, quem mudou de cor, quem está em recuperação e quem tem tarefa vencida ou vencendo hoje) e em quem já tem a cor publicada no ciclo. Faltam 8: Ibaretama-CE, Mucambo-CE, Maringá-PR, Sobral-CE, Candeias-BA, Balsa Nova-PR, Barra Velha-SC e Barreira-CE. Confirmados os oito, o "Publicar Semáforo" acende e publica o ciclo inteiro. Os cartões confirmados atrás do "+ N municípios" mostram o selo "confirmada", e a decisão deles diz "Já confirmada neste Comitê".',
        paraDecidir: 'Fica assim, para mostrar a publicação na reunião de 21/12, ou o Comitê começa do zero ("1 de 88", só com a cor que o extraordinário de 02/12 já publicou para Horizonte-CE)?',
      },
      {
        titulo: 'A decisão embaixo das colunas no tablet',
        origem: 'Revisão de acessibilidade do PR E (03/12): a especificação de fidelidade (4.2) põe a zona 6 abaixo das 3 colunas a 768 px',
        oQueDiz: 'A 768 px, a especificação pede as 3 colunas lado a lado e a decisão (zona 6) abaixo delas.',
        prototipo:
          'Até uns 865 px de largura (o iPad em pé, por exemplo), a decisão fica no fim das colunas. Com a coluna verde aberta, escolher um cartão leva a página uns 4.000 px para baixo, até a decisão, e "Confirmar cor" devolve o foco ao cartão. Acima dessa largura, a decisão fica presa ao lado e a página não pula.',
        paraDecidir: 'Fica assim, ou, até essa largura, a decisão abre logo abaixo do cartão, como no celular (uma coluna só a 768 px)?',
      },
      {
        titulo: 'Onde a SPE marca a data do Comitê ordinário',
        origem: 'Revisão do PR E (03/12): o desenho da Tela 1 não tem esse campo',
        oQueDiz:
          'A decisão 40 diz que o Comitê ordinário se reúne em data marcada pela SPE a cada ciclo. O desenho da Tela 1 mostra só o selo "Comitê ordinário", sem a data e sem lugar para marcá-la.',
        prototipo:
          'A tela nova do Comitê segue o desenho: o selo diz "Comitê ordinário", sem a data, e saiu o bloco "Datas do Comitê", em que a SPE marcava a data. Nos dados simulados, o ordinário do ciclo atual continua marcado para 08/01/2027.',
        paraDecidir:
          'Onde a SPE marca a data: num botão "Marcar data do Comitê" ao lado do selo, na Tela 1, ou no calendário dos ciclos, na Administração (Tela 11)?',
      },
      {
        titulo: 'Tela 4 · Indicadores para a SPE',
        origem: 'Desenho V3 (p. 5) e d3 10.5 (p18 e p19); decisões D9 e D10 do plano de 02/12',
        oQueDiz:
          'O PDF de telas desenha 3 zonas: as 4 metas, a satisfação média com o agrupamento e as cores da rede por ciclo, cada gráfico com "Ver tabela", os filtros e "Exportar: PDF · planilha". O d3 (p19) cita mais dois indicadores que o PDF de telas não desenha: a convergência entre pesquisa e ocorrências e a distribuição do ICA.',
        prototipo:
          'A tela segue o desenho, com o segundo seletor "Média | NPS" (D9) e a convergência e o ICA como zonas 4 e 5, no mesmo padrão (D10). Os vermelhos com plano de ação ganham o "ver os N", com o link de cada nome para a Ficha (d3 p19: "número (x de y) com a lista"). A média e o NPS aparecem com duas casas, como manda o d3 (p9) e a decisão 30; o desenho mostra uma. Só a SPE e a Gerente Operacional abrem a tela (d3 p17 e p18: "Público: SPE"). O filtro "Período" abre no último ciclo fechado (na demonstração, o já publicado), como o desenho; o desenho abre no Ciclo 4 · 2026 publicado e mostra C1 a C4 na zona 3, mas no calendário de 75 dias o Ciclo 4 · 2026 está aberto em 07/12 (vai até 02/01/2027): a tela abre no Ciclo 3 · 2026, e a zona 3 tem 3 barras (C1 a C3); o ciclo aberto aparece como "(aberto)", e nele a cor é a sugerida, como no Comitê, com a marca "a publicar". Como a pesquisa é do município (S10), cada grupo junta as respostas no prazo dos municípios em que ele está, e o filtro Projeto recorta os municípios. Com filtros que não deixam nenhum município, a tela diz isso no lugar das zonas. Com os 4 ciclos por ano (B2), as contagens da zona 3 ficam em linha ("72 · 14 · 2"), como no desenho. Na demonstração, a tela abre quase toda verde: a satisfação por coordenador, por gestora e por projeto sai toda verde, porque cada grupo junta vários municípios, e só por município aparecem o âmbar e o vermelho; o desenho mostra coordenadores em âmbar e em vermelho. Com a nota de 1 a 4 (B1), a satisfação por coordenador fica toda verde no ciclo que abre (de 3,55 a 3,77 no Ciclo 3 · 2026); o âmbar por coordenador aparece no Ciclo 1 · 2026 (Joelma Furtado, 3,22), e o vermelho por coordenador, como no desenho, pede uma história nova nos dados. Na zona 1, o ciclo publicado (Ciclo 3 · 2026) abre com as 4 metas atingidas, e o ciclo aberto também (a taxa de resposta, em 43%, fica com o selo neutro enquanto a pesquisa está aberta); fora da meta ficam as reuniões de escuta do Ciclo 2 · 2026 (99%) e as do Ciclo 2 · 2025 (0%: os dados simulados só têm reuniões a partir de setembro de 2025). O B1 e o B2 não mudam as reuniões de escuta nem os planos do vermelho: se a tela tiver de abrir com âmbar na zona 1, como no desenho, é uma história nova nos dados. A escala é a de 1 a 4 do B1 (verde ≥ 3,25 · amarelo ≥ 2,5); a legenda e o seletor seguem os parâmetros. Na demonstração, a Líder entra pela Tela 5, como no menu do desenho.',
        paraDecidir:
          'A tela abre no último ciclo fechado (Ciclo 3 · 2026, 3 barras na zona 3) ou no ciclo aberto (Ciclo 4 · 2026, com a cor só sugerida e as 4 barras do desenho)?',
      },
      {
        titulo: 'Ficha do município: a comparação dos cartões segue a cor ou o número?',
        origem: 'Desenho V3, p. 3 (zona 3): o selo cinza de cada indicador',
        oQueDiz:
          'Cada cartão compara com o ciclo anterior num selo cinza ("era 3,8", "= era 91%"). O desenho não diz a regra: marca mudança na média que foi de 3,8 a 3,0 (as duas no amarelo) e "=" no cronograma que foi de 91% a 92%.',
        prototipo:
          'A seta compara a cor do indicador com a do ciclo anterior: ▼ quando a cor piorou, ▲ quando melhorou e "=" quando a cor ficou a mesma, mesmo que o número tenha mudado (uma média que cai sem sair do amarelo aparece com "=").',
        paraDecidir:
          'Vale a cor, como está, ou o número? Pelo número, a seta aparece sempre que o valor com 2 casas muda: a média, o NPS e o cronograma pioram quando caem, e as ocorrências, quando sobem. A resposta à pesquisa continua pela cor.',
      },
      {
        titulo: 'Ficha do município: a Descrição das ocorrências e as abas em telas estreitas',
        origem: 'Desenho V3, p. 3 (zona 4) e especificação de fidelidade de 02/12, seção 4.2',
        oQueDiz: 'A tabela de Ocorrências tem 6 colunas (Data, Origem, Tipo, Descrição, Status e Resposta), e as 6 abas ficam numa linha.',
        prototipo:
          'As 6 colunas aparecem de cerca de 1125 px em diante (com o menu lateral recolhido; aberto, de 1280 px em diante). Na linha, a Descrição fica em até 2 linhas, e o texto inteiro vai para o "+" da linha: numa coluna estreita, ela ia a 7 linhas, e o desenho tem 1. O "+" fica dentro da célula da Descrição, logo depois do texto, e não numa coluna própria de 40 px, que o desenho não tem: a 1280 px a Descrição passou de 133 para 173 px. Exceção medida: o "+" aparece para todos os perfis sempre que a Descrição está na linha, mesmo quando o texto cabe inteiro (a 1600 e a 1920 px, por exemplo, e aí o detalhe repete o texto da linha), e mostra o texto inteiro; o desenho não tem essa coluna para a SPE e a Líder (sem o "+", o texto cortado ficaria sem acesso). Abaixo de cerca de 1125 px, a Descrição não cabe sem partir palavra (ficaria com 73 px a 1024) e vai para o "+" da linha (exceção da seção 4.2). As 6 abas ficam numa linha de 1280 px em diante; a 1024 px, em duas. No PDF ("Exportar ficha"), a Descrição e os Encaminhamentos das escutas vão sempre.',
        paraDecidir: 'Confirmar na prévia.',
      },
      {
        titulo: 'Semáforo: o "Como ler esta tela" ao lado a partir de 1700 px',
        origem: 'Especificação de fidelidade de 02/12 (G8 e D1: "a partir de ~1600 px") e desenho V3, p. 7 e p. 15',
        oQueDiz:
          'O "Como ler esta tela" fica numa coluna à direita a partir de ~1600 px. Na Tela 6 e na Tela 11, a Z4 e a Z5 ficam à direita da Z2 e da Z3, e a barra verde fica numa linha.',
        prototipo:
          'A coluna do "Como ler" abre a partir de 1700 px, e não a 1600. Com o menu lateral do sistema, a 1600 px ela deixava o painel com ~925 px, menos que a 1280: na Tela 11 e na Tela 6 a Z4 e a Z5 desciam para baixo da Z3, a barra verde da Tela 6 quebrava em 2 linhas e a Descrição saía da tabela da Ficha. De 1600 a 1699 px, o "Como ler" fica fechado embaixo do painel, como abaixo de 1600, e as zonas ficam no arranjo do desenho. Na Tela 11, as colunas das 3 cores ficam na largura da pílula, e o nome de cada indicador fica em até 2 linhas de 1280 px em diante.',
        paraDecidir: 'Aceitar 1700 px, ou manter 1600 px com o painel mais estreito?',
      },
      {
        titulo: 'Semáforo: o botão "Dar feedback" em cima do fim das zonas',
        origem: 'Revisão da prévia de 04/12 (fora do desenho: o botão é do sistema, não da Integra)',
        oQueDiz: 'O desenho não tem o botão "Dar feedback"; nenhuma zona fica coberta.',
        prototipo:
          'O botão fixo "Dar feedback", no canto de baixo à direita, cobre o fim da última zona quando ela chega ao pé da tela: a 1280 x 900 px, "pesquisa aberta até 15/12" no 5º cartão da Z3 da Ficha e "Confirme ou corrija com o município" na Z5 da Tela 9. Rolando a página, o texto aparece. Na decisão presa da Tela 1, já não cobre.',
        paraDecidir: 'Dar ao fim das telas da Integra um espaço do tamanho do botão, ou levar o botão para o canto de baixo à esquerda nas telas da Integra?',
      },
      {
        titulo: 'Tela 11: o título em 2 linhas para a caixa da pergunta ficar à direita',
        origem: 'Desenho V3, p. 15 (cabeçalho), e revisão da prévia de 04/12',
        oQueDiz:
          'O título "Administração · parâmetros do Semáforo" fica numa linha, com a caixa "Pergunta que a tela responde" à direita.',
        prototipo:
          'O título ("Configurações · parâmetros do Semáforo") vai a 2 linhas a 1280 e a 1440 px, para a caixa ficar à direita, como na Tela 9 (T9-01). Nas outras telas, o título fica numa linha e a caixa encolhe para caber ao lado.',
        paraDecidir: 'Manter a caixa sempre à direita com o título em 2 linhas, ou o título numa linha com a caixa embaixo dele a 1280 e a 1440 px?',
      },
      {
        titulo: 'Tela 6: onde o protótipo saiu do desenho',
        origem: 'Especificação de fidelidade de 02/12, seção 4.2 (sem rolagem horizontal) e WCAG',
        oQueDiz:
          'O desenho põe a Z2 e a Z3 à esquerda e a Z4 e a Z5 à direita, e não marca os campos obrigatórios. A Z5 não tem "Registrar".',
        prototipo:
          'Abaixo de 1200 px, a direita desce para baixo da esquerda (com a Z4 e a Z5 lado a lado de 992 px para cima): com o menu lateral do sistema, a 1024 px a coluna "Por que observar" ficava com 61 px e partia as palavras. É a mesma exceção mínima da A6 do Comitê. Abaixo de 768 px, cada linha da Z2 vira um cartão com os mesmos rótulos. A Z1 e a Z2 ficam soltas no painel, sem cartão em volta, como no desenho. Na Z1, os cartões de número têm um pouco menos de espaço dos lados que no desenho, para "observações feitas no semestre" e os municípios ficarem em 2 linhas a 1280 px, como no desenho; a prévia do Indicador 3 fica em 3, como lá. Na Z2, o nome do coordenador fica numa linha só; só de 1280 a 1314 px, com o menu lateral, a coluna da esquerda fica estreita e o nome quebra em duas linhas (1280 px é a largura da foto ao lado do desenho). Dá para pôr o nome numa linha também ali (tabela compacta), mas o "Por que observar" sobe de 3 para 5 linhas: o protótipo ficou com o nome em duas linhas, e o dono escolhe. Com a fonte do navegador maior que a padrão ("Grande" ou "Muito grande"), a Z2 vira cartões, como no celular: a tabela não cabia e o prazo ficava embaixo do "Observar". A Z3 tem a lista "Município" quando o coordenador tem mais de um município em alerta, ou mais de um município na amostra; o desenho não tem esse campo. O registro diz quais campos são obrigatórios, e o motivo da reabertura também. A coluna da direita tem no mínimo 296 px: a 1280 px, com o menu lateral, o título "Relatórios do ciclo · Ciclo 3" quebrava em duas linhas. Com essa largura, a linha do prazo da Z4 quebra antes da data ("(26/10)" na linha de baixo), a 1280 px; no desenho é uma linha só. Na Z4, o "Reabrir" fica embaixo do nome, para o nome e o selo caberem numa linha, e o não enviado de outro ciclo entra com o ciclo; "Ver todos os ciclos" leva aos Relatórios do ciclo. A Z5 não tem o "Registrar" de cada linha: ele fica na tela Tarefas, e a Z5 tem o link "Tarefas".',
        paraDecidir: 'Confirmar na prévia.',
      },
      {
        titulo: 'Na demonstração, o relatório do Ciclo 3 da coordenadora da porta está vencido',
        origem: 'Interfaces v4 (Tela 7.1, zona 6, e Tela 7.3); revisão das telas do coordenador de 04/12',
        oQueDiz:
          'O desenho da 7.3 (i4 p11) mostra o selo amarelo "Enviar até 26/10 · faltam 4 dias úteis" e o "Rascunho do sistema"; o da 7.1 (i4 p09) mostra, na zona 6, "Abre para conferência em 19/10", com o botão desabilitado.',
        prototipo:
          'A coordenadora da porta é a mesma do relatório "não enviado" da Tela 6. Com hoje em 07/12, o Ciclo 3 · 2026 já passou do prazo (26/10): a 7.3 abre a conferência com o selo vermelho "prazo vencido", e a zona 6 da 7.1 avisa "Relatório do Ciclo 3 · 2026 aguarda envio · prazo vencido em 26/10", com o botão ativo. O selo amarelo "faltam N dias úteis" só apareceria entre 20/10 e 26/10.',
        paraDecidir:
          '(a) Manter: a 7.3 mostra a conferência com o selo vermelho, e a zona 6 da 7.1, o aviso. (b) Trocar a coordenadora da porta por uma das quatro que enviaram: a zona 6 da 7.1 fica igual ao desenho (botão desabilitado, "abre para conferência em 02/01"), mas a 7.3 abre já como "enviado", só para leitura. Qual das duas?',
      },
    ],
  },
];

// ---------------------------------------------------------------- 3. de onde virá cada dado

type Onde = 'aprender' | 'dff' | 'logistica' | 'falta';

const ONDE: Record<Onde, { nome: string; fundo: string; texto: string }> = {
  aprender: { nome: 'Aprender Sistema', fundo: '#E3F0EC', texto: BRAND_COLORS.primaryDark },
  dff: { nome: 'DFF', fundo: '#EDE7F6', texto: '#4A2A7A' },
  logistica: { nome: 'Logística e FRV, quando migrarem', fundo: '#DCEBFA', texto: '#0B4A80' },
  falta: { nome: 'Não existe ainda: precisa ser cadastrado', fundo: '#FFF0C2', texto: '#6B4A00' },
};

interface Dado {
  dado: string;
  onde: Onde[];
  detalhe: string;
}

// Texto para a gestão: os nomes que a pessoa vê nas telas do sistema. O mapa técnico (para quem trocar
// a fonte simulada pela API) é: município = Municipio; coleção = ProjetoGeral; o que cada município recebe
// e o coordenador de cada um = PlanoFormacoes (.coordenadores); gerência e equipe = Gerencia e
// EquipeGerencia; professores e alunos = DATRegistro.professor_qtde e .aluno_qtde; cronograma =
// Solicitacao e Formacao. Ver `dados/tipos.ts`.
const DADOS_ICA: Dado[] = [
  { dado: 'Município (nome e UF)', onde: ['aprender'], detalhe: 'Cadastro de municípios do Aprender Sistema.' },
  {
    dado: 'Coleções e frentes',
    onde: ['aprender', 'falta'],
    detalhe:
      'As coleções já estão cadastradas; o que cada município recebe está no Plano Anual (menu Controle). Cada ano de cada coleção é uma frente (decisão 59), e os anos de cada coleção ainda não estão no cadastro.',
  },
  {
    dado: 'Coordenador de cada projeto',
    onde: ['aprender'],
    detalhe:
      'O coordenador de cada projeto do município no Plano Anual e a equipe de cada gerência. Um município pode ter projetos de coordenadores diferentes. A carteira é mantida pela Gerente Operacional; na ausência dela, a SPE registra (decisão 58).',
  },
  {
    dado: 'Coordenador: atuação e gestora pedagógica',
    onde: ['aprender'],
    detalhe:
      'A gerência e a equipe dela. A atuação (Alfabetização + EI, AMMA, Educação Infantil) precisa ser conferida no cadastro. O vínculo de cada coordenador com a sua gestora é mantido pela Gerente Operacional (decisão 64).',
  },
  {
    dado: 'Professores em formação',
    onde: ['aprender'],
    detalhe: 'A quantidade de professores por segmento nos Registros de Turmas do DAT. A quantidade de alunos serve para conferir valor improvável.',
  },
  { dado: 'Turmas de formação', onde: ['falta'], detalhe: 'Hoje não há contagem de turmas no sistema.' },
  {
    dado: 'Município ativo ou inativo',
    onde: ['aprender'],
    detalhe:
      'A caixa "Município ativo" em Cadastros > Municípios (03/12). O inativo fica na carteira e não conta no ICA. Ainda não há a data da mudança nem o motivo.',
  },
  {
    dado: 'Gestora de referência',
    onde: ['falta'],
    detalhe:
      'Função nova, combinada em 23/11. É o mesmo cadastro para o ICA e o Semáforo. A Gerente Operacional monta a lista, e a SPE aprova a troca (decisão 61).',
  },
  {
    dado: 'Tempo de deslocamento',
    onde: ['falta'],
    detalhe:
      'O mesmo tempo do bloco MOBILIZA, abaixo: hoje vem do relatório de deslocamento (92 municípios), que é o que o protótipo usa. Na versão real, fica no cadastro de municípios do sistema e o ICA lê de lá; o MOBILIZA e a tela de viagens viram um módulo só (decisão 29).',
  },
  {
    dado: 'Pesos, versões e remanejamentos',
    onde: ['falta'],
    detalhe:
      'Registro novo no Aprender Sistema, com autor, data e valor anterior (trilha de auditoria). O remanejamento guarda também a data em que passa a valer, escolhida pela SPE (decisão 71).',
  },
];

const DADOS_SEMAFORO: Dado[] = [
  {
    dado: 'Pesquisa do articulador',
    onde: ['falta'],
    detalhe:
      'Os 6 itens (de 1 a 4), a nota de recomendação sobre a parceria e se respondeu no prazo: uma por articulador do município. Na versão real, link sem login, um por articulador; no protótipo, a gestora gera os links e o QR Code simulados ("Enviar pesquisa do ciclo") e a Tela 10 abre cada um. As respostas aparecem na aba Pesquisas da Ficha.',
  },
  {
    dado: 'Cronograma cumprido',
    onde: ['aprender'],
    detalhe: 'Formações previstas e realizadas: as solicitações de formação e os acompanhamentos que já estão no sistema.',
  },
  {
    dado: 'Visitas previstas e realizadas',
    onde: ['logistica'],
    detalhe: 'O pedido de viagem da FRV, quando migrar, diz que visitas aconteceram; a ficha C da visita vem pré-preenchida com ele, e o coordenador completa o registro (D22).',
  },
  {
    dado: 'Registros do coordenador e relatório do ciclo',
    onde: ['falta'],
    detalhe:
      'Formulários novos: o registro de cada atividade no dia (fichas A a E; a A vem pré-preenchida com o evento do Aprender Sistema, D22) e o relatório do ciclo, um por coordenador, município e ciclo, montado pelo sistema a partir deles. O coordenador só escreve sobre o que não foi realizado; depois do envio, só a gestora pedagógica reabre, e a reabertura fica guardada.',
  },
  {
    dado: 'Ocorrências',
    onde: ['falta'],
    detalhe: 'Registro do comercial e do relacionamento, num fluxo único, com a data e hora do registro e da resposta ao município.',
  },
  {
    dado: 'Início dos 32 passos (materiais e boas-vindas)',
    onde: ['falta'],
    detalhe:
      'A ordem de fornecimento, a entrega dos materiais, as boas-vindas e o coordenador, registrados pelo Relacionamento e Comercial na Tela 8. É esse registro que abre o município na Tela 7.0 do coordenador.',
  },
  {
    dado: 'Reunião de escuta',
    onde: ['falta'],
    detalhe:
      'A data marcada e, depois, a ata (até 5 dias úteis após a reunião): participantes, pauta, encaminhamentos e os números do cronograma confirmados com o município, que valem no lugar dos do relatório. O momento reservado, confidencial, é registrado à parte, no dia da reunião.',
  },
  {
    dado: 'Datas do Comitê',
    onde: ['falta'],
    detalhe: 'A data do Comitê ordinário, marcada pela SPE a cada ciclo, e o Comitê extraordinário, quando a SPE convoca.',
  },
  {
    dado: 'Observação de formação',
    onde: ['aprender'],
    detalhe:
      'Registrada pela gestora pedagógica na Tela 6 do Semáforo; vai como insumo para o PDI do coordenador na Plataforma DFF (plano de 02/12, pergunta 3). A Ficha do município (aba Observações) mostra as observações já feitas no município, só para leitura; a devolutiva vai para o bloco "Devolutivas recebidas" de "Resultados dos meus municípios" (D21, 03/12).',
  },
  {
    dado: 'Vínculo formador × coordenador',
    onde: ['dff'],
    detalhe:
      'Para a Tríade: a lista de formadores de cada coordenador vem da DFF, e a gerente confirma, acrescenta ou tira, com registro de quem mudou (decisão 93).',
  },
  {
    dado: 'Coleções, coordenadores e gestora do município',
    onde: ['aprender', 'falta'],
    detalhe: 'Coleções e coordenadores vêm do Aprender Sistema; a gestora de referência ainda precisa ser cadastrada.',
  },
];

const DADOS_DESLOCAMENTO: Dado[] = [
  {
    dado: 'Tempo de referência de cada município',
    onde: ['falta'],
    detalhe:
      'Hoje vem do relatório de deslocamento (92 municípios), que é o que o protótipo usa. Na versão real, fica no cadastro de municípios do sistema, e o ICA, a Logística e a FRV leem desse cadastro: ninguém guarda uma cópia.',
  },
  {
    dado: 'Viagens registradas',
    onde: ['aprender'],
    detalhe:
      'A tela de viagens do sistema já registra as viagens de cada pessoa. Na versão real, o MOBILIZA e a tela de viagens viram um módulo só (decisão 29), e a tela mostra o tempo esperado ao lado do registrado.',
  },
];

// ---------------------------------------------------------------- 4. para quem vai cada resultado

interface Destino {
  resultado: string;
  vaiPara: string;
}

const DESTINOS: Destino[] = [
  {
    resultado: 'ICA de cada coordenador',
    vaiPara:
      'Painéis do ICA na Integra; a Tela 4 do Semáforo, Indicadores para a SPE (distribuição do ICA, meta entre 70 e 130); e, pelo Aprender Sistema, os outros módulos que precisarem.',
  },
  {
    resultado: 'Remanejamento aplicado',
    vaiPara:
      'Volta para a carteira no Aprender Sistema (Plano Anual), o mesmo cadastro que as outras telas usam. Não fica uma cópia na Integra.',
  },
  {
    resultado: 'Cor do Semáforo',
    vaiPara:
      'Comitê de Satisfação Municipal e quem age em cada cor, com as tarefas e os prazos: a gestora de referência; no amarelo, também os coordenadores dos projetos; no vermelho, também a gestora pedagógica. Pelo Aprender Sistema, os outros módulos, como o comercial e o relacionamento. Os avisos chegam no sistema e por e-mail institucional (decisão 83).',
  },
  {
    resultado: 'Resposta do articulador',
    vaiPara: 'Semáforo e Tríade, a avaliação do coordenador, ao mesmo tempo (combinado em 23/11).',
  },
  {
    resultado: 'Observação de formação e relatório de visita',
    vaiPara:
      'A observação nasce no sistema (Tela 6) e vai como insumo para o PDI do coordenador na Plataforma DFF (plano de 02/12, pergunta 3). O relatório de visita vai para o PDI (PDF do Semáforo, seção 9).',
  },
  {
    resultado: 'Tempo de deslocamento de cada município',
    vaiPara:
      'Componente "Tempo de deslocamento" do ICA, somado por coordenador; a tela de viagens, com o tempo esperado ao lado do registrado; e, quando migrarem, a Logística e a FRV.',
  },
];

// ---------------------------------------------------------------- tela

const PARTES = [
  { id: 'validar-pontos', titulo: 'Sugestões e pontos em aberto' },
  { id: 'validar-quem-ve', titulo: 'Quem vê o quê na versão real' },
  { id: 'validar-origem', titulo: 'De onde virá cada dado' },
  { id: 'validar-destino', titulo: 'Para quem vai cada resultado' },
] as const;

const CARTAO = 'rounded border border-[#8c8c8c] p-3';

function CartaoPonto({ p }: { p: Ponto }): JSX.Element {
  return (
    <article className={CARTAO}>
      <Title level={4} style={{ fontSize: 16, marginBottom: 4 }}>
        {p.titulo}
      </Title>
      <p className="mb-2 text-sm italic">{p.origem}</p>
      <dl className="m-0 grid gap-y-1">
        <dt className="font-semibold">O que dizem</dt>
        <dd className="m-0 mb-1">{p.oQueDiz}</dd>
        <dt className="font-semibold">Como o protótipo resolveu por enquanto</dt>
        <dd className="m-0 mb-1">{p.prototipo}</dd>
        <dt className="font-semibold">Para decidir</dt>
        <dd className="m-0">{p.paraDecidir}</dd>
      </dl>
    </article>
  );
}

/** Os temas só com os cartões em aberto; o tema sem nenhum não aparece. */
function TemasDosPontos(): JSX.Element {
  return (
    <>
      {TEMAS.map((tema) => {
        const pontos = tema.pontos.filter((p) => p.decidido === undefined);
        if (pontos.length === 0) return null;
        return (
          <section key={tema.id} aria-labelledby={tema.id} className="mt-6">
            <Title level={3} id={tema.id} style={{ fontSize: 18 }}>
              {tema.titulo}
            </Title>
            <div className="grid gap-3">
              {pontos.map((p) => (
                <CartaoPonto key={p.titulo} p={p} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function Etiqueta({ onde }: { onde: Onde }): JSX.Element {
  const o = ONDE[onde];
  return (
    <span className="inline-block rounded px-2 py-0.5 text-sm font-semibold" style={{ background: o.fundo, color: o.texto }}>
      {o.nome}
    </span>
  );
}

function ListaDeDados({ titulo, id, dados }: { titulo: string; id: string; dados: Dado[] }): JSX.Element {
  return (
    <section aria-labelledby={id} className="mt-6">
      <Title level={3} id={id} style={{ fontSize: 18 }}>
        {titulo}
      </Title>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {dados.map((d) => (
          <li key={d.dado} className={CARTAO}>
            <Title level={4} style={{ fontSize: 16, marginBottom: 4 }}>
              {d.dado}
            </Title>
            <span className="mb-2 flex flex-wrap gap-2">
              {d.onde.map((o) => (
                <Etiqueta key={o} onde={o} />
              ))}
            </span>
            <p className="m-0">{d.detalhe}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- 2. quem vê o quê (matriz)

/** Cor de cada ação; a ação vai sempre escrita ao lado. */
const COR_ACAO: Record<Acao | 'aberta', { fundo: string; texto: string }> = {
  ve: { fundo: '#E3F0EC', texto: BRAND_COLORS.primaryDark },
  propoe: { fundo: '#DCEBFA', texto: '#0B4A80' },
  aplica: { fundo: '#EDE7F6', texto: '#4A2A7A' },
  registra: { fundo: '#FCE8DB', texto: '#7A3410' },
  nada: { fundo: '#F2F2F2', texto: '#4D4D4D' },
  aberta: { fundo: '#FFF0C2', texto: '#6B4A00' },
};

const LEGENDA: { chave: Acao | 'aberta'; nome: string; significa: string }[] = [
  { chave: 've', nome: ACOES.ve, significa: 'abre a tela e consulta.' },
  { chave: 'propoe', nome: ACOES.propoe, significa: 'sugere uma mudança, que outra pessoa aplica.' },
  { chave: 'aplica', nome: ACOES.aplica, significa: 'confirma e grava a mudança.' },
  { chave: 'registra', nome: ACOES.registra, significa: 'preenche e envia informação.' },
  { chave: 'nada', nome: ACOES.nada, significa: 'não abre a tela.' },
  { chave: 'aberta', nome: 'Em aberto', significa: 'depende de uma pergunta para o dia 21 (lista abaixo dos cartões).' },
];

const MODULOS: Modulo[] = ['ICA', 'Semáforo', 'MOBILIZA', 'DFF'];

const BORDA_CARGO = 'border-0 border-t border-solid border-[#d9d9d9]';

function Selo({ cor, children }: { cor: Acao | 'aberta'; children: string }): JSX.Element {
  const c = COR_ACAO[cor];
  return (
    <span className="inline-block rounded px-2 py-0.5 text-sm font-semibold" style={{ background: c.fundo, color: c.texto }}>
      {children}
    </span>
  );
}

function CelulaQuemVe({ celula }: { celula: Celula }): JSX.Element {
  return (
    <span className="flex flex-col items-start gap-1">
      {celula.faz !== undefined && <Selo cor={celula.faz}>{ACOES[celula.faz]}</Selo>}
      {celula.aberta !== undefined && <Selo cor="aberta">{`Em aberto (${celula.aberta})`}</Selo>}
      {celula.nota !== undefined && <span>{celula.nota}</span>}
      {celula.decisao !== undefined && <span className="text-xs">(decisão {celula.decisao})</span>}
    </span>
  );
}

/**
 * A matriz cargos × telas em cartões: um por tela, agrupados por módulo, com cada cargo escrito ao lado do que ele
 * faz. Como tabela, as 9 colunas pediam pelo menos 1168 px e rolavam para o lado em qualquer largura desta página.
 */
function MatrizQuemVe(): JSX.Element {
  return (
    <section aria-labelledby="quem-ve-legenda">
      <Title level={3} id="quem-ve-legenda" style={{ fontSize: 18 }}>
        Quem faz o quê em cada tela, na versão real
      </Title>
      {MODULOS.map((modulo, i) => (
        <section key={modulo} aria-labelledby={`quem-ve-modulo-${i}`} className="mt-4">
          <Title level={4} id={`quem-ve-modulo-${i}`} style={{ fontSize: 16 }}>
            {modulo}
          </Title>
          <ul className="m-0 grid list-none gap-3 p-0">
            {TELAS.filter((t) => QUEM_VE[t].modulo === modulo).map((t) => (
              <li key={t} className={CARTAO}>
                <Title level={5} style={{ fontSize: 16, marginBottom: 8 }}>
                  {QUEM_VE[t].titulo}
                </Title>
                <dl className="m-0 grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
                  {PAPEIS.map((p) => (
                    <div key={p.chave} className={`${BORDA_CARGO} pt-2`}>
                      <dt className="font-semibold">{p.nome}</dt>
                      <dd className="m-0 mt-1 text-sm">
                        <CelulaQuemVe celula={QUEM_VE[t].quem[p.chave]} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

/** As telas da matriz em que a pergunta aparece. */
function telasDaPergunta(id: string): string[] {
  return TELAS.filter((t) => PAPEIS.some((p) => QUEM_VE[t].quem[p.chave].aberta === id)).map(
    (t) => `${QUEM_VE[t].titulo} (${QUEM_VE[t].modulo})`,
  );
}

function QuemVeOQue(): JSX.Element {
  return (
    <>
      <p>
        No protótipo, quem entra na Integra vê tudo (decisão de 24/11). Na versão real, cada cargo verá só o que é
        seu. Os cartões abaixo, um por tela, mostram o que os documentos de requisitos, a reunião de 23/11 e as
        decisões do dono já dizem. O que está marcado <strong>Em aberto</strong> é para decidir no dia 21. Os cargos têm
        os nomes da decisão 87; nos textos e nos alertas, a &ldquo;gestora pedagógica&rdquo; de um coordenador é a
        Gerente Pedagógica dele.
      </p>
      <p>
        Exceção desde 03/12/2026: o ICA já tem trava de verdade no protótipo. Abrem o ICA a SPE, as 5 gerentes da
        Superintendência e os superusuários; as Configurações do ICA e o Comparativo, só a SPE e os superusuários. Desde
        07/12, os cartões do ICA abaixo mantêm a Líder do NFP, com acesso aos dados (documento do ICA).
        A Diretoria segue a Líder do NFP: abre o ICA, não abre Pesos, Comparativo nem Configurações (decisão do dono de 04/12).
      </p>
      <p>
        Também desde 03/12/2026, cada ferramenta tem a sua página Configurações, último item do menu, que só a SPE e os
        superusuários abrem: as do ICA (pesos e faixas), as do Semáforo (a antiga Administração, Tela 11) e as do
        MOBILIZA (só leitura). Na versão real, as do Semáforo são também da Gerente Operacional (07/12).
      </p>
      <ul className="m-0 mb-4 grid list-none gap-1 p-0" aria-label="O que quer dizer cada palavra dos cartões">
        {LEGENDA.map((l) => (
          <li key={l.chave}>
            <Selo cor={l.chave}>{l.nome}</Selo> {l.significa}
          </li>
        ))}
      </ul>
      <MatrizQuemVe />
      <p className="mt-3">
        O Comitê de Satisfação Municipal não é um cargo: são a SPE, a Gerente Operacional e as Gerentes Pedagógicas
        juntas. Sem conta no sistema, por link: articuladores e secretários municipais respondem à pesquisa; o
        formador responde à Tríade sem se identificar. O Relacionamento e o Comercial registram ocorrências com
        login, na Tela 8 (a decisão 22 caiu no plano de 02/12).
      </p>

      <section aria-labelledby="quem-ve-decidido" className="mt-6">
        <Title level={3} id="quem-ve-decidido" style={{ fontSize: 18 }}>
          Já decidido
        </Title>
        <p>
          Inclui as respostas do dono de 25/11 e 26/11 (decisões 30 a 93; a 94 caiu no plano de 02/12).
        </p>
        <ul className="m-0 grid list-none gap-3 p-0">
          {DECIDIDO.map((d) => (
            <li key={d.numero} className={CARTAO}>
              <Selo cor="ve">{`Decidido (decisão ${d.numero})`}</Selo>
              <p className="m-0 mt-1">{d.texto}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="quem-ve-aberto" className="mt-6">
        <Title level={3} id="quem-ve-aberto" style={{ fontSize: 18 }}>
          Em aberto — decidir no dia 21
        </Title>
        <ul className="m-0 grid list-none gap-3 p-0">
          {PERGUNTAS_EM_ABERTO.map((p) => {
            const telas = telasDaPergunta(p.id);
            return (
              <li key={p.id} className={CARTAO}>
                <Selo cor="aberta">{`${p.rotulo}: em aberto — decidir no dia 21`}</Selo>
                <p className="m-0 mt-1 font-semibold">{p.pergunta}</p>
                {p.porque !== undefined && <p className="m-0 mt-1">{p.porque}</p>}
                {telas.length > 0 && <p className="m-0 mt-1 text-sm">Nos cartões: {telas.join(', ')}.</p>}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

export default function ParaValidarPage(): JSX.Element {
  return (
    <section aria-labelledby="integra-titulo-tela" className="max-w-5xl">
      <Title level={1} id="integra-titulo-tela" style={{ fontSize: 26, marginBottom: 8 }}>
        Para validar no dia 21
      </Title>
      <p>
        Pauta da reunião de validação de 21/12/2026 (era 07/12; a demonstração continua com o &ldquo;hoje&rdquo; de
        07/12/2026). Aqui estão os itens marcados como <strong>sugestão</strong> nos documentos de requisitos do ICA e do
        Semáforo (não estavam na primeira proposta), os pontos que ficaram em aberto na reunião de 23/11 e os lugares em
        que os documentos não fecham a conta ou se contradizem. Para cada um, o que o protótipo fez por enquanto e o que
        falta decidir. O que já tem resposta saiu da pauta.
      </p>
      <p>
        As páginas citadas como &ldquo;d3 pN&rdquo; são do Desenho da Plataforma V3 do Semáforo (03/12/2026), o gabarito
        desta pauta; &ldquo;i4 pN&rdquo; e &ldquo;Interfaces v4&rdquo; são do PDF de telas.
      </p>
      <p className="mb-4">
        <Link to="/integra">Voltar para a Integra</Link>
      </p>

      <nav aria-label="Nesta página" className="mb-6 print:hidden">
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
          {PARTES.map((p) => (
            <li key={p.id}>
              <a href={`#${p.id}`}>{p.titulo}</a>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby={PARTES[0].id}>
        <Title level={2} id={PARTES[0].id} style={{ fontSize: 22 }}>
          {PARTES[0].titulo}
        </Title>
        <p>Só o que o Desenho da Plataforma V3 deixa em aberto e o que o dono ainda não decidiu.</p>
        <TemasDosPontos />
      </section>

      <section aria-labelledby={PARTES[1].id} className="mt-10">
        <Title level={2} id={PARTES[1].id} style={{ fontSize: 22 }}>
          {PARTES[1].titulo}
        </Title>
        <QuemVeOQue />
      </section>

      <section aria-labelledby={PARTES[2].id} className="mt-10">
        <Title level={2} id={PARTES[2].id} style={{ fontSize: 22 }}>
          {PARTES[2].titulo}
        </Title>
        <p>
          O Aprender Sistema junta os dados de todos os módulos e entrega para as ferramentas: nenhuma ferramenta tem
          cadastro próprio. O protótipo usa dados simulados com o mesmo formato do cadastro real, para que trocar o
          simulado pelo real seja só trocar a fonte. Abaixo, onde cada dado está hoje. Os marcados &ldquo;Não existe
          ainda&rdquo; são a lista do que precisa ser cadastrado para a versão real.
        </p>
        <ListaDeDados titulo="ICA" id="validar-origem-ica" dados={DADOS_ICA} />
        <ListaDeDados titulo="Semáforo" id="validar-origem-semaforo" dados={DADOS_SEMAFORO} />
        <ListaDeDados titulo="MOBILIZA" id="validar-origem-deslocamento" dados={DADOS_DESLOCAMENTO} />
      </section>

      <section aria-labelledby={PARTES[3].id} className="mt-10">
        <Title level={2} id={PARTES[3].id} style={{ fontSize: 22 }}>
          {PARTES[3].titulo}
        </Title>
        <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
          {DESTINOS.map((d) => (
            <li key={d.resultado} className={CARTAO}>
              <Title level={3} style={{ fontSize: 16, marginBottom: 4 }}>
                {d.resultado}
              </Title>
              <p className="m-0">
                <strong>Vai para:</strong> {d.vaiPara}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
