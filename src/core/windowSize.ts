import { isTauri } from './persistence'

export const START_WINDOW_WIDTH = 640
export const START_WINDOW_HEIGHT = 400
export const START_WINDOW_HEIGHT_WITH_RECENTS = 400
export const START_WINDOW_HEIGHT_NO_RECENTS = 400

export const START_MIN_WIDTH = 640
export const START_MIN_HEIGHT = 400

export const APP_MIN_WIDTH = 760
export const APP_MIN_HEIGHT = 500

/**
 * Calcola le dimensioni per la finestra iniziale (StartScreen),
 * identiche a quelle della splash screen (640x400).
 */
export function getStartWindowSize(): { width: number; height: number } {
  return {
    width: START_WINDOW_WIDTH,
    height: START_WINDOW_HEIGHT,
  }
}

/**
 * Calcola le dimensioni standard per la finestra principale dell'editor.
 */
export function getDefaultAppSize(): { width: number; height: number } {
  const availW = typeof window !== 'undefined' && window.screen ? window.screen.availWidth || 1280 : 1280
  const availH = typeof window !== 'undefined' && window.screen ? window.screen.availHeight || 800 : 800
  const targetW = Math.min(1360, Math.max(960, Math.round(availW * 0.88)))
  const targetH = Math.min(860, Math.max(620, Math.round(availH * 0.90)))
  return { width: targetW, height: targetH }
}

/**
 * Attende che il browser abbia completato almeno un ciclo di paint e commit
 * sul compositor nativo prima di ridimensionare la finestra.
 */
export function waitForPaintedFrame(): Promise<void> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve())
    })
  })
}

/**
 * Attende che la viewport del WebView rifletta il nuovo formato finestra,
 * evitando di montare l'editor alle vecchie dimensioni compatte.
 */
export function waitForViewportResize(
  target: 'start' | 'app',
  prevWidth: number,
  prevHeight: number,
  timeoutMs = 260,
): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()

  const matches = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    if (target === 'app') {
      if (w < APP_MIN_WIDTH || h < APP_MIN_HEIGHT) return false
      if (prevWidth < APP_MIN_WIDTH && w <= prevWidth + 40) return false
      if (prevHeight < APP_MIN_HEIGHT && h <= prevHeight + 40) return false
      return true
    }
    return w <= START_WINDOW_WIDTH + 32 && h <= START_WINDOW_HEIGHT + 32
  }

  const resolveAfterFrame = (resolve: () => void) => {
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve())
    } else {
      resolve()
    }
  }

  if (matches()) {
    return new Promise((resolve) => resolveAfterFrame(resolve))
  }

  return new Promise((resolve) => {
    let settled = false
    let rafId = 0

    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('resize', onResize)
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
      resolveAfterFrame(resolve)
    }

    const onResize = () => {
      if (matches()) finish()
    }

    const poll = () => {
      if (settled) return
      if (matches()) {
        finish()
        return
      }
      rafId = window.requestAnimationFrame(poll)
    }

    const timer = window.setTimeout(finish, timeoutMs)
    window.addEventListener('resize', onResize)
    if (typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(poll)
    }
  })
}

/**
 * Riduce la finestra alle dimensioni compatte della schermata iniziale.
 */
export async function applyStartWindowSize(): Promise<void> {
  if (!isTauri()) return
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const { LogicalSize } = await import('@tauri-apps/api/dpi')
    const { invoke } = await import('@tauri-apps/api/core')
    const win = getCurrentWindow()

    const isMax = await win.isMaximized().catch(() => false)
    if (isMax) {
      await win.unmaximize().catch(() => {})
    }

    const { width, height } = getStartWindowSize()

    // Se la finestra è già alle dimensioni compatte e non è massimizzata, evita setSize e center
    // che su Windows causano un micro-scatto per ricalcolo delle coordinate non-client
    const inner = await win.innerSize().catch(() => null)
    const factor = await win.scaleFactor().catch(() => 1)
    if (inner && !isMax) {
      const curW = Math.round(inner.width / factor)
      const curH = Math.round(inner.height / factor)
      if (Math.abs(curW - width) <= 2 && Math.abs(curH - height) <= 2) {
        await win.setMinSize(new LogicalSize(START_MIN_WIDTH, START_MIN_HEIGHT))
        return
      }
    }

    await invoke('resize_window_centered', {
      width,
      height,
      minWidth: START_MIN_WIDTH,
      minHeight: START_MIN_HEIGHT,
    })
  } catch (err) {
    console.warn('Failed to resize to start window', err)
  }
}

/**
 * Espande la finestra alle dimensioni standard per l'area di lavoro completa.
 */
export async function applyDefaultAppSize(): Promise<void> {
  if (!isTauri()) return
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const { LogicalSize } = await import('@tauri-apps/api/dpi')
    const { invoke } = await import('@tauri-apps/api/core')
    const win = getCurrentWindow()

    if (await win.isMaximized().catch(() => false)) {
      await win.setMinSize(new LogicalSize(APP_MIN_WIDTH, APP_MIN_HEIGHT))
      return
    }

    const { width, height } = getDefaultAppSize()
    await invoke('resize_window_centered', {
      width,
      height,
      minWidth: APP_MIN_WIDTH,
      minHeight: APP_MIN_HEIGHT,
    })
  } catch (err) {
    console.warn('Failed to resize to default app window', err)
  }
}

/**
 * Alterna lo stato massimizzato/ripristinato della finestra.
 */
export async function toggleWindowMaximize(): Promise<void> {
  if (!isTauri()) return
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const win = getCurrentWindow()
    const max = await win.isMaximized().catch(() => false)
    if (max) {
      await win.unmaximize()
    } else {
      await win.maximize()
    }
  } catch (err) {
    console.warn('Failed to toggle window maximize', err)
  }
}

