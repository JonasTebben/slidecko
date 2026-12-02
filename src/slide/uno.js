// Slidev styles slide content with UnoCSS utility classes (`flex gap-16`, `max-w-82`, …). The same
// generator runs here in the browser, scoped to slides, for every class the deck uses.
// created on first use: UnoCSS loads only once a slide uses a utility class
let generator
const style = document.head.appendChild(document.createElement('style'))
style.id = 'uno'
let tokens = new Set()

// markup: any text containing class attributes; CSS for new tokens is appended
export async function applyUno(markup) {
  const found = [...(markup.match(/class="([^"]*)"/g) || [])].flatMap(c => c.slice(7, -1).split(/\s+/)).filter(t => t && !tokens.has(t))
  if (!found.length) return
  for (const t of found) tokens.add(t)
  generator ||= Promise.all([import('@unocss/core'), import('@unocss/preset-wind3')]).then(([{ createGenerator }, { default: presetWind3 }]) => createGenerator({ presets: [presetWind3({ preflight: false })] }))
  const { css } = await (await generator).generate(tokens, { preflights: false, scope: '.slide' })
  style.textContent = css
}
