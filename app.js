(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const number=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3});
  const fmt=x=>number.format(x), label=(el,text)=>$(el).textContent=text;
  const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
  const cost=atom=>atom.length*(atom.users.length-1);
  const PAGE=5;
  let state=null,previous=null,revision=0,reading=false,blocked=false;
  function buttons(){
    const empty=!state||!state.dupes.length;
    $('export').disabled=reading||blocked||!state||state.count>20000;
    const visible=state?.visible||[];
    const singleLayer=$('layer').value!=='*';
    $('restore').disabled=empty||!visible.some(i=>state.singles.has(i));
    $('undo').disabled=!state?.history.length;
    $('reduce').disabled=empty||visible.every(i=>state.singles.has(i));
    label('reduce',singleLayer?'本层只留首遍':'全部只留首遍');
    label('restore',singleLayer?'本层保留':'全部保留');
    $('back').hidden=!previous;$('back').disabled=reading;
    $('layer').disabled=empty||$('layer').length<3;
    $('order').disabled=empty;
  }
  function clearError(){
    blocked=false;$('error').hidden=true;$('error').replaceChildren();buttons();
  }
  function error(err,loading){
    const target=$('error');
    target.replaceChildren(el('span',(loading?'无法打开。':'未导出。')+err.message));
    target.hidden=false;
    if(loading&&state){
      blocked=true;
      const keep=el('button','继续查看上一稿');
      keep.onclick=clearError;
      target.append(' ',keep);
      label('notice','新线稿未加载。画布仍为上一稿，已暂停导出。');
      keep.addEventListener('click',()=>label('notice','已恢复上一稿的导出。'));
    }
    buttons();
    target.scrollIntoView({block:'nearest'});
  }
  function summary(){
    const s=state;
    let removed=0;
    for(const i of s.singles)removed+=cost(s.atoms[i]);
    label('out',fmt(Math.max(s.unique,s.total-removed)));
    label('saved',fmt(removed));
    label('progress',s.singles.size+' / '+s.dupes.length+' 处已减笔');
    $('warning').hidden=s.count<=20000;
    label('warning','当前处理稿有 '+fmt(s.count)+' 段，超过 20,000 段，暂不能导出。请撤销部分减笔，或分稿复核。');
    buttons();
  }
  function sourceDetails(){
    const s=state,idx=s.active;
    $('inspector').hidden=idx==null;
    if(idx==null)return;
    const atom=s.atoms[idx],first=s.doc.segments[atom.users[0]],once=s.singles.has(idx);
    label('which','区间 '+(s.numbers.get(idx))+' · '+atom.users.length+' 遍');
    label('points','('+InkSVG.point(atom.a)+') → ('+InkSVG.point(atom.b)+')');
    $('sources').replaceChildren();
    const details=el('div',s.doc.layers[first.layer]+' · '+first.stroke+' · 笔宽 '+first.width/1000);
    $('sources').append(details);
    const batch=60;
    let shown=0;
    function more(){
      const to=Math.min(shown+batch,atom.users.length);
      for(;shown<to;shown++){
        const seg=s.doc.segments[atom.users[shown]];
        const forward=seg.a[0]===seg.b[0]?seg.a[1]<seg.b[1]:seg.a[0]<seg.b[0];
        const row=el('div',(shown+1)+'  '+(forward?'→ ':'← ')+seg.label+' · 第 '+seg.part+' 段');
        if(once&&shown>0)row.className='cut';
        $('sources').append(row);
      }
      if(to<atom.users.length){
        const next=el('button','继续查看来源（剩 '+(atom.users.length-to)+'）');
        next.onclick=()=>{next.remove();more();};
        $('sources').append(next);
      }
    }
    more();$('sources').scrollTop=0;
    label('toggle',once?'这段恢复 '+atom.users.length+' 遍':'这段只留首遍 · 减少 '+fmt(cost(atom)));
  }
  function renderList(){
    const s=state,target=$('list');target.replaceChildren();
    const count=Math.ceil(s.visible.length/PAGE);
    $('prev').disabled=s.page===0;$('next').disabled=s.page+1>=count;
    label('page',count?(s.page+1)+' / '+count+' 页 · '+s.visible.length+' 处':'无重描');
    if(!count)target.append(el('p','这份线稿没有符合条件的重描区间。可切换原稿与处理稿比较。'));
    for(const i of s.visible.slice(s.page*PAGE,(s.page+1)*PAGE)){
      const a=s.atoms[i],first=s.doc.segments[a.users[0]],once=s.singles.has(i);
      const row=document.createElement('button');
      row.dataset.index=i;row.setAttribute('aria-current',i===s.active?'true':'false');
      const tag=el('b',once?'1 遍':a.users.length+' 遍');
      tag.className=once?'done':a.users.length>2?'triple':'';
      const name=el('span',s.numbers.get(i)+' · '+first.label+' / '+first.part);
      const end=el('em',(once?'已减 ':'可减 ')+fmt(cost(a)));
      row.append(tag,name,end);
      row.title=s.doc.layers[first.layer]+' · '+name.textContent+' · '+InkSVG.point(a.a)+' → '+InkSVG.point(a.b);
      row.onclick=()=>{activate(i);target.querySelector('[aria-current=true]')?.focus({preventScroll:true});};
      target.append(row);
    }
    sourceDetails();
    InkCanvas.focus();
  }
  function order(){
    const s=state,layer=$('layer').value;
    s.visible=s.dupes.filter(i=>layer==='*'||s.doc.segments[s.atoms[i].users[0]].layer===Number(layer));
    const value=$('order').value;
    if(value!=='first')s.visible.sort((i,j)=>{
      const a=s.atoms[i],b=s.atoms[j];
      return (value==='often'?b.users.length-a.users.length:0)||cost(b)-cost(a);
    });
  }
  function activate(i){
    const s=state;
    if(i!=null&&!s.visible.includes(i))return;
    s.active=i;
    s.page=i==null?0:Math.floor(s.visible.indexOf(i)/PAGE);
    renderList();
  }
  function load(text,name){
    const doc=InkSVG.parse(text),analysis=InkGeometry.analyze(doc.segments);
    const dupes=[];
    analysis.atoms.forEach(({users},i)=>{
      if(users.length>1)dupes.push(i);
    });
    dupes.sort((i,j)=>{
      const a=analysis.atoms[i],b=analysis.atoms[j],index=a.users[0];
      if(index!==b.users[0])return index-b.users[0];
      const seg=doc.segments[index];
      const direction=Math.sign(seg.b[0]-seg.a[0]||seg.b[1]-seg.a[1]);
      return direction*(a.a[0]-b.a[0]||a.a[1]-b.a[1]);
    });
    const numbers=new Map(dupes.map((v,k)=>[v,k+1]));
    show({...analysis,doc,dupes,numbers,name,history:[],singles:new Set(),active:null,count:doc.segments.length,
      setMode:InkCanvas.switchMode,pick:activate});
  }
  function show(next){
    if(state)state.filter=$('layer').value;
    previous=state;state=next;
    const {doc,dupes,name,total,unique}=state;
    const layers=new Set(dupes.map(i=>doc.segments[state.atoms[i].users[0]].layer));
    clearError();
    $('back').title=previous?'返回 '+previous.name:'';
    label('name',name);$('name').title=name;
    label('meta',fmt(doc.segments.length)+' 段 · '+new Set(doc.segments.map(x=>x.layer)).size+' 个有效图层 · '+doc.view[2]/1000+' × '+doc.view[3]/1000);
    label('count',fmt(dupes.length));label('total',fmt(total));
    $('layer').replaceChildren(new Option('所有图层','*'));
    for(const id of layers)$('layer').add(new Option(id+' · '+doc.layers[id],String(id)));
    $('layer').value=state.filter||'*';
    order();InkCanvas.open(state);activate(state.active??state.visible[0]??null);summary();
    label('notice',dupes.length?'全稿最多可减少 '+fmt(total-unique)+'。异色叠印请逐处检查。':'未检出精确重描。');
  }
  function importText(text,name){
    revision++;reading=false;
    try{load(text,name);}catch(err){error(err,true);}
  }
  async function importFile(files){
    if(!files?.length)return;
    const current=++revision;
    reading=true;buttons();
    try{
      if(files.length!==1)throw Error('每次只打开一个文件。');
      const file=files[0];
      if(file.size>3*1024*1024)throw Error('文件上限 3 MiB。');
      const data=await file.arrayBuffer();
      if(current!==revision)return;
      load(new TextDecoder('utf-8',{fatal:true}).decode(data),file.name);
    }catch(err){if(current===revision)error(err,true);}
    finally{if(current===revision){reading=false;buttons();}}
  }
  function commit(next,undo=false){
    const s=state;
    if(!undo){
      s.history.push(s.singles);
      while(s.history.length>30||s.history.length>1&&s.history.reduce((n,x)=>n+x.size,0)>200000)s.history.shift();
    }
    s.singles=next;
    s.count=next.size?InkGeometry.select(s.doc.segments,s.atoms,next).length:s.doc.segments.length;
    summary();renderList();InkCanvas.refresh();
    label('notice',(undo?'已撤销。':'')+'全稿 '+s.singles.size+' 处只留首遍，另外 '+(s.dupes.length-s.singles.size)+' 处保留原遍数。');
  }
  $('back').onclick=()=>{if(previous&&!reading)show(previous);};
  $('reduce').onclick=()=>commit(new Set([...state.singles,...state.visible]));
  $('restore').onclick=()=>{
    const next=new Set(state.singles);
    for(const i of state.visible)next.delete(i);
    commit(next);
  };
  $('toggle').onclick=()=>{
    const next=new Set(state.singles),i=state.active;
    if(next.has(i))next.delete(i);else next.add(i);
    commit(next);
  };
  $('undo').onclick=()=>{if(state.history.length)commit(state.history.pop(),true);};
  $('layer').onchange=()=>{order();activate(state.visible[0]);InkCanvas.refresh();buttons();};
  $('order').onchange=()=>{order();activate(state.active);};
  $('prev').onclick=()=>activate(state.visible[(state.page-1)*PAGE]);
  $('next').onclick=()=>activate(state.visible[(state.page+1)*PAGE]);
  $('open').onclick=()=>$('file').click();
  $('file').onchange=e=>{importFile(Array.from(e.target.files));e.target.value='';};
  document.addEventListener('dragover',event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();});
  document.addEventListener('drop',event=>{
    if(!event.dataTransfer.types.includes('Files'))return;
    event.preventDefault();
    if(!document.querySelector('dialog[open]'))importFile(event.dataTransfer.files);
  });
  $('help').onclick=()=>$('guide').showModal();
  $('paste').onclick=()=>{$('inputDialog').showModal();$('xml').focus();};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  $('read').onclick=()=>{$('inputDialog').close();importText($('xml').value,'粘贴稿.svg');};
  $('export').onclick=()=>{
    if(reading||blocked||!state)return;
    try{
      clearError();
      const s=state,selected=InkGeometry.select(s.doc.segments,s.atoms,s.singles);
      InkVerify.check(s.doc.segments,s.atoms,s.singles,selected);
      const result=InkSVG.checked(s.doc,selected);
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([result],{type:'image/svg+xml'}));
      link.download=s.name.replace(/\.svg$/i,'').slice(0,90)+'-复核.svg';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      label('notice','已逐笔核对覆盖，并回读 '+selected.length+' 段。已请求下载 '+link.download+'。');
    }catch(err){error(err,false);}
  };
  $('demo').onclick=()=>importText(InkDemo,'潮汐街 · 示例.svg');
  $('demo').click();
})();
