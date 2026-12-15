const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')

const css=name=>readFileSync(join(__dirname,'..','src',name),'utf8')
const theme=css('styles/theme.css')
const health=css('features/health/theme.css')
function roles(scope){
  const block=theme.match(new RegExp(scope+'\\s*\\{([^}]+)\\}'))[1]
  return Object.fromEntries(Array.from(block.matchAll(/--([\w-]+):\s*(#[\da-f]+)/gi),m=>[m[1],m[2]]))
}
const light=roles(':root\\[data-mode=light\\]'),dark=roles(':root')
function luminance(hex){
  assert.match(hex,/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i)
  const rgb=hex.length===4?hex.slice(1).replace(/./g,'$&$&'):hex.slice(1)
  const [r,g,b]=rgb.match(/../g).map(value=>parseInt(value,16)/255)
    .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return r*.2126+g*.7152+b*.0722
}
function readable(a,b){
  const [lo,hi]=[luminance(a),luminance(b)].sort((x,y)=>x-y)
  const ratio=(hi+.05)/(lo+.05)
  assert.ok(ratio>=4.5,a+' on '+b+' has only '+ratio.toFixed(2)+' contrast')
}
test('shared text, selected navigation and primary actions stay legible in both themes',()=>{
  for(const scheme of [light,dark]){
    for(const foreground of ['ink','muted','accent','red','green','amber','violet']){
      for(const background of ['bg','panel'])readable(scheme[foreground],scheme[background])
    }
    readable('#fff',scheme.action)
    readable(scheme['ob-on-highlight'],scheme['ob-highlight'])
    readable(scheme.accent,scheme['ob-selected'])
    for(const color of ['hero-title','hero-note','hero-plot','hero-mark','green','violet','amber']){
      readable(scheme[color],scheme.hero)
    }
  }
})
test('the separate journal stylesheet shares the shell palette without network fonts',()=>{
  const names={canvas:'bg',surface:'panel',purple:'violet',warn:'amber'}
  for(const name of ['canvas','surface','ink','muted','line','soft','accent','action','purple','warn',
    'ob-selected','ob-highlight','ob-on-highlight']){
    const key=names[name]||name
    assert.ok(health.includes('--'+name+':light-dark('+light[key]+','+dark[key]+')'),name)
  }
  assert.doesNotMatch(theme+health,/@import|url\(['"]?https?:/i)
})
