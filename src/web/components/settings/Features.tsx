import type { ReactNode } from "react";
import { useState } from "react";
import { useSettings } from "../../context/SettingsContext";
import { ToggleRow, toast } from "../ui";
import { SectionHead } from "../ui/SectionHead";

type Switch = "enablePlayit" | "enableTutorial" | "enableLoginAnimation" | "enableRegistration";

export function Features({ openTunnels }: { openTunnels: () => void }) {
  const settings = useSettings();
  /** What was pressed and is on its way to the panel. */
  const [pressed, setPressed] = useState<Partial<Record<Switch, boolean>>>({});

  const turn = (key: Switch) => async (on: boolean) => {
    setPressed((now) => ({ ...now, [key]: on }));
    await settings.saveSettings({ [key]: on }).catch((error) => toast.error(error));
    setPressed(({ [key]: _, ...rest }) => rest);
  };
  const row = (key: Switch, title: string, text: ReactNode) => <ToggleRow title={title} text={text} checked={pressed[key] ?? settings[key]} onChange={turn(key)} />;

  return (
    <section className="panel">
      <SectionHead art="workbench" title="Features" text="Parts of the panel you can turn on and off. Each switch is saved as soon as you change it." />
      <div className="divide-y divide-line px-4">
        {row("enablePlayit", "Playit.gg tunnels", (
          <>
            Lets a server on this machine get a public address through Playit.gg. Set up the panel's agent under{" "}
            <button type="button" className="link" onClick={openTunnels}>Playit.gg tunnels</button>. Turning this off closes the tunnels that are open.
          </>
        ))}
        {row("enableTutorial", "Welcome tour", "Shows a short tour of the panel the first time someone signs in.")}
        {row("enableLoginAnimation", "Sign-in screen animation", "Plays the animation on the sign-in screen.")}
        {row("enableRegistration", "Sign-ups", "Lets anyone create their own account from the sign-in screen. Turn this off to add people yourself under Users.")}
      </div>
    </section>
  );
}
