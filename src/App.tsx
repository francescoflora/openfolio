import { useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { TopBar } from '@/features/topbar/TopBar'
import { OperationNotice } from '@/features/topbar/OperationNotice'
import { Binder } from '@/features/binder/Binder'
import { Editor } from '@/features/editor/Editor'
import { Corkboard } from '@/features/corkboard/Corkboard'
import { Outline } from '@/features/outline/Outline'
import { Inspector } from '@/features/inspector/Inspector'
import { StatusBar } from '@/features/statusbar/StatusBar'
import { StartScreen } from '@/features/start/StartScreen'
import { SplashScreen } from '@/features/splash/SplashScreen'
import { useProject } from '@/store/useProject'
import { useUpdater } from '@/store/useUpdater'
import { hasStoredLanguage, isTauri } from '@/core/persistence'
import {
  applyDefaultAppSize,
  applyStartWindowSize,
  waitForPaintedFrame,
  waitForViewportResize,
} from '@/core/windowSize'
import { uiText } from '@/core/i18n'
import type { Language } from '@/core/types'
import logo from '@/assets/logo.svg'

function Welcome() {
  const project = useProject((s) => s.project)
  const lang = useProject((s) => s.language)
  const addScene = useProject((s) => s.addScene)
  if (!project) return null
  const title = project.settings.titlePage?.title || project.title
  const t = uiText(lang)

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 overflow-hidden bg-canvas text-center">
      <img src={logo} alt="OpenFolio" className="h-16 w-16 drop-shadow-md" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {project.mode === 'screenplay' ? t.welcomeScreenplay : t.welcomeNovel} · {t.welcomeHint}
        </p>
      </div>
      <button
        className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:opacity-90"
        onClick={() => addScene(null)}
      >
        <Plus className="h-4 w-4" /> {t.newSceneBtn}
      </button>
    </div>
  )
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true)
  const [isAppReady, setIsAppReady] = useState(false)
  const selectedId = useProject((s) => s.selectedId)
  const hasProject = useProject((s) => s.project !== null)
  const mode = useProject((s) => s.project?.mode)
  const theme = useProject((s) => s.theme)

  useEffect(() => {
    const s = useProject.getState()
    s.setTheme(s.theme)
  }, [])

  useEffect(() => {
    if (!isTauri()) return
    const canvas =
      getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() ||
      (theme === 'dark' ? '#0f1115' : '#f6f7f9')
    void import('@tauri-apps/api/webviewWindow')
      .then(({ getCurrentWebviewWindow }) => getCurrentWebviewWindow().setBackgroundColor(canvas))
      .catch((err) => console.warn('Failed to set window background color', err))
  }, [theme])

  useEffect(() => {
    if (isTauri()) {
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
        void getCurrentWindow().show()
      })
    }
  }, [])

  useEffect(() => {
    void useUpdater.getState().check(true)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        const s = useProject.getState()
        if (!s.project) return
        e.preventDefault()
        void s.save({ saveAs: e.shiftKey })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Caricamento reale all'avvio: font tipografici + lingua installer + eventuale file aperto con doppio clic
  useEffect(() => {
    let cancelled = false

    const init = async () => {
      try {
        const fontsPromise =
          'fonts' in document ? document.fonts.ready.catch(() => {}) : Promise.resolve()

        let tauriPromise = Promise.resolve()
        if (isTauri()) {
          tauriPromise = (async () => {
            try {
              const { invoke } = await import('@tauri-apps/api/core')
              if (!hasStoredLanguage()) {
                const lang = await invoke<string | null>('installer_language').catch(() => null)
                if (lang === 'en' || lang === 'it') {
                  useProject.getState().setLanguage(lang as Language)
                }
              }
              const launchPath = await invoke<string | null>('launch_file').catch(() => null)
              if (launchPath) {
                await useProject.getState().openRecentProject(launchPath).catch(() => {})
              }
            } catch (err) {
              console.warn('Tauri startup init error', err)
            }
          })()
        }

        await Promise.all([fontsPromise, tauriPromise])
      } finally {
        if (!cancelled) {
          setIsAppReady(true)
        }
      }
    }

    void init()

    return () => {
      cancelled = true
    }
  }, [])

  const view = useProject((s) => s.view)
  const binderOpen = useProject((s) => s.binderOpen)
  const inspectorOpen = useProject((s) => s.inspectorOpen)
  const hasScene = !!(selectedId && hasProject)

  const projectTitle = useProject((s) =>
    s.project ? s.project.settings.titlePage?.title || s.project.title : null,
  )
  useEffect(() => {
    const full = projectTitle ? `OpenFolio - ${projectTitle}` : 'OpenFolio'
    document.title = full
    if (isTauri()) {
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTitle(full))
    }
  }, [projectTitle])

  // The native window starts at the compact StartScreen size.
  // Keep workspace mounting synced with the native window size so the editor
  // never paints squeezed into the 640x400 launcher viewport during resize.
  const desktop = isTauri()
  const [windowSyncedProject, setWindowSyncedProject] = useState(false)
  const isTransitioning = desktop && !showSplash && windowSyncedProject !== hasProject

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false)
  }, [])

  useEffect(() => {
    if (!desktop || showSplash || windowSyncedProject === hasProject) return

    let cancelled = false

    const transitionWindow = async () => {
      // 1. Let WebView2 commit a clean solid `bg-canvas` frame matching the
      //    native window background so resizing shows zero stale UI corner.
      await waitForPaintedFrame()
      if (cancelled) return

      const prevW = window.innerWidth
      const prevH = window.innerHeight

      // 2. Resize & center the native window atomically.
      if (hasProject) {
        await applyDefaultAppSize()
      } else {
        await applyStartWindowSize()
      }
      if (cancelled) return

      // 3. Wait until WebView2 actually reflects the new viewport dimensions
      //    before mounting the destination screen.
      await waitForViewportResize(hasProject ? 'app' : 'start', prevW, prevH)
      if (cancelled) return

      setWindowSyncedProject(hasProject)
    }

    void transitionWindow()

    return () => {
      cancelled = true
    }
  }, [desktop, hasProject, showSplash, windowSyncedProject])

  // While the native window is still at 640x400 (during splash with a launch
  // file or during the resize transition), avoid mounting the full editor.
  const showWorkspace = hasProject && !!mode && (!desktop || (windowSyncedProject && !isTransitioning))
  const showStart = !hasProject && (!desktop || (!windowSyncedProject && !isTransitioning))

  return (
    <>
      {showSplash && <SplashScreen isReady={isAppReady} onFinish={handleSplashFinish} />}
      <div className="flex h-full min-w-0 flex-col overflow-hidden bg-canvas">
        {showStart ? (
          <div key="start-view" className="flex h-full min-w-0 flex-1 flex-col overflow-hidden app-view-reveal">
            <StartScreen />
          </div>
        ) : showWorkspace ? (
          <div key="workspace-view" className="flex h-full min-w-0 flex-1 flex-col overflow-hidden app-view-reveal">
            <TopBar />
            <div className="flex min-h-0 min-w-0 flex-1">
              {binderOpen && <Binder />}
              {view === 'corkboard' ? (
                <Corkboard />
              ) : view === 'outline' ? (
                <Outline />
              ) : hasScene && selectedId ? (
                <Editor key={selectedId} sceneId={selectedId} mode={mode} />
              ) : (
                <Welcome />
              )}
              {view === 'editor' && inspectorOpen && <Inspector />}
            </div>
            <StatusBar />
          </div>
        ) : null}
      </div>
      <OperationNotice />
    </>
  )
}
