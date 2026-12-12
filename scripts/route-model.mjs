export const copyPosition = p => ({x:p.x, y:p.y, elevation:p.elevation});
export const equal = (a,b) => !!a && !!b && a.x === b.x && a.y === b.y && Math.abs(a.elevation-b.elevation)<1e-6;
export const pointAt = (a,b,t) => ({
  x: a.x+(b.x-a.x)*t, y: a.y+(b.y-a.y)*t, elevation: a.elevation+(b.elevation-a.elevation)*t
});
export function radiusAt(available, elevationChange) {
  if (!Number.isFinite(available) || available < 0) return null;
  return Math.sqrt(Math.max(0, available ** 2 - elevationChange ** 2));
}

// A draft never modifies the document. A saved edit covers a whole pointer gesture.
export class RouteDraft {
  constructor(start, points=[]) {
    this.start = copyPosition(start);
    this.points = points.length ? points.map(p=>({...p})) : [copyPosition(start)];
    this.index = 0;
    this.past = [];
  }
  get current() { return this.points[this.index]; }
  get final() { return this.points.at(-1); }
  get empty() { return this.points.length===1 && equal(this.start,this.current) && !this.current.land; }
  get stopAt() { return this.points.findIndex((p,i)=>p.stop && i < this.points.length-1); }
  get hasDuplicate() { return this.points.some((p,i)=>equal(p,i ? this.points[i-1] : this.start)) && !(this.points.length===1 && this.current.land); }
  get leg() {
    const end = this.stopAt < 0 ? this.points.length : this.stopAt+1;
    return {path: this.points.slice(0,end).map(copyPosition), land: !!this.points[end-1].land, rest:this.points.slice(end).map(p=>({...p}))};
  }
  snapshot() { return {points:this.points.map(p=>({...p})),index:this.index}; }
  restore(state) { this.points=state.points.map(p=>({...p})); this.index=state.index; }
  remember(state=this.snapshot()) { if (this.past.length>=40) this.past.shift(); this.past.push(state); }
  undo() { if (this.past.length) this.restore(this.past.pop()); }
  insert(index,point) {
    if (this.points.length >= 64 || index<0 || index>this.points.length) return false;
    if (index===this.points.length) this.final.land=false;
    this.points.splice(index,0,copyPosition(point));
    this.index=index;
    return true;
  }
  remove() {
    if(this.points.length === 1) this.points=[copyPosition(this.start)];
    else this.points.splice(this.index,1);
    this.index=Math.min(this.index,this.points.length-1);
    this.final.stop=false;
  }
}

// Offer a verified prefix, never a silent move. The caller supplies the real preview with snapping,
// terrain and history. Grid diagonals can snap off the desired ray, so reject those candidates.
export function reachablePrefix(start, points, measure) {
  const prefix=[];
  let last=start;
  for (const p of points) {
    const full=measure([...prefix,p]);
    if (!full.blocked) { prefix.push({...p}); last=p; continue; }
    if (!full.budgetExceeded) return null;
    let lo=0,hi=1,best=null;
    const dx=p.x-last.x, dy=p.y-last.y, sq=dx*dx+dy*dy;
    for(let i=0;i<14;i++) {
      const mid=(lo+hi)/2;
      const sample=pointAt(last,p,mid);
      let result=measure([...prefix,sample]);
      const q=result.waypoints?.at(-1);
      if (!q || equal(q,last)) { lo=mid; continue; }
      if (result.blocked && !result.budgetExceeded) break;
      const t=sq?((q.x-last.x)*dx+(q.y-last.y)*dy)/sq:mid;
      if (t>1 || t<=0 || Math.abs((q.x-last.x)*dy-(q.y-last.y)*dx)>Math.sqrt(sq)*0.8) {
        hi=mid; continue;
      }
      const exact={x:q.x,y:q.y,elevation:Math.round((last.elevation+(p.elevation-last.elevation)*t)*100)/100};
      if(equal(exact,last)) {lo=mid;continue;}
      result=measure([...prefix,exact]);
      if(result.blocked) hi=mid;
      else {lo=mid;best=exact;}
    }
    if(best) prefix.push(best);
    if (!prefix.length) return null;
    prefix.at(-1).land=false;
    prefix.at(-1).stop=false;
    return prefix;
  }
  return null;
}

// Return insertion index on the original segment, with elevation interpolated at its projection.
export function closestSegment(centers, pointer, tolerance=7) {
  let picked=null, distance=tolerance;
  for(let i=0;i<centers.length-1;i++){
    const a=centers[i],b=centers[i+1], dx=b.x-a.x,dy=b.y-a.y, sq=dx*dx+dy*dy;
    if (!sq) continue;
    const t=((pointer.x-a.x)*dx+(pointer.y-a.y)*dy)/sq;
    if(t<=0 || t>=1) continue;
    const d=Math.hypot(pointer.x-a.x-t*dx,pointer.y-a.y-t*dy);
    if (d<distance) {picked={index:i,t};distance=d;}
  }
  return picked;
}
