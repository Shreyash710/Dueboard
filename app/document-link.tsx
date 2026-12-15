import {useEffect,useRef,useState,type ReactNode} from "react"
import {X} from "lucide-react"
import {download} from "./download"
import type {Resource} from "./calendar"

type Props={file:Resource,children:ReactNode,className?:string}

export function DocumentLink({file,children,className}:Props){
 const dialog=useRef<HTMLDialogElement>(null)
 const pending=useRef<AbortController|null>(null)
 const [preview,setPreview]=useState("")
 const [error,setError]=useState("")
 useEffect(()=>()=>{pending.current?.abort()},[])
 useEffect(()=>()=>{if(preview) URL.revokeObjectURL(preview)},[preview])

 async function open(){
   const controller=new AbortController()
   pending.current=controller
   setError("")
   dialog.current?.showModal()
   try{
     const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])
     const bytes=await download(file.url,signal,128000000)
     if(controller.signal.aborted)return
     const pdf=new TextDecoder().decode(bytes.slice(0,1024)).includes("%PDF-")
     if(!pdf && /\.pdf$/i.test(file.name)) throw Error("Invalid PDF")
     const blob=new Blob([bytes],{type:pdf?"application/pdf":"application/octet-stream"})
     const url=URL.createObjectURL(blob)
     if(pdf){
       setPreview(url)
     }else{
       const link=document.createElement("a")
       link.href=url
       link.download=file.name
       link.click()
       setTimeout(()=>URL.revokeObjectURL(url),60000)
       dialog.current?.close()
     }
   }catch{
     if(!controller.signal.aborted)setError("Couldn’t load this file. Refresh your Moodle connection in Dueboard and try again.")
   }
 }

 if(!file.url.startsWith("https://lms.sitpune.edu.in/pluginfile.php/")){
   return <a className={className} href={file.url} target="_blank" rel="noreferrer">{children}</a>
 }
 return <>
   <button type="button" className={"fileLink "+(className||"")} onClick={open}>{children}</button>
   <dialog className="fileViewer" ref={dialog} onClose={()=>{pending.current?.abort();setPreview("")}}>
     <div className="fileBar"><strong>{file.name}</strong>
       {preview&&<a href={preview} download={file.name}>Download</a>}
       <button aria-label="Close document" onClick={()=>dialog.current?.close()}><X size={20}/></button>
     </div>
     {preview?<iframe title={file.name} src={preview}/>:error?<p role="alert">{error}</p>:<p role="status">Opening document…</p>}
   </dialog>
 </>
}
