import {build} from "esbuild"
import {copyFile} from "node:fs/promises"

await build({
  stdin:{
    contents:'import {createRoot} from "react-dom/client"; import Page from "./app/page"; createRoot(document.getElementById("root")).render(<Page/>);',
    resolveDir:process.cwd(), loader:"jsx"
  },
  jsx:"automatic", bundle:true, minify:true, target:"chrome120",
  outfile:"extension/dashboard.js",
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{
    name:"local-material-links",
    setup(builder){
      // The extension opens course links on Moodle. Only the hosted app parses file downloads.
      builder.onResolve({filter:/^\.\/reader$/},()=>({path:"reader",namespace:"local"}))
      builder.onLoad({filter:/.*/,namespace:"local"},()=>({contents:'export function download(){throw Error("Open in Moodle")} export function extract(){return ""}'}))
    }
  }]
})
await copyFile("app/globals.css","extension/dashboard.css")
await copyFile("public/favicon.svg","extension/favicon.svg")

await build({
  entryPoints:["scripts/inert-moodle.mjs"],bundle:true,format:"iife",
  globalName:"MoodleHTML",target:"chrome116",minify:true,outfile:"extension/inert.js"
})
