(function(root, factory) {
  if (typeof module === 'object') module.exports = factory(require('./pdf-lib.min.js'))
  else root.SnapSamples = factory(root.PDFLib)
})(globalThis, function({ PDFDocument, PageSizes, StandardFonts, rgb }) {
  const documents = [
    ['Project brief.pdf','NORTH / STUDIO', '#2563EB','#DFEBFF',[
      ['Project brief','A new home for the design archive','Focus','Owner','Due',
        ['Research and interviews','M. Chen','May 08'],['Visual language','S. Lewis','May 19'],['Pilot collection','R. Diaz','Jun 06'],['Public launch','M. Chen','Jun 30']],
      ['Milestones','Six weeks from concept to launch','Workstream','Status','Hours',
        ['Content audit','Done','32'],['Design system','In progress','54'],['Implementation','Planned','88'],['Testing','Planned','24']],
      ['Field notes','Visitor priorities from 24 sessions','Request','Mentions','Rank',
        ['Find work by year','21','01'],['Browse by theme','18','02'],['Save a collection','12','03'],['Print a project','8','04']]
    ]],
    ['Budget.pdf','NORTH / FINANCE','#0D9488','#D2F4EC',[
      ['Cost plan','Production estimates in USD','Category','Units','Total',
        ['Design','54 h','$4,320'],['Development','88 h','$7,040'],['Type licenses','2 seats','$360'],['Testing','24 h','$1,440']],
      ['Monthly spend','Projected cash flow for the launch','Month','Share','Amount',
        ['April','10%','$1,316'],['May','45%','$5,922'],['June','35%','$4,606'],['July','10%','$1,316']],
      ['Approvals','Final checks before release','Item','Reviewer','Status',
        ['Scope','M. Chen','Signed'],['Estimates','T. Singh','Signed'],['Purchase orders','T. Singh','Pending'],['Handover','S. Lewis','Pending']]
    ]]
  ]
  const ink = '#152742', gray = '#546481', white = '#FFFFFF'
  const color = h => rgb(...h.slice(1).match(/../g).map(c=>parseInt(c,16)/255))
  async function generate() {
    const result = []
    for (const [name,brand,accent,pale,rows] of documents) {
      const doc = await PDFDocument.create()
      doc.setTitle(name.slice(0,-4))
      doc.setAuthor('North Studio')
      const fonts = await Promise.all([StandardFonts.Helvetica, StandardFonts.HelveticaBold].map(f=>doc.embedFont(f)))
      const previews = []
      for (const [i,[title,subtitle,...table]] of rows.entries()) {
        const page = doc.addPage(PageSizes.A4)
        const svg = []
        function rect(x,y,w,h,fill) {
          page.drawRectangle({ x,y:842-y-h,width:w,height:h,color:color(fill) })
          svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`)
        }
        function text(value,x,y,size,fill=ink,bold=false) {
          page.drawText(value,{ x,y:842-y,size,font:fonts[+bold],color:color(fill) })
          svg.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${bold ? 700 : 400}">${value}</text>`)
        }
        rect(0,0,596,842,white)
        rect(40,42,24,24,accent)
        text(brand,78,61,17,ink,true)
        text('2026    /    Q2',445,61,17,gray)
        text(title,40,146,51,ink,true)
        text(subtitle,42,187,21,gray)
        const chart = top => {
          rect(40,top,515,188,pale)
          text(i===0 ? 'RESOURCES BY PHASE' : 'WORKLOAD BY WEEK',60,top+36,15,accent,true)
          const values = [[34,65,54,86,70,110,91,60],[50,25,48,89,109,93,76,42],[22,52,69,41,90,66,96,112]][i]
          values.forEach((v,j)=>rect(62+j*60,top+164-v,44,v,j%3===0 ? ink : accent))
        }
        const grid = top => {
          rect(40,top,515,46,accent)
          table.slice(0,3).forEach((value,j)=>text(value,[58,302,442][j],top+30,17,white,true))
          table.slice(3).forEach((row,k)=>{
            const y = top+46+k*56
            if (!(k%2)) rect(40,y,515,56,'#F4F7FC')
            row.forEach((value,j)=>text(value,[58,302,442][j],y+34,17,ink,j===0))
            rect(40,y+55,515,1,'#D9E1ED')
          })
        }
        if (i === 1 || name === 'Budget.pdf' && !i) { grid(232); chart(534) }
        else { chart(232); grid(452) }
        rect(40,770,515,2,ink)
        text('SAMPLE DOCUMENT     /     SNAP PDF',40,801,13,gray,true)
        text('0'+(i+1)+'   /   03',479,801,15,ink,true)
        previews.push(`<svg viewBox="0 0 595 842" xmlns="http://www.w3.org/2000/svg">${svg.join('')}</svg>`)
      }
      result.push({ name, bytes:await doc.save(), previews })
    }
    return result
  }
  return { generate }
})
