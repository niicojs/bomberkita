/**
 * Test de fumée de bout en bout contre un serveur de développement lancé.
 *
 *   pnpm dev
 *   pnpm smoke                           (BASE_URL=http://localhost:5173 par défaut)
 *
 * Vérifie l'API HTTP, les Durable Objects et le protocole WebSocket :
 * création de salon, refus (couleur prise, salon plein, partie en cours…),
 * lancement d'une manche, déplacement, bombe, explosion, résultats, rejouer,
 * retour au salon, abandon et reconnexion.
 */
import { applyRoomPatch } from '../shared/sync.ts';

const BASE = (process.env.BASE_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const WS_BASE = BASE.replace(/^http/, 'ws');

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitClosed(client, timeout = 2000) {
  const deadline = Date.now() + timeout;
  while (!client.closed && Date.now() < deadline) await sleep(20);
  return client.closed;
}

class TestClient {
  constructor(label) {
    this.label = label;
    this.messages = [];
    this.waiters = [];
    this.history = [];
    this.closed = false;
    this.closeInfo = null;
    this.ws = null;
    this.room = null;
  }

  async connect(url) {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => {
        if (ws.readyState === WebSocket.CLOSED) reject(new Error('WebSocket error'));
      });
      ws.addEventListener('message', (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        this.onMessage(message);
      });
      ws.addEventListener('close', (event) => {
        this.closed = true;
        this.closeInfo = { code: event.code, reason: event.reason };
      });
    });
  }

  onMessage(message) {
    // Le serveur n'envoie que des patchs compacts après le welcome :
    // on reconstruit la vue complète comme le fait le client.
    if (message.t === 'welcome' || message.t === 'state') {
      this.room = message.room;
    } else if (message.t === 'patch') {
      if (!this.room) return;
      if (message.p) this.room = applyRoomPatch(this.room, message.p);
      message = {
        t: 'state',
        room: this.room,
        events: message.e ?? [],
        serverNow: message.n,
      };
    }
    this.history.push(
      `${message.t}${message.room ? `:${message.room.phase}` : ''}${
        message.events?.length ? `[${message.events.map((event) => event.k).join('+')}]` : ''
      }${message.code ? `:${message.code}` : ''}`,
    );
    if (this.history.length > 40) this.history.shift();
    const index = this.waiters.findIndex((waiter) => waiter.predicate(message));
    if (index >= 0) {
      const [waiter] = this.waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
      return;
    }
    this.messages.push(message);
  }

  waitFor(predicate, timeout = 8000) {
    const index = this.messages.findIndex(predicate);
    if (index >= 0) {
      const [message] = this.messages.splice(index, 1);
      return Promise.resolve(message);
    }
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters = this.waiters.filter((candidate) => candidate !== waiter);
        reject(
          new Error(
            `[${this.label}] timeout en attendant un message. Fermé=${this.closed} ${JSON.stringify(this.closeInfo)} File (${this.messages.length}) historique récent: ${this.history.join(' | ')}`,
          ),
        );
      }, timeout);
      this.waiters.push(waiter);
    });
  }

  send(message) {
    this.ws.send(JSON.stringify(message));
  }

  waitState(predicate = () => true, timeout = 8000) {
    return this.waitFor(
      (message) => message.t === 'state' && predicate(message.room, message),
      timeout,
    );
  }

  close() {
    if (this.ws && !this.closed) this.ws.close(1000);
  }
}

function socketUrl(code, params) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) query.set(key, String(value));
  }
  return `${WS_BASE}/api/rooms/${code}/ws?${query.toString()}`;
}

async function joinRoom(code, params, label) {
  const client = new TestClient(label);
  await client.connect(socketUrl(code, params));
  const first = await client.waitFor((message) => message.t === 'welcome' || message.t === 'error');
  if (first.t === 'error') return { client, error: first };
  return { client, welcome: first };
}

async function api(path, init) {
  const response = await fetch(`${BASE}${path}`, init);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

async function main() {
  console.log(`Smoke test contre ${BASE}`);

  // 1. Salon inexistant + création.
  const missing = await api('/api/rooms/ZZZZ');
  if (missing.status === 200) {
    console.log('ZZZZ existe déjà, on continue quand même.');
  } else {
    assert(missing.status === 404, `salon inexistant => 404 (reçu ${missing.status})`);
  }

  const created = await api('/api/rooms', { method: 'POST' });
  assert(created.status === 201, `création => 201 (reçu ${created.status})`);
  const code = created.body.code;
  assert(/^[A-HJ-NP-Z2-9]{4}$/.test(code), `format du code ${code}`);
  console.log(`Salon créé : ${code}`);

  const summary0 = await api(`/api/rooms/${code}`);
  assert(summary0.status === 200 && summary0.body.phase === 'lobby', 'résumé initial');

  const c1 = await api(`/api/rooms/${code}`);
  assert(c1.status === 200, 'GET résumé');

  // 2. Alice (hôte) rejoint.
  const alice = await joinRoom(code, { name: 'Alice', color: 0 }, 'Alice');
  assert(alice.welcome, `Alice welcome: ${JSON.stringify(alice.error)}`);
  const aliceId = alice.welcome.you.playerId;
  assert(alice.welcome.room.hostId === aliceId, 'Alice est hôte');
  assert(alice.welcome.room.members.length === 1, '1 membre');

  // 3. Refus : couleur prise, pseudo invalide, joueur en trop.
  const taken = await joinRoom(code, { name: 'Bob', color: 0 }, 'Bob-taken');
  assert(taken.error && taken.error.code === 'COLOR_TAKEN', 'refus couleur prise');
  assert(await waitClosed(taken.client), 'socket fermé après refus');

  const badName = await joinRoom(code, { name: 'x', color: 1 }, 'BadName');
  assert(badName.error && badName.error.code === 'BAD_NAME', 'refus pseudo invalide');

  const bob = await joinRoom(code, { name: 'Bob', color: 1 }, 'Bob');
  assert(bob.welcome, `Bob welcome: ${JSON.stringify(bob.error)}`);
  const bobId = bob.welcome.you.playerId;

  const charlie = await joinRoom(code, { name: 'Charlie', color: 2 }, 'Charlie');
  assert(charlie.welcome, 'Charlie welcome');
  const dana = await joinRoom(code, { name: 'Dana', color: 3 }, 'Dana');
  assert(dana.welcome, 'Dana welcome');
  const eveTooMany = await joinRoom(code, { name: 'Eve', color: 4 }, 'Eve-5e');
  assert(eveTooMany.error && eveTooMany.error.code === 'ROOM_FULL', 'refus salon plein');

  // 4. Charlie et Dana repartent proprement.
  charlie.client.send({ t: 'leave' });
  dana.client.send({ t: 'leave' });
  await bob.client.waitState((room) => room.members.length === 2, 5000);
  const summary2 = await api(`/api/rooms/${code}`);
  assert(summary2.body.playerCount === 2, '2 joueurs après départs');
  assert(summary2.body.takenColors.join(',') === '0,1', 'couleurs prises 0 et 1');

  // 5. Seul l'hôte lance.
  bob.client.send({ t: 'start' });
  const notHost = await bob.client.waitFor((message) => message.t === 'error');
  assert(notHost.code === 'NOT_HOST', 'Bob ne peut pas lancer');

  // 6. Lancement de la manche.
  alice.client.send({ t: 'start' });
  const started = await alice.client.waitState(
    (room) => room.phase === 'playing' && room.game !== null,
  );
  assert(
    started.events.some((event) => event.k === 'start'),
    'événement start',
  );
  const countdownEndsAt = started.room.game.countdownEndsAt;
  const gameStartedAt = started.room.game.startedAt;
  assert(countdownEndsAt > started.serverNow, 'compte à rebours en cours');
  const bobStarted = await bob.client.waitState((room) => room.phase === 'playing' && room.game);
  assert(bobStarted.room.game.players.length === 2, '2 joueurs dans la manche');

  const summaryPlaying = await api(`/api/rooms/${code}`);
  assert(summaryPlaying.body.phase === 'playing', 'résumé en partie');

  const intruder = await joinRoom(code, { name: 'Eve', color: 4 }, 'Eve-intruse');
  assert(intruder.error && intruder.error.code === 'IN_PROGRESS', 'refus pendant la partie');

  // 7. Bombe ignorée pendant le compte à rebours. Aucun état n'est diffusé
  // pendant l'attente (le compte à rebours est piloté par l'horloge client).
  alice.client.send({ t: 'bomb' });
  await sleep(Math.max(0, countdownEndsAt - started.serverNow) + 140);
  const waitingRoom = alice.client.room;
  assert(waitingRoom && waitingRoom.phase === 'playing', 'toujours en jeu après le GO');
  assert(waitingRoom.game.bombs.length === 0, 'aucune bombe avant le GO');
  console.log('GO !');

  // 8. Déplacement d'Alice vers la droite puis arrêt (la case (2,1) est toujours libre).
  alice.client.send({ t: 'input', dir: 1 });
  bob.client.send({ t: 'input', dir: 0 });
  const moved = await alice.client.waitState(
    (room) => (room.game?.players.find((p) => p.id === aliceId)?.toX ?? 1) >= 2,
  );
  const aliceBeforeStop = moved.room.game.players.find((p) => p.id === aliceId);
  assert(aliceBeforeStop.toX > 1, 'Alice se déplace');
  assert(aliceBeforeStop.fromY === 1, 'Alice reste sur sa ligne');

  alice.client.send({ t: 'input', dir: -1 });
  bob.client.send({ t: 'input', dir: -1 });
  const bobMoved = await bob.client.waitState(
    (room) => room.game?.players.find((p) => p.id === bobId)?.fromY === 10,
    3000,
  );
  assert(bobMoved, 'Bob est monté en (13,10)');

  const stopped = await alice.client.waitState((room) => {
    const player = room.game?.players.find((p) => p.id === aliceId);
    return Boolean(player && player.toX >= 2 && player.fromX === player.toX && player.fromY === 1);
  });
  const alicePlayer = stopped.room.game.players.find((p) => p.id === aliceId);
  assert(alicePlayer.fromY === 1, 'Alice est sur la ligne du haut');
  assert(stopped.room.phase === 'playing', 'la manche continue');
  const bombX = alicePlayer.toX;
  console.log(`Alice s'arrête en (${bombX}, 1)`);

  // 9. Pose d'une bombe puis explosion : Alice reste dans le rayon et meurt.
  alice.client.send({ t: 'bomb' });
  const bombState = await alice.client.waitState((room) => (room.game?.bombs.length ?? 0) === 1);
  const bomb = bombState.room.game.bombs[0];
  assert(bomb.ownerId === aliceId, 'bombe attribuée à Alice');
  assert(bomb.x === bombX && bomb.y === 1, 'bombe posée sur la case d’Alice');
  assert(
    bombState.events.some((event) => event.k === 'bomb'),
    'événement bomb',
  );

  const finished = await alice.client.waitState((room) => room.phase === 'results', 8000);
  assert(finished.room.result.winnerId === bobId, 'Bob remporte la manche');
  assert(finished.room.result.reason === 'last-standing', 'raison last-standing');
  const kinds = finished.events.map((event) => event.k);
  assert(kinds.includes('boom'), 'événement boom');
  assert(kinds.includes('death'), 'événement death');
  assert(kinds.includes('results'), 'événement results');
  const endedPlayer = finished.room.game.players.find((p) => p.id === aliceId);
  assert(endedPlayer.alive === false, 'Alice est éliminée');
  const aliceX = endedPlayer.toX;
  console.log(`Explosion : Alice éliminée en (${aliceX}, 1), Bob vainqueur`);

  const summaryResults = await api(`/api/rooms/${code}`);
  assert(summaryResults.body.phase === 'results', 'résumé en résultats');
  const bobResults = await bob.client.waitState((room) => room.phase === 'results');
  assert(bobResults.room.result.winnerId === bobId, 'Bob voit les résultats');
  console.log('  résultats reçus par Bob');

  // 10. Rejouer (hôte) ; le retour au salon est réservé à l'hôte.
  bob.client.send({ t: 'toLobby' });
  const notHost2 = await bob.client.waitFor(
    (message) => message.t === 'error' && message.code === 'NOT_HOST',
  );
  assert(notHost2, 'toLobby interdit à Bob');

  alice.client.send({ t: 'replay' });
  const replayed = await bob.client.waitState(
    (room) => room.phase === 'playing' && room.game && room.game.startedAt > gameStartedAt,
  );
  assert(replayed.room.result === null, 'résultat réinitialisé');
  assert(replayed.room.members.length === 2, 'toujours 2 joueurs');
  const replayEndsAt = replayed.room.game.countdownEndsAt;

  // Alice abandonne pendant la nouvelle manche : Bob devient hôte et gagne.
  alice.client.send({ t: 'leave' });
  const afterLeave = await bob.client.waitState(
    (room) => room.phase === 'results' && room.hostId === bobId,
  );
  assert(afterLeave.room.members.length === 1, 'Alice retirée');
  assert(afterLeave.room.result.winnerId === bobId, 'Bob dernier survivant');
  assert(
    afterLeave.events.some((event) => event.k === 'death'),
    'événement death (abandon)',
  );
  assert(replayEndsAt > 0, 'compte à rebours de la nouvelle manche');

  bob.client.send({ t: 'replay' });
  const needPlayers = await bob.client.waitFor(
    (message) => message.t === 'error' && message.code === 'NEED_PLAYERS',
  );
  assert(needPlayers.code === 'NEED_PLAYERS', 'replay impossible seul');

  bob.client.send({ t: 'toLobby' });
  const backLobby = await bob.client.waitState(
    (room) => room.phase === 'lobby' && room.hostId === bobId && room.members.length === 1,
  );
  assert(backLobby.room.game === null && backLobby.room.result === null, 'salon réinitialisé');
  assert(backLobby.room.hostId === bobId, 'Bob reste hôte');

  // 11. Un nouveau joueur peut rejoindre le salon (couleur d'Alice libérée).
  const bobLobby = bob.client.waitState((room) => room.members.length === 2).catch(() => {});
  const eve = await joinRoom(code, { name: 'Eve', color: 0 }, 'Eve');
  assert(eve.welcome, `Eve welcome: ${JSON.stringify(eve.error)}`);
  assert(eve.welcome.room.members.length === 2, 'Eve a rejoint');
  const bobSawEve = await bobLobby;
  assert(bobSawEve, 'Bob voit Eve');
  const eveId = eve.welcome.you.playerId;
  const eveToken = eve.welcome.you.token;

  // 12. Changement de couleur.
  eve.client.send({ t: 'setColor', color: 1 });
  const colorTaken = await eve.client.waitFor((message) => message.t === 'error');
  assert(colorTaken.code === 'COLOR_TAKEN', 'couleur de Bob refusée');
  eve.client.send({ t: 'setColor', color: 4 });
  const bobSeesColor = await bob.client.waitState(
    (room) => room.members.find((member) => member.id === eveId)?.color === 4,
  );
  assert(bobSeesColor, 'changement de couleur diffusé');

  // 13. Émote + ping.
  const beforePing = performance.now();
  bob.client.send({ t: 'ping', at: beforePing });
  const pong = await bob.client.waitFor((message) => message.t === 'pong');
  assert(pong.at === beforePing && typeof pong.now === 'number', 'pong');

  eve.client.send({ t: 'emote', id: 'gg' });
  const emoteState = await bob.client.waitState((_room, message) =>
    message.events.some((event) => event.k === 'emote' && event.id === 'gg' && event.pid === eveId),
  );
  assert(
    emoteState.room.members.find((member) => member.id === eveId)?.emote === 'gg',
    'émote diffusée',
  );
  // Anti-spam : la deuxième émote immédiate est ignorée.
  eve.client.send({ t: 'emote', id: 'angry' });
  await sleep(120);
  const spam = await bob.client
    .waitState((room) => room.members.find((member) => member.id === eveId)?.emote === 'angry', 400)
    .catch(() => null);
  assert(spam === null, 'émote suivante ignorée (cooldown)');

  // 14. Déconnexion propre + reconnexion dans le délai de grâce.
  eve.client.close();
  const bobSawDisconnect = await bob.client.waitState(
    (room) => room.members.find((member) => member.id === eveId)?.connected === false,
  );
  assert(bobSawDisconnect, 'Bob voit Eve déconnectée');
  const summaryGrace = await api(`/api/rooms/${code}`);
  assert(summaryGrace.body.playerCount === 2, 'siège conservé pendant la grâce');

  const eveBack = await joinRoom(
    code,
    { playerId: eveId, token: eveToken, name: 'Eve', color: 4 },
    'Eve-back',
  );
  assert(eveBack.welcome, `reconnexion d'Eve: ${JSON.stringify(eveBack.error)}`);
  assert(eveBack.welcome.you.playerId === eveId, 'même identifiant après reconnexion');
  const bobSawReconnect = await bob.client.waitState(
    (room) => room.members.find((member) => member.id === eveId)?.connected === true,
  );
  assert(bobSawReconnect, 'Bob voit Eve reconnectée');
  assert(eveBack.welcome.room.members.length === 2, 'toujours 2 membres');

  // 15. Session invalide dans un salon en lobby : retombe sur un join classique.
  eveBack.client.send({ t: 'leave' });
  await bob.client.waitState((room) => room.members.length === 1);
  const fresh = await joinRoom(
    code,
    { playerId: 'inconnu', token: 'mauvais', name: 'Eve2', color: 2 },
    'Eve2',
  );
  assert(fresh.welcome, 'join classique malgré une session inconnue');
  assert(fresh.welcome.room.members.length === 2, 'Eve2 a rejoint le salon');
  fresh.client.close();

  bob.client.close();
  await sleep(100);

  // 16. Salon inexistant en WebSocket.
  const ghost = await joinRoom('WXYZ', { name: 'Ghost', color: 5 }, 'Ghost');
  if (ghost.error) {
    assert(ghost.error.code === 'ROOM_NOT_FOUND', 'salon inexistant en WS');
  }

  console.log('✅ Smoke test réussi');
  process.exit(0);
}

main().catch((error) => {
  console.error('❌ Smoke test échoué :', error);
  process.exit(1);
});
