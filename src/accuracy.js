export const MOVE_THRESHOLDS = Object.freeze([
  { max: 10, key: 'best', label: 'Melhor jogada' },
  { max: 25, key: 'excellent', label: 'Excelente' },
  { max: 60, key: 'good', label: 'Boa' },
  { max: 100, key: 'inaccuracy', label: 'Imprecisão' },
  { max: 200, key: 'mistake', label: 'Erro' },
  { max: Infinity, key: 'blunder', label: 'Erro grave' }
]);

export function uciScoreToWhite(score, sideToMove) {
  if (!score || !Number.isFinite(score.value)) return null;
  let value;
  if (score.type === 'mate') {
    const mateEquivalent = 10000 - Math.min(Math.abs(score.value), 999) * 10;
    value = Math.sign(score.value || 1) * mateEquivalent;
  } else {
    value = score.value;
  }
  return sideToMove === 'b' ? -value : value;
}

export function calculateMoveLoss(evalBeforeWhite, evalAfterWhite, moveColor) {
  if (!Number.isFinite(evalBeforeWhite) || !Number.isFinite(evalAfterWhite)) return null;
  const before = moveColor === 'w' ? evalBeforeWhite : -evalBeforeWhite;
  const after = moveColor === 'w' ? evalAfterWhite : -evalAfterWhite;
  return Math.max(0, Math.min(3000, before - after));
}

export function calculateAccuracy(lossCp, scaleCp = 300) {
  if (!Number.isFinite(lossCp) || !Number.isFinite(scaleCp) || scaleCp <= 0) return null;
  const loss = Math.max(0, lossCp);
  return Math.max(0, Math.min(100, 100 * Math.exp(-loss / scaleCp)));
}

export function classifyMove(lossCp) {
  if (!Number.isFinite(lossCp)) return { key: 'unknown', label: 'Sem avaliação' };
  return MOVE_THRESHOLDS.find(item => lossCp <= item.max) || MOVE_THRESHOLDS[MOVE_THRESHOLDS.length - 1];
}

export function average(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}
