import { Plugin, PluginKey, TextSelection } from 'prosemirror-state'
import type { EditorState, Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { EditorView } from 'prosemirror-view'
import type { PageSize, ProjectMode } from '@/core/types'
import { pageGeometry } from '@/core/pageSize'

/** Standard CSS resolution: 1in === 96px in every browser/WebView engine. */
export const CSS_PX_PER_INCH = 96
export const PAGE_HEIGHT_IN = 11
export const PAGE_MARGIN_IN = 1
export const PAGE_MARGIN_PX = PAGE_MARGIN_IN * CSS_PX_PER_INCH // 96px
export const PAGE_CONTENT_HEIGHT_PX = (PAGE_HEIGHT_IN - PAGE_MARGIN_IN * 2) * CSS_PX_PER_INCH // 864px
export const PAGE_GAP_PX = 24

export interface MeasuredBlock {
  /** ProseMirror document position immediately before this top-level block node. */
  pos: number
  /** ProseMirror nodeSize of this block. */
  nodeSize: number
  /** ProseMirror node type name (e.g. 'scene_heading', 'character', 'dialogue', 'heading', 'paragraph'). */
  type: string
  /** Rendered border-box height in unzoomed CSS pixels. */
  height: number
  /** Natural computed margin-top in unzoomed CSS pixels. */
  marginTop: number
  /** Natural computed margin-bottom in unzoomed CSS pixels. */
  marginBottom: number
}

export interface PageBreakSpec {
  /** ProseMirror position where the break widget is placed (immediately before the first block of pageAfter). */
  pos: number
  /** 1-based page number closing above the break. */
  pageBefore: number
  /** 1-based page number opening below the break. */
  pageAfter: number
  /** Remaining white space on pageBefore below its last block's margin-bottom. */
  spacerHeight: number
  /** Bottom margin height of pageBefore (normally 96px, slightly trimmed if last block's marginBottom spilled past 864px). */
  footerHeight: number
  /** Top margin height of pageAfter before its first block's natural marginTop (so headerHeight + marginTop === 96px). */
  headerHeight: number
}

export interface PaginationLayout {
  breaks: PageBreakSpec[]
  totalPages: number
  /** Top header height for Page 1 above block 0's natural marginTop (so firstPageHeaderHeight + block0.marginTop === 96px). */
  firstPageHeaderHeight: number
  /** Remaining white space on the final page below its last block's margin-bottom. */
  lastPageSpacerHeight: number
  /** Bottom margin height of the final page (normally 96px). */
  lastPageFooterHeight: number
}

export interface PaginationReport {
  currentPage: number
  totalPages: number
  firstPageHeaderHeight: number
  lastPageSpacerHeight: number
  lastPageFooterHeight: number
}

export interface PaginationPluginState {
  layout: PaginationLayout
  decorations: DecorationSet
  showPageNumbers: boolean
  enabled: boolean
  remeasureToken: number
}

export interface PaginationPluginOptions {
  mode: ProjectMode
  getEnabled: () => boolean
  getShowPageNumbers: () => boolean
  getPageSize?: () => PageSize
  onReport?: (report: PaginationReport | null) => void
  pageContentHeight?: number
  pageMarginPx?: number
}

interface PaginationMeta {
  layout?: PaginationLayout
  enabled?: boolean
  showPageNumbers?: boolean
  forceRemeasure?: boolean
}

export const paginationKey = new PluginKey<PaginationPluginState>('pagination')

export function emptyPaginationLayout(
  pageContentHeight = PAGE_CONTENT_HEIGHT_PX,
  pageMarginPx = PAGE_MARGIN_PX,
): PaginationLayout {
  return {
    breaks: [],
    totalPages: 1,
    firstPageHeaderHeight: pageMarginPx,
    lastPageSpacerHeight: pageContentHeight,
    lastPageFooterHeight: pageMarginPx,
  }
}

/**
 * Computes the combined rendered height of blocks[start..end] inclusive,
 * accounting for standard CSS vertical margin collapsing between adjacent blocks.
 */
function groupHeight(blocks: readonly MeasuredBlock[], start: number, end: number): number {
  let height = blocks[start]!.height
  for (let i = start + 1; i <= end; i++) {
    const gap = Math.max(blocks[i - 1]!.marginBottom, blocks[i]!.marginTop)
    height += gap + blocks[i]!.height
  }
  return height
}

/**
 * Returns the inclusive end index of the keep-with-next group starting at `index`.
 * Prevents orphaned scene headings, characters/parentheticals, and chapter headings at page bottoms.
 */
function keepTogetherEnd(blocks: readonly MeasuredBlock[], index: number, mode: ProjectMode): number {
  const n = blocks.length
  const cur = blocks[index]!
  if (index + 1 >= n) return index

  if (mode === 'screenplay') {
    if (cur.type === 'scene_heading') {
      return index + 1
    }
    if (cur.type === 'character') {
      const next = blocks[index + 1]!
      if (next.type === 'parenthetical') {
        if (index + 2 < n && blocks[index + 2]!.type === 'dialogue') {
          return index + 2
        }
        return index + 1
      }
      if (next.type === 'dialogue') {
        return index + 1
      }
    }
  } else if (cur.type === 'heading') {
    const next = blocks[index + 1]!
    if (next.type === 'subtitle') {
      if (index + 2 < n) {
        return index + 2
      }
      return index + 1
    }
    return index + 1
  }

  return index
}

/**
 * Pure, deterministic pagination layout algorithm.
 * Maps measured top-level blocks onto discrete US Letter pages (9in content height, 1in margins),
 * applying screenplay/novel keep-with-next rules and guarding against oversized single blocks.
 */
export function computePageBreaks(
  blocks: readonly MeasuredBlock[],
  mode: ProjectMode,
  pageContentHeight = PAGE_CONTENT_HEIGHT_PX,
  pageMarginPx = PAGE_MARGIN_PX,
): PaginationLayout {
  if (blocks.length === 0) {
    return emptyPaginationLayout(pageContentHeight, pageMarginPx)
  }

  const breaks: PageBreakSpec[] = []
  let currentPage = 1
  let usedHeight = 0
  let pageBlockCount = 0

  const firstPageHeaderHeight = Math.max(0, pageMarginPx - blocks[0]!.marginTop)

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!

    if (pageBlockCount === 0) {
      usedHeight = block.height
      pageBlockCount = 1
      continue
    }

    const prevBlock = blocks[i - 1]!
    const gap = Math.max(prevBlock.marginBottom, block.marginTop)

    let shouldBreak = usedHeight + gap + block.height > pageContentHeight

    // Check keep-with-next lookahead (only if the group itself fits on a fresh page)
    if (!shouldBreak) {
      const groupEnd = keepTogetherEnd(blocks, i, mode)
      if (groupEnd > i) {
        const keepHeight = groupHeight(blocks, i, groupEnd)
        if (keepHeight <= pageContentHeight && usedHeight + gap + keepHeight > pageContentHeight) {
          shouldBreak = true
        }
      }
    }

    if (shouldBreak) {
      // If a single previous oversized block stretched beyond 1 page, account for its extra pages.
      const extraPages = Math.max(0, Math.ceil(usedHeight / pageContentHeight) - 1)
      const pageBefore = currentPage + extraPages
      const pageAfter = pageBefore + 1

      const effectivePageHeight = pageContentHeight * (extraPages + 1)
      const rawSpacer = effectivePageHeight - usedHeight - prevBlock.marginBottom
      const marginOverflow = Math.max(0, usedHeight + prevBlock.marginBottom - effectivePageHeight)

      breaks.push({
        pos: block.pos,
        pageBefore,
        pageAfter,
        spacerHeight: Math.max(0, rawSpacer),
        footerHeight: Math.max(24, pageMarginPx - marginOverflow),
        headerHeight: Math.max(0, pageMarginPx - block.marginTop),
      })

      currentPage = pageAfter
      usedHeight = block.height
      pageBlockCount = 1
    } else {
      usedHeight += gap + block.height
      pageBlockCount += 1
    }
  }

  const lastBlock = blocks[blocks.length - 1]!
  const lastExtraPages = Math.max(0, Math.ceil(usedHeight / pageContentHeight) - 1)
  const totalPages = currentPage + lastExtraPages
  const effectiveLastHeight = pageContentHeight * (lastExtraPages + 1)
  const rawLastSpacer = effectiveLastHeight - usedHeight - lastBlock.marginBottom
  const lastOverflow = Math.max(0, usedHeight + lastBlock.marginBottom - effectiveLastHeight)

  return {
    breaks,
    totalPages,
    firstPageHeaderHeight,
    lastPageSpacerHeight: Math.max(0, rawLastSpacer),
    lastPageFooterHeight: Math.max(24, pageMarginPx - lastOverflow),
  }
}

/**
 * Returns the 1-based page number containing the given ProseMirror document position.
 */
export function pageForPos(breaks: readonly PageBreakSpec[], pos: number): number {
  let page = 1
  for (const br of breaks) {
    if (pos >= br.pos) {
      page = br.pageAfter
    } else {
      break
    }
  }
  return page
}

const HEIGHT_EPSILON = 0.5

export function layoutsEqual(a: PaginationLayout, b: PaginationLayout): boolean {
  if (a.totalPages !== b.totalPages) return false
  if (a.breaks.length !== b.breaks.length) return false
  if (Math.abs(a.firstPageHeaderHeight - b.firstPageHeaderHeight) > HEIGHT_EPSILON) return false
  if (Math.abs(a.lastPageSpacerHeight - b.lastPageSpacerHeight) > HEIGHT_EPSILON) return false
  if (Math.abs(a.lastPageFooterHeight - b.lastPageFooterHeight) > HEIGHT_EPSILON) return false
  for (let i = 0; i < a.breaks.length; i++) {
    const ba = a.breaks[i]!
    const bb = b.breaks[i]!
    if (ba.pos !== bb.pos || ba.pageBefore !== bb.pageBefore || ba.pageAfter !== bb.pageAfter) {
      return false
    }
    if (
      Math.abs(ba.spacerHeight - bb.spacerHeight) > HEIGHT_EPSILON ||
      Math.abs(ba.footerHeight - bb.footerHeight) > HEIGHT_EPSILON ||
      Math.abs(ba.headerHeight - bb.headerHeight) > HEIGHT_EPSILON
    ) {
      return false
    }
  }
  return true
}

function createPageBreakElement(spec: PageBreakSpec, showPageNumbers: boolean, view: EditorView): HTMLElement {
  const wrapper = document.createElement('div')
  wrapper.className = 'pm-page-break'
  wrapper.setAttribute('data-page-break', String(spec.pageAfter))
  wrapper.contentEditable = 'false'
  wrapper.setAttribute('aria-hidden', 'true')

  const focusBefore = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const targetPos = Math.max(1, Math.min(spec.pos - 1, view.state.doc.content.size))
    const sel = TextSelection.near(view.state.doc.resolve(targetPos), -1)
    view.dispatch(view.state.tr.setSelection(sel))
    view.focus()
  }

  const focusAfter = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const targetPos = Math.max(1, Math.min(spec.pos + 1, view.state.doc.content.size))
    const sel = TextSelection.near(view.state.doc.resolve(targetPos), 1)
    view.dispatch(view.state.tr.setSelection(sel))
    view.focus()
  }

  // 1. Bottom white space filling Page N to its exact 9in content boundary
  const spacer = document.createElement('div')
  spacer.className = 'pm-page-spacer'
  spacer.style.height = `${spec.spacerHeight}px`
  spacer.addEventListener('mousedown', focusBefore)
  wrapper.appendChild(spacer)

  // 2. Bottom 1in margin of Page N (with optional centered page number)
  const footer = document.createElement('div')
  footer.className = 'pm-page-footer'
  footer.style.height = `${spec.footerHeight}px`
  footer.addEventListener('mousedown', focusBefore)
  if (showPageNumbers) {
    const num = document.createElement('span')
    num.className = 'pm-page-number'
    num.textContent = String(spec.pageBefore)
    footer.appendChild(num)
  }
  wrapper.appendChild(footer)

  // 3. Visual canvas gap separating Sheet N and Sheet N+1
  const gap = document.createElement('div')
  gap.className = 'pm-page-gap'
  gap.style.height = `${PAGE_GAP_PX}px`
  gap.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  wrapper.appendChild(gap)

  // 4. Top 1in margin of Page N+1 (reduced by first block's natural marginTop)
  const header = document.createElement('div')
  header.className = 'pm-page-header'
  header.style.height = `${spec.headerHeight}px`
  header.addEventListener('mousedown', focusAfter)
  wrapper.appendChild(header)

  return wrapper
}

function buildDecorations(
  doc: EditorState['doc'],
  layout: PaginationLayout,
  enabled: boolean,
  showPageNumbers: boolean,
): DecorationSet {
  if (!enabled || layout.breaks.length === 0) return DecorationSet.empty

  const decos: Decoration[] = []
  for (const spec of layout.breaks) {
    if (spec.pos < 0 || spec.pos > doc.content.size) continue
    const key = [
      spec.pageBefore,
      spec.pageAfter,
      Math.round(spec.spacerHeight),
      Math.round(spec.footerHeight),
      Math.round(spec.headerHeight),
      showPageNumbers ? 1 : 0,
    ].join(':')
    decos.push(
      Decoration.widget(
        spec.pos,
        (view) => createPageBreakElement(spec, showPageNumbers, view),
        {
          side: -1,
          ignoreSelection: true,
          key,
        },
      ),
    )
  }
  return DecorationSet.create(doc, decos)
}

/**
 * Measures all top-level ProseMirror block DOM elements inside `view.dom`,
 * ignoring injected `[data-page-break]` widgets and caching computed vertical margins
 * by adjacent `(prevSig, curSig)` pairs for high performance on long scripts.
 */
function measureDomBlocks(view: EditorView): MeasuredBlock[] | null {
  const { doc } = view.state
  const domBlocks: HTMLElement[] = []
  const children = view.dom.children
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (child instanceof HTMLElement && !child.hasAttribute('data-page-break')) {
      domBlocks.push(child)
    }
  }

  if (domBlocks.length !== doc.childCount) {
    return null
  }

  const marginCache = new Map<string, { marginTop: number; marginBottom: number }>()
  const blocks: MeasuredBlock[] = []
  let pos = 0
  let prevSig = ''

  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i)
    const el = domBlocks[i]!
    const curSig = `${el.tagName}:${el.className}`
    const cacheKey = i === 0 ? `FIRST|${curSig}` : `${prevSig}|${curSig}`

    let margins = marginCache.get(cacheKey)
    if (!margins) {
      const style = window.getComputedStyle(el)
      margins = {
        marginTop: parseFloat(style.marginTop) || 0,
        marginBottom: parseFloat(style.marginBottom) || 0,
      }
      marginCache.set(cacheKey, margins)
    }

    blocks.push({
      pos,
      nodeSize: node.nodeSize,
      type: node.type.name,
      height: el.offsetHeight,
      marginTop: margins.marginTop,
      marginBottom: margins.marginBottom,
    })

    pos += node.nodeSize
    prevSig = curSig
  }

  return blocks
}

/**
 * Dispatches a non-history meta transaction instructing the pagination plugin to remeasure.
 */
export function triggerPaginationRemeasure(view: EditorView): void {
  const meta: PaginationMeta = { forceRemeasure: true }
  view.dispatch(view.state.tr.setMeta(paginationKey, meta).setMeta('addToHistory', false))
}

/**
 * ProseMirror plugin providing schema-free visual pagination via Decoration.widget.
 */
export function paginationPlugin(options: PaginationPluginOptions): Plugin<PaginationPluginState> {
  const metrics = () => {
    const geometry = pageGeometry(options.getPageSize?.() ?? 'letter')
    return {
      pageContentHeight: options.pageContentHeight ?? geometry.contentHeightPx,
      pageMarginPx: options.pageMarginPx ?? geometry.marginPx,
    }
  }

  return new Plugin<PaginationPluginState>({
    key: paginationKey,

    state: {
      init(_, state): PaginationPluginState {
        const enabled = options.getEnabled()
        const showPageNumbers = options.getShowPageNumbers()
        const { pageContentHeight, pageMarginPx } = metrics()
        const layout = emptyPaginationLayout(pageContentHeight, pageMarginPx)
        return {
          layout,
          decorations: buildDecorations(state.doc, layout, enabled, showPageNumbers),
          showPageNumbers,
          enabled,
          remeasureToken: 0,
        }
      },

      apply(tr: Transaction, prev: PaginationPluginState, _oldState, newState): PaginationPluginState {
        const meta = tr.getMeta(paginationKey) as PaginationMeta | undefined
        if (meta) {
          const nextToken = meta.forceRemeasure ? prev.remeasureToken + 1 : prev.remeasureToken
          if (meta.layout !== undefined || meta.enabled !== undefined || meta.showPageNumbers !== undefined) {
            const layout = meta.layout ?? prev.layout
            const enabled = meta.enabled ?? prev.enabled
            const showPageNumbers = meta.showPageNumbers ?? prev.showPageNumbers
            return {
              layout,
              enabled,
              showPageNumbers,
              remeasureToken: nextToken,
              decorations: buildDecorations(newState.doc, layout, enabled, showPageNumbers),
            }
          }
          if (meta.forceRemeasure) {
            return {
              ...prev,
              remeasureToken: nextToken,
            }
          }
        }

        if (tr.docChanged) {
          // Remap existing decorations smoothly until the next rAF measurement completes.
          return {
            ...prev,
            decorations: prev.decorations.map(tr.mapping, newState.doc),
          }
        }

        return prev
      },
    },

    props: {
      decorations(state) {
        return paginationKey.getState(state)?.decorations ?? DecorationSet.empty
      },
    },

    view(editorView) {
      let rafId: number | null = null
      let destroyed = false
      let pendingDocEdit = false
      let lastCursorPage = 1
      let lastReportKey = ''

      const emitReport = (state: EditorState, layout: PaginationLayout, enabled: boolean) => {
        if (!options.onReport) return
        if (!enabled) {
          if (lastReportKey !== 'disabled') {
            lastReportKey = 'disabled'
            options.onReport(null)
          }
          return
        }
        const currentPage = pageForPos(layout.breaks, state.selection.$from.pos)
        const key = [
          currentPage,
          layout.totalPages,
          Math.round(layout.firstPageHeaderHeight),
          Math.round(layout.lastPageSpacerHeight),
          Math.round(layout.lastPageFooterHeight),
        ].join(':')
        if (key !== lastReportKey) {
          lastReportKey = key
          options.onReport({
            currentPage,
            totalPages: layout.totalPages,
            firstPageHeaderHeight: layout.firstPageHeaderHeight,
            lastPageSpacerHeight: layout.lastPageSpacerHeight,
            lastPageFooterHeight: layout.lastPageFooterHeight,
          })
        }
      }

      const measure = () => {
        rafId = null
        if (destroyed) return

        const pluginState = paginationKey.getState(editorView.state)
        if (!pluginState) return

        const enabled = options.getEnabled()
        const showPageNumbers = options.getShowPageNumbers()
        const { pageContentHeight, pageMarginPx } = metrics()

        if (!enabled) {
          if (pluginState.enabled || pluginState.layout.breaks.length > 0) {
            const empty = emptyPaginationLayout(pageContentHeight, pageMarginPx)
            const tr = editorView.state.tr
              .setMeta(paginationKey, { layout: empty, enabled: false, showPageNumbers } satisfies PaginationMeta)
              .setMeta('addToHistory', false)
            editorView.dispatch(tr)
          }
          emitReport(editorView.state, emptyPaginationLayout(pageContentHeight, pageMarginPx), false)
          pendingDocEdit = false
          return
        }

        const blocks = measureDomBlocks(editorView)
        if (!blocks) {
          pendingDocEdit = false
          return
        }

        const nextLayout = computePageBreaks(blocks, options.mode, pageContentHeight, pageMarginPx)
        const nextCursorPage = pageForPos(nextLayout.breaks, editorView.state.selection.$from.pos)

        const layoutChanged = !layoutsEqual(pluginState.layout, nextLayout)
        const flagsChanged = pluginState.enabled !== enabled || pluginState.showPageNumbers !== showPageNumbers

        if (layoutChanged || flagsChanged) {
          let tr = editorView.state.tr
            .setMeta(paginationKey, { layout: nextLayout, enabled, showPageNumbers } satisfies PaginationMeta)
            .setMeta('addToHistory', false)

          // If the user just typed and their cursor moved onto a new page, scroll smoothly to follow the caret.
          if (pendingDocEdit && nextCursorPage !== lastCursorPage && editorView.hasFocus()) {
            tr = tr.scrollIntoView()
          }

          editorView.dispatch(tr)
        }

        lastCursorPage = nextCursorPage
        pendingDocEdit = false
        emitReport(editorView.state, nextLayout, true)
      }

      const scheduleMeasure = (fromDocEdit = false) => {
        if (destroyed) return
        if (fromDocEdit) pendingDocEdit = true
        if (rafId !== null) return
        rafId = window.requestAnimationFrame(measure)
      }

      // Observe width/layout changes (e.g., narrow window resize in novel mode or sidebar toggles)
      let resizeObserver: ResizeObserver | null = null
      if (typeof ResizeObserver !== 'undefined') {
        let lastWidth = editorView.dom.clientWidth
        resizeObserver = new ResizeObserver(() => {
          const nextWidth = editorView.dom.clientWidth
          if (nextWidth !== lastWidth) {
            lastWidth = nextWidth
            scheduleMeasure(false)
          }
        })
        resizeObserver.observe(editorView.dom)
      }

      // Re-measure once web fonts finish loading
      if (typeof document !== 'undefined' && 'fonts' in document) {
        void document.fonts.ready.then(() => {
          if (!destroyed) scheduleMeasure(false)
        })
      }

      // Initial measurement on mount
      scheduleMeasure(false)

      return {
        update(view, prevState) {
          const pluginState = paginationKey.getState(view.state)
          const prevPluginState = paginationKey.getState(prevState)
          const enabled = options.getEnabled()
          const showPageNumbers = options.getShowPageNumbers()

          const docChanged = !view.state.doc.eq(prevState.doc)
          const selectionChanged = !view.state.selection.eq(prevState.selection)
          const flagsChanged =
            pluginState !== undefined &&
            (pluginState.enabled !== enabled || pluginState.showPageNumbers !== showPageNumbers)
          const forcedRemeasure =
            pluginState !== undefined &&
            prevPluginState !== undefined &&
            pluginState.remeasureToken !== prevPluginState.remeasureToken

          if (docChanged || flagsChanged || forcedRemeasure) {
            scheduleMeasure(docChanged)
            return
          }

          if (pluginState && selectionChanged) {
            lastCursorPage = pageForPos(pluginState.layout.breaks, view.state.selection.$from.pos)
            emitReport(view.state, pluginState.layout, enabled)
          }
        },

        destroy() {
          destroyed = true
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId)
            rafId = null
          }
          resizeObserver?.disconnect()
          options.onReport?.(null)
        },
      }
    },
  })
}
