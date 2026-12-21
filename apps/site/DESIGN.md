# CineBox web — design system

The site is a private screening room. Warm charcoal walls, projector gold light, cream
paper labels. Film-print language: reel, gate, cue mark, condition report, "206 Seekable".

It must not look like a streaming catalogue clone. No neon, no glass, no gradient text,
no floating phone mockups, no emoji.

## Tokens

Colour

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#171a20` | page ground |
| `--tile` | `#1c2026` | panels, cards |
| `--surface` | `#20242a` | bars, drawers |
| `--raised` | `#292d34` | hover, chips |
| `--border` | `#34383e` | hairlines |
| `--border-strong` | `#45494f` | dividers on text rows |
| `--text` | `#ede9df` | primary text, same as cream |
| `--text-secondary` | `#c5c1b8` | body copy |
| `--text-muted` | `#aba9a4` | labels, metadata |
| `--gold` | `#f6c752` | action, focus, live status |
| `--gold-dim` | `#b8912f` | section indices, rules |
| `--success` | `#3fc07a` | verified status |
| `--warning` | `#e5a93b` | probing |
| `--error` | `#f2637b` | dead prints |

Cream `#ede9df` is also the paper fill for the vault panel. On cream, text is `#171a20`.

Type

- Display: `Caladea` 700. Headlines, film titles, wordmark. Line height 0.9 to 1.0,
  letter spacing -0.02em to -0.035em.
- UI: `Cantarell`. Body, labels, buttons, metadata.
- Labels: 10 to 12px, weight 700, letter spacing 0.12em to 0.22em, uppercase.
- Body: 15.5 to 17px, line height 1.55 to 1.65. Ledes cap at 54ch.

Space

- `--margin`: clamp(20px, 4vw, 48px).
- Content max width 1320px.
- `--section-y`: clamp(72px, 10vw, 128px).
- Radii: 10, 12, 16, 24, 28, 999.

Motion

- Ease `cubic-bezier(0.22, 1, 0.36, 1)`.
- Reveals: 700ms fade and 24px rise, once, via IntersectionObserver.
- Hero still: 26s scale from 1.08 to 1.
- Probe sequence: 340ms stagger per release row.
- Everything collapses under `prefers-reduced-motion: reduce`.

## Layout rules

- Hero is full-bleed still with a left-to-right charcoal scrim. Copy bottom-left, cream
  print label bottom-right.
- Every section starts with a gold-dim index (`01 / The Print`) and a two-column head:
  headline left, one paragraph right.
- Demos are built in HTML and CSS, never screenshots. They must stay legible at 390px.
- Paper appears once, for the vault. Do not add more light sections.
- Borders are 1px. No shadows except the hero print label and the TV set.

## Copy rules

- Short declarative sentences. Technical nouns kept exact.
- Status is always text plus colour, never colour alone.
- Demo data is labelled as demo data. No invented real catalogue entries.
- Legal copy stays verbatim in the footer and legal pages.

## Files

- `index.html` — all page markup, meta, JSON-LD. Content must render without JS.
- `src/content.ts` — demo prints for the inspector.
- `src/main.ts` — reveals, probe animation, player, D-pad, tabs, copy, release sync.
- `src/style.css` — everything above.
- `public/assets/stills/` — public-domain and CC BY stills, credited in the footer.
