// Messages that reach the person (errors shown in the UI, toasts, system notifications) follow config.language
// ("en" by default, "zh"). The Chinese text is the key: t("未知房间 {id}", { id }).
let source = () => undefined;
/** getter for the live language ("en" | "zh" | undefined), e.g. () => config.language */
export const setLangSource = (fn) => { source = typeof fn === "function" ? fn : () => undefined; };
export const lang = () => (source() === "zh" ? "zh" : "en");

const EN = {
  "不能结束 {address}": "Cannot end {address}",
  "相对路径要在空间的目录下才能打开": "A relative path opens only from a space's folder",
  "找不到 {path}": "Not found: {path}",
  "不会打开可执行的文件：{path}": "Will not open a file that runs when opened: {path}",
  "只能打开文件或目录": "Only a file or a folder can be opened",
  "只能打开本机的文件": "Only files on this computer can be opened",
  "{address} 不是办公室的终端": "{address} is not an office terminal",
  "终端大小不对": "Invalid terminal size",
  "没有这个终端会话": "No such terminal session",
  "herdr-core 没有及时回应终端连接": "herdr-core did not answer the terminal attach in time",
  "herdr-core 太旧了，不支持终端抽屉，请更新它": "herdr-core is too old for the terminal drawer (no framed connections); update it",
  "未知房间 {id}": "Unknown room {id}",
  "无效的会话 id": "Invalid session id",
  "只读模式（--shot / --perf），不执行操作": "Read-only mode (--shot / --perf): operation not run",
  "写一个 ssh 目标：~/.ssh/config 里的 Host，或 用户@地址": "Enter an ssh target: a Host from ~/.ssh/config, or user@address",
  "ssh 目标里不能有空格、引号或 shell 符号，也不能以 - 开头": "The ssh target cannot contain spaces, quotes or shell symbols, or start with -",
  "名字只能用字母、数字、点、下划线和 -（最多 40 个字符）": "The name can only use letters, digits, dots, underscores and - (40 characters at most)",
  "等了太久没加好": "Timed out adding the machine",
  "没加好": "Could not add the machine",
  "{head}{why}。如果要输密码、确认主机指纹或安装 herdr-core，请在自己的终端里运行：{cmd}": "{head}{why}. If it needs a password, a host key check or herdr-core installed, run this in your own terminal: {cmd}",
  "天气服务返回的数据不对": "The weather service returned unexpected data",
  "找不到城市「{city}」": "City \"{city}\" not found",
  "IP 定位今天已试过": "IP location was already tried today",
  "IP 定位失败": "IP location failed",
  "房间 {name} 的机器离线": "The machine of room {name} is offline",
  "关闭空间失败": "Could not close the space",
  "名字只能是一行文字": "The name must be a single line",
  "名字太长了（最多 {max} 个字符）": "The name is too long ({max} characters at most)",
  "这个人已经离开了": "This person has left",
  "需要你决定。": "Needs your decision.",
  "完成了。": "Finished.",
  "未知终端 {address}": "Unknown terminal {address}",
  "没有文件": "No files",
  "一次最多 {max} 个文件": "At most {max} files at a time",
  "不是本机的文件路径：{p}": "Not a path on this computer: {p}",
  "找不到 {p}": "Cannot find {p}",
  "文件夹不能拖到另一台机器上：{name}": "A folder cannot be dropped onto another machine: {name}",
  "没传过去 {name}：{why}": "Could not copy {name}: {why}",
  "转发已停止 · {port}": "Forward stopped · {port}",
  "{machine} 上的 {port} 端口不再监听": "Port {port} on {machine} is no longer listening",
  "转发已断开 · {port}": "Forward lost · {port}",
  "未知机器 {machine}": "Unknown machine {machine}",
  "不支持通过跳板机 (via {via}) 连接的机器 {machine}": "Machines reached through a jump host (via {via}) are not supported: {machine}",
  "{machine} 不是 ssh 机器": "{machine} is not an ssh machine",
  "这个房间在本机，不需要转发": "This room is on this computer; no forwarding needed",
  "本机没有空闲端口 ({a}–{b})": "No free local port ({a}–{b})",
  "{name} 需要你": "{name} needs you",
  "{name} 完成了": "{name} finished",
};

export function t(zh, vars) {
  const text = lang() === "zh" ? zh : Object.hasOwn(EN, zh) ? EN[zh] : zh;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m)) : text;
}
