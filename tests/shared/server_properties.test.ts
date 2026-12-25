import test from "node:test";
import assert from "node:assert/strict";
import { changedKeys, motdFromFile, motdLines, motdToFile, numberProblem, parseProperties, ruleInstead, serializeProperties, valueOf } from "../../src/shared/serverProperties.ts";

// What the panel writes for a server that has not started yet.
const fresh = "server-port=25565\nenable-rcon=true\nmotd=A Minecraft Server on Emberhelm\n";

test("a setting the file does not mention shows what the game will use, not off", () => {
  const saved = parseProperties(fresh);
  assert.equal(valueOf(saved, "online-mode"), "true");
  assert.equal(valueOf(saved, "pvp"), "true");
  assert.equal(valueOf(saved, "difficulty"), "easy");
  assert.equal(valueOf(saved, "max-players"), "20");
  assert.equal(valueOf(saved, "motd"), "A Minecraft Server on Emberhelm");
  assert.equal(valueOf(saved, "something-new"), "");
});

test("a setting the game has made a rule of the world says which one, from the version on that did it", () => {
  assert.equal(ruleInstead("pvp", "1.21.8"), "");
  assert.equal(ruleInstead("pvp", "1.9.4"), "");
  assert.equal(ruleInstead("pvp", "1.21.9"), "pvp");
  assert.equal(ruleInstead("enable-command-block", "1.21.10"), "commandBlocksEnabled");
  assert.equal(ruleInstead("enable-command-block", "1.21.11"), "command_blocks_work");
  assert.equal(ruleInstead("enable-command-block", "26.1.2"), "command_blocks_work");
  assert.equal(ruleInstead("spawn-monsters", "latest"), "spawn_monsters");
  assert.equal(ruleInstead("hardcore", "26.3"), "");
});

test("only what is different from the file counts as changed", () => {
  const saved = parseProperties("pvp=false\ndifficulty=hard\n");
  assert.deepEqual(changedKeys(saved, {}), []);
  assert.deepEqual(changedKeys(saved, { difficulty: "easy", "max-players": "50" }), ["difficulty", "max-players"]);
  assert.deepEqual(changedKeys(saved, { difficulty: "hard" }), [], "put back to what the file says");
  assert.deepEqual(changedKeys(saved, { "online-mode": "true" }), [], "put back to what the game uses anyway");
});

test("saving keeps comments, order and every line nobody touched", () => {
  const file = "#Minecraft server properties\npvp=true\n\nmotd=Hello\nlevel-seed=\n";
  assert.equal(serializeProperties(file, { pvp: "false", difficulty: "hard" }), "#Minecraft server properties\npvp=false\n\nmotd=Hello\nlevel-seed=\ndifficulty=hard\n");
  assert.equal(serializeProperties(file, {}), file);
  assert.equal(serializeProperties("pvp=true", { difficulty: "hard" }), "pvp=true\ndifficulty=hard\n");
});

test("a number that cannot be saved says which ones can", () => {
  assert.equal(numberProblem("20", 1, 1000), "");
  for (const wrong of ["", "0", "1001", "-5", "12.5", "many"]) assert.equal(numberProblem(wrong, 1, 1000), "Type a whole number from 1 to 1000.", wrong);
});

test("the message is drawn with the game's colours and in two lines at most", () => {
  const plain = { color: "", bold: false, italic: false, underline: false, strike: false };
  assert.deepEqual(motdLines("A Minecraft Server"), [[{ ...plain, text: "A Minecraft Server" }]]);
  assert.deepEqual(motdLines("\\u00a76Gold \\u00a7lbold\\u00a7r plain\\nsecond\\nthird"), [
    [{ ...plain, text: "Gold ", color: "#ffaa00" }, { ...plain, text: "bold", color: "#ffaa00", bold: true }, { ...plain, text: " plain" }],
    [{ ...plain, text: "second" }],
  ]);
  assert.deepEqual(motdLines("§cred§agreen"), [[{ ...plain, text: "red", color: "#ff5555" }, { ...plain, text: "green", color: "#55ff55" }]]);
  assert.deepEqual(motdLines(""), [[]]);
});

test("the message is typed in plain signs and kept in the file in the way every version reads", () => {
  assert.equal(motdFromFile("\\u00A76Welcome\\: it is \\u2764\\nSecond"), "§6Welcome: it is \u2764\\nSecond");
  assert.equal(motdToFile("§6Welcome"), "\\u00a76Welcome");
  assert.equal(motdToFile("  Centred"), "\\  Centred", "the game drops a space at the start unless it is marked");
  for (const typed of ["§6Welcome", "  Héllo: \u2764", "One\\nTwo"]) assert.equal(motdFromFile(motdToFile(typed)), typed);
});
