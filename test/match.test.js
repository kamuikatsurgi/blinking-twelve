import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { match } from '../lib/match.js';

const manual = JSON.parse(readFileSync(new URL('../gadgets/cosmo-oven/manual.json', import.meta.url), 'utf8'));
const cases = {
  'How do I set the clock on my oven?': 'set-clock',
  'Why is it blinking twelve?': 'set-clock',
  'The clock keeps flashing.': 'set-clock',
  'The time on the display is wrong, how do I fix it?': 'set-clock',
  'Can you set a timer for thirty minutes?': 'set-timer',
  'How do I preheat the oven to 375?': 'bake',
  'I want to bake a cake.': 'bake',
  'How do I use the broiler?': 'broil',
  'Can the oven turn itself off automatically?': 'timed-cook',
  'I want dinner to start cooking at 4:30.': 'delayed-cook',
  'How do I start the oven later?': 'delayed-cook',
  'How do I keep dinner warm?': 'keep-warm',
  'How do I stop my kids from pressing the buttons?': 'lock',
  'How do I unlock the panel?': 'lock',
  'What happens if the power goes out?': 'power-cut-clock',
  'How do I cancel the timer?': 'timer-cancel',
  'How do I use the air fryer?': 'air-fry',
  'I want to roast a chicken.': 'convect-roast',
  'Turn on the light.': 'oven-light',
  'What\'s the weather tomorrow?': null,
  'How do I connect it to wifi?': null,
  'Who won the football?': null,
  'How do I replace the door hinge?': null,
  'um': null,
  'My oven says 12:00 and it won\'t stop flashing': 'set-clock',
  'How do I make the clock stop blinking?': 'set-clock',
  'How do I set the clock to 7:15 PM?': 'set-clock',
  'How do I lock the controls so my toddler can\'t turn it on?': 'lock',
  'How do I bake at 400 degrees?': 'bake',
  'How do I broil a steak?': 'broil',
  'keep my food warm until guests arrive': 'keep-warm',
  'use convection': 'convect-bake',
  'How do I cook a frozen pizza?': 'pizza',
  'How do I turn off the oven?': 'turn-off',
  'the electricity went out last night': 'power-cut-clock',
  'How long can broil stay on?': 'broil-limit',
  'How do I fix a leaking tap?': null,
  'keep it locked': 'lock',
  'tell me a joke': null,
  'descale the coffee machine': null,
};
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const sets = { oven: [manual, cases], microwave: [read('../gadgets/lg-microwave/manual.json'), read('questions-microwave.json')] };
for (const [name, [procedures, questions]] of Object.entries(sets)) {
  for (const [question, want] of Object.entries(questions)) {
    test(`${name}: "${question}" → ${want ?? 'not in the manual'}`, () => assert.equal(match(question, procedures)?.id ?? null, want));
  }
}
