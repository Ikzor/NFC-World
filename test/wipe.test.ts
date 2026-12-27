import { expect, test } from "vitest";
import { judgeTag } from "../src/client/wipe";
import { admin, emptyWorld } from "../src/game/engine";

const O = "https://spel.example";
const ctx = { now: 1000, rand: Math.random };
const tag = (url: string | null, empty = false) => ({ serial: "1", url, empty });

test("alleen kaartjes van dit spel die niet meedoen zijn inactief", () => {
  const w = emptyWorld();
  admin.createSet(w, 5, ctx);
  const link = `${O}/k/${w.cards[1]!.code}`;
  const kind = (t: ReturnType<typeof tag>) => judgeTag(t, admin.view(w, ctx), O).kind;

  expect(kind(tag(link))).toBe("inactive"); // nog geen spel
  admin.newGame(w, 10, ctx);
  expect(kind(tag(link))).toBe("active");
  expect(kind(tag(link.replace(O, "https://oud.example")))).toBe("active");
  expect(kind(tag(`${O}/k/verwijderd`))).toBe("inactive");
  admin.setTalk(w, true);
  expect(kind(tag(link))).toBe("inactive");

  expect(kind(tag("https://oud.example/k/onbekend"))).toBe("foreign");
  expect(kind(tag(`${O}/beheer`))).toBe("foreign");
  expect(kind(tag("tel:0612345678"))).toBe("foreign");
  expect(kind(tag(null))).toBe("foreign");
  expect(kind(tag(null, true))).toBe("empty");
});
