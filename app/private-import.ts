// Allowlist durable fields. Course titles, submission history and links stay in memory.
export function personalOnly<T>(data:{personal:T[],done:string[]}) {
  return {feed:"",events:[],synced:0,personal:data.personal,done:data.done.filter(id=>id.startsWith("local"))}
}

export const idleLimit=15*60*1000
export function idleGuard(now:number,onExpire:()=>void,warn:(show:boolean)=>void=()=>{}) {
  let deadline=now+idleLimit
  let ended=false
  return (time:number,activity=false)=>{
    if(ended)return
    if(time>=deadline){ended=true;onExpire();return}
    if(activity)deadline=time+idleLimit
    warn(deadline-time<=60000)
  }
}
