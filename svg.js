(function(){
  'use strict';
  const N=InkPath.number,U='http://www.w3.org/2000/svg',INK='http://www.inkscape.org/namespaces/inkscape';
  const paint=['stroke','stroke-width','stroke-linecap','stroke-linejoin','fill'];
  const fields={svg:['viewBox','width','height','version','preserveAspectRatio'],g:[],
    line:['x1','x2','y1','y2'],path:['d'],polygon:['points'],polyline:['points']};
  const fail=msg=>{throw Error(msg);};
  const fmt=x=>String(x/1000);
  const point=p=>p.map(fmt).join(' ');
  function ascii(s){
    if(/[^\t\r\n\x20-\x7e]/.test(s))fail('数值和画笔属性仅接受 ASCII 字符。');
    return s.trim();
  }
  function ink(v){
    let t=(v||'').trim().toLowerCase();
    const colors={black:'#000000',red:'#ff0000',blue:'#0000ff',green:'#008000',white:'#ffffff',gray:'#808080'};
    if(Object.hasOwn(colors,t))return colors[t];
    if(/^#[0-9a-f]{3}$/.test(t))t='#'+[...t.slice(1)].map(c=>c+c).join('');
    if(!/^#[0-9a-f]{6}$/.test(t))fail('笔色请用 #RGB 或 #RRGGBB，如 #16444b。');
    return t;
  }
  function parse(text){
    if(typeof text!=='string'||text.length>3*1024*1024||new TextEncoder().encode(text).length>3*1024*1024)fail('文件上限 3 MiB。');
    if(/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(text))fail('不支持文档类型、实体或样式指令。');
    if((text.match(/</g)||[]).length>60000)fail('XML 标签过多。');
    const xml=new DOMParser().parseFromString(text,'image/svg+xml'),root=xml.documentElement;
    if(root.localName!=='svg'||(root.namespaceURI&&root.namespaceURI!==U)||xml.getElementsByTagName('parsererror').length)
      fail('找不到有效的 SVG 根节点，请检查 XML 格式。');
    const rect=ascii(root.getAttribute('viewBox')||'').split(/\s*,\s*|\s+/,5);
    if(rect.length!==4)fail('需要包含原点和宽高的 viewBox。');
    const view=rect.map(N);
    if(view[2]<=0||view[3]<=0)fail('画布宽高必须大于零。');
    const size=['width','height'].map(k=>ascii(root.getAttribute(k)||''));
    if(size.some(Boolean)&&size.some(v=>!(/^(?:\d+\.?\d*|\.\d+)(?:mm|in|px|cm|pt)?$/.test(v)&&parseFloat(v)>0&&v.length<24)))
      fail('画布宽高要同时给出，使用正数，可带 mm、cm、in、pt 或 px。');
    const aspect=root.getAttribute('preserveAspectRatio');
    if(aspect&&!/^xMidYMid(?:\s+meet)?$/.test(ascii(aspect)))fail('只支持默认画布缩放 xMidYMid meet。');
    const segments=[],layers=['根图层'],groups=[null],names=new Set();
    let sequence=0;
    function visit(el,layer,inherit){
      const tag=el.localName;
      if(el.namespaceURI!==root.namespaceURI||!Object.hasOwn(fields,tag)||tag==='svg'&&el!==root)fail('不支持元素 <'+tag+'>。请先转换为直线。');
      const id=el.getAttribute('id');
      if(id!==null){
        if(!id||id.length>120||names.has(id)||/[\s\p{Cc}\p{Cf}]/u.test(id))fail('标识 id 为空、重复、含空白、不可见或过长。');
        names.add(id);
      }
      const desc=tag+(id?' #'+id:'');
      const styles={...inherit};
      for(const attr of el.attributes){
        if(attr.namespaceURI==='http://www.w3.org/2000/xmlns/')continue;
        const key=attr.name;
        if(key==='id'||fields[tag].includes(key))continue;
        if(tag==='g'&&attr.namespaceURI===INK&&['label','groupmode'].includes(attr.localName))continue;
        if(paint.includes(key)&&attr.value.length<100){styles[key]=ascii(attr.value).toLowerCase();continue;}
        fail(desc+' 不支持属性 '+key+'。请先展开样式和变换。');
      }
      if(tag==='g'||tag==='svg'){
        const from=segments.length;
        if(tag==='g'){
          if(layer!==0||layers.length>256)fail('仅支持一级 g 图层，最多 256 个。');
          const label=el.getAttributeNS(INK,'label'),mode=el.getAttributeNS(INK,'groupmode');
          if(label!==null&&(!label.trim()||label.length>120||/[\p{Cc}\p{Cf}]/u.test(label)))fail('图层名称无效或过长。');
          if(mode!==null&&!['layer','group'].includes(mode))fail('图层类型不支持。');
          layer=layers.length;layers.push(label||id||'图层 '+layer);
          groups.push({id,label,mode});
        }
        for(const child of el.childNodes){
          if(child.nodeType===8)continue;
          if(child.nodeType===3&&!child.textContent.trim())continue;
          if(child.nodeType!==1)fail(desc+' 内仅支持图形与空白。');
          if(['title','desc'].includes(child.localName)&&!child.childElementCount)continue;
          visit(child,layer,styles);
        }
        if(tag==='g'&&from===segments.length)fail(desc+' 为空，先移除空组。');
        return;
      }
      if(el.childElementCount||el.textContent.trim())fail(desc+' 内不应有嵌入元素或文字。');
      sequence++;
      try{
        if(tag!=='line'&&styles.fill!=='none')fail('路径、折线和多边形需明确设置 fill="none"。');
        const stroke=ink(styles.stroke),width=N(styles['stroke-width']??'1'),
          cap=styles['stroke-linecap']??'butt',join=styles['stroke-linejoin']??'miter';
        if(width<=0||!['round','butt','square'].includes(cap)||!['round','bevel','miter'].includes(join))
          fail('笔宽、端点或转角属性不支持。');
        const coord=k=>N(el.getAttribute(k)??'0');
        const closed=new Set();
        let pieces;
        if(tag==='line')pieces=[{a:[coord('x1'),coord('y1')],b:[coord('x2'),coord('y2')],run:0}];
        else if(tag==='path')pieces=InkPath.path(el.getAttribute('d')||'',closed);
        else {
          if(tag==='polygon')closed.add(0);
          pieces=InkPath.points(el.getAttribute('points')||'',tag==='polygon');
        }
        if(pieces.length+segments.length>20000)fail('总线段数超过 20,000。');
        pieces.forEach(({a,b,run},i)=>{
          if(a[0]===b[0]&&a[1]===b[1])fail('第 '+(i+1)+' 段为零长。');
          if([a,b].some(p=>p[0]<view[0]||p[1]<view[1]||p[0]>view[0]+view[2]||p[1]>view[1]+view[3]))fail('第 '+(i+1)+' 段超出 viewBox，先扩展画布。');
          const close=closed.has(run)&&pieces[i+1]?.run!==run;
          segments.push({a,b,run:sequence+'-'+run,close,layer,stroke,width,cap,join,label:id||tag+' '+sequence,part:i+1});
        });
      }catch(err){fail('图形 '+sequence+'（'+desc+'）'+err.message);}
    }
    visit(root,0,{});
    if(!segments.length)fail('没有找到可检查的线段。');
    return {segments,view,size,layers,groups};
  }
  // Only original, wholly retained, closed subpaths may carry Z into the new file.
  function closures(segments,selected){
    const result=new Set();
    let last=-1,whole=false;
    for(const {a,b,source} of selected){
      const s=segments[source];
      if(s.run!==segments[last]?.run)whole=segments[source-1]?.run!==s.run;
      else if(last+1!==source)whole=false;
      if(a[0]!==s.a[0]||a[1]!==s.a[1]||b[0]!==s.b[0]||b[1]!==s.b[1])whole=false;
      if(whole&&s.close)result.add(source);
      last=source;
    }
    return result;
  }
  // Equal coordinates alone do not mean a removed excursion was an original join.
  function contiguous(segments,prev,cur){
    if(!prev||cur.source!==prev.source+1)return false;
    const s=segments[cur.source],p=segments[prev.source];
    return s.run===p.run&&prev.b[0]===p.b[0]&&prev.b[1]===p.b[1]&&
      cur.a[0]===s.a[0]&&cur.a[1]===s.a[1]&&prev.b[0]===cur.a[0]&&prev.b[1]===cur.a[1];
  }
  function serialize(doc,selected,closed=closures(doc.segments,selected)){
    const {segments,view,size,groups}=doc;
    if(selected.length>20000)fail('处理稿超过 20,000 段，请减少局部分割或拆分图稿再导出。');
    const esc=s=>s.replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[k]);
    const lengths=size[0]?` width="${size[0]}" height="${size[1]}"`:'';
    const ns=groups.some(g=>g&&(g.label||g.mode))?` xmlns:inkscape="${INK}"`:'';
    const out=[`<svg xmlns="${U}"${ns} viewBox="${view.map(fmt).join(' ')}"${lengths} fill="none">`];
    let layer=0,last=null,run=[];
    function flush(){
      if(run.length)out.push(run.join('')+'"/>');
      run=[];
    }
    for(const item of selected){
      const {a,b,source}=item;
      const s=segments[source];
      const same=contiguous(segments,last,item);
      if(!same)flush();
      if(layer!==s.layer){
        if(layer)out.push('</g>');
        layer=s.layer;
        if(layer){
          const g=groups[layer];
          const attr=(k,v)=>v?` ${k}="${esc(v)}"`:'';
          out.push('<g'+attr('id',g.id)+attr('inkscape:label',g.label)+attr('inkscape:groupmode',g.mode)+'>');
        }
      }
      if(!same)run.push(`<path stroke="${s.stroke}" stroke-width="${fmt(s.width)}" stroke-linecap="${s.cap}" stroke-linejoin="${s.join}" d="M${point(a)}`);
      run.push(' L'+point(b));
      if(closed.has(source))run.push(' Z');
      last=item;
    }
    flush();
    if(layer)out.push('</g>');
    out.push('</svg>');
    return out.join('\n')+'\n';
  }
  function checked(doc,selected){
    const closed=closures(doc.segments,selected);
    const output=serialize(doc,selected,closed),copy=parse(output);
    const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    if(!equal(doc.groups,copy.groups)||!equal(doc.size,copy.size)||!equal(doc.view,copy.view)||copy.segments.length!==selected.length)
      fail('回读后画布、图层或笔画数不符，已阻止导出。');
    for(let i=0;i<selected.length;i++){
      const before=selected[i],source=doc.segments[before.source],after=copy.segments[i];
      if(i&&contiguous(doc.segments,selected[i-1],before)!==(copy.segments[i-1].run===after.run))
        fail('回读路径连接关系不符，已阻止导出。');
      if(!equal(before.a,after.a)||!equal(before.b,after.b)||after.close!==closed.has(before.source)||['stroke','width','cap','join','layer'].some(k=>source[k]!==after[k]))
        fail('回读第 '+(i+1)+' 段的坐标或画笔不符，已阻止导出。');
    }
    return output;
  }
  globalThis.InkSVG=Object.freeze({parse,serialize,checked,point,closures,contiguous});
})();
