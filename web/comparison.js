// Compare observations, not arbitrary Ruby objects or general API contracts.
export const fields = {
  state: '実行状態', type: '最終値の型', value: '最終値（inspect）',
  stdout: '標準出力', stderr: '標準エラー', exception: '例外クラス', message: '例外の詳細'
};

export function verdict(pair) {
  if (pair.some(v => !v || v.value === null || v.message === null)) return '未検証';
  return Object.keys(fields).some(key => pair[0][key] !== pair[1][key]) ? '差あり' : '一致';
}
