// Vertaalt een verzoek naar een spelregel. Zonder opslag of netwerk, dus de proefversie in de browser gebruikt dit ook.
import {
  actAtPlace, admin, answerPass, claimCard, crackLocker, GameError, join, leave, meView, openLocker, recover, scan, setPresent, subscribePush, touch, writeInBook,
  type CardKind, type Ctx, type PlaceMove, type Player, type WorldState,
} from "./game/engine";
import { answerQuest, dropQuest } from "./game/lines";
import type { AdminView, CardView, PlayerResponse } from "./game/views";
import { validSub } from "./push";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type Body = Record<string, unknown>;
export const str = (b: Body, k: string): string => {
  const v = b[k];
  if (typeof v !== "string" || v.length > 500) throw new HttpError(400, "Ongeldige invoer.");
  return v;
};
const num = (b: Body, k: string): number => {
  const v = b[k];
  if (typeof v !== "number") throw new HttpError(400, "Ongeldige invoer.");
  return v;
};
function placeMove(b: Body): PlaceMove {
  const what = str(b, "what");
  switch (what) {
    case "use": return { what, offer: str(b, "offer") };
    case "wipe": case "collect": return { what };
    case "peek": return { what, place: str(b, "place") };
    case "bet": {
      const color = str(b, "color");
      if (color === "rood" || color === "zwart") return { what, color };
    }
  }
  throw new HttpError(400, "Onbekende actie.");
}

type Reply = Omit<PlayerResponse, "pushKey" | "texts">;

export function adminAction(action: string, b: Body, w: WorldState, ctx: Ctx): AdminView {
  switch (action) {
    case "state": break;
    case "createSet": admin.createSet(w, ctx); break;
    case "addCards": {
      const kind = str(b, "kind");
      if (!["pass", "secret"].includes(kind)) throw new HttpError(400, "Onbekend soort kaartje.");
      admin.addCards(w, kind as CardKind, num(b, "count"), ctx);
      break;
    }
    case "addPlaces": admin.addPlaces(w, ctx); break;
    case "savePlace": {
      if (!b.place || typeof b.place !== "object") throw new HttpError(400, "Ongeldige invoer.");
      admin.savePlace(w, b.place as Record<string, unknown>, ctx);
      break;
    }
    case "deleteCard": admin.deleteCard(w, str(b, "code"), ctx); break;
    case "setWritten": admin.setWritten(w, str(b, "code"), b.written === true); break;
    case "setSecret": admin.setSecret(w, str(b, "code"), str(b, "place"), str(b, "content"), str(b, "story"), str(b, "item")); break;
    case "setTexts": {
      if (!b.texts || typeof b.texts !== "object") throw new HttpError(400, "Ongeldige invoer.");
      admin.setTexts(w, b.texts as Record<string, unknown>);
      break;
    }
    case "addProp": admin.addProp(w, str(b, "name"), b.spot === null ? null : str(b, "spot"), ctx); break;
    case "setProp": admin.setProp(w, str(b, "code"), str(b, "name"), str(b, "story")); break;
    case "newGame": admin.newGame(w, ctx); break;
    case "setEvery": admin.setEvery(w, num(b, "minutes"), ctx); break;
    case "addPing": {
      const kind = str(b, "kind");
      if (kind !== "text" && kind !== "hint") throw new HttpError(400, "Onbekend soort bericht.");
      const repeat = b.minutes === null ? null : { minutes: num(b, "minutes"), left: num(b, "times") };
      admin.addPing(w, { kind, text: str(b, "text"), at: b.at === null ? null : num(b, "at"), repeat }, ctx);
      break;
    }
    case "saveLine": {
      admin.saveLine(w, b.line);
      const { id } = b.line as { id: string };
      if (Array.isArray(b.starts)) admin.setStarts(w, id, b.starts.map(String));
      if (Array.isArray(b.stories)) admin.addToStories(w, id, b.stories.map(String));
      break;
    }
    case "deleteLine": admin.deleteLine(w, str(b, "id")); break;
    case "importLines": admin.importLines(w, b.file, ctx.now); break;
    case "saveItem": admin.saveItem(w, b); break;
    case "deleteItem": admin.deleteItem(w, str(b, "id")); break;
    case "saveStarts": admin.saveStarts(w, str(b, "from"), b.offers); break;
    case "saveTeam": admin.saveTeam(w, b); break;
    case "deleteTeam": admin.deleteTeam(w, str(b, "id")); break;
    case "setTeam": admin.setTeam(w, str(b, "player"), b.team === null ? null : str(b, "team")); break;
    case "saveEvent": admin.saveEvent(w, b, ctx.now); break;
    case "deleteEvent": admin.deleteEvent(w, str(b, "id")); break;
    case "setEvent": admin.setEvent(w, str(b, "id"), b.on === true, typeof b.player === "string" ? b.player : null, ctx); break;
    case "saveStory": admin.saveStory(w, b); break;
    case "deleteStory": admin.deleteStory(w, str(b, "id")); break;
    case "setSpot": admin.setSpot(w, str(b, "id"), b.card === null ? null : str(b, "card")); break;
    case "startLine": admin.startLine(w, str(b, "id"), b.player === null ? null : str(b, "player"), ctx); break;
    case "giveTask": admin.giveTask(w, str(b, "id"), str(b, "task"), str(b, "player"), ctx); break;
    case "forceQuest": admin.forceQuest(w, str(b, "id"), str(b, "key"), ctx); break;
    case "stopRun": admin.stopRun(w, str(b, "id")); break;
    case "roundNow": admin.roundNow(w, ctx); break;
    case "setItem": admin.setItem(w, str(b, "player"), str(b, "item"), b.on === true, ctx); break;
    case "deletePing": admin.deletePing(w, str(b, "id")); break;
    case "setTalk": admin.setTalk(w, b.talk === true); break;
    case "setPresent": admin.setPresent(w, str(b, "id"), b.present === true, ctx); break;
    case "releaseCards": admin.releaseCards(w, str(b, "id"), ctx); break;
    case "addTesters": admin.addTesters(w, Number(b.count ?? 4), ctx); break;
    default: throw new HttpError(404, "Onbekende actie.");
  }
  return admin.view(w, ctx);
}

/** as: de beheerder speelt als deze speler. Anders zegt de sleutel wie het is. */
export function playerAction(action: string, b: Body, who: { token: string } | { as: string }, w: WorldState, ctx: Ctx): Reply {
  const reply = (p: Player | null, card: CardView | null = null, message: string | null = null): Reply =>
    ({ me: p && meView(w, p, ctx), card, message });

  if (action === "join") {
    const p = join(w, str(b, "code"), str(b, "name"), ctx);
    return { ...reply(p), token: p.token };
  }
  if (action === "recover") {
    const p = recover(w, str(b, "recovery"));
    return { ...reply(p), token: p.token };
  }

  const player = w.game?.players.find((p) => ("as" in who ? p.id === who.as : who.token !== "" && p.token === who.token)) ?? null;
  // Meekijken telt niet als teken van leven van de speler zelf
  if (player && !("as" in who && action === "me")) touch(player, ctx);
  if (action === "me") return reply(player);
  if (!player) {
    if (action !== "scan") throw new HttpError(401, "Meld je eerst aan met de gamekaart.");
    // Alleen de gamekaart mag je zien zonder mee te doen
    const card = w.cards.find((c) => c.code === str(b, "code"));
    if (!card) throw new GameError("Dit kaartje hoort niet bij het spel.");
    if (!w.game) throw new GameError("Er loopt nog geen spel. Vraag de gastheer of gastvrouw om er een te starten.");
    return reply(null, card.kind === "game" ? { kind: "game" } : null);
  }

  switch (action) {
    case "scan": return reply(player, scan(w, player, str(b, "code"), ctx));
    case "claim": {
      const message = claimCard(w, player, str(b, "code"));
      return reply(player, scan(w, player, str(b, "code"), ctx), message);
    }
    case "pass": {
      const message = answerPass(w, player, str(b, "code"), str(b, "codename"), ctx);
      return reply(player, scan(w, player, str(b, "code"), ctx), message);
    }
    case "locker": return reply(player, openLocker(w, player, str(b, "code"), str(b, "target"), ctx));
    case "crack": {
      const attempt = b.picklock === true ? "picklock" as const : { answer: str(b, "answer") };
      const message = crackLocker(w, player, str(b, "code"), str(b, "target"), attempt, ctx);
      return reply(player, openLocker(w, player, str(b, "code"), str(b, "target"), ctx), message);
    }
    case "place": {
      const { card, message } = actAtPlace(w, player, str(b, "code"), placeMove(b), ctx);
      return reply(player, card, message);
    }
    case "book": {
      const { card, message } = writeInBook(w, player, str(b, "code"), str(b, "text"), ctx);
      return reply(player, card, message);
    }
    case "push": {
      const sub = { endpoint: str(b, "endpoint"), p256dh: str(b, "p256dh"), auth: str(b, "auth") };
      if (!validSub(sub)) throw new GameError("Meldingen werken niet in deze browser. Berichten komen wel op deze pagina.");
      subscribePush(w, player, sub);
      return reply(player);
    }
    case "answer": {
      const message = answerQuest(w, player, str(b, "id"), str(b, "answer"), ctx);
      return reply(player, null, message);
    }
    case "drop": {
      const message = dropQuest(w, player, str(b, "id"), ctx);
      return reply(player, null, message);
    }
    case "leave": {
      const message = leave(w, player, str(b, "code"), ctx);
      return reply(player, scan(w, player, str(b, "code"), ctx), message);
    }
    case "present": setPresent(w, player, b.present === true, ctx); return reply(player);
    default: throw new HttpError(404, "Onbekende actie.");
  }
}
