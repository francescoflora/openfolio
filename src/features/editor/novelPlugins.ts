import { Plugin, TextSelection } from 'prosemirror-state'
import type { EditorState, Transaction } from 'prosemirror-state'
import { Fragment } from 'prosemirror-model'
import type { Node, NodeType, Schema } from 'prosemirror-model'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { setBlockType, splitBlock } from 'prosemirror-commands'
import { inputRules, textblockTypeInputRule } from 'prosemirror-inputrules'

export type NovelBlock = 'heading' | 'paragraph'

export function isNovelChapterElement(type: string | null | undefined): boolean {
  return type === 'heading' || type === 'subtitle'
}

/** Hides the empty optional subtitle while the cursor is in the body. */
export function novelSubtitleVisibilityPlugin(): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        if (isNovelChapterElement(state.selection.$from.parent.type.name)) return DecorationSet.empty
        if (state.doc.childCount < 2) return DecorationSet.empty
        const subtitle = state.doc.child(1)
        if (subtitle.type.name !== 'subtitle' || subtitle.content.size > 0) return DecorationSet.empty
        const offset = state.doc.child(0).nodeSize
        return DecorationSet.create(state.doc, [
          Decoration.node(offset, offset + subtitle.nodeSize, { class: 'novel-subtitle-hidden' }),
        ])
      },
    },
  })
}

/** Keeps the optional subtitle slot right under the chapter heading. */
export function ensureNovelSubtitle(doc: Node, schema: Schema): Node {
  const subtitle = schema.nodes.subtitle
  if (!subtitle || doc.childCount === 0 || doc.child(0).type.name !== 'heading') return doc
  if (doc.childCount > 1 && doc.child(1).type.name === 'subtitle') return doc
  const children: Node[] = [doc.child(0), subtitle.create()]
  for (let i = 1; i < doc.childCount; i++) children.push(doc.child(i))
  return doc.copy(Fragment.fromArray(children))
}

/** Opens a novel chapter on the empty optional subtitle when present, else on the first paragraph. */
export function novelInitialSelection(doc: Node): TextSelection | undefined {
  let subtitlePos: number | null = null
  let paragraphPos: number | null = null
  let prevType: string | null = null
  doc.forEach((node, offset) => {
    const type = node.type.name
    if (prevType === 'heading' && type === 'subtitle' && node.content.size === 0 && subtitlePos === null) {
      subtitlePos = offset + 1
    }
    if (type === 'paragraph' && paragraphPos === null) {
      paragraphPos = offset + 1
    }
    prevType = type
  })
  const pos = subtitlePos ?? paragraphPos
  return pos === null ? undefined : TextSelection.create(doc, pos)
}

/** Moves from the subtitle to the paragraph below, creating it if needed, without deleting the subtitle slot. */
export function goToParagraphAfterSubtitle(schema: Schema) {
  return (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
    const paragraph = schema.nodes.paragraph as NodeType | undefined
    if (!paragraph) return false
    const { $from } = state.selection
    if ($from.parent.type.name !== 'subtitle') return false

    const after = $from.after(1)
    const index = $from.index(0)
    const next = index + 1 < state.doc.childCount ? state.doc.child(index + 1) : null
    if (next?.type.name === 'paragraph') {
      if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, after + 1)).scrollIntoView())
      return true
    }
    if (dispatch) {
      const tr = state.tr.insert(after, paragraph.create())
      tr.setSelection(TextSelection.create(tr.doc, after + 1))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Novel block switch. Paragraph from the subtitle jumps below it without converting the slot. */
export function setNovelBlock(schema: Schema, name: NovelBlock) {
  return (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
    const target = schema.nodes[name] as NodeType | undefined
    if (!target) return false
    if (name === 'paragraph' && state.selection.$from.parent.type.name === 'subtitle') {
      return goToParagraphAfterSubtitle(schema)(state, dispatch)
    }
    if (name === 'heading' && state.selection.$from.parent.type.name === 'subtitle') {
      const { $from } = state.selection
      const index = $from.index(0)
      const prev = index > 0 ? state.doc.child(index - 1) : null
      if (prev?.type.name === 'heading') {
        const headingStart = $from.before(1) - prev.nodeSize
        const pos = headingStart + 1 + prev.content.size
        if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)).scrollIntoView())
        return true
      }
    }
    return setBlockType(target, name === 'heading' ? { level: 1 } : null)(state, dispatch)
  }
}

function splitTo(state: EditorState, target: NodeType, dispatch?: (tr: Transaction) => void): boolean {
  let splitState: EditorState | null = null
  const split = splitBlock(state, (tr) => {
    splitState = state.apply(tr)
    if (dispatch) dispatch(tr)
  })
  if (!split) return false
  if (dispatch && splitState) setBlockType(target)(splitState, dispatch)
  return true
}

/**
 * Novel keymap:
 * Enter moves from heading to optional subtitle to paragraph.
 * An empty heading or subtitle can be skipped/converted without typing.
 */
export function novelKeymap(schema: Schema) {
  return {
    Enter: (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
      const { $from } = state.selection
      const currentType = $from.parent.type.name
      const text = $from.parent.textContent

      if (currentType === 'heading') {
        const paragraph = schema.nodes.paragraph as NodeType | undefined
        if (!paragraph) return false

        if (text.trim() === '') {
          return setBlockType(paragraph)(state, dispatch)
        }

        const subtitle = schema.nodes.subtitle as NodeType | undefined
        if (subtitle) {
          const index = $from.index(0)
          const next = index + 1 < state.doc.childCount ? state.doc.child(index + 1) : null
          if (next?.type.name === 'subtitle') {
            const pos = $from.after(1) + 1 + next.content.size
            if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)).scrollIntoView())
            return true
          }
          return splitTo(state, subtitle, dispatch)
        }
        return splitTo(state, paragraph, dispatch)
      }

      if (currentType === 'subtitle') {
        const paragraph = schema.nodes.paragraph as NodeType | undefined
        if (!paragraph) return false
        if (text.trim() === '') return goToParagraphAfterSubtitle(schema)(state, dispatch)
        return splitTo(state, paragraph, dispatch)
      }

      return false
    },
  }
}

/** Input rules for novel mode: `# ` converts block to chapter heading (H1). */
export function novelInputRules(schema: Schema): Plugin {
  const heading = schema.nodes.heading
  if (!heading) return new Plugin({})

  return inputRules({
    rules: [
      textblockTypeInputRule(/^#\s$/, heading, { level: 1 }),
    ],
  })
}
