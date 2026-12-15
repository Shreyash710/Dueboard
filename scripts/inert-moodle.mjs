import {parse,serialize} from "parse5"

// Never give browser parsers raw Moodle HTML. Keep only structural markup
// and the fields needed by the course, deadline and submission readers.
const tags=new Set("html head body main nav header footer aside article section div span h1 h2 h3 h4 h5 h6 ol ul li p a time table tbody thead tfoot tr th td strong em b small br input form label button dl dt dd".split(" "))
const skip=new Set("script style iframe object embed template noscript textarea title svg math audio video".split(" "))
const fields=new Set("id class lang datetime data-timestamp data-for data-region".split(" "))
const site="https://lms.sitpune.edu.in"

export function clean(markup) {
  const tree=parse(markup)
  const queue=[tree]
  for(const parent of queue){
    parent.childNodes=parent.childNodes.filter(node=>{
      if(node.nodeName==="#text")return true
      if(!node.tagName || skip.has(node.tagName) || node.namespaceURI!=="http://www.w3.org/1999/xhtml")return false
      if(!tags.has(node.tagName))node.nodeName=node.tagName="span"
      const sessionField=node.tagName==="input" && node.attrs.some(a=>a.name==="name"&&a.value==="sesskey")
      node.attrs=node.attrs.filter(attr=>{
        if(fields.has(attr.name))return true
        if(sessionField && ["name","value"].includes(attr.name))return true
        if(node.tagName!=="a" || attr.name!=="href")return false
        try{
          const url=new URL(attr.value,site)
          return url.origin===site && url.protocol==="https:" && !url.username && !url.password
        }catch{return false}
      })
      queue.push(node)
      return true
    })
  }
  return serialize(tree)
}
