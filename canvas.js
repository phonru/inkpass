(function(){
  'use strict';
  const byId=id=>document.getElementById(id);
  const art=byId('art'),base=byId('lines'),overlay=byId('overlay'),mark=byId('focus'),paper=byId('paper');
  const make=(tag,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    return node;
  };
  const path=({a,b})=>'M'+a.join(' ')+'L'+b.join(' ');
  const strokes=(d,color,w)=>make('path',{d,stroke:color,'stroke-width':w,'stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
  let state,mode='heat',zoom=1,cx,cy,drag=null,box;
  const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
  function project(){
    if(!state)return;
    const {width,height}=art.getBoundingClientRect();
    if(!width||!height)return;
    const [x,y,w,h]=state.doc.view;
    const pixels=.925*zoom*Math.min(width/w,height/h);
    cx=clamp(cx,x,x+w);
    cy=clamp(cy,y,y+h);
    box={x:cx-width/(2*pixels),y:cy-height/(2*pixels),pixels};
    art.setAttribute('viewBox',[box.x,box.y,width/pixels,height/pixels].join(' '));
    byId('scale').textContent=Math.round(zoom*100)+'%';
    byId('plus').disabled=zoom>=80;
    byId('minus').disabled=zoom<=.5;
  }
  function fit(){
    if(!state)return;
    const [x,y,w,h]=state.doc.view;
    cx=x+w/2; cy=y+h/2; zoom=1; project();
  }
  function zoomAt(factor,anchorX=cx,anchorY=cy){
    if(!state)return;
    const z=clamp(zoom*factor,.5,80);
    cx=anchorX+(cx-anchorX)*zoom/z;
    cy=anchorY+(cy-anchorY)*zoom/z;
    zoom=z;
    project();
  }
  function locate(){
    if(!state||state.active==null)return;
    const {a,b}=state.atoms[state.active];
    const [,,w,h]=state.doc.view;
    cx=(a[0]+b[0])/2; cy=(a[1]+b[1])/2;
    const {width,height}=art.getBoundingClientRect();
    const fit=.925*Math.min(width/w,height/h);
    const portion=Math.max(Math.abs(a[0]-b[0])/width,Math.abs(a[1]-b[1])/height);
    zoom=clamp(.78/(portion*fit),.5,80);
    state.setMode('heat');
    project();
    if(art.getBoundingClientRect().bottom<80)art.scrollIntoView({block:'center'});
  }
  function paint(){
    base.replaceChildren();
    if(!state)return;
    const {segments}=state.doc;
    const pieces=mode==='after'?InkGeometry.select(segments,state.atoms,state.singles):segments;
    const closed=mode==='after'?InkSVG.closures(segments,pieces):null;
    let d=[],last=null,previous=null;
    function flush(){
      if(d.length)base.append(make('path',{d:d.join(''),stroke:last.stroke,'stroke-linecap':last.cap,
        'stroke-width':last.width,'stroke-linejoin':last.join}));
      d=[];
    }
    for(const item of pieces){
      const s=mode==='after'?segments[item.source]:item;
      if(last&&(last.stroke!==s.stroke||last.cap!==s.cap||last.width!==s.width||last.join!==s.join))flush();
      if(closed?InkSVG.contiguous(segments,previous,item):last&&last.run===s.run)d.push('L'+item.b.join(' '));
      else d.push(path(item));
      if(closed?closed.has(item.source):s.close)d.push('Z');
      last=s;previous=item;
    }
    flush();
  }
  function focus(){
    mark.replaceChildren();
    if(mode!=='heat'||!state||state.active==null)return;
    const atom=state.atoms[state.active];
    mark.append(strokes(path(atom),'#193745',9),strokes(path(atom),'#ffffff',5),
      strokes(path(atom),color(state.active),3));
    for(const [cx,cy] of [atom.a,atom.b]){
      mark.append(strokes('M'+cx+' '+cy+'l0 0','#193745',10),strokes('M'+cx+' '+cy+'l0 0','#fff',5));
    }
  }
  function color(i){return state.singles.has(i)?'#16866c':state.atoms[i].users.length>2?'#ca2750':'#e96825';}
  function highlight(){
    overlay.replaceChildren();
    if(mode==='heat'&&state){
      const groups=new Map();
      for(const i of state.visible){
        const key=color(i);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(path(state.atoms[i]));
      }
      for(const [key,paths] of groups)overlay.append(strokes(paths.join(''),key,4));
    }
    focus();
  }
  function refresh(){
    if(mode==='after')paint();
    highlight();
  }
  function switchMode(next){
    mode=next;
    document.querySelectorAll('[data-mode]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.mode===mode?'true':'false'));
    byId('key').hidden=mode!=='heat';
    byId('hint').textContent=(mode==='heat'?'点选彩线 · ':'')+'拖动平移 · 滚轮缩放';
    paint();highlight();
  }
  function open(next){
    state=next;drag=null;
    paper.setAttribute('visibility',state?'visible':'hidden');
    if(state){
      ['x','y','width','height'].forEach((key,i)=>paper.setAttribute(key,state.doc.view[i]));
      fit();
    }
    byId('blank').hidden=!!state;
    switchMode('heat');
  }
  function point(event){
    const rect=art.getBoundingClientRect();
    return [box.x+(event.clientX-rect.left)/box.pixels,box.y+(event.clientY-rect.top)/box.pixels];
  }
  function pick(event){
    if(mode!=='heat')return;
    const [x,y]=point(event);
    let nearest=10,chosen=null;
    for(const i of state.visible){
      const {a,b}=state.atoms[i];
      const dx=b[0]-a[0],dy=b[1]-a[1];
      const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy),0,1);
      const dist=Math.hypot(a[0]+t*dx-x,a[1]+t*dy-y)*box.pixels;
      if(dist<nearest){nearest=dist;chosen=i;}
    }
    if(chosen!=null)state.pick(chosen);
  }
  art.addEventListener('wheel',event=>{
    if(!state||event.ctrlKey)return;
    event.preventDefault();zoomAt(event.deltaY>0?.85:1/.85,...point(event));
  },{passive:false});
  art.onpointerdown=e=>{
    if(!state||e.button!==0||drag)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx,cy,moved:false};
    art.setPointerCapture(e.pointerId);
  };
  art.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<4)return;
    drag.moved=true;
    cx=drag.cx-dx/box.pixels;cy=drag.cy-dy/box.pixels;project();
  };
  art.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const didMove=drag.moved;drag=null;
    if(state&&!didMove)pick(e);
  };
  art.onlostpointercapture=art.onpointercancel=e=>{if(drag?.id===e.pointerId)drag=null;};
  byId('plus').onclick=()=>zoomAt(1.45);
  byId('minus').onclick=()=>zoomAt(1/1.45);
  byId('fit').onclick=fit;
  byId('locate').onclick=locate;
  new ResizeObserver(project).observe(art);
  for(const btn of document.querySelectorAll('[data-mode]'))btn.onclick=()=>switchMode(btn.dataset.mode);
  globalThis.InkCanvas={open,refresh,focus,switchMode};
})();
