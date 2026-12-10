
(function(){
  try{
    const p=new URLSearchParams(location.search);
    if(p.get('desktopSplash')==='1'){
      const s=document.getElementById('eStudataDesktopSplash');
      if(s){
        s.style.display='flex';
        const hide=()=>{ s.style.opacity='0'; s.style.transition='opacity .35s ease'; setTimeout(()=>s.remove(),380); };
        setTimeout(hide,2200);
      }
    }
  }catch(e){}
})();
