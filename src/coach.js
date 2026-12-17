const GOOD_CATEGORIES = new Set(['best', 'excellent']);
const ERROR_CATEGORIES = new Set(['mistake', 'blunder']);

function tacticalSignal(san = '') {
  if (san.includes('#')) return 'O lance dá xeque-mate e encerra a partida.';
  if (san.includes('+')) return 'O xeque exige uma resposta imediata.';
  if (san.includes('O-O')) return 'O roque protege o rei e ativa a torre.';
  if (san.includes('x')) return 'A captura é compatível com a avaliação da posição.';
  if (/=[QRBN]/.test(san)) return 'O peão promove; o efeito depende da posição resultante.';
  return 'Não há motivo tático confirmado. Consulte a avaliação e a variante do Stockfish.';
}

function trainingFocus(category) {
  if (category === 'inaccuracy') return 'Compare duas candidatas e escolha a que mantém mais opções.';
  if (category === 'mistake') return 'Confira xeques, capturas e ameaças do adversário antes de jogar.';
  if (category === 'blunder') return 'Reveja as respostas forçadas do adversário na posição anterior.';
  if (category === 'good') return 'Compare seu lance com a primeira linha do motor.';
  return 'Busque lances que mantenham a avaliação e suas opções.';
}

export function buildCoachFeedback(move, { isPlayerMove = true } = {}) {
  if (!move) {
    return {
      actor: '', title: 'Escolha um lance',
      explanation: 'Selecione um lance para ver a análise.',
      reason: 'A análise usa a avaliação e a variante do Stockfish.',
      betterMove: 'Nenhum lance selecionado.', variation: [],
      focus: 'Escolha um lance na lista ou no tabuleiro.'
    };
  }

  if (!Number.isFinite(move.lossCp)) {
    return {
      actor: isPlayerMove ? 'Seu lance' : 'Lance do adversário', title: 'Avaliação insuficiente',
      explanation: 'Sem avaliação numérica, não é possível classificar este lance.',
      reason: 'Sem avaliação confiável, não há diagnóstico tático.',
      betterMove: move.bestSan && move.bestSan !== 'Indisponível' ? `Primeira escolha: ${move.bestSan}.` : 'Alternativa indisponível.',
      variation: Array.isArray(move.bestLineSan) ? move.bestLineSan : [],
      focus: 'Reanalise a partida com o motor.'
    };
  }

  const loss = Math.max(0, move.lossCp);
  const actor = isPlayerMove ? 'Seu lance' : 'Lance do adversário';
  const bestSan = move.bestSan && move.bestSan !== 'Indisponível' ? move.bestSan : null;
  const isEngineChoice = Boolean(bestSan && bestSan === move.san);
  const variation = Array.isArray(move.bestLineSan) ? move.bestLineSan.slice(0, 7) : [];
  const bestDescription = isEngineChoice
    ? `Primeira escolha do Stockfish: ${bestSan}.`
    : bestSan
      ? `O motor preferiu ${bestSan}.`
      : 'O motor não retornou uma alternativa legível.';

  let title;
  let explanation;
  if (GOOD_CATEGORIES.has(move.category)) {
    title = move.category === 'best' ? 'Decisão precisa' : 'Muito bem jogado';
    explanation = isEngineChoice
      ? `Boa execução: primeira escolha do motor, com perda estimada de ${Math.round(loss)} centipawns.`
      : `Boa execução: perda estimada de ${Math.round(loss)} centipawns, apesar da preferência do motor por outra jogada.`;
  } else if (move.category === 'good') {
    title = 'Boa decisão, com espaço para melhorar';
    explanation = `Perda estimada de ${Math.round(loss)} centipawns. Compare com ${bestSan || 'a variante do motor'}.`;
  } else if (move.category === 'inaccuracy') {
    title = 'Imprecisão: havia uma opção mais forte';
    explanation = `A avaliação caiu ${Math.round(loss)} centipawns. A posição piorou, mas isso não indica perda imediata de material.`;
  } else if (move.category === 'mistake') {
    title = 'Erro: a posição perdeu valor';
    explanation = `Perda estimada de ${Math.round(loss)} centipawns. Compare com ${bestSan || 'a variante do motor'}; a queda na avaliação não significa perda imediata de material.`;
  } else {
    title = 'Erro grave: momento crítico';
    explanation = `Perda estimada de ${Math.round(loss)} centipawns. Reveja as respostas forçadas do adversário na posição anterior.`;
  }

  const reason = GOOD_CATEGORIES.has(move.category)
    ? `${tacticalSignal(move.san)} ${isEngineChoice ? 'Foi também a primeira escolha do motor.' : 'A perda estimada foi pequena.'}`
    : `${bestDescription} ${bestSan ? tacticalSignal(bestSan) : 'Sem alternativa legível.'} A perda mede a posição, não aponta sozinha a causa.`;

  return {
    actor,
    title,
    explanation,
    reason,
    betterMove: isEngineChoice
      ? `Primeira escolha do motor: ${bestSan}.`
      : bestSan
        ? `Compare com ${bestSan}.`
        : 'Alternativa ilegível pelo motor.',
    variation,
    focus: trainingFocus(move.category)
  };
}

export function buildGameCoachSummary(analysis) {
  const ownMoves = (analysis?.moves || []).filter(move => move.color === analysis.color && Number.isFinite(move.lossCp));
  if (!ownMoves.length) return null;
  const strongest = [...ownMoves].sort((a, b) => a.lossCp - b.lossCp)[0];
  const weakest = [...ownMoves].sort((a, b) => b.lossCp - a.lossCp)[0];
  const strongCount = ownMoves.filter(move => GOOD_CATEGORIES.has(move.category)).length;
  const goodCount = ownMoves.filter(move => move.category === 'good').length;
  const errorCount = ownMoves.filter(move => ERROR_CATEGORIES.has(move.category)).length;
  return {
    total: ownMoves.length,
    strongCount,
    goodCount,
    errorCount,
    strongest,
    weakest
  };
}

export function coachMoveLabel(move) {
  if (!move) return '—';
  const moveNumber = Math.floor(move.index / 2) + 1;
  return `${moveNumber}${move.color === 'b' ? '…' : '.'} ${move.san}`;
}
