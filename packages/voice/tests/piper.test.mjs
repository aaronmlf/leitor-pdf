import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { PiperVoiceEngine } from '../src/piper.ts'

const originalWorker = globalThis.Worker
const originalAudio = globalThis.Audio

afterEach(() => {
  if (originalWorker === undefined) delete globalThis.Worker
  else globalThis.Worker = originalWorker
  if (originalAudio === undefined) delete globalThis.Audio
  else globalThis.Audio = originalAudio
})

function setup(playback, cache) {
  globalThis.Worker = class {}
  globalThis.Audio = class {}
  const requests = []
  const worker = {
    postMessage(message) {
      requests.push(message)
      queueMicrotask(() => worker.onmessage({data:{type:'synthDone',requestId:message.requestId,wav:new ArrayBuffer(48)}}))
    },
    terminate() {},
  }
  return {engine:new PiperVoiceEngine({createWorker:()=>worker,playback,cache}),requests}
}

test('novo cache de fonemas não reutiliza áudio sintetizado com tabela global', async () => {
  const reads = [], writes = [], played = []
  const cache = {
    async get(key) { reads.push(key);return key.includes('model-phonemes-v2') ? null : new Blob(['antigo']) },
    async put(key, blob) { writes.push([key,blob]) },
  }
  const {engine, requests} = setup({async play(blob){played.push(blob)},stop(){}},cache)
  let ended = false
  await engine.speak('Olá! Esta é uma amostra.',{rate:1,voiceId:'pt_BR-edresson-low',onEnd:()=>{ended=true}})
  assert.equal(requests.length,1)
  assert.equal(played[0].size,48)
  assert.match(reads[0],/^pt_BR-edresson-low:model-phonemes-v2:/)
  assert.equal(writes[0][0],reads[0])
  assert.equal(ended,true)
})

test('transporte nativo recebe velocidade e início, cancelamento suprime fim natural', async () => {
  let finish, began = false, ended = false
  const {engine} = setup({
    async play(blob,options){assert.equal(options.rate,1.5);options.onStart();await new Promise(resolve=>{finish=resolve})},
    stop(){finish?.()},
  })
  const speaking = engine.speak('Texto inédito.',{rate:1.5,voiceId:'pt_BR-edresson-low',onStart:()=>{began=true},onEnd:()=>{ended=true}})
  for(let tries=0;tries<10&&!finish;tries++)await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(began,true)
  engine.stop()
  await speaking
  assert.equal(ended,false)
})
