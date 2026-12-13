const clockMenu=document.getElementById('clock')
document.addEventListener('click',e=>{if(!clockMenu.contains(e.target))clockMenu.open=false})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&clockMenu.open){clockMenu.open=false;clockMenu.querySelector('summary').focus()}})
