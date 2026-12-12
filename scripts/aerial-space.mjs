// Occupied square centres, not the animated texture or the screen-space wing span.
// A pair of adjacent single squares is one grid unit apart. On gridless maps
// each Token contributes its actual centre; no invented vertical body extent.
export function contactDistance(a,b,grid) {
  const {size,distance}=grid;
  if (!(size>0 && distance>0)) return null;
  const axis=(key,extent)=>{
    const dims=(a[extent]+b[extent])/2;
    const offset=Math.abs((a[key]-b[key])/size+(a[extent]-b[extent])/2);
    return Math.max(0,offset-(grid.type===1 ? Math.max(0,dims-1) : 0))*distance;
  };
  const delta=b.elevation-a.elevation;
  const d=Math.hypot(axis("x","width"),axis("y","height"),delta);
  return Number.isFinite(d) ? {distance:d,delta} : null;
}

export function contactDirection(a,b,distance,ra,rb) {
  const fromA=distance<=ra+1e-6, fromB=distance<=rb+1e-6;
  return {inReach:fromA||fromB,oneWay:fromA===fromB?null:fromA?a:b,fromA,fromB};
}

export function reachOf(token) {
  const metric=/^(m|met(er|re)s?|米)$/i;
  const mapMetric=metric.test(token.document.parent.grid.units);
  let reach=mapMetric?1.5:5;
  for (const item of token.actor?.items??[]) {
    const sys=item.system;
    if (!sys || (item.type==="weapon" && sys.equipped===false && token.actor.type==="character")) continue;
    const attacks=Array.from(sys.activities??[]).filter(a=>a.actionType==="mwak" || a.actionType==="msak");
    if (!attacks.length) continue;
    for (const a of attacks) {
      const range=a.range?.reach ? a.range : sys.range;
      const n=Number(range?.reach);
      if (n>0 && Number.isFinite(n)) reach=Math.max(reach,n*(metric.test(range.units)?1/0.3:1)*(mapMetric?0.3:1));
    }
  }
  return reach;
}

export function blocked(a,b) {
  if (a.center.x===b.center.x && a.center.y===b.center.y) return false;
  try {
    const move=CONFIG.Canvas.polygonBackends.move;
    return !!move.testCollision(a.center,b.center,{mode:"any",type:"move"})
      || !!move.testCollision(b.center,a.center,{mode:"any",type:"move"});
  } catch { return true; }
}

export function inMotion(t) {
  return ["pending","paused"].includes(t?.document?.movement?.state);
}

export function concealed(t) {
  const has=id=>t?.actor?.statuses?.has(id);
  return !t?.document || !!t.document.hidden || has("invisible") || has("hidden") || has("hiding");
}

export function visibleHere(t) {
  return !concealed(t) && t.document.parent===canvas.scene && !t.destroyed && t.visible===true && !t.document.isSecret
    && !t.detectionFilter && !t.isPreview && t.mesh?.visible!==false;
}

