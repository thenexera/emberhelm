// Keys with which other programs use the panel in the name of an administrator.
import crypto from "crypto";
import { Router } from "express";
import { API_KEY_START, hashOfKey } from "../../accounts/people.js";
import { Refused } from "../../panel/refused.js";
import { readJSON, updateJSON } from "../../store/db.js";
import { forAdmin, note } from "../ask.js";
import { requirePerson } from "../middleware/auth.js";

export const apiKeys = Router();

apiKeys.get("/", forAdmin(async () => ((await readJSON("api_keys.json")) ?? []).map(({ key_hash, ...key }: any) => key)));

/** The key itself is only shown in this answer. The panel keeps nothing but its fingerprint. */
apiKeys.post("/", requirePerson, forAdmin(async (ask) => {
  const { req: { body }, user } = ask;
  if (body.expires_at && !(new Date(body.expires_at) > new Date())) throw new Refused(400, "The end date must be a date that is still to come.");
  const key = API_KEY_START + crypto.randomBytes(24).toString("base64url");
  const saved = {
    id: crypto.randomUUID(), key_hash: hashOfKey(key), label: String(body.label || "Unnamed key").slice(0, 100), created_by: user.id,
    created_at: new Date().toISOString(), expires_at: body.expires_at ? new Date(body.expires_at).toISOString() : null, last_used_at: null,
  };
  await updateJSON<any[]>("api_keys.json", (keys) => [...(keys ?? []), saved]);
  await note(ask, "api_key_created", `The API key "${saved.label}" was made.`, { category: "security" });
  return { success: true, key, id: saved.id, label: saved.label, expires_at: saved.expires_at };
}));

apiKeys.delete("/:id", requirePerson, forAdmin(async (ask) => {
  let deleted: any;
  await updateJSON<any[]>("api_keys.json", (keys) => {
    deleted = keys?.find(({ id }) => id === ask.req.params.id);
    if (!deleted) throw new Refused(404, "This key is no longer there.");
    return keys!.filter((key) => key !== deleted);
  });
  await note(ask, "api_key_deleted", `The API key "${deleted.label}" was deleted.`, { category: "security" });
}));
