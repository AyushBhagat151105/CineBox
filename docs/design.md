# AuthKit — luminous circuit theater

## Overview

A near-black technical world lit by icy blue type, translucent instrument panels and sculptural interface objects. Rounded grotesk headings and restrained sans-serif copy give developer-oriented products a cinematic, engineered presence. Density is low around the narrative and high inside carefully staged product illustrations, with almost no photography or warm color.

### Essentials

- The product name is the opening monument: a centered 476px × 106px wordmark inside a 512px-wide construction frame, above a 24px two-line promise and a fan of three overlapping interface panels.
- Headings look illuminated rather than white: 44px/51px aeonikPro at weight 500 with normal tracking, filled from #d8ecf8 to #98c0ef and a faint cool text glow.
- Darkness occupies almost the entire page: #05060f canvas with blue-white layers at 1–6% opacity; saturated color is confined to tiny indicators and product demonstrations, not marketing bands.
- Actions are small illuminated capsules, not solid billboards: 36px tall, 16px horizontal padding, fully rounded ends, a 6% blue wash and a 1px inset edge.
- Circuit-board staging is a signature device: orthogonal hairlines, corner registration dots, dark beveled chips and cool internal light connect product objects. When no product artwork exists, construct a simplified connected schematic with a central raised module.
- The closing conversion is an illustrated choice rather than a link directory: two 442px × 332px glass panels with 28px corners, 28px/32px titles, a short support line and one small social capsule below.

## Colors

### Brand

| Name | Value | Token | Roles | Use |
| --- | --- | --- | --- | --- |
| Ice action ink | `#d1e4fa` | `--color-action-ink` | text, action | Capsule labels and small icon fills. |
| Frost blue | `#98c0ef` | `--color-heading-blue` | text, accent | Blue end of heading gradients and circuit illumination. |
| Frost highlight | `#d8ecf8` | `--color-heading-light` | text | Light end of luminous heading gradients. |

### Accent

| Name | Value | Token | Roles | Use |
| --- | --- | --- | --- | --- |
| Periwinkle glint | `#c2ccff` | `--color-button-glow` | accent | Thin moving capsule perimeter and focus outline, not a filled button. |

### Neutral

| Name | Value | Token | Roles | Use |
| --- | --- | --- | --- | --- |
| Silver blue | `#c7d3ea` | `--color-quote` | text | Testimonials and clearer supporting details. |
| Cool body gray | `#9da7ba` | `--color-body` | text | Visible body text from rgba(200,212,234,0.78) on the midnight canvas. |
| Muted blue gray | `#81899b` | `--color-muted` | text | Secondary copy from rgba(199,211,234,0.64) on the canvas. |
| Midnight canvas | `#05060f` | `--color-canvas` | background | Continuous page background. |
| Barely raised tile | `#070811` | `--color-tile` | surface | Visible 1% rgba(186,214,247,0.01) feature tile. |
| Closing glass | `#090a14` | `--color-glass` | surface | Visible 2% rgba(186,207,247,0.02) conversion panel. |
| Raised blue wash | `#10121d` | `--color-wash` | surface | Visible 6% rgba(186,214,247,0.06) layer over the canvas. |
| Blue hairline | `#1b1e2a` | `--color-edge` | border | Visible rgba(186,207,247,0.12) edge on the canvas; brighter along the upper rim. |

### Page-type variants

| Only for | Name | Value | Token | Roles | Use |
| --- | --- | --- | --- | --- | --- |
| product demonstrations | Demo violet | `#663af3` | `--color-demo-purple` | action | Custom-branded primary action within the interface illustration. |

## Typography

- **Untitled Sans** — Support copy, labels and actions. Neutral contemporary sans with readable small forms and restrained regular weight. If unavailable, use **Inter**. Use regular weight and retain the hero's slight negative tracking. Font stack: `"Untitled Sans", "Inter", system-ui, sans-serif`.
- **aeonikPro** — Section headings and conversion card titles. Rounded neo-grotesk with open forms; medium rather than bold. If unavailable, use **Manrope**. Use 400–500 with normal tracking; preserve deliberate line breaks. Font stack: `"aeonikPro", "Manrope", system-ui, sans-serif`.

| Recipe | Font | Weight | Size | Line height | Tracking | Use |
| --- | --- | --- | --- | --- | --- | --- |
| heading-emphasis | aeonikPro | 500 | 48px | 56px | normal | A broader platform-level promise. |
| heading | aeonikPro | 500 | 44px | 51px | normal | Default two-line section heading. |
| card-heading | aeonikPro | 500 | 28px | 32px | normal | Illustrated conversion choice titles. |
| hero-promise | Untitled Sans | 400 | 24px | 32px | -0.01em | First line beneath the monumental product name. |
| hero-continuation | Untitled Sans | 400 | 24px | 28px | -0.01em | Compact second line of the opening promise. |
| quote | Untitled Sans | 400 | 18px | 24px | normal | Customer testimony. |
| body | Untitled Sans | 400 | 16px | 1.5 | normal | One-sentence section descriptions and feature captions. |
| label | Untitled Sans | 400 | 14px | 20px | normal | Sentence-case eyebrows, small labels and muted explanatory notes. |
| action | Untitled Sans | 400 | 14px | 36px | normal | Marketing capsule labels. |

**Notes:**

- The wordmark is artwork, not the size of the ordinary heading scale; keep it visually distinct from the 44px section titles.
- Use normal tracking on the section scale; only the 24px opening support tightens to -0.01em.
- Luminous headings use a vertical text-clipped gradient and `rgba(174,207,242,0.24) 0px 2px 16px` text-shadow. Body copy remains flat and subdued.
- The final single-line invitation uses a lighter 400 weight at 44px; retain that softer closing emphasis.

## Layout

**Density:** Airy narrative spacing with tightly assembled technical illustrations; section padding is commonly 120px while component gaps are 8–24px.

### Spacing

| Value | Use |
| --- | --- |
| 8px | Feature tile gaps. |
| 16px | Heading-to-description distance and standard side padding. |
| 24px | Closing tile gap and eyebrow-to-rule separation. |
| 32px | Closing tile bottom text inset and quote-to-author separation. |
| 40px | Testimonial horizontal padding. |
| 48px | Testimonial vertical padding. |
| 56px | Section description to feature-grid gap. |
| 120px | Default major chapter top and bottom padding. |
| 180px | Closing chapter top padding. |

### Containers and grids

- **art stage**: max width 1440px. Centered full-width atmospheric illustrations that fade into the surrounding canvas.
- **chapter**: max width 1040px · side padding 16px. Centered product browser and technical chapter content.
- **description**: max width 440px. Default centered short support paragraph; broader promises can use 560px.
- **feature field**: max width 1076px · 3 columns · gap 8px · side padding 16px. Centered wrapping tile field: three across followed by a centered pair.
- **conversion pair**: max width 940px · 2 columns · gap 24px · side padding 16px. Two equal illustrated conversion cards.
- **testimonials**: max width 996px · 2 columns · gap 0px. Two equal outline-only customer statements separated by a faint vertical rule.

## Corner radius

| Element | Radius |
| --- | --- |
| capsules | 9999px (pill) |
| feature tiles | 16px |
| browser | 12px |
| conversion tiles | 28px |

## Surfaces and depth

### Shadows

| Name | Value | Use |
| --- | --- | --- |
| cool upper rim | `rgba(216, 236, 248, 0.2) 0px 1px 1px 0px inset, rgba(168, 216, 245, 0.06) 0px 24px 48px 0px inset` | Glass conversion cards; lighting comes from within the top edge, not a heavy exterior drop shadow. |

### Surfaces

#### Midnight canvas · level 0

**Use:** Continuous background.

**CSS:** `background: #05060f`

#### Luminous glass · level 1

**Use:** Large conversion panels.

**CSS:** `background: rgba(186, 207, 247, 0.02); border-radius: 28px; box-shadow: rgba(216, 236, 248, 0.2) 0px 1px 1px 0px inset, rgba(168, 216, 245, 0.06) 0px 24px 48px 0px inset; backdrop-filter: blur(4px)`

#### Feature glass · level 1

**Use:** Small illustrated capability cards.

**CSS:** `background: rgba(186, 214, 247, 0.01); border: 1px solid rgba(186, 214, 247, 0.06); border-radius: 16px; overflow: hidden`

## Components

### Sparse navigation

**Use:** Opening utility row.

**CSS:** `display: grid; height: 105px; align-items: center; justify-content: space-between`

### Glowing capsule

**Use:** Marketing actions throughout the page.

**CSS:** `display: flex; align-items: center; justify-content: center; height: 36px; padding: 0px 16px; border-radius: 9999px; background: rgba(186, 214, 247, 0.06); color: #d1e4fa; box-shadow: rgba(186, 215, 247, 0.12) 0px 0px 0px 1px inset; backdrop-filter: blur(4px)`

**States:** `focus-visible outline rgba(194,204,255,0.3) solid 2px`

### Ruled eyebrow

**Use:** Introduce a capability chapter or the opening.

**CSS:** `display: flex; justify-content: center; align-items: center; gap: 24px`

### Illustrated feature tile

**Use:** Concise capability proof.

**CSS:** `display: flex; flex-direction: column; justify-content: flex-end; width: 320px; height: 242px; max-width: 320px; border-radius: 16px; background: rgba(186, 214, 247, 0.01); overflow: hidden`

### Conversion choice

**Use:** Final illustrated route to action.

**CSS:** `display: flex; justify-content: center; align-items: flex-end; width: 442px; height: 332px; border-radius: 28px; background: rgba(186, 207, 247, 0.02); backdrop-filter: blur(4px); box-shadow: rgba(216, 236, 248, 0.2) 0px 1px 1px 0px inset, rgba(168, 216, 245, 0.06) 0px 24px 48px 0px inset`

## Do's and Don'ts

### Do

- Keep the continuous `#05060f` canvas visible between every major visual scene.
- Make raised edges with low-alpha cool light rather than gray opaque borders.
- Retain 36px capsule actions with 16px side padding.
- Use construction lines and tiny registration dots to tie text and imagery together.

### Don't

- Do not turn the blue atmosphere into full-width saturated blue sections.
- Do not apply the violet demo action color to the marketing navigation.
- Do not expand the 14px eyebrows into spaced uppercase editorial labels.
- Do not use broad exterior drop shadows as the primary card lighting; the material depends on inset upper rims.

## Motion and responsive

- **Transitions**: `0.45s cubic-bezier(0.6, 0.6, 0, 1)` for glass panels; subtle perimeter glints (`#c2ccff`) and inset rim highlights rather than large hover jumps.
- **Responsive breakpoints**: `440px`, `640px`, `940px`, `996px`, `1199px`, `1200px` — stack/collapse flanking panels gracefully on narrow viewports.
