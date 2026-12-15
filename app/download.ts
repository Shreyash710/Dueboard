export async function download(url:string,signal:AbortSignal,limit=32000000){
  const target=new URL(url)
  if(target.origin!=="https://lms.sitpune.edu.in"||!target.pathname.startsWith("/pluginfile.php/")) throw Error("Invalid file")
  const response=await fetch("/api/account",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({file:url}),signal,cache:"no-store",redirect:"error"
  })
  if(!response.ok || Number(response.headers.get("Content-Length"))>limit) throw Error("File unavailable")
  const bytes=new Uint8Array(await response.arrayBuffer())
  if(bytes.length>limit) throw Error("File too large")
  const prefix=new TextDecoder().decode(bytes.slice(0,1024)).trimStart()
  if(!bytes.length || /^(?:<!doctype html|<html|<head|<body|\{\s*"(?:error|exception|message)")/i.test(prefix)){
    throw Error("Moodle returned a sign-in page or an error.")
  }
  return bytes
}
