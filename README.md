<p align="center">
  <img src="docs/icon.png" alt="ViddePlanner" width="96">
</p>

# ViddePlanner

**Your schedule. Offline.** Construction progress planning at MS Project level — completely offline. Your plans are your own files (`.nplan`). No login, no server.

<!-- nedlasting -->
<p align="center">
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner.Setup.0.10.1.exe"><img src="https://img.shields.io/badge/Windows-Download%20.exe-6366f1?style=for-the-badge&logo=windows&logoColor=white" alt="Windows"></a>
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner-0.10.1-arm64.dmg"><img src="https://img.shields.io/badge/Mac%20M1–M4-Download%20.dmg-8b5cf6?style=for-the-badge&logo=apple&logoColor=white" alt="Mac (Apple silicon)"></a>
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner-0.10.1.dmg"><img src="https://img.shields.io/badge/Mac%20Intel-Download%20.dmg-8b5cf6?style=for-the-badge&logo=apple&logoColor=white" alt="Mac (Intel)"></a>
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner_0.10.1_amd64.deb"><img src="https://img.shields.io/badge/Ubuntu%20·%20Debian%20·%20Mint-Download%20.deb-6366f1?style=for-the-badge&logo=ubuntu&logoColor=white" alt="Linux (.deb)"></a>
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner_0.10.1_x86_64.rpm"><img src="https://img.shields.io/badge/Fedora-Download%20.rpm-6366f1?style=for-the-badge&logo=fedora&logoColor=white" alt="Fedora (.rpm)"></a>
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner-0.10.1-x86_64.flatpak"><img src="https://img.shields.io/badge/Bazzite-Download%20Flatpak-8b5cf6?style=for-the-badge&logo=flatpak&logoColor=white" alt="Bazzite / Fedora Atomic (Flatpak)"></a>
  <a href="https://github.com/Doser86/ViddePlanner/releases/download/v0.10.1/ViddePlanner-0.10.1.AppImage"><img src="https://img.shields.io/badge/Linux-Download%20AppImage-6366f1?style=for-the-badge&logo=linux&logoColor=white" alt="Linux (AppImage)"></a>
</p>
<!-- /nedlasting -->

Part of the Vidde family — **ViddeMail**, **ViddePDF**, **ViddePlanner**, **ViddeModel**. Formerly called ViddePlanner. Developed by **Høve Automasjon & Design**.

![ViddePlanner](docs/screenshots/planner-en.png)

> Screenshots use example data only — names, companies and projects are fictional.

## Features

- Full progress planner: table + Gantt, an MS Project-style ribbon (File / Task / Resource / Report / Project / View / Format)
- Dependencies FS/SS/FF/SF with lead/lag, constraints, deadlines, milestones
- Critical path, free slack, resource levelling, baseline, % complete, actual dates
- Resources with working time / rotation / absence, resource sheet, resource usage and overallocation, cost
- Views: Gantt, timeline, calendar, resources, reports, concurrency, network diagram
- Copy / cut / paste tasks, recurring tasks, edit several tasks at once, sorting, keyboard shortcuts like MS Project
- Status date with progress line, "update project to status date", Excel (CSV) export
- **Three-week plan** (look-ahead) with sections, company colours, week count, undo/redo, A3 printing, "pull from master schedule" (always keeps the order of the master schedule)
- Import / export **MS Project XML**; `.mpp` / `.mpx` / `.xer` import when Java/MPXJ is installed
- Light and dark theme, side rail layout matching the rest of the Vidde family
- Update window: new versions are found and installed from inside the app
- Everything stored locally in `.nplan` files

![Three-week plan](docs/screenshots/three-week-plan-en.png)
![Resources](docs/screenshots/resources-en.png)

## Download

Get the latest build from **[Releases](../../releases/latest)**:

| Platform | File |
|----------|------|
| Linux (Zorin / Ubuntu / Debian / Mint) | `.deb` |
| Linux (Fedora) | `.rpm` |
| Linux (Bazzite / Fedora Atomic – recommended) | `.flatpak` |
| Linux (portable) | `.AppImage` |
| Windows | `.exe` |
| macOS | `.dmg` |

**Zorin / Ubuntu:**
```
sudo apt install ~/Downloads/ViddePlanner_<version>_amd64.deb
```

**Fedora:**
```
sudo dnf install ~/Downloads/ViddePlanner_<version>_x86_64.rpm
```

**Bazzite / Fedora Atomic:**
```
flatpak install --user ~/Downloads/ViddePlanner-<version>-x86_64.flatpak
```
Plans and settings are shared between the package formats.

## For MTN-reg customers

ViddePlanner works fully standalone and offline. If you are a customer of the **MTN-reg** portal, ViddePlanner can connect to your portal account and sync schedules between the app and the portal — plan offline in ViddePlanner, and keep it in step with MTN-reg.

## Build from source

```
npm install
npm run build
npx electron-builder --linux deb
```

## License

[MIT](LICENSE) — © 2026 Høve Automasjon & Design
