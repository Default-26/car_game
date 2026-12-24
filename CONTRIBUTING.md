# Contributing to Auto Racer

Thanks for your interest in improving Auto Racer! This guide explains how to
run the game locally and how to send a change.

## Ways to contribute

- **Report a bug** — open an issue with your device/browser, what you did,
  what you expected, and what actually happened. A screenshot or short video
  helps a lot.
- **Suggest a feature** — open an issue describing the idea and why it would
  make the game better.
- **Send a pull request** — look for issues labeled
  [`good first issue`](https://github.com/Default-26/car_game/labels/good%20first%20issue)
  if you are new to the project. Comment on the issue before starting so we
  don't duplicate work.

## Run the game locally (desktop / browser)

The full game source ships in the `auto-racer.zip` archive in this
repository. Download and extract it, install Python 3, then:

```bash
pip install -r requirements.txt
python app.py
```

Open <http://127.0.0.1:5000> in your browser. The server is a small Flask
app (`app.py`); the game itself is Three.js/WebGL.

On Windows you can use `run.bat`, and on Linux/macOS `./run.sh`.

## Android build

The Android version is built with Capacitor 6 (see `package.json` and
`capacitor.config.json`). The easiest way to get an APK is the GitHub Actions
workflow **Build and publish Android APK**, which builds from the source
archive and attaches `Auto-Racer.apk` to a GitHub Release — no local Android
Studio setup needed. Pushing a version tag such as `v1.0.0` triggers it
automatically.

Note: the workflow currently publishes a debug-signed APK, so installing a
newer build may require removing the previous one first.

## Pull request checklist

1. Keep changes focused — one fix or feature per pull request.
2. Test in the browser build (and on Android if your change touches touch
   controls or Capacitor config).
3. Describe what changed and how you tested it in the PR description.
4. Don't commit build artifacts, APKs, or `node_modules`.

## Code of conduct

Be kind and constructive. We want this to be a friendly project for new
contributors, including students learning game development.
