import assert from 'node:assert/strict'
import { parseSlidev, headFormat, fmGet } from '../import/parseSlidev.js'
import { toSlidev, slideToMarkdown, imagePath, flowHash, slidevNames, slideHash } from './toSlidev.js'

const box = { x: 0, y: 0, w: 400, h: 100 }

test('text "<" and entity-like text stay text, code stays code', () => {
  const el = { id: 'a', type: 'text', ...box, html: '<p>List&lt;T&gt; and &lt;div&gt;, &amp;lt; literal, <code>&lt;b&gt;</code></p>' }
  const md = slideToMarkdown({ layout: 'default', elements: [el] })
  assert.ok(!/<T>|<div>,/.test(md), md) // raw tags would break Slidev's Vue compile
  assert.match(md, /`<b>`/)
  assert.equal(parseSlidev(md)[0].blocks[0].html.trim(), el.html)
  const tbl = { id: 't', type: 'table', ...box, header: true, preset: 'theme', rows: [['a&lt;b', 'x'], ['1', '2']] }
  assert.match(slideToMarkdown({ layout: 'default', elements: [tbl] }), /\| a&lt;b \| x \|/)
})

test('img attributes with quotes stay one attribute', () => {
  const el = { id: 'a', type: 'text', ...box, html: '<p><img src="./x.png" style="font-family: &quot;A B&quot;"></p>' }
  assert.match(slideToMarkdown({ layout: 'default', elements: [el] }), /<img src="\.\/x\.png" style="font-family: &quot;A B&quot;" \/>/)
})

test('a "---" line in the notes does not split the slide', () => {
  const md = toSlidev({ title: 'T', theme: 'hell', slides: [{ layout: 'default', notes: 'a\n---\nb', elements: [{ id: 'a', type: 'text', ...box, html: '<p>x</p>' }] }] }).files['slides.md']
  const s = parseSlidev(md)
  assert.equal(s.length, 1)
  assert.match(s[0].notes, /a\n ?---\nb/)
})

test('a malformed escape in an image path does not throw', () => {
  assert.equal(imagePath('/images/100%.png'), 'images/100%.png')
  assert.equal(imagePath('./images/a%20b.png'), 'images/a b.png')
})

test('transitions: project default in the headmatter, own ones in the slide frontmatter, read back', () => {
  const hi = { id: 'a', type: 'text', ...box, html: '<p>Hi</p>' }
  const slides = [{ layout: 'default', elements: [hi] }, { layout: 'default', transition: 'slide-up', elements: [hi] }, { layout: 'default', transition: 'slide-down', elements: [hi] }, { layout: 'default', transition: 'none', elements: [hi] }, { layout: 'default', fm: 'transition: fade', elements: [hi] }]
  const md = toSlidev({ title: 'T', theme: 'hell', entry: 'slides.md', transition: 'slide-left', slides }, {}).files['slides.md']
  assert.equal(headFormat(md).transition, 'slide-left')
  // slide 4 follows the default again: its old `transition: fade` is gone
  assert.deepEqual(parseSlidev(md).map(s => s.transition), ['slide-left', 'slide-up', 'slide-down', 'none', undefined])
  // no default: nothing written; a Slidev transition the editor does not offer stays
  const plain = toSlidev({ title: 'T', theme: 'hell', entry: 'slides.md', transition: 'none', slides: [{ layout: 'default', fm: 'transition: fade-out', elements: [hi] }, { layout: 'default', elements: [hi] }] }, {}).files['slides.md']
  assert.deepEqual(parseSlidev(plain).map(s => s.transition), ['fade-out', undefined])
  assert.equal(headFormat(plain).transition, undefined)
})

test('Magic move: Slidev\'s view-transition, paired elements share a view-transition-name; the older marker is read and replaced', () => {
  const t = (id, html, x = 0) => ({ id, type: 'text', ...box, x, html })
  const slides = [
    { layout: 'default', elements: [t('a', '<p>Hi</p>'), t('b', '<p>Only here</p>')] },
    { layout: 'default', transition: 'morph', elements: [t('c', '<p>Hi</p>', 300), t('d', '<p>New</p>')] },
    { layout: 'default', transition: 'fade', fm: 'transition: fade\nslidecko-transition: morph', elements: [t('e', '<p>Hi</p>', 600)] },
    { layout: 'default', elements: [t('f', '<p>Hi</p>')] },
  ]
  const md = toSlidev({ title: 'T', theme: 'hell', entry: 'slides.md', transition: 'morph', slides }, {}).files['slides.md']
  assert.equal(headFormat(md).transition, 'morph')
  assert.match(md.split('\n---')[0], /^transition: view-transition$/m)
  assert.deepEqual(parseSlidev(md).map(s => s.transition), ['morph', 'morph', 'fade', undefined])
  assert.doesNotMatch(md, /slidecko-transition/)
  // "Hi" glides over slides 1 → 2 → 3 under one name; the fade after slide 3 pairs nothing
  const names = [...md.matchAll(/view-transition-name:([\w-]+)/g)].map(m => m[1])
  assert.deepEqual(names, ['mm-1', 'mm-1', 'mm-1'])
  const old = { layout: 'default', fm: 'transition: fade\nslidecko-transition: morph', transition: 'morph', elements: [t('a', '<p>Hi</p>')] }
  assert.equal(parseSlidev(slideToMarkdown(old))[0].transition, 'morph')
  assert.match(slideToMarkdown(old), /^transition: view-transition$/m)
})

test('a new slide in its preset arrangement is plain Markdown until it is moved', async () => {
  const { flowHash, flowable } = await import('./toSlidev.js')
  const s = { layout: 'default', elements: [
    { id: 'b', type: 'text', x: 56, y: 110, w: 868, h: 108, html: '<ul><li>One</li><li>Two</li></ul>' },
    { id: 'a', type: 'text', title: true, x: 56, y: 40, w: 868, h: 40, html: '<h1>Title</h1>' }] }
  assert.ok(flowable(s.elements))
  s.flow = flowHash(s)
  s.elements[0].html = '<ul><li>One</li><li>Two</li><li>Three</li></ul>' // typing keeps it Markdown
  s.elements[0].h = 140
  assert.equal(slideToMarkdown(s), '# Title\n\n-   One\n-   Two\n-   Three\n')
  s.elements[0].x = 80 // rearranged: positioned boxes again
  assert.match(slideToMarkdown(s), /position:absolute/)
  assert.ok(!flowable([{ type: 'text', x: 56, w: 410 }, { type: 'text', x: 514, w: 410 }])) // two columns
})

test('a timer is written with its start value and data-timer for the import', () => {
  const md = slideToMarkdown({ layout: 'default', elements: [{ id: 't', type: 'timer', ...box, seconds: 600 }] })
  assert.match(md, /<div data-timer="600" style="position:absolute[^"]*">\n\n10:00\n\n<\/div>/)
})

test('a picker keeps its names in one escaped data-picks attribute that reads back to the same list', () => {
  const names = ['Ana "A" <b>', 'Ben & Co', '{{ x }}', 'Line\nbreak']
  const md = slideToMarkdown({ layout: 'default', elements: [{ id: 'p', type: 'picker', ...box, names }] })
  const attr = md.match(/<div data-picks="([^"]*)" style="position:absolute[^"]*">/)[1]
  assert.doesNotMatch(attr, /[<>\n]/)
  // what the browser's dataset gives the import
  assert.deepEqual(JSON.parse(attr.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')), names)
  assert.match(md, /🎲 Ana/)
})

test('line and paragraph spacing go into the box style, with their CSS in style.css only when used', () => {
  const el = { id: 's', type: 'text', ...box, html: '<p>a</p><p>b</p>', line: 1.5, para: 12 }
  assert.match(slideToMarkdown({ layout: 'default', elements: [el] }), /;--lh:1\.5;--ps:12px/)
  assert.doesNotMatch(slideToMarkdown({ layout: 'default', elements: [{ ...el, line: undefined, para: undefined }] }), /--lh|--ps/)
})

test('a text box with its own font size gets its headings sized too, through style.css only when used', () => {
  const el = { id: 'h', type: 'text', ...box, html: '<h3>Big</h3>', fontSize: 48 }
  const css = d => toSlidev({ title: 'T', theme: 'hell', slides: [{ layout: 'default', elements: [d] }] }, {}).files['style.css'] || ''
  assert.match(css(el), /\/\* sizes \(Slidecko\) \*\/\n.*h3.*font-size: inherit/)
  assert.doesNotMatch(css({ ...el, fontSize: undefined }), /sizes \(Slidecko\)/)
  // exported again from an imported project: the block is replaced, not repeated
  const again = toSlidev({ title: 'T', theme: 'hell', slides: [{ layout: 'default', elements: [el] }] }, { 'style.css': css(el) }).files['style.css']
  assert.equal(again.match(/sizes \(Slidecko\)/g).length, 1)
})

test('a notes box keeps its "editable while presenting" flag as --board in its box style', () => {
  const el = { id: 'n', type: 'text', ...box, html: '<ul><li>idea</li></ul>', board: true }
  assert.match(slideToMarkdown({ layout: 'default', elements: [el] }), /<div style="position:absolute[^"]*;--board:1[^"]*">/) // positioned, not flowed
  assert.doesNotMatch(slideToMarkdown({ layout: 'default', elements: [{ ...el, board: undefined }] }), /--board/)
})

test('a quiz is written as text, the correct answer boxed on the next click, and data-quiz brings it back', () => {
  const el = { id: 'q', type: 'quiz', ...box, question: 'Is "a" > b & <c> {{ x }}?', answers: [{ text: 'Yes <i>', correct: true }, { text: 'No' }] }
  const md = slideToMarkdown({ layout: 'default', elements: [el] })
  const attr = md.match(/<div data-quiz="([^"]*)"/)[1]
  assert.ok(!/[<>]/.test(attr)) // a ">" would end the tag for the Vue-safety pass
  const data = JSON.parse(attr.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
  assert.deepEqual(data, { question: el.question, answers: el.answers })
  assert.match(md, /- <span v-mark\.box\.green>\*\*A\*\* Yes &lt;i><\/span>/)
  assert.match(md, /- \*\*B\*\* No$/m)
})

test('entrance effect: v-motion from its start state into place on its click; read back from :initial', async () => {
  const { clickAttrs } = await import('../import/parseSlidev.js')
  const md = slideToMarkdown({ layout: 'default', elements: [{ id: 'a', type: 'shape', shape: 'rect', ...box, fill: '#000', click: 2, effect: 'fly-left' }] })
  assert.match(md, /v-click="1" v-motion :initial="\{ x: -120 \}" :click-1="\{ x: 0, y: 0, scale: 1 \}"/)
  const attrs = { ':initial': '{ x: -120 }', 'v-click': '1' }
  assert.equal(clickAttrs(k => attrs[k] ?? null, 0).effect, 'fly-left')
  for (const [init, fx] of [['{ x: 80, opacity: 0 }', 'fly-right'], ['{ y: 50 }', 'fly-up'], ['{ scale: 0.5 }', 'zoom'], ['{ y: -50 }', undefined]]) assert.equal(clickAttrs(k => ({ ':initial': init, 'v-click': '' })[k] ?? null, 0).effect, fx)
})

test('appear on click: the box gets Slidev’s v-click with its step, which the import reads back', async () => {
  const { clickOf } = await import('../import/parseSlidev.js')
  const md = slideToMarkdown({ layout: 'default', elements: [{ id: 'a', type: 'text', ...box, html: '<p>x</p>', click: 2 }, { id: 'b', type: 'image', ...box, src: '/a.png', click: 1 }, { id: 'c', type: 'shape', shape: 'rect', ...box }] })
  assert.match(md, /<div v-click="2" style="position:absolute/)
  assert.match(md, /<img v-click="1" src="\/a\.png"/)
  assert.equal(md.match(/v-click/g).length, 2)
  assert.deepEqual([...md.matchAll(/v-click="(\d+)"/g)].map(m => clickOf(m[1], 0)), [2, 1])
  // Slidev's relative forms: an empty v-click (and "+1") is the step after the last one
  assert.deepEqual([clickOf('', 0), clickOf('', 3), clickOf('+2', 1), clickOf('4', 9)], [1, 4, 3, 4])
})

test('list items one by one: each list in Slidev’s <v-clicks> at its step, later v-clicks moved back, read back by the parser', () => {
  const html = '<h2>T</h2><ul><li>a<ul><li>n</li></ul></li><li>b</li></ul><p>mid</p><ol><li>c</li></ol>'
  const els = [{ id: 'a', type: 'text', ...box, html, clickItems: true, click: 1 }, { id: 'b', type: 'text', ...box, html: '<p>z</p>', click: 2 }]
  const md = slideToMarkdown({ layout: 'default', elements: els })
  assert.match(md, /<div v-click="1" style="[^"]*">\n\n## T\n\n<v-clicks at="1">\n\n- +a\n +- +n\n- +b\n\n<\/v-clicks>\n\nmid\n\n<v-clicks at="3">\n\n1\. +c\n\n<\/v-clicks>\n\n<\/div>/)
  assert.match(md, /<div v-click="4"/) // after the three items
  // valid Markdown inside the box: the parser gets the lists as HTML inside <v-clicks>, which the import turns back into the option
  const block = parseSlidev(md)[0].blocks[0]
  assert.match(block.html, /^<h2>T<\/h2>\n<v-clicks at="1"><ul>[\s\S]*<\/ul>\n<\/v-clicks><p>mid<\/p>\n<v-clicks at="3"><ol>\n<li>c<\/li>\n<\/ol>\n<\/v-clicks>$/)
  assert.deepEqual(block.box, box)
  // flowed: the same <v-clicks> in plain Markdown; without the option no <v-clicks>
  const flowed = { layout: 'default', elements: [{ ...els[0], click: undefined }] }
  assert.match(slideToMarkdown({ ...flowed, flow: flowHash(flowed) }), /^## T\n\n<v-clicks at="1">\n\n- +a/)
  assert.ok(!/v-clicks/.test(slideToMarkdown({ layout: 'default', elements: [{ ...els[0], clickItems: undefined }] })))
})

test('static exports get each quiz slide twice: as asked and with the solution', async () => {
  const { withSolutions } = await import('../present/quiz.js')
  const q = { id: 'q', type: 'quiz' }, t = { id: 't', type: 'text' }
  const out = withSolutions([{ id: 'a', elements: [t] }, { id: 'b', elements: [t, q] }])
  assert.deepEqual(out.map(s => s.id), ['a', 'b', 'b-solution'])
  assert.equal(out[1].elements[1].solved, undefined) // the original stays unsolved
  assert.equal(out[2].elements[1].solved, true)
  assert.equal(out[2].elements[0], t)
})

test('fields show the slide number, count and an escaped project title', async () => {
  const { fillFields } = await import('./toSlidev.js')
  assert.equal(fillFields('<p>Slide <span data-field="page">#</span> / <span data-field="total">9</span> · <span data-field="title"></span></p>', { page: 3, total: 12, title: 'A <b> & B' }),
    '<p>Slide <span data-field="page">3</span> / <span data-field="total">12</span> · <span data-field="title">A &lt;b&gt; &amp; B</span></p>')
  assert.equal(fillFields('<p>{{ x }}</p>', { page: 1 }), '<p>{{ x }}</p>')
})

test('Slidev export: the master is global-top.vue, a decorated layout layouts/<name>.vue; plain layouts and unchanged slides stay as they are', async () => {
  const { readLayers } = await import('./toSlidev.js')
  const field = { id: 'f', type: 'text', x: 800, y: 500, w: 120, h: 30, html: '<p>{{ <span data-field="page">#</span></p>' }
  const layouts = [
    { id: 'title', name: 'Title slide', layout: 'cover', elements: [{ id: 'p', type: 'text', placeholder: true, ...box, html: '<h1>T</h1>' }] },
    { id: 'brand', name: 'Brand cover', layout: 'cover', elements: [{ id: 'b', type: 'shape', shape: 'rect', x: 0, y: 0, w: 980, h: 20, fill: '#123456', stroke: 'none', strokeWidth: 0, radius: 0 }, field] },
    { id: 'cv', name: 'Cover', layout: 'default', elements: [{ id: 'x', type: 'shape', shape: 'rect', ...box, fill: '#000', stroke: 'none' }] }, // its name is a Slidev layout's
  ]
  const md = '# Hello\n'
  const slides = [
    { layout: 'cover', type: 'title', md, hash: 0, elements: [] },
    { layout: 'cover', type: 'brand', md, elements: [], hideMaster: true },
    { layout: 'default', type: 'cv', elements: [{ id: 'y', type: 'text', ...box, html: '<p>x</p>' }] },
  ]
  const { slideHash } = await import('./toSlidev.js')
  for (const s of slides) s.hash = slideHash(s)
  const { files } = toSlidev({ title: 'T', theme: 'hell', slides, master: [field], layouts }, { 'global-bottom.vue': '<!-- slidecko-master {} -->', 'layouts/old.vue': '<!-- slidecko-layout {} -->', 'layouts/mine.vue': '<template />' })
  const out = parseSlidev(files['slides.md'])
  assert.deepEqual(out.map((s, i) => (i || /^layout:/m.test(s.fm) ? s.layout : 'cover')), ['cover', 'brand-cover', 'cover-layout']) // slide 1 without a layout: Slidev's cover
  assert.equal(out[0].md.trim(), md.trim()) // unchanged slide: its Markdown as imported
  assert.match(files['slides.md'], /hideMaster: true/)
  assert.ok(!files['layouts/old.vue'] && !files['global-bottom.vue'] && files['layouts/mine.vue']) // an earlier export's file goes, the project's own stays
  const vue = files['layouts/brand-cover.vue']
  assert.match(vue, /class="slidev-layout cover"[\s\S]*fill="#123456"[\s\S]*<slot \/>/)
  assert.match(vue, /<span v-pre>\{\{<\/span> <span data-field="page">\{\{ \$nav\.currentPage \}\}<\/span>/)
  assert.match(files['global-top.vue'], /hideMaster[\s\S]*\$nav\.currentPage/)
  // read back: the editable master and layouts, and which file a slide names
  const back = readLayers(files)
  assert.equal(back.master[0].html, field.html)
  const brand = back.layouts.find(l => l.slug === 'brand-cover')
  assert.deepEqual([brand.id, brand.name, brand.layout, brand.elements.length], ['brand', 'Brand cover', 'cover', 2])
})

test('slidevNames: only decorated layouts get a name, clear of Slidev and theme layouts', () => {
  const bar = { id: 'b', type: 'shape', shape: 'rect', x: 0, y: 0, w: 10, h: 10 }
  const names = slidevNames([{ id: 'a', name: 'Cover', layout: 'cover', elements: [bar] }, { id: 'p', name: 'Plain', layout: 'default', elements: [] }, { id: 'c', name: 'Mein Brand', layout: 'default', elements: [bar] }], 'hell')
  expect(names).toEqual({ a: 'cover-layout', c: 'mein-brand' })
})

test('planned times: per slide in the frontmatter, the talk length as Slidev duration, read back', () => {
  const hi = { id: 'a', type: 'text', ...box, html: '<p>Hi</p>' }
  const slides = [{ layout: 'default', elements: [hi] }, { layout: 'default', duration: 90, elements: [hi] }, { layout: 'default', fm: 'plannedTime: 30', elements: [hi] }]
  const md = toSlidev({ title: 'T', theme: 'hell', entry: 'slides.md', transition: 'none', duration: 1200, slides }, {}).files['slides.md']
  assert.equal(headFormat(md).duration, 1200)
  assert.match(md, /^duration: 20min$/m)
  assert.deepEqual(parseSlidev(md).map(s => s.fm?.match(/plannedTime: (\d+)/)?.[1]), [undefined, '90', undefined]) // slide 3's time was removed
  // values that mean the same stay as written
  const fm = 'theme: default\ntitle: T\nduration: 1200s\nplannedTime: 45'
  const again = toSlidev({ title: 'T', theme: 'hell', entry: 'slides.md', transition: 'none', duration: 1200, slides: [{ layout: 'default', fm, duration: 45, elements: [hi] }] }, {}).files['slides.md']
  assert.ok(again.startsWith(`---\n${fm}\nlayout: default\n---`)) // slide 1 names default, Slidev would show a cover
})

test('click variants: disappear as v-click.hide, ranges as v-click="[a, b]" with their steps; code steps and note markers stay', async () => {
  const { slideHash } = await import('./toSlidev.js')
  const els = [{ id: 'a', type: 'text', ...box, html: '<p>a</p>', clickUntil: 5 }, { id: 'b', type: 'text', ...box, html: '<p>b</p>', click: 2, clickUntil: 5 }, { id: 'c', type: 'code', ...box, code: 'x\ny', lang: 'js', meta: '{1|2}' }]
  const md = slideToMarkdown({ layout: 'default', elements: els, notes: 'Start [click] then [click:2] end' })
  assert.match(md, /<div v-click\.hide="2" style=/) // steps 2 and 5 are the first and second
  assert.match(md, /<div v-click="\[1, 2\]" style=/)
  assert.match(md, /```js \{1\|2\}\n/)
  assert.match(md, /Start \[click\] then \[click:2\] end/)
  // an imported slide not changed since: written back byte for byte, whatever Slidev syntax it uses
  const orig = '<div v-click.hide>gone</div>\n\n<v-after>with it</v-after>\n\n```ts {1|3-4|all}\ncode\n```\n\n<!--\nIntro [click] next\n-->'
  const s = { layout: 'default', elements: els, md: orig }
  s.hash = slideHash(s)
  assert.equal(slideToMarkdown(s), orig + '\n')
})
test('an icon is written as Slidev’s Iconify component in its box, and its set lands in package.json once', () => {
  const icon = { id: 'i', type: 'icon', x: 10, y: 20, w: 64, h: 64, icon: 'mdi:home', body: '<path d="M0 0"/>', view: '0 0 24 24', color: '#dc2626' }
  assert.match(slideToMarkdown({ layout: 'default', elements: [icon] }), /<div style="position:absolute;left:10px;top:20px;width:64px;height:64px">\n\n<mdi-home style="width:100%;height:100%;color:#dc2626" aria-hidden="true" \/>\n\n<\/div>/)
  const two = [icon, { ...icon, id: 'j', icon: 'carbon:home' }, { ...icon, id: 'k' }]
  const deps = JSON.parse(toSlidev({ slides: [{ layout: 'default', elements: two }] }).files['package.json']).dependencies
  assert.equal(deps['@iconify-json/mdi'], '^1.2.0')
  assert.equal(deps['@iconify-json/carbon'], '^1.2.0')
  // a project's own version stays
  const own = JSON.stringify({ dependencies: { '@iconify-json/mdi': '1.1.0' } })
  assert.equal(JSON.parse(toSlidev({ slides: [{ layout: 'default', elements: [icon] }] }, { 'package.json': own }).files['package.json']).dependencies['@iconify-json/mdi'], '1.1.0')
  assert.ok(!toSlidev({ slides: [{ layout: 'default', elements: [] }] }).files['package.json'].includes('iconify'))
})

test('a picker writes its style, heading and icon as data-* attributes', () => {
  const md = slideToMarkdown({ layout: 'default', elements: [{ id: 'p', type: 'picker', ...box, names: ['a'], look: 'solid', heading: 'Next "one"', icon: 'mdi:star', body: '<path/>' }] })
  assert.match(md, / data-look="solid" data-heading="Next &quot;one&quot;" data-pick-icon="mdi:star" /)
  assert.match(slideToMarkdown({ layout: 'default', elements: [{ id: 'q', type: 'quiz', ...box, question: 'q', answers: [{ text: 'a' }, { text: 'b' }], look: 'list' }] }), /&quot;look&quot;:&quot;list&quot;/)
})

test('slide number and count in a slide are written as Slidev components and read back as fields', async () => {
  const { slideToMarkdown } = await import('./toSlidev.js')
  const { slidevComponents } = await import('../import/parseSlidev.js')
  const md = slideToMarkdown({ layout: 'default', elements: [{ id: 'a', type: 'text', x: 0, y: 0, w: 300, h: 40, html: '<p>Slide <span data-field="page">3</span> of <span data-field="total">9</span>, <span data-field="title">T</span></p>' }] })
  assert.match(md, /Slide <SlideCurrentNo \/> of <SlidesTotal \/>, T/)
  assert.equal((slidevComponents(md).match(/data-field="(page|total)"/g) || []).length, 2)
})

test("the picture of Slidev's image layouts is not written twice; after a layout change it is an image of its own", async () => {
  const { slideToMarkdown } = await import('./toSlidev.js')
  const pic = { id: 'p', type: 'image', asset: 'A', src: '/pic.png', x: 490, y: 0, w: 490, h: 552 }
  const text = { id: 't', type: 'text', x: 0, y: 0, w: 300, h: 40, html: '<p>Hi</p>' }
  assert.doesNotMatch(slideToMarkdown({ layout: 'image-right', fm: 'layout: image-right\nimage: /pic.png', elements: [pic, text] }), /pic\.png\)|<img/)
  assert.match(slideToMarkdown({ layout: 'default', fm: 'layout: image-right\nimage: /pic.png', elements: [pic, text] }), /pic\.png/)
})

test('a code group is written as ::code-group with the tab names, and MDC switched on', () => {
  const el = { id: 'c', type: 'code', code: 'npm i', lang: 'sh', label: 'npm', meta: '{1}', tabs: [{ code: 'pnpm i', lang: 'sh', label: 'pnpm' }, { code: 'x', lang: 'js' }], x: 60, y: 120, w: 400, h: 150 }
  const { files } = toSlidev({ title: 'T', theme: 'default', slides: [{ id: 's', elements: [el] }] })
  const md = files['slides.md']
  expect(md).toMatch(/^mdc: true$/m)
  expect(md).toContain('::code-group\n\n```sh [npm] {1}\nnpm i\n```\n\n```sh [pnpm]\npnpm i\n```\n\n```js [js]\nx\n```\n\n::')
})

test('notes edited on an unchanged imported slide reach the export (the rest stays byte for byte)', () => {
  const slide = { layout: 'default', md: '# Hi\n\n<!-- old -->\n', notes: 'old', elements: [] }
  slide.hash = slideHash(slide)
  const out = n => toSlidev({ title: 'T', theme: 'hell', slides: [{ ...slide, notes: n }] }).files['slides.md']
  assert.match(out('old'), /# Hi\n\n<!-- old -->/)
  assert.equal(parseSlidev(out('new\n--- line')).at(-1).notes.replace(/\s+/g, ' '), 'new --- line')
  assert.doesNotMatch(out(''), /old/)
  const none = { layout: 'default', md: '# Hi\n', notes: '', elements: [] }
  none.hash = slideHash(none)
  assert.equal(parseSlidev(toSlidev({ title: 'T', theme: 'hell', slides: [{ ...none, notes: 'added' }] }).files['slides.md']).at(-1).notes, 'added')
})

// stored in every imported project: a change to slideHash (or to what cleanEl outputs, key order included) marks every
// imported slide as changed, so its Slidev export is no longer byte for byte. Change this value only on purpose.
test('slideHash stays the same for the same slide', () => {
  assert.equal(slideHash({ layout: 'default', elements: [{ id: 'a', type: 'text', x: 56, y: 40, w: 868, h: 40, html: '<h1>Hi</h1>', title: true }, { id: 'b', type: 'shape', shape: 'rect', x: 1, y: 2, w: 3, h: 4, fill: '#ff0000' }] }), 1833458702)
})

test('review comments: one JSON line in the frontmatter, read back as written, removed with the last comment', () => {
  const hi = { id: 'a', type: 'text', ...box, html: '<p>Hi</p>' }
  const comments = [{ text: 'Line one\nline two: "quoted" --- not a slide break', author: 'Ann', at: 1700000000000 }, { text: 'Done', done: true }]
  const slides = [{ layout: 'default', comments, elements: [hi] }, { layout: 'default', fm: `comments: ${JSON.stringify(comments)}`, elements: [hi] }]
  const md = toSlidev({ title: 'T', theme: 'hell', entry: 'slides.md', transition: 'none', slides }, {}).files['slides.md']
  const back = parseSlidev(md)
  assert.equal(back.length, 2)
  assert.deepEqual(JSON.parse(fmGet(back[0].fm, 'comments')), comments)
  assert.equal(fmGet(back[1].fm, 'comments'), undefined) // the editor removed them
})
