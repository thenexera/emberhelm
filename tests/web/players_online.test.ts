import test from "node:test";
import assert from "node:assert/strict";
import { whoIsOnline } from "../../src/web/lib/playersOnline";

const log = (...lines: string[]) => lines.map((line, i) => `[14:0${i}:00] [Server thread/INFO]: ${line}`).join("\n");
const names = (players: { name: string }[] | null) => players && players.map((player) => player.name);

test("the answer to list says who is online", () => {
  assert.deepEqual(names(whoIsOnline(null, log("There are 3 of a max of 40 players online: Marlow_K, Pip, Nell"))), ["Marlow_K", "Pip", "Nell"]);
  assert.deepEqual(whoIsOnline(null, log("There are 0 of a max of 20 players online: ")), []);
  assert.deepEqual(whoIsOnline(null, log("There are 0 out of maximum 20 players online.")), []); // as EssentialsX says it
});

test("26.3 puts words of its own in front of what the game says", () => {
  assert.deepEqual(whoIsOnline(null, log("System chat: There are 0 of a max of 20 players online: ")), []);
  assert.deepEqual(names(whoIsOnline(null, log("System chat: There are 1 of a max of 20 players online: Pip", "System chat: Nell joined the game", "System chat: Pip left the game"))), ["Nell"]);
  assert.equal(whoIsOnline(null, log("[Not Secure] <Pip> System chat: Nell joined the game")), null);
});

test("a long log is read to its end: the last answer counts, and who came or left after it", () => {
  const history = log(
    "There are 1 of a max of 40 players online: Quill",
    "Quill left the game",
    "There are 1 of a max of 40 players online: Pip",
    "Marlow_K joined the game",
    "Pip left the game",
  );
  assert.deepEqual(whoIsOnline(null, history), [{ name: "Marlow_K", joinedAt: "14:03:00" }]);
});

test("someone who is listed already keeps the time they joined", () => {
  const before = [{ name: "Pip", joinedAt: "09:12:40" }];
  assert.deepEqual(whoIsOnline(before, log("There are 2 of a max of 40 players online: Pip, Nell")), [{ name: "Pip", joinedAt: "09:12:40" }, { name: "Nell" }]);
});

test("nothing is concluded from other lines, nor from what people write", () => {
  assert.equal(whoIsOnline(null, log("Saving the game", "<Pip> Nell joined the game", "[Server] players online: everybody", "[Server] Nell joined the game", "[Not Secure] [Server] Nell joined the game")), null);
  assert.equal(whoIsOnline(null, log("Pip left the game")), null); // others may still be there
  const before = [{ name: "Pip" }];
  assert.equal(whoIsOnline(before, log("<Nell> Pip left the game")), before);
});
