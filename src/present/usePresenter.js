// Presenting: full screen or presenter view, the audience window, keys, taps and swipes, laser and pen, the drawing
// kept on the slide, click steps, notes, transitions. App.vue holds the refs the editor shares (presenting, the view,
// the clock) and draws the presenter; hooks.timer: what the timer key does (the rehearsal restarts its clock)
import { ref, reactive, computed, watch, nextTick, shallowRef } from 'vue'
import { format, deck, ui, nextShown, stepMove, notesParts, storeImage, cleanEl, uid } from '../core/store.js'
import * as A from '../core/actions.js'
import { t, lang } from '../core/i18n.js'
import { keyOf, kbd, comboOf, PRESENT_LABELS } from '../core/keys.js'
import { linkTarget } from '../slide/links.js'
import { openAudience } from './audience.js'
import { stayAwake } from './wake.js'
import { slidePoint, inkSvg } from './draw.js'
import { toggleSolution, resetQuiz } from './quiz.js'
import { resetLiveText } from './board.js'
import { resetLive } from './run.js'
import { morphSlides } from './morph.js'
import { reset as resetRun, holdAll, unlock } from './timer.js'

export function usePresenter({ presenter, presenting, presenterView, presentScale, started, now, phone, hooks = {} }) {
  const slide = A.slide
  const fitPresenter = () => {
    const narrow = phone.matches // phones: presenter view stacks slide, next slide and notes
    if (!presenterView.value) { presentScale.value = Math.min(innerWidth / format.w, innerHeight / format.h); return }
    if (narrow) { presentScale.value = Math.min((innerWidth - 32) / format.w, innerHeight * 0.4 / format.h); nextScale.value = 0.3; notesBelow.value = false; return }
    // the current slide as large as the screen allows next to a side column (time, next slide, notes) of a third, the bar below
    const side = Math.min(560, Math.max(300, innerWidth * 0.32))
    presentScale.value = Math.min((innerWidth - side - 72) / format.w, (innerHeight - 112) / format.h)
    // room below the slide (a 16:9 slide on a 16:10 screen): the notes go there, the next slide gets the side column
    notesBelow.value = innerHeight - 112 - format.h * presentScale.value >= 160
    nextScale.value = Math.min(innerWidth - 72 - format.w * presentScale.value, innerHeight * (notesBelow.value ? 0.6 : 0.36) * format.w / format.h) / format.w
  }
  const notesBelow = ref(false)
  const nextScale = ref(0.3)
  const clockNow = computed(() => new Date(now.value).toLocaleTimeString(lang.value, { hour: '2-digit', minute: '2-digit' }))
  // the audience's window (a second screen): this one becomes the presenter view
  const audience = shallowRef(null), audScale = ref(1)
  const fitAudience = () => { const w = audience.value?.win; if (w) audScale.value = Math.min(w.innerWidth / format.w, w.innerHeight / format.h) }
  function toggleAudience() {
    if (audience.value) return closeAudience()
    audience.value = openAudience({ title: deck.title || 'Slidecko', onKey: presentKey, onClose: () => { audience.value = null }, onResize: fitAudience })
    if (!audience.value) return A.toast(t('The browser blocked the second window. Allow pop-ups for this site.'))
    fitAudience()
    presenterView.value = true
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) // the presenter view in a window; the slides are full screen over there
    fitPresenter()
  }
  // with an audience window the presenter's player is the remote: the audience's copy follows it and plays the sound
  // (if that window may not start sound on its own, the presenter's copy keeps it)
  function mirrorMedia(e) {
    const m = e.target, id = m.closest?.('.media')?.dataset.asset, twin = id && audience.value?.root.querySelector(`.media[data-asset="${id}"] > :is(video, audio)`)
    if (!twin) return
    if (Math.abs(twin.currentTime - m.currentTime) > 0.3) twin.currentTime = m.currentTime
    if (e.type === 'play') { m.muted = true; twin.play().catch(() => { m.muted = false }) } else if (e.type === 'pause') twin.pause()
  }
  function closeAudience() { audience.value?.close(); audience.value = null }
  // the laser's point on the slide (it moves over this window's slide), for the audience's copy of it
  const laserOnSlide = () => { const r = laser.value && presenter.value?.querySelector('.pv-main')?.getBoundingClientRect(); return r && [(laser.value[0] - r.left) / presentScale.value, (laser.value[1] - r.top) / presentScale.value] }
  async function present(from = ui.slide) {
    ui.master = null
    ui.sel = []
    ui.editing = null
    A.go(deck.slides[from]?.hidden ? nextShown(deck.slides, from, 1) : from) // a hidden slide is skipped, unless nothing follows it
    presenting.value = true
    blank.value = null
    jump.value = ''
    tool.value = null
    overview.value = false
    strokes.value = []
    resetQuiz()
    resetLiveText()
    resetLive()
    clickStep.value = 0
    started.value = Date.now()
    unlock() // in the click that starts the presentation: a timer's sound can play later (iOS)
    await nextTick()
    presenter.value.focus()
    fitPresenter() // right away, not only once full screen is granted (no frame at the last presentation's size)
    await presenter.value.requestFullscreen?.().catch(() => {}) // without fullscreen it fills the window
    fitPresenter()
  }
  // a timer of its own while presenting, not saved: ± sets the minutes (0: a stopwatch) until it starts, a click starts it
  const extra = ref(null)
  const toggleExtra = () => { resetRun('pv-extra'); extra.value = extra.value ? null : reactive({ id: 'pv-extra', type: 'timer', seconds: 300 }) }
  watch(presenting, v => { stayAwake(v); if (!v) holdAll() }) // editing in between: timers go on only by a click (or by themselves when set to)
  function stopPresenting() {
    closeAudience()
    presenting.value = false
    tool.value = null
    if (document.fullscreenElement) document.exitFullscreen()
  }
  // laser pointer and pen: the drawing is for this slide only, a slide change wipes it (not saved)
  const tool = ref(null), strokes = ref([]), laser = ref(null) // 'laser' | 'pen' | 'arrow'; strokes in slide units; laser at screen [x, y]
  // pen colours readable on light and dark slides, stroke widths in slide units
  const INKS = ['#e5202a', '#facc15', '#16a34a', '#2563eb', '#ffffff'], WIDTHS = [3, 6, 12]
  const ink = reactive({ color: INKS[0], width: 6 })
  const drawing = computed(() => tool.value === 'pen' || tool.value === 'arrow')
  const setTool = n => { tool.value = tool.value === n ? null : n; laser.value = null }
  // kept drawings (switch in the pen bar, remembered here): on leaving the slide they become a picture on it, so every
  // export shows them and the editor can move or delete them; off: a slide change wipes them
  const keepInk = ref((() => { try { return localStorage.getItem('slides-builder:keep-ink') !== '0' } catch { return true } })())
  watch(keepInk, v => { try { localStorage.setItem('slides-builder:keep-ink', v ? '1' : '0') } catch { /* private mode */ } })
  async function saveInk(s, list) {
    if (!keepInk.value || !list.length || !s) return
    // the slide's drawing from an earlier presentation takes the new strokes, while it still covers the whole slide (not moved)
    const old = s.elements.find(e => e.type === 'image' && e.ink && !e.x && !e.y && e.w === format.w && e.h === format.h && deck.assets[e.asset]?.startsWith('data:image/svg+xml'))
    const before = old && await (await fetch(deck.assets[old.asset])).text()
    const file = new File([inkSvg(list, format.w, format.h, before)], 'drawing.svg', { type: 'image/svg+xml' })
    const { id, path } = await storeImage(file)
    // a new asset, not the old one changed in place: only a changed element is saved and undone, and a copy of the slide keeps its drawing
    if (old) return Object.assign(old, { asset: id, src: path })
    s.elements.push(cleanEl({ id: uid(), type: 'image', asset: id, src: path, x: 0, y: 0, w: format.w, h: format.h, alt: t('Drawing from the presentation'), ink: true }))
  }
  watch(() => ui.slide, (i, old) => { if (presenting.value) saveInk(deck.slides[old], strokes.value); strokes.value = [] })
  watch(presenting, v => { if (!v) { saveInk(deck.slides[ui.slide], strokes.value); strokes.value = [] } })
  // Chrome: a short Esc reaches the page in full screen (holding it still leaves), so Esc can drop the tool first
  watch(tool, v => v ? navigator.keyboard?.lock?.(['Escape'])?.catch(() => {}) : navigator.keyboard?.unlock?.())
  let stroke = null
  function penDown(e) {
    if (!e.isPrimary || e.button > 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = slidePoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), format.w, format.h)
    strokes.value.push({ pts: [p, p], color: ink.color, width: ink.width, arrow: tool.value === 'arrow' }) // two points: a tap leaves a dot
    stroke = strokes.value.at(-1)
  }
  function penMove(e) {
    if (!stroke || !e.isPrimary) return
    const p = slidePoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), format.w, format.h)
    if (stroke.arrow) stroke.pts[1] = p // an arrow is a straight line from where the drag began
    else stroke.pts.push(p)
  }
  const penUp = () => { stroke = null }
  const blank = ref(null) // 'black' | 'white': the screen goes blank while the audience should look at the speaker
  const jump = ref('') // typed slide number, Enter jumps there
  let jumpTimer = 0
  // hidden slides are skipped (a typed slide number still shows them)
  const clickStep = ref(0) // click steps revealed on the current slide
  const presentGo = (i, k = 0) => { blank.value = null; jump.value = ''; A.go(i); clickStep.value = k }
  // next/back: click steps first, then the slide (hidden slides are skipped)
  const presentStep = d => { const m = stepMove(deck.slides, ui.slide, clickStep.value, d); presentGo(m.slide, m.step) }
  const upNext = computed(() => stepMove(deck.slides, ui.slide, clickStep.value, 1))
  // Slidev's [click] markers in the notes: the part for the current step stands out and scrolls into view
  const notes = computed(() => notesParts(slide.value?.notes))
  const notesNow = computed(() => (notes.value.length > 1 ? notes.value.findLastIndex(p => p.step <= clickStep.value) : -1))
  watch(notesNow, () => nextTick(() => document.querySelector('.pv-notes .note-now')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })))
  // Slidev: the earlier slide's transition plays between two slides, reversed when going back
  const transition = ref('none')
  watch(() => ui.slide, (n, o) => {
    const name = deck.slides[Math.min(n, o)]?.transition || deck.transition
    transition.value = n < o ? { 'slide-left': 'slide-right', 'slide-right': 'slide-left', 'slide-up': 'slide-down', 'slide-down': 'slide-up' }[name] || name : name
    // Magic move: the old slide is still on screen here; it is replaced at once and its elements fly over to the new one
    const from = name === 'morph' && presenter.value?.querySelector('.pv-slide .slide')
    if (from) nextTick(() => morphSlides(from, presenter.value?.querySelector('.pv-slide .slide'), deck.slides[o], deck.slides[n]))
  })
  const resetTimer = () => { started.value = Date.now(); now.value = started.value }
  // every presenting key, shown with ? or H and the keyboard button; 'present-…' ids show the user's current key (keys.js)
  const PRESENT_KEYS = [
    [['→', 'Space', 'Enter'], 'Next step or slide'], [['←', 'Backspace'], 'Previous step or slide'], [['Home', 'End'], 'First / last slide'],
    [['12 Enter'], 'Jump to slide 12'], ...Object.entries(PRESENT_LABELS).map(([id, what]) => [[id, ...{ 'present-overview': ['G'], 'present-help': ['?'] }[id] || []], what]),
    [['Esc'], 'Put the tool away, then end presenting'],
  ]
  const presentKbd = x => (x.startsWith('present-') ? kbd(x) : x)
  // the remappable presenting keys; the fixed ones (arrows, digits, Esc, the aliases . , C G ?) stay below
  const PRESENT_ACTS = {
    'present-view': () => { presenterView.value = !presenterView.value; fitPresenter() },
    'present-black': () => { blank.value = blank.value === 'black' ? null : 'black' }, 'present-white': () => { blank.value = blank.value === 'white' ? null : 'white' },
    'present-timer': () => (hooks.timer ? hooks.timer() : resetTimer()),
    'present-quiz': () => { for (const el of deck.slides[ui.slide]?.elements || []) if (el.type === 'quiz') toggleSolution(el.id) },
    'present-laser': () => setTool('laser'), 'present-draw': () => setTool('pen'), 'present-arrow': () => setTool('arrow'),
    'present-erase': () => { strokes.value = [] }, 'present-undo': () => { strokes.value = strokes.value.slice(0, -1) }, 'present-overview': () => { overview.value = true }, 'present-help': () => { keysHelp.value = !keysHelp.value },
  }
  const keysHelp = ref(false)
  const overview = ref(false), recorder = ref()
  const closeOverview = async () => { overview.value = false; await nextTick(); presenter.value?.focus() } // after the modal is gone: until then the presenter is inert
  const recordTalk = async () => { await present(); recorder.value?.open() }
  function presentKey(e) {
    if (e.target.closest?.('.el.board, .el.run textarea')) return // typing into a notes box or runnable code (Esc first ends the typing there)
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('button')) return // a focused button is pressed, the slide stays
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey
    if (plain && /^[0-9]$/.test(e.key)) {
      jump.value += e.key
      clearTimeout(jumpTimer)
      jumpTimer = setTimeout(() => { jump.value = '' }, 2000)
      return e.preventDefault()
    }
    if (e.key === 'Enter' && jump.value) { clearTimeout(jumpTimer); presentGo(+jump.value - 1); return e.preventDefault() }
    const k = e.key.toLowerCase(), combo = comboOf(e)
    const act = combo && Object.keys(PRESENT_ACTS).find(id => keyOf(id) === combo)
    if (act) { PRESENT_ACTS[act](); return e.preventDefault() }
    if (comboOf(e) === 'mod+z') { PRESENT_ACTS['present-undo'](); return e.preventDefault() } // as in the editor
    const alias = plain && { '.': 'present-black', ',': 'present-white', c: 'present-erase', g: 'present-overview' }[k] // g: Slidev's go-to, the overview takes a typed number too
    if (alias || e.key === '?') { PRESENT_ACTS[alias || 'present-help'](); return e.preventDefault() }
    if (e.key === 'Escape' && keysHelp.value) { keysHelp.value = false; return e.preventDefault() }
    if (e.key === 'Escape' && tool.value) { tool.value = null; return e.preventDefault() }
    const d = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1, Backspace: -1 }[e.key]
    if (d) presentStep(d)
    else if (e.key === 'Home') presentGo(nextShown(deck.slides, -1, 1))
    else if (e.key === 'End') presentGo(nextShown(deck.slides, deck.slides.length, -1))
    else if (e.key === 'Escape') stopPresenting()
    else return
    e.preventDefault()
  }
  // touch: a horizontal swipe changes the slide, and the click that may follow it does not advance again
  let swipe = null, swiped = false
  function swipeDown(e) {
    swiped = false
    swipe = !tool.value && e.pointerType === 'touch' && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 } : null
  }
  function swipeMove(e) { if (swipe?.id === e.pointerId) Object.assign(swipe, { dx: e.clientX - swipe.x, dy: e.clientY - swipe.y }) }
  function swipeUp(e) {
    if (swipe?.id !== e.pointerId) return
    const { dx, dy } = swipe
    swipe = null
    if (Math.abs(dx) <= 40 || Math.abs(dx) <= Math.abs(dy)) return
    swiped = true
    presentStep(dx < 0 ? 1 : -1)
  }
  function presentClick(e, width = innerWidth) {
    if (swiped) { swiped = false; return }
    const a = e.target.closest('a[href]')
    // a link to a slide jumps there (one to a deleted slide does nothing); others open in a new tab
    const to = a && linkTarget(a.getAttribute('href'))
    if (to) { e.preventDefault(); const i = deck.slides.findIndex(s => s.id === to); if (i >= 0) presentGo(i); return }
    if (a) { e.preventDefault(); return window.open(a.href, '_blank', 'noopener') } // the app tab stays
    if (tool.value) return // pointing or drawing does not turn the slide
    // composedPath: the path at the click; a picker's or quiz's own handler may have replaced the clicked node already (detached, closest finds nothing)
    if (e.composedPath().some(n => n.matches?.('iframe, .pv-side, .pv-bar, .pv-clock, .timer-face, .picker-face, .el.board, .quiz-tile, .quiz-reveal, .run-bar'))) return // a timer click starts the timer, a picker click draws, not the next slide
    presentStep(e.clientX < width / 4 ? -1 : 1) // the left edge goes back: touch screens have no arrow keys
  }
  const elapsed = computed(() => { const s = Math.max(0, Math.floor((now.value - started.value) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` })
  return { PRESENT_ACTS, fitPresenter, notesBelow, nextScale, clockNow, audience, audScale, toggleAudience, mirrorMedia, closeAudience, laserOnSlide, present, extra, toggleExtra, stopPresenting, tool, strokes, laser, INKS, WIDTHS, ink, drawing, setTool, keepInk, penDown, penMove, penUp, blank, jump, clickStep, presentGo, presentStep, upNext, notes, notesNow, transition, resetTimer, PRESENT_KEYS, presentKbd, keysHelp, overview, recorder, closeOverview, recordTalk, presentKey, swipeDown, swipeMove, swipeUp, presentClick, elapsed }
}
