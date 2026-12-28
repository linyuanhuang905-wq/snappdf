(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const t = JSON.parse($('strings').textContent)
  const engine = window.SnapPDF
  const deck = []
  let busy = false, dragged = null
  const buttons = $('buttons').content
  const icon = id => buttons.querySelector('.'+id).outerHTML
  const actions = ['left','right','up','down','duplicate','delete']
  function options() {
    const values = Object.fromEntries(['mode','split','range','every','paper','margin','orientation',
      'position','color','align','filename'].map(key=>[key,$(key).value]))
    return {
      ...values, strip:$('strip').checked, watermark:$('watermark').checked ? $('text').value : '',
      size:Math.min(200,Math.max(6,+$('size').value || 48)), opacity:$('opacity').value/100,
      numbers:$('numbers').checked ? $('format').value : ''
    }
  }
  function message(key, text) {
    $(key).textContent = text
    $(key).hidden = !text
  }
  function displayError(error) {
    return (t[error.code] || t.failed).replace('{n}',error.detail)
  }
  function summary() {
    const opts = options()
    const splitting = opts.mode === 'split'
    $('ranges').hidden = opts.split !== 'range'
    $('each').hidden = opts.split !== 'every'
    $('stamp').hidden = !$('watermark').checked
    $('numberOpts').hidden = !opts.numbers
    $('percent').value = $('opacity').value+'%'
    const flags = {split:splitting,images:deck.some(p=>p.source.kind!=='pdf'),mark:opts.watermark || opts.numbers,clean:opts.strip}
    for (const [id,active] of Object.entries(flags)) $('panel-'+id).querySelector('.dot').hidden = !active
    let groups=[], error=''
    if (deck.length) {
      try { groups = engine.plan(deck,opts) }
      catch (e) { error = e.code==='empty' ? t.unselected : displayError(e) }
    }
    const files = groups.length
    const pages = new Set(groups.flat())
    const zip = files > 1
    $('count').textContent = deck.length
    $('selected').textContent = pages.size
    $('sources').textContent = new Set(deck.map(p=>p.source)).size
    $('action').textContent = files ? (zip ? files+' PDF → ZIP' : '1 PDF') : '—'
    $('suffix').textContent = zip ? '.zip' : '.pdf'
    const ext = zip ? 'ZIP' : 'PDF'
    $('download').textContent = ['de','ja'].includes(document.documentElement.lang) ? ext+' '+t.download : t.download+' '+ext
    $('save').disabled = busy || !files
    $('all').disabled = $('clear').disabled = busy || !deck.length
    $('all').textContent = deck.length && pages.size===deck.length ? t.deselectAll : t.selectAll
    $('empty').hidden = !!deck.length
    message('error',error)
    for (const [i,card] of [...$('deck').children].entries()) {
      const item = deck[i], on = pages.has(item)
      card.classList.toggle('on',on)
      const check = card.querySelector('.select')
      check.setAttribute('aria-pressed',String(on))
      check.title = on ? t.deselect : t.select
      check.setAttribute('aria-label',check.title+' · '+(i+1))
      const [w,h] = engine.layout(item,opts).map(Math.round)
      const size = [Math.min(w,h),Math.max(w,h)].join('×')
      const format = {'595×842':'A4','612×792':t.letter}[size]
      card.querySelector('.dimensions').textContent = (format ? format+' · ' : '')+w+'×'+h+' pt'
    }
  }

  function render() {
    const fragment = document.createDocumentFragment()
    for (const [i,item] of deck.entries()) {
      const {source,index,rotation} = item
      const card = document.createElement('article')
      card.className='card'
      card.dataset.index=i
      card.draggable=true
      card.innerHTML = `<div class="preview r${rotation}">
        <button class="select" data-action="select">${icon('check')}</button>
        <span class="turn">${rotation}°</span>
        <div class="paper"></div>
        <span class="ordinal">${icon('grip')}${i+1}</span>
      </div>
      <div class="caption"><strong></strong><span>${t.page} ${index+1} · <span class="dimensions"></span></span></div>
      <div class="row">${actions.map(key=>`<button data-action="${key}" title="${t[key]}" aria-label="${t[key]} · ${i+1}" ${(key==='up' && !i || key==='down' && i===deck.length-1)?'disabled':''}>${icon(key)}</button>`).join('')}</div>`
      const name = card.querySelector('strong')
      name.textContent = name.title = source.name
      const paper = card.querySelector('.paper')
      if (source.previews) paper.innerHTML = source.previews[index] // Local sample artwork only
      else if (source.url) {
        const image = new Image()
        image.src = source.url
        image.alt=''
        image.draggable=false
        paper.append(image)
      } else {
        paper.innerHTML = `<svg viewBox="0 0 72 98" aria-hidden="true"><path fill="#fff" d="M0 0h72v98H0z"/>
          <path stroke="#cbd5e1" stroke-width="3" d="M10 14h40M10 22h52M10 77h52M10 85h33"/>
          <text x="36" y="58" font-size="22" text-anchor="middle" font-weight="700" fill="#2563eb">${index+1}</text></svg>`
      }
      fragment.append(card)
    }
    $('deck').replaceChildren(fragment)
    summary()
  }
  function resetRange() {
    if ($('mode').value === 'split' && $('split').value === 'range' && $('range').value.trim()) {
      for (const [i,card] of [...$('deck').children].entries()) deck[i].selected = card.classList.contains('on')
      $('range').value=''
    }
  }
  function release(source) {
    if (source.url && !deck.some(p=>p.source===source)) URL.revokeObjectURL(source.url)
  }
  function edit(index,key,target) {
    if (busy || !deck[index]) return
    const item = deck[index]
    if (!['left','right'].includes(key)) resetRange()
    engine.edit(deck,index,key,target)
    if (key==='delete') release(item.source)
    $('status').textContent=''
    render()
    const focus = $('deck').children[Math.max(deck.indexOf(item),0)]
    focus?.querySelector('[data-action="'+key+'"]')?.focus({preventScroll:true})
  }
  function lock(working, status='') {
    busy=working
    $('controls').inert=$('deck').inert=working
    $('choose').disabled=$('sample').disabled=working
    $('status').textContent=status
    summary()
  }
  async function add(files) {
    if (busy) return
    lock(true,t.loading)
    const errors = []
    try {
      const list = files || await window.SnapSamples.generate()
      for (const file of list) {
        try {
          const pages = await engine.read(file.name, file.previews ? file.bytes : await file.arrayBuffer())
          const source = pages[0].source
          if (file.previews) source.previews=file.previews
          if (source.kind !== 'pdf') source.url=URL.createObjectURL(file)
          for (const page of pages) deck.push(page)
        } catch (error) { errors.push(file.name+' — '+displayError(error)) }
      }
    } catch (error) { errors.push(displayError(error)) }
    finally {
      render()
      lock(false)
      message('notice',errors.join('\n'))
    }
  }
  $('choose').onclick=()=>$('files').click()
  $('files').onchange=event=>{
    const files = [...event.target.files]
    event.target.value=''
    if (files.length) add(files)
  }
  $('sample').onclick=()=>add()
  $('guide').onclick=()=>$('help').showModal()
  $('deck').onclick=event=>{
    const btn = event.target.closest('button')
    if (btn) edit(+btn.closest('.card').dataset.index,btn.dataset.action)
  }
  $('deck').ondragstart=event=>{
    const card=event.target.closest?.('.card')
    if (!card || busy) return event.preventDefault()
    dragged=+card.dataset.index
    event.dataTransfer.effectAllowed='move'
    event.dataTransfer.setData('text/plain',String(dragged+1))
    card.classList.add('dragging')
  }
  function clearDrag() {
    for (const card of $('deck').children) card.classList.remove('over','dragging')
    $('drop').classList.remove('over')
    dragged=null
  }
  document.addEventListener('dragend',clearDrag)
  document.addEventListener('dragover',event=>{
    event.preventDefault()
    if (dragged!==null) {
      const target=event.target.closest?.('.card')
      for (const card of $('deck').children) card.classList.toggle('over',target===card)
    } else if (event.dataTransfer.types.includes('Files')) $('drop').classList.add('over')
  })
  document.addEventListener('dragleave',event=>{
    if (!event.relatedTarget) $('drop').classList.remove('over')
  })
  document.addEventListener('drop',event=>{
    event.preventDefault()
    const target=event.target.closest?.('.card')
    if (dragged!==null && target) edit(dragged,'move',+target.dataset.index)
    else if (event.dataTransfer.files.length) add([...event.dataTransfer.files])
    clearDrag()
  })
  $('all').onclick=()=>{
    resetRange()
    const selected = !deck.every(item=>item.selected)
    deck.forEach(item=>item.selected=selected)
    $('status').textContent=''
    summary()
  }
  $('clear').onclick=()=>{
    const sources=new Set(deck.map(p=>p.source))
    deck.length=0
    sources.forEach(release)
    $('range').value=''
    $('status').textContent=''
    message('notice','')
    render()
  }
  $('controls').oninput=event=>{
    const id=event.target.id
    if (id==='mode') {
      const mode=$('mode').value
      if (mode==='clean') $('strip').checked=true
      for (const key of ['split','images','mark','clean']) $('panel-'+key).open=mode===key
    }
    if (['split','range','every'].includes(id)) $('mode').value='split'
    if (id==='strip' && !$('strip').checked && $('mode').value==='clean') $('mode').value='merge'
    $('status').textContent=''
    summary()
  }
  $('save').onclick=async()=>{
    if (busy) return
    const opts = options()
    lock(true,t.saving)
    try {
      const {bytes,name,type} = await engine.output(deck,opts)
      const url = URL.createObjectURL(new Blob([bytes],{type}))
      const link = document.createElement('a')
      link.href=url
      link.download=name
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(()=>URL.revokeObjectURL(url),60000)
      lock(false,t.saved+' · '+name)
    } catch (error) {
      lock(false)
      message('error',displayError(error))
    }
  }
  $('mode').value=document.body.dataset.preset
  render()
})()
