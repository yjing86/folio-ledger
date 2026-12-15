const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync('src/lib/views.js','utf8')+'\nviewPrefs'
const load=bookStore=>runInNewContext(source,{bookStore})

test('view defaults survive a corrupt preference, invalid choices and unavailable storage',()=>{
  const blocked=load({getItem(){throw Error()},setItem(){throw Error()}})
  assert.equal(blocked.flag('pending'),false)
  assert.equal(blocked.save('pending',true),false)
  for(const raw of ['{',null,'{"period":"","value":"true"}','{"period":"","value":{"type":"all"}}']){
    const view=load({getItem:()=>raw})
    assert.equal(view.flag('pending'),false)
    assert.equal(view.pick('scope',['all','mine'],'mine'),'mine')
  }
})
test('restore checks the live options and period before applying an explicit preference',()=>{
  const state=new Map()
  const store={getItem:k=>state.get(k),setItem:(k,v)=>state.set(k,v)}
  const view=load(store)
  assert(view.save('scope','other'))
  assert(view.save('when','open','day-1'))
  assert.equal(view.save('keys',{}),false)
  const select={value:'all',options:[{value:'all'}]}
  assert.equal(load(store).restore('scope',select),'all')
  select.options.push({value:'other'})
  load(store).restore('scope',select)
  assert.equal(select.value,'other')
  assert.equal(view.pick('when',['open'],'all','day-2'),'all')
  assert.equal(view.pick('when',['open'],'all','day-1'),'open')
})
