/** The panel's own settings, changed from more than one place at once. */
import test from "node:test";
import assert from "node:assert/strict";
import { owner, read, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
write("users.json", [owner]);
const settings = () => JSON.parse(read("settings.json"));
const change = (body: object) => panel.request("PUT", "/api/system/settings", { as: owner, body });

test("switches pressed at the same moment all stay as they were pressed", async () => {
  write("settings.json", { panelName: "Blockyard", enableTutorial: true, enablePlayit: true });
  const pressed = { enableTutorial: false, enableRegistration: true, enableLoginAnimation: true, theme: "lapis", panelBackgroundBlur: 4, discordAlerts: { security: false } };
  const answers = await Promise.all(Object.entries(pressed).map(([key, value]) => change({ [key]: value })));
  assert.deepEqual(answers.map((a) => a.status), answers.map(() => 200));
  assert.deepEqual(settings(), {
    panelName: "Blockyard", enableTutorial: false, enablePlayit: true, enableRegistration: true, enableLoginAnimation: true, theme: "lapis", panelBackgroundBlur: 4,
    discordAlerts: { security: false, crash: true, backups: true, serverLifecycle: false },
  });
});

test("a tunnel key that is taken away meanwhile does not take a switch back", async () => {
  write("settings.json", { enablePlayit: true, playitSecretKey: "old" });
  await Promise.all([
    panel.request("POST", "/api/system/tunnel/reset", { as: owner }),
    change({ enableTutorial: false }),
    change({ enableRegistration: true }),
  ]);
  assert.deepEqual(settings(), { enablePlayit: true, enableTutorial: false, enableRegistration: true });
});

test("nothing is changed when a part of it is refused", async () => {
  write("settings.json", { panelName: "Blockyard" });
  assert.equal((await change({ panelName: "Other", discordWebhookUrl: "http://10.0.0.1/hook" })).status, 400);
  assert.deepEqual(settings(), { panelName: "Blockyard" });
});
