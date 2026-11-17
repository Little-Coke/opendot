export const ROUTINE_INTRO =
  "定时任务、用量和能力库都在这台机器上。审批卡片还没接入，不能在这里批准或拒绝。浏览器支持时可以把 OpenDot 安装到设备；离线时会显示「无法连接服务端」，并可以重试。";

export const ROUTINE_LINKS = [
  {
    href: "/schedules",
    label: "定时任务",
    detail: "一句话、cron、固定间隔或单次。有副作用时到点改成待批准。",
  },
  {
    href: "/usage",
    label: "用量",
    detail: "查看对话里已经记下的 Token，并导出 CSV。",
  },
  {
    href: "/capabilities",
    label: "能力库",
    detail: "只登记 MCP 和技能。MCP 第一次启用需要同意。",
  },
] as const;
