import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCoachFeedback, buildGameCoachSummary, coachMoveLabel } from '../src/coach.js';

const baseMove = {
  index: 12,
  color: 'w',
  san: 'Nf3',
  lossCp: 4,
  category: 'best',
  bestSan: 'Nf3',
  bestLineSan: ['Nf3', 'Nc6', 'Bb5']
};

test('explica quando o lance coincide com a primeira escolha do motor', () => {
  const feedback = buildCoachFeedback(baseMove, { isPlayerMove: true });
  assert.equal(feedback.title, 'Decisão precisa');
  assert.match(feedback.explanation, /primeira escolha do Stockfish/);
  assert.match(feedback.reason, /baixa perda|primeira recomendação|primeira escolha/i);
  assert.deepEqual(feedback.variation, ['Nf3', 'Nc6', 'Bb5']);
});

test('explica erro e aponta a alternativa sem afirmar perda material', () => {
  const feedback = buildCoachFeedback({
    ...baseMove,
    san: 'a3',
    category: 'mistake',
    lossCp: 165,
    bestSan: 'Nf3'
  }, { isPlayerMove: true });
  assert.equal(feedback.title, 'Erro: a posição perdeu valor');
  assert.match(feedback.explanation, /165 centipawns/);
  assert.match(feedback.explanation, /não significa necessariamente que houve perda imediata de material/i);
  assert.match(feedback.betterMove, /Nf3/);
});

test('identifica se o lance foi do adversário', () => {
  const feedback = buildCoachFeedback(baseMove, { isPlayerMove: false });
  assert.equal(feedback.actor, 'Lance do adversário');
});

test('monta resumo somente com os lances do jogador selecionado', () => {
  const summary = buildGameCoachSummary({
    color: 'w',
    moves: [
      { ...baseMove, index: 0, color: 'w', lossCp: 5, category: 'best' },
      { ...baseMove, index: 1, color: 'b', lossCp: 250, category: 'blunder' },
      { ...baseMove, index: 2, color: 'w', lossCp: 210, category: 'blunder' },
      { ...baseMove, index: 3, color: 'w', lossCp: 40, category: 'good' }
    ]
  });
  assert.equal(summary.total, 3);
  assert.equal(summary.strongCount, 1);
  assert.equal(summary.goodCount, 1);
  assert.equal(summary.errorCount, 1);
  assert.equal(summary.weakest.index, 2);
  assert.equal(summary.strongest.index, 0);
});

test('gera notação de jogada com número e cor', () => {
  assert.equal(coachMoveLabel({ index: 8, color: 'w', san: 'Qh5+' }), '5. Qh5+');
  assert.equal(coachMoveLabel({ index: 9, color: 'b', san: 'Nc6' }), '5… Nc6');
});
