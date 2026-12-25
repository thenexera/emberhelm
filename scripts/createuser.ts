// Makes the owner of the panel, or gives one a new password:   npm run createuser
import "dotenv/config";
import { randomUUID } from "crypto";
import readline from "readline/promises";
import { Writable } from "stream";
import { hashOf } from "../src/server/accounts/passwords.js";
import { accountNamed, changePeople, usableName } from "../src/server/accounts/people.js";

/** Asks in the terminal. A password is not shown while it is typed. */
async function ask(question: string, isSecret = false): Promise<string> {
  process.stdout.write(question);
  const output = new Writable({ write: (text, _encoding, done) => (isSecret ? done() : void process.stdout.write(text, () => done())) });
  const terminal = readline.createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  const typed = await terminal.question("");
  terminal.close();
  if (isSecret) process.stdout.write("\n");
  return typed;
}

async function makeOwner(name: string, typed: string) {
  const password = await hashOf(typed);
  // The panel may be running, and may have saved somebody since this script was started.
  await changePeople((people) => {
    const known = accountNamed(people, name);
    if (known) {
      // Whoever can run this has the whole machine anyway, and it is the only way back in for an owner who lost the phone.
      const hadTwoStep = Boolean(known.twoFactorEnabled);
      for (const key of ["twoFactorSecret", "twoFactorTempSecret", "twoFactorUsedStep"]) delete known[key];
      Object.assign(known, { twoFactorEnabled: false, password, role: "owner", passwordVersion: (known.passwordVersion || 0) + 1 });
      console.log(`"${known.username}" is the owner and has the new password.`);
      if (hadTwoStep) console.log("Two-step sign-in was on for this account and is now off. Turn it on again on the Account page.");
      return;
    }
    const username = usableName(name, people);
    for (const person of people) if (person.role === "owner") person.role = "admin"; // there is only one owner
    people.push({ id: randomUUID(), username, password, role: "owner", passwordVersion: 0, createdAt: new Date().toISOString() });
    console.log(`The owner "${username}" was made.`);
  });
}

const { EMBERHELM_OWNER_USER: user, EMBERHELM_OWNER_PASS: pass } = process.env;
try {
  if (user && pass) await makeOwner(user, pass);
  else await makeOwner(await ask("Name: "), await ask("Password (at least 8 characters): ", true));
  process.exit(0);
} catch (error: any) {
  console.error(error.message);
  process.exit(1);
}
