import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Trash2, Upload } from "lucide-react";
import { useSettings } from "../../context/SettingsContext";
import { PRODUCT_NAME } from "../../../shared/brand";
import { LogoMark } from "../brand/Logo";
import { Field, Spinner, toast } from "../ui";
import { ImageCropper } from "../ui/ImageCropper";
import { SaveFooter, SectionHead } from "../ui/SectionHead";
import { type SectionProps, failed } from "./parts";

/** What stands in the name box: nothing while the panel has the product's own name. */
const ownName = (name: string) => (name === PRODUCT_NAME ? "" : name);

export function NameAndLogo({ onUnsaved }: SectionProps) {
  const { panelName, panelLogo, saveSettings } = useSettings();
  const own = ownName(panelName);
  const [typed, setTyped] = useState(own);
  const [saving, setSaving] = useState(false);
  const [savingLogo, setSavingLogo] = useState(false);
  const [toCrop, setToCrop] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // Another save, here or on another computer, must not empty what somebody is typing: only a new name does.
  useEffect(() => setTyped(own), [own]);
  const unsaved = ownName(typed.trim()) !== own;
  useEffect(() => onUnsaved(unsaved), [unsaved]);
  const shownName = typed.trim() || PRODUCT_NAME;

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await saveSettings({ panelName: typed }).then(() => toast.success("Panel name saved."), (error) => failed(error, "The panel name could not be saved. Try again."));
    setSaving(false);
  };

  const saveLogo = async (panelLogo: string) => {
    setToCrop(null);
    setSavingLogo(true);
    await saveSettings({ panelLogo }).catch((error) => failed(error, "The logo could not be saved. Try again."));
    setSavingLogo(false);
  };

  const chooseLogo = (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = "";
    if (!chosen) return;
    const reader = new FileReader();
    reader.onload = () => setToCrop(String(reader.result));
    reader.readAsDataURL(chosen);
  };

  return (
    <>
      <form className="panel" onSubmit={saveName}>
        <SectionHead art="signpost" title="Name and logo" text="How people know they are in the right place: in the menu, on the sign-in page and in the browser tab." />
        <div className="panel-body space-y-5">
          <Field label="Panel name" htmlFor="panel-name" hint={`Leave it empty to use the panel's own name, ${PRODUCT_NAME}.`} className="max-w-[560px]">
            <input
              id="panel-name"
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={PRODUCT_NAME}
              autoComplete="off"
            />
          </Field>
          <div className="flex flex-wrap gap-x-5 gap-y-4" aria-hidden="true">
            <div className="min-w-0">
              <p className="field-label">In the menu</p>
              <p className="nameplate">
                {panelLogo ? <img src={panelLogo} alt="" className="h-[30px] w-[30px] object-contain" /> : <LogoMark size={30} />}
                <span className="truncate">{shownName}</span>
              </p>
            </div>
            <div className="min-w-0">
              <p className="field-label">In the browser tab</p>
              <p className="well flex h-[60px] w-56 max-w-full items-center gap-2.5 px-4 text-[12.5px] text-ink">
                {panelLogo ? <img src={panelLogo} alt="" className="h-4 w-4 object-contain" /> : <LogoMark size={16} />}
                <span className="truncate">{shownName}</span>
              </p>
            </div>
          </div>
        </div>
        <SaveFooter changed={unsaved} saving={saving} onUndo={() => setTyped(own)} />
      </form>

      <section className="panel">
        <div className="panel-header">
          <h2 className="section-title">Logo</h2>
        </div>
        <div className="panel-body">
          <div className="flex flex-wrap items-center gap-4">
            <div className="thumb flex h-24 w-24 items-center justify-center">
              {panelLogo ? (
                <img src={panelLogo} alt="Current logo" className="h-full w-full object-cover" />
              ) : (
                <LogoMark size={60} />
              )}
            </div>
            <div className="min-w-0 flex-1 basis-[220px]">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                ref={file}
                onChange={chooseLogo}
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary" disabled={savingLogo} onClick={() => file.current?.click()}>
                  {savingLogo ? <Spinner /> : <Upload />} {panelLogo ? "Replace" : "Upload logo"}
                </button>
                {panelLogo && (
                  <button type="button" className="btn btn-ghost hover:!text-bad" disabled={savingLogo} onClick={() => saveLogo("")}>
                    <Trash2 /> Remove
                  </button>
                )}
              </div>
              <p className="field-hint">
                {panelLogo ? "Shown to everyone who uses this panel." : `Without a logo of your own, the panel shows the ${PRODUCT_NAME} mark.`}{" "}
                A square PNG or JPG of at least 256 by 256 pixels looks best. You can crop it after you choose the file.
              </p>
            </div>
          </div>
        </div>
      </section>

      {toCrop && <ImageCropper imageSrc={toCrop} onCropComplete={saveLogo} onCancel={() => setToCrop(null)} aspectRatio={1} title="Crop the logo" />}
    </>
  );
}
