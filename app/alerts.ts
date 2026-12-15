import type {Activity} from "./activity"

export type AlertState={owner:string,activity:Activity,expires?:number,synced:number}
export function alertStore(value?:AlertState|null):Promise<AlertState|undefined>{
 return new Promise((resolve,reject)=>{
   const open=indexedDB.open("dueboard-alerts",1)
   open.onupgradeneeded=()=>open.result.createObjectStore("sync")
   open.onerror=()=>reject(open.error)
   open.onsuccess=()=>{
     const db=open.result
     const tx=db.transaction("sync",value===undefined?"readonly":"readwrite")
     const store=tx.objectStore("sync")
     const read=store.get("current")
     if(value===null) store.delete("current")
     else if(value) store.put(value,"current")
     tx.oncomplete=()=>{db.close();resolve(read.result)}
     tx.onabort=()=>{db.close();reject(tx.error)}
   }
 })
}

export async function notifyChanges(registration:ServiceWorkerRegistration,previous:Activity,current:Activity){
 if(previous.catalog.user!==current.catalog.user) return
 const recent=current.updates.filter(change=>change.time>(previous.updates[0]?.time||0))
 if(!recent.length) return
 await registration.showNotification("Dueboard · "+recent.length+" course update"+(recent.length===1?"":"s"),{
   body:recent[0].action+" · "+recent[0].title,tag:"dueboard-changes"
 })
}
