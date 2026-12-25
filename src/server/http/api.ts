// Everything below /api. Each address is in the file that is named after what it is about.
import { Router } from "express";
import { PRODUCT_NAME } from "../../shared/brand.js";
import { VERSION } from "../panel/version.js";
import { apiKeys } from "./accounts/apiKeys.js";
import { people } from "./accounts/people.js";
import { signIn } from "./accounts/signIn.js";
import { twoFactor } from "./accounts/twoFactor.js";
import { answerFailure } from "./middleware/answers.js";
import { requireAuth } from "./middleware/auth.js";
import { activity } from "./panel/activity.js";
import { machine } from "./panel/machine.js";
import { publicSettings, settings } from "./panel/settings.js";
import { panelTunnel } from "./panel/tunnel.js";
import { updates } from "./panel/updates.js";
import { servers } from "./servers/index.js";

export const api = Router();

/** The installer and an update look here whether the panel has come up. */
api.get("/health", (_req, res) => void res.json({ status: "ok", panel: PRODUCT_NAME, version: VERSION }));
api.use("/settings", publicSettings);
api.use("/auth/2fa", twoFactor);
api.use("/auth", signIn);
api.use("/servers", servers);

const system = Router().use(requireAuth);
system.use("/users", people);
system.use("/api-keys", apiKeys);
system.use("/settings", settings);
system.use("/activity", activity);
system.use("/tunnel", panelTunnel);
system.use(machine, updates);
api.use("/system", system);

api.use(answerFailure);
