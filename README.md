# 飞行路径 · Flight Paths

为可飞行的 Token 规划三维路线，在提交前检查移动消耗，并在地图上显示动态翅膀。

**适用版本** Foundry VTT 13.351 · dnd5e 5.3.3。规则按 D&D 5e 2014 版处理，首版验证范围为方格场景。

![七种内置翼型的 Token 预览](docs/wing-styles.png)

## 0.4.0 预发布版 · 空中交战

两名飞行者近战接敌后，会在其他角色的回合中继续试探、抢高和争位。支持 D&D 5e 与 Midi-QOL 的公开近战结果，也可由 GM 手动演出。缠斗动画保持真实占格、高度与移动消耗不变。

[预发布页面](https://github.com/TevionL/flight-paths/releases/tag/v0.4.0-preview.1) · [下载 0.4.0 ZIP](https://github.com/TevionL/flight-paths/releases/download/v0.4.0-preview.1/flight-paths-0.4.0.zip) · [空战使用说明](https://github.com/TevionL/flight-paths/tree/v0.4.0-preview.1#readme) · [实测与限制](https://github.com/TevionL/flight-paths/blob/v0.4.0-preview.1/docs/qa-0.4.0.md)

在 Foundry 的「附加模块 → 安装模块」中粘贴下面的 **0.4.0 固定版本清单**。与正式版共用同一模块 ID，建议先备份模块和世界，在世界副本中试用。

```text
https://github.com/TevionL/flight-paths/releases/download/v0.4.0-preview.1/module.json
```

GM 在「配置飞行路径 → 空中交战」中启用功能。让双方加入同一场战斗并起飞，指定对手后右键自己的 Token，点击羽毛，展开「空中交战」。

## 正式版安装

1. 在 Foundry 设置界面打开 **附加模块 → 安装模块**。
2. 将下面的链接粘贴到清单地址，点击「安装」。
3. 进入世界，在「管理模块」中启用 **Flight Paths · 飞行路径**。

```text
https://github.com/TevionL/flight-paths/releases/latest/download/module.json
```

手动安装时，从 Releases 下载 `flight-paths-0.2.2.zip`，将其中的 `flight-paths` 文件夹解压到 Foundry 用户数据目录的 `Data/modules/`。确认 `Data/modules/flight-paths/module.json` 存在，再重启 Foundry。通过清单安装的用户可从 Foundry 的附加模块界面更新。

[GitHub Releases](https://github.com/TevionL/flight-paths/releases/latest)

## 使用

1. 单选自己可控制的 Token，右键打开 Token HUD，点击翅膀按钮。
2. 直接改高度可原地升降。「设置/调整目标地点」用于在地图上设置或重选路线终点，也可以直接拖动终点圆圈。「添加下一个目的地」会把当前终点保留为路线停靠点，再让你选择下一站。该入口适用于玩家角色、获授权的召唤物和 GM 控制的 NPC。
3. 查看本次消耗、回合已用和移动后余量，点击「飞行」提交。「降落」会把目标高度改为场景地面标高，确认后移动并收翼。
4. GM 可在飞行面板打开「翅膀外观」。内置精类翼、天使光翼、恶魔翼、蜻蜓翼、鸟类羽翼、火焰翼和气流翼使用写实黑暗奇幻透明贴图，也可导入自定义图片。可逐 Token 调整大小、双翼角度和振动幅度。选择「恢复默认」后，该 Token 继承世界的默认翼效。原有羽翼对应鸟类羽翼，原有蝠翼对应恶魔翼。

同一回合内步行和飞行共用已用移动额度。角色步行 30 尺、飞行 60 尺时，先走 10 尺后，剩余飞行移动为 50 尺。

## 设置

在「配置设置」内找到 **Flight Paths · 飞行路径** 并打开模块配置。

| 分区 | 设置 |
| --- | --- |
| 移动规则 | 世界默认降落标高。 |
| 飞行动画 | 加速、巡航、减速的时间权重以及速度和加减速上限。默认权重为 15 / 70 / 15，折算为 100%。 |
| 默认翼效 | 世界默认翼型、大小、双翼角度、振幅，以及导入的图片。默认「自动」会为有基础飞速的 Token 选择鸟类羽翼，临时获得飞速的 Token 可另选外观。 |
| 本机显示 | 每位客户端自己选择动态、静态或隐藏。系统减少动态效果时使用静态显示。 |

振幅设为 0 时可保留展开、收拢与位移，翅膀在空中保持稳定。短距离可省去巡航，连续路线经过中途点时沿用整趟飞行的速度曲线。

### 导入自定义翅膀

选择「导入图片」，使用文件夹按钮在 Foundry 的文件选择器中选取或上传图片。推荐透明 PNG 或 WebP。左翼图的尖端朝左，翼根靠右边缘。只提供左翼时会自动镜像生成右翼。要使用不对称的双翼，可以另选一张尖端朝右、翼根靠左边缘的右翼图。整张双翼合照可先裁成两张单翼图。图片文件存放在世界玩家能读取的 Foundry 数据路径中。

### GM 宏

默认降落高度为 0，按场景距离单位输入。GM 可用脚本宏修改当前场景的地面标高，或选中当前回合的 Token 设置移动额度加成。

```js
const flight = game.modules.get("flight-paths").api;
await flight.setSceneGround(15);
```

```js
const flight = game.modules.get("flight-paths").api;
const [token] = canvas.tokens.controlled;
if (token) await flight.setTurnBonus(token, 30);
```

回合额度加成使用场景距离单位。重复执行会替换该回合的加成。冲刺可由 GM 用此入口裁定追加额度。战斗外每次飞行受当前飞速限制，可连续提交。

## 当前实现边界

- 飞速消失时保留高度并提示 GM 裁定坠落。楼层、坠落伤害和特殊借机攻击由 GM 处理。
- 模块沿用原生权限与墙体，包括玩家只能移动其拥有权限的 Token。常规移动和飞行共用原生回合记录。跨客户端同时提交的极端竞争由 Foundry 的更新顺序决定，请同时只由一人操作同一枚 Token。
- 折线路径按实际合法落点飞行。遇原生场景区域暂停或墙体截停时，使用 Foundry 的实际停止位置。

## 视觉参考

- 天使翼采用流动的金白光丝与半透明光晕。[Blizzard 展示的 Tyrael 光翼](https://news.blizzard.com/en-us/article/21348206/statues-of-blizzard) · [社区精选光带画作](https://www.diablofans.com/news/47600-improvement-of-item-affixes-more-on-console-vs-pc)
- 昆虫翼采用两对水晶质感的薄翼与精细翅脉。[Wellcome Collection 的蜻蜓翅膀标本图](https://wellcomecollection.org/works/pd88md6e)
- 鸟翼采用猛禽飞羽的层次，火翼采用实火的分层火舌和余烬。[Guild Wars 2 社区滑翔翼图库](https://wiki.guildwars2.com/wiki/Gallery_of_gliders)
