import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAccuracy, calculateMoveLoss, classifyMove, uciScoreToWhite } from '../src/accuracy.js';

test('converte pontuação UCI para a perspectiva das brancas', () => {
  assert.equal(uciScoreToWhite({ type: 'cp', value: 35 }, 'w'), 35);
  assert.equal(uciScoreToWhite({ type: 'cp', value: 35 }, 'b'), -35);
  assert.equal(uciScoreToWhite({ type: 'mate', value: 2 }, 'w'), 9980);
  assert.equal(uciScoreToWhite({ type: 'mate', value: -2 }, 'b'), 9980);
});

test('calcula a perda pela perspectiva de quem realizou o movimento', () => {
  assert.equal(calculateMoveLoss(40, 10, 'w'), 30);
  assert.equal(calculateMoveLoss(40, 10, 'b'), 0);
  assert.equal(calculateMoveLoss(-20, 80, 'b'), 100);
  assert.equal(calculateMoveLoss(10, 30, 'w'), 0);
});

test('a precisão fica entre 0 e 100 e diminui com a perda', () => {
  assert.equal(calculateAccuracy(0, 300), 100);
  assert.ok(calculateAccuracy(100, 300) < 100);
  assert.ok(calculateAccuracy(100, 300) > calculateAccuracy(300, 300));
  assert.ok(calculateAccuracy(9000, 300) < 1e-8);
});

test('categoriza perdas segundo os limites documentados', () => {
  assert.equal(classifyMove(0).key, 'best');
  assert.equal(classifyMove(25).key, 'excellent');
  assert.equal(classifyMove(60).key, 'good');
  assert.equal(classifyMove(100).key, 'inaccuracy');
  assert.equal(classifyMove(200).key, 'mistake');
  assert.equal(classifyMove(201).key, 'blunder');
});

import { fetchPlayerGames } from '../src/chess-api.js';

test('busca as 100 partidas mais recentes em ordem decrescente e serializa meses', async t => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const latestGames = Array.from({ length: 103 }, (_, index) => ({
    uuid: `uuid-${index}`,
    end_time: 2000 + index,
    rules: 'chess',
    pgn: `[Event "Teste ${index}"]\n[White "jogador"]\n[Black "rival"]\n[Result "1-0"]`,
    accuracies: { white: 91.2, black: 83.4 },
    white: { username: 'jogador', result: 'win', rating: 1200 },
    black: { username: 'rival', result: 'checkmated', rating: 1190 }
  }));
  const monthGames = Array.from({ length: 20 }, (_, index) => ({
    uuid: `older-${index}`, end_time: 1000 + index, rules: 'chess', pgn: '[Event "Antiga"]'
  }));
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (String(url).endsWith('/pub/player/jogador')) return new Response(JSON.stringify({ username: 'jogador' }), { status: 200 });
    if (String(url).endsWith('/games/archives')) return new Response(JSON.stringify({ archives: [
      'https://api.chess.com/pub/player/jogador/games/2026/11',
      'https://api.chess.com/pub/player/jogador/games/2026/12'
    ] }), { status: 200 });
    if (String(url).endsWith('/games/2026/12')) return new Response(JSON.stringify({ games: [...latestGames, { uuid: 'variant', rules: 'chess960', pgn: '[Event "variante"]' }] }), { status: 200 });
    if (String(url).endsWith('/games/2026/11')) return new Response(JSON.stringify({ games: monthGames }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await fetchPlayerGames('jogador', { limit: 100 });
  assert.equal(result.games.length, 100);
  assert.equal(result.games[0].uuid, 'uuid-102');
  assert.equal(result.games.at(-1).uuid, 'uuid-3');
  assert.equal(result.games[0].officialAccuracy.white, 91.2);
  assert.equal(calls.filter(url => /\/games\/2026\//.test(url)).length, 1);
});
