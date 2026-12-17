import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';

export function parsePgnGame(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn, { strict: false });
  const headers = chess.getHeaders();
  const moves = chess.history({ verbose: true });
  const initialFen = headers.FEN || undefined;
  const replay = initialFen ? new Chess(initialFen) : new Chess();
  const positions = [replay.fen()];
  for (const move of moves) {
    replay.move({ from: move.from, to: move.to, promotion: move.promotion });
    positions.push(replay.fen());
  }
  return { headers, moves, positions };
}

export function getSanLineForUci(fen, pv = []) {
  const chess = new Chess(fen);
  const sanMoves = [];
  for (const uci of Array.isArray(pv) ? pv : []) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(String(uci))) break;
    try {
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4].toLowerCase() : undefined
      });
      if (!move) break;
      sanMoves.push(move.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

export function getSanForUci(fen, uci) {
  if (!uci || uci === '(none)' || uci === '0000') return 'Indisponível';
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4].toLowerCase() : undefined
    });
    return move?.san || 'Indisponível';
  } catch {
    return 'Indisponível';
  }
}

export function getPlayerColor(game, username) {
  if (game.white?.username?.toLowerCase() === username.toLowerCase()) return 'w';
  if (game.black?.username?.toLowerCase() === username.toLowerCase()) return 'b';
  const headers = extractHeaders(game.pgn);
  if (headers.White?.toLowerCase() === username.toLowerCase()) return 'w';
  if (headers.Black?.toLowerCase() === username.toLowerCase()) return 'b';
  return null;
}

export function extractHeaders(pgn) {
  const headers = {};
  const regex = /^\[([^\s]+)\s+"((?:\\.|[^"])*)"\]\s*$/gm;
  let match;
  while ((match = regex.exec(pgn))) headers[match[1]] = match[2].replace(/\\"/g, '"');
  return headers;
}

export function gameOutcome(game, username) {
  const isWhite = game.white?.username?.toLowerCase() === username.toLowerCase();
  const resultMatch = String(game.pgn || '').match(/^\[Result\s+"([^"]+)"\]/m);
  const result = resultMatch?.[1];
  if (result === '1/2-1/2') return 'draw';
  if (result === '1-0') return isWhite ? 'win' : 'loss';
  if (result === '0-1') return isWhite ? 'loss' : 'win';
  const own = isWhite ? game.white?.result : game.black?.result;
  if (own === 'win') return 'win';
  if (['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(own)) return 'draw';
  if (own) return 'loss';
  return 'unknown';
}
