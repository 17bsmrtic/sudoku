// Runs in a web worker so making a puzzle never freezes the page.
import { generate } from './engine';

addEventListener('message', (event: MessageEvent<string>) => {
  postMessage(generate(event.data));
});
