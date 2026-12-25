interface CreateServerForm {
  name: string;
  desc: string;
  ram: number;
  cpu: number;
  disk: number;
  ip: string;
  port: number;
  runtimeType: string;
  owner: string;
  software: string;
  version: string;
}

/** What the deploy wizard sends to POST /api/servers. */
export function buildCreateServerPayload(form: CreateServerForm, fallbackOwnerId?: string) {
  return {
    name: form.name,
    description: form.desc,
    ram: form.ram,
    cpu: form.cpu,
    disk: form.disk,
    port: form.port,
    ipAlias: form.ip,
    type: form.software,
    version: form.version,
    owner: form.owner || fallbackOwnerId,
    runtimeType: form.runtimeType,
  };
}
