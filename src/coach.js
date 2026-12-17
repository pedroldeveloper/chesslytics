const GOOD_CATEGORIES = new Set(['best', 'excellent']);
const ERROR_CATEGORIES = new Set(['mistake', 'blunder']);

function tacticalSignal(san = '') {
  if (san.includes('#')) return 'O lance termina a partida com xeque-mate. É um recurso decisivo, não apenas uma melhora gradual da posição.';
  if (san.includes('+')) return 'O lance dá xeque. Isso força o adversário a responder à ameaça imediata antes de executar outro plano.';
  if (san.includes('O-O')) return 'O roque retira o rei do centro e desenvolve a torre. Esse é um benefício concreto quando a posição permite fazê-lo com segurança.';
  if (san.includes('x')) return 'O lance captura uma peça. A avaliação do motor indica que essa captura é compatível com a qualidade da posição — não é a captura isolada que prova que ela é boa.';
  if (/=[QRBN]/.test(san)) return 'O peão chegou à promoção e foi convertido em uma peça. O efeito exato depende da posição resultante avaliada pelo motor.';
  return 'Não há, nos dados resumidos deste lance, um motivo tático isolado que possa ser afirmado com segurança. A justificativa objetiva é a avaliação do Stockfish e a continuação principal exibida abaixo.';
}

function trainingFocus(category) {
  if (category === 'inaccuracy') return 'Antes de confirmar o lance, compare pelo menos duas candidatas e observe qual delas mantém mais opções para a próxima jogada.';
  if (category === 'mistake') return 'Treine a rotina de verificar primeiro os xeques, as capturas e as ameaças do adversário. Depois compare sua escolha com a alternativa do motor.';
  if (category === 'blunder') return 'Volte à posição anterior e calcule as respostas forçadas do adversário. Dê atenção especial a peças atacadas, xeques e ameaças diretas.';
  if (category === 'good') return 'O próximo passo é comparar sua escolha com a primeira linha do motor para descobrir se havia uma continuação mais precisa.';
  return 'Guarde o padrão de decisão: procure lances legais que mantenham a avaliação e confira as respostas mais fortes do adversário.';
}

export function buildCoachFeedback(move, { isPlayerMove = true } = {}) {
  if (!move) {
    return {
      actor: '', title: 'Escolha um lance',
      explanation: 'Avance pela partida para receber um comentário sobre a jogada selecionada.',
      reason: 'O comentário considera a avaliação do Stockfish, a perda estimada e a melhor continuação encontrada.',
      betterMove: 'Ainda não há um lance selecionado.', variation: [],
      focus: 'Selecione um movimento na lista ou use os controles do tabuleiro.'
    };
  }

  if (!Number.isFinite(move.lossCp)) {
    return {
      actor: isPlayerMove ? 'Seu lance' : 'Lance do adversário', title: 'Avaliação insuficiente',
      explanation: 'O motor não forneceu uma perda numérica válida para esta jogada. Não é possível classificá-la com confiança.',
      reason: 'Não será inventada uma explicação tática sem uma avaliação utilizável.',
      betterMove: move.bestSan && move.bestSan !== 'Indisponível' ? `Primeira escolha do motor: ${move.bestSan}.` : 'Alternativa não disponível.',
      variation: Array.isArray(move.bestLineSan) ? move.bestLineSan : [],
      focus: 'Tente reanalisar a partida com o motor funcionando corretamente.'
    };
  }

  const loss = Math.max(0, move.lossCp);
  const actor = isPlayerMove ? 'Seu lance' : 'Lance do adversário';
  const bestSan = move.bestSan && move.bestSan !== 'Indisponível' ? move.bestSan : null;
  const isEngineChoice = Boolean(bestSan && bestSan === move.san);
  const variation = Array.isArray(move.bestLineSan) ? move.bestLineSan.slice(0, 7) : [];
  const bestDescription = isEngineChoice
    ? `O lance coincide com a primeira escolha do Stockfish (${bestSan}).`
    : bestSan
      ? `A primeira escolha do Stockfish era ${bestSan}.`
      : 'O motor não forneceu uma primeira jogada alternativa legível.';

  let title;
  let explanation;
  if (GOOD_CATEGORIES.has(move.category)) {
    title = move.category === 'best' ? 'Decisão precisa' : 'Muito bem jogado';
    explanation = isEngineChoice
      ? `Boa execução. ${bestDescription} A perda estimada foi de ${Math.round(loss)} centipawns, dentro da faixa de alta precisão usada pelo projeto.`
      : `A posição foi mantida com uma perda estimada de ${Math.round(loss)} centipawns. Embora o motor tenha preferido outra ordem de jogadas, a diferença avaliada foi pequena nesta profundidade.`;
  } else if (move.category === 'good') {
    title = 'Boa decisão, com espaço para melhorar';
    explanation = `O lance preservou boa parte do valor da posição. A perda estimada foi de ${Math.round(loss)} centipawns. ${bestDescription} Compare as duas opções antes de concluir que havia apenas uma forma de jogar.`;
  } else if (move.category === 'inaccuracy') {
    title = 'Imprecisão: havia uma opção mais forte';
    explanation = `A avaliação caiu aproximadamente ${Math.round(loss)} centipawns na perspectiva de quem jogou. ${bestDescription} Não significa necessariamente que houve perda imediata de material; significa que a posição ficou menos favorável segundo o motor.`;
  } else if (move.category === 'mistake') {
    title = 'Erro: a posição perdeu valor';
    explanation = `O motor estimou uma perda de ${Math.round(loss)} centipawns após este lance. ${bestDescription} A alternativa indicada preservava melhor a avaliação. Isso não significa necessariamente que houve perda imediata de material: significa que a avaliação da posição piorou. Observe a linha sugerida e procure o detalhe que mudou a posição.`;
  } else {
    title = 'Erro grave: momento crítico';
    explanation = `Esta foi uma das perdas mais severas da escala do projeto: aproximadamente ${Math.round(loss)} centipawns. ${bestDescription} Isso não significa necessariamente que houve perda imediata de material; indica uma piora grande na avaliação da posição. Volte à posição anterior e examine primeiro as respostas forçadas do adversário.`;
  }

  const reason = GOOD_CATEGORIES.has(move.category)
    ? `${tacticalSignal(move.san)} ${isEngineChoice ? 'Além disso, a escolha coincide com a primeira recomendação do motor.' : 'A pequena perda de avaliação é o principal indício objetivo de que a escolha funcionou.'}`
    : `${bestDescription} ${bestSan ? `A alternativa recomendada começa com ${bestSan}. ${tacticalSignal(bestSan)}` : 'Não há uma alternativa legível para detalhar o motivo.'} A perda de avaliação mede a mudança na posição; sozinha, não identifica automaticamente qual peça ou plano causou o problema.`;

  return {
    actor,
    title,
    explanation,
    reason,
    betterMove: isEngineChoice
      ? `Você encontrou a primeira escolha do motor: ${bestSan}.`
      : bestSan
        ? `Compare com ${bestSan}, a primeira escolha do Stockfish nesta posição.`
        : 'A melhor alternativa não pôde ser convertida para notação legível.',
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
