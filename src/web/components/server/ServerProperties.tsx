import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { Info, Save, Search } from "lucide-react";
import { FileIcon, SoftwareIcon, Thing } from "../../art/Pictures";
import { useAuth } from "../../context/AuthContext";
import { useServers } from "../../hooks/usePanelData";
import {
  MOTD_COLOURS, changedKeys, motdFromFile, motdLines, motdToFile, numberProblem, parseProperties, ruleInstead, serializeProperties, valueOf,
  type Properties,
} from "../../../shared/serverProperties";
import { EmptyState, Loading, NotLoaded, Spinner, Toggle, isRunning, toast } from "../ui";

interface CommonProperty {
  key: string;
  type: "message" | "number" | "slider" | "choice" | "switch";
  label: string;
  hint: string;
  options?: string[];
  /** The smallest and the largest number the panel lets through. */
  range?: [least: number, most: number];
  /** Other words people look for it by. */
  also?: string;
}

const GROUPS: { title: string; text: string; art: React.ReactNode; settings: CommonProperty[] }[] = [
  {
    title: "In the server list",
    text: "What players see in their game before they join.",
    art: <FileIcon name="welcome.png" isFolder={false} size={40} />,
    settings: [
      { key: "motd", type: "message", label: "Message", hint: "The text beside the server's name. Write \\n where a second line starts, and press a colour to use it from the cursor on.", also: "server list message title description colour" },
      { key: "max-players", type: "number", label: "Player limit", hint: "The most players that can be online at once.", range: [1, 100000], also: "number of players slots" },
    ],
  },
  {
    title: "How it plays",
    text: "The rules of the game for everybody on the server.",
    art: <Thing name="overworld" size={40} />,
    settings: [
      { key: "gamemode", type: "choice", label: "Game mode", hint: "The mode players start in.", options: ["survival", "creative", "adventure", "spectator"], also: "gamemode" },
      { key: "difficulty", type: "choice", label: "Difficulty", hint: "How dangerous monsters and hunger are. Peaceful has no monsters.", options: ["peaceful", "easy", "normal", "hard"], also: "mobs" },
      { key: "pvp", type: "switch", label: "PvP", hint: "Players can hurt each other.", also: "fight damage" },
      { key: "hardcore", type: "switch", label: "Hardcore", hint: "A player who dies cannot come back and can only watch." },
      { key: "allow-flight", type: "switch", label: "Allow flight", hint: "Players are not kicked for flying in survival, which some mods and plugins let them do.", also: "fly" },
    ],
  },
  {
    title: "Behind the scenes",
    text: "Who is let in, and how much work the machine has.",
    art: <Thing name="machine" size={40} />,
    settings: [
      { key: "online-mode", type: "switch", label: "Online mode", hint: "Checks each player's account with Minecraft's sign-in servers. Turn it off only behind a proxy, or to let in players without a paid account.", also: "cracked offline" },
      { key: "enable-command-block", type: "switch", label: "Command blocks", hint: "Command blocks placed in the world can run." },
      { key: "view-distance", type: "slider", label: "View distance", hint: "How far each player can see, in chunks of 16 blocks. A lower number is easier on the machine.", range: [3, 32], also: "render lag" },
    ],
  },
];
const COMMON = new Map(GROUPS.flatMap((group) => group.settings).map((setting) => [setting.key, setting]));

// Several settings changed in one press. Nothing is written until the changes are saved.
const PRESETS: { label: string; title: string; patch: Properties }[] = [
  { label: "Lighter load", title: "Sets view distance to 8, simulation distance to 6 and entity range to 80%.", patch: { "view-distance": "8", "simulation-distance": "6", "entity-broadcast-range-percentage": "80" } },
  { label: "Offline mode", title: "Turns online mode off.", patch: { "online-mode": "false" } },
  { label: "Online mode", title: "Turns online mode on.", patch: { "online-mode": "true" } },
  { label: "Command blocks on", title: "Lets command blocks run.", patch: { "enable-command-block": "true" } },
];

const sentence = (word: string) => word[0].toUpperCase() + word.slice(1);

/** The server's line as the game draws it in its list. */
function ListPreview({ name, message, limit }: { name: string; message: string; limit: string }) {
  return (
    <div className="scene border-b border-line px-4 py-6 sm:px-8 sm:py-8" style={{ "--look": "34%" } as React.CSSProperties} aria-hidden="true">
      <div className="relative mx-auto flex max-w-[600px] items-center gap-3 bg-black/75 p-2.5 font-mono text-[13px] leading-[1.45] text-[#a8a8a8] shadow-[0_0_0_var(--t)_rgb(214_221_235/0.6)]">
        <SoftwareIcon size={52} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-white">{name}</span>
            <span className="num shrink-0">0/{limit}</span>
            <span className="flex shrink-0 items-end gap-0.5">
              {[4, 6, 8, 10, 12].map((height) => <span key={height} className="w-[3px] bg-[#55ff55]" style={{ height }} />)}
            </span>
          </p>
          {motdLines(message).map((pieces, i) => (
            <p key={i} className="min-h-[1.45em] truncate whitespace-pre">
              {pieces.map((piece, j) => (
                <span
                  key={j}
                  className={`${piece.bold ? "font-bold" : ""} ${piece.italic ? "italic" : ""} ${piece.underline ? "underline" : ""} ${piece.strike ? "line-through" : ""}`}
                  style={{ color: piece.color || undefined }}
                >
                  {piece.text}
                </span>
              ))}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The colours that can be read on the game's dark list. */
const CHIPS = ["f", "7", "e", "6", "c", "d", "9", "b", "a"];

function MessageBox({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const box = useRef<HTMLInputElement>(null);
  const typed = motdFromFile(value);
  const paint = (code: string) => {
    const at = box.current?.selectionStart ?? typed.length;
    onChange(motdToFile(`${typed.slice(0, at)}§${code}${typed.slice(at)}`));
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at + 2, at + 2);
    });
  };
  return (
    <div className="w-full">
      <input ref={box} id={id} type="text" value={typed} onChange={(e) => onChange(motdToFile(e.target.value))} spellCheck={false} autoComplete="off" className="font-mono" />
      <div className="-ml-1.5 mt-1.5 flex flex-wrap" role="group" aria-label="Colours">
        {CHIPS.map((code) => (
          <button key={code} type="button" onClick={() => paint(code)} className="btn-ghost p-[7px] max-sm:p-[11px]" title={MOTD_COLOURS[code].name} aria-label={`${MOTD_COLOURS[code].name} from the cursor on`}>
            <span className="glass-chip block" style={{ backgroundColor: MOTD_COLOURS[code].hex }} />
          </button>
        ))}
      </div>
    </div>
  );
}

function Setting({ setting, value, changed, onChange }: { setting: CommonProperty; value: string; changed: boolean; onChange: (value: string) => void; key?: React.Key }) {
  const { key, type, label, hint, options = [], range = [0, 0] } = setting;
  const id = `prop-${key}`;
  const problem = type === "number" ? numberProblem(value, ...range) : "";
  return (
    <div className={`row gap-x-6 gap-y-2.5 !py-3.5 ${type === "switch" ? "" : "flex-wrap"} ${changed ? "unsaved" : ""}`}>
      <div className={`min-w-0 ${type === "message" ? "basis-full" : type === "switch" ? "flex-1" : "flex-1 basis-[240px]"}`}>
        <p className="flex flex-wrap items-baseline gap-x-2.5">
          <label htmlFor={type === "choice" ? undefined : id} className="text-[13.5px] font-medium text-ink">{label}</label>
          <code className="mono text-[12px] text-ink-faint">{key}</code>
          {changed && <span className="sr-only">Not saved yet</span>}
        </p>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">{hint}</p>
      </div>

      {type === "message" && <MessageBox id={id} value={value} onChange={onChange} />}

      {type === "switch" && <Toggle id={id} label={label} checked={value === "true"} onChange={(on) => onChange(String(on))} />}

      {type === "choice" && (
        <div className="grid w-full grid-cols-2 gap-2.5 sm:w-[384px] sm:grid-cols-4" role="group" aria-label={label}>
          {options.map((option) => (
            <button key={option} type="button" aria-pressed={value.toLowerCase() === option} onClick={() => onChange(option)} className="choice h-10 px-1 !text-center sm:h-9">
              {sentence(option)}
            </button>
          ))}
        </div>
      )}

      {type === "number" && (
        <div className="w-full sm:w-[260px]">
          <input id={id} type="number" inputMode="numeric" min={range[0]} max={range[1]} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={Boolean(problem)} className="num" />
          {problem && <p className="field-error">{problem}</p>}
        </div>
      )}

      {type === "slider" && (
        <div className="flex w-full items-center gap-4 sm:w-[260px]">
          <input id={id} type="range" min={range[0]} max={range[1]} value={value} onChange={(e) => onChange(e.target.value)} aria-valuetext={`${value} chunks`} className="min-w-0 flex-1" />
          <span className="num shrink-0 text-[13px] text-ink">{value} chunks</span>
        </div>
      )}
    </div>
  );
}

/** In place of a switch that would do nothing: the game keeps this with the world, where only the console reaches it. */
function MovedSetting({ setting, rule, serverId, inFile }: { setting: CommonProperty; rule: string; serverId: string; inFile: boolean; key?: React.Key }) {
  return (
    <div className="row flex-wrap gap-x-6 gap-y-2.5 !py-3.5">
      <div className="min-w-0 flex-1 basis-[240px]">
        <p className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-[13.5px] font-medium text-ink">{setting.label}</span>
          <span className="text-[12px] text-ink-faint">A rule of the world since 1.21.9</span>
        </p>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          {setting.hint} It is on from the start. To turn it off, send <code className="mono text-ink">gamerule {rule} false</code> in the console while the server runs.
          {inFile && " The game no longer reads the line in this file."}
        </p>
      </div>
      <Link to={`/servers/${serverId}`} className="btn btn-secondary btn-sm shrink-0 max-sm:h-10 max-sm:w-full">Open console</Link>
    </div>
  );
}

// Changes not saved yet, by person and server, so that a look at another section does not lose them.
const unsaved = new Map<string, Properties>();

export default function ServerProperties({ serverId }: { serverId: string }) {
  const { servers } = useServers();
  const { user } = useAuth();
  const place = `${user?.id}/${serverId}`;
  const server = servers.find((s) => s.id === serverId);
  const running = isRunning(server?.status);
  const [file, setFile] = useState<string | null>(null);
  const [edits, setEdits] = useState<Properties>(() => unsaved.get(place) ?? {});
  const [failure, setFailure] = useState<unknown>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const readFile = async (): Promise<string | null> => {
    const { data } = await axios.get(`/api/servers/${serverId}/files?path=server.properties`);
    return data.isFile ? data.content : null;
  };

  const loadProperties = async () => {
    try {
      setLoading(true);
      setFile(await readFile());
      setFailure(null);
    } catch (e) {
      setFailure(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProperties();
  }, [serverId]);

  const saved = parseProperties(file ?? "");
  const ruleFor = (key: string) => ruleInstead(key, server?.version || "latest");
  // A server that has never started only has the few lines the panel wrote.
  const incomplete = [...COMMON.keys()].some((key) => !(key in saved) && !ruleFor(key));
  const now = { ...saved, ...edits };
  const changed = changedKeys(saved, edits);

  useEffect(() => {
    if (changed.length === 0) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [changed.length === 0]);

  const keep = (next: Properties) => {
    setEdits(next);
    unsaved.set(place, next);
  };
  const change = (patch: Properties) => keep({ ...edits, ...patch });

  const handleSave = async () => {
    const sent = Object.fromEntries(changed.map((key) => [key, edits[key]]));
    try {
      setIsSaving(true);
      // Read again first: the game writes to this file too, when it starts.
      const next = serializeProperties((await readFile()) ?? "", sent);
      await axios.post(`/api/servers/${serverId}/files/save`, { filePath: "server.properties", content: next });
      setFile(next);
      // What was changed meanwhile is still to be saved.
      keep(Object.fromEntries(Object.entries(unsaved.get(place) ?? {}).filter(([key, value]) => value !== sent[key])));
      toast.success(running ? "Changes saved. Restart the server to use them." : "Changes saved. They take effect when the server starts.");
    } catch (e) {
      toast.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) {
    return <Loading className="flex-1" label="Loading the server's settings" />;
  }

  const heading = (
    <div className="mb-5">
      <h2 className="section-title">Properties</h2>
      <p className="mt-1 text-[13px] text-ink-muted">
        The game's own settings, kept in <code className="mono text-ink">server.properties</code>. The server reads them when it starts.
      </p>
    </div>
  );

  if (failure) {
    return (
      <div className="page">
        {heading}
        <div className="panel max-w-[860px]">
          <NotLoaded title="The properties could not be loaded" error={failure} onRetry={loadProperties} />
        </div>
      </div>
    );
  }

  if (file === null) {
    return (
      <div className="page">
        {heading}
        <div className="panel max-w-[860px]">
          <EmptyState
            art="workbench"
            title="No server.properties file yet"
            text="The server writes this file the first time it starts. Start the server once, then come back here to change its settings."
          />
        </div>
      </div>
    );
  }

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const groups = GROUPS
    .map((group) => ({ ...group, settings: group.settings.filter((s) => matches([s.label, s.key, s.hint, s.also, ...(s.options ?? [])].join(" "))) }))
    .filter((group) => group.settings.length > 0);
  const others = Object.keys(now).filter((key) => !COMMON.has(key) && matches(`${key} ${key.replace(/[-.]/g, " ")}`));
  const cannotSave = changed.some((key) => COMMON.get(key)?.type === "number" && numberProblem(edits[key], ...COMMON.get(key)!.range!));

  return (
    <div className="page">
      {heading}

      <div className="max-w-[860px]">
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="field-icon w-full sm:w-72">
            <Search />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find a setting"
              aria-label="Find a setting"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] text-ink-muted">Presets</span>
            {PRESETS.filter((preset) => !Object.keys(preset.patch).some(ruleFor)).map((preset) => (
              <button key={preset.label} type="button" onClick={() => change(preset.patch)} className="btn btn-secondary btn-sm" title={preset.title}>
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {incomplete && (
          <div className="callout callout-info mb-5">
            <Info />
            <span>The game adds to this file the first time the server starts. What is not in it yet is shown here the way the game sets it.</span>
          </div>
        )}

        {groups.length === 0 && others.length === 0 ? (
          <div className="panel">
            <EmptyState
              art="signpost"
              title="No setting matches"
              text={incomplete ? "The game adds the rest of its settings the first time the server starts. Then you find them here too." : "Try part of its name, such as spawn or port."}
              action={<button type="button" className="btn btn-secondary" onClick={() => setSearch("")}>Show all settings</button>}
            />
          </div>
        ) : (
          // The margin keeps what the keyboard reaches clear of the bar at the foot.
          <div className="space-y-5 [&_:is(input,button)]:scroll-mb-40">
            {groups.map((group) => (
              <section key={group.title} className="panel">
                <div className="panel-header !justify-start !py-2">
                  {group.art}
                  <div className="min-w-0">
                    <h3 className="section-title">{group.title}</h3>
                    <p className="mt-0.5 text-[12.5px] text-ink-muted">{group.text}</p>
                  </div>
                </div>
                {group.settings[0].type === "message" && (
                  <ListPreview name={server?.name ?? "Minecraft Server"} message={valueOf(now, "motd")} limit={valueOf(now, "max-players")} />
                )}
                {group.settings.map((setting) => ruleFor(setting.key) ? (
                  <MovedSetting key={setting.key} setting={setting} rule={ruleFor(setting.key)} serverId={serverId} inFile={setting.key in saved} />
                ) : (
                  <Setting
                    key={setting.key}
                    setting={setting}
                    value={valueOf(now, setting.key)}
                    changed={changed.includes(setting.key)}
                    onChange={(value) => change({ [setting.key]: value })}
                  />
                ))}
              </section>
            ))}

            {others.length > 0 && (
              <section className="panel">
                <div className="panel-header !justify-start !py-2">
                  <FileIcon name="server.properties" isFolder={false} size={40} />
                  <div className="min-w-0">
                    <h3 className="section-title">All other settings</h3>
                    <p className="mt-0.5 text-[12.5px] text-ink-muted">Every other line in the file, under the name the game gives it.</p>
                  </div>
                </div>
                {others.map((key) => {
                  const id = `prop-${key}`;
                  return (
                    <div key={key} className={`row flex-wrap gap-x-6 gap-y-1.5 !py-2 ${changed.includes(key) ? "unsaved" : ""}`}>
                      <label htmlFor={id} className="mono min-w-0 flex-1 basis-[200px] break-all text-[12.5px] text-ink-muted">{key}</label>
                      {/* By what the file says, so that a box does not turn into a switch while somebody types in it. */}
                      {ruleFor(key) ? (
                        <p className="w-full text-[12.5px] text-ink-muted sm:w-[320px]">The game no longer reads this line. It is the rule <code className="mono break-all text-ink">{ruleFor(key)}</code> of the world now.</p>
                      ) : saved[key] === "true" || saved[key] === "false" ? (
                        <Toggle id={id} label={key} checked={now[key] === "true"} onChange={(on) => change({ [key]: String(on) })} />
                      ) : (
                        <div className="w-full shrink-0 sm:w-[320px]">
                          <input
                            id={id}
                            type="text"
                            value={now[key]}
                            onChange={(e) => change({ [key]: e.target.value })}
                            spellCheck={false}
                            autoComplete="off"
                            className="font-mono"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            )}
          </div>
        )}

        {/* Stays in view while the list scrolls, for as long as there is something to save. */}
        {changed.length > 0 && (
          <div className="panel panel-float sticky bottom-3 z-10 mt-5 flex animate-rise flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
            <span className="lamp lamp-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1" role="status">
              <p className="text-[13.5px] font-medium text-ink">{changed.length === 1 ? "1 change" : `${changed.length} changes`} not saved yet</p>
              <p className="truncate text-[12.5px] text-ink-muted">{changed.map((key) => COMMON.get(key)?.label ?? key).join(", ")}</p>
            </div>
            <div className="flex gap-2.5 max-sm:w-full max-sm:*:flex-1">
              <button type="button" onClick={() => keep({})} disabled={isSaving} className="btn btn-secondary">Undo</button>
              <button type="button" onClick={handleSave} disabled={isSaving || cannotSave} className="btn btn-primary">
                {isSaving ? <Spinner /> : <Save />}
                Save changes
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
