<div align="center">

# 🏎️ Auto Racer

**A retro-inspired 3D arcade racer for Android and desktop.**

![Auto Racer — illustrated banner](docs/images/auto-racer-banner.svg)

[![Play in browser](https://img.shields.io/badge/Play-in%20your%20browser-35b779?logo=googlechrome&logoColor=white)](https://default-26.github.io/car_game/)
[![Download Android APK](https://img.shields.io/badge/Download-Android%20APK-39a852?logo=android&logoColor=white)](https://github.com/Default-26/car_game/releases/latest/download/Auto-Racer.apk)
[![Latest release](https://img.shields.io/github/v/release/Default-26/car_game?display_name=tag&label=latest%20release)](https://github.com/Default-26/car_game/releases/latest)
[![GitHub stars](https://img.shields.io/github/stars/Default-26/car_game?style=social)](https://github.com/Default-26/car_game/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/Default-26/car_game?style=social)](https://github.com/Default-26/car_game/network/members)
[![Live demo deployment](https://github.com/Default-26/car_game/actions/workflows/pages.yml/badge.svg)](https://github.com/Default-26/car_game/actions/workflows/pages.yml)
[![Android build](https://github.com/Default-26/car_game/actions/workflows/release-android.yml/badge.svg)](https://github.com/Default-26/car_game/actions/workflows/release-android.yml)

</div>

---

## Play now

**[▶ Play Auto Racer in your browser](https://default-26.github.io/car_game/)** — no install needed. For the Android version, [download the latest APK](https://github.com/Default-26/car_game/releases/latest/download/Auto-Racer.apk).

## Screenshots and video

These are real captures from the browser game. I tested a race with acceleration, steering, and handbrake controls; the short video shows the car rotating in the live garage.

[![Watch the 10-second garage video](docs/images/garage-showcase.gif)](docs/images/garage-showcase.webm)

<p align="center">
  <img src="docs/images/game-title.png" alt="Auto Racer title screen" width="49%">
  <img src="docs/images/game-menu.png" alt="Main menu and featured car" width="49%">
</p>
<p align="center">
  <img src="docs/images/game-garage.png" alt="Car selection, tuning, and paint options" width="49%">
  <img src="docs/images/gameplay-race.png" alt="Pixel Sport racing through downtown Chicago" width="49%">
</p>

## About

Auto Racer is a low-poly, PS2-era-inspired 3D arcade racing game built with Three.js. Tune your car, drift through Chicago, race AI rivals, or explore at your own pace. The mobile build includes touch controls and supports offline play.

**Features**

- Three cars, customizable paint, and a detailed Chicago track
- Race, Time Attack, and Free Roam modes
- AI rivals, lap timing, saved records, and car tuning
- Retro pixel-rendering and HD visual modes
- Touch and tilt controls on mobile
- Multiplayer over local Wi-Fi or a phone hotspot

## Download for Android

Use the **Download Android APK** button above to get the latest release, or visit [all releases](https://github.com/Default-26/car_game/releases). If no APK has been published yet, start a release from the **Actions → Build and publish Android APK** workflow or push a version tag such as `v1.0.0`; the workflow builds the APK and attaches `Auto-Racer.apk` to that release.

To install, download `Auto-Racer.apk` on your Android device and allow installation from your browser or file manager when prompted.

> The workflow currently publishes an installable debug-signed APK, not a Play Store-ready build. Installing a future build may require removing the previous one; seamless upgrades require a persistent signing key configured in GitHub Actions.

## Run on desktop

Download and extract the [project archive](https://github.com/Default-26/car_game/raw/readme/auto-racer.zip), install Python 3, then run:

```bash
pip install -r requirements.txt
python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000) in your browser. The full source, assets, and build instructions are included in the archive.

## Controls

| Keyboard | Action |
| --- | --- |
| W / ↑, S / ↓ | Accelerate, brake/reverse |
| A / D, ← / → | Steer |
| Space | Handbrake / drift |
| C, R, P | Change camera, reset car, pause |
| Mobile | On-screen controls; optional tilt steering in Settings |

## Build an Android release

Create and push a version tag (for example `v1.0.0`) to build and publish a GitHub Release automatically. You can also run **Build and publish Android APK** manually from the Actions tab and provide a version tag. The workflow builds from the source archive, so no Android Studio setup is needed on your computer.

## Feedback and contributions

Found a bug or have an idea? [Open an issue](https://github.com/Default-26/car_game/issues). Tried the game? [Tell us what you think](https://github.com/Default-26/car_game/issues/new/choose). If you'd like to support the project, [star the repository](https://github.com/Default-26/car_game/stargazers) or share the browser demo with another player.

## Artwork

The banner is an original vector illustration. The screenshots and video above show the actual game.

---

<div align="center">

Made with 🏁 — have fun and drive safely!

</div>
