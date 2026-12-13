# Chalkd privacy statement

_Effective December 13, 2026. Applies to Chalkd on Windows and Linux._

Chalkd is a whiteboard app that runs entirely on your computer. It has no accounts, no servers, no analytics, no ads, no crash reporting and no automatic updates. Chalkd does not collect, send or share your boards, your documents, your settings or anything about you.

## What Chalkd stores, and where

Everything stays on your computer, in these places:

| What                                                                                 | Windows                         | Linux                           |
| ------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------- |
| Notebooks and boards, including imported pictures and PDFs                           | `Documents\Chalkd`              | `~/Documents/Chalkd`            |
| Settings (tools, colors, theme, library folder, last open board, last export folder) | `%APPDATA%\chalkd`              | `~/.config/chalkd`              |
| Documents printed to the Chalkd printer, until they become boards                    | `%LOCALAPPDATA%\Chalkd Printer` | `~/.local/share/chalkd/printed` |
| App files                                                                            | `%LOCALAPPDATA%\chalkd`         | `/usr/lib/chalkd`               |

You can move the notebooks and boards to another folder in Settings › Storage.

- **Imports.** When you import a picture or PDF, Chalkd copies it into the board file. The original file is not changed.
- **The Chalkd printer.** A document printed to Chalkd is saved to the printer folder above and then opened as a new board. The printed file is deleted once the board is made. On Windows, adding the printer turns on Windows' own print log (`Microsoft-Windows-PrintService/Operational`), so Chalkd can tell when a job has finished and what it is called. Windows keeps that log on your computer and manages its size.
- **Exports.** PDF and PNG exports are saved only where you choose.
- **Undo history** is kept in memory only and is gone when Chalkd closes.

## Network use

Chalkd's own code makes no network connections. One part of the framework it is built on can connect. Chalkd is built on Electron (Chromium), and on Linux, Electron may download a spell-check dictionary for your language from Google's servers the first time it runs. That download sends none of your boards or documents. On Windows, spell checking uses Windows' own built-in spell checker, with no download.

If your Documents folder is synced by a cloud service (for example OneDrive), that service syncs your boards like any other files, under its own privacy terms. Chalkd itself does not sync anything.

## Keeping and deleting data

- Boards stay until you delete them. Deleting a board or notebook in Chalkd moves it to the system trash (the Recycle Bin on Windows), where you can restore it or delete it for good.
- Pictures and PDFs that no board uses any more are removed from the board file the next time the board opens.
- Uninstalling Chalkd removes the app and the Chalkd printer. It leaves your boards and settings, so you don't lose your work. To remove them too, delete the folders listed above. On Windows, you can turn the print log off again with `wevtutil set-log Microsoft-Windows-PrintService/Operational /enabled:false` (as an administrator).

## Security

Your data is protected by your computer's own account and file permissions. Chalkd's files are stored in your user folders, and Chalkd adds no encryption of its own. On Linux, the printer saves each job as the user who printed it, readable only by that user. Anyone who can sign in to your account, or who can read your Documents folder, can open your boards. So on shared or school computers, keep the library folder somewhere only you can reach.

## Your controls

- Choose where boards are kept (Settings › Storage).
- Delete any board, notebook or export at any time.
- Add or remove the Chalkd printer (Settings › Printing on Windows; `npm run printer:install` / `printer:uninstall` for a source install on Linux; the Linux package adds it and removes it with the package).
- Turn off the board background in exports to leave out its color and pattern.

## Children and schools

Chalkd is made for teachers to use in class. Because it collects nothing and sends nothing, it doesn't receive any information about students. Whatever a teacher writes on a board, or imports into one, stays on that teacher's computer.

## Changes and contact

If Chalkd ever starts collecting or sending data, this statement will be updated before that version is released, and the change will be listed in the release notes. Earlier versions of this statement are in this file's history on GitHub.

Questions: open an issue at <https://github.com/DibsCodes/chalkd/issues>.
