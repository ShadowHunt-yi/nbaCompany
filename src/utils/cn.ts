export type ClassValue = string | false | null | undefined;

/**
 * 轻量级条件 className 组合工具，避免组件中散落冗长且易冲突的内联模板字符串。
 */
export function cn(...inputs: readonly ClassValue[]): string {
  let out = '';
  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i];
    if (!item) continue;
    if (out.length > 0) out += ' ';
    out += item;
  }
  return out;
}
