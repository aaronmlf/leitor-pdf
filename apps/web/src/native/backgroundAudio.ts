import { Capacitor, registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'

export type BackgroundAudioAction = 'play' | 'pause' | 'previous' | 'next'
export type BackgroundAudioInterruption = 'focus' | 'route' | 'timer'

export interface BackgroundPlaybackState {
  title: string
  subtitle?: string
  position: number
  total?: number
  status: 'playing' | 'paused' | 'buffering'
  canGoPrevious: boolean
  canGoNext: boolean
  artworkDataUrl?: string
}

interface BackgroundAudioPlugin {
  start(): Promise<{ started: boolean }>
  stop(options: { keepSession?: boolean }): Promise<void>
  updateState(state: BackgroundPlaybackState): Promise<void>
  setTimer(options: { deadline: number | null }): Promise<void>
  beginClip(options: { id: string; size: number }): Promise<void>
  appendClip(options: { id: string; base64: string }): Promise<void>
  playClip(options: { id: string; rate: number }): Promise<void>
  stopClip(options: { id: string }): Promise<void>
  addListener(event: 'audioFocusLost', listener: (event: { reason?: BackgroundAudioInterruption; deadline?: number }) => void): Promise<PluginListenerHandle>
  addListener(event: 'audioAction', listener: (event: { action: BackgroundAudioAction }) => void): Promise<PluginListenerHandle>
  addListener(event: 'clipStarted', listener: (event: { id: string }) => void): Promise<PluginListenerHandle>
}

const BackgroundAudio = registerPlugin<BackgroundAudioPlugin>('BackgroundAudio')

export function isAndroidAudio(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export function createNativePiperPlayback() {
  if (!isAndroidAudio()) return undefined

  let version = 0
  let activeId: string | null = null
  const stop = () => {
    version++
    const id = activeId
    activeId = null
    if (id) void BackgroundAudio.stopClip({ id }).catch(error => console.warn('Falha ao parar a frase', error))
  }

  const play = async (blob: Blob, options: { rate: number; onStart?: () => void }): Promise<void> => {
    stop()
    const request = version
    const id = crypto.randomUUID()
    activeId = id
    const isCurrent = () => request === version && activeId === id
    const checkCurrent = () => {
      if (!isCurrent()) throw new DOMException('Reprodução cancelada.', 'AbortError')
    }
    const listener = await BackgroundAudio.addListener('clipStarted', event => {
      if (event.id === id && isCurrent()) options.onStart?.()
    })
    try {
      checkCurrent()
      await BackgroundAudio.beginClip({ id, size: blob.size })
      const chunkSize = 96 * 1024
      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        checkCurrent()
        const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer())
        checkCurrent()
        let binary = ''
        for (let index = 0; index < bytes.length; index += 8192) {
          binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
        }
        await BackgroundAudio.appendClip({ id, base64: btoa(binary) })
      }
      checkCurrent()
      await BackgroundAudio.playClip({ id, rate: options.rate })
    } finally {
      if (activeId === id) activeId = null
      await listener.remove().catch(() => undefined)
      await BackgroundAudio.stopClip({ id }).catch(() => undefined)
    }
  }
  return { play, stop }
}

export async function startBackgroundAudio(): Promise<boolean> {
  if (!isAndroidAudio()) return true
  try {
    const { started } = await BackgroundAudio.start()
    return started
  } catch (error) {
    console.warn('Falha ao iniciar o áudio em segundo plano', error)
    return false
  }
}

export async function stopBackgroundAudio(options: { keepSession?: boolean } = {}): Promise<void> {
  if (!isAndroidAudio()) return
  try {
    await BackgroundAudio.stop(options)
  } catch (error) {
    console.warn('Falha ao parar o áudio em segundo plano', error)
  }
}

export async function publishBackgroundAudioState(state: BackgroundPlaybackState): Promise<void> {
  if (!isAndroidAudio()) return
  try {
    await BackgroundAudio.updateState(state)
  } catch (error) {
    console.warn('Falha ao atualizar os controles de mídia', error)
  }
}

export async function setBackgroundAudioTimer(deadline: number | null): Promise<void> {
  if (!isAndroidAudio()) return
  try {
    await BackgroundAudio.setTimer({ deadline })
  } catch (error) {
    console.warn('Falha ao configurar o temporizador de áudio', error)
  }
}

export async function prepareBackgroundAudioArtwork(cover: Blob | null): Promise<string | undefined> {
  if (!isAndroidAudio() || !cover) return

  const url = URL.createObjectURL(cover)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) return

    const scale = Math.min(1, 192 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) return
    context.fillStyle = '#20252a'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const thumbnail = canvas.toDataURL('image/jpeg', 0.78)
    return thumbnail.startsWith('data:image/jpeg;base64,') ? thumbnail : undefined
  } catch {
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}

function listen(register: (isActive: () => boolean) => Promise<PluginListenerHandle>): () => void {
  if (!isAndroidAudio()) return () => {}

  let active = true
  const listener = register(() => active)
  void listener.catch(error => console.warn('Falha ao acompanhar os controles de mídia', error))
  return () => {
    active = false
    void listener.then(handle => handle.remove(), () => {}).catch(error => {
      console.warn('Falha ao remover o evento de mídia', error)
    })
  }
}

export function onBackgroundAudioFocusLost(callback: (reason?: BackgroundAudioInterruption, deadline?: number) => void): () => void {
  return listen(isActive => BackgroundAudio.addListener('audioFocusLost', ({ reason, deadline }) => {
    if (isActive()) callback(reason, deadline)
  }))
}

export function onBackgroundAudioAction(callback: (action: BackgroundAudioAction) => void): () => void {
  return listen(isActive => BackgroundAudio.addListener('audioAction', ({ action }) => {
    if (isActive()) callback(action)
  }))
}
