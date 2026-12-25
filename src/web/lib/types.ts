export type ServerStatus = "online" | "offline" | "starting" | "error" | (string & {});

export interface ServerSummary {
  id: string;
  name: string;
  status: ServerStatus;
  createdAt: string;
  /** The software it runs: PAPER, FABRIC, VELOCITY, NODEJS and so on. */
  type?: string;
  version?: string;
  port?: number;
  ipAlias?: string;
  suspended?: boolean;
  owner?: string;
  startedAt?: string | null;
  /** Its limits: memory and disk in GB, the processor in percent of one core. */
  ram?: number;
  cpu?: number;
  disk?: number;
}

export interface SystemStats {
  cpuUsage: number;
  cores?: number;
  ramUsage: number;
  totalMemory?: number;
  freeMemory?: number;
  diskUsage?: number;
  diskTotal?: number;
  diskUsed?: number;
  activeContainers?: number;
  totalContainers?: number;
  uptime?: number;
  netIn?: number;
  netOut?: number;
}

