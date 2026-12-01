import type { ExpressionId, RobotDisplayId, SignageId } from "./protocol";

export const EXPRESSIONS: readonly { id: ExpressionId; label: string; face: string }[] = [
  { id: "neutral", label: "通常", face: "😐" }, { id: "happy", label: "嬉しい", face: "😊" },
  { id: "fun", label: "楽しい", face: "😄" }, { id: "laugh", label: "笑う", face: "😆" },
  { id: "surprised", label: "驚き", face: "😮" }, { id: "curious", label: "好奇心", face: "🤨" },
  { id: "thinking", label: "考え中", face: "🤔" }, { id: "wink", label: "ウインク", face: "😉" },
  { id: "worried", label: "悲しい", face: "😟" }, { id: "angry", label: "怒り", face: "😠" },
  { id: "sleepy", label: "眠い", face: "😴" }, { id: "love", label: "大好き", face: "😍" },
  { id: "shocked", label: "ショック", face: "😱" }, { id: "giveup", label: "ギブアップ", face: "😵" },
  { id: "shy", label: "照れる", face: "😳" }, { id: "composed", label: "余裕", face: "😌" },
];

export const SIGNAGE_DISPLAYS: readonly { id: SignageId; label: string; badge: string }[] = [
  { id: "evacuation", label: "火災・避難誘導", badge: "🚨" },
  { id: "store", label: "店舗サイネージ", badge: "🏪" },
  { id: "vip", label: "VIPお出迎え", badge: "👑" },
  { id: "delivery", label: "商品到着", badge: "📦" },
  { id: "charging", label: "充電共有中", badge: "⚡" },
  { id: "cleaning_active", label: "清掃中", badge: "🧹" },
  { id: "cleaning", label: "清掃完了", badge: "✨" },
  { id: "standby", label: "待機中", badge: "🌙" },
  { id: "env_sensing", label: "環境データ測定中", badge: "🌡️" },
  { id: "security", label: "立哨警備中", badge: "🛡️" },
];

export function isSignageId(id: string): id is SignageId {
  return SIGNAGE_DISPLAYS.some((item) => item.id === id);
}

export function isRobotDisplayId(id: unknown): id is RobotDisplayId {
  return typeof id === "string" && (
    EXPRESSIONS.some((item) => item.id === id) ||
    SIGNAGE_DISPLAYS.some((item) => item.id === id)
  );
}

export function robotDisplayInfo(id: RobotDisplayId): { label: string; icon: string; kind: "expression" | "signage" } | undefined {
  const expr = EXPRESSIONS.find((item) => item.id === id);
  if (expr) return { label: expr.label, icon: expr.face, kind: "expression" };
  const signage = SIGNAGE_DISPLAYS.find((item) => item.id === id);
  if (signage) return { label: signage.label, icon: signage.badge, kind: "signage" };
  return undefined;
}
