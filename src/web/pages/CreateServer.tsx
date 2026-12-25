import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { Check, Info } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { useHostStats, useServers } from "../hooks/usePanelData";
import CategorizedVersionDropdown from "../components/ui/CategorizedVersionDropdown";
import SearchableDropdown from "../components/ui/SearchableDropdown";
import { EmptyState, Field, Lamp, Meter, PageHeader, Spinner, Toggle, toast } from "../components/ui";
import { FileIcon, SoftwareIcon, Spot, Thing } from "../art/Pictures";
import { getJavaVersionForMinecraft } from "../../shared/minecraftJava";
import { buildCreateServerPayload } from "../lib/createServerPayload";
import { nextFreePort } from "../lib/freePort";
import { addressLimit, serverAddress, softwareLabel } from "../../shared/serverStatus";
import { onlyInContainer } from "../../shared/softwareChoice";
import { memoryFootprint } from "../lib/telemetry";

/** Memory sizes on offer, in GB, and the CPU limit (percent of one core) that goes with each. */
const RAM = [1, 2, 4, 8, 16, 24, 32, 48, 64];
const CPU_MAP: Record<number, number> = {1:100,2:100,4:150,8:200,16:300,24:400,32:500,48:700,64:800};
const RAM_SUITS: Record<number, string> = {
  1: 'suits a proxy or a small app. Most Minecraft servers need more',
  2: 'suits a few friends playing without mods',
  4: 'suits a survival server with about ten players',
  8: 'suits a busier server or a medium-sized modpack',
  16: 'suits large modpacks and many players',
};

const SOFTWARE_GROUPS = [
  {id:'plugins',name:'With plugins',desc:'Plugins add to how the server works. Players join with the ordinary game.',software:[
    {id:'paper',name:'Paper',desc:'Runs plugins and performs well. The usual choice.'},
    {id:'purpur',name:'Purpur',desc:'Paper with many more settings to adjust.'},
    {id:'folia',name:'Folia',desc:'Paper for very busy servers. Needs plugins made for it.'},
    {id:'spigot',name:'Spigot',desc:'The long-standing plugin server.'}
  ]},
  {id:'mods',name:'With mods',desc:'Mods change the game itself. Players need the same mods to join.',software:[
    {id:'fabric',name:'Fabric',desc:'A light mod loader that updates quickly.'},
    {id:'quilt',name:'Quilt',desc:'A mod loader that grew out of Fabric.'},
    {id:'neoforge',name:'NeoForge',desc:'Mods for newer Minecraft versions.'},
    {id:'forge',name:'Forge',desc:'The classic mod loader, for older modpacks.'}
  ]},
  {id:'plain',name:'Plain Minecraft',desc:'The game as Mojang makes it. Players join with the ordinary game.',software:[
    {id:'vanilla',name:'Vanilla',desc:'No plugins and no mods. Data packs can still add to it.'}
  ]},
  {id:'network',name:'A network of servers',desc:'Not a world of its own: it joins the servers you have.',software:[
    {id:'velocity',name:'Velocity',desc:'A newer, faster proxy for a network of servers.'},
    {id:'bungeecord',name:'BungeeCord',desc:'A proxy that joins several servers into one network.'}
  ]},
  {id:'apps',name:'Other apps',desc:'Not Minecraft: code that you upload yourself.',software:[
    {id:'nodejs',name:'Node.js',desc:'A JavaScript or TypeScript app, such as a Discord bot.'},
    {id:'python',name:'Python',desc:'A Python 3 script or app.'}
  ]}
];

const RUNTIMES = [
  {id:'docker',name:'Docker container',beta:false,art:<FileIcon name="container.zip" isFolder={false} size={44} />,desc:'The server runs in its own container, with its memory and CPU limits enforced.'},
  {id:'local',name:'Local process',beta:true,art:<Thing name="machine" size={44} />,desc:'The server runs straight on this machine. For hosts where Docker is not available.'}
];

const STEPS = ['Details','Resources','Address','Software','Review'];
const STEP_INTRO = [
  'What the server is called and what it is for.',
  'How much of the machine the server may use.',
  'How players reach the server and who looks after it.',
  'What the server runs.',
  'Check the details. Nothing is created until you press Create server.',
];

/** One option among a few, shown as a tile with a picture, a name and a line about what it is for. */
function Choice({ selected, onSelect, name, text, tag, art }: {
  selected: boolean; onSelect: () => void; name: string; text: string; tag?: string; art: React.ReactNode; key?: React.Key;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className="choice choice-tile"
    >
      {art}
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
          {name}
          {tag && <span className="tag -my-1">{tag}</span>}
        </span>
        <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-muted">{text}</span>
      </span>
    </button>
  );
}

/** The scene at the head of a step. SectionHead picks its piece of sky by its title, and here that changes with every letter typed. */
function StepScene({ art, children }: { art: "plot" | "signpost"; children: React.ReactNode }) {
  return (
    <div className="scene place">
      <Spot name={art} />
      <div className="place-words">{children}</div>
    </div>
  );
}

/** What a field says when its list or check did not arrive, with a way to ask again. */
function NotArrived({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {text}
      <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>Try again</button>
    </span>
  );
}

export default function CreateServer() {
  const { user } = useAuth();
  if (user?.role === "admin" || user?.role === "owner") return <Wizard />;
  return (
    <div className="page">
      <PageHeader title="Create server" />
      <div className="panel">
        <EmptyState art="gate" title="Only administrators can create servers" text="Ask one of them when you need a server. The ones you have access to are on the Servers page." action={<Link to="/servers" className="btn btn-secondary">Open Servers</Link>} />
      </div>
    </div>
  );
}

function Wizard() {
  const { defaultRuntime, isDevPanel } = useSettings();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { servers, refresh: refreshServers } = useServers();

  // Lists to choose from: null while they are being fetched, empty when that failed. None is ever empty by itself.
  const [users, setUsers] = useState<any[] | null>(null);
  const [versions, setVersions] = useState<string[] | null>(null);
  const [versionTries, setVersionTries] = useState(0);

  // Form State
  const [currentStep, setCurrentStep] = useState(0);
  const [maxVisited, setMaxVisited] = useState(0);
  const [deployed, setDeployed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [making, setMaking] = useState<{ step: string | null; percent?: number } | null>(null);
  const [nameError, setNameError] = useState(false);
  const isOpen = useRef(true);
  useEffect(() => { isOpen.current = true; return () => { isOpen.current = false; }; }, []);

  const [portStatus, setPortStatus] = useState('idle'); // 'idle', 'checking', 'used', 'available', 'invalid', 'error'
  const portCheckIdRef = useRef(0);
  const [portTries, setPortTries] = useState(0);

  const [state, setState] = useState({
    name: '', desc: '', ram: 4, cpu: 100, disk: 10, ip: '', port: null as number | '' | null, runtimeType: '',
    owner: user?.id || '', software: 'paper', version: '26.3', auto: true
  });
  // Until a port is typed, the wizard suggests one that no other server has.
  const freePort = nextFreePort(servers);
  const port = state.port ?? freePort;
  const { stats: machine } = useHostStats();
  const mostCpu = machine?.cores ? machine.cores * 100 : Infinity;
  const cpu = state.auto ? Math.min(CPU_MAP[state.ram] || 100, mostCpu) : state.cpu;
  const cpuProblem =
    !(cpu >= 25) ? 'The CPU limit must be at least 25%.'
    : cpu > mostCpu ? `This machine has ${mostCpu === 100 ? 'one processor core' : `${machine!.cores} processor cores`}, so ${mostCpu}% is the most.`
    : undefined;
  /** The developer panel lets somebody choose; otherwise a server runs as the panel's settings say. */
  const runtimeType = (isDevPanel && state.runtimeType) || defaultRuntime;
  const canRun = (software: string) => runtimeType !== 'local' || !onlyInContainer(software);
  const portTaken = `Another server already uses this port. ${port === freePort ? 'Choose a different one.' : `Try ${freePort}.`}`;

  useEffect(() => {
    if (currentStep < 2) return;

    if (!port || port <= 0 || port > 65535) {
      setPortStatus('invalid');
      return;
    }

    const checkId = ++portCheckIdRef.current;
    setPortStatus('checking');

    const timer = setTimeout(() => {
      axios.get(`/api/servers/check-port?port=${port}`)
        .then(res => {
          if (checkId === portCheckIdRef.current) {
            setPortStatus(res.data.inUse ? 'used' : 'available');
          }
        })
        .catch(() => {
          if (checkId === portCheckIdRef.current) {
            setPortStatus('error');
          }
        });
    }, 400);

    return () => clearTimeout(timer);
  }, [port, currentStep, portTries]);

  const loadUsers = () => {
    setUsers(null);
    axios.get("/api/system/users").then((res) => setUsers(res.data)).catch(() => setUsers([]));
  };

  useEffect(() => {
    loadUsers();
  }, []);

  useEffect(() => {
    let current = true; // false once other software is chosen: a slow answer must not bring back its versions
    setVersions(null);
    setState(s => ({ ...s, version: '' }));
    axios.get(`/api/system/versions?type=${state.software}`)
      .then((res): string[] => (Array.isArray(res.data) ? res.data : (res.data.versions || [])))
      .catch(() => [])
      .then((v) => {
        if (!current) return;
        setVersions(v);
        setState(s => ({ ...s, version: v[0] ?? '' }));
      });
    return () => { current = false; };
  }, [state.software, versionTries]);

  // It can take minutes to make a server, so the panel is asked every second what it is doing.
  useEffect(() => {
    if (!creating) return;
    const timer = setInterval(() => {
      axios.get(`/api/servers/making?port=${port}`).then((res) => setMaking(res.data)).catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [creating]);

  // Each step starts at its top, with its heading focused so a keyboard or screen reader lands there.
  const pageRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownStepRef = useRef(currentStep);
  useEffect(() => {
    if (shownStepRef.current === currentStep) return;
    shownStepRef.current = currentStep;
    pageRef.current?.scrollIntoView({ block: 'start' });
    headingRef.current?.focus({ preventScroll: true });
  }, [currentStep]);

  /** Asks for something again. Its button goes away while that runs, so the keyboard waits at the heading. */
  const again = (ask: () => void) => () => {
    headingRef.current?.focus({ preventScroll: true });
    ask();
  };

  const updateState = (key: string, val: any) => {
    setState(prev => ({ ...prev, [key]: val }));
  };

  /** Says what is wrong and leads to it: to the field when it is in sight, otherwise to its step. */
  const refuse = (step: number, why: string, field?: string) => {
    if (why) toast.error(why);
    if (step !== currentStep) showStep(step);
    else if (field) document.getElementById(field)?.focus();
    return false;
  };

  const validateStep = async () => {
    // Each step looks at the earlier ones too: with the step marks one can walk past the one a mistake is in.
    if (!state.name.trim()) {
      setNameError(true);
      return refuse(0, currentStep > 0 ? "Give the server a name." : "", 'server-name'); // on its own step the field says so
    }

    if (currentStep >= 1) {
      if (cpuProblem) return refuse(1, cpuProblem, 'cpu-limit');
      if (!(state.disk >= 1)) return refuse(1, "The disk limit must be at least 1 GB.", 'disk-limit');
    }

    if (currentStep >= 2) {
      if (!port || port <= 0 || port > 65535) return refuse(2, "Enter a port between 1 and 65535.", 'server-port');
      if (portStatus === 'used') return refuse(2, portTaken, 'server-port');
    }

    if (currentStep === 2) {
      if (portStatus === 'checking') {
        // The button is disabled while the check runs; this is in case it is reached anyway.
        return false;
      }
      if (portStatus === 'error') return refuse(2, "The port could not be checked. Try again.", 'server-port');
    }

    if (currentStep >= 3 && !canRun(state.software)) return refuse(3, `${onlyInContainer(state.software)} Choose other software.`);
    if (currentStep >= 3 && !state.version) return refuse(3, "Choose a version.");
    return true;
  };

  const showStep = (n: number) => {
    setCurrentStep(n);
    setMaxVisited(Math.max(maxVisited, n));
  };

  const handleNext = async () => {
    const isValid = await validateStep();
    if (!isValid) return;
    if (currentStep < STEPS.length - 1) {
      showStep(currentStep + 1);
    } else {
      launch();
    }
  };

  const launch = async () => {
    if (deployed || creating) return;
    setCreating(true);
    updateState('port', Number(port)); // the suggestion moves on as soon as this server is in the list

    try {
      await axios.post("/api/servers", buildCreateServerPayload({ ...state, runtimeType, cpu, port: Number(port) }, user?.id));
      setDeployed(true);
      void refreshServers();
      toast.success(`${state.name.trim()} created.`);
      if (isOpen.current) navigate("/servers"); // whoever has gone on to another page stays there
    } catch (e: any) {
      setCreating(false);
      toast.error(e.response?.data?.error || "The server could not be created. Check the details and try again.");
    }
  };

  const isLastStep = currentStep === STEPS.length - 1;
  const busy = deployed || creating;
  const waitingFor = currentStep === 2 && portStatus === 'checking' ? 'Checking port'
    : currentStep >= 3 && !versions ? 'Loading versions'
    : '';
  const standalone = ['nodejs', 'python'].includes(state.software);
  const javaVersion = getJavaVersionForMinecraft(state.version, state.software);
  const diskTooLow = !(state.disk >= 1);
  // Whoever sets the server up can always own it, also when the other people did not load.
  const people = users?.length ? users : user ? [user] : [];
  const owner = people.find((u) => u.id === (state.owner || user?.id));

  const machineGb = Math.round((machine?.totalMemory ?? 0) / 1024 ** 3);
  const footprint = memoryFootprint(state.ram, machine?.totalMemory);
  const address = serverAddress({ ipAlias: state.ip, port: Number(port) }, window.location.hostname);
  const limit = addressLimit(address);

  const portError =
    portStatus === 'used' ? portTaken
    : portStatus === 'invalid' ? 'Enter a port between 1 and 65535.'
    : portStatus === 'error' ? <NotArrived text="The port could not be checked." onRetry={again(() => setPortTries((n) => n + 1))} />
    : undefined;

  /** What was chosen, under the step it was chosen in. */
  const review: { step: number; facts: [string, React.ReactNode][] }[] = [
    { step: 0, facts: [
      ['Description', state.desc.trim() || 'None'],
      ['Runs as', runtimeType === 'local' ? 'Local process (beta)' : 'Docker container'],
    ] },
    { step: 1, facts: [
      ['Memory', `${state.ram} GB${footprint === null ? '' : `, ${footprint}% of this machine`}`],
      ['CPU limit', `${cpu}%, ${state.auto ? 'set from memory' : 'set by you'}`],
      ['Disk limit', `${state.disk} GB`],
    ] },
    { step: 2, facts: [
      ['Port', port ? <span className="mono">{port}</span> : 'Not set'],
      ['Custom address', state.ip ? <span className="mono">{state.ip}</span> : 'None'],
      ['Owner', owner?.username ?? 'Not set'],
    ] },
    { step: 3, facts: [
      ['Software', softwareLabel(state.software)],
      ['Version', <span className="mono">{state.version === 'latest' ? 'Latest' : state.version || 'Not set'}</span>],
      ...(!standalone ? [['Java', `Java ${javaVersion}, chosen for this version`] as [string, React.ReactNode]] : []),
    ] },
  ];

  return (
    <div ref={pageRef} className="page page-narrow">
      <PageHeader title="Create server" description="Set up a new Minecraft server, or another app, in five short steps." />

      <div className="max-w-[760px]">
        <nav aria-label="Steps" className="@container mb-4">
          <ol className="flex flex-wrap items-center gap-y-2 text-[12.5px]">
            {STEPS.map((s, i) => {
              const isCurrent = i === currentStep;
              const isDone = i < maxVisited && !isCurrent;
              const canOpen = i <= maxVisited && !isCurrent && !busy;
              const marker = (
                <>
                  <span className={`step-mark num ${isCurrent ? 'is-current' : isDone ? 'is-done' : ''}`}>
                    {isDone ? <Check size={14} aria-label={`Step ${i + 1} done`} /> : i + 1}
                  </span>
                  <span className={isCurrent ? '' : 'sr-only @xl:not-sr-only'}>{s}</span>
                </>
              );
              return (
                <li key={s} className="flex items-center">
                  {i > 0 && <span className={`step-link ${i <= maxVisited ? 'is-done' : ''}`} aria-hidden="true" />}
                  {canOpen ? (
                    <button
                      type="button"
                      onClick={() => showStep(i)}
                      className="flex h-10 items-center gap-2 px-1.5 text-ink-muted hover:bg-white/8 hover:text-ink sm:h-8"
                    >
                      {marker}
                    </button>
                  ) : (
                    <span
                      className={`flex h-10 items-center gap-2 px-1.5 sm:h-8 ${isCurrent ? 'font-medium text-ink' : 'text-ink-faint'}`}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      {marker}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="panel">
          <div className="panel-header !py-3">
            <div>
              <h2 ref={headingRef} tabIndex={-1} className="section-title outline-none">{STEPS[currentStep]}</h2>
              <p className="mt-0.5 text-[13px] text-ink-muted">{STEP_INTRO[currentStep]}</p>
            </div>
          </div>

          {/* Step 1: name, description. Only the developer panel can also choose how it runs. */}
          {currentStep === 0 && (
            <>
            <StepScene art="plot">
              <h2>{state.name.trim() || 'New server'}</h2>
              <p>This plot is free. Your server's own island will stand here.</p>
            </StepScene>
            <div className="panel-body space-y-5">
              <Field
                label="Server name"
                htmlFor="server-name"
                hint="Shown in the server list and on the server's own page."
                error={nameError ? 'Give the server a name.' : undefined}
                className="max-w-[560px]"
              >
                <input
                  id="server-name"
                  type="text"
                  className={nameError ? '!border-bad' : ''}
                  placeholder="Friends survival"
                  aria-invalid={nameError || undefined}
                  value={state.name}
                  onChange={(e) => { updateState('name', e.target.value); setNameError(false); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleNext(); } }}
                />
              </Field>

              <Field
                label="Description"
                htmlFor="server-description"
                hint="Optional, up to 300 characters. Shown under the name in the server list."
                className="max-w-[560px]"
              >
                <textarea
                  id="server-description"
                  placeholder="Who or what this server is for"
                  value={state.desc}
                  onChange={(e) => updateState('desc', e.target.value)}
                />
              </Field>

              {isDevPanel && (
                <div>
                  <p className="field-label" id="runtime-label">How it runs</p>
                  <div role="group" aria-labelledby="runtime-label" className="grid gap-2 sm:grid-cols-2">
                    {RUNTIMES.map((r) => (
                      <Choice
                        key={r.id}
                        art={r.art}
                        name={r.name}
                        text={r.desc}
                        tag={r.beta ? 'Beta' : undefined}
                        selected={runtimeType === r.id}
                        onSelect={() => updateState('runtimeType', r.id)}
                      />
                    ))}
                  </div>
                  <p className="field-hint">The developer panel lets you choose this for each server.</p>
                </div>
              )}
            </div>
            </>
          )}

          {/* Step 2: memory, CPU, disk */}
          {currentStep === 1 && (
            <div className="panel-body space-y-5">
              <div>
                <p className="field-label" id="memory-label">Memory</p>
                <div role="group" aria-labelledby="memory-label" className="grid grid-cols-3 gap-2 sm:grid-cols-9">
                  {RAM.map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={v === state.ram}
                      onClick={() => updateState('ram', v)}
                      className="choice num h-10 !text-center"
                    >
                      {v} GB
                    </button>
                  ))}
                </div>
                <div className="well mt-3 flex items-center gap-4 px-4 py-3">
                  <Thing name="machine" size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] text-ink">{state.ram} GB {RAM_SUITS[state.ram] ?? 'is more than most servers ever use'}.</p>
                    {footprint !== null && (
                      <>
                        <Meter value={footprint} className="mt-2.5" label="Share of this machine's memory" />
                        {footprint > 100 ? (
                          <p className="field-error">That is more than the {machineGb} GB this machine has. The server may stop when the memory runs out.</p>
                        ) : (
                          <p className="field-hint num">It may use up to {footprint}% of the {machineGb} GB this machine has.</p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  label="CPU limit"
                  htmlFor="cpu-limit"
                  error={cpuProblem}
                  hint={
                    state.auto
                      ? `100% is one full CPU core. Set to suit ${state.ram} GB of memory; type a number to choose your own.`
                      : '100% is one full CPU core, so 200% is two. At least 25%.'
                  }
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="relative w-[130px]">
                      <input
                        id="cpu-limit"
                        type="number"
                        min="25"
                        className="num !pr-8"
                        value={cpu}
                        onChange={(e) => { updateState('cpu', Number(e.target.value)); updateState('auto', false); }}
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[12.5px] text-ink-faint">%</span>
                    </div>
                    <label className="flex min-h-[var(--tall)] items-center gap-2 text-[12.5px] text-ink-muted">
                      <Toggle checked={state.auto} onChange={() => setState((s) => ({ ...s, auto: !s.auto, cpu }))} label="Set the CPU limit from the memory size" />
                      Set from memory
                    </label>
                  </div>
                </Field>

                <Field
                  label="Disk limit"
                  htmlFor="disk-limit"
                  error={diskTooLow ? 'The disk limit must be at least 1 GB.' : undefined}
                  hint="Space for the server's files. At least 1 GB."
                >
                  <div className="relative w-[130px]">
                    <input
                      id="disk-limit"
                      type="number"
                      min="1"
                      className="num !pr-10"
                      value={state.disk}
                      onChange={(e) => updateState('disk', Number(e.target.value))}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[12.5px] text-ink-faint">GB</span>
                  </div>
                </Field>
              </div>
            </div>
          )}

          {/* Step 3: port, address, owner */}
          {currentStep === 2 && (
            <>
            <StepScene art="signpost">
              <p className="!mt-0">{limit ? 'The address will be' : 'Players will join at'}</p>
              <h2 className="mono">
                {address ? <>{address.slice(0, address.lastIndexOf(':'))}<wbr />{address.slice(address.lastIndexOf(':'))}</> : 'No port yet'}
              </h2>
              <p>
                {limit ? `${limit}. To let others join, enter a domain name or a public address under Custom address.` : 'This is what they type in Minecraft to find the server.'}
              </p>
            </StepScene>
            <div className="panel-body space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  label="Port"
                  htmlFor="server-port"
                  error={portError}
                  hint="The number after the colon. It tells servers on the same machine apart. Not sure? Keep this one."
                >
                  <div className="flex items-center gap-3">
                    <input
                      id="server-port"
                      type="number"
                      className={`mono !w-[130px] ${portError ? '!border-bad' : ''}`}
                      placeholder="25565"
                      aria-invalid={portError ? true : undefined}
                      value={port || ''}
                      onChange={e => updateState('port', e.target.value ? Number(e.target.value) : '')}
                    />
                    <span role="status">
                      {portStatus === 'checking' && <span className="tag"><Lamp tone="busy" /> Checking</span>}
                      {portStatus === 'available' && <span className="tag tag-ok"><Lamp tone="ok" /> Free</span>}
                      {portStatus === 'used' && <span className="tag tag-bad"><Lamp tone="bad" /> Taken</span>}
                    </span>
                  </div>
                </Field>

                <Field
                  label="Custom address"
                  htmlFor="server-address"
                  hint="Optional. A domain name you have pointed at this machine. The panel shows it as the server's address."
                >
                  <input
                    id="server-address"
                    type="text"
                    className="mono"
                    placeholder="play.example.com"
                    value={state.ip}
                    onChange={e => updateState('ip', e.target.value)}
                  />
                </Field>

                <Field
                  label="Owner"
                  error={users?.length === 0 ? <NotArrived text="Other people could not be loaded." onRetry={again(loadUsers)} /> : undefined}
                  hint="The person this server belongs to. They can open and manage it."
                >
                  <SearchableDropdown
                    label="Owner"
                    value={owner?.id ?? ''}
                    options={people.map(u => ({ value: u.id, label: `${u.username} (${u.role})` }))}
                    onChange={(v: string) => updateState('owner', v)}
                    placeholder="Choose an owner"
                    searchPlaceholder="Find a person"
                  />
                </Field>

              </div>
            </div>
            </>
          )}

          {/* Step 4: software and version. Side by side, tiles in the same row are equally high. */}
          {currentStep === 3 && (
            <div className="panel-body space-y-5">
              <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
                {SOFTWARE_GROUPS.map((group, i) => (
                  <div
                    key={group.id}
                    role="group"
                    aria-labelledby={`software-${group.id}`}
                    className={`grid content-start gap-2 sm:grid-rows-subgrid ${group.software.length > 2 ? 'sm:row-span-5' : group.software.length > 1 ? 'sm:row-span-3' : 'sm:col-span-2 sm:row-span-2'} ${i > 0 ? 'mt-3' : ''} ${i < 2 ? 'sm:mt-0' : ''}`}
                  >
                    <div>
                      <h3 id={`software-${group.id}`} className="text-[13.5px] font-semibold text-ink">{group.name}</h3>
                      <p className="mt-0.5 text-[12.5px] leading-snug text-ink-muted">
                        {group.desc}{group.id === 'mods' && !canRun('forge') && ' Quilt, NeoForge and Forge only run in a Docker container, so they are left out here.'}
                      </p>
                    </div>
                    {group.software.filter((s) => canRun(s.id)).map((s) => (
                      <Choice key={s.id} art={<SoftwareIcon type={s.id} size={44} />} name={s.name} text={s.desc} selected={state.software === s.id} onSelect={() => updateState('software', s.id)} />
                    ))}
                  </div>
                ))}
              </div>

              {standalone && (
                <div className="callout callout-info">
                  <Info />
                  <span>
                    <strong>This will not be a Minecraft server.</strong> The Minecraft tools are left out. Upload your code, for
                    example <code className="mono text-ink">index.js</code> or <code className="mono text-ink">main.py</code>, in Files, then start it from the Console.
                  </span>
                </div>
              )}

              <Field
                label={standalone ? 'Runtime version' : 'Version'}
                error={versions?.length === 0 ? <NotArrived text="The versions could not be loaded." onRetry={again(() => setVersionTries((n) => n + 1))} /> : undefined}
                hint={standalone ? undefined : state.version ? `The panel will use Java ${javaVersion} for this version.` : 'The panel chooses the right Java for it.'}
                className="max-w-[560px]"
              >
                <CategorizedVersionDropdown
                  label="Version"
                  value={state.version}
                  onChange={(v: string) => updateState('version', v)}
                  versions={versions ?? []}
                  software={state.software}
                  disabled={!versions?.length}
                  placeholder={!versions ? 'Loading versions' : versions.length ? 'Choose a version' : 'Not loaded'}
                />
              </Field>
            </div>
          )}

          {/* Step 5: review */}
          {currentStep === 4 && (
            <>
              <StepScene art="plot">
                <h2>{state.name.trim()}</h2>
                <p>{softwareLabel(state.software, state.version)}<br /><span className="mono break-words">{address}</span></p>
              </StepScene>
              <div className="grid gap-3 p-4 sm:grid-cols-2">
                {review.map(({ step, facts }) => (
                  <section key={step} className="well">
                    <div className="flex items-center justify-between gap-3 border-b border-line py-1 pl-3.5 pr-1">
                      <h3 className="text-[13px] font-semibold text-ink">{STEPS[step]}</h3>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => showStep(step)} disabled={busy} aria-label={`Change ${STEPS[step].toLowerCase()}`}>Change</button>
                    </div>
                    <dl className="px-3.5 py-2">
                      {facts.map(([term, value]) => (
                        <div key={term} className="flex gap-3 py-1 text-[13px]">
                          <dt className="w-[104px] shrink-0 text-ink-muted">{term}</dt>
                          <dd className="num min-w-0 flex-1 break-words text-ink">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ))}
              </div>
              {creating && (
                <div className="border-t border-line px-4 py-3">
                  <p className="num text-[13px] text-ink">
                    <span role="status">{making?.step || 'Creating the server'}</span>
                    {making?.percent !== undefined && <span aria-hidden="true">, {making.percent} %</span>}
                  </p>
                  {making?.percent !== undefined && <Meter value={making.percent} tone="accent" className="mt-2" label="Downloaded" />}
                  <p className="field-hint">The first server of its kind takes a few minutes. What it downloads is kept, so the next one is quicker.</p>
                </div>
              )}
            </>
          )}

          <div className="panel-footer !justify-between">
            {currentStep === 0 ? (
              <Link to="/servers" className="btn btn-ghost">Cancel</Link>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => showStep(currentStep - 1)}
                disabled={busy}
              >
                Back
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={handleNext} disabled={busy || Boolean(waitingFor)}>
              {(creating || waitingFor) && <Spinner />}
              {waitingFor || (isLastStep ? (creating ? 'Creating server' : 'Create server') : 'Continue')}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
