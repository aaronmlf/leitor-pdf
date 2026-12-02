import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { SystemVoiceEngine } from '../src/system.ts'

const originalWindow = globalThis.window
const originalUtterance = globalThis.SpeechSynthesisUtterance

function setup(voices) {
  const calls = []
  const synth = {
    voices,
    getVoices() { return this.voices },
    cancel() {},
    speak(utterance) {
      calls.push(utterance)
      utterance.onstart?.()
      utterance.onend?.()
    },
  }
  globalThis.window = { speechSynthesis: synth }
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text }
  }
  return { engine: new SystemVoiceEngine(), synth, calls }
}

const local = { voiceURI: 'local', name: 'Local', lang: 'pt-BR', localService: true }
const remote = { voiceURI: 'remote', name: 'Remota', lang: 'pt-BR', localService: false }

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
  if (originalUtterance === undefined) delete globalThis.SpeechSynthesisUtterance
  else globalThis.SpeechSynthesisUtterance = originalUtterance
})

test('usa a voz explicitamente local com o filtro ativo', async () => {
  const { engine, calls } = setup([remote, local])
  const events = []
  await engine.speak('Texto.', {
    rate: 1, voiceId: local.voiceURI, localVoicesOnly: true,
    onStart: () => events.push('start'), onEnd: () => events.push('end'),
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].voice, local)
  assert.deepEqual(events, ['start', 'end'])
})

test('bloqueia voz remota, localidade desconhecida e voz padrão no modo local', async () => {
  for (const voiceId of ['remote', 'unknown', null]) {
    const { engine, calls } = setup([remote, { ...local, voiceURI: 'unknown', localService: undefined }])
    let error
    let ended = false
    await engine.speak('Texto.', {
      rate: 1, voiceId, localVoicesOnly: true,
      onAbort: reason => { error = reason }, onEnd: () => { ended = true },
    })
    assert.equal(calls.length, 0)
    assert.match(error, /voz local.*indisponível/i)
    assert.equal(ended, false)
  }
})

test('bloqueia a voz que desaparece depois da listagem e antes de falar', async () => {
  const { engine, synth, calls } = setup([local, remote])
  assert.equal((await engine.listVoices()).find(voice => voice.id === 'local').localService, true)
  let error
  const speaking = engine.speak('Texto.', {
    rate: 1, voiceId: 'local', localVoicesOnly: true, onAbort: reason => { error = reason },
  })
  synth.voices = [remote]
  await speaking
  assert.equal(calls.length, 0)
  assert.match(error, /voz local.*indisponível/i)
})

test('revalida localService quando a voz muda após a listagem', async () => {
  const { engine, synth, calls } = setup([local])
  await engine.listVoices()
  const speaking = engine.speak('Texto.', { rate: 1, voiceId: 'local', localVoicesOnly: true })
  synth.voices = [{ ...local, localService: false }]
  await speaking
  assert.equal(calls.length, 0)
})

test('cancelar antes da fala impede reprodução e callbacks de erro', async () => {
  const { engine, synth, calls } = setup([local])
  let aborted = false
  const speaking = engine.speak('Texto.', {
    rate: 1, voiceId: 'local', localVoicesOnly: true, onAbort: () => { aborted = true },
  })
  synth.voices = [remote]
  engine.stop()
  await speaking
  assert.equal(calls.length, 0)
  assert.equal(aborted, false)
})

test('preserva a voz padrão e a seleção remota quando o filtro está desativado', async () => {
  const { engine, calls } = setup([remote])
  await engine.speak('Padrão.', { rate: 1, voiceId: null })
  await engine.speak('Remota.', { rate: 1, voiceId: 'remote', localVoicesOnly: false })
  assert.equal(calls[0].voice, undefined)
  assert.equal(calls[1].voice, remote)
})
