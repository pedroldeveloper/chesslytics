const ENGINE_FILE = '../vendor/stockfish/stockfish-19-lite-single.js';
const DEFAULT_INITIALIZATION_TIMEOUT_MS = 60000;
const DEFAULT_ANALYSIS_TIMEOUT_MS = 300000;

export class StockfishClient {
  constructor(onInfo = () => {}, options = {}) {
    this.onInfo = onInfo;
    this.initializationTimeoutMs = options.initializationTimeoutMs || DEFAULT_INITIALIZATION_TIMEOUT_MS;
    this.analysisTimeoutMs = options.analysisTimeoutMs || DEFAULT_ANALYSIS_TIMEOUT_MS;
    this.worker = null;
    this.ready = false;
    this.initializing = null;
    this.activeSearch = null;
  }

  initialize() {
    if (this.ready) return Promise.resolve();
    if (this.initializing) return this.initializing;

    this.initializing = this.initializeLocalEngine().catch(error => {
      this.terminate();
      throw error;
    });

    return this.initializing;
  }

  initializeLocalEngine() {
    return new Promise((resolve, reject) => {
      let settled = false;
      let uciStarted = false;
      let lastStatus = 'criando o Web Worker local';
      let timeout;
      const engineUrl = new URL(ENGINE_FILE, import.meta.url);
      let worker;

      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve();
      };

      const restartTimeout = () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          finish(new Error(`O Stockfish local não respondeu ao protocolo UCI em ${this.initializationTimeoutMs / 1000}s. Última etapa: ${lastStatus}. Verifique se os arquivos stockfish-19-lite-single.js e stockfish-19-lite-single.wasm existem em vendor/stockfish.`));
        }, this.initializationTimeoutMs);
      };

      try {
        worker = new Worker(engineUrl, { name: 'chesslytics-stockfish' });
        this.worker = worker;
      } catch (error) {
        finish(new Error(`Não foi possível criar o Web Worker do Stockfish local: ${error?.message || String(error)}. Execute run-local.bat para preparar os arquivos do motor.`));
        return;
      }

      restartTimeout();

      const failWorker = error => {
        if (!settled) finish(error);
        const active = this.activeSearch;
        this.activeSearch = null;
        if (active) {
          clearTimeout(active.timeoutId);
          active.reject(error);
        }
        this.worker?.terminate();
        this.worker = null;
        this.ready = false;
        this.initializing = null;
      };

      worker.onerror = event => {
        const details = [event?.message, event?.filename, event?.lineno ? `linha ${event.lineno}` : ''].filter(Boolean).join(' · ');
        failWorker(new Error(`Falha de comunicação com o Stockfish local${details ? `: ${details}` : ''}. Confirme que os arquivos JavaScript e WASM correspondem e tente carregar o motor novamente.`));
      };

      worker.onmessageerror = () => failWorker(new Error('O navegador não conseguiu interpretar uma mensagem enviada pelo Stockfish local. Carregue o motor novamente.'));

      worker.onmessage = event => {
        const lines = String(event.data ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        for (const line of lines) {
          if (line === 'uciok' && !uciStarted) {
            uciStarted = true;
            lastStatus = 'uciok recebido; aguardando readyok';
            this.onInfo({ type: 'status', message: 'Stockfish local respondeu uciok; configurando o motor.' });
            worker.postMessage('setoption name Hash value 64');
            worker.postMessage('isready');
            restartTimeout();
            continue;
          }

          if (line === 'readyok' && uciStarted) {
            finish();
            this.ready = true;
            this.onInfo({ type: 'status', message: 'Stockfish 19 WASM local inicializado e pronto para analisar.' });
            continue;
          }

          if (this.activeSearch) {
            if (line.startsWith('info ')) {
              const parsed = this.parseInfo(line);
              if (parsed) {
                if (parsed.depth >= this.activeSearch.depth) {
                  this.activeSearch.score = parsed.score;
                  this.activeSearch.depth = parsed.depth;
                  this.activeSearch.pv = parsed.pv;
                }
                this.onInfo(parsed);
              }
            }

            if (line.startsWith('bestmove ')) {
              const active = this.activeSearch;
              this.activeSearch = null;
              clearTimeout(active.timeoutId);
              active.resolve({ score: active.score, bestMove: line.split(/\s+/)[1] || null, depth: active.depth || 0, pv: active.pv || [] });
            }
          }
        }
      };

      lastStatus = 'enviando comando uci ao Stockfish local';
      this.onInfo({ type: 'status', message: 'Carregando Stockfish WASM local e aguardando resposta UCI…' });
      worker.postMessage('uci');
    });
  }

  parseInfo(line) {
    const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
    const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
    if (!scoreMatch) return null;
    const pv = line.match(/\bpv\s+(.+)$/)?.[1]?.trim().split(/\s+/) || [];
    return { depth, score: { type: scoreMatch[1], value: Number(scoreMatch[2]) }, pv, line };
  }

  async analyze(fen, depth) {
    await this.initialize();
    return new Promise((resolve, reject) => {
      if (this.activeSearch) {
        reject(new Error('O motor já está executando outra posição.'));
        return;
      }
      const active = { resolve, reject, score: null, depth: 0, pv: [], timeoutId: null };
      this.activeSearch = active;
      active.timeoutId = setTimeout(() => {
        if (this.activeSearch !== active) return;
        this.activeSearch = null;
        this.worker?.terminate();
        this.worker = null;
        this.ready = false;
        this.initializing = null;
        reject(new Error(`O Stockfish não retornou um lance em ${this.analysisTimeoutMs / 1000}s. A análise foi interrompida; carregue o motor novamente para tentar outra vez.`));
      }, this.analysisTimeoutMs);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go depth ${depth}`);
    });
  }

  stop() {
    if (this.activeSearch && this.worker) this.worker.postMessage('stop');
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.initializing = null;
    if (this.activeSearch) {
      this.activeSearch.reject(new Error('Análise interrompida.'));
      this.activeSearch = null;
    }
  }
}
