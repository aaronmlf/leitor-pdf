export interface PiperModelConfig {
  audio: { sample_rate: number }
  espeak?: { voice: string }
  phoneme_type?: 'espeak' | 'text'
  phoneme_map: Record<string, string[]>
  phoneme_id_map: Record<string, number[]>
  num_symbols: number
  num_speakers: number
  inference: { noise_scale: number; length_scale: number; noise_w: number }
}

export interface PhonemizerOutput {
  phonemes: string[]
  phoneme_ids: number[]
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function scale(value: unknown, fallback: number, allowZero = true): number {
  return typeof value === 'number' && Number.isFinite(value) && (allowZero ? value >= 0 : value > 0) ? value : fallback
}

export function parsePiperConfig(value: unknown): PiperModelConfig {
  const invalid = () => new Error('A configuração desta voz Piper é inválida. Remova a voz e baixe novamente.')
  if (!object(value) || !object(value.audio) || !positiveInteger(value.audio.sample_rate) ||
      !positiveInteger(value.num_symbols) || !object(value.phoneme_id_map)) throw invalid()
  const numSymbols = value.num_symbols
  const idMap: Record<string, number[]> = Object.create(null)
  for (const [phoneme, ids] of Object.entries(value.phoneme_id_map)) {
    if ([...phoneme].length !== 1 || !Array.isArray(ids) || !ids.length ||
        !ids.every(id => Number.isSafeInteger(id) && id >= 0 && id < numSymbols)) throw invalid()
    idMap[phoneme] = ids
  }
  if (!idMap['^'] || !idMap['_'] || !idMap['$']) throw invalid()

  const phonemeMap: Record<string, string[]> = Object.create(null)
  if (value.phoneme_map !== undefined) {
    if (!object(value.phoneme_map)) throw invalid()
    for (const [phoneme, replacements] of Object.entries(value.phoneme_map)) {
      if ([...phoneme].length !== 1 || !Array.isArray(replacements) ||
          !replacements.every(replacement => typeof replacement === 'string' && [...replacement].length === 1)) throw invalid()
      phonemeMap[phoneme] = replacements
    }
  }

  const phonemeType = value.phoneme_type ?? 'espeak'
  if (phonemeType !== 'espeak' && phonemeType !== 'text') throw invalid()
  const espeak = object(value.espeak) && typeof value.espeak.voice === 'string' ? { voice: value.espeak.voice } : undefined
  if (phonemeType === 'espeak' && !espeak?.voice) throw invalid()
  const inference = object(value.inference) ? value.inference : {}
  return {
    audio: { sample_rate: value.audio.sample_rate },
    espeak,
    phoneme_type: phonemeType,
    phoneme_map: phonemeMap,
    phoneme_id_map: idMap,
    num_symbols: numSymbols,
    num_speakers: positiveInteger(value.num_speakers) ? value.num_speakers : 1,
    inference: {
      noise_scale: scale(inference.noise_scale, 0.667),
      length_scale: scale(inference.length_scale, 1, false),
      noise_w: scale(inference.noise_w, 0.8),
    },
  }
}

/** O WASM empacotado usa 0/1/2 para PAD/BOS/EOS e um ID global por codepoint. */
export function phonemeSentences(output: PhonemizerOutput): string[][] {
  const count = output.phoneme_ids.filter(id => id > 2).length
  if (count !== output.phonemes.length) throw new Error('A saída do conversor de fonemas Piper é incompatível.')
  const sentences: string[][] = []
  let phonemeIndex = 0
  let current: string[] | undefined
  for (const id of output.phoneme_ids) {
    if (!Number.isSafeInteger(id) || id < 0) throw new Error('A saída do conversor de fonemas Piper é incompatível.')
    if (id === 1) {
      if (current) throw new Error('A saída do conversor de fonemas Piper é incompatível.')
      current = []
    }
    else if (id === 2) {
      if (!current) throw new Error('A saída do conversor de fonemas Piper é incompatível.')
      if (current?.length) sentences.push(current)
      current = undefined
    } else if (id > 2) {
      const phoneme = output.phonemes[phonemeIndex++]
      if (!current || phoneme === undefined) throw new Error('A saída do conversor de fonemas Piper é incompatível.')
      current.push(phoneme)
    }
  }
  if (current || phonemeIndex !== output.phonemes.length) throw new Error('A saída do conversor de fonemas Piper está incompleta.')
  return sentences
}

/** Usa o alfabeto do modelo, incluindo mapas antigos com menos símbolos. */
export function phonemesToModelIds(phonemes: string[], config: PiperModelConfig): number[] {
  const map = config.phoneme_id_map
  const bos = map['^']!
  const pad = map['_']!
  const eos = map['$']!
  const ids = [...bos, ...pad]
  for (const phoneme of phonemes) {
    const replacements = config.phoneme_map[phoneme] ?? [phoneme]
    for (const replacement of replacements) {
      const mapped = map[replacement]
      // Piper omite fonemas ausentes no alfabeto do modelo, sem inserir PAD.
      if (mapped) ids.push(...mapped, ...pad)
    }
  }
  ids.push(...eos)
  return ids
}
