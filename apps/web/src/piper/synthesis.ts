import createPiperPhonemize from '@diffusionstudio/piper-wasm/build/piper_phonemize.js'
import * as ort from 'onnxruntime-web/wasm'
import { parsePiperConfig, phonemeSentences, phonemesToModelIds } from './model'
import type { PhonemizerOutput, PiperModelConfig } from './model'

interface WasmPaths {
  onnxWasm: string
  piperData: string
  piperWasm: string
}

let phonemizerAssets: Promise<{ wasm: Uint8Array; data: ArrayBuffer }> | undefined

function loadPhonemizerAssets(paths: WasmPaths): Promise<{ wasm: Uint8Array; data: ArrayBuffer }> {
  if (!phonemizerAssets) {
    const read = async (path: string) => {
      const response = await fetch(path)
      if (!response.ok) throw new Error('Não foi possível carregar o conversor Piper. Tente novamente.')
      return response.arrayBuffer()
    }
    phonemizerAssets = Promise.all([read(paths.piperWasm), read(paths.piperData)])
      .then(([wasm, data]) => ({ wasm: new Uint8Array(wasm), data }))
      .catch(error => { phonemizerAssets = undefined; throw error })
  }
  return phonemizerAssets
}

async function phonemize(text: string, config: PiperModelConfig, paths: WasmPaths): Promise<string[][]> {
  if (config.phoneme_type === 'text') return [[...text.normalize('NFD')]]
  const assets = await loadPhonemizerAssets(paths)
  let output: PhonemizerOutput | undefined
  let error: string | undefined
  const module = await createPiperPhonemize({
    wasmBinary: assets.wasm,
    getPreloadedPackage: () => assets.data,
    print: (line: string) => {
      const parsed = JSON.parse(line) as PhonemizerOutput
      if (!Array.isArray(parsed.phonemes) || !parsed.phonemes.every(phoneme => typeof phoneme === 'string') ||
          !Array.isArray(parsed.phoneme_ids) || !parsed.phoneme_ids.every(Number.isSafeInteger)) {
        throw new Error('O conversor Piper retornou fonemas inválidos.')
      }
      output = parsed
    },
    printErr: (line: string) => { error = line },
    locateFile: (file: string) => {
      if (file.endsWith('.wasm')) return paths.piperWasm
      if (file.endsWith('.data')) return paths.piperData
      return file
    },
  })
  const status = module.callMain(['-l', config.espeak!.voice, '--input', JSON.stringify([{ text: text.trim() }]), '--espeak_data', '/espeak-ng-data'])
  if (status || !output) throw new Error(error ? 'Não foi possível converter este texto em fonemas Piper.' : 'O Piper não retornou fonemas para este texto.')
  return phonemeSentences(output)
}

function pcmToWav(chunks: Float32Array[], sampleRate: number): Blob {
  const sampleCount = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  if (!sampleCount) throw new Error('O Piper não retornou áudio para este texto.')
  const wav = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(wav)
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index))
  }
  write(0, 'RIFF')
  view.setUint32(4, 36 + sampleCount * 2, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, sampleCount * 2, true)
  let offset = 44
  for (const chunk of chunks) {
    for (const sample of chunk) {
      const value = Math.max(-1, Math.min(1, sample))
      view.setInt16(offset, value < 0 ? value * 32768 : value * 32767, true)
      offset += 2
    }
  }
  return new Blob([wav], { type: 'audio/wav' })
}

export class PiperSynthesisSession {
  private constructor(
    private readonly model: ort.InferenceSession,
    private readonly config: PiperModelConfig,
    private readonly paths: WasmPaths,
  ) {}

  static async create(directory: FileSystemDirectoryHandle, voiceId: string, paths: WasmPaths): Promise<PiperSynthesisSession> {
    const [modelHandle, configHandle] = await Promise.all([
      directory.getFileHandle(`${voiceId}.onnx`),
      directory.getFileHandle(`${voiceId}.onnx.json`),
    ])
    const config = parsePiperConfig(JSON.parse(await (await configHandle.getFile()).text()))
    // O worker não precisa de isolamento de origem nem de threads compartilhadas.
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = paths.onnxWasm
    const model = await ort.InferenceSession.create(await (await modelHandle.getFile()).arrayBuffer(), { executionProviders: ['wasm'] })
    return new PiperSynthesisSession(model, config, paths)
  }

  async predict(text: string): Promise<Blob> {
    const sentences = await phonemize(text, this.config, this.paths)
    const chunks: Float32Array[] = []
    for (const sentence of sentences) {
      const ids = phonemesToModelIds(sentence, this.config)
      const feeds: Record<string, ort.Tensor> = {
        input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
        scales: new ort.Tensor('float32', Float32Array.of(
          this.config.inference.noise_scale,
          this.config.inference.length_scale,
          this.config.inference.noise_w,
        ), [3]),
      }
      if (this.model.inputNames.includes('sid')) feeds.sid = new ort.Tensor('int64', BigInt64Array.of(0n), [1])
      const outputs = await this.model.run(feeds)
      const output = outputs[this.model.outputNames[0] ?? 'output']
      if (!output || !(output.data instanceof Float32Array)) throw new Error('O modelo Piper retornou áudio inválido.')
      chunks.push(output.data)
    }
    return pcmToWav(chunks, this.config.audio.sample_rate)
  }

  async dispose(): Promise<void> {
    await this.model.release()
  }
}
