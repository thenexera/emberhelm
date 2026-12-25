import { StringDecoder } from "string_decoder";

// What a program sends to steer the terminal, not to be read: moving the cursor, clearing a line, asking what the
// terminal can do. Colours (ESC [ ... m) are left in: the page knows them.
const STEERING = /\x1B(?:\][^\x07\x1B]*(?:\x07|\x1B\\)?|\[[0-?]*[ -/]*[@-ln-~]|[ -/]*[0-Z\\^-~])/g;

/** Back to the start of the line, and wipe it: what was written there before is gone. */
const WIPED = /^.*(?:\r|\x1B\[1?G)\x1B\[0?K/gm;

/** The waiting ">" that Paper and its relatives draw again after every line. */
const PROMPT = /^(?:>\.{4})+/;

/** A console's output as a terminal would show it: without control codes, and of each line only what was written last. */
export function plainConsoleText(text: string): string {
  const lines: string[] = [];
  const pieces = text.replace(WIPED, "\0").replace(STEERING, "").split("\n");
  pieces.forEach((raw, i) => {
    const written = raw.replace(/\r+$/, "");
    const line = written.replace(/^[^\n]*[\r\0]/, "").replace(PROMPT, "");
    // A line that was wiped, or holds nothing but the prompt, was never written. The last piece only says how the text ends.
    if (line || !written || i === pieces.length - 1) lines.push(line);
  });
  return lines.join("\n");
}

/**
 * Passes on what a console writes, a whole line at a time. What does not end in a new line follows after a moment,
 * such as a program's question, and also a line that is drawn anew all the time, such as how far a download is.
 */
export function consoleLines(emit: (text: string) => void) {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  let waitingSince = 0;
  let timer: NodeJS.Timeout | undefined;

  const send = (text: string) => {
    const plain = plainConsoleText(text);
    if (plain.trim()) emit(plain.endsWith("\n") ? plain : `${plain}\n`);
  };
  const flush = () => {
    const text = rest;
    rest = "";
    waitingSince = 0;
    send(text);
  };

  return {
    write(chunk: Buffer) {
      clearTimeout(timer);
      rest += decoder.write(chunk);
      const end = rest.lastIndexOf("\n") + 1;
      if (end > 0) {
        const whole = rest.slice(0, end);
        rest = rest.slice(end);
        waitingSince = 0;
        send(whole);
      }
      if (!rest) return;
      waitingSince ||= Date.now();
      timer = setTimeout(flush, Math.min(300, Math.max(0, waitingSince + 2000 - Date.now()))).unref();
    },
    end() {
      clearTimeout(timer);
      flush();
    },
  };
}
