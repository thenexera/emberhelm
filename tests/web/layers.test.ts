import test from "node:test";
import assert from "node:assert/strict";
import { createLayers } from "../../src/web/lib/layers.ts";

/** `inert` is the browser's own switch: whatever has it on can't be clicked, tabbed to or read aloud. */
const layer = () => ({ inert: false });

test("the page behind an open dialog is out of reach until it closes", () => {
  const page = layer(), dialog = layer();
  const close = createLayers(() => page).open(dialog);
  assert.deepEqual([page.inert, dialog.inert], [true, false]);
  close();
  assert.equal(page.inert, false);
});

test("a question on top of a dialog leaves only the question within reach", () => {
  const page = layer(), dialog = layer(), question = layer();
  const { open } = createLayers(() => page);
  const closeDialog = open(dialog), closeQuestion = open(question);
  assert.deepEqual([page.inert, dialog.inert, question.inert], [true, true, false]);
  closeQuestion();
  assert.deepEqual([page.inert, dialog.inert], [true, false]);
  closeDialog();
  assert.equal(page.inert, false);
});

test("the page stays out of reach when the lower of two dialogs closes first", () => {
  const page = layer(), dialog = layer(), question = layer();
  const { open } = createLayers(() => page);
  const closeDialog = open(dialog), closeQuestion = open(question);
  closeDialog();
  assert.deepEqual([page.inert, question.inert], [true, false]);
  closeQuestion();
  assert.equal(page.inert, false);
});

test("closing the same dialog twice does not let go of another one", () => {
  const page = layer(), dialog = layer(), question = layer();
  const { open } = createLayers(() => page);
  const closeDialog = open(dialog);
  open(question);
  closeDialog();
  closeDialog();
  assert.deepEqual([page.inert, question.inert], [true, false]);
});

test("Escape is answered by the top layer only", () => {
  const { open, escape } = createLayers(layer);
  const answered: string[] = [];
  open(layer(), () => answered.push("dialog"));
  const closeSearch = open(layer(), () => { answered.push("search"); closeSearch(); });
  escape();
  assert.deepEqual(answered, ["search"], "the dialog below stays open, with what was typed in it");
  escape();
  assert.deepEqual(answered, ["search", "dialog"]);
});

test("a layer that must not be closed keeps Escape from the one below it", () => {
  const { open, escape } = createLayers(layer);
  let below = 0;
  open(layer(), () => below++);
  const done = open(layer());
  escape();
  assert.equal(below, 0);
  done();
  escape();
  assert.equal(below, 1);
});

test("Escape does nothing while no layer is open", () => {
  createLayers(layer).escape();
});
