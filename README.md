# Anatomy Trainer

Personal study tool for human anatomy. It shows each structure as a rotating 3D model,
you type its name, and a spaced-repetition schedule (FSRS) decides what to review next.

## Use it online

**https://zephyrwiswell.github.io/anatomy-trainer/** works in current browsers on computers and phones, with nothing to install.
Progress is saved in that browser on that device. Use Export/Import to move it between devices.
The site updates automatically whenever `main` changes. The Landmark editor is only in the local version.

## Easiest way to open it (Mac)

Run `npm run app` once. It creates **Anatomy Trainer** in your Applications folder
(`~/Applications`). Double-click it, or drag it to your Dock. It starts the app in the
background and opens it in your browser. To close it completely, click **Quit** on the home
screen, then close the tab (or run `npm run stop`); it's also fine to leave it running. If you move this folder, run `npm run app` again.

## Run it

Requires Node 24 or newer (the check and draft scripts run TypeScript directly).

```bash
npm install   # first time only
npm run dev   # opens http://localhost:5173
```

## Study

- Pick units on the home screen and choose lenient or strict spelling.
- Left/right is always required for paired structures.
- Wrong answers must be retyped once and come back a few items later.
- **Export your progress regularly** (home → Export backup). Browsers can clear saved data.
  Import restores it, and also moves progress to another browser or device.

## Add content

- Course units live in `content/units/*.json`. Edit names, aliases, or order there.
  Aliases are written without left/right.
- Add bone markings with **Landmark editor** on the home screen (dev server only).
- After any edit, run `npm run check` to catch typos and missing model pieces.
- `npm run draft` regenerates the skeletal units from the model. It skips existing files;
  `npm run draft -- --force` overwrites them, which loses hand edits.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app |
| `npm test` | Run unit tests |
| `npm run smooth` | Rebuild the smoothed skeleton from the original in `models-src/` |
| `npm run regions` | Rebuild the body cavities, abdominal regions and planes from the parts that bound them |
| `npm run check` | Validate course content against the 3D models |
| `npm run build` | Type-check and build a static copy in `dist/` |

## Credits

3D models: BodyParts3D (The Database Center for Life Science, CC-BY-SA 2.1 Japan) and
Z-Anatomy (the open source atlas of anatomy, CC-BY-SA 4.0), prepared for the web by
[3d-anatomy](https://github.com/nqwrc/3d-anatomy) (CC BY-NC-SA 4.0). See `licenses/`.
For non-commercial use. The full list of credits is in the app under **About & credits**.

## Privacy and terms

The policies live in `src/ui/legal.ts` ([privacy](https://zephyrwiswell.github.io/anatomy-trainer/#privacy),
[terms](https://zephyrwiswell.github.io/anatomy-trainer/#terms)). If the app starts storing, sending or loading
anything new (analytics, embeds, payments), update them and their date in the same change.
