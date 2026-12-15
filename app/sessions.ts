const encoder=new TextEncoder()
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,"0")).join("")
export async function digest(value:string){
 return hex(await crypto.subtle.digest("SHA-256",encoder.encode(value)))
}

async function key(secret:string){
 const bytes=await crypto.subtle.digest("SHA-256",encoder.encode("dueboard-key:"+secret))
 return crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"])
}

export async function createSession(db:D1Database,owner:string,token:string){
 const secret=hex(crypto.getRandomValues(new Uint8Array(32)).buffer)
 const id=await digest(secret)
 const expires=Date.now()+8*3600000
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(owner+":"+expires)},await key(secret),encoder.encode(token))
 const ciphertext=btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)))
 await db.prepare("INSERT INTO sessions(id,owner,ciphertext,expires) VALUES(?,?,?,?)").bind(id,owner,ciphertext,expires).run()
 return {secret,expires}
}

export async function readSession(db:D1Database,owner:string,secret:string){
 if(!secret)return
 const row=await db.prepare("SELECT ciphertext,expires FROM sessions WHERE id=? AND owner=? AND expires>?").bind(await digest(secret),owner,Date.now()).first<{ciphertext:string,expires:number}>()
 if(!row)return
 const bytes=Uint8Array.from(atob(row.ciphertext),v=>v.charCodeAt(0))
 const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:encoder.encode(owner+":"+row.expires)},await key(secret),bytes.slice(12))
 return new TextDecoder().decode(raw)
}

export async function revoke(db:D1Database,owner:string,secret:string){
 if(secret)await db.prepare("DELETE FROM sessions WHERE owner=? AND id=?").bind(owner,await digest(secret)).run()
}

export async function allowLogin(db:D1Database,owner:string,username:string){
 const now=Date.now()
 await db.batch(["sessions","limits"].map(table=>db.prepare("DELETE FROM "+table+" WHERE expires<=?").bind(now)))
 for(const bucket of ["visitor:"+owner,"account:"+username.trim().toLowerCase()]){
   const result=await db.prepare("INSERT INTO limits(id,attempts,expires) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET attempts=attempts+1 RETURNING attempts")
     .bind(await digest(bucket),now+900000).first<{attempts:number}>()
   if(!result || result.attempts>5)return false
 }
 return true
}
