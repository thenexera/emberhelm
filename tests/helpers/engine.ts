/** A stand-in Docker engine that keeps the containers it is asked to make. Import it after the panel helper. */
import http from "node:http";
import path from "node:path";
import { SANDBOX, onClose } from "./panel.ts";

interface FakeContainer {
  id: string; made: any; running: boolean; startedAt?: string; restarting?: boolean; console?: http.ServerResponse;
  /** How often Docker started it again after a crash, how it ended, and what it has printed. */
  restarts?: number; exitCode?: number; log?: string;
  /** Without a network, as Docker leaves a container whose port was taken when it was started. And how long the last stop would have waited. */
  cutOff?: boolean; stopWait?: string | null;
  /** The networks it was put on besides Docker's own, with the id each had at that time. */
  joined?: Record<string, string>;
  /** What runs in it, as a command line, and how often that was asked to end while a stop was waiting for it. */
  program?: string; asked?: number;
}

export async function startEngine() {
  const containers = new Map<string, FakeContainer>();
  const calls: string[] = [];
  /** Asked before each call is carried out: it can make the call wait, or give the status of a refusal and what it says. */
  const engine = {
    containers, calls, skip: false as false | string, before: undefined as undefined | ((call: string) => unknown),
    processors: 4,
    /** The networks there are, with their ids. */
    networks: new Map([["bridge", "network-0"]]),
    images: ["itzg/minecraft-server:java25", "itzg/minecraft-server:java21", "itzg/minecraft-server:java17", "itzg/bungeecord:latest", "node:20-alpine"],
    /** Asked for an image that is not here: says how the download goes, line by line, and throws when it fails. */
    pull: undefined as undefined | ((image: string, say: (line: object) => void) => unknown),
  };
  let count = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(decodeURIComponent(req.url || "/"), "http://engine");
    const call = `${req.method} ${url.pathname}`;
    calls.push(call);
    const json = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const attached = containers.get(/^\/containers\/([^/]+)\/attach$/.exec(url.pathname)?.[1] ?? "");
    if (attached) { // stays open, and what is written to it is what the program prints
      res.writeHead(200, { "content-type": "application/vnd.docker.raw-stream" });
      res.flushHeaders();
      attached.console = res;
      return;
    }
    let text = "";
    for await (const part of req) text += part;
    const refusal: any = await engine.before?.(call);
    if (refusal) {
      const starting = containers.get(/^\/containers\/([^/]+)\/start$/.exec(url.pathname)?.[1] ?? "");
      if (starting && /already (in use|allocated)/.test(refusal.message)) starting.cutOff = true;
      return json(refusal.status ?? refusal, { message: refusal.message ?? "refused by the test" });
    }

    if (url.pathname === "/_ping") return void res.end("OK");
    if (url.pathname === "/info") return json(200, { NCPU: engine.processors });
    const image = engine.images.find((image) => [`/images/${image}/json`, `/images/${image.replace(/:latest$/, "")}/json`, `/images/sha256:${image}/json`].includes(url.pathname));
    if (image) return json(200, { Id: `sha256:${image}`, RepoTags: [image] });
    if (url.pathname === "/networks/create") {
      const { Name } = JSON.parse(text);
      if (engine.networks.has(Name)) return json(409, { message: `network with name ${Name} already exists` });
      engine.networks.set(Name, `network-${++count}`);
      return json(201, { Id: engine.networks.get(Name) });
    }
    const [, called, doing] = /^\/networks\/([^/]+)(?:\/(\w+))?$/.exec(url.pathname) ?? [];
    if (called) {
      const [Name, Id] = [...engine.networks].find((network) => network.includes(called)) ?? [];
      if (doing === "disconnect") { delete containers.get(JSON.parse(text).Container)!.joined?.[called]; return json(200, {}); }
      if (!Name || !Id) return json(404, { message: `network ${called} not found` });
      if (!doing) return json(200, { Name, Id, IPAM: { Config: [{ Subnet: "172.17.0.0/16", Gateway: "172.17.0.1" }] } });
      const container = containers.get(JSON.parse(text).Container)!;
      if (Name === "bridge") container.cutOff = false;
      else if (container.joined?.[Name]) return json(403, { message: `endpoint with name ${container.made.name} already exists in network ${Name}` });
      else container.joined = { ...container.joined, [Name]: Id };
      return json(200, {});
    }
    if (url.pathname === "/images/json") return json(200, engine.images.map((image) => ({ Id: `sha256:${image}`, RepoTags: [image] })));
    if (url.pathname === "/images/create") {
      const image = `${url.searchParams.get("fromImage")}:${url.searchParams.get("tag") ?? "every tag of it"}`;
      if (!engine.pull) return json(404, { message: `manifest for ${image} not found: manifest unknown` });
      res.writeHead(200, { "content-type": "application/json" });
      const say = (line: object) => void res.write(JSON.stringify(line) + "\n");
      try {
        await engine.pull(image, say);
        engine.images.push(image.replace(/^docker\.io\/(library\/)?/, "")); // Docker leaves its own address out of a name
      } catch (err: any) { say({ error: err.message, errorDetail: { message: err.message } }); }
      return void res.end();
    }
    const taken = (name: string | null) => [...containers.values()].some((c) => c.made.name === name);
    if (url.pathname === "/containers/create") {
      const id = `container-${++count}`;
      const wanted = { ...JSON.parse(text), name: url.searchParams.get("name") };
      if (taken(wanted.name)) return json(409, { message: `Conflict. The container name "/${wanted.name}" is already in use` });
      if (!engine.images.some((image) => [image, `sha256:${image}`].includes(wanted.Image))) return json(404, { message: `No such image: ${wanted.Image}` });
      if (wanted.HostConfig?.NanoCpus > engine.processors * 1e9) return json(400, { message: `range of CPUs is from 0.01 to ${engine.processors}.00, as there are only ${engine.processors} CPUs available` });
      containers.set(id, { id, made: wanted, running: false });
      return json(201, { Id: id });
    }
    const [, name, action] = /^\/containers\/([^/]+)(?:\/(\w+))?$/.exec(url.pathname) ?? [];
    const found = containers.get(name) ?? [...containers.values()].find((c) => c.made.name === name);
    if (!found) return json(404, { message: "No such container" });
    if (action === "json") return json(200, {
      Id: found.id, Name: `/${found.made.name}`, Image: found.made.Image, Config: found.made, RestartCount: found.restarts ?? 0,
      NetworkSettings: { Networks: Object.fromEntries(Object.entries({ bridge: "network-0", ...found.joined }).map(([name, NetworkID]) => [name, { NetworkID }])) },
      State: { Running: found.running, Restarting: Boolean(found.restarting), StartedAt: found.startedAt, ExitCode: found.exitCode ?? 0 },
    });
    if (action === "logs") return void res.end(found.log ?? "");
    if (action === "top") return json(200, { Titles: ["PID", "CMD"], Processes: [["1", found.program ?? "mc-server-runner -- java"]] });
    if (action === "rename") {
      const name = url.searchParams.get("name");
      if (taken(name)) return json(409, { message: `Conflict. The container name "/${name}" is already in use` });
      found.made.name = name;
      return json(204);
    }
    if (action === "start" || action === "restart") { found.running = true; found.restarts = 0; found.startedAt = new Date().toISOString(); return json(204); }
    if (action === "kill" && url.searchParams.get("signal") === "SIGTERM") { found.asked = (found.asked ?? 0) + 1; return json(204); }
    if (action === "stop" || action === "kill") { found.running = false; found.stopWait = url.searchParams.get("t"); return json(204); }
    if (action === "update") { Object.assign(found.made.HostConfig ??= {}, JSON.parse(text)); return json(200, {}); }
    if (action === "stats") return json(200, {
      cpu_stats: { cpu_usage: { total_usage: 0 } }, precpu_stats: { cpu_usage: { total_usage: 0 } }, memory_stats: { usage: 0 },
      networks: { eth0: { rx_bytes: 1000, tx_bytes: 200 }, eth1: { rx_bytes: 30, tx_bytes: 4 } },
    });
    if (req.method === "DELETE") { containers.delete(found.id); return json(204); }
    return json(404, { message: "not found" });
  });

  const socket = process.platform === "win32" ? "//./pipe/docker_engine" : path.join(SANDBOX, "docker.sock");
  const listening = await new Promise<boolean>((resolve) => {
    server.once("error", () => resolve(false));
    server.listen(socket, () => resolve(true));
  });
  if (listening) onClose(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  process.env.ENABLE_DOCKER = "true";
  process.env.DOCKER_SOCKET_PATH = socket;
  if (!listening) engine.skip = "a real Docker engine already uses this pipe";
  return engine;
}
