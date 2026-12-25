import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { addons } from "./addons.js";
import { backups } from "./backups.js";
import { create } from "./create.js";
import { files } from "./files.js";
import { health } from "./health.js";
import { list } from "./list.js";
import { switches } from "./power.js";
import { schedules } from "./schedules.js";
import { settings } from "./settings.js";
import { sftp } from "./sftp.js";
import { sharing } from "./sharing.js";
import { tunnel } from "./tunnel.js";
import { uploads } from "./uploads.js";
import { world } from "./world.js";

/** Everything below /api/servers. What has a name of its own comes before "/:id", which takes any name. */
export const servers = Router();
servers.use(requireAuth);
servers.use(create, list, switches, settings, files, uploads, backups, schedules, world, addons, tunnel, sharing, sftp, health);
