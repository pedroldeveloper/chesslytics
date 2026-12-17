const API_ROOT = 'https://api.chess.com/pub/player';
const REQUEST_HEADERS = { Accept: 'application/json' };

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('Operação cancelada.', 'AbortError'));
      }, { once: true });
    }
  });
}

export async function fetchJson(url, { signal, retries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw new DOMException('Operação cancelada.', 'AbortError');
    let response;
    try {
      response = await fetch(url, { headers: REQUEST_HEADERS, signal, cache: 'no-store' });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      lastError = new Error('Falha de conexão ao consultar a PubAPI. Verifique sua conexão e tente novamente.');
      if (attempt < retries) {
        await sleep(700 * (2 ** attempt), signal);
        continue;
      }
      throw lastError;
    }

    if (response.status === 429) {
      lastError = new Error('O Chess.com limitou temporariamente as consultas (HTTP 429). Aguarde um pouco antes de tentar novamente.');
      if (attempt < retries) {
        await sleep(1200 * (2 ** attempt), signal);
        continue;
      }
      throw lastError;
    }
    if (response.status === 404) return null;
    if (response.status === 403 || response.status === 410) {
      throw new Error('O perfil ou arquivo solicitado está inacessível pela API pública.');
    }
    if (!response.ok) throw new Error(`A PubAPI respondeu com HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new Error('A PubAPI retornou uma resposta que não é JSON válido.');
    }
  }
  throw lastError || new Error('Não foi possível consultar a PubAPI.');
}

export function validateUsername(value) {
  const username = String(value || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,25}$/.test(username)) {
    throw new Error('Digite um nick válido do Chess.com usando letras, números, hífen ou sublinhado.');
  }
  return username;
}

function getTimestamp(game) {
  const value = Number(game?.end_time || game?.start_time || 0);
  if (Number.isFinite(value) && value > 0) return value;
  const date = String(game?.pgn || '').match(/\[Date\s+"(\d{4})\.(\d{2})\.(\d{2})"\]/);
  if (date) return Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3])) / 1000;
  return 0;
}

export async function fetchPlayerGames(usernameValue, { signal, onStatus, limit = 100 } = {}) {
  const username = validateUsername(usernameValue);
  const profile = await fetchJson(`${API_ROOT}/${encodeURIComponent(username)}`, { signal });
  if (!profile) throw new Error(`O jogador "${username}" não foi encontrado ou não está acessível pela API pública do Chess.com.`);

  onStatus?.('Consultando os arquivos mensais disponíveis…');
  const archiveIndex = await fetchJson(`${API_ROOT}/${encodeURIComponent(username)}/games/archives`, { signal });
  if (!archiveIndex || !Array.isArray(archiveIndex.archives)) {
    throw new Error('Não foi possível obter o histórico público desse jogador. O perfil pode não ter partidas disponíveis.');
  }
  if (!archiveIndex.archives.length) return { profile, games: [], scannedMonths: 0, warnings: [] };

  const archives = [...archiveIndex.archives].sort((a, b) => b.localeCompare(a));
  const collected = [];
  const warnings = [];
  let scannedMonths = 0;

  for (const archiveUrl of archives) {
    if (signal?.aborted) throw new DOMException('Operação cancelada.', 'AbortError');
    const label = archiveUrl.match(/\/(\d{4})\/(\d{2})$/);
    onStatus?.(`Importando partidas de ${label ? `${label[2]}/${label[1]}` : 'um arquivo mensal'}…`);
    scannedMonths += 1;
    try {
      const archive = await fetchJson(archiveUrl, { signal });
      if (Array.isArray(archive?.games)) {
        for (const game of archive.games) {
          if (!game || typeof game.pgn !== 'string' || !game.pgn.trim()) continue;
          if (game.rules && game.rules !== 'chess') continue;
          collected.push({ ...game, timestamp: getTimestamp(game) });
        }
      }
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      warnings.push(`${label ? `${label[2]}/${label[1]}` : archiveUrl}: ${error.message}`);
    }
    if (collected.length >= limit) break;
  }

  collected.sort((a, b) => b.timestamp - a.timestamp);
  const games = collected.slice(0, limit).map((game, index) => ({
    ...game,
    id: game.uuid || game.url || `${username}-${game.timestamp}-${index}`,
    playerUsername: username,
    timestamp: game.timestamp,
    officialAccuracy: game.accuracies && typeof game.accuracies === 'object' ? game.accuracies : null
  }));

  return { profile, games, scannedMonths, warnings };
}
