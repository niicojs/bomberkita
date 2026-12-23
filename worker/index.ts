import { exports } from 'cloudflare:workers';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  type CreateRoomResponse,
} from '../shared/protocol.ts';
import { apiError, jsonResponse } from './http.ts';

export { GameRoom } from './room.ts';

function generateRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const value of bytes) {
    code += ROOM_CODE_ALPHABET[value % ROOM_CODE_ALPHABET.length] ?? 'A';
  }
  return code;
}

async function createRoom(): Promise<Response> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateRoomCode();
    const rooms = exports.GameRoom;
    const stub = rooms.get(rooms.idFromName(code));
    const response = await stub.fetch('https://kita-boom.internal/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (response.status === 201) {
      return jsonResponse({ code } satisfies CreateRoomResponse, 201);
    }
    if (response.status === 409) continue;

    let message = 'Impossible de créer le salon pour le moment.';
    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload.message === 'string') message = payload.message;
    } catch {
      // On garde le message par défaut.
    }
    return apiError('SERVER_ERROR', message, 500);
  }
  return apiError('SERVER_ERROR', 'Aucun code de salon disponible. Réessaie dans un instant.', 503);
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/rooms') {
      if (request.method !== 'POST') return apiError('BAD_REQUEST', 'Méthode non autorisée.', 405);
      return createRoom();
    }

    const match = /^\/api\/rooms\/([A-Za-z0-9]+)(\/ws)?$/.exec(url.pathname);
    if (!match) return apiError('NOT_FOUND', 'Route inconnue.', 404);

    const code = (match[1] ?? '').toUpperCase();
    const isSocket = Boolean(match[2]);
    if (!isValidRoomCode(code)) {
      return apiError('ROOM_NOT_FOUND', "Ce salon n'existe pas ou a expiré.", 404);
    }

    const rooms = exports.GameRoom;
    const stub = rooms.get(rooms.idFromName(code));

    if (isSocket) {
      if (request.method !== 'GET') {
        return apiError('BAD_REQUEST', 'Méthode non autorisée.', 405);
      }
      const upgrade = request.headers.get('Upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return apiError('BAD_REQUEST', 'Connexion WebSocket attendue.', 426);
      }
      // On transmet la requête telle quelle pour préserver l'en-tête Upgrade.
      return stub.fetch(request);
    }

    if (request.method !== 'GET') return apiError('BAD_REQUEST', 'Méthode non autorisée.', 405);
    return stub.fetch('https://kita-boom.internal/summary');
  },
} satisfies ExportedHandler;
