import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { HardDrive, LayoutGrid, Plus, Server, Upload } from "lucide-react";
import { useSettings } from "../../context/SettingsContext";
import { lightPicture } from "../../lib/lightPicture";
import { ServerScene } from "../../art/Pictures";
import { LogoMark } from "../brand/Logo";
import { Field, Spinner, StatusTag, toast } from "../ui";

/** The accent colours an owner can choose. The stylesheet has a matching `data-theme` for each name. */
const ACCENTS = [
  { name: "lantern", label: "Lantern" },
  { name: "redstone", label: "Redstone" },
  { name: "lapis", label: "Lapis" },
  { name: "emerald", label: "Emerald" },
  { name: "quartz", label: "Quartz" },
];

/** The panel's own views, for behind every page. See backgroundOf for how one is saved. */
const VIEWS = [
  { name: "", label: "Sea of cloud" },
  { name: "village", label: "Village" },
  { name: "castle", label: "Castle" },
];

/**
 * The panel in small, made of the same parts as the real one, so a colour or a view can be looked at before it
 * is chosen for everybody.
 */
function Miniature({ accent, view, picture, blur, name, logo }: { accent: string; view: string; picture: string; blur: number; name: string; logo: string }) {
  return (
    <div className="mini" data-theme={accent} aria-hidden="true">
      {picture ? (
        <div className="view" style={{ backgroundImage: `linear-gradient(rgb(7 10 20 / 0.62) 0 0), url("${picture}")`, filter: `blur(${blur}px)` }} />
      ) : (
        <div className="view" data-view={view || undefined} />
      )}
      <div className="frame-menu shrink-0 max-md:hidden">
        <div className="frame-menu-head flex h-14 shrink-0 items-center gap-2.5 pl-4">
          {logo ? <img src={logo} alt="" className="h-[26px] w-[26px] object-contain" /> : <LogoMark size={26} />}
          <span className="truncate text-[17px] font-semibold tracking-[-0.02em] text-ink">{name}</span>
        </div>
        <div className="frame-nav">
          <div className="frame-group space-y-0.5">
            <span className="nav-item is-active"><span><LayoutGrid size={16} /></span>Overview</span>
            <span className="nav-item"><Server size={16} />Servers</span>
            <span className="nav-item"><HardDrive size={16} />Machine</span>
          </div>
          <div className="frame-wall" />
        </div>
      </div>
      <div className="mini-page">
        <div className="frame-bar flex h-14 shrink-0 items-center gap-3 px-5 text-[13.5px] font-medium text-ink">
          <span className="md:hidden">{logo ? <img src={logo} alt="" className="h-[26px] w-[26px] object-contain" /> : <LogoMark size={26} />}</span>
          Overview
        </div>
        <div className="flex items-start gap-6 p-8">
          <div className="panel is-alive w-[250px] shrink-0">
            <ServerScene server={{ id: "miniature", island: "windmill" }} lit className="h-[190px] border-b border-line" />
            <div className="lamplit p-4">
              <p className="text-[15px] font-semibold text-ink">Survival</p>
              <div className="mt-3 flex items-center justify-between"><StatusTag status="online" /><span className="switch" role="presentation" aria-checked="true" /></div>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="page-title">Overview</p>
            <p className="mt-1.5 text-[13.5px] text-ink">One server is running.</p>
            <span className="btn btn-primary mt-5"><Plus /> New server</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Appearance() {
  const { theme, panelName, panelLogo, panelView, panelBackgroundImage, panelBackgroundBlur, saveSettings } = useSettings();
  /** The colour or view the mouse or the keyboard is on, shown in the miniature before it is chosen. */
  const [lookingAt, setLookingAt] = useState<{ accent?: string; view?: string } | null>(null);
  const [blur, setBlur] = useState(panelBackgroundBlur);
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setBlur(panelBackgroundBlur), [panelBackgroundBlur]);

  const save = async (change: Record<string, unknown>): Promise<boolean> => {
    setSaving(true);
    const saved = await saveSettings(change).then(() => true, (error) => { toast.error(error); return false; });
    setSaving(false);
    return saved;
  };
  const saveBlur = () => { if (blur !== panelBackgroundBlur) void save({ panelBackgroundBlur: blur }); };
  const useAddress = async () => { if (await save({ panelBackgroundImage: address.trim() })) setAddress(""); };

  const choosePicture = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = "";
    if (!chosen) return;
    setSaving(true);
    const picture = await lightPicture(chosen).catch(() => "");
    if (picture) await save({ panelBackgroundImage: picture });
    else toast.error("This file could not be opened as a picture. Choose a PNG, JPG or WebP file.");
    setSaving(false);
  };

  return (
    <section className="panel">
      <Miniature
        accent={lookingAt?.accent ?? theme}
        view={lookingAt?.view ?? panelView}
        picture={lookingAt?.view === undefined ? panelBackgroundImage : ""}
        blur={blur}
        name={panelName}
        logo={panelLogo}
      />
      <div className="panel-body space-y-7" onMouseLeave={() => setLookingAt(null)}>
        <div>
          <h2 id="accent-label" className="section-title">Accent colour</h2>
          <p className="mt-1 text-[13px] text-ink-muted">
            The colour of the lantern, of the main button on each page and of whatever is selected. It changes for everyone as soon as you pick one.
          </p>
          <div role="group" aria-labelledby="accent-label" className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
            {ACCENTS.map((accent) => (
              <button
                key={accent.name}
                type="button"
                aria-pressed={theme === accent.name}
                data-theme={accent.name}
                onClick={() => save({ theme: accent.name })}
                onMouseEnter={() => setLookingAt({ accent: accent.name })}
                onFocus={() => setLookingAt({ accent: accent.name })}
                onBlur={() => setLookingAt(null)}
                className="choice pane"
              >
                <span aria-hidden="true" />
                {accent.label}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-line pt-6">
          <div className="flex items-center justify-between gap-3">
            <h2 id="background-label" className="section-title">Background</h2>
            {saving && <span className="flex items-center gap-2 text-[12.5px] text-ink-muted"><Spinner /> Saving</span>}
          </div>
          <p className="mt-1 text-[13px] text-ink-muted">
            What lies behind every page, for everyone.{panelBackgroundImage ? " Choosing one of the panel's own views takes your picture away." : ""}
          </p>
          <div role="group" aria-labelledby="background-label" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {VIEWS.map((view) => (
              <button
                key={view.name}
                type="button"
                aria-pressed={!panelBackgroundImage && panelView === view.name}
                disabled={saving}
                onClick={() => save({ panelBackgroundImage: view.name && `view:${view.name}` })}
                onMouseEnter={() => setLookingAt({ view: view.name })}
                onFocus={() => setLookingAt({ view: view.name })}
                onBlur={() => setLookingAt(null)}
                className="choice p-1.5 pb-2.5"
              >
                <span className="view mb-2 block aspect-[16/10]" data-view={view.name || undefined} aria-hidden="true" />
                <span className="px-1">{view.label}</span>
              </button>
            ))}
            <button
              type="button"
              aria-pressed={Boolean(panelBackgroundImage)}
              title={panelBackgroundImage ? "Choose another picture from this device" : "Upload a picture from this device"}
              disabled={saving}
              onClick={() => file.current?.click()}
              className="choice p-1.5 pb-2.5"
            >
              <span className="mb-2 flex aspect-[16/10] items-center justify-center bg-sunken bg-cover bg-center" style={panelBackgroundImage ? { backgroundImage: `url("${panelBackgroundImage}")` } : undefined} aria-hidden="true">
                {!panelBackgroundImage && <Upload size={20} />}
              </span>
              <span className="px-1">Your own</span>
            </button>
            <input type="file" accept="image/*" className="hidden" ref={file} onChange={choosePicture} />
          </div>
        </div>

        {panelBackgroundImage && (
          <div className="max-w-[560px]">
            <div className="flex items-baseline justify-between gap-3">
              <label className="field-label" htmlFor="background-blur">Blur</label>
              <span className="num text-[12.5px] text-ink-muted">
                {blur === 0 ? "None, the picture stays sharp" : `${blur} px, ${blur > 20 ? "heavy" : "soft"}`}
              </span>
            </div>
            <input
              id="background-blur"
              type="range"
              min="0"
              max="50"
              value={blur}
              onChange={(e) => setBlur(Number(e.target.value))}
              onPointerUp={saveBlur}
              onKeyUp={saveBlur}
              className="w-full"
            />
            <p className="field-hint">A blurred picture keeps the words in front of it easy to read. Saved when you let go of the slider.</p>
          </div>
        )}

        <Field label="Or a picture from the web" htmlFor="background-address" hint="Paste the address of an image file." className="max-w-[560px]">
          <div className="flex flex-wrap gap-2">
            <input
              id="background-address"
              type="url"
              className="mono min-w-0 flex-1 basis-[220px]"
              placeholder="https://example.com/wallpaper.jpg"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <button type="button" className="btn btn-secondary" disabled={saving || !address.trim()} onClick={useAddress}>
              Use this picture
            </button>
          </div>
        </Field>
      </div>
    </section>
  );
}
