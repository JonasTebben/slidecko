// Slidev frontmatter lines and the names the editor shares with it, without the Markdown parser (marked): the editor
// needs these from the start, parseSlidev.js (and marked) loads on first import
export const fmGet = (fm, key) => fm?.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1].trim().replace(/^['"]|['"]$/g, '')
// slide transitions the editor offers (Slidev's built-in names); 'none' turns the project's default off for one slide
export const TRANSITIONS = ['none', 'fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'morph']
// Magic move is Slidev's `view-transition` (older exports wrote `transition: fade` plus `slidecko-transition: morph`)
export const trOf = fm => (fmGet(fm, 'slidecko-transition') === 'morph' || fmGet(fm, 'transition') === 'view-transition' ? 'morph' : fmGet(fm, 'transition'))
// Slidev hides a slide with `hide: true` (alias `disabled: true`)
export const fmHidden = fm => fmGet(fm, 'hide') === 'true' || fmGet(fm, 'disabled') === 'true'
// entrance effects of an element that appears on click (fade, the default, has no name): Slidev's v-motion start state
export const EFFECTS = { 'fly-left': '{ x: -120 }', 'fly-right': '{ x: 120 }', 'fly-up': '{ y: 120 }', zoom: '{ scale: 0.6 }' }
