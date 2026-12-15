const numerals = "I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX".split(" ")
const words = "one two three four five six seven eight nine ten".split(" ")
export function unitNumber(text = "") {
  const matches = new Set<number>()
  const normalized = text.replace(/_/g," ").replace(/\b(unit|module)s?\s*(\d+)\s*(?:and|&|,|to|[-–])\s*(\d+)\b/gi,"unit $2 unit $3")
  for (const match of normalized.matchAll(/\b(?:units?|modules?)\s*(?:no\.?\s*)?[:.#–— -]*\s*(\d{1,2}|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) {
    const value=match[1]
    const n=Number(value)||numerals.indexOf(value.toUpperCase())+1||words.indexOf(value.toLowerCase())+1
    if(n>0 && n<=99) matches.add(n)
  }
  return matches.size===1 ? [...matches][0] : 0
}

export function detectUnit(section:string,title:string,body:string,filename:string){
  for(const [source,text] of [["Section",section],["Moodle title",title],["Post text",body],["Filename",filename]]){
    const unit=unitNumber(text)
    if(unit) return {unit,source}
  }
  return {unit:0,source:""}
}

function keywords(text:string){
  return new Set(text.toLowerCase().match(/[a-z]{4,}/g)?.filter(word=>!["unit","module","notes","lecture","introduction","chapter","material","with","from","part","course","slides","basic","basics"].includes(word)))
}

export function readUnit(text:string,sections:string[]){
  const heading=text.split(/\n/).map(line=>line.trim()).find(line=>line.length>5 && line.length<120)?.slice(0,100)
  const direct=unitNumber(text.slice(0,900))||unitNumber(text)
  if(direct) return {unit:direct,source:"Document",heading}
  const terms=keywords(text.slice(0,4500))
  const candidates=new Set<number>()
  for(const section of sections){
    const unit=unitNumber(section)
    const labels=[...keywords(section)]
    const overlap=labels.filter(word=>terms.has(word)).length
    if(unit && overlap>=2 && overlap>=labels.length*0.7) candidates.add(unit)
  }
  return candidates.size===1 ? {unit:[...candidates][0],source:"Topic match",heading} :
    {unit:0,source:text.trim()?"No clear unit":"No readable text",heading}
}
