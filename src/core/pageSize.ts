import type { PageSize } from './types'

export const DEFAULT_PAGE_SIZE: PageSize = 'letter'

export const PAGE_MARGIN_IN = 1
export const CSS_PX_PER_INCH = 96

export interface PageGeometry {
  key: PageSize
  label: string
  cssSize: 'letter' | 'A4'
  widthIn: number
  heightIn: number
  contentWidthIn: number
  contentHeightIn: number
  widthPx: number
  heightPx: number
  contentHeightPx: number
  marginPx: number
  widthTwip: number
  heightTwip: number
}

const MM_PER_INCH = 25.4

function geometry(
  key: PageSize,
  label: string,
  cssSize: 'letter' | 'A4',
  widthIn: number,
  heightIn: number,
): PageGeometry {
  return {
    key,
    label,
    cssSize,
    widthIn,
    heightIn,
    contentWidthIn: widthIn - PAGE_MARGIN_IN * 2,
    contentHeightIn: heightIn - PAGE_MARGIN_IN * 2,
    widthPx: widthIn * CSS_PX_PER_INCH,
    heightPx: heightIn * CSS_PX_PER_INCH,
    contentHeightPx: (heightIn - PAGE_MARGIN_IN * 2) * CSS_PX_PER_INCH,
    marginPx: PAGE_MARGIN_IN * CSS_PX_PER_INCH,
    widthTwip: Math.round(widthIn * 1440),
    heightTwip: Math.round(heightIn * 1440),
  }
}

export const PAGE_SIZES: Record<PageSize, PageGeometry> = {
  letter: geometry('letter', 'US Letter', 'letter', 8.5, 11),
  a4: geometry('a4', 'A4', 'A4', 210 / MM_PER_INCH, 297 / MM_PER_INCH),
}

export function normalizePageSize(value: unknown): PageSize {
  return value === 'a4' ? 'a4' : DEFAULT_PAGE_SIZE
}

export function pageGeometry(value?: unknown): PageGeometry {
  return PAGE_SIZES[normalizePageSize(value)]
}
