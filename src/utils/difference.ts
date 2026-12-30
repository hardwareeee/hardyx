export function checkDifference(oldString: string, newString: string) {
  const differences: { oldChar: string; newChar: string; index: number }[] = [];
  const len = Math.max(oldString.length, newString.length);
  for (let i = 0; i < len; i++) {
    if (oldString[i] !== newString[i]) {
      differences.push({ oldChar: oldString[i] ?? "", newChar: newString[i] ?? "", index: i });
    }
  }
  return { oldString, newString, differences };
}
