// pptxgenjs writes an <a:pPr> before every run; the schema allows one, first in <a:p> (PowerPoint may offer "repair")
// numbers in the text's own font and size (pptxgenjs: theme heading font; Google Slides draws those smaller)
export const numberFont = xml => xml.replace(/<a:buSzPct val="100000"\/><a:buFont typeface="\+mj-lt"\/>(?=<a:buAutoNum)/g, '<a:buSzTx/><a:buFontTx/>')

export const onePPr = xml => xml.replace(/<a:p>(.*?)<\/a:p>/gs, (m, body) => {
  const i = body.search(/<a:(r|br|fld)[ >/]/)
  return i < 0 ? m : `<a:p>${body.slice(0, i)}${body.slice(i).replace(/<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>.*?<\/a:pPr>/gs, '')}</a:p>`
})

// pictures: pptxgenjs writes the media path (or "preencoded.png" for data URLs) as the description when there is no
// alt text; decorative ones (by their name, see altOf in exportPptx.js) get PowerPoint's "Mark as decorative" (Office 2019+)
// pptxgenjs numbers a table's object apart from the others, so its id can repeat another one's on the slide: PowerPoint
// then repairs the file and a click animation may reach the wrong object. A repeated id gets a new one past the largest.
export function uniqueIds(xml) {
  const seen = new Set()
  let next = Math.max(0, ...[...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map(m => +m[1]))
  return xml.replace(/<p:cNvPr id="(\d+)"/g, (m, id) => (seen.has(id) ? `<p:cNvPr id="${++next}"` : (seen.add(id), m)))
}
export const DECORATIVE = 'Decorative picture'
const DECOR_EXT = '<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>'
export const decorative = xml => xml.replace(/(<p:cNvPr [^>]*?)descr="(?:\.\.\/media\/[^"]*|preencoded\.\w+)"/g, '$1descr=""')
  .replace(new RegExp(`(<p:cNvPr [^>]*name="${DECORATIVE}"[^>]*>)([\\s\\S]*?)</p:cNvPr>`, 'g'), `$1$2${DECOR_EXT}</p:cNvPr>`)

// appear / disappear on click as PowerPoint animations (p:timing, after the transition): one click per step, the
// objects of an element fade in (entrance "Fade") or out (exit "Fade") together.
// clicks: [{ objs: object indexes, click, until }] (steps); the n-th <p:cNvPr> after the slide's group is the n-th
// object pptxgenjs added. Steps where nothing appears or goes (further list items, code stages) are no click here
// entrance effect -> PowerPoint [presetID, presetSubtype] (officeClicks reads them back)
export const PPT_EFFECTS = { 'fly-left': [2, 8], 'fly-right': [2, 2], 'fly-up': [2, 4], zoom: [53, 16] }
export function clickTiming(xml, clicks = []) {
  if (!clicks.length) return ''
  const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].slice(1).map(m => m[1])
  const steps = [...new Set(clicks.flatMap(c => [c.click, c.until]).filter(Boolean))].sort((a, b) => a - b)
  let n = 3
  const cond = d => `<p:stCondLst><p:cond delay="${d}"/></p:stCondLst>`
  // "Fade" (preset 10): the visibility switch plus a short fade, shown first or hidden after the fade;
  // an entrance effect instead: "Fly in" (2) from the left, right or bottom, or "Zoom" (53) from the centre
  const set = (id, show, first, effect) => {
    const a = n++, b = n++, c = n++, tgt = `<p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl>`
    const vis = `<p:set><p:cBhvr><p:cTn id="${show ? b : c}" dur="1" fill="hold">${cond(show ? 0 : 299)}</p:cTn>${tgt}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${show ? 'visible' : 'hidden'}"/></p:to></p:set>`
    const fade = `<p:animEffect transition="${show ? 'in' : 'out'}" filter="fade"><p:cBhvr><p:cTn id="${show ? c : b}" dur="300"/>${tgt}</p:cBhvr></p:animEffect>`
    const anim = (attr, from, to) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${n++}" dur="400" fill="hold"/>${tgt}<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`
    const fx = show && PPT_EFFECTS[effect]
    const kids = !show ? fade + vis : !fx ? vis + fade : vis + (effect === 'zoom' ? anim('ppt_w', '0', '#ppt_w') + anim('ppt_h', '0', '#ppt_h') + fade
      : anim('ppt_x', { 'fly-left': '0-#ppt_w/2', 'fly-right': '1+#ppt_w/2' }[effect] || '#ppt_x', '#ppt_x') + anim('ppt_y', effect === 'fly-up' ? '1+#ppt_h/2' : '#ppt_y', '#ppt_y'))
    return `<p:par><p:cTn id="${a}" presetID="${fx ? fx[0] : 10}" presetClass="${show ? 'entr' : 'exit'}" presetSubtype="${fx ? fx[1] : 0}" fill="hold" nodeType="${first ? 'clickEffect' : 'withEffect'}">${cond(0)}<p:childTnLst>${kids}</p:childTnLst></p:cTn></p:par>`
  }
  const step = k => {
    const fx = clicks.flatMap(c => [c.click === k && [c, true], c.until === k && [c, false]].filter(Boolean))
      .flatMap(([c, show]) => c.objs.map(o => [ids[o], show, c.effect])).filter(([id]) => id)
    const a = n++, b = n++
    return `<p:par><p:cTn id="${a}" fill="hold">${cond('indefinite')}<p:childTnLst><p:par><p:cTn id="${b}" fill="hold">${cond(0)}<p:childTnLst>${fx.map(([id, show, effect], i) => set(id, show, !i, effect)).join('')}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`
  }
  const body = steps.map(step).join('')
  const slideCond = (k, e) => `<p:${k}CondLst><p:cond evt="${e}" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:${k}CondLst>`
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${body}</p:childTnLst></p:cTn>${slideCond('prev', 'onPrev')}${slideCond('next', 'onNext')}</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`
}

// review comments as PowerPoint's slide comments (the classic kind, which PowerPoint, LibreOffice and Google Slides read):
// one author list and a comment part per slide that has comments. lists: per slide, in file order, its comments.
// Returns the package parts to add (path -> XML), with the relations and content types they need, or null.
// shortcut: "done" has no place in this kind of comment and is not written; PowerPoint's threaded comments would carry it
const xmlText = s => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const PML = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"', HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const CT = 'application/vnd.openxmlformats-officedocument.presentationml.'
export function commentParts(lists) {
  const authors = [], parts = {}, rels = {}, types = {}
  lists.forEach((list, i) => {
    if (!list?.length) return
    const cms = list.map((c, k) => {
      let a = authors.findIndex(x => x.name === (c.author || ''))
      if (a < 0) a = authors.push({ name: c.author || '', last: 0 }) - 1
      return `<p:cm authorId="${a}" dt="${new Date(c.at || Date.now()).toISOString()}" idx="${++authors[a].last}"><p:pos x="${10 + k * 10}" y="${10 + k * 10}"/><p:text>${xmlText(c.text)}</p:text></p:cm>`
    })
    const path = `ppt/comments/comment${i + 1}.xml`
    parts[path] = `${HEAD}<p:cmLst ${PML}>${cms.join('')}</p:cmLst>`
    rels[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = ['comments', `../comments/comment${i + 1}.xml`]
    types['/' + path] = CT + 'comments+xml'
  })
  if (!authors.length) return null
  const initials = n => n.split(/\s+/).map(w => w[0] || '').join('').slice(0, 3)
  parts['ppt/commentAuthors.xml'] = `${HEAD}<p:cmAuthorLst ${PML}>${authors.map((a, i) => `<p:cmAuthor id="${i}" name="${xmlText(a.name)}" initials="${xmlText(initials(a.name))}" lastIdx="${a.last}" clrIdx="${i % 8}"/>`).join('')}</p:cmAuthorLst>`
  rels['ppt/_rels/presentation.xml.rels'] = ['commentAuthors', 'commentAuthors.xml']
  types['/ppt/commentAuthors.xml'] = CT + 'commentAuthors+xml'
  return { parts, rels, types }
}
