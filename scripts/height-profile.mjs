// Private cross-section. Horizontal distances accumulate along the chosen route.
// Never read a hidden region or infer terrain from a public height reference.
export function renderProfile(svg,draft,ratio,level,measure){
  const points=[draft.start,...draft.points];
  const xs=[0],heights=[level,...points.map(p=>p.elevation)];
  for(let i=1;i<points.length;i++){
    const p=points[i],q=points[i-1];
    xs.push(xs.at(-1)+Math.hypot(p.x-q.x,p.y-q.y)/ratio);
  }
  const lo=Math.min(...heights),hi=Math.max(...heights);
  const y=z=>hi===lo?43:65-(z-lo)/(hi-lo)*45;
  const x=i=>xs.at(-1)>0?68+270*xs[i]/xs.at(-1):202;
  const ns="http://www.w3.org/2000/svg";
  const group=document.createDocumentFragment();
  const add=(name,attrs,value)=>{
    const node=document.createElementNS(ns,name);
    for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    if(value!=null)node.textContent=value;
    group.append(node);
  };
  for(const height of new Set([lo,hi,level])){
    add("line",{x1:55,x2:344,y1:y(height),y2:y(height),stroke:height===level?"#ab8d61":"#574337","stroke-dasharray":height===level?"5 4":"2 5"});
    if(height!==level && Math.abs(y(height)-y(level))<12)continue;
    add("text",{x:1,y:y(height)+4,fill:"#ceb9a2","font-size":11},measure(height));
  }
  for(let i=1;i<points.length;i++){
    add("line",{x1:x(i-1),x2:x(i),y1:y(points[i-1].elevation),y2:y(points[i].elevation),
      stroke:"#d8b378","stroke-width":2,"stroke-dasharray":draft.stopAt>=0 && i>draft.stopAt+1?"4 4":"none"});
  }
  points.forEach((p,i)=>{
    if(i===draft.index+1)return;
    add("circle",{cx:x(i),cy:y(p.elevation),r:3.4,fill:p.stop?"#a14b39":"#1e1217",stroke:"#f6d28e"});
  });
  const idx=draft.index+1, cy=y(points[idx].elevation);
  add("circle",{cx:x(idx),cy,r:6,fill:"#9c2232",stroke:"#f6d28e","stroke-width":1.5});
  add("text",{x:x(idx),y:cy>43?cy-10:cy+18,fill:"#fff2d0","font-size":11,"text-anchor":"middle"},idx);
  svg.replaceChildren(group);
}
