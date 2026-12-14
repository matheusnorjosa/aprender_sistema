/**
 * O que o navegador tem de CSS e o jsdom 31 não, para os testes lerem o estilo como o usuário vê.
 * Precisa rodar antes do primeiro import do antd; por isso é o primeiro import do setup.
 */

/*
 * 1. Sem animação. O jsdom não roda animação nem transição: nenhum `transitionend` ou `animationend`
 * chega. O rc-motion (animações do antd: Modal, ícone de carregando do Button, Tooltip, Select) decide
 * no import se o navegador anima: procura `TransitionEvent`/`AnimationEvent` na janela e as
 * propriedades `transition`/`animation` (ou com prefixo, `WebkitTransition` etc.) no estilo de um
 * elemento. No jsdom 27 a resposta era "não anima". O jsdom 31 trouxe o `TransitionEvent` e as
 * propriedades com prefixo: o rc-motion passou a esperar o fim de uma animação que nunca termina, e o
 * "loading" ficava no botão, o modal no meio da entrada e o foco sem voltar. Tirar esses nomes devolve
 * a resposta certa para o jsdom.
 */
delete (window as { TransitionEvent?: unknown }).TransitionEvent;
delete (window as { AnimationEvent?: unknown }).AnimationEvent;

// No jsdom 31 elas ficam no protótipo de `element.style` (CSSStyleProperties), não no CSSStyleDeclaration.
const estilo = Object.getPrototypeOf(document.createElement('div').style) as Record<string, unknown>;
for (const prefixo of ['Webkit', 'Moz', 'ms', 'O']) {
  for (const propriedade of ['Animation', 'Transition']) {
    delete estilo[`${prefixo}${propriedade}`];
  }
}

/*
 * 2. A borda do preflight do Tailwind (`@tailwind base` em src/index.css), que os testes não carregam.
 * Sem `border-style`, a largura calculada da borda é 0 (regra do CSS, que o jsdom 31 segue e o 27 não
 * seguia): `style={{ borderWidth: 2 }}` sairia 0 px no `getComputedStyle`, e no navegador sai 2 px.
 */
const preflight = document.createElement('style');
preflight.textContent = '*, ::before, ::after { border-width: 0; border-style: solid; }';
document.head.append(preflight);
