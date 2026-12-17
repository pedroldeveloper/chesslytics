import test from 'node:test';
import assert from 'node:assert/strict';
import { StockfishClient } from '../src/engine-client.js';

function installFakeWorker(t, options = {}) {
  const originalWorker = globalThis.Worker;
  const workers = [];

  class FakeWorker {
    constructor(url, workerOptions) {
      this.url = new URL(url);
      this.options = workerOptions;
      this.commands = [];
      this.terminated = false;
      workers.push(this);
    }

    postMessage(command) {
      this.commands.push(command);
      if (command === 'uci' && !options.fail) {
        queueMicrotask(() => this.onmessage?.({ data: 'id name Stockfish 19\nuciok\n' }));
      }
      if (command === 'isready' && !options.fail) {
        queueMicrotask(() => this.onmessage?.({ data: 'readyok' }));
      }
      if (command.startsWith('go depth') && options.workerErrorOnSearch) {
        queueMicrotask(() => this.onerror?.({ message: 'worker interrompido' }));
      }
      if (command.startsWith('go depth') && options.hangSearch) return;
      if (command.startsWith('go depth') && !options.fail) {
        queueMicrotask(() => this.onmessage?.({ data: 'info depth 8 score cp 25' }));
        queueMicrotask(() => this.onmessage?.({ data: 'bestmove e2e4' }));
      }
    }

    terminate() {
      this.terminated = true;
    }
  }

  globalThis.Worker = FakeWorker;
  t.after(() => { globalThis.Worker = originalWorker; });
  return workers;
}

test('cria o worker diretamente a partir do arquivo Stockfish local, sem worker intermediário', async t => {
  const workers = installFakeWorker(t);
  const client = new StockfishClient(() => {}, { initializationTimeoutMs: 100 });
  await client.initialize();

  assert.equal(workers.length, 1);
  assert.match(workers[0].url.pathname, /\/vendor\/stockfish\/stockfish-19-lite-single\.js$/);
  assert.equal(workers[0].options.name, 'chesslytics-stockfish');
  assert.ok(workers[0].commands.includes('uci'));
  assert.ok(workers[0].commands.includes('setoption name Hash value 64'));
  assert.ok(workers[0].commands.includes('isready'));

  client.terminate();
});

test('aceita uciok agrupado com outras linhas e aguarda readyok antes de ficar pronto', async t => {
  const workers = installFakeWorker(t);
  const client = new StockfishClient(() => {}, { initializationTimeoutMs: 100 });
  await client.initialize();
  assert.equal(client.ready, true);
  assert.equal(workers[0].terminated, false);
  client.terminate();
});

test('analisa uma posição e devolve avaliação, profundidade e melhor movimento', async t => {
  installFakeWorker(t);
  const client = new StockfishClient(() => {}, { initializationTimeoutMs: 100 });
  const result = await client.analyze('startpos', 8);
  assert.deepEqual(result, {
    score: { type: 'cp', value: 25 },
    bestMove: 'e2e4',
    depth: 8,
    pv: []
  });
  client.terminate();
});

test('informa quando o worker local não responde ao protocolo UCI', async t => {
  installFakeWorker(t, { fail: true });
  const client = new StockfishClient(() => {}, { initializationTimeoutMs: 15 });
  await assert.rejects(client.initialize(), /não respondeu ao protocolo UCI/);
});

test('interrompe e informa quando uma análise não retorna bestmove', async t => {
  const workers = installFakeWorker(t, { hangSearch: true });
  const client = new StockfishClient(() => {}, { initializationTimeoutMs: 100, analysisTimeoutMs: 15 });
  await assert.rejects(client.analyze('startpos', 18), /não retornou um lance em 0\.015s/);
  assert.equal(client.ready, false);
  assert.equal(workers[0].terminated, true);
});

test('rejeita a análise e encerra o worker quando ele falha durante a busca', async t => {
  const workers = installFakeWorker(t, { workerErrorOnSearch: true });
  const client = new StockfishClient(() => {}, { initializationTimeoutMs: 100, analysisTimeoutMs: 100 });
  await assert.rejects(client.analyze('startpos', 14), /Falha de comunicação com o Stockfish local: worker interrompido/);
  assert.equal(client.ready, false);
  assert.equal(workers[0].terminated, true);
});

test('converte mensagens UCI de avaliação', () => {
  const client = new StockfishClient();
  assert.deepEqual(client.parseInfo('info depth 16 score cp -34 nodes 1000'), {
    depth: 16,
    score: { type: 'cp', value: -34 },
    pv: [],
    line: 'info depth 16 score cp -34 nodes 1000'
  });
  assert.deepEqual(client.parseInfo('info depth 20 score mate 3'), {
    depth: 20,
    score: { type: 'mate', value: 3 },
    pv: [],
    line: 'info depth 20 score mate 3'
  });
  assert.equal(client.parseInfo('info depth 10 nodes 500'), null);
});


test('preserva a variante principal do protocolo UCI', () => {
  const client = new StockfishClient();
  assert.deepEqual(client.parseInfo('info depth 18 score cp 42 nodes 5000 pv e2e4 e7e5 g1f3 b8c6'), {
    depth: 18,
    score: { type: 'cp', value: 42 },
    pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
    line: 'info depth 18 score cp 42 nodes 5000 pv e2e4 e7e5 g1f3 b8c6'
  });
});
