import { Plugin, TextSelection } from 'prosemirror-state'
import type { EditorState, Transaction } from 'prosemirror-state'
import type { NodeType, Schema } from 'prosemirror-model'
import { setBlockType, splitBlock } from 'prosemirror-commands'
import { inputRules, textblockTypeInputRule } from 'prosemirror-inputrules'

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

        const subtitle = (schema.nodes.subtitle as NodeType | undefined) ?? paragraph
        return splitTo(state, subtitle, dispatch)
      }

      if (currentType === 'subtitle') {
        const paragraph = schema.nodes.paragraph as NodeType | undefined
        if (!paragraph) return false

        if (text.trim() === '') {
          const index = $from.index(0)
          const next = index + 1 < state.doc.childCount ? state.doc.child(index + 1) : null
          if (next?.type.name === 'paragraph') {
            const start = $from.before(1)
            const end = $from.after(1)
            const tr = state.tr.delete(start, end)
            tr.setSelection(TextSelection.create(tr.doc, start + 1))
            if (dispatch) dispatch(tr.scrollIntoView())
            return true
          }
          return setBlockType(paragraph)(state, dispatch)
        }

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
