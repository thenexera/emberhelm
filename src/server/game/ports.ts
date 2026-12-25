import net from "net";
import { allServers } from "../store/servers.js";

export const isPort = (value: unknown): boolean => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 65535;

/** Whether a program on this machine, such as the panel itself, already listens on a port. */
export const isPortTaken = (port: number) => new Promise<boolean>((resolve) => {
  const probe = net.createServer();
  probe.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EADDRINUSE"));
  probe.listen(port, "0.0.0.0", () => probe.close(() => resolve(false)));
});

export const isPortOfServer = async (port: number): Promise<boolean> => (await allServers()).some((server) => Number(server.port) === port);
