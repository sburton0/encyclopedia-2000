# Encyclopedia 2000

[![Download for Windows, Mac, and Linux](https://img.shields.io/badge/Download-Windows%20%C2%B7%20Mac%20%C2%B7%20Linux-f5a623?style=for-the-badge)](https://encyclopedia2000.com/#download)
[![Join the Discord](https://img.shields.io/badge/Join%20the-Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.encyclopedia2000.com)

A free desktop encyclopedia for Windows, Mac, and Linux, inspired by the CD-ROM reference software of the early 2000s and powered by today's Wikipedia. Articles, pictures, and history come live from Wikipedia, or from an offline library you download, so it works without an internet connection too.

**Encyclopedia 2000 is in public beta.** Your feedback shapes what comes next.

## Download

Get the newest version from [encyclopedia2000.com](https://encyclopedia2000.com/#download) or the [Releases page](https://github.com/sburton0/encyclopedia-2000/releases/latest). Choose **one** file for your computer:

| Computer | File | Notes |
| --- | --- | --- |
| **Windows** | **Encyclopedia-2000-Installer-….exe** | Recommended. Installs like a normal app, with Start menu and desktop shortcuts and **automatic updates**. Installs in a few seconds; no administrator rights needed. |
| Windows | **Encyclopedia-2000-Portable-….exe** | Nothing to install. Run it from any folder or a USB stick; it keeps its data in a folder next to itself. On first start it asks whether to check for updates and whether to update automatically, and it updates itself where it is. |
| **Mac** | **Encyclopedia-2000-….dmg** | Open it and drag Encyclopedia 2000 to Applications. Updates automatically. For Apple Silicon and Intel Macs. (On version 0.4.1 or 0.4.2? Those can't update themselves, so download the newest version once; updates are automatic again after that.) |
| **Linux** | **Encyclopedia-2000-…-linux-amd64.deb** | For Ubuntu, Debian, Linux Mint, and similar (64-bit). Open it with your software installer, or run `sudo apt install ./` followed by the file name. From 0.6.1 on, it **updates automatically** with the rest of your system (Update Manager or Software Updater). On an older version? Install the new .deb once by hand. |
| Linux | **encyclopedia-2000.flatpakref** | The Flatpak, for Fedora, Arch, openSUSE, and any Linux with Flatpak. Open it with your software center (Software or Discover), or run `flatpak install` followed by the file name. It's a small file that installs the app from flatpak.encyclopedia2000.com, and the app **updates automatically** with your other apps. The first time, Flatpak may also download the shared parts Electron apps use, from Flathub. |

Requires Windows 10 or 11 (64-bit), macOS 13 Ventura or later, or 64-bit Linux, and an internet connection or an offline library (2.7 GB to 127 GB of disk space, depending on the library). On Linux, Read Aloud needs text-to-speech voices; if none are installed, run `sudo apt install speech-dispatcher espeak-ng`.

## Feedback

Use **Help → Send Feedback** in the app, join the [Discord](https://discord.encyclopedia2000.com), or [send feedback without an account](https://docs.google.com/forms/d/e/1FAIpQLSfCzlaWDSgLJfiaTmDzbbJ9dW2yQLKUjwxtbEqByurrhiARYg/viewform).

## Privacy

Encyclopedia 2000 collects no personal information and has no ads or accounts. Your favorites, settings, game progress, and offline library stay on your computer. The app connects only to Wikipedia, Wikimedia Commons, Wikidata, and wikimedia.org to fetch what you ask for, to GitHub to check for updates (you can turn that off in Tools → Options → Privacy; on Linux, a copy installed from the .deb gets its updates through your computer's own update check, from apt.encyclopedia2000.com, and the Flatpak gets them through Flatpak, from flatpak.encyclopedia2000.com), and, only if you use the offline library, to Kiwix and its download mirrors. In **Offline mode** it loads nothing from the internet at all. Read the full [privacy policy](PRIVACY.md).

## Features

- **Offline Library** (Tools → Offline Library): download Wikipedia from [Kiwix](https://kiwix.org) and read, search, and explore without an internet connection. A step-by-step walkthrough helps you choose your first one: English, Spanish, French, German, Italian, or Portuguese; the most important articles or all of them; with pictures or without (from about 1 GB to 127 GB). Downloads come through Kiwix's mirrors, are checked piece by piece, can be paused, and resume after the app closes. Save the library to any folder or drive; it can be moved later, and a library on a drive that's unplugged opens again by itself when the drive is back.
- **Open a library file** you already have (a Kiwix `.zim` file): Tools → Offline Library → **Use my file…** in the walkthrough, or More options → **Open library file…** once you have a library. A library file next to the app (on a USB stick, say) opens by itself.
- **Online or Offline** (the light in the status bar): **Offline mode** loads nothing from the internet and reads everything from the library; **Use the offline library first** reads from the library even when online (faster, less data). If the internet drops, articles in the library keep working. Offline, the Home screen picks today's discovery and picture from the library, and the Almanac and Timeline use highlights that ship with the app.
- **Splash screen** with an animated bloom and a startup jingle synthesized live with the Web Audio API (no audio files). Click or press a key to skip.
- **Home screen**: Picture of the Day at the center, today's featured article, an almanac of events from this date, and the Explore shelf of sections.
- **Articles**: full Wikipedia articles restyled with a contents rail, related articles, lead picture, and quick facts from the infobox, at Wikipedia's reading width. Links open inside the app; external links open in your browser.
- **Reading options** (**Aa Reading** in the status bar, or View → Reading Options…): read on a **Light**, **Sepia**, or **Dark** page, in Georgia, Segoe UI, or **Atkinson Hyperlegible** (an easy-to-read font, built in), at the text size you like. The page changes and your theme stays; on a dark page, Wikipedia's own table colors are adjusted and text is kept readable. Tools → Options → Reading adds **Automatic**, which follows your computer's dark mode. Printing always uses a white page.
- **Download for Offline**: save any article, with its pictures (and, if you like, its sounds and videos), to read without the internet. Or download a whole category at once.
- **My Articles** (the toolbar, or Ctrl+I for the pane): your **Favorites**, in folders you can drag to arrange; your **Downloaded** articles; and **History**, every article you've read, by day. All of it stays on your computer.
- **Videos and sounds**: articles play their videos and sounds on the page. The **Media box** in each article's rail shows every picture, video, and sound, with filters, and opens them in a full-size **viewer** with its own controls and credits. A 🔊 button by the title plays the name's pronunciation when Wikipedia has a recording.
- **Find in Article** (Ctrl+F) highlights every match on the page; **Help → Keyboard Shortcuts** (Ctrl+/) lists every shortcut.
- **Find**: suggestions as you type, full-text search results with "Did you mean…?" spelling suggestions, and a dropdown of recently viewed articles.
- **Media**: the Picture of the Day for the past week, Wikimedia Commons' **Media of the Day** (a video chosen each day), and **Featured Sounds**: famous speeches, historic recordings, and music.
- **Timeline**: highlights, events, births, deaths, and holidays for today's date.
- **Browse**: eight random articles, each with its picture; Shuffle for more. Coming back to Browse shows the same eight where you left them.
- **Options** (Tools → Options…, or Ctrl+,): skip the startup screen or its sound, choose which page to start on, remember the window size, set the volume, click sounds, and Read Aloud voice and speed, change the page color (Light, Sepia, Dark, or Automatic), the text size, and the article font, choose metric or imperial units (the Solar System and World Explorer can also switch on their own), turn off animations, clear the recently viewed list, or reset everything.
- **Themes** (Tools → Themes): Bloom, Aurora, Sunset, CD-ROM, Ocean, Library, and Classic Gray. Each changes the colors, the Home screen artwork and Explore buttons, and the startup screen.
- **Volume** button at the right end of the toolbar: one setting for the startup sound, clicks, game sounds, and Read Aloud, with a mute button (also **View → Mute** or Ctrl+M). Scroll over the button to adjust it.
- **Print Preview** (the toolbar's Print button, File → Print Preview, or Ctrl+P): see the printed pages, choose paper size, orientation, and whether to include pictures, then print or save as PDF. File → Print… (Ctrl+Shift+P) goes straight to the print dialog.
- **Full screen** (View → Full Screen, F11; Ctrl+Cmd+F on a Mac), and an option to use your system's own title bar (Tools → Options → Startup).
- A **location bar** showing where you are, **Read Aloud** (using your computer's text-to-speech voices, or a Wikipedia volunteer's recorded narration when the article has one), text size, Back and Forward (also Alt+Left and Alt+Right, or mouse side buttons).
- **Games**: the first section of Activities, with **Star Chart**, a trivia game. Light the stars of six topic constellations (History, Science, Geography, Nature, Arts, People) by answering questions generated live from Wikipedia, earn a medallion for each, then take on the Pole Star. Progress is saved. And **Passport**, flags and capitals of the world: a trip to each continent is eight questions (whose flag, which flag, which capital, whose capital), six right earns its stamp, and all six stamps open the World Tour. Works offline.
- **World Explorer**: a clickable map of 237 countries and territories, with region filters, search, and Random Country. Each country's card shows its flag, capital, population, area, languages, currency, and government, live from Wikidata. Choosing a region shows its area, population, and a clickable list of its countries.
- **Activities**: star any game or activity (☆ on its card, or the location bar's **Star** button inside it) and it's listed first, under **★ Starred**.
  - **Periodic Table**: all 118 elements, colored by family, with a details card for each.
  - **The Day You Were Born**: enter a birthday to see your age in days, the news that day, famous people who share the birthday, and other events on that date.
  - **The Solar System**: an animated model with the planets where they really are, and a fact card for the Sun and each planet.
  - **Lifelines**: famous lives side by side on one timeline, with ready-made sets or anyone you add; point at a year to see who was alive and how old they were.
  - **World Clock**: a world map with day and night following the Sun, and clocks for the cities you choose.
  - **Almanac Calendar**: a month of moon phases, sunrise and sunset, seasons, and daylight saving changes for any city, with Wikipedia's "On this day" for each date.
  - **Animal Sounds**: 38 animals in seven habitats (oceans, rainforests, grasslands, forests, birds, farms, bugs and frogs), each with its recording, a picture, a line about the sound, and its article; then **Who's Calling?**, ten sounds to match to their animals. Every sound and picture ships with the app, so it works offline.

## What's next

Planned for future versions:

- **Languages:** Wikipedia in other languages (starting with Spanish, French, German, and Portuguese), reading an article in another language, and later the interface itself, translated by volunteers
- **Reading:** a layout for wide windows, opening articles in a new window, notes, and defining a word from Wiktionary
- **Offline:** more than one offline library, and BitTorrent downloads
- **Content:** more games and activities, including a museum adventure game, and cities and states in World Explorer
- **Platforms:** the Microsoft Store and Flathub

## Building from source

Requires [Node.js](https://nodejs.org/) 20 or later.

```
npm run setup
npm start
```

`npm run setup` installs Electron and downloads its runtime. After that, `npm start` is all you need.

To launch it like a regular program, run `npm run shortcut` once. It adds **Encyclopedia 2000** to the Start menu with its icon; right-click it there and choose **Pin to taskbar**. If you move the project folder, run it again.

To build the Windows installer and portable version, run `npm run dist`; the files appear in `dist/`. On a Mac, `npm run dist:mac` builds the macOS disk image (for Apple Silicon and Intel), and `npm run dist:linux` builds the Linux .deb package on a Mac or Linux. The `release`, `release:mac`, and `release:linux` scripts build and publish to a GitHub release (they need a `GH_TOKEN`).

The app icon lives in `src/icon.svg` (detailed) and `src/icon-small.svg` (simplified for 16 to 24 px). After editing either one, run `npm run icons` to rebuild `build/icon.ico` and the PNG sizes.

The World Explorer map lives in `src/world/map-data.js`, generated from Natural Earth country shapes (public domain) and Wikidata (CC0). Run `npm run map` to rebuild it; it needs an internet connection.

Passport's countries (sovereign states only, no territories) and capitals (`src/games/passport-data.js`, from Wikidata, CC0) and flag pictures (`src/games/flags/`, 320-pixel PNGs from Wikimedia Commons, public domain or freely licensed) ship with the app so it works offline. Run `npm run passport` to rebuild them; it needs an internet connection and keeps pictures already downloaded.

Every activity works offline. Besides World Explorer's facts (below), The Day You Were Born ships each date's 12 best-known birthdays (`src/data/birthdays.js`, from Wikipedia's "On this day" births ranked by how many Wikipedias cover each person) and Lifelines ships its ready-made sets with public-domain portraits (`src/activities/lifelines-data.js`, `src/activities/lifelines/`); people added to Lifelines online are remembered, and with an offline library their dates are read from the article. `npm run offline-data` refreshes these with the On This Day highlights and Home's featured articles.

World Explorer's facts and summaries for every country, territory, and continent (`src/world/facts-data.js`, from Wikidata and Wikipedia) and the territories' flags (`src/world/flags/`; the sovereign states use Passport's) ship with the app, so a country's card works offline; online the facts still come live from Wikidata. Run `npm run world-facts` to refresh them.

Animal Sounds' recordings and pictures (`src/activities/animals/`, with the credits and waveforms in `src/activities/animal-sounds-data.js`) come from Wikimedia Commons, public domain, CC0, CC BY, or CC BY-SA only, and each is credited on screen. Run `npm run animals` to rebuild them (it needs an internet connection and ffmpeg); it keeps the loudest 8 seconds of each recording, evens out the volume, and saves it as Opus. The animals, their files, and the lines about them are listed at the top of `tools/make-animals.mjs`.

## Project layout

| Path | Purpose |
| --- | --- |
| `main.js` | Electron main process: splash and main windows, window controls, link safety |
| `preload.js` | The small, safe bridge the pages use to talk to the main process |
| `src/index.html`, `src/styles.css`, `src/app.js` | The main window: chrome, menus, toolbar, and every view |
| `src/splash.*` | The splash screen |
| `src/preview.*` | The Print Preview window |
| `src/options.js` | The Options dialog (Tools → Options) |
| `src/audio.js` | Synthesized startup jingle (pad, birdsong, and flute), click sounds, and game sounds |
| `src/wiki.js` | Wikipedia REST API client, and the offline library's articles, search, and daily picks |
| `library.js` | The offline library in the main process: Kiwix's catalog, downloads through mirrors, moving, and serving the library at `e2k-zim://` |
| `zim-reader.js` | Reads Kiwix library files (ZIM) in plain JavaScript |
| `src/library-ui.js` | The Offline Library window (Tools → Offline Library) |
| `src/library-setup.js` | The step-by-step walkthrough for the first offline library |
| `src/kinds.js` | Picks an icon for search results without a picture (person, place, team, film, music) |
| `src/activities/` | The activities (Periodic Table, The Day You Were Born, Solar System, Lifelines, World Clock, Almanac Calendar) |
| `src/bloom.js` | Draws the bloom artwork |
| `src/trivia.js` | Question engine shared by all games: topics, subject lists, question types |
| `src/games/registry.js` | Where games register themselves |
| `src/games/starchart.js`, `src/games/games.css` | The Star Chart game and the games styles |
| `src/games/passport.js`, `src/games/passport.css`, `src/games/passport-data.js`, `src/games/flags/` | Passport, the flag and capitals game, and its data |
| `src/activities/animal-sounds.js`, `src/activities/animal-sounds.css`, `src/activities/animal-sounds-data.js`, `src/activities/animals/` | Animal Sounds and its recordings and pictures |
| `src/world/facts-data.js`, `src/world/flags/`, `tools/make-world-facts.mjs` | World Explorer's saved facts, summaries, and territory flags (`npm run world-facts`) |
| `src/data/featured*.json`, `tools/make-featured.mjs` | The titles of each Wikipedia's featured articles, for Today's discovery (`npm run offline-data`) |
| `src/data/onthisday*.js`, `tools/make-onthisday.mjs` | "On this day" highlights in each language, for the almanac and the Timeline offline (`npm run offline-data`) |
| `src/data/birthdays.js`, `tools/make-birthdays.mjs` | The Day You Were Born's saved birthdays (`npm run offline-data`) |
| `src/activities/lifelines-data.js`, `src/activities/lifelines/`, `tools/make-lifelines.mjs` | Lifelines' saved sets and portraits (`npm run offline-data`) |
| `tools/make-animals.mjs` | Builds Animal Sounds' data (`npm run animals`) |

## Adding a game

1. Create `src/games/<name>.js` and call `E2KGames.register({ id, name, blurb, mount, art, progress })`. See the comment in `src/games/registry.js` for what each field does.
2. Add a `<script>` tag for it in `src/index.html` after `games/registry.js`.
3. In `mount(root, api)`, draw into `root` and return a cleanup function. `api` (window.E2K) gives you DOM helpers, saved storage, sounds, dialogs, and `openArticle`. `E2KTrivia.make(topicId)` returns a ready-made multiple-choice question.

The game then appears in the Games section of Activities automatically, and its route is `game/<id>`.

## License

Encyclopedia 2000 is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE). You can use, study, share, and change it; if you distribute a modified version, you must share its source code under the same license.

The "Encyclopedia 2000" name and the Book in Bloom icon are not covered by the license; see [TRADEMARKS.md](TRADEMARKS.md). Forks are welcome under their own name and icon.

## Content and licensing

Article text comes from Wikipedia under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Every article page credits and links its source. Pictures come from Wikimedia Commons under their own licenses, shown on the Media page. Offline libraries are made by [Kiwix](https://kiwix.org), a nonprofit that packages Wikipedia for offline use, and their articles are under CC BY-SA too. Encyclopedia 2000 is an independent project and isn't affiliated with the Wikimedia Foundation, Kiwix, or Microsoft.

## Development tips

- **F12** opens the developer tools.
- Set `E2K_ROUTE` to open straight to a view without the splash, for example `article/Apollo%2011`, `search/moon`, `gallery`, `onthisday`, or `explore`.
- Set `E2K_PROFILE` to a folder to run with a separate profile, so tests don't touch your real favorites or game progress.
- Set `E2K_ZIM` to a Kiwix library file to open it instead of the installed library, or `E2K_LIBRARY_TEST=1` to add a tiny test library (3 MB) to the Offline Library window (or a catalog name, such as `wikipedia_en_physics`).
- Set `E2K_CAPTURE=shot.png` (plus `E2K_DELAY` in ms, and `E2K_CAPTURE_WIN=splash` for the splash) to save a screenshot and quit. `E2K_MUTE=1` silences the jingle.
