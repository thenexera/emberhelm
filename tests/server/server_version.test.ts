/** A server gets the version it is set to and the Java that this version needs, or an error. Never another version. */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import axios from "axios";
import { SANDBOX, loadPanelModule } from "../helpers/panel.ts";
import { getJavaVersionForMinecraft } from "../../src/shared/minecraftJava.ts";

const { downloadJar } = await loadPanelModule("src/server/game/jarDownloader.ts");

test("'latest' and everything since 26.1 run on the newest Java", () => {
  for (const version of ["26.1", "26.4.1", "27.1", "latest", undefined]) assert.equal(getJavaVersionForMinecraft(version, "PAPER"), "25", version);
  assert.equal(getJavaVersionForMinecraft("1.21.4", "PAPER"), "21");
  assert.equal(getJavaVersionForMinecraft("latest", "VELOCITY"), "21");
  assert.equal(getJavaVersionForMinecraft("latest", "BUNGEECORD"), "17");
});

test("when a version can not be downloaded, no other one is put in its place", async () => {
  const asked: string[] = [];
  axios.defaults.adapter = async (config) => {
    const url = String(config.url);
    asked.push(url);
    if (!url.endsWith("version_manifest_v2.json")) throw new Error("not there");
    return { data: { versions: [{ id: "1.21.1", url: "https://mojang.test/1.21.1.json" }] }, status: 200, statusText: "OK", headers: {}, config };
  };
  for (const version of ["1.19.4", "26.3"]) {
    for (const type of ["paper", "purpur", "folia", "vanilla", "fabric", "spigot"]) {
      asked.length = 0;
      await assert.rejects(downloadJar(type, version, path.join(SANDBOX, "server.jar")), /could not be downloaded/);
      assert.deepEqual(asked.filter((url) => !url.includes(version) && !url.endsWith("version_manifest_v2.json")), [], `${type} ${version}`);
    }
  }
});
