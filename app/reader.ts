import {unzipSync,strFromU8} from "fflate"
import * as CFB from "cfb"

function legacyWord(data:Uint8Array){
  const archive=CFB.read(data,{type:"array"})
  function stream(name:string){
    const file=CFB.find(archive,name)
    if(!file) throw Error("Missing document stream")
    return Uint8Array.from(file.content)
  }
  const word=stream("WordDocument")
  const header=new DataView(word.buffer)
  const table=stream(header.getUint16(10,true)&512?"1Table":"0Table")
  const view=new DataView(table.buffer)
  // Word 97–2003 stores compressed and Unicode text runs in the CLX piece table.
  let offset=header.getUint32(418,true)
  while(table[offset]===1) offset+=3+view.getUint16(offset+1,true)
  if(table[offset]!==2) throw Error("Unsupported Word format")
  const count=(view.getUint32(offset+1,true)-4)/12
  if(!Number.isInteger(count)||count>100000) throw Error("Invalid piece table")
  const start=offset+5
  let result=""
  for(let i=0;i<count && result.length<150000;i++){
    const length=view.getUint32(start+4*i+4,true)-view.getUint32(start+4*i,true)
    const address=view.getUint32(start+4*(count+1)+8*i+2,true)
    const compressed=!!(address&0x40000000)
    const pos=(address&0x3fffffff)/(compressed?2:1)
    result+=new TextDecoder(compressed?"windows-1252":"utf-16le").decode(word.subarray(pos,pos+length*(compressed?1:2)))
  }
  return result.replace(/\r/g,"\n")
}

function wordText(file: Uint8Array) {
  const xml = strFromU8(file)
  if (xml.includes("<!DOCTYPE")) throw Error("Unsupported document")
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  if (doc.querySelector("parsererror")) throw Error("Invalid Word document")
  const namespace = doc.documentElement.namespaceURI
  if (namespace !== "http://schemas.openxmlformats.org/wordprocessingml/2006/main" &&
      namespace !== "http://purl.oclc.org/ooxml/wordprocessingml/main") throw Error("Unsupported document")
  const parts: string[] = []
  for (const element of doc.getElementsByTagNameNS(namespace, "*")) {
    switch (element.localName) {
      case "p": case "br": case "cr": parts.push("\n"); break
      case "tab": parts.push("\t"); break
      case "t": parts.push(element.textContent ?? ""); break
    }
  }
  return parts.join("").trim()
}

export async function extract(data:Uint8Array){
  if(data[0]===0xd0 && data[1]===0xcf) return legacyWord(data)
  if(data[0]===80 && data[1]===75){
    const files=unzipSync(data,{filter:file=>/^word\/(document|header\d+)\.xml$/.test(file.name)&&file.originalSize<16000000})
    if(!files["word/document.xml"]) throw Error("Unsupported document")
    return Object.values(files).map(wordText).join("\n")
  }
  if(!new TextDecoder().decode(data.slice(0,1024)).includes("%PDF-")) throw Error("File unavailable")
  const pdf=await import("pdfjs-dist")
  pdf.GlobalWorkerOptions.workerSrc=(await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default
  const request=pdf.getDocument({data})
  try{
    const doc=await request.promise
    let text=""
    for(let n=1;n<=doc.numPages && text.length<150000;n++){
      const page=await doc.getPage(n)
      const content=await page.getTextContent()
      text+=content.items.map(item=>"str" in item?item.str+(item.hasEOL?"\n":" "):"").join("")+"\n"
      page.cleanup()
    }
    return text
  }finally{await request.destroy()}
}

export {download} from "./download"
