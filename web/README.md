# Pocket Enigma Machine (web app)

An installable, offline-capable web version of the Android app in the root of
this repository: a working simulation of the three-rotor Enigma I.

Live at <https://mckoss.com/pocket-enigma/>.

- **Enigma**: the machine itself. Press the lid to open it, press and hold a
  key (or type) to light its code letter, drag a rotor to turn it, and press a
  red-ringed cover screw to look inside.
- **Message**: enciphers a whole message from the Start position.
- **Settings**: rotors, start position, ring settings and plugboard.
- **Info**: background and instructions.

## Develop

Needs Node 26, the current LTS release. The version is pinned in `.nvmrc`,
which `nvm use` and the deploy workflow both read.

    cd web
    nvm use            # or install Node 26 another way
    npm install
    npm run dev        # dev server with hot reload
    npm test           # cipher tests (Vitest)
    npm run typecheck
    npm run build      # typecheck, then build to dist/
    npm run preview    # serve dist/ to try the service worker

## Layout

    src/enigma.ts      the cipher (port of src/org/startpad/Enigma.java)
    src/sim.ts         the simulator canvas (port of EnigmaView.java)
    src/main.ts        tabs, message encoder and settings (port of EnigmaApp.java)
    src/sound.ts       sound effects
    src/toast.ts       hint messages
    public/            app icons (regenerate with scripts/make-icons.py)

The photos, tab icons and sounds are not copied: they are imported from the
Android app's `../res` directory, so both apps share one set of media.

## Differences from the Android app

- The photo is never stretched. On a tall (phone) screen it is drawn at full
  width and cut along the dark gutter between the lamp board and the
  keyboard; only that gutter is lengthened, so the keyboard sits at the bottom
  of the screen. The closed lid, being plain wood, stretches to cover it all.
- One machine setup is shared by all tabs. Turning a rotor on the simulator
  changes the Start position in Settings, and the simulator keeps its place
  when you switch tabs (it resets only when a setting changes).
- A physical keyboard works the simulator's keys.
- The Message tab has a Copy button instead of copying to the clipboard on
  every keystroke, which browsers do not allow.
- The Info tab is a built-in page, so it works offline, rather than Wikipedia
  in a web view.

## Versioning and deployment

The version in `package.json` is the single source of truth and is shown in
the app's header. Bump it with `npm version <patch|minor> --no-git-tag-version`.

Pushing to `master` runs `.github/workflows/pages.yml`, which tests, builds
and deploys `web/dist` to GitHub Pages (Settings > Pages > Source must be
"GitHub Actions"). The service worker updates installed copies automatically
the next time they are opened online.
