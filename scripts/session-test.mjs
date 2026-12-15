import assert from "node:assert/strict"
import {DatabaseSync} from "node:sqlite"
import {readFileSync} from "node:fs"
import {allowLogin,createSession,readSession,revoke} from "../app/sessions.ts"

const sql=new DatabaseSync(":memory:")
sql.exec(readFileSync(new URL("../drizzle/0000_fair_iron_lad.sql",import.meta.url),"utf8"))
const db={
  prepare(query){
    const stmt=sql.prepare(query)
    return {bind:(...args)=>({first:()=>stmt.get(...args),run:()=>stmt.run(...args)})}
  },
  batch:items=>items.map(item=>item.run())
}
const {secret}=await createSession(db,"a","test-token")
const stored=sql.prepare("SELECT * FROM sessions").get()
assert.notEqual(stored.ciphertext,"test-token")
assert.notEqual(stored.id,secret)
assert.equal(await readSession(db,"a",secret),"test-token")
assert.equal(await readSession(db,"b",secret),undefined)
await revoke(db,"a",secret)
assert.equal(await readSession(db,"a",secret),undefined)
const other=await createSession(db,"a","test-token")
sql.exec("UPDATE sessions SET expires=0")
assert.equal(await readSession(db,"a",other.secret),undefined)
for(let i=0;i<5;i++)assert.equal(await allowLogin(db,"a","student"),true)
assert.equal(await allowLogin(db,"b"," STUDENT "),false)
assert.equal(await allowLogin(db,"a","other"),false)
sql.close()
