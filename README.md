# Flight Paths 飞行路径

**0.3.1 哥特风开发版**　适配目标为 Foundry VTT 13.351 和 D&D 5e 5.3.3。开发分支与正式安装渠道独立。下方截图来自模拟棋盘。已在本地独立世界用 GM、玩家和旁观者三个客户端验证主要流程，详见[实机记录与复测步骤](docs/qa-0.3.1.md)。

[测试版安装清单](https://raw.githubusercontent.com/TevionL/flight-paths/dev/gothic-preview/module.json) · [测试版 ZIP](https://raw.githubusercontent.com/TevionL/flight-paths/dev/gothic-preview/flight-paths-0.3.1.zip) · [最新正式版](https://github.com/TevionL/flight-paths/releases/latest)

将测试版清单的网址粘贴到「附加模块 → 安装模块」的清单栏。也可关闭服务，将 ZIP 内的 `flight-paths` 文件夹放在用户数据的 `Data/modules/` 下。新旧版使用同一模块 ID，建议先用世界副本测试，并备份原模块目录与世界。启用模组后刷新所有客户端。回退时还原备份或换回正式版。

![飞行计划与可拖动的路线](https://raw.githubusercontent.com/TevionL/flight-paths/dev/gothic-preview/route.png)

## 0.3.1 修正

- 三维斜距模式下，不足一格的升降按实际距离扣费。区域边界落在格内时，保留地形倍率。场景原生计距不受影响。
- 跨过区域检查点后会等待 Foundry 自动续飞，遇到真正的截停才保留未完成的路线。整回合撤回时，先步行后起飞的角色也会恢复起飞前的状态。
- 从 Token 拖向面板的一侧时，面板允许指针穿过。松手后，若另一侧有足够空间，自动定位的面板会避让目的地。手动固定的位置不会被覆盖。
- 自定义整图的左右两翼共用显示比例。分割线偏离中央时，双翼仍保持原图比例。

## 第一次飞行

1. 选中一枚拥有飞行速度的 Token，右键点羽毛图标。也可以按住 Alt 从选中的 Token 拖出一条航线。普通拖动仍由 Foundry 管理。
2. 用「设置/调整目标地点」在地图上选点，或直接输入高度原地升降。Alt + 滚轮按场景步长调高。按住标题可移动面板，双击标题恢复自动定位。
3. 预览已用距离、本次消耗和余量。金色虚线圆只按距离与高度估算，不代表所有点都能通过。水平 20 尺且上升 15 尺，直飞 25 尺，先上后平飞 35 尺。
4. 点「飞行」或 Enter 执行。要收翼着陆，先点「降落」。若有多个公开标高，在下拉面板选择参照面再确认降落。改变目标高度会退出降落状态。
5. Esc 先取消地图选点，再关闭面板。撤回按钮或 Ctrl+Z 只撤回草稿编辑，重置路线从当前位置重新开始。已执行的移动由 Foundry 处理。

## 多点与停留

- 「添加下一个目的地」在末尾追加。直接拖动编号点，或先选中编号再按调整，可以修改任意一处。单击路径线段插入中间点。升降可在同一地图格内完成。
- 点击航线栏的折线图标，展开**高度剖面**。横轴按沿程水平距离累计，纵轴为场景高度。水平位置相同的升降段在图中垂直显示。虚线表示暂停后的余程。剖面只显示计划点和所选参照标高。
- 中间点默认连续经过。选中中间点并点「在此停留」，只提交到首个暂停点的路线，面板显示该段成本和全程估算。完成施法或其他操作后再点继续。只要未换场景或重载网页且角色仍在原位，可重新打开此 Token 的面板找回暂停后的余程。
- 若超出预算，系统尝试计算可通过的路线前缀。使用建议会取消原定降落，玩家须另行确认。复杂路线、障碍或无法验证的目标可能没有建议。
- 高度参照面板可以填写离表面的相对高度，也可与一个已选为目标且可见的 Token 齐平。此操作只读取高度，不自动跟随。

## DM 与玩家设置

- **移动规则**。默认三维斜距，可选场景原生计距。默认地面以场景设置优先。额外降落面是 DM 公开声明的整张场景参照高度，须自行确认目标下方有实际表面。模组不推断楼层或屋顶碰撞。经过障碍与区域仍交给 Foundry 约束。
- **战斗与权限**。玩家仅操作有权移动的角色，非自己回合只能预演。步行与飞行共用已消耗距离。探索中每次提交以飞行速度为上限。HUD 的「裁定」可授予飞行速度、按轮限时、撤销和修正当前回合额度。0 轮持续至撤销，临时速度与原速度取较高值。失去飞行能力后由 DM 处理，不自动坠落。客户端规则提供正常游玩时的协作校验，不能取代服务端权限。
- **飞行节奏**。节奏优先设置三段时间比例与巡航速度，力度优先设置加速度、减速度和速度上限。短程可能无法进入匀速段。经典模式保留旧版曲线。试播不影响游戏距离。
- **默认翼效**。七种内置翼型、无翼及导入图片，可调整大小、角度、翼根、偏移、振动和完整拍翼。GM 可允许拥有者编辑当前 Token 的外观。选中一组 NPC 可批量套用并跳过独立外观。
- **本机显示**。可隐藏翅膀、降低动态或关闭范围估算。默认松手后还要确认，开启快捷飞行才会对合法的单段拖动松手执行。

[查看高度剖面](https://raw.githubusercontent.com/TevionL/flight-paths/dev/gothic-preview/profile.png) · [查看速度曲线](https://raw.githubusercontent.com/TevionL/flight-paths/dev/gothic-preview/motion.png) · [查看试翼面板](https://raw.githubusercontent.com/TevionL/flight-paths/dev/gothic-preview/wings.png)

![七种内置奇幻翼型](docs/wing-styles.png)

## 自定义素材

建议使用透明 PNG 或 WebP。单翼图翼尖朝左、根部靠右，留空右图则自动镜像。可分别设置左右图，或用一张整图通过分割参数切开。先在预览中对准角色，再调整节奏。素材应放在玩家可读取的共享位置，避免使用本机路径。请确保拥有分发自定义素材的权利。

## 宏与验收

```js
const fp = game.modules.get("flight-paths").api;
const [token] = canvas.tokens.controlled;
if (token) fp.openPlanner(token);
```

GM 可以用 `await fp.setFlightGrant(token, 60, {rounds: 2})` 授权、`await fp.setFlightGrant(token, null)` 撤销，或用 `await fp.setTurnBonus(token, 30)` 增加本回合额度。`await fp.setLandingSurfaces([{name: "钟楼", elevation: 30}])` 会替换本场景额外标高列表。保留原 `preview`、`commit`、`setSceneGround`、`getWings`、`setWings` 和 `configureWings` 入口。

调用 `await fp.commit(token, points, options)` 时，只有实际到达指定终点才返回 `{ok:true}`。若区域或其他移动打断了航线，则返回 `{ok:false, interrupted:true, position, reason}`。区域正在等待其他效果裁决时，本次调用会等待原生移动继续或停止。切换场景会结束等待。

运行 `node --test tests/*.test.mjs`。浏览器检查见 `tests/planner-browser.cjs`。建议在世界副本里用 GM、操作者及旁观者复测直飞、原地升降、停留续飞、降落、普通步行混用、墙体、区域打断、隐藏与断线。当前设计使用精确折线路径，不会自动绕障。多端争抢、跨客户端保留草稿、自动坠落以及地形表面的自动识别未作为已通过能力。