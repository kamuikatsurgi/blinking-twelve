# Blinking Twelve

**An agent that reads the manual, so nobody else has to.** Built for [Fly.io Hack-mas](https://fly.io/hackmas/).

**Try it: https://blinking-twelve-cavcb.sprites.app** or [watch the 76-second demo](docs/demo.mp4).

![Blinking Twelve showing how to set an oven's clock](docs/screenshot.png)

Your oven has been blinking 12:00 since the last power cut. The manual is in a drawer somewhere, and nobody is going to read it.

Give the manual to Blinking Twelve and it builds a working copy of the gadget's control panel. Then ask, out loud, "How do I set the clock?" An oven mitt presses the buttons to show you, one quoted step at a time. Then you try, and it tells you if you press the wrong one.

The Christmas lights blink until the oven's clock is set.

## The gadgets

| Gadget | Manual | Time to build | Procedures that work |
| --- | --- | --- | --- |
| Cosmo COS-ERC305WKTD oven | 68 pages | 6 minutes | 48 of 48 |
| LG LMC2075 microwave | 16 pages | 4 minutes | 24 of 24 |

The agent built both, and each passed the judge on the first round. "Test it against the manual" on the page runs every procedure again in front of you.

As an independent check, a separate set of 25 oven procedures was written from the same manual before the agent built its oven. The agent never saw them, and its oven passes all 25. Only two light names were changed to match its own.

After the build, two things were added to the oven by hand: the "Turn the oven off" procedure, and more sample questions.

## How it works

1. **Claude Code reads the manual** and writes three files: how the gadget behaves, its panel, and the manual's procedures as data. Every step is quoted word for word and says what the display should show.
2. **A judge runs it.** It presses every button in every procedure, compares the display with the manual, checks that each quote is really on the page it claims, and mashes the buttons 20,000 times.
3. **Claude fixes what failed**, for up to four rounds. Only a gadget with no problems is saved.
4. **You ask.** Deepgram turns speech into text, and the page finds the closest procedure. If the manual doesn't cover it, it says so.

Everything the agent had to guess is listed on the page under "What the manual doesn't say".

### Manuals come from strangers

A PDF could contain instructions aimed at the agent. So Claude works in an empty folder with no shell and no web access, and can't touch the judge. The code it writes may only be plain logic, and the judge runs it with no network and no way to write files.

### What it uses

- **Fly.io Sprites:** runs the page and the voice service. The agent runs there too once Claude Code is signed in. The two gadgets here were built with the same agent on a Mac, then copied over.
- **Sprites connector for Deepgram:** hears questions and speaks answers. The key never touches the Sprite. The server caps recordings at 10 seconds, and voice requests at 15 a minute and 400 a day.
- **Claude Code:** builds the gadgets.
- **No packages:** plain Node and plain JavaScript.

## Run it

Needs Node 22 or newer. Nothing to install.

    npm start        # http://localhost:8080
    npm test

Away from a Sprite, you can type questions but not speak them.

## Build your own gadget

    node agent/build.mjs manual.pdf my-gadget --url https://where-the-manual-is

Needs Claude Code signed in, and `pdftotext` and `pdftoppm` (from `poppler-utils`). The new gadget appears on the page by itself.

| Where | What |
| --- | --- |
| `agent/CONTRACT.md` | What Claude is told |
| `agent/build.mjs` | Runs the build, judge and fix rounds |
| `lib/judge.js`, `lib/runner.js` | The judge. The page and the tests use the same code. |
| `lib/voice.js` | Deepgram, through the connector |
| `lib/match.js` | Matches a question to a procedure |
| `gadgets/` | One folder per gadget |

## Limits

- It suits gadgets with buttons and a small display. Menus on a TV or phone screen won't fit.
- It needs a manual with real text, not a scan.
- It shows you the buttons. It isn't a safety guide, so follow the real manual for anything hot, heavy or electrical.

Not connected to Cosmo or LG. Quoted steps belong to their manuals' owners.
