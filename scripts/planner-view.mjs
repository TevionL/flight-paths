const labels={
  flat:["水平","Planar"], change:["高差","Δ height"], section:["高度剖面","Height profile"],heightLabel:["场景高度","Elevation"],ghost:["示意","Sketch"],
  title:["飞行计划","Flight plan"], close:["关闭飞行计划","Close flight plan"],
  hud:["规划飞行","Plan flight"], current:["当前高度","Current height"], target:["目标高度","Target height"],
  up:["升高一格","Ascend one step"], down:["降低一格","Descend one step"],
  pick:["设置/调整目标地点","Set/move destination"], waypoint:["添加下一个目的地","Add next destination"],
  cost:["本次消耗","Move cost"], spent:["本回合已用","Used this turn"], remaining:["移动后剩余","After move"],
  nextCost:["至停留点","To stop"], nextRemaining:["停留时剩余","At stop"], total:["全程","Full route"],
  flight:["飞行","Fly"], toStop:["飞至停留点","Fly to stop"], resume:["继续飞行","Resume"], moving:["飞行中…","In flight…"],
  level:["落点与高度参照","Surfaces and relative height"], land:["降落","Land"], landed:["取消降落","Cancel landing"],
  surface:["参照面","Surface"], align:["与目标齐平","Match target"], above:["离所选面","Above surface"],
  aligned:["选择一个可见目标，再取其高度。","Target one visible token to match its elevation."],
  reference:["标高由 GM 指定，请确认此处能落脚。","GM-defined height. Verify the landing spot."],
  ground:["地面","Ground"], air:["空中","Airborne"], share:["飞行速度","Fly speed"],
  grant:["临时飞行","Grant flight"], revoke:["撤销授权","Revoke grant"], duration:["轮数","Rounds"],
  indefinite:["0 轮表示持续至撤销","0 rounds until revoked"], bonus:["本回合修正","Turn modifier"], apply:["应用","Apply"],
  active:["授权中","Granted"], gm:["裁定","GM"], saved:["已更新飞行权限或额度。","Flight permissions or allowance updated."],
  undo:["撤回上次编辑","Undo last edit"], reset:["重置路线","Reset"], remove:["删除本点","Remove point"],
  wings:["翅膀外观","Wings"], route:["航线","Route"], flyby:["经过","Pass"], stop:["在此停留","Stop here"],
  stopped:["改为经过","Pass through"], end:["终点","Destination"], point:["目标点","Point"],
  edit:["正在调整第 # 点","Moving point #"], adding:["正在添加第 # 点","Adding point #"],
  place:["在地图上点击或拖动，Esc 取消。","Click or drag on the map. Esc cancels."],
  ready:["在地图上选点，或直接调整高度原地升降。","Pick on the map or change height to fly vertically."],
  drag:["拖动编号点微调，Alt + 滚轮升降。","Drag a point. Alt + wheel changes height."],
  pauseHint:["抵达第 # 点后暂停，余程可继续。","Stop at #, then resume the rest when ready."],
  continued:["已停留。后续路线已保留，请确认后继续。","Paused. Check the remaining route before resuming."],
  stale:["起点已变，重置路线以重新规划。","Start changed. Reset to replan."],
  partial:["移动中断，已保留余程。请先确认当前位置。","Interrupted. Check your position before resuming."],
  duplicate:["相邻点重合，请移开或删除其中一点。","Move or remove the duplicate point."],
  blocked:["超出","Over by"], trim:["改至可达点","Use reachable point"], trimHint:["截短将保留空中状态。撤回可恢复原路线。","Shortening keeps you airborne. Undo restores the route."],
  invalid:["请输入有效高度。","Enter a valid height."], failed:["未完成移动，请核对路线。","Flight failed. Check the route."],
  estimate:["水平可达估算","Est. horizontal reach"], turn:["仅预演，轮到自己时再确认。","Plan only. Confirm on your turn."],
  euclidean:["三维斜距","3D distance"], native:["场景计距","Scene distance"], shortage:["不足","Short by"],
  waiting:["请先完成当前移动。","Wait for the current movement."],
  segment:["选中第 # 点","Selected point #"], same:["已到此高度","At this height"], cap:["最多 64 个目标点。","Up to 64 points."],
  settings:["设置","Settings"], leg:["本段","This leg"], plan:["路线与停留","Route and stops"]
};
export function plannerLabels(){
  const i=/^(zh|cn|tw)(?:$|[-_])/i.test(game.i18n.lang)?0:1;
  return Object.fromEntries(Object.entries(labels).map(([key,pair])=>[key,pair[i]]));
}

export function markup(t,{canEdit,isGM,aerial=false}){
  const button=(action,label,icon='',cls='',hide=false)=>`<button type="button" class="${cls}" data-flight-action="${action}" title="${label}" aria-label="${label}">${icon?`<i aria-hidden="true" class="fa-solid fa-${icon}"></i>`:''}${hide?'':`<span>${label}</span>`}</button>`;
  const icon=(action,label,name)=>button(action,label,name,'fp-icon',true);
  return `<div class="fp-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <header class="flight-paths-heading">
      <div class="fp-title"><h2 id="flight-paths-planner-title">${t.title}</h2>
        <div class="fp-subtitle"><span class="flight-paths-token-name" data-token-name></span><span class="fp-air" data-state-name></span></div>
      </div>${icon('close',t.close,'xmark')}
    </header>
    <div class="fp-body">
      <div class="fp-levels">
        <div class="fp-from"><span>${t.current}</span><strong data-current></strong></div>
        <i class="fa-solid fa-angles-right fp-arrows" aria-hidden="true"></i>
        <div class="fp-target">
          <label for="flight-paths-elevation">${t.target} <small data-delta></small></label>
          <div class="fp-adjust">
            ${icon('lower',t.down,'minus')}
            <input id="flight-paths-elevation" name="flight-elevation" type="number" step="any" inputmode="decimal">
            ${icon('rise',t.up,'plus')}
          </div>
        </div>
        <div class="fp-land">${button("land",t.land,'','flight-paths-land-button')}${icon("levels",t.level,'chevron-down')}</div>
      </div>
      <div class="fp-subpanel" data-levels hidden>
        <label>${t.surface}<select data-surface></select></label>
        <div class="fp-pair"><label>${t.above}<input type="number" step="any" data-agl></label>${button("align",t.align,'crosshairs')}</div>
        <p>${t.reference}</p>
      </div>
      <div class="flight-paths-tools">
        ${button('pick',t.pick,'location-crosshairs','flight-paths-route-button')}
        ${button('waypoint',t.waypoint,'circle-plus','flight-paths-route-button')}
      </div>
      <div data-route hidden>
        <div class="fp-itinerary"><span data-focus></span><div class="fp-points" data-waypoints role="group" aria-label="${t.route}"></div><span class="fp-distance" data-segment></span>
        ${icon('section',t.section,'chart-line')}
        ${button('stop',t.stop,'pause','fp-stop')}${icon('remove',t.remove,'trash-can')}</div>
      </div>
      <div data-section class="fp-profile" hidden><div class="fp-caption"><span>${t.section}</span><span data-height-label></span></div><svg width="100%" viewBox="0 0 354 86" role="img" aria-label="${t.section}" data-plot></svg></div>
      <div class="fp-budget">
        <dl class="flight-paths-summary">
          <div><dt>${t.spent}</dt><dd data-spent></dd></div>
          <div><dt data-cost-title>${t.cost}</dt><dd data-cost></dd></div>
          <div><dt data-rem-title>${t.remaining}</dt><dd data-remaining></dd></div>
        </dl>
        <div class="fp-track" aria-hidden="true"><b data-out></b><b data-use></b></div>
        <div class="fp-caption"><span data-policy></span><span data-range></span></div>
      </div>
      <p class="flight-paths-status" data-status role="status" aria-live="polite"></p>
      <div data-trim hidden>${button('trim',t.trim,'route')}<small>${t.trimHint}</small></div>
      <div class="flight-paths-utilities">
        ${icon("undo",t.undo,"rotate-left")}${button("replan",t.reset,"arrows-rotate")}
        <span class="fp-spacer"></span>
        ${canEdit?button("wings",t.wings,"feather-pointed"):''}${isGM?button('gm',t.gm,'scale-balanced'):''}
      </div>
      ${isGM?`<div class="fp-subpanel" data-gm hidden>
        <div data-grant-note></div>
        <div class="fp-grants">
          <label>${t.share}<input type="number" min="0" step="any" data-grant></label>
          <label>${t.duration}<input type="number" min="0" step="1" value="0" data-rounds></label>
          ${button('grant',t.grant)}
        </div>
        <div class="fp-pair"><small>${t.indefinite}</small>${button('revoke',t.revoke)}</div>
        <div class="fp-pair"><label>${t.bonus}<input type="number" step="any" value="0" data-bonus></label>${button('apply',t.apply)}</div>
      </div>`:''}
      ${aerial?'<section class="fp-aerial" data-aerial hidden></section>':''}
      <footer class="flight-paths-actions">
        ${button('confirm',t.flight,'','flight-paths-primary')}
      </footer>
    </div>`;
}
