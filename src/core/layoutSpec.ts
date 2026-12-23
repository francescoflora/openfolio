import type { Project, ProjectMode } from './types'

export type FontKind = 'courier' | 'helvetica' | 'times'

/**
 * Novel typography shared by the editor CSS, print HTML, DOCX and native PDF.
 * Values mirror the established editor look: 1rem = 12pt at 96 CSS dpi.
 */
export const NOVEL_LAYOUT = {
  /** .novel-page h1: 1.4rem, line-height 1.2, letterspacing .22em, padding-top 3.5rem, margin-bottom .25rem */
  headingFontPt: 16.8,
  headingLineHeight: 1.2,
  headingLetterSpacingEm: 0.22,
  headingPaddingTopPt: 42,
  headingMarginBottomPt: 3,
  /** .novel-page .novel-subtitle: 1.05rem, line-height 1.4, margin-bottom 2.5rem */
  subtitleFontPt: 12.6,
  subtitleLineHeight: 1.4,
  subtitleLetterSpacingEm: 0.04,
  subtitleMarginBottomPt: 30,
  /** .novel-page p: 12pt, line-height 1.85, text-indent 1.75em */
  bodyFontPt: 12,
  bodyLineHeight: 1.85,
  bodyIndentEm: 1.75,
  noIndentMarginBottomEm: 1,
  /** .novel-page h1 + p: margin-top 3.75rem */
  headingBodyGapPt: 45,
  /** .novel-page blockquote inherits 12.5pt */
  blockquoteFontPt: 12.5,
} as const

export const NOVEL_DEFAULT_FONTS: Record<string, string> = {
  heading: "'EB Garamond', 'Lora', Cambria, 'Times New Roman', serif",
  subtitle: "'EB Garamond', 'Lora', Cambria, 'Times New Roman', serif",
  paragraph: "'Courier Prime', 'Courier New', monospace",
  blockquote: "'Courier Prime', 'Courier New', monospace",
}

export const SCREENPLAY_DEFAULT_FONT = "'Courier Prime', 'Courier New', monospace"

export function fontKind(family?: string): FontKind {
  const value = (family ?? '').toLowerCase()
  if (value.includes('courier') || value.includes('mono')) return 'courier'
  if (
    value.includes('sans') ||
    value.includes('helvetica') ||
    value.includes('inter') ||
    value.includes('outfit') ||
    value.includes('arial') ||
    value.includes('trebuchet')
  ) {
    return 'helvetica'
  }
  return 'times'
}

export function resolvedElementFont(project: Project, element: string): string {
  const explicit = project.settings.elementFonts?.[element]
  if (explicit) return explicit
  if (project.mode === 'novel') return NOVEL_DEFAULT_FONTS[element] ?? NOVEL_DEFAULT_FONTS.paragraph!
  return SCREENPLAY_DEFAULT_FONT
}

export function resolvedFontKind(project: Project, element: string): FontKind {
  return fontKind(resolvedElementFont(project, element))
}

export interface NovelPdfLayout {
  heading_font_pt: number
  heading_line_height: number
  heading_padding_top_pt: number
  heading_margin_bottom_pt: number
  subtitle_font_pt: number
  subtitle_line_height: number
  subtitle_margin_bottom_pt: number
  body_font_pt: number
  body_line_height: number
  blockquote_font_pt: number
  heading_body_gap_pt: number
  heading_font: FontKind
  subtitle_font: FontKind
  paragraph_font: FontKind
  blockquote_font: FontKind
}

export function novelPdfLayout(project: Project): NovelPdfLayout {
  return {
    heading_font_pt: NOVEL_LAYOUT.headingFontPt,
    heading_line_height: NOVEL_LAYOUT.headingLineHeight,
    heading_padding_top_pt: NOVEL_LAYOUT.headingPaddingTopPt,
    heading_margin_bottom_pt: NOVEL_LAYOUT.headingMarginBottomPt,
    subtitle_font_pt: NOVEL_LAYOUT.subtitleFontPt,
    subtitle_line_height: NOVEL_LAYOUT.subtitleLineHeight,
    subtitle_margin_bottom_pt: NOVEL_LAYOUT.subtitleMarginBottomPt,
    body_font_pt: NOVEL_LAYOUT.bodyFontPt,
    body_line_height: NOVEL_LAYOUT.bodyLineHeight,
    blockquote_font_pt: NOVEL_LAYOUT.blockquoteFontPt,
    heading_body_gap_pt: NOVEL_LAYOUT.headingBodyGapPt,
    heading_font: resolvedFontKind(project, 'heading'),
    subtitle_font: resolvedFontKind(project, 'subtitle'),
    paragraph_font: resolvedFontKind(project, 'paragraph'),
    blockquote_font: resolvedFontKind(project, 'blockquote'),
  }
}

export function modeDefaultFont(mode: ProjectMode, element = 'paragraph'): string {
  if (mode === 'novel') return NOVEL_DEFAULT_FONTS[element] ?? NOVEL_DEFAULT_FONTS.paragraph!
  return SCREENPLAY_DEFAULT_FONT
}
