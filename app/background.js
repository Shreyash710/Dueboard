import {alertStore,notifyChanges} from "./alerts"

import {compareCourses} from "./activity"

async function check(){
 const previous=await alertStore()
 if(!previous || (await self.clients.matchAll({type:"window",includeUncontrolled:true})).length) return
 if(!previous.expires || previous.expires<=Date.now()){await alertStore(null);return}
 const identity=await fetch("/api/account",{cache:"no-store"})
 if(!identity.ok || (await identity.json()).owner!==previous.owner)return
 const result=await fetch("/api/account",{
   method:"POST",headers:{"Content-Type":"application/json"},body:"{}"
 }).then(response=>response.json())
 if(!result.catalog || result.catalog.user!==previous.activity.catalog.user) return
 const latest=await alertStore()
 if(latest?.synced!==previous.synced) return
 const activity=compareCourses(result.catalog,previous.activity)
 await alertStore({owner:previous.owner,expires:previous.expires,activity,synced:Date.now()})
 await notifyChanges(self.registration,previous.activity,activity)
}
self.addEventListener("periodicsync",event=>{
 if(event.tag==="course-updates") event.waitUntil(check())
})
self.addEventListener("notificationclick",event=>{
 event.notification.close()
 event.waitUntil(self.clients.openWindow("/?updates=1"))
})
