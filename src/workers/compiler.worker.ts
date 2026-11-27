import { compile } from '../compiler/compiler'

self.addEventListener('message', (event: MessageEvent<{ source: string; run: boolean }>) => {
  try {
    self.postMessage({ result: compile(event.data.source, event.data.run) })
  } catch (error) {
    const message = error instanceof RangeError
      ? 'A estrutura do programa excedeu o limite de complexidade do compilador.'
      : 'O compilador encontrou uma falha interna.'
    self.postMessage({ error: message })
  }
})
