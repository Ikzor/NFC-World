// Beslist of een gescand kaartje leeg mag. Los van NFC en scherm, zodat het te testen is.
import type { AdminView } from "../game/views";
import type { TagInfo } from "./nfc";

type CardRow = AdminView["cards"][number];

export type Verdict =
  | { kind: "empty" }
  /** Geen link van dit spel: kan van iets anders zijn, dus nooit vanzelf wissen */
  | { kind: "foreign" }
  /** Zit in de set en er loopt een spel */
  | { kind: "active"; card: CardRow }
  /** Van dit spel, maar er loopt niets of de code is uit de set verwijderd */
  | { kind: "inactive"; card: CardRow | null };

export function judgeTag(tag: TagInfo, view: AdminView, origin: string): Verdict {
  if (tag.empty) return { kind: "empty" };
  let url: URL;
  try {
    url = new URL(tag.url ?? "");
  } catch {
    return { kind: "foreign" };
  }
  const code = url.pathname.match(/^\/k\/([a-z0-9]+)$/)?.[1];
  const card = view.cards.find((c) => c.code === code) ?? null;
  if (!code || (!card && url.origin !== origin)) return { kind: "foreign" };
  const running = view.game !== null && view.game.phase !== "finished";
  return card && running ? { kind: "active", card } : { kind: "inactive", card };
}
