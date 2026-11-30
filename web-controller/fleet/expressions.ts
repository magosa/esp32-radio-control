import type { ExpressionId } from "./protocol";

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
