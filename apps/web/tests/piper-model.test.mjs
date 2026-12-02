import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePiperConfig, phonemeSentences, phonemesToModelIds } from '../src/piper/model.ts'

function config(numSymbols, map = {}, phonemeMap = {}) {
  return parsePiperConfig({
    audio: {sample_rate:16000}, espeak: {voice:'pt-br'}, num_symbols:numSymbols,
    num_speakers:1, phoneme_id_map: {'_':[0], '^':[1], '$':[2], a:[10], o:[11], ...map},
    phoneme_map:phonemeMap, inference:{noise_scale:0.667,length_scale:1,noise_w:0.8},
  })
}

test('Edresson com 130 símbolos usa seu mapa e omite nasal ausente sem padding extra', () => {
  const model = config(130)
  const sentences = phonemeSentences({phonemes:['a','̃','o'],phoneme_ids:[1,0,42,0,141,0,43,0,2]})
  const ids = phonemesToModelIds(sentences[0], model)
  assert.deepEqual(ids,[1,0,10,0,11,0,2])
  assert(ids.every(id=>id<130))
})

test('modelo de 256 símbolos preserva nasal presente e fronteiras entre sentenças', () => {
  const model = config(256, {'̃':[141]})
  const sentences = phonemeSentences({phonemes:['a','̃','o'],phoneme_ids:[1,0,42,0,141,0,2,1,0,43,0,2]})
  assert.deepEqual(sentences,[['a','̃'],['o']])
  assert.deepEqual(sentences.map(sentence=>phonemesToModelIds(sentence,model)),[
    [1,0,10,0,141,0,2], [1,0,11,0,2],
  ])
})

test('phoneme_map não recursivo e IDs múltiplos seguem o alfabeto do modelo', () => {
  const model = config(130, {'^':[4,5],'_':[0,3],'$':[6], a:[10,12],o:[11]}, {x:['a','o'],a:['o'],z:[]})
  assert.deepEqual(phonemesToModelIds(['x','z'],model),[4,5,0,3,10,12,0,3,11,0,3,6])
})

test('recusa ID fora do modelo e saída WASM desalinhada', () => {
  assert.throws(()=>config(130, {'̃':[141]}),/configuração/)
  assert.throws(()=>phonemeSentences({phonemes:['a'],phoneme_ids:[1,0,42,0,43,0,2]}),/incompatível/)
  assert.throws(()=>phonemeSentences({phonemes:['a'],phoneme_ids:[1,0,42,0]}),/incompleta/)
  assert.throws(()=>phonemeSentences({phonemes:[],phoneme_ids:[1,1,2]}),/incompatível/)
  assert.throws(()=>phonemeSentences({phonemes:[],phoneme_ids:[2]}),/incompatível/)
  assert.throws(()=>phonemeSentences({phonemes:[],phoneme_ids:[1,-1,2]}),/incompatível/)
})

test('aceita fatores de ruído zero definidos pelo modelo', () => {
  const model = parsePiperConfig({...config(130), inference:{noise_scale:0,length_scale:1,noise_w:0}})
  assert.deepEqual(model.inference,{noise_scale:0,length_scale:1,noise_w:0})
})

test('sentença sem fonemas não inicia inferência de ruído', () => {
  assert.deepEqual(phonemeSentences({phonemes:[],phoneme_ids:[1,0,2]}),[])
})
