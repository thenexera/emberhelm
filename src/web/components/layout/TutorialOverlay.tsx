import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { displayPanelName } from '../../../shared/brand';

interface TourStep {
  title: string;
  text: string;
  /** The page the step opens. Empty for a step that is not about one page. */
  path: string;
  /** What the step points at. Left out when the step is about the panel as a whole. */
  target?: string;
}

interface Outline { left: number; top: number; width: number; height: number }

const OUTLINE_GAP = 4;
// On a phone the menu is closed, so a step about something in it points at the button that opens it.
const MENU_BUTTON = '[data-tour="menu"]';

/** The first-run tour: a small card in the corner that walks through the menu, one page at a time. */
export const TutorialOverlay: React.FC<{ onComplete: () => void, panelName: string }> = ({ onComplete, panelName }) => {
  const [step, setStep] = useState(0);
  const [outline, setOutline] = useState<Outline | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const auth = useAuth();
  const settings = useSettings();
  const name = displayPanelName(panelName || settings?.panelName);

  const steps = React.useMemo<TourStep[]>(() => [
    { title: `Welcome to ${name}`, text: "This short tour shows where things are. You can leave it at any step.", path: "" },
    { title: "Overview", text: "Your servers and how this machine is doing, on one page.", target: '[data-tour="/"]', path: "/" },
    { title: "Servers", text: "Every server you can manage is listed here. Open one to reach its console, files and settings.", target: '[data-tour="/servers"]', path: "/servers" },
    { title: "Machine", text: "How the machine that runs your servers is doing: its processor, memory, disk and network.", target: '[data-tour="/machine"]', path: "/nodes" },
    { title: "Your account", text: "Change your username or password here, and add a second step to signing in.", target: '[data-tour="/account"]', path: "/account" }
  ], [name]);

  // Each step opens the page it talks about. This runs only when the step changes: the card does
  // not cover the page, so a person may wander off mid-tour and must not be pulled back.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const stepPath = steps[step].path;
  useEffect(() => {
    if (stepPath) {
      navigateRef.current(stepPath);
    }
  }, [step, stepPath]);

  // Outline what the step points at. The element can appear, move or hide while the step is up
  // (the page changes, the menu is collapsed, a phone's menu is opened), so keep measuring it.
  const stepTarget = steps[step].target;
  useEffect(() => {
    if (!stepTarget) {
      setOutline(null);
      return;
    }
    const selectors = [stepTarget, MENU_BUTTON];

    const place = () => {
      let rect: DOMRect | null = null;
      for (const selector of selectors) {
        for (const targetEl of Array.from(document.querySelectorAll(selector))) {
          const measured = targetEl.getBoundingClientRect();
          if (measured.width > 0 && measured.height > 0) {
            rect = measured;
            break;
          }
        }
        if (rect) break;
      }
      if (!rect) {
        setOutline(null);
        return;
      }
      const next = {
        left: Math.round(rect.left) - OUTLINE_GAP,
        top: Math.round(rect.top) - OUTLINE_GAP,
        width: Math.round(rect.width) + OUTLINE_GAP * 2,
        height: Math.round(rect.height) + OUTLINE_GAP * 2
      };
      setOutline((was) => (was && was.left === next.left && was.top === next.top && was.width === next.width && was.height === next.height ? was : next));
    };

    place();
    const highlightInterval = setInterval(place, 200);
    window.addEventListener('resize', place);
    return () => {
      clearInterval(highlightInterval);
      window.removeEventListener('resize', place);
    };
  }, [step, stepTarget]);

  // Start on the main button, so the tour can be walked or left from the keyboard.
  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, []);

  // Leaving the tour keeps the person on the page they are looking at.
  const handleSkip = () => {
    onComplete();
  };

  const handleBack = () => {
    if (step > 0) {
      setStep(step - 1);
    }
  };

  const handleNext = () => {
    if (step < steps.length - 1) {
      setStep(step + 1);
    } else {
      navigate('/');
      onComplete();
    }
  };

  // Signing out in the middle of the tour leaves nothing to show it over.
  if (auth && !auth.user) return null;

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <>
      {outline && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 z-[60] border-2 border-accent shadow-[0_0_24px_rgba(var(--accent-rgb),0.45)] transition-[transform,width,height] duration-200 ease-out motion-reduce:transition-none"
          style={{ transform: `translate(${outline.left}px, ${outline.top}px)`, width: outline.width, height: outline.height }}
        />
      )}

      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        onKeyDown={(e) => { if (e.key === 'Escape') handleSkip(); }}
        className="tour float fixed bottom-4 left-3 right-3 z-[61] mx-auto max-w-[340px] p-4 sm:left-auto sm:right-4 sm:mx-0 sm:w-[340px]"
      >
        <div aria-live="polite" aria-atomic="true">
          <p className="num text-[12px] text-ink-faint">Step {step + 1} of {steps.length}</p>
          <h2 id="tour-title" className="section-title mt-1">{current.title}</h2>
          <p id="tour-text" className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">{current.text}</p>
        </div>

        <div className="mt-4 flex items-center gap-2">
          {!isLast && (
            <button type="button" onClick={handleSkip} className="btn btn-ghost btn-sm -ml-2">
              Skip tour
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {step > 0 && (
              <button type="button" onClick={handleBack} className="btn btn-secondary btn-sm">
                Back
              </button>
            )}
            <button ref={nextRef} type="button" onClick={handleNext} className="btn btn-primary btn-sm">
              {isLast ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
