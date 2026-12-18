import {build} from "esbuild"
import {readFile,writeFile,copyFile,mkdir} from "node:fs/promises"
const assets="android/out/assets/"
await mkdir(assets,{recursive:true})
const read=file=>readFile(file,"utf8")
const html=await read("extension/dashboard.html")
await writeFile(assets+"index.html",html.replace('<script src="dashboard.js">','<script src="inert.js"></script><script src="sync.js"></script><script src="dashboard.js">'))
for(const file of ["inert.js","favicon.svg"])await copyFile("extension/"+file,assets+file)
await writeFile(assets+"dashboard.css",await read("extension/dashboard.css")+"\n"+await read("android/mobile.css"))
const parser=await read("extension/moodle.js")
const source=[await read("extension/enrolments.js"),await read("extension/parse.js"),parser.slice(0,parser.indexOf("chrome.runtime.onMessage")),await read("android/sync.js")].join("\n")
await build({stdin:{contents:source},format:"iife",outfile:assets+"sync.js",target:"chrome116"})
await build({
  stdin:{contents:'import {createRoot} from "react-dom/client"; import Page from "./app/page"; createRoot(document.getElementById("root")).render(<Page/>);',resolveDir:process.cwd(),loader:"jsx"},
  jsx:"automatic",bundle:true,minify:true,target:"chrome116",outfile:assets+"dashboard.js",
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"android",setup(builder){
    // Both course materials and announcement attachments use this component.
    builder.onLoad({filter:/[\\/]app[\\/]document-link\.tsx$/},()=>({
      contents:'export function DocumentLink({file,className,children}){return <a href={file.url} className={className||"fileLink"} rel="noreferrer">{children}</a>}',
      loader:"tsx"
    }))
    builder.onLoad({filter:/[\\/]app[\\/](page\.tsx|extension-sync\.ts)$/},async({path})=>{
      const code=(await read(path))
        .replace(' if(!now)return <main>', ` useEffect(()=>{
           const section=library==="Materials"?"Materials":calendarOpen?"calendar":"todo"
           document.body.dataset.section=section
           document.title="Dueboard|"+section+"|"+(dark?"dark":"light")+"|"+(shield||modal?"busy":"ready")
           window.androidNavigate=target=>{
             if(shield||modal)return
             navigate(target)
             window.scrollTo(0,0)
           }
           return ()=>{delete window.androidNavigate}
         },[library,calendarOpen,dark,shield,modal])
         if(!now)return <main>`)
        .replace('location.protocol==="chrome-extension:"','location.origin==="https://appassets.androidplatform.net"')
        .replace('chrome.runtime.sendMessage(', 'window.dueboardSync(')
        .replaceAll("Sync with browser extension","Sync with Moodle")
        .replace('"Moodle connected":"Connect Moodle"', '"Connected":"Connect"')
        .replace('Refresh runs in the background using your existing Moodle session. If needed, <a href=', 'Sign in with your SIT username and password. Return here and tap Sync with Moodle.</p><a className="login-link" href=')
        .replace('sign in to SIT Moodle</a> first.</p>', 'Sign in to SIT Moodle</a>')
        .replace('!!data.synced&&<button className="danger"', '<button className="danger"')
        .replace('Disconnect clears imported data.', 'Disconnect deletes offline files, clears imported data and signs you out on this device.')
        .replaceAll("Extension imports","Moodle imports")
        .replaceAll("reload or close this tab","close the app")
        .replace("if(data.feed!==extensionFeed)await clearCookie();erase(data)",'await window.signOutMoodle();erase(data)')
        .replace('erase(empty)','await window.signOutMoodle();erase(empty)')
      if(path.endsWith("page.tsx") && (!code.includes("window.androidNavigate") || !code.includes("login-link") || !code.includes("await window.signOutMoodle();erase(data)")))throw Error("Check Android bindings")
      if(path.endsWith("extension-sync.ts") && !code.includes("window.dueboardSync("))throw Error("Check Android sync binding")
      return {contents:code,loader:"tsx"}
    })
    builder.onResolve({filter:/^\.\/reader$/},()=>({path:"reader",namespace:"local"}))
    builder.onLoad({filter:/.*/,namespace:"local"},()=>({contents:'export function download(){throw Error("Open in Moodle")} export function extract(){return ""}'}))
  }}]
})
