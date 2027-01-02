# WFHelper (ArthixFR fork)

Unofficial Warframe companion app for Windows and Linux. It reads your
inventory, prices it with live warframe.market data, scans relic rewards and
rivens on screen, and follows your missions and arbitration runs from EE.log.

This is a fork of [WFHelper](https://github.com/WFHelper/WFHelper). It adds a
French translation, support for game clients that are not in English, a riven
roll planner, mission stats and more in-game overlays.

**[Download the latest release](https://github.com/ArthixFR/WFHelper/releases/latest)**.
The app then updates from this fork. [wfhelper.com](https://wfhelper.com) is the
original project's site: its download is the original app, not this one.

![WFHelper inventory with live warframe.market prices](.github/screenshots/inventory.png)

<sub>Shown in the midnight-blue theme. 16 themes are built in, or build your own.</sub>

## Features

In the app:

- Inventory: your whole account with platinum prices, order books and an
  equipment tab for weapons and frames
- Relics: the relics you own with their contents, drop sources and rewards, and a
  plan: pick the Prime sets you want and it lists which relics to open, with the
  odds, the parts no relic of yours holds and what they cost
- Foundry: crafting requirements down to every component
- Mastery: what you have not mastered yet, and a roadmap that gives the next step
  for each item and the rank you can reach. Filter it by source (easy, relics,
  platinum, liches), family and type
- Lich weapons: the rank, element and valence bonus of your Kuva, Tenet and Coda
  weapons, with optional alerts when Ergo Glast or Eleanor sells a better bonus
- Rivens: your rivens compared with the market, a riven finder, and a roll
  planner that gives the steps, the odds and the expected rolls and Kuva
- Market: manage your warframe.market orders and riven listings in the app, show
  or hide each one, and see where your price stands among the other sellers, with
  one click to match or beat the best one (sign-in optional)
- Analytics: your trade ledger, and the most traded items on warframe.market
- Missions: the rewards of each mission with its duration, stages, objectives,
  kills and kills per minute. Turn on "Track mission rewards" in Settings >
  General. Kills are an estimate, and need you to play solo, host, or have the
  host share them (see [Share with friends](#share-with-friends))
- Arbitrations: each run analyzed from EE.log (kills, drones, rotations and
  vitus luck against the expected drop rates), live stats, node tiers from
  arbi.guide, and the schedule with desktop notifications
- Profit-Taker: the time of each phase, run by run, with comparisons
- Syndicates: a page for each one with its ranks and their costs, its offerings
  and its vendor, including Fornax Alliance and Cleaving Glaive
- World: cycles, fissures, invasions, bounties and circuit rotations, plus a
  daily and weekly checklist with Simaris' target and Natahgasa's wares
- Stats: daily platinum, credits and endo, plus your trade history
- Wiki: item drop locations and relic reward tables
- Themes: preset looks, or build your own

In-game overlays (Warframe in Borderless mode):

- Relic rewards: prices every reward when your squad's relics crack. You choose
  what makes a reward the best pick
- Relic planner: ranks the relics you own on the relic selection screen, or shows
  your relic plan there: the relic to open now, until its part drops, then the
  next. Friends in your squad can share theirs
- Riven scanner: reads the rolls, compares old and new stats, shows each stat's
  roll range and follows your roll plan
- Mission loot: what the mission can drop, then each rotation as it pays out
- Simaris target: where to find the synthesis target when you accept it
- Arbitration summary: your run stats as soon as the mission ends

Off by default, turn them on in Settings:

- Live arbitration stats
- Live kills per minute, in the modes where you kill a lot or in every mission
- Hits past the 2.1 billion damage cap
- The whole app over the game

Default hotkeys, all changeable in Settings: F6 rescans a riven, F7 makes the
overlays clickable, F8 scans relic rewards, F9 gives +1 reputation after a sale,
F10 shows the app over the game (off by default), F11 shows or hides the live KPM.

Notifications: in-game whispers, warframe.market DMs, arbitration windows,
fissures, world cycles and lich weapon shops can show desktop notifications
while you play.

### Share with friends

The game only logs kills, arbitration and Profit-Taker figures for the host. When
a friend in your squad hosts, their app can send them to yours:

- during the mission: live kills, arbitration figures, and the waves and conduits
  shown on the mission loot card
- at the end: the mission's kills, or the whole arbitration or Profit-Taker run,
  saved in your history with an icon that marks it as shared
- hits past the damage cap, both ways, whoever hosts

It is off by default. Turn it on in Settings > General, under Advanced; both of
you need WFHelper and must add the other's friend code.

### Languages

The app is available in English, French, German and Simplified Chinese.

Item names are a separate setting: **set "Item names" to the language Warframe
runs in**, because the relic and riven scans read the game in that language.

- The scans are tested with the game in English and French. The other game
  languages can be selected but are untested.
- On Windows, the scans need the Windows OCR language pack for the game's
  language. Without it they read in English and miss names.
- Trades are only recorded when the game is in English or French.

## Install

Download the latest `WFHelper-<version>-Setup.exe` from
[Releases](https://github.com/ArthixFR/WFHelper/releases) and run it.

Windows SmartScreen may warn you the first time because the installer is not
code-signed: click "More info", then "Run anyway".

### Linux

Download `WFHelper-<version>.AppImage` from
[Releases](https://github.com/ArthixFR/WFHelper/releases), make it executable
and run it:

```
chmod +x WFHelper-*.AppImage
./WFHelper-*.AppImage
```

In a file manager instead: right-click the file, open Properties, then
Permissions, tick "Allow executing as program" and double-click it.

Good to know:

- **Warframe runs through Steam (Proton), Heroic, Lutris, Bottles or Wine.**
  WFHelper finds the game's log on its own, including Flatpak installs and
  Snap Steam.
- **Inventory comes straight from the running game.** Nothing extra to
  download on Linux.
- **Wayland picks its own backend.** The app puts itself on XWayland so the overlays
  can sit on top of the game. Compositors without a real XWayland (niri) show
  no window at all, so WFHelper notices, restarts on native Wayland and
  remembers it. Settings lets you pick the backend by hand. Wayland gives no
  app a way to force itself above another, so overlays are best-effort there.
- **Native Wayland has no global hotkeys.** The overlay unlock key never fires
  there, so use "Switch to interactive overlays" in Settings > Overlays, or bind
  `--toggle-overlay-interaction` to a key in your compositor. In niri:
  `Mod+I { spawn "/path/to/WFHelper.AppImage" "--toggle-overlay-interaction"; }`
- **SteamOS is untested.** Desktop mode may work like any other distro. Game
  mode is not supported: gamescope only displays the game it launched, so
  forcing the app into it can freeze the session.
- **Screen capture:** on sway, Hyprland, river and niri, WFHelper copies the
  screen straight from the compositor with no dialog, also under XWayland. On
  GNOME, KDE Plasma and COSMIC the first overlay scan opens the screen-share
  dialog once per session. Pick the monitor Warframe runs on.
- **On Steam, instant overlays need one launch option.** Add
  `PROTON_LOG=1 %command%` to Warframe's launch options (right-click Warframe,
  Properties, Launch Options) and restart the game. The setup wizard shows the same string
  with a copy button. Without it the overlays still fire, just a few seconds
  later.

### Linux requirements

- **AppImage on Ubuntu 24.04 or newer:** install `libfuse2t64` and start the
  AppImage with `--no-sandbox` (Ubuntu's AppArmor blocks Electron's sandbox).
- **Inventory from the running game and mission tracking:** both read the
  game's memory, which Ubuntu, Arch and many other distributions block by
  default (`kernel.yama.ptrace_scope=1`). Allow it until the next reboot with
  `sudo sysctl kernel.yama.ptrace_scope=0`, or keep it with
  `echo 'kernel.yama.ptrace_scope = 0' | sudo tee /etc/sysctl.d/99-ptrace.conf`
  followed by `sudo sysctl --system`. This lets any program you run read the
  memory of your other programs. If you would rather not allow that, use the
  JSON or AlecaFrame import.
- **Reward and planner scans:**
  - sway, Hyprland, river and niri: nothing to install and no dialog, also
    under XWayland. WFHelper copies the screen straight from the compositor.
    If you turned on Hyprland's permission prompts, allow screen copy for
    WFHelper.
  - GNOME, KDE Plasma and COSMIC: scans go through the desktop's screen-share
    portal. Install `xdg-desktop-portal-gnome` (GNOME), `xdg-desktop-portal-kde`
    (KDE Plasma) or `xdg-desktop-portal-cosmic` (COSMIC) and log out and back
    in. To check it, start a PipeWire screen capture in OBS or share your
    screen in a browser: a share dialog should open. **Settings > Overlays >
    Set up screen capture** opens that dialog before you play, so it does not
    hide behind the game on the first reward screen.
  - GNOME has no layer-shell overlays, so keep WFHelper on XWayland there.
  - On an X11 session there is no dialog and nothing to install.
- **Saving your warframe.market login needs a keyring:** gnome-keyring, KWallet
  or KeePassXC with Secret Service turned on. WFHelper uses it on its own when
  one is running. If you still have to sign in after every restart, start
  WFHelper with `--password-store=gnome-libsecret` (or
  `--password-store=kwallet6` on KDE).

### Inventory data

The game has no local inventory API, so the first-run wizard offers three
sources:

- Read from the running game (recommended): WFHelper takes the login token
  from the running game and downloads your inventory itself, on Windows and
  Linux. Nothing extra to install
- JSON import: open an `inventory.json` export you already have
- AlecaFrame import: decrypts AlecaFrame's local `lastData.dat` cache

You can also pick "Continue without inventory". World, the warframe.market
features and the relic reward, riven and arbitration overlays work without
one. Everything based on what you own (owned counts, the relic planner,
Foundry, Mastery) needs an inventory, which you can connect later in Settings.

Only "Read from the running game" and the optional mission tracking read the game's memory. The JSON and AlecaFrame
imports and the overlays never do.

## Privacy

Inventory snapshots, captured arbitration logs and stats stay on your PC. The
app talks to the original project's caching backend (`api.wfhelper.com` and
`assets.wfhelper.com`) for warframe.market prices, icons and new relic data, to
the public game-data sources listed below, and to GitHub for updates. This fork
does not run that backend. The app has no crash reporting or telemetry. Each
backend request leaves a record of its route, status, timing and item slug in
Cloudflare and Grafana, and the backend keeps an anonymous count of daily active
users. The installed app checks for updates when it starts and every 6 hours;
you choose when to download and install one. Settings > General has an update
channel: Stable only offers full releases, Beta also offers the
[pre-releases](https://github.com/ArthixFR/WFHelper/releases).

Sharing with friends is off until you turn it on and add a friend. It then links
your PC and your friend's directly, encrypted, while you are in the same squad:
they see your IP address, as they do in the game. The two find each other through
HyperDHT, a public peer-to-peer network whose machines see your IP address and
public key but none of the shared data. No server of ours is involved.

## Building from source

You need Node 22.12 or newer and pnpm 11 (through corepack).

```
corepack enable
pnpm install --frozen-lockfile
pnpm run dev        # run in development
pnpm run dist:win   # build the Windows installer (NSIS)
```

## Credits

- [WFHelper](https://github.com/WFHelper/WFHelper): the original app this fork
  is based on, with thanks to lumurkfox and takoeats for the syndicate pages
- [warframe.market](https://warframe.market): prices and order data
- Digital Extremes' Public Export: item data and images
- [WFCD](https://github.com/WFCD) community projects: the item database
  ([warframe-items](https://github.com/WFCD/warframe-items)), drop tables
  ([drops.warframestat.us](https://drops.warframestat.us)) and the world-state API
- [browse.wf](https://browse.wf): extra item icons
- [sves' arbi analyzer](https://svesk.github.io/arbi/): the arbitration stats
  model this app's analyzer is ported from
- [arbi.guide](https://arbi.guide): the arbitration node tier list
- [Warframe Wiki](https://wiki.warframe.com): Simaris target locations,
  Natahgasa's wares, lich weapon shops and the Tau syndicates' rank costs
- [Sainan/warframe-api-helper](https://github.com/Sainan/warframe-api-helper):
  the original inventory snapshot tool the built-in reader is based on
- AlecaFrame: the `lastData.dat` format the import reads

## Support

This fork is free and open source, with no ads or accounts. The
[Patreon](https://www.patreon.com/WFHelper) belongs to the original project and
helps pay for the hosting this fork also uses.

## Disclaimer

Unofficial fan project, not affiliated with or endorsed by Digital
Extremes. "Warframe" and related assets are property of Digital Extremes
Ltd.

## License

[MIT](LICENSE). The bundled Barlow and Rajdhani fonts in `renderer/fonts/` are
licensed under the SIL Open Font License 1.1.
