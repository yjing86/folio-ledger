import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run=promisify(execFile)

// This function also runs in JXA. Do not interpolate user input into its
// source, enumerate accounts, or fetch attachments, rich text or other notes.
export function selected(app){
  if(!app.running())return {state:'select'}
  const picked=app.selection()
  if(!picked||picked.length!==1)return {state:'select'}
  const note=picked[0]
  function isPrivate(n){
    return n.passwordProtected()===false&&n.shared()===false&&n.container().shared()===false
  }
  if(!isPrivate(note))return {state:'protected'}
  const key=note.id()
  if(!key)return {state:'changed'}
  const text=note.plaintext()
  const active=app.selection()
  if(!active||active.length!==1||active[0].id()!==key||!isPrivate(active[0]))return {state:'changed'}
  if(typeof text!=='string'||!text.trim())return {state:'empty'}
  if(text.length>12000)return {state:'long'}
  return {state:'preview',text:text}
}

export async function selectedNote(){
  if(process.platform!=='darwin')return {state:'unavailable'}
  const code='JSON.stringify(('+selected.toString()+')(Application("com.apple.Notes")))'
  try {
    const result=await run('/usr/bin/osascript',['-l','JavaScript','-e',code],{timeout:45000,maxBuffer:100000})
    const data=JSON.parse(result.stdout)
    if(['select','empty','long','protected','changed'].includes(data?.state))return {state:data.state}
    if(data?.state==='preview'&&typeof data.text==='string'&&data.text.length<=12000)
      return {state:'preview',text:data.text.replace(/\r\n?/g,'\n')}
  } catch { /* Never return Apple Event errors, IDs, text or file paths. */ }
  return {state:'unavailable'}
}
