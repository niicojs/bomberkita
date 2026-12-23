import type { ApiErrorResponse, CreateRoomResponse, RoomSummary } from '../../shared/protocol.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function readError(response: Response, fallback: string): Promise<ApiError> {
  try {
    const payload = (await response.json()) as Partial<ApiErrorResponse>;
    const message = typeof payload.message === 'string' ? payload.message : fallback;
    const code = typeof payload.error === 'string' ? payload.error : 'SERVER_ERROR';
    return new ApiError(message, response.status, code);
  } catch {
    return new ApiError(fallback, response.status, 'SERVER_ERROR');
  }
}

async function request(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiError(
      'Connexion impossible. Vérifie ton réseau puis réessaie.',
      0,
      'NETWORK_ERROR',
    );
  }
}

export async function createRoom(): Promise<string> {
  const response = await request('/api/rooms', { method: 'POST' });
  if (!response.ok) {
    throw await readError(response, 'Impossible de créer le salon pour le moment.');
  }
  const payload = (await response.json()) as CreateRoomResponse;
  if (typeof payload.code !== 'string') {
    throw new ApiError('Réponse inattendue du serveur.', 500, 'SERVER_ERROR');
  }
  return payload.code;
}

/** Renvoie le résumé d'un salon, ou null s'il n'existe pas (404). */
export async function getRoomSummary(code: string): Promise<RoomSummary | null> {
  const response = await request(`/api/rooms/${encodeURIComponent(code)}`);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw await readError(response, 'Impossible de charger le salon.');
  }
  return (await response.json()) as RoomSummary;
}
