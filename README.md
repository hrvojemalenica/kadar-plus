# KADAR+

A small field coach for photography. Tell it your camera and lens, say what you want to shoot,
and it suggests a starting setup, why, and one thing to try next.

It is a web app you can add to your phone's home screen. It works without signal once cached,
has no account and no server, and your photos stay on your device.

**Try it:** https://kadar-plus-seven.vercel.app

<img src="docs/screenshot.png" alt="A suggested setup: focal length, aperture, shutter, ISO and focus" width="320">

## What it does

- **My Kit:** your cameras and lenses, picked from a list or typed in.
- **Shoot Now:** subject, look, light and support in, starting settings out.
- **Recreate:** import a reference photo and get the closest setup your gear allows.
- **Review:** import your own photo for technical notes based on its EXIF data and pixels.
- **Field notes:** saved sessions, with export and import as a backup.

The suggestions are starting points from simple rules, not a light meter. Check your camera's
meter and histogram.

## Add your camera or lens

The easiest way to help. The list lives in [`KADARPlusWeb/catalog.js`](KADARPlusWeb/catalog.js):
copy a nearby line, change it and open a pull request. The comments at the top of the file say
which figures can be trusted and which to leave out. Only add what you have checked.

Found a setting that is wrong for your gear? Open an issue and say which camera, lens and choices
you used.

## Run it yourself

You need Node 22 or newer. There is nothing to install and no build step.

```sh
cd KADARPlusWeb
npm start        # then open http://localhost:4173
node --test      # unit tests
npm run smoke    # starts the app in headless Chrome; set CHROME_PATH if it finds none
```

Any static web host can serve the `KADARPlusWeb` folder.

## What to expect

This is a hobby project. Issues and pull requests are read, usually answered within a week, with
no promise that anything gets fixed or accepted. [`AGENTS.md`](AGENTS.md) holds the working rules,
including the mistakes behind them. Security problems: see [`SECURITY.md`](SECURITY.md).

KADAR+ is not affiliated with or endorsed by Fujifilm, Sony, Canon, Nikon, Sigma or any other
maker. Product names belong to their owners.

## Licence

[MIT](LICENSE). Copyright (c) 2026 HubKard.
