import { PRODUCT_NAME } from "../../shared/brand.js";

/** The server.properties a new Minecraft server begins with. The game adds everything else at its first start. */
export const firstProperties = (port: unknown) => [
  `server-port=${port}`,
  `query.port=${port}`,
  `motd=A Minecraft server on ${PRODUCT_NAME}`,
  "white-list=false", // since 26.3 the game itself starts with true, and then nobody can join
  "",
].join("\n");
