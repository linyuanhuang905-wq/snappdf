/* Shared classic script for file://, MV3 and the Node verification suite. */
(function (root, factory) {
  if (typeof module === 'object') module.exports = factory(require('./pdf-lib.min.js'), require('./jszip.min.js'))
  else root.SnapPDF = factory(root.PDFLib, root.JSZip)
})(globalThis, function (lib, JSZip) {
  'use strict'
  const { PDFDocument, PDFName, StandardFonts, rgb, degrees, PageSizes } = lib
  function fail(code, detail) {
    throw Object.assign(new Error(code), { code, detail })
  }
  const angle = n => ((n % 360) + 360) % 360
  function parseRange(text, total) {
    const pages = new Set()
    for (const item of text.split(',')) {
      const match = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(item)
      if (!match) fail('syntax')
      const start = Number(match[1]), end = Number(match[2] || start)
      if (!start || start > total || !end || end > total) fail('bounds', total)
      if (start > end) fail('backwards')
      for (let n = start; n <= end; n++) pages.add(n - 1)
    }
    return [...pages]
  }

  async function read(name, data) {
    const bytes = Uint8Array.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
    const kind = bytes[0] === 255 && bytes[1] === 216 ? 'jpg' :
      bytes[0] === 137 && bytes[1] === 80 ? 'png' : 'pdf'
    const source = { name, kind }
    try {
      if (kind === 'pdf') {
        const header = new TextDecoder().decode(bytes.subarray(0, 1024))
        if (!header.includes('%PDF-')) fail('corrupt')
        const pdf = await PDFDocument.load(bytes, { updateMetadata:false, throwOnInvalidObject:true })
        if (!new TextDecoder().decode(bytes.slice(-4096)).includes('%%EOF') || !pdf.getPageCount()) fail('corrupt')
        source.pdf = pdf
        return pdf.getPages().map((page, index) => {
          const { width, height } = page.getCropBox()
          if (!(width > 0 && height > 0)) fail('corrupt')
          return { source, index, width, height, rotation:angle(page.getRotation().angle), selected:true }
        })
      }
      const doc = await PDFDocument.create()
      const { width, height } = await (kind === 'jpg' ? doc.embedJpg(bytes) : doc.embedPng(bytes))
      if (!(width > 0 && height > 0)) fail('corrupt')
      source.bytes = bytes
      return [{ source, index:0, width, height, rotation:0, selected:true }]
    } catch (error) {
      fail(error instanceof lib.EncryptedPDFError || /encrypted/i.test(error.message) ? 'encrypted' : 'corrupt', name)
    }
  }

  function edit(deck, index, action, target) {
    const item = deck[index]
    if (!item) return
    if (action === 'select') item.selected = !item.selected
    if (action === 'delete') deck.splice(index, 1)
    if (action === 'duplicate') deck.splice(index + 1, 0, { ...item })
    if (['left','right'].includes(action)) item.rotation = angle(item.rotation + (action === 'left' ? -90 : 90))
    if (action === 'up' || action === 'down') target = index + (action === 'up' ? -1 : 1)
    if (Number.isInteger(target) && target >= 0 && target < deck.length) {
      deck.splice(target, 0, ...deck.splice(index, 1))
    }
  }
  function layout(page, { paper='fit', orientation='auto', margin='none' }={}) {
    const { width:w, height:h } = page
    if (page.source.kind === 'pdf') return [w,h]
    const padding = { none:0, small:18, medium:36 }[margin]
    const [a,b] = paper === 'fit' ? [w + 2*padding,h + 2*padding] : PageSizes[paper === 'letter' ? 'Letter' : paper]
    const wide = orientation === 'auto' ? w > h : orientation === 'landscape'
    const [width,height] = wide === (a > b) ? [a,b] : [b,a]
    const scale = Math.min((width-2*padding)/w, (height-2*padding)/h)
    return [width,height,{ x:(width-w*scale)/2, y:(height-h*scale)/2, width:w*scale, height:h*scale }]
  }

  function plan(deck, { mode, split='range', range='', every=1 }) {
    const byRange = mode === 'split' && split === 'range' && range.trim()
    const pages = byRange ? parseRange(range, deck.length).map(i => deck[i]) : deck.filter(p => p.selected)
    if (!pages.length) fail('empty')
    if (mode !== 'split' || split === 'range') return [pages]
    const n = split === 'single' ? 1 : Number(every)
    if (!Number.isSafeInteger(n) || n < 1) fail('invalidN')
    const groups = []
    for (let i=0; i<pages.length; i+=n) groups.push(pages.slice(i, i+n))
    return groups
  }

  // Anchor text to the visible crop box, accounting for the page's /Rotate value.
  function visibleBox(page) {
    const { x,y,width:w,height:h } = page.getCropBox()
    const rotation = page.getRotation().angle
    const [a,b,c,d,e,f,width,height] = ({
      0:[1,0,0,1,x,y,w,h], 90:[0,1,-1,0,x+w,y,h,w],
      180:[-1,0,0,-1,x+w,y+h,w,h], 270:[0,-1,1,0,x,y+h,h,w]
    })[rotation]
    page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(a,b,c,d,e,f))
    return { width, height }
  }

  // Standard PDF fonts cover Latin text. For other scripts, draw the label once
  // with local system fonts on a transparent canvas and reuse it across pages.
  async function label(doc, font, text, color) {
    try {
      const ratio = font.widthOfTextAtSize(text, 1)
      return { ratio, draw:(p, options) => p.drawText(text, { ...options, font, color }) }
    } catch {
      if (typeof document === 'undefined') fail('unsupported')
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
      ctx.font = 'bold 96px sans-serif'
      const ratio = ctx.measureText(text).width / 96
      const px = Math.min(96, Math.floor(8000/ratio))
      canvas.width = Math.ceil(px*ratio) + 4
      canvas.height = px*1.5
      ctx.font = 'bold '+px+'px sans-serif'
      ctx.fillStyle = `rgb(${[color.red,color.green,color.blue].map(v=>Math.round(v*255)).join(',')})`
      ctx.fillText(text, 2, px*1.15)
      const image = await doc.embedPng(canvas.toDataURL())
      return { ratio, draw:(p,{ size,...options }) => p.drawImage(image,{
        ...options, y:options.y-size*.35, width:size*ratio, height:size*1.5
      }) }
    }
  }

  async function decorate(doc, options) {
    const text = options.watermark?.trim()
    if (!text && !options.numbers) return
    const font = await doc.embedFont(StandardFonts.HelveticaBold)
    const color = { gray:rgb(.27,.32,.4), red:rgb(.82,.13,.17), blue:rgb(.1,.31,.84) }[options.color || 'gray']
    const stamp = text && await label(doc, font, text, color)
    const pages = doc.getPages()
    for (const [i,page] of pages.entries()) {
      const { width:w, height:h } = visibleBox(page)
      if (stamp) {
        const footer = options.position === 'footer'
        const theta = footer ? 0 : Math.atan2(h,w)*.67
        const size = Math.min(Number(options.size || 42), w*.86/stamp.ratio, h*(footer ? .08 : .18),
          footer ? Infinity : h*.84/(stamp.ratio*Math.sin(theta)+1))
        const dx = size*stamp.ratio/2, dy = size*.35
        stamp.draw(page, {
          x:w/2-dx*Math.cos(theta)+dy*Math.sin(theta),
          y:footer ? Math.min(h*.1, options.numbers ? 38 : 18) : h/2-dx*Math.sin(theta)-dy*Math.cos(theta),
          opacity:Number(options.opacity ?? .23), size, rotate:degrees(theta*180/Math.PI)
        })
      }
      if (options.numbers) {
        const value = options.numbers === 'long' ? `Page ${i+1} of ${pages.length}` : `${i+1} / ${pages.length}`
        const number = await label(doc, font, value, rgb(.2,.24,.32))
        const size = Math.min(11, w*.8/number.ratio, h*.03)
        const x = options.align === 'right' ? w-size*number.ratio-Math.min(w*.08,25) : (w-size*number.ratio)/2
        number.draw(page,{ size,x,y:Math.min(16,h*.04) })
      }
      page.pushOperators(lib.popGraphicsState())
    }
  }

  function copyInfo(src, dest) {
    if (!src) return
    for (const key of ['Title','Author','Subject','Creator','Producer','CreationDate','ModificationDate']) {
      try {
        const value = src['get'+key]()
        if (value) dest['set'+key](value)
      } catch { /* Skip malformed optional fields in third-party PDFs. */ }
    }
  }

  function cleanMetadata(doc) {
    const { context } = doc
    const metadata = PDFName.of('Metadata')
    // Remove stream objects too, so orphaned XML isn't serialized into the file.
    for (const [ref,obj] of context.enumerateIndirectObjects()) {
      const dict = obj instanceof lib.PDFDict ? obj : obj.dict
      if (!dict) continue
      dict.delete(metadata)
      if (dict.get(PDFName.of('Type')) === metadata) context.delete(ref)
    }
    if (context.trailerInfo.Info) context.delete(context.trailerInfo.Info)
    delete context.trailerInfo.Info
  }

  async function makePDF(pages, options={}) {
    if (!pages.length) fail('empty')
    const doc = await PDFDocument.create({ updateMetadata:false })
    const sources = new Map()
    for (const item of pages) {
      if (!sources.has(item.source)) sources.set(item.source, new Set())
      sources.get(item.source).add(item.index)
    }
    const cache = new Map()
    for (const [source,indexes] of sources) {
      if (source.kind === 'pdf') {
        const copies = await doc.copyPages(source.pdf, [...indexes])
        cache.set(source, new Map([...indexes].map((n,i)=>[n,copies[i]])))
      } else {
        cache.set(source, await (source.kind === 'jpg' ? doc.embedJpg(source.bytes) : doc.embedPng(source.bytes)))
      }
    }
    for (const item of pages) {
      const { source, index, rotation } = item
      let page
      if (source.kind === 'pdf') {
        // Duplicate page dictionaries must be independent for rotations and labels.
        const copies = cache.get(source)
        page = copies.get(index) || (await doc.copyPages(source.pdf,[index]))[0]
        copies.delete(index)
        doc.addPage(page)
      } else {
        const [w,h,box] = layout(item, options)
        page = doc.addPage([w,h])
        page.drawImage(cache.get(source), box)
      }
      page.setRotation(degrees(rotation))
    }
    await decorate(doc, options)
    if (options.strip) cleanMetadata(doc)
    else copyInfo(pages.find(p=>p.source.pdf)?.source.pdf, doc)
    return doc.save({ updateFieldAppearances:false })
  }

  function stem(text='') {
    const value = text.trim().replace(/\.(pdf|zip)$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'-')
      .replace(/^[. ]+|[. ]+$/g,'')
    return Array.from(value || 'SnapPDF').slice(0,90).join('')
  }
  async function output(deck, options) {
    const groups = plan(deck, options), name = stem(options.filename)
    if (groups.length === 1) return { name:name+'.pdf', bytes:await makePDF(groups[0],options), type:'application/pdf' }
    const zip = new JSZip()
    for (const [i,list] of groups.entries()) {
      zip.file(name+'-'+String(i+1).padStart(Math.max(2,String(groups.length).length),'0')+'.pdf', await makePDF(list,options))
    }
    return { name:name+'.zip', bytes:await zip.generateAsync({ type:'uint8array' }), type:'application/zip' }
  }
  return { parseRange, read, edit, layout, plan, makePDF, output, stem }
})
