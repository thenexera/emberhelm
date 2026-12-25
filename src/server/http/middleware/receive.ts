import type { RequestHandler } from "express";
import fs from "fs-extra";
import multer from "multer";
import { TEMP } from "../../files/folders.js";
import { Refused } from "../../panel/refused.js";

const upload = multer({ dest: TEMP, limits: { fileSize: 100 * 1024 * 1024, files: 1 } });

/** Takes in one file, as `req.file`. It is deleted once the request is answered, or broken off, unless it was moved elsewhere. */
export const receive = (field: string): RequestHandler => (req, res, next) => {
  res.on("close", () => req.file && void fs.remove(req.file.path).catch(() => {}));
  upload.single(field)(req, res, (error: any) => {
    next(error?.code === "LIMIT_FILE_SIZE" ? new Refused(413, "This file is too large to send in one go. Send it in pieces, as the Files page does.") : error);
  });
};
