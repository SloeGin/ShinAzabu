// The welcome tour's coach marks: what each step's bubble says and points at, from the step and what is open now (pure).
// Bubble text goes through t() (Chinese keys, EN in i18n-en.js); names from the world (spaces, the colleague's
// summary) are data and stay as they are.
//
// ctx = { own, shell, ownRoom, stray, web, roomNames?: { roomId: name }, camera?: { rotate, pan, zoom }, ui } with
// ui = { formOpen: "new"|"hire"|null, hireRoom, radialRoom, drawer: { address, view: "chat"|"terminal" } | null, inboxOpen,
//        dockList (the space list is open), app (the open form's picked app value), folder (the New space form's folder),
//        folded?: [address] (drawers folded into a strip) }.
// → { mode, target, also?, text, back?, checklist?, next?, end? }: mode "intro" (the welcome pages: read, then Next) or
//   "hands-on" (everything after: the person acts, never a Next); target / also are { dom: selector } | { person } |
//   { computer } | { sign } | { center: true }; also is a second highlight; back is the line shown when the target cannot be
//   found on screen (on the welcome pages it never asks for a click or a camera move: the mask blocks them); checklist is [{ label, done }] (the camera step).
import { t } from "../i18n.js";
import { WELCOME } from "../fakeworld.js";

/** The colleague's name tag (data, never translated). */
const COLLEAGUE = WELCOME.colleagueName;
const END_URL_LABEL = "Get Shin Azabu";   // the web build is English only

const q = (address) => `"${String(address).replace(/["\\]/g, "\\$&")}"`;
const chat = (address, sel) => ({ dom: `.convo:not(.term-drawer)[data-address=${q(address)}] ${sel}` });
const term = (address) => ({ dom: `.term-drawer[data-address=${q(address)}]` });
const seg = (form, app) => ({ dom: `.${form} .dlg-seg-btn[data-value="${app}"]` });
const drawerOn = (ui, address, view) => ui.drawer?.address === address && (!view || ui.drawer.view === view);
/** `address`'s drawer is folded into a strip (active or not: one folds for lack of room or when another opens). */
const isFolded = (ui, address) => address != null && (ui.folded ?? []).includes(address);
/** Point at that strip: clicking it opens the drawer, whose inside holds this step's target. */
const strip = (address, back) => ({ target: { dom: `.convo.folded[data-address=${q(address)}]` }, text: t("它的抽屉折成了一条竖条：点这条竖条把它展开。"), back });
/** A bubble whose target is inside `address`'s drawer: when that drawer is folded into a strip, the strip instead. */
const inDrawer = (ui, address, b) => (isFolded(ui, address) ? strip(address, b.back) : b);

export function bubbleFor({ step, page = 0 }, ctx = {}) {
  const b = bubble({ step, page }, ctx);
  if (!b) return null;
  if (ctx.weatherNotice && !ctx.web && step === "welcome" && page === 0) b.text += "\n\n" + t("进入办公室后，真实天气默认开启。未设置城市时，ipapi.co 会根据 IP 定位，Open-Meteo 会收到坐标。可在「设置 → 通用」中关闭。");
  const out = { mode: step === "welcome" ? "intro" : "hands-on", ...b };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

function bubble({ step, page }, ctx) {
  const ui = ctx.ui ?? {}, own = ctx.own, next = t("下一步");
  const name = (id) => ctx.roomNames?.[id] ?? id;
  const office = ctx.roomNames?.[ctx.ownRoom] ?? "my_office";
  switch (step) {
    case "welcome": return [
      { target: { center: true }, text: t("欢迎来到 Shin Azabu\n你的专属办公室位于東京都港区新麻布一丁目 1-1") },
      { target: { dom: ".floor-tab.on" }, text: t("这是一层楼：每台机器一层。这层是给你练手的欢迎层。") },
      { target: { sign: WELCOME.blogRoom }, text: t("一组工位是一个空间，对应一个项目目录。立牌上是它的名字。"), back: t("立牌立在工位的一头。") },
      { target: { person: WELCOME.blogAgent }, text: t("这是一个 agent。闲着时它会到处走走，名牌上是它手上任务的摘要。"), back: t("它正走回自己的工位。") },
      { target: { person: WELCOME.blogShell }, text: t("这个白色的小机器人是一个终端。待会儿你会亲手开一个。") },
      { target: { dom: ".dock" }, text: t("左上角是工具栏：空间列表和设置都在这里。开始动手吧。") },
    ].map((b) => ({ ...b, next }))[page] ?? null;

    case "camera": {
      const c = ctx.camera ?? {};
      return { target: { center: true }, text: t("先学会看：三样都试一下。"), checklist: [
        { label: t("旋转：拖动"), done: !!c.rotate },
        { label: t("平移：右键拖动，或双指拖动"), done: !!c.pan },
        { label: t("缩放：滚轮，或双指捏合"), done: !!c.zoom },
      ] };
    }

    case "space": {
      const back = t("点工具栏上的「空间」，再点「＋ 在这层新建空间」。");
      if (ui.formOpen === "new") {
        if (!String(ui.folder ?? "").trim()) return { target: { dom: ".dlg-new .dlg-folder" }, text: t("目录会自动填好：{folder}", { folder: "~/workspace/my_office" }), back };
        if (ui.app !== "akemi") return { target: seg("dlg-new", "akemi"), text: t("选 Akemi Code，让它在这个空间里干活。"), back };
        return { target: { dom: ".dlg-new .dlg-submit" }, also: seg("dlg-new", "akemi"), text: t("Akemi Code 已经选好。点「新建空间」，它就会走进来。"), back };
      }
      if (ui.dockList) return { target: { dom: ".dock-add" }, text: t("点「＋ 在这层新建空间」。"), back };
      return { target: { dom: ".dock-spaces" }, text: t("开一个你自己的空间：先点「空间」。"), back };
    }

    case "message":
      if (isFolded(ui, own)) return strip(own, t("点你的 agent，打开它的对话。"));
      if (!drawerOn(ui, own, "chat")) return { target: { person: own }, text: t("这是你的 agent。点它打开对话。"), back: t("找不到它？打开工具栏的「空间」，在你的空间里点它的名字。") };
      return inDrawer(ui, own, { target: chat(own, ".convo-text"), text: t("给它派个活：发建议的那句，或者写你自己的，按 Enter 发送。"), back: t("点你的 agent，打开它的对话。") });

    case "find": {
      const c = WELCOME.colleague, back = t("它不在画面里：缩小或转一下视角找找，或者点 {space} 的立牌再点「找人」图标 [[find]]。", { space: name(WELCOME.apiRoom) });
      if (isFolded(ui, c)) return strip(c, back);
      if (drawerOn(ui, c, "chat")) return inDrawer(ui, c, { target: chat(c, ".convo-text"), text: t("给「{name}」发一条指令，按 Enter 发送。", { name: COLLEAGUE }), back });
      return { target: { person: c }, also: { sign: WELCOME.apiRoom },
        text: t("找到「{name}」：点这个人、点它的电脑，或者点 {space} 的立牌再点「找人」图标 [[find]]。按住空格键能看到每个人的名字。", { name: COLLEAGUE, space: name(WELCOME.apiRoom) }), back };
    }

    case "ask": {
      const c = WELCOME.colleague, back = t("点右上角的收件箱，找到它的请求。");
      if (isFolded(ui, c)) return strip(c, back);
      if (drawerOn(ui, c, "chat")) return inDrawer(ui, c, { target: chat(c, ".ap-buttons"), text: t("它想改一个文件，先来问你。选哪个都行。"), back });
      return { target: { person: c }, text: t("「{name}」举手了：它在请求权限。点它，或者点收件箱里的这一条。", { name: COLLEAGUE }), back };
    }

    case "terminal": {
      const back = t("点你的 agent，打开它的抽屉。");
      if (isFolded(ui, own)) return strip(own, back);
      if (drawerOn(ui, own, "terminal")) return inDrawer(ui, own, { target: term(own), text: t("在终端里回答：按数字再按 Enter，或者用方向键选。"), back });
      if (drawerOn(ui, own, "chat")) return inDrawer(ui, own, { target: chat(own, ".ap-to-term"), also: chat(own, ".convo-switch"), text: t("这个问题对话里读不出来。点这里切到终端。"), back });
      return { target: { person: own }, text: t("你的 agent 也举手了，这次的问题要在终端里回答。点它打开抽屉。"), back };
    }

    case "shell": {
      const sign = { sign: ctx.ownRoom };
      const back = t("找不到 {space} 的立牌？打开工具栏的「空间」，点 {space} 看过去。", { space: office });
      if (ui.radialRoom != null && ui.radialRoom !== ctx.ownRoom)
        return { target: { dom: ".radial-face" }, also: sign, text: t("这是 {other} 的立牌，空间不对。点空白处关掉它，再点 {space} 的立牌。", { other: name(ui.radialRoom), space: office }), back };
      if (ui.formOpen === "hire" && ui.hireRoom != null && ui.hireRoom !== ctx.ownRoom)
        return { target: { dom: ".dlg-hire .dlg-x" }, also: sign, text: t("这是给 {other} 招人，空间不对。关掉它，再点 {space} 的立牌。", { other: name(ui.hireRoom), space: office }), back };
      if (ui.formOpen === "hire") {
        if (ui.app !== "shell") return { target: seg("dlg-hire", "shell"), text: t("选 Shell：开一个终端，不请 agent。"), back };
        return { target: { dom: ".dlg-hire .dlg-submit" }, also: seg("dlg-hire", "shell"), text: t("点「招进来」，工位上就多一个终端。"), back };
      }
      if (ui.radialRoom === ctx.ownRoom && ctx.ownRoom != null) return { target: { dom: '.radial-slice[data-slice="hire"]' }, text: t("点「招人」图标 [[hire]]。"), back };
      if (ctx.stray) return { target: sign, text: t("终端开在了 {other}，没关系。要接着走，得开在 {space}：点它的立牌。", { other: name(ctx.stray.room), space: office }), back };
      return { target: sign, text: t("现在开一个终端：点 {space} 的立牌。", { space: office }), back };
    }

    case "dev":
      return inDrawer(ui, ctx.shell, { target: term(ctx.shell), text: t("命令自动打好了：npm run dev。× 只是收起抽屉，终端还在跑。"), back: t("点这个终端（白色的小机器人），再打开它。") });

    // their agent's drawer is open after the message step: close it (seen once here, tidy only says it again)
    case "close":
      return { target: { dom: ".convo:not([hidden]) .convo-x" }, text: t("点 × 关掉这个面板。× 只是收起面板，agent 还在干活。") };

    case "tidy":
      return { target: { dom: ".convo:not([hidden]) .convo-x" }, text: t("再用 × 把面板关掉。") };

    case "done":
      return ui.inboxOpen
        ? { target: { dom: `.inbox-item[data-address=${q(own)}]` }, text: t("你没盯着的时候，你的 agent 干完了。点收件箱里它的这一条。"), back: t("点右上角的收件箱。") }
        : { target: { dom: ".inbox-btn" }, text: t("你没盯着的时候，你的 agent 干完了。打开收件箱看看。"), also: { person: own } };

    case "end":
      return ctx.web
        ? { target: { center: true }, text: t("演示结束。想管你自己的 agent，就装上 Shin Azabu。"), end: END_URL_LABEL }
        : { target: { center: true }, text: t("演示结束。接下来是你自己的办公室。"), end: t("进入你的办公室") };

    default: return null;
  }
}
