import { fetchPlayerGames } from './src/chess-api.js';
import { calculateAccuracy, calculateMoveLoss, classifyMove, average, uciScoreToWhite } from './src/accuracy.js';
import { getAnalysis, saveAnalysis, saveProfile, getRecentAnalyses, clearLocalAnalyses, deleteAnalysis } from './src/storage.js';
import { parsePgnGame, getPlayerColor, gameOutcome, getSanForUci, getSanLineForUci } from './src/pgn.js';
import { buildCoachFeedback, buildGameCoachSummary, coachMoveLabel } from './src/coach.js';
import { StockfishClient } from './src/engine-client.js';
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';

const $ = selector => document.querySelector(selector);
const state = {
  username: '',
  profile: null,
  games: [],
  selectedId: null,
  selectedPly: 0,
  running: false,
  cancelled: false,
  controller: null,
  engine: null,
  settings: loadSettings()
};

const PIECES = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
};
const CATEGORY_CLASS = {
  best: 'cat-best', excellent: 'cat-excellent', good: 'cat-good',
  inaccuracy: 'cat-inaccuracy', mistake: 'cat-mistake', blunder: 'cat-blunder', unknown: ''
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('chessscope-settings') || '{}');
    return {
      depth: [10, 14, 18].includes(Number(saved.depth)) ? Number(saved.depth) : 14,
      scale: [250, 300, 400].includes(Number(saved.scale)) ? Number(saved.scale) : 300
    };
  } catch {
    return { depth: 14, scale: 300 };
  }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function setBusy(busy) {
  state.running = busy;
  $('#searchButton').disabled = busy;
  $('#usernameInput').disabled = busy;
  $('#settingsButton').disabled = busy;
  $('#historyButton').disabled = busy;
  $('#saveSettings').disabled = busy;
  $('#cancelButton').hidden = !busy;
  $('#searchButton').querySelector('span').textContent = busy ? 'PROCESSANDO…' : 'ANALISAR JOGADOR';
}

function setStatus(title, percent, message, stage = 'ANÁLISE') {
  $('#statusPanel').hidden = false;
  $('#statusTitle').textContent = title;
  $('#statusCount').textContent = `${Math.max(0, Math.min(100, Math.round(percent)))}%`;
  $('#progressBar').style.width = `${Math.max(0, Math.min(100, percent))}%`;
  $('#statusText').textContent = message;
  $('#stageLabel').textContent = stage;
}

function showError(message) {
  $('#errorPanel').hidden = false;
  $('#errorPanel').textContent = message;
}

function hideError() {
  $('#errorPanel').hidden = true;
  $('#errorPanel').textContent = '';
}

function profileName(profile, fallback) {
  return profile?.name || profile?.username || fallback;
}

function gamePlayerColor(game) {
  return getPlayerColor(game, state.username);
}

function validAccuracy(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : null;
}

function ownOfficialAccuracy(game) {
  const color = gamePlayerColor(game);
  const value = color === 'w' ? game.officialAccuracy?.white : game.officialAccuracy?.black;
  return validAccuracy(value);
}

function formatPercent(value) {
  return Number.isFinite(value) ? `${value.toFixed(1).replace('.', ',')}%` : '—';
}

function formatDate(timestamp) {
  if (!timestamp) return 'Data não informada';
  return new Date(timestamp * 1000).toLocaleDateString('pt-BR');
}

function formatEval(value) {
  if (!Number.isFinite(value)) return '—';
  if (value > 9000) return 'Mate para brancas';
  if (value < -9000) return 'Mate para pretas';
  const pawns = value / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2).replace('.', ',')}`;
}

function formatLoss(value) {
  return Number.isFinite(value) ? `${Math.round(value)} cp` : '—';
}

function formatTimeClass(value) {
  return ({ bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rápidas', daily: 'Diárias', classical: 'Clássicas' })[value] || value || 'Modalidade não informada';
}

function getOpponent(game) {
  const color = gamePlayerColor(game);
  return color === 'w' ? (game.black?.username || 'Adversário') : (game.white?.username || 'Adversário');
}

function getOpening(game) {
  const header = game.pgn.match(/^\[Opening\s+"([^"]+)"\]/m)?.[1];
  const eco = game.pgn.match(/^\[ECO\s+"([^"]+)"\]/m)?.[1];
  return header || (eco ? `ECO ${eco}` : 'Abertura não informada');
}

function safeGameUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'chess.com' || url.hostname.endsWith('.chess.com')) ? url.href : '#';
  } catch { return '#'; }
}

function getGameRating(game) {
  const color = gamePlayerColor(game);
  const rating = color === 'w' ? game.white?.rating : game.black?.rating;
  if (rating === null || rating === undefined || rating === '') return null;
  return Number.isFinite(Number(rating)) ? Number(rating) : null;
}

function safeProfileUrl(value, fallback) {
  try {
    const url = new URL(value || fallback);
    return url.protocol === 'https:' && (url.hostname === 'chess.com' || url.hostname.endsWith('.chess.com')) ? url.href : fallback;
  } catch { return fallback; }
}

function updatePlayerHeader() {
  const profile = state.profile || {};
  $('#playerName').textContent = profileName(profile, state.username);
  $('#playerTitle').textContent = profile.title || '';
  $('#gameCountLabel').textContent = `${state.games.length} partidas encontradas`;
  $('#analyzedCountLabel').textContent = `${state.games.filter(game => game.analysis).length} analisadas`;
  const fallbackProfile = `https://www.chess.com/member/${encodeURIComponent(state.username)}`;
  $('#profileLink').href = safeProfileUrl(profile.url, fallbackProfile);
  $('#profileLink').textContent = 'Ver perfil público ↗';
  const avatar = $('#playerAvatar');
  avatar.replaceChildren();
  if (typeof profile.avatar === 'string' && profile.avatar.startsWith('https://')) {
    const image = document.createElement('img');
    image.src = profile.avatar;
    image.alt = `Avatar de ${state.username}`;
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => { avatar.textContent = '♟'; };
    avatar.append(image);
  } else avatar.textContent = '♟';
}

function updateSearchSection() {
  $('#dashboard').hidden = false;
  $('#historySection').hidden = true;
  $('#settingsSection').hidden = true;
  $('#searchSection').classList.add('compact-hero');
  $('#searchSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function startSearch(username) {
  if (state.running) return;
  setBusy(true);
  hideError();
  $('#retryAnalysisButton').hidden = true;
  $('#dashboard').hidden = true;
  $('#historySection').hidden = true;
  $('#settingsSection').hidden = true;
  $('#statusPanel').hidden = false;
  $('#progressBar').style.width = '0%';
  state.cancelled = false;
  state.controller = new AbortController();
  state.username = username.trim();
  state.games = [];
  state.selectedId = null;
  setStatus('Buscando jogador', 2, 'Validando o perfil público…', 'PERFIL');

  try {
    const result = await fetchPlayerGames(state.username, {
      signal: state.controller.signal,
      onStatus: message => setStatus('Importando partidas', 8, message, 'IMPORTAÇÃO'),
      limit: 100
    });
    if (state.cancelled) return;
    state.profile = result.profile;
    state.games = result.games.map(game => ({ ...game, analysis: null, cacheStatus: 'pending', outcome: gameOutcome(game, state.username) }));
    for (const game of state.games) {
      if (state.cancelled) throw new DOMException('Operação cancelada.', 'AbortError');
      try {
        const cached = await getAnalysis(game.id);
        if (cached?.game?.pgn === game.pgn && cached.analysis) {
          game.analysis = cached.analysis;
          game.cacheStatus = cached.analysis.coachVersion === 1 ? 'cached' : 'cached-old';
        } else if (cached?.game?.pgn === game.pgn && cached.partial?.coachVersion === 1) {
          game.partialAnalysis = cached.partial;
          game.cacheStatus = 'partial';
        } else {
          await saveAnalysis({ id: game.id, username: state.username, game, analysis: null, partial: null, savedAt: Date.now() });
        }
      } catch (error) {
        console.warn('Não foi possível ler o cache local:', error);
      }
    }
    await saveProfile({ username: state.username, profile: state.profile, savedAt: Date.now() }).catch(() => {});
    updatePlayerHeader();
    updateSearchSection();
    renderDashboard();
    renderGames();

    if (!state.games.length) {
      setStatus('Nenhuma partida encontrada', 100, 'Sem partidas públicas de xadrez nos arquivos consultados.', 'CONCLUÍDO');
      setBusy(false);
      return;
    }

    const newGames = state.games.filter(game => !game.analysis);
    if (!newGames.length) {
      setStatus('Análises recuperadas', 100, 'As partidas já estavam salvas neste navegador.', 'CACHE LOCAL');
      setBusy(false);
      return;
    }

    await analyzeQueue(newGames, result.warnings);
  } catch (error) {
    if (error.name !== 'AbortError') showError(error.message || 'Ocorreu um erro inesperado durante a consulta.');
    setStatus('Processo interrompido', 0, error.name === 'AbortError' ? 'A busca foi cancelada.' : 'Corrija o problema e tente novamente.', 'ERRO');
  } finally {
    setBusy(false);
    state.controller = null;
    state.cancelled = false;
  }
}

function parseTurn(fen) {
  return fen.split(' ')[1] || 'w';
}

function evalForWhite(engineResult, fen) {
  return uciScoreToWhite(engineResult?.score, parseTurn(fen));
}

async function analyzeOneGame(game, gameIndex, totalGames) {
  const parsed = parsePgnGame(game.pgn);
  const color = gamePlayerColor(game);
  if (!color) throw new Error('Não foi possível identificar a cor do jogador no PGN.');
  if (!parsed.moves.length) throw new Error('O PGN não contém movimentos suficientes para uma análise.');
  const positions = parsed.positions;
  const savedPartial = game.partialAnalysis;
  const canResume = savedPartial && savedPartial.coachVersion === 1 && savedPartial.depth === state.settings.depth && savedPartial.scaleCp === state.settings.scale && savedPartial.color === color && Array.isArray(savedPartial.moves) && Array.isArray(savedPartial.positionResults) && savedPartial.positionResults.length === savedPartial.moves.length + 1 && savedPartial.moves.length <= parsed.moves.length;
  const moves = canResume ? [...savedPartial.moves] : [];
  const positionResults = canResume ? [...savedPartial.positionResults] : [];
  let before;
  if (canResume && positionResults.length) {
    before = positionResults[positionResults.length - 1];
  } else {
    before = await state.engine.analyze(positions[0], state.settings.depth);
    positionResults[0] = before;
  }

  for (let index = moves.length; index < parsed.moves.length; index += 1) {
    if (state.cancelled) throw new DOMException('Análise cancelada.', 'AbortError');
    const after = await state.engine.analyze(positions[index + 1], state.settings.depth);
    const move = parsed.moves[index];
    const evalBeforeWhite = evalForWhite(before, positions[index]);
    const evalAfterWhite = evalForWhite(after, positions[index + 1]);
    const lossCp = calculateMoveLoss(evalBeforeWhite, evalAfterWhite, move.color);
    const accuracy = calculateAccuracy(lossCp, state.settings.scale);
    const classification = classifyMove(lossCp);
    const bestSan = getSanForUci(positions[index], before.bestMove);
    moves.push({
      index, color: move.color, san: move.san, from: move.from, to: move.to, promotion: move.promotion || null,
      fenBefore: positions[index], fenAfter: positions[index + 1], evalBeforeWhite, evalAfterWhite,
      lossCp, accuracy, category: classification.key, categoryLabel: classification.label,
      bestMove: before.bestMove, bestSan, bestLineSan: getSanLineForUci(positions[index], before.pv), depth: before.depth
    });
    before = after;
    positionResults[index + 1] = after;
    if ((index + 1) % 5 === 0 || state.cancelled || index === parsed.moves.length - 1) {
      game.partialAnalysis = { coachVersion: 1, depth: state.settings.depth, scaleCp: state.settings.scale, color, moves: [...moves], positionResults: [...positionResults], headers: parsed.headers };
      await saveAnalysis({ id: game.id, username: state.username, game: { ...game, partialAnalysis: undefined, analysis: null }, analysis: null, partial: game.partialAnalysis, savedAt: Date.now() }).catch(error => console.warn('Checkpoint local não salvo:', error));
    }
    if (state.cancelled) throw new DOMException('Análise cancelada.', 'AbortError');
    const currentPosition = index + 1;
    const positionProgress = currentPosition / Math.max(1, parsed.moves.length);
    const overall = ((gameIndex + positionProgress) / totalGames) * 100;
    setStatus(
      `Analisando ${gameIndex + 1}/${totalGames} partidas`,
      overall,
      `Partida ${gameIndex + 1}/${totalGames} · posição ${currentPosition}/${parsed.moves.length} · profundidade ${state.settings.depth}`,
      'STOCKFISH WASM'
    );
  }

  const ownMoves = moves.filter(move => move.color === color);
  const allOwnAccuracies = ownMoves.map(move => move.accuracy).filter(Number.isFinite);
  const accuracy = average(allOwnAccuracies);
  const whiteAccuracy = average(moves.filter(move => move.color === 'w').map(move => move.accuracy));
  const blackAccuracy = average(moves.filter(move => move.color === 'b').map(move => move.accuracy));
  const officialRaw = color === 'w' ? game.officialAccuracy?.white : game.officialAccuracy?.black;
  const officialAccuracy = validAccuracy(officialRaw);
  const whiteOfficialAccuracy = validAccuracy(game.officialAccuracy?.white);
  const blackOfficialAccuracy = validAccuracy(game.officialAccuracy?.black);

  return {
    coachVersion: 1,
    depth: state.settings.depth,
    scaleCp: state.settings.scale,
    color,
    positions,
    headers: parsed.headers,
    moves,
    ownAccuracy: accuracy,
    whiteAccuracy,
    blackAccuracy,
    whiteOfficialAccuracy,
    blackOfficialAccuracy,
    ownMoveCount: ownMoves.length,
    analyzedAt: Date.now(),
    officialAccuracy
  };
}

async function analyzeQueue(games, warnings = []) {
  state.engine = new StockfishClient(info => {
    if (info?.type === 'status') setStatus('Carregando o motor', 0, info.message, 'MOTOR');
  });
  try {
    $('#retryAnalysisButton').hidden = true;
    setStatus('Carregando o motor', 0, 'Iniciando Stockfish local…', 'MOTOR');
    await state.engine.initialize();
    for (let index = 0; index < games.length; index += 1) {
      const game = games[index];
      if (state.cancelled) break;
      try {
        setStatus(`Preparando partida ${index + 1}/${games.length}`, (index / games.length) * 100, `Interpretando PGN de ${getOpponent(game)}…`, 'FILA');
        const analysis = await analyzeOneGame(game, index, games.length);
        game.analysis = analysis;
        game.partialAnalysis = null;
        game.cacheStatus = 'analyzed';
        await saveAnalysis({ id: game.id, username: state.username, game: { ...game, partialAnalysis: undefined }, analysis, partial: null, savedAt: Date.now() }).catch(error => console.warn('Análise concluída, mas não foi possível salvar no IndexedDB:', error));
      } catch (error) {
        if (error.name === 'AbortError') break;
        game.cacheStatus = 'error';
        game.analysisError = error.message;
      }
      updatePlayerHeader();
      renderDashboard();
      renderGames();
      if (state.selectedId === game.id) renderReview(game);
    }
    const completed = state.games.filter(game => game.analysis).length;
    if (state.cancelled) {
      setStatus('Análise cancelada', 0, `${completed} partidas salvas; o restante pode ser retomado depois.`, 'CANCELADO');
    } else {
      const failed = state.games.filter(game => game.cacheStatus === 'error').length;
      setStatus('Análise finalizada', 100, `${completed} de ${state.games.length} partidas analisadas${failed ? ` · ${failed} com falha` : ''}. Resultados parciais foram salvos localmente.`, 'CONCLUÍDO');
    }
    if (warnings.length) showError(`Alguns arquivos mensais não puderam ser importados: ${warnings.slice(0, 3).join(' · ')}`);
  } catch (error) {
    if (error.name !== 'AbortError') showError(error.message);
    $('#retryAnalysisButton').hidden = false;
    setStatus('Motor indisponível', 0, 'Execute run-local.bat para reparar o Stockfish e tente novamente.', 'ERRO');
  } finally {
    state.engine?.terminate();
    state.engine = null;
  }
}

function renderDashboard() {
  const games = state.games;
  const analyzed = games.filter(game => game.analysis);
  const results = games.reduce((acc, game) => {
    acc[game.outcome] = (acc[game.outcome] || 0) + 1;
    return acc;
  }, {});
  const ownMoves = analyzed.flatMap(game => game.analysis.moves.filter(move => move.color === game.analysis.color));
  const officialValues = games.map(ownOfficialAccuracy).filter(Number.isFinite);
  const calculated = average(ownMoves.map(move => move.accuracy));
  const official = average(officialValues);
  $('#avgCalculated').textContent = formatPercent(calculated);
  $('#calculatedFoot').textContent = `${analyzed.length} partidas · ${ownMoves.length} jogadas próprias avaliadas`;
  $('#avgOfficial').textContent = formatPercent(official);
  $('#officialFoot').textContent = officialValues.length ? `${officialValues.length} partidas com precisão oficial disponível` : 'Não disponibilizada pelo Chess.com nas partidas encontradas';
  $('#winsValue').textContent = String(results.win || 0);
  $('#recordFoot').textContent = `${results.draw || 0} empates · ${results.loss || 0} derrotas`;
  $('#analyzedValue').textContent = String(analyzed.length);
  $('#foundFoot').textContent = `${games.length} encontradas · ${games.filter(game => game.cacheStatus === 'error').length} com falha`;
  $('#analyzedCountLabel').textContent = `${analyzed.length} analisadas`;

  const counts = { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  ownMoves.forEach(move => { if (counts[move.category] !== undefined) counts[move.category] += 1; });
  const totalMoves = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const categories = [
    ['best', 'Melhor jogada'], ['excellent', 'Excelente'], ['good', 'Boa'],
    ['inaccuracy', 'Imprecisão'], ['mistake', 'Erro'], ['blunder', 'Erro grave']
  ];
  $('#moveDistribution').innerHTML = categories.map(([key, label]) => {
    const count = counts[key];
    const width = totalMoves ? (count / totalMoves) * 100 : 0;
    return `<div class="dist-item"><span class="dist-label">${label}</span><div class="dist-track"><div class="dist-fill ${CATEGORY_CLASS[key]}" style="width:${width}%"></div></div><span class="dist-count">${count}</span></div>`;
  }).join('') || '<p class="empty-note">Sem movimentos analisados.</p>';

  const colorData = ['w', 'b'].map(color => {
    const subset = games.filter(game => gamePlayerColor(game) === color);
    const wins = subset.filter(game => game.outcome === 'win').length;
    const draws = subset.filter(game => game.outcome === 'draw').length;
    const losses = subset.filter(game => game.outcome === 'loss').length;
    const accuracies = subset.filter(game => game.analysis).map(game => game.analysis.ownAccuracy).filter(Number.isFinite);
    return { color, subset, wins, draws, losses, acc: average(accuracies) };
  });
  $('#colorStats').innerHTML = colorData.map(item => {
    const resultCount = item.wins + item.draws + item.losses;
    const resultTotal = resultCount || 1;
    const colorName = item.color === 'w' ? 'Brancas' : 'Pretas';
    return `<section class="color-stat">
      <div class="color-stat-heading"><strong>${colorName}</strong><span>${item.subset.length} partidas</span></div>
      <div class="color-stat-results">
        <div><strong>${item.wins}</strong><span>Vitórias</span></div>
        <div><strong>${item.draws}</strong><span>Empates</span></div>
        <div><strong>${item.losses}</strong><span>Derrotas</span></div>
      </div>
      <div class="color-stat-bar" role="img" aria-label="${item.wins} vitórias, ${item.draws} empates e ${item.losses} derrotas">
        <i class="color-win" style="width:${item.wins / resultTotal * 100}%"></i>
        <i class="color-draw" style="width:${item.draws / resultTotal * 100}%"></i>
        <i class="color-loss" style="width:${item.losses / resultTotal * 100}%"></i>
      </div>
      <div class="color-stat-accuracy"><span>Precisão própria</span><strong>${formatPercent(item.acc)}</strong></div>
    </section>`;
  }).join('');

  const openings = new Map();
  analyzed.forEach(game => {
    const opening = getOpening(game);
    const item = openings.get(opening) || { count: 0, wins: 0, draws: 0, losses: 0, accuracies: [] };
    item.count += 1;
    if (game.outcome === 'win') item.wins += 1;
    if (game.outcome === 'draw') item.draws += 1;
    if (game.outcome === 'loss') item.losses += 1;
    if (Number.isFinite(game.analysis.ownAccuracy)) item.accuracies.push(game.analysis.ownAccuracy);
    openings.set(opening, item);
  });
  const openingRows = [...openings.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 6);
  $('#openingStats').innerHTML = openingRows.length ? openingRows.map(([name, item]) => `<div class="opening-row opening-row-detail"><span>${escapeHtml(name)}<small>${item.wins} V · ${item.draws} E · ${item.losses} D · ${formatPercent(average(item.accuracies))}</small></span><strong>${item.count}</strong></div>`).join('') : '<p class="empty-note">Aguardando partidas analisadas.</p>';

  const modes = new Map();
  analyzed.forEach(game => {
    const mode = formatTimeClass(game.time_class);
    const item = modes.get(mode) || { count: 0, wins: 0, draws: 0, losses: 0, accuracies: [] };
    item.count += 1;
    if (game.outcome === 'win') item.wins += 1;
    if (game.outcome === 'draw') item.draws += 1;
    if (game.outcome === 'loss') item.losses += 1;
    if (Number.isFinite(game.analysis.ownAccuracy)) item.accuracies.push(game.analysis.ownAccuracy);
    modes.set(mode, item);
  });
  const modeRows = [...modes.entries()].sort((a, b) => b[1].count - a[1].count);
  $('#modeStats').innerHTML = modeRows.length ? modeRows.map(([name, item]) => `<div class="opening-row opening-row-detail"><span>${escapeHtml(name)}<small>${item.wins} V · ${item.draws} E · ${item.losses} D · ${formatPercent(average(item.accuracies))}</small></span><strong>${item.count}</strong></div>`).join('') : '<p class="empty-note">Dados de modalidade insuficientes.</p>';

  const diagnostics = [];
  if (analyzed.length) {
    const white = colorData[0];
    const black = colorData[1];
    const validColors = colorData.filter(item => Number.isFinite(item.acc));
    if (validColors.length === 2) {
      const gap = Math.abs(white.acc - black.acc);
      diagnostics.push({ title: 'Diferença entre as cores', body: `${white.acc.toFixed(1)}% com brancas e ${black.acc.toFixed(1)}% com pretas, em ${white.subset.filter(g => g.analysis).length} e ${black.subset.filter(g => g.analysis).length} partidas analisadas.` });
    }
    const serious = ownMoves.filter(move => move.category === 'blunder').length;
    const errors = ownMoves.filter(move => move.category === 'mistake' || move.category === 'blunder').length;
    diagnostics.push({ title: 'Erros de maior impacto', body: `${errors} erros ou erros graves em ${ownMoves.length} jogadas próprias avaliadas; ${serious} classificados como erro grave.` });
    const openingsWithGames = [...openings.entries()].sort((a, b) => b[1].count - a[1].count);
    if (openingsWithGames.length) diagnostics.push({ title: 'Abertura mais frequente', body: `${openingsWithGames[0][0]} aparece em ${openingsWithGames[0][1].count} partidas analisadas; ${openingsWithGames[0][1].wins} vitórias, ${openingsWithGames[0][1].draws} empates e ${openingsWithGames[0][1].losses} derrotas.` });
    const openingMoves = ownMoves.filter(move => move.index < 20);
    const endgameMoves = ownMoves.filter(move => {
      const placement = String(move.fenBefore || '').split(' ')[0];
      const remainingPieces = (placement.match(/[prnbq]/gi) || []).length;
      return remainingPieces <= 8;
    });
    if (openingMoves.length >= 8) diagnostics.push({ title: 'Primeiras 10 jogadas por lado', body: `Precisão calculada de ${formatPercent(average(openingMoves.map(move => move.accuracy)))} em ${openingMoves.length} jogadas nessa fase inicial.` });
    if (endgameMoves.length >= 8) diagnostics.push({ title: 'Finais', body: `Precisão calculada de ${formatPercent(average(endgameMoves.map(move => move.accuracy)))} em ${endgameMoves.length} jogadas classificadas como finais (até 8 peças sem contar os reis).` });
    const defensiveMoves = ownMoves.filter(move => {
      const beforeForMover = move.color === 'w' ? move.evalBeforeWhite : -move.evalBeforeWhite;
      return Number.isFinite(beforeForMover) && beforeForMover < -100;
    });
    if (defensiveMoves.length >= 8) diagnostics.push({ title: 'Posições desfavoráveis', body: `${defensiveMoves.filter(move => ['mistake', 'blunder'].includes(move.category)).length} erros ou erros graves em ${defensiveMoves.length} jogadas feitas quando a avaliação favorecia o adversário.` });
    const lostAdvantage = ownMoves.filter(move => {
      const beforeForMover = move.color === 'w' ? move.evalBeforeWhite : -move.evalBeforeWhite;
      const afterForMover = move.color === 'w' ? move.evalAfterWhite : -move.evalAfterWhite;
      return Number.isFinite(beforeForMover) && Number.isFinite(afterForMover) && beforeForMover >= 150 && afterForMover < 50;
    });
    if (lostAdvantage.length) diagnostics.push({ title: 'Vantagens reduzidas', body: `${lostAdvantage.length} jogadas começaram com vantagem estimada de pelo menos +1,50 e terminaram abaixo de +0,50 na avaliação do lado que moveu.` });
  } else {
    diagnostics.push({ title: 'Diagnóstico ainda indisponível', body: 'Os padrões serão calculados depois que o motor concluir partidas suficientes.' });
  }
  $('#diagnostics').innerHTML = diagnostics.map(item => `<div class="diagnostic"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.body)}</p></div>`).join('');

  drawTrend(analyzed);
  $('#gamesSummary').textContent = `${games.length} importadas · ${analyzed.length} analisadas`;
}

function drawTrend(analyzed) {
  const canvas = $('#trendChart');
  const empty = $('#trendEmpty');
  const points = [...analyzed].filter(game => Number.isFinite(game.analysis.ownAccuracy)).sort((a, b) => a.timestamp - b.timestamp);
  if (points.length < 2) {
    canvas.hidden = true;
    empty.hidden = false;
    return;
  }
  canvas.hidden = false;
  empty.hidden = true;
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(320, Math.floor(rect.width * ratio));
  canvas.height = Math.floor(190 * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const width = canvas.width / ratio;
  const height = canvas.height / ratio;
  const left = 28, right = 10, top = 12, bottom = 24;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  ctx.clearRect(0, 0, width, height);
  ctx.font = '9px monospace';
  ctx.fillStyle = '#75899d';
  [0, 50, 100].forEach(value => {
    const y = top + plotH * (1 - value / 100);
    ctx.strokeStyle = '#263746';
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(width - right, y); ctx.stroke();
    ctx.fillText(`${value}`, 4, y + 3);
  });
  const coords = points.map((game, index) => ({
    x: left + (points.length === 1 ? 0 : (index / (points.length - 1)) * plotW),
    y: top + plotH * (1 - game.analysis.ownAccuracy / 100)
  }));
  ctx.strokeStyle = '#79c5bc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  coords.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.stroke();
  coords.forEach(point => { ctx.fillStyle = '#9adbd2'; ctx.beginPath(); ctx.arc(point.x, point.y, 2.4, 0, Math.PI * 2); ctx.fill(); });
  ctx.fillStyle = '#75899d';
  ctx.fillText('Mais antigas', left, height - 5);
  const label = 'Mais recentes';
  ctx.fillText(label, width - right - ctx.measureText(label).width, height - 5);
}

function renderGames() {
  const filter = $('#gameFilter').value;
  let games = state.games;
  if (filter === 'analyzed') games = games.filter(game => game.analysis);
  if (filter === 'pending') games = games.filter(game => !game.analysis && game.cacheStatus !== 'error');
  if (filter === 'wins') games = games.filter(game => game.outcome === 'win');
  if (filter === 'losses') games = games.filter(game => game.outcome === 'loss');
  if (!games.length) {
    $('#gamesList').innerHTML = '<div class="empty-note">Nenhuma partida corresponde ao filtro.</div>';
    return;
  }
  $('#gamesList').innerHTML = games.map(game => {
    const outcome = game.outcome;
    const label = outcome === 'win' ? 'V' : outcome === 'loss' ? 'D' : outcome === 'draw' ? 'E' : '—';
    const resultClass = outcome === 'win' ? 'win' : outcome === 'loss' ? 'loss' : '';
    const ownAcc = game.analysis?.ownAccuracy;
    const status = game.analysis ? formatPercent(ownAcc) : game.cacheStatus === 'error' ? 'Falha' : game.partialAnalysis ? 'Retomar' : 'Pendente';
    return `<button class="game-row ${state.selectedId === game.id ? 'selected' : ''}" data-game-id="${escapeHtml(game.id)}" type="button"><span class="game-result ${resultClass}">${label}</span><span class="game-main"><span class="game-opponent">${escapeHtml(getOpponent(game))}</span><span class="game-meta">${formatDate(game.timestamp)} · ${escapeHtml(formatTimeClass(game.time_class))} · ${escapeHtml(getOpening(game))}</span></span><span class="game-score"><strong>${status}</strong>${getGameRating(game) ?? '—'}</span></button>`;
  }).join('');
}

function renderBoard(fen, lastMove, playerColor = 'w') {
  const chess = new Chess(fen);
  const board = chess.board();
  const files = 'abcdefgh';
  const html = [];
  const isFlipped = playerColor === 'b';
  for (let displayRow = 0; displayRow < 8; displayRow += 1) {
    const rowIndex = isFlipped ? 7 - displayRow : displayRow;
    for (let displayCol = 0; displayCol < 8; displayCol += 1) {
      const colIndex = isFlipped ? 7 - displayCol : displayCol;
      const piece = board[rowIndex][colIndex];
      const square = `${files[colIndex]}${8 - rowIndex}`;
      const isLight = (rowIndex + colIndex) % 2 === 1;
      const isLast = lastMove && (square === lastMove.from || square === lastMove.to);
      const coordinate = displayCol === 0 ? `<span class="coord">${8 - rowIndex}</span>` : '';
      const pieceGlyph = piece ? `<span class="piece ${piece.color === 'w' ? 'piece-white' : 'piece-black'}">${PIECES[piece.color][piece.type]}</span>` : '';
      const fileLabel = displayRow === 7 ? `<span class="coord file-coord">${files[colIndex]}</span>` : '';
      html.push(`<div class="square ${isLight ? 'light' : 'dark'} ${isLast ? (square === lastMove.to ? 'last-to' : 'last-from') : ''}">${pieceGlyph}${coordinate}${fileLabel}</div>`);
    }
  }
  $('#reviewBoard').innerHTML = html.join('');
}

function renderCoachOverview(analysis) {
  const summary = buildGameCoachSummary(analysis);
  if (!summary) return '<div class="coach-overview"><p>Sem lances avaliados para resumir.</p></div>';
  const strongest = coachMoveLabel(summary.strongest);
  const weakest = coachMoveLabel(summary.weakest);
  return `
    <section class="coach-overview">
      <img class="coach-banner" src="assets/coach-banner.png" alt="Treinador ChessLytics ao lado de um tabuleiro de xadrez">
      <div class="coach-overview-heading"><div><div class="coach-heading-brand"><img class="coach-avatar" src="assets/coach-avatar.png" alt="Treinador ChessLytics, um macaco de óculos roxos"><span class="coach-kicker">RELATÓRIO DO TREINADOR</span></div><h4>O que esta partida mostra</h4></div><span class="coach-source">Baseado no Stockfish</span></div>
      <div class="coach-overview-stats">
        <div><strong>${summary.strongCount}</strong><span>lances de alta precisão</span></div>
        <div><strong>${summary.goodCount}</strong><span>lances bons</span></div>
        <div><strong>${summary.errorCount}</strong><span>erros ou erros graves</span></div>
      </div>
      <div class="coach-overview-highlights">
        <div class="coach-highlight coach-highlight-positive"><span>SEU LANCE MAIS PRECISO</span><strong>${escapeHtml(strongest)}</strong><small>${Math.round(summary.strongest.lossCp)} cp de perda estimada</small></div>
        <div class="coach-highlight coach-highlight-warning"><span>LANCE QUE MAIS MERECE REVISÃO</span><strong>${escapeHtml(weakest)}</strong><small>${Math.round(summary.weakest.lossCp)} cp de perda estimada</small></div>
      </div>
      <p class="coach-disclaimer">Resumo dos lances analisados, com avaliações e variantes do Stockfish.</p>
    </section>`;
}

function renderCoachCard(move, analysis) {
  const feedback = buildCoachFeedback(move, { isPlayerMove: move?.color === analysis.color });
  const variation = feedback.variation.length
    ? feedback.variation.map((san, index) => `<span class="coach-ply">${index + 1}. ${escapeHtml(san)}</span>`).join('')
    : `<span class="coach-no-line">${analysis.coachVersion === 1 ? 'O motor não retornou uma variante legível.' : 'Análise antiga sem variante. Use “Gerar linha do treinador” para atualizar.'}</span>`;
  return `
    <section class="coach-card ${move && ['mistake', 'blunder', 'inaccuracy'].includes(move.category) ? 'coach-card-warning' : 'coach-card-positive'}">
      <div class="coach-card-heading"><div class="coach-heading-brand"><img class="coach-avatar" src="assets/coach-avatar.png" alt="Treinador ChessLytics, um macaco de óculos roxos"><span class="coach-kicker">COMENTÁRIO DO TREINADOR</span></div><span class="coach-actor">${escapeHtml(feedback.actor || 'ORIENTAÇÃO')}</span></div>
      <h4>${escapeHtml(feedback.title)}</h4>
      <p class="coach-explanation">${escapeHtml(feedback.explanation)}</p>
      <div class="coach-reason"><span>POR QUE</span><p>${escapeHtml(feedback.reason)}</p></div>
      <div class="coach-better"><span>MELHOR LANCE</span><strong>${escapeHtml(feedback.betterMove)}</strong></div>
      <div class="coach-variation"><span>VARIANTE DO STOCKFISH</span><div>${variation}</div></div>
      <div class="coach-focus"><span>FOCO DE TREINO</span><p>${escapeHtml(feedback.focus)}</p></div>
      <p class="coach-disclaimer">Comentário baseado no Stockfish. A variante é uma sugestão, não a única opção legal.</p>
    </section>`;
}

function renderReview(game) {
  if (!game?.analysis) {
    $('#reviewPanel').innerHTML = `<div class="review-empty"><div class="empty-board">♞</div><h3>Partida ainda não analisada</h3><p>${escapeHtml(game?.analysisError || 'A análise será realizada pela fila de processamento. Partidas concluídas ficam salvas no navegador.')}</p></div>`;
    return;
  }
  const analysis = game.analysis;
  const ply = Math.max(0, Math.min(state.selectedPly, analysis.moves.length));
  state.selectedPly = ply;
  const selectedMove = ply ? analysis.moves[ply - 1] : null;
  const fen = analysis.positions[ply] || analysis.positions[0];
  const best = selectedMove ? selectedMove.bestSan : analysis.moves[0]?.bestSan;
  const evalValue = selectedMove ? selectedMove.evalAfterWhite : analysis.moves[0]?.evalBeforeWhite;
  const ownOfficial = ownOfficialAccuracy(game);
  const opponentColor = analysis.color === 'w' ? 'b' : 'w';
  const playerSideName = analysis.color === 'w' ? 'Brancas' : 'Pretas';
  const opponentSideName = opponentColor === 'w' ? 'Brancas' : 'Pretas';
  const playerKing = analysis.color === 'w' ? '♔' : '♚';
  const opponentKing = opponentColor === 'w' ? '♔' : '♚';
  const opponentAccuracy = opponentColor === 'w' ? analysis.whiteAccuracy : analysis.blackAccuracy;
  const opponentOfficial = opponentColor === 'w' ? analysis.whiteOfficialAccuracy : analysis.blackOfficialAccuracy;
  const needsCoachRefresh = analysis.coachVersion !== 1 || analysis.moves.some(move => !Array.isArray(move.bestLineSan) || !move.bestLineSan.length);
  const reanalyzeLabel = needsCoachRefresh ? 'Gerar linha do treinador' : 'Reanalisar';
  const moveButtons = analysis.moves.map(move => {
    const moveNumber = Math.floor(move.index / 2) + 1;
    const movePrefix = move.color === 'w' ? `${moveNumber}.` : `${moveNumber}…`;
    return `<button class="move-item ${CATEGORY_CLASS[move.category] || ''} ${move.index + 1 === ply ? 'active' : ''}" type="button" data-ply="${move.index + 1}"><span class="move-no">${movePrefix}</span><span class="move-san">${escapeHtml(move.san)}</span><span class="move-eval">${escapeHtml(move.categoryLabel)}</span></button>`;
  }).join('');
  $('#reviewPanel').innerHTML = `
    <div class="review-header"><div><div class="eyebrow">REVISÃO INDIVIDUAL</div><h3>${escapeHtml(getOpponent(game))} · ${formatDate(game.timestamp)}</h3><p>${escapeHtml(formatTimeClass(game.time_class))} · ${analysis.moves.length} movimentos · profundidade ${analysis.depth}</p></div><div class="review-actions"><button class="text-button" type="button" data-reanalyze>${reanalyzeLabel}</button><a href="${escapeHtml(safeGameUrl(game.url))}" target="_blank" rel="noopener">Abrir partida ↗</a></div></div>
    ${renderCoachOverview(analysis)}
    <div class="review-side-legend" aria-label="Você joga de ${playerSideName.toLowerCase()} e seu adversário joga de ${opponentSideName.toLowerCase()}">
      <span class="side-indicator"><span class="side-piece ${analysis.color === 'w' ? 'side-piece-light' : 'side-piece-dark'}">${playerKing}</span><span><small>VOCÊ</small><strong>${playerSideName}</strong></span></span>
      <span class="side-indicator"><span class="side-piece ${opponentColor === 'w' ? 'side-piece-light' : 'side-piece-dark'}">${opponentKing}</span><span><small>ADVERSÁRIO</small><strong>${opponentSideName}</strong></span></span>
      <span class="side-board-note"><span aria-hidden="true">↻</span> Tabuleiro virado para o seu lado</span>
    </div>
    <div class="review-main"><div class="board-wrap"><div id="reviewBoard" class="board"></div><div class="board-controls"><button type="button" data-nav="first" title="Início">|‹</button><button type="button" data-nav="prev" title="Anterior">‹</button><button type="button" data-nav="next" title="Próximo">›</button><button type="button" data-nav="last" title="Fim">›|</button></div></div>
      <div class="move-pane"><div class="move-summary"><span class="label">${selectedMove ? `JOGADA ${ply}/${analysis.moves.length}` : 'POSIÇÃO INICIAL'}</span><strong>${selectedMove ? `${selectedMove.san} · ${selectedMove.categoryLabel}` : 'Início da partida'}</strong><p>${selectedMove ? `Lance de ${selectedMove.color === analysis.color ? 'você' : 'seu adversário'}.` : 'Avance para um lance para receber a análise do treinador.'}</p><p class="best-line">Melhor alternativa: <strong>${escapeHtml(best || '—')}</strong></p></div><div class="move-quality-legend" aria-label="Escala da qualidade dos lances"><span>Melhores</span><i aria-hidden="true"></i><span>Piores</span></div><div class="move-list">${moveButtons || '<p class="empty-note">Sem movimentos válidos.</p>'}</div></div>
    </div>
    ${renderCoachCard(selectedMove, analysis)}
    <div class="analysis-details"><div class="detail-box"><span>AVALIAÇÃO DA POSIÇÃO</span><strong>${formatEval(evalValue)}</strong></div><div class="detail-box"><span>PERDA ESTIMADA</span><strong>${formatLoss(selectedMove?.lossCp)}</strong></div><div class="detail-box"><span>SUA PRECISÃO CALCULADA</span><strong>${formatPercent(analysis.ownAccuracy)}</strong></div><div class="detail-box"><span>PRECISÃO DO ADVERSÁRIO</span><strong>${formatPercent(opponentAccuracy)}</strong></div><div class="detail-box"><span>SUA PRECISÃO OFICIAL</span><strong>${ownOfficial === null ? 'Não disponível' : formatPercent(ownOfficial)}</strong></div><div class="detail-box"><span>PRECISÃO OFICIAL DO ADVERSÁRIO</span><strong>${opponentOfficial === null ? 'Não disponível' : formatPercent(opponentOfficial)}</strong></div></div>
    <p class="review-note">Stockfish local · profundidade ${analysis.depth}. Precisão: média exponencial das perdas do jogador.</p>`;
  renderBoard(fen, selectedMove, analysis.color);
}

async function showHistory() {
  $('#historySection').hidden = false;
  $('#settingsSection').hidden = true;
  $('#historySection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const items = await getRecentAnalyses(30);
    $('#historyList').innerHTML = items.length ? items.map(item => `<button class="history-item" type="button" data-history-id="${escapeHtml(item.id)}"><strong>${escapeHtml(item.username || item.game?.playerUsername || 'Jogador')}</strong><span>${escapeHtml(item.game?.white?.username || '?')} × ${escapeHtml(item.game?.black?.username || '?')} · ${formatDate(item.game?.timestamp)} · salvo ${new Date(item.savedAt).toLocaleString('pt-BR')}</span></button>`).join('') : '<p class="empty-note">Nenhuma análise foi salva neste navegador.</p>';
  } catch {
    $('#historyList').innerHTML = '<p class="empty-note">Não foi possível ler o armazenamento local.</p>';
  }
}

function showSettings() {
  if (state.running) return;
  $('#settingsSection').hidden = false;
  $('#historySection').hidden = true;
  $('#depthSelect').value = String(state.settings.depth);
  $('#accuracyScale').value = String(state.settings.scale);
  $('#settingsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#searchForm').addEventListener('submit', event => {
  event.preventDefault();
  startSearch($('#usernameInput').value);
});

$('#cancelButton').addEventListener('click', () => {
  state.cancelled = true;
  state.controller?.abort();
  state.engine?.stop();
});

$('#retryAnalysisButton').addEventListener('click', async () => {
  if (state.running) return;
  const pendingGames = state.games.filter(game => !game.analysis);
  if (!pendingGames.length) return;
  state.cancelled = false;
  hideError();
  $('#retryAnalysisButton').hidden = true;
  setBusy(true);
  try {
    await analyzeQueue(pendingGames);
  } finally {
    setBusy(false);
    state.cancelled = false;
  }
});

$('#gameFilter').addEventListener('change', renderGames);
$('#gamesList').addEventListener('click', event => {
  const button = event.target.closest('[data-game-id]');
  if (!button) return;
  const game = state.games.find(item => item.id === button.dataset.gameId);
  if (!game) return;
  state.selectedId = game.id;
  state.selectedPly = 0;
  renderGames();
  renderReview(game);
});

$('#reviewPanel').addEventListener('click', async event => {
  const reanalyzeButton = event.target.closest('[data-reanalyze]');
  if (reanalyzeButton) {
    const game = state.games.find(item => item.id === state.selectedId);
    if (!game || state.running) return;
    state.cancelled = false;
    setBusy(true);
    game.analysis = null;
    game.partialAnalysis = null;
    game.cacheStatus = 'pending';
    await deleteAnalysis(game.id).catch(() => {});
    renderDashboard();
    renderGames();
    try {
      await analyzeQueue([game]);
    } finally {
      setBusy(false);
      state.cancelled = false;
      renderReview(game);
    }
    return;
  }
  const moveButton = event.target.closest('[data-ply]');
  if (moveButton) {
    state.selectedPly = Number(moveButton.dataset.ply);
  } else {
    const nav = event.target.closest('[data-nav]')?.dataset.nav;
    if (!nav) return;
    const game = state.games.find(item => item.id === state.selectedId);
    if (!game?.analysis) return;
    if (nav === 'first') state.selectedPly = 0;
    if (nav === 'prev') state.selectedPly = Math.max(0, state.selectedPly - 1);
    if (nav === 'next') state.selectedPly = Math.min(game.analysis.moves.length, state.selectedPly + 1);
    if (nav === 'last') state.selectedPly = game.analysis.moves.length;
  }
  const game = state.games.find(item => item.id === state.selectedId);
  renderReview(game);
});

$('#historyButton').addEventListener('click', showHistory);
$('#historyList').addEventListener('click', async event => {
  const button = event.target.closest('[data-history-id]');
  if (!button) return;
  try {
    const item = await getAnalysis(button.dataset.historyId);
    if (!item?.analysis || !item.game) return;
    state.username = item.username || item.game.playerUsername || 'jogador';
    state.profile = { username: state.username, url: `https://www.chess.com/member/${encodeURIComponent(state.username)}` };
    state.games = [{ ...item.game, analysis: item.analysis, cacheStatus: 'cached', outcome: gameOutcome(item.game, state.username) }];
    state.selectedId = item.id;
    state.selectedPly = 0;
    updatePlayerHeader();
    updateSearchSection();
    renderDashboard();
    renderGames();
    renderReview(state.games[0]);
    $('#historySection').hidden = true;
  } catch {
    showError('Não foi possível abrir essa análise salva.');
  }
});
$('#closeHistory').addEventListener('click', () => { $('#historySection').hidden = true; });
$('#settingsButton').addEventListener('click', showSettings);
$('#closeSettings').addEventListener('click', () => { $('#settingsSection').hidden = true; });
$('#saveSettings').addEventListener('click', () => {
  state.settings = { depth: Number($('#depthSelect').value), scale: Number($('#accuracyScale').value) };
  localStorage.setItem('chessscope-settings', JSON.stringify(state.settings));
  $('#settingsSection').hidden = true;
  setStatus('Configurações salvas', 100, 'Novas opções aplicadas às próximas análises.', 'CONFIGURAÇÕES');
});
$('#clearLocalData').addEventListener('click', async () => {
  if (!confirm('Apagar todas as análises e o histórico armazenados neste navegador?')) return;
  await clearLocalAnalyses();
  localStorage.removeItem('chessscope-settings');
  state.settings = { depth: 14, scale: 300 };
  $('#depthSelect').value = '14';
  $('#accuracyScale').value = '300';
  $('#historyList').innerHTML = '<p class="empty-note">O armazenamento local foi limpo.</p>';
});

window.addEventListener('resize', () => {
  const analyzed = state.games.filter(game => game.analysis);
  if (analyzed.length) drawTrend(analyzed);
});

$('#depthSelect').value = String(state.settings.depth);
$('#accuracyScale').value = String(state.settings.scale);
