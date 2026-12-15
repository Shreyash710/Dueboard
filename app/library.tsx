import {useState} from "react"
import {Materials} from "./materials"
import {courseName} from "./semester"
import type {Catalog} from "./activity"

export function Library({temporary,catalog,visible,attendance,course,choose}:{temporary?:Map<string,string>,catalog?:Catalog,visible:string[],attendance:boolean,course:string,choose:(name:string)=>void}){
 const [query,search]=useState("")
 const [source,filter]=useState("")
 const courses=(catalog?.courses||[]).filter(c=>visible.includes(c.name))
 const selected=courses.filter(c=>!course||!visible.includes(course)||c.name===course)
 return <>
 <div className="filters">
 <select aria-label="Filter by course" value={visible.includes(course)?course:""} onChange={e=>choose(e.target.value)}>
 <option value="">All courses</option>{courses.map(c=><option key={c.id} value={c.name}>{courseName(c.name)}</option>)}</select>
 {!attendance&&<><select aria-label="File source" value={source} onChange={e=>filter(e.target.value)}>
 <option value="">All sources</option><option>Course</option><option>Announcements</option></select>
 <input type="search" placeholder="Search files and topics" aria-label="Search files" value={query} onChange={e=>search(e.target.value)}/></>}
 </div>
 {!courses.length?<div className="empty">Sync Moodle to load courses for this semester.</div>:attendance?selected.map(c=>
 <section className="panel" key={c.id}><strong>{courseName(c.name)}</strong>
 {c.grades?.length?<table><thead><tr><th>Item</th><th>Attendance</th><th>Range</th><th>Percentage</th></tr></thead>
 <tbody>{c.grades.map((g,i)=><tr key={i}><td>{g.name}</td><td>{g.score}</td><td>{g.range}</td><td>{g.percent}</td></tr>)}</tbody></table>:
 <p>{c.grades?"No attendance records yet.":"Attendance details unavailable from Moodle."}</p>}
 <a href={"https://lms.sitpune.edu.in/grade/report/user/index.php?id="+c.id} target="_blank" rel="noreferrer">View in Moodle</a></section>):
 <Materials temporary={temporary} courses={selected} user={catalog?.user||0} query={query} source={source}/>}
 </>
}
