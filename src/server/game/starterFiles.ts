import fs from "fs-extra";
import path from "path";
import { CONSOLE_LOG } from "../files/folders.js";
import { O_CREAT, O_EXCL, writeWithin } from "../files/serverFolder.js";
import { MAKER, PRODUCT_NAME } from "../../shared/brand.js";
import { isNode, isPython } from "../../shared/software.js";

const NODE_APP = `// A Node.js app on ${PRODUCT_NAME} (made by ${MAKER}). Put your own in its place on the Files page.
const http = require("http");
const port = process.env.PORT;

http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ status: "online", runtime: "node.js", time: new Date().toISOString() }));
}).listen(port, "0.0.0.0", () => console.log(\`Node.js \${process.version} answers on port \${port}\`));
`;

const PYTHON_APP = `# A Python app on ${PRODUCT_NAME} (made by ${MAKER}). Put your own in its place on the Files page.
import json
import os
import platform
from http.server import BaseHTTPRequestHandler, HTTPServer

port = int(os.environ["PORT"])


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"status": "online", "runtime": "python"}).encode())


print(f"Python {platform.python_version()} answers on port {port}", flush=True)
HTTPServer(("0.0.0.0", port), Handler).serve_forever()
`;

const packageOf = (name: unknown) => JSON.stringify({
  name: String(name || "app").toLowerCase().replace(/[^a-z0-9_-]/g, "-"),
  version: "1.0.0", private: true, main: "index.js", scripts: { start: "node index.js" },
}, null, 2) + "\n";

/** Gives a new app server something to run. One that has files of its own is left alone: the sample would run in the place of what somebody has uploaded. */
export async function writeStarterFiles(server: any, folder: string): Promise<void> {
  if ((await fs.readdir(folder)).some((name) => name !== CONSOLE_LOG)) return;
  const files = isNode(server.type) ? { "index.js": NODE_APP, "package.json": packageOf(server.name) }
    : isPython(server.type) ? { "main.py": PYTHON_APP, "requirements.txt": "# One package on each line\n" } : {};
  for (const [name, content] of Object.entries(files)) {
    await writeWithin(folder, path.join(folder, name), content, O_CREAT | O_EXCL).catch((error) => { if (error.code !== "EEXIST") throw error; });
  }
}
