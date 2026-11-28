# Backup Tool

One-way backup of local folders to other drives, for example an external disk or a Google Drive for desktop folder. It's written in Node.js. One process (`node .`) serves a small local web panel, which manages the configuration, runs backups by hand and shows their status, and runs the scheduled backups on cron schedules.

Every backup works the same way: an **inspection** compares the sources with their destinations and lists the files that changed, and a **sync** copies only those files.

Source files are never modified or deleted. Destination files are only deleted for the mappings with **Allow remove** turned on (off by default), or when you pass `--allow-remove` to a folder sync.

It also backs up **MySQL databases**: a MySQL mapping dumps a database (tables and data, in the HeidiSQL format) to a dated `.sql` file, straight or through an SSH tunnel, and keeps the last few dumps (see [MySQL mappings](#mysql-mappings)).

On Windows it also backs up **WSL distros**: a WSL mapping exports a distro to a `.tar` file, by hand or on a schedule, and can import that export as a new distro or run it in Docker (see [WSL mappings](#wsl-mappings-windows)).

## Files

| Path | Purpose |
|---|---|
| `index.js`, `lib/`, `public/` | The Backup Tool: the web panel (see [Web panel](#web-panel)) and the scheduler that runs inside the same process (see [Scheduler](#scheduler)). `lib/server/`, `lib/scheduler/` and `lib/config/` hold its code, `public/js/` the panel page's code. |
| `lib/inspect/`, `lib/sync/`, `lib/scripts/`, `lib/common/` | The code of the two scripts below (built-in Node.js modules only). |
| `lib/wsl/`, `lib/docker/` | The code of the WSL mappings: the export and import scripts, the Docker import script, and the Docker sessions of the panel. |
| `lib/mysql/` | The code of the MySQL mappings: the connection (with the optional SSH tunnel), the dump writer and the dump names and rotation. |
| `scripts/tray.ps1`, `scripts/tray.vbs` | The Windows tray version: runs the Backup Tool without a console window, with a tray icon (see [Tray icon](#tray-icon-windows)). |
| `scripts/create-shortcut.ps1` | Creates the desktop shortcuts (see [Desktop shortcuts](#desktop-shortcuts-windows)). |
| `run-inspect-folders.js` | Compares sources with destinations and reports what changed. Copies nothing. Writes sync configs for the changes it finds. |
| `run-sync.js` | Copies new and changed files from the sources to the destinations. |
| `run-wsl-export.js` | Exports the distro of a WSL mapping (see [WSL mappings](#wsl-mappings-windows)). |
| `run-wsl-import.js` | Imports the export of a WSL mapping as a new distro. |
| `run-docker-import.js` | Loads the export of a WSL mapping into a Docker image, the first step of **Run in Docker**. |
| `run-mysql-export.js` | Dumps the database of a MySQL mapping (see [MySQL mappings](#mysql-mappings)). |
| `inspect.config.dist.js` | Example settings and mappings config, to copy as `configurations/inspect.config.js`. |
| `configurations/` | All your configuration (see below). Ignored by this repository; keep it in its own private repository if you want its history. |
| `environments/` | The connection data of the MySQL mappings, passwords included, one JSON file per mapping. Ignored by this repository and kept out of `configurations/`, so the passwords are never committed anywhere. |
| `logs/` | One `inspect-folders-*.log`, `sync-*.log`, `wsl-export-*.log`, `wsl-import-*.log`, `docker-import-*.log` or `mysql-export-*.log` per run, the scheduler's daily logs and its state. Local only, not committed. |

`configurations/` holds:

- `inspect.config.js`: your settings and folder mappings, the main configuration. Edit it from the web panel or by hand.
- `sync.config.js` (optional): the default config for `run-sync.js` when no `--config` or `--config-files` is given.
- `YYYY-MM-DD-HH-MM-SS-sync-config-files.js`: written by each inspection, the exact list of changed files, `{ settings, files: { "source file": ["destination file", ...] } }`, plus `remove: { "destination file": "source file" }` when a mapping with **Allow remove** has copies whose source was deleted. One source can go to several destinations. Older lists, with only the `{ "source file": ... }` part, still work.
- `YYYY-MM-DD-HH-MM-SS-sync.config.js`: written by each inspection, `{ settings, mappings }` with one folder mapping per folder with changes.

Both generated files keep the time tolerance the inspection used (`settings.modifiedTimeThresholdMs`), so a sync of them compares files exactly the same way.

Only the application is committed here. `configurations/` and `logs/` are listed in `.gitignore`, because they contain your own folder paths and file names.

## Requirements

- **Windows 10 or 11** for the tray icon and the desktop shortcuts. The Backup Tool itself (`node .`), the scripts and the web panel run anywhere Node.js does.
- **Node.js 22.12 or newer**, which includes npm. One of the web panel's dependencies (`sanitize-html`) needs it. The MySQL mappings use the `mysql2` and `ssh2` packages, installed by `npm install`; they don't need `mysqldump` or any MySQL client installed. Check with `node --version`.
- **Git**, to download and update the app. Without it, download the ZIP from GitHub instead.
- Read access to the source folders and write access to the backup destinations.
- For WSL mappings only: **WSL 2** with a recent `wsl.exe` (it needs `wsl --export --format` and `wsl --manage`; update with `wsl --update`), and, for **Run in Docker**, **Docker Desktop** installed and running. Nothing needs administrator rights.

## Installation

1. Install Node.js (the LTS version) from <https://nodejs.org>.
2. Download the app and open its folder:

   ```powershell
   git clone https://github.com/damian-pastorini/backup-tool.git
   cd backup-tool
   ```

3. Install the dependencies. This installs `@reldens/server-utils`, which the web panel needs; the two scripts only use built-in Node.js modules.

   ```powershell
   npm install
   ```

4. Set up your configuration, in one of these ways:
   - start the web panel (next step) and use **Add mapping**;
   - copy `inspect.config.dist.js` to `configurations/inspect.config.js` and replace the example paths with your own source and backup folders (see [Mapping options](#mapping-options));
   - if you keep your configuration in its own private repository, clone it as the `configurations` folder: `git clone <your-configuration-repository-url> configurations`.
5. Start the Backup Tool and open <http://localhost:9977>. The same process runs the scheduled backups, so keep it running:

   ```powershell
   node .
   ```

6. Optional, on Windows: create a desktop shortcut (see [Desktop shortcuts](#desktop-shortcuts-windows)).

Each source folder is scanned recursively, so new subfolders are picked up without changing the config.

Run every command from the app's folder, because configs, generated files and `logs/` are all resolved relative to the current directory.

## Updating

```powershell
git pull
npm install
```

Then restart the Backup Tool: close its console window (or use **Exit** on its tray icon) and start it again. Only app updates need a restart; configuration and schedule changes never do.

## Web panel

```powershell
node .            # or: npm start
node . --open     # also opens it in the default browser (or: npm run open)
```

Open <http://localhost:9977> and bookmark it. The port is unusual on purpose, so it doesn't clash with other local development servers.

There are two ways to run the Backup Tool. Both run the same app (panel and schedules), so only one runs at a time: starting it again while it runs only opens the panel.

- **Console version, any OS:** `node .` in a terminal, or the console desktop shortcut on Windows.
- **Tray version, Windows only:** no console window, a tray icon instead (see [Tray icon](#tray-icon-windows)).

### Console window

The console window shows every run as it happens: panel runs get a `STARTED` line, the script's own output and a `FINISHED` line with its exit code; scheduled runs are logged with the time and the job name. Its title (visible when you hover the taskbar button) says `RUNNING` while a panel run is in progress, and `idle` otherwise. Closing the console window stops the panel and the schedules, and cancels the running syncs and inspections; their scripts still save their logs, marked `Status: INTERRUPTED`. Closing the browser tab doesn't stop anything.

### Tray icon (Windows)

The tray version starts the Backup Tool without a console window and shows its icon in the Windows notification area (the tray, next to the clock):

- **Double-click** the icon to open the panel.
- **Right-click** for **Open panel**, **Open logs folder** and **Exit**.
- The tooltip shows whether a job is running, how many Docker sessions are running, and when the next scheduled run is.
- **Exit** stops the Backup Tool cleanly: the running inspections, syncs and exports save their logs (marked `Status: INTERRUPTED`) before it closes. When Docker sessions are running, it first asks "There are running docker instances, closing this will kill them" with Yes and No; Yes removes their containers and images.
- If the Backup Tool stops unexpectedly, a Windows notification says so and the menu shows **Restart**.
- What the console window would show goes to `logs/console-YYYYMMDD.log`.
- If the Backup Tool is already running (for example `node .` in a terminal), the tray icon controls that process instead of starting a second one, and its **Exit** stops it.

Start it with the tray desktop shortcut, or from a terminal:

```powershell
wscript scripts\tray.vbs -Open
```

`tray.vbs` only starts `scripts\tray.ps1` without showing a PowerShell window; `-Open` opens the panel in the browser.

### Desktop shortcuts (Windows)

The shortcuts aren't kept in the project because they contain the full path of the folder where you installed it. Create them on each computer, from the app's folder:

| Command | Creates | Runs |
|---|---|---|
| `npm run shortcut` | **Backup Tool** | the tray version, and opens the panel |
| `npm run shortcut -- -Console` | **Backup Tool (console)** | `node index.js --open` in a minimized console window, and opens the panel |

Run them again after moving the app's folder. To create them by hand instead, make a desktop shortcut with **Start in** set to the app's folder and this target:

- tray version: `C:\Windows\System32\wscript.exe "<app folder>\scripts\tray.vbs" -Open`
- console version: `"<path to node.exe>" index.js --open` (find the path with `where node`)

### What the panel shows

- **Status cards:** the last real backup, the last inspection, what is still pending, whether every mapped folder can be reached, and the scheduler (running or not, its next run, its last result and any schedule problems).
- **Run:** starts an inspection, or a sync with any config. "Dry run" is on by default. A real sync needs a second click to confirm. **Stop** ends the run cleanly, and the log is still written.
- **Live output:** the console output of the running script.
- **Mappings:** the settings (time tolerance, general schedule, log removal) and the folder mappings from `configurations/inspect.config.js`, with a check that each folder exists. You can add, edit, delete, enable, disable and schedule mappings, and inspect or sync a single mapping (see below).
- **History:** every log, with its result. Scheduled runs are marked **scheduled**. Click **View** to see the copied, removed and failed files.
- **Sync configs:** every config, with its list of files or folders.

### Editing mappings

**Add mapping**, **Edit** and **Delete** in the Mappings section change `configurations/inspect.config.js`. The **Mapping type** at the top of the editor is **Folders Sync** (everything in this section), **WSL import/export** (see [WSL mappings](#wsl-mappings-windows)) or **MySQL export** (see [MySQL mappings](#mysql-mappings)). A folder mapping has one source folder, one or more destination folders, and the filters described in [Mapping options](#mapping-options) (the size limit is entered in MB).

**Browse...** opens a folder picker. Browsers don't give web pages the full path of a folder you pick, so the panel lists your drives and folders itself. Click through them, or type or paste a path and press **Go**. **Create folder here** makes a new folder, which is handy for a new backup destination: the inspection skips destinations that don't exist yet.

Saving checks that:

- every path is a full path (`D:\folder` or `\\server\share`);
- no destination is the source folder, inside it, or contains it;
- the same source isn't already copied to the same destination by another mapping.

**Allow remove** (`allowRemove`, off by default) also deletes, from that mapping's destinations, the copies of files deleted from the source. Like every change, it goes through the inspection first: the inspection lists those copies (`Missing in source` in its log, `remove` in the generated file list), and the sync deletes only the listed copies, and only if their source still doesn't exist. Files skipped by the mapping's filters are never removed. If any source folder or file can't be read during the inspection, it doesn't list removals for that destination, because an unreadable file would look deleted.

Folders that don't exist right now (for example an unplugged disk) are allowed, with a warning. Each save rewrites the whole file in a standard format, so comments or custom formatting in it are not kept. If `configurations/` is a git repository, commit the file there to keep its history.

### Enabling, disabling and running single mappings

Each mapping is numbered (`#1`, `#2`, ...) in the order of the config file, and has an **Enabled** switch (also in the editor):

- **Disabled** mappings stay in the file but are skipped by full inspections and by folder syncs of `inspect.config.js`. The Mappings card doesn't warn about their missing folders.
- **Inspect** inspects only that mapping (`node run-inspect-folders.js --mapping=<number>`). Its generated file list then only has that mapping's changes; the Pending sync card and the History say so.
- **Sync** works like every backup: it inspects only that mapping, then, only if the inspection found changes, syncs the file list it generated. It needs a second click to confirm.

The Inspect and Sync buttons are off for disabled mappings and while another job runs.

### Settings

The settings at the top of the Mappings section are saved with **Save settings** in `configurations/inspect.config.js`:

- **Time tolerance** (`settings.modifiedTimeThresholdMs`, entered in seconds), explained in [How files are compared](#how-files-are-compared). Until you save a value, the default of 2 seconds is used.
- **General schedule** (`settings.schedule`): on/off and a cron expression, see [Scheduler](#scheduler).
- **Remove old logs** (`settings.logs`): on by default, removes logs older than the given number of days (30 by default). Turn it off to keep every log.

### Schedules in the panel

Each mapping has a **Scheduled** checkbox and shows its schedule and next run. Its own cron expression is set in the mapping editor; leave it empty to use the general schedule.

**Edit schedule...** (next to the general schedule and in the mapping editor) opens a schedule builder: every few minutes, every hour, every day at a time, on some days of the week, every month on a day, or any custom cron expression. It shows what the expression means and its next 3 run times before you use it. You can also type an expression directly.

The panel serves plain HTTP only. There is no SSL, no HTTPS redirect and no HSTS. It has no login and listens on `127.0.0.1` only. To use another address or port, set environment variables before starting it:

```powershell
$env:BACKUP_TOOL_PORT = '9988'; $env:BACKUP_TOOL_HOST = '0.0.0.0'; node .
```

The panel runs one job of its own at a time. Scheduled jobs run alongside it, but a mapping is never run by the panel and a schedule at the same time: the panel refuses to start a run on a mapping a schedule is working on, and a schedule skips a mapping a panel run is working on. The panel is built on `AppServerFactory` from [`@reldens/server-utils`](https://www.npmjs.com/package/@reldens/server-utils).

## Scheduler

The scheduled backups run inside the Backup Tool's own process (`node .`), next to the web panel; there is nothing else to start. The panel only edits the configuration, and the schedules run as long as that process runs, whether a browser tab is open or not.

**Adding or changing schedules never needs a restart:** every minute the scheduler reads `configurations/inspect.config.js` again, so changes made in the panel (or by hand) apply within a minute, and it starts the jobs that are due.

If a second Backup Tool process is started on another port, only the first one runs the schedules; the second one's Scheduler card says so. Ctrl+C, closing the console window or the tray icon's **Exit** stops the schedules; the inspections and syncs that were running still save their logs, marked `Status: INTERRUPTED`.

Each job:

1. runs an **inspection** of its mappings (`run-inspect-folders.js --mapping=...`);
2. only if the inspection found changes, runs a **sync** of the file list the inspection generated (`run-sync.js --config-files=...`). Nothing is deleted from the destinations, except the copies of deleted files for the mappings with **Allow remove** (see [Editing mappings](#editing-mappings)).

A WSL or MySQL mapping's job runs its export instead (`run-wsl-export.js` or `run-mysql-export.js --mapping=...`), see [WSL mappings](#wsl-mappings-windows) and [MySQL mappings](#mysql-mappings).

Jobs run in parallel; each job's inspection and sync run as their own child processes. A mapping that is still being inspected or synced is never started again by another job, or by the panel, until it finishes: the other job skips it and logs that.

### Which mappings run when

A mapping is only scheduled when the mapping is **Enabled** and its **Scheduled** checkbox is on. Then:

| General schedule | Mapping's own cron | Runs |
|---|---|---|
| on | empty | in the general job, together with the other mappings like it, on the general cron |
| on | set | in its own job, on its own cron (it overrides the general one) |
| off | set | in its own job, on its own cron |
| off | empty | in its own job, on the general cron |

A scheduled WSL or MySQL mapping always runs in its own job, on its own cron or, when it has none, on the general cron. It's never grouped with the folder mappings in the general job, because an export is not an inspection.

Disabled mappings, and mappings whose **Scheduled** checkbox is off, are never scheduled. Problems, like a scheduled mapping with no cron anywhere, show on the panel's Scheduler card and in the scheduler's log.

### Cron expressions

Standard 5-field cron expressions, in local time: `minute hour day-of-month month day-of-week`. Examples:

| Expression | Runs |
|---|---|
| `0 3 * * *` | every day at 03:00 |
| `*/30 * * * *` | every 30 minutes |
| `0 */6 * * *` | every 6 hours |
| `30 2 * * 1-5` | at 02:30, Monday to Friday |
| `0 4 1 * *` | at 04:00 on the 1st of every month |

Fields accept `*`, numbers, ranges (`1-5`), steps (`*/15`, `0-30/10`), lists (`1,15`), month and weekday names (`JAN`, `MON`), and `7` for Sunday. `@hourly`, `@daily`, `@weekly`, `@monthly` and `@yearly` work too. When both the day of month and the day of week are set, a day matches if either does, like in standard cron.

Runs that were due while the scheduler wasn't running (PC off, scheduler stopped) are not made up later; the next due run catches all the changes anyway.

### Scheduler files

- `logs/scheduler-YYYYMMDD.log`: what the scheduler did, one file per day (jobs started, skipped and finished, and their scripts' output).
- `logs/scheduler-state.json`: the last result of each job, kept across restarts for the panel's Scheduler card.
- `logs/scheduler.lock`: stops a second Backup Tool process from running the same schedules.

## MySQL mappings

A MySQL mapping dumps a whole database, its tables and their data, to a `.sql` file in the destination folder. Choose **MySQL export** as the **Mapping type** in the mapping editor, then set:

- **Database host**, **Port** (3306 by default), **Database**, **User** and **Password**.
- **Connect through an SSH tunnel** (optional): **SSH host**, **SSH port** (22 by default), **SSH user**, **SSH key** (the full path of the private key file) and **SSH key password** (when the key has one). The database host and port are then the ones seen from the SSH server, usually `127.0.0.1` and `3306`.
- **Destination folder**, where the dumps are saved. **Browse...** opens the folder picker.
- **Rotate** (4 by default): how many previous dumps to keep after each export. 0 keeps none, only the new one.
- **Enabled** and **Scheduled**, like any mapping.

### Where the connection is saved

The connection data, passwords included, is **not** saved in `configurations/inspect.config.js`. Each MySQL mapping has its own file in `environments/`, like `environments/127_0_0_1-newssh_example_com-reldens.json`, and the mapping only keeps its name (`environment`). `environments/` is ignored by git, so the passwords are never committed, neither with the app nor with the `configurations/` repository.

Saving the mapping in the panel creates or updates its file; deleting the mapping deletes it. The panel never receives the passwords: their fields show "saved, leave empty to keep it", and an empty field keeps the saved password. To copy the mappings to another computer, copy `environments/` too.

### Export

**Export** (a second click confirms) runs `run-mysql-export.js`, which:

1. connects to the database, straight or through the SSH tunnel;
2. writes the dump in the same format HeidiSQL exports: the `SET` header (UTF-8, time zone `+00:00`, foreign key checks off), then, for every table in name order, its `CREATE TABLE IF NOT EXISTS` and its rows as `INSERT INTO ... VALUES` with one tab-indented row per line, in statements of about 1 MB, and the `SET` footer that restores the session. Text is escaped like MySQL does, binary values are written as `0x...` hex, and generated columns are left out of the inserts because MySQL computes them. Views, triggers and stored procedures are not exported;
3. writes it to a `.partial` file first, and only renames it to its real name when it's complete:

   `[database host]-[tunnel host]-[database]-[Y-m-d-H-i-s].sql`, for example `192_168_1_10-newssh_dwdeveloper_com-reldens-2026-11-28-14-30-05.sql`

   The tunnel host is only there when the SSH tunnel is used. Every dot (and any other character that isn't a letter, a number, `-` or `_`) becomes an underscore;
4. **rotates**: it keeps the newest **Rotate** previous dumps of this mapping (the files in the destination folder with the same `[database host]-[tunnel host]-[database]-` name and a date) and deletes the older ones. Other files are never touched.

A failed or stopped export deletes its `.partial` file and never deletes any previous dump. The rows read are only the ones in the database when each table is read, so for a consistent dump of a busy database, run it when nothing writes to it.

## WSL mappings (Windows)

A WSL mapping backs up a whole WSL distro: its files, installed packages, users and permissions. Its export can be imported again as a new distro, or run in Docker. Choose **WSL import/export** as the **Mapping type** in the mapping editor, then:

- **WSL distro to export:** the installed distros, found automatically (from the registry), with whether each one is running. New or moved distros show up by themselves.
- **Destination folder:** where the export is saved, as `<distro>.tar` (or `.tar.gz`). An external disk works too. **Browse...** opens the same folder picker as the folder mappings.
- **Export format:** `tar` (faster) or `tar.gz` (smaller, slower). Both can be imported again and loaded into Docker.
- **Enabled** and **Scheduled**, like any mapping.

The mapping row shows the distro (running, stopped or not installed), the export file with its size and date, and the buttons **Export**, **Run in Docker**, **Import**, **Edit** and **Delete**. WSL mappings are never inspected or synced; full inspections and syncs skip them.

### Export

**Export** first shows a confirmation with what will happen: the distro is shut down to run the export and started again afterwards, the export file, the estimated size and the free space. When the file already exists, it adds in red: "The file already exists, this export will overwrite it." The export runs only after **Export** is confirmed. Then `run-wsl-export.js`:

1. **Checks the space.** It measures the space the files inside the distro use (`df` inside it, as root) and adds 10%; a plain `tar` export is never estimated smaller than the previous one. The destination must have room for one more full copy, because the previous export is kept until the new one is complete. If there isn't enough room, it stops here with an error and nothing is changed. Measuring starts a stopped distro; it's shut down again in the next step.
2. **Shuts the distro down** with `wsl --terminate <distro>`: only that distro, the others keep running. It notes whether the distro was running before.
3. **Keeps the previous export** by renaming it to `original-YYYY-MM-DD-HH-MM-SS-<distro>.tar`.
4. **Exports** with `wsl --export`. The live output shows how much has been written.
5. **On success,** deletes the `original-` file, so there are never more than two copies. **On failure or Stop,** it deletes the incomplete file and renames the `original-` file back, so the last good export is never lost.
6. **Starts the distro again, only if it was running before.** It's kept running with a hidden `sleep infinity` process (like an open terminal would), so its services start again. Its open terminals and the programs started by hand in it are not reopened. A distro that was stopped stays stopped.

Two exports, imports or Docker imports of the same distro never run at the same time, even from two mappings: `logs/wsl-<distro>.lock` holds the running one.

**Scheduled exports** run without asking. Turning **Scheduled** on for a WSL mapping (in the row or in the editor) first shows a warning saying so, because each scheduled export shuts the distro down and overwrites the previous export file.

### Run in Docker

**Run in Docker** needs an export and Docker Desktop running; the button says why when it's off. It:

1. loads the export into a Docker image, `backup-tool-wsl-<distro>:session` (`run-docker-import.js`, shown in the live output, it can take a while);
2. starts a container from it in the background, `backup-tool-wsl-<distro>`;
3. opens a console window with a shell in the container, as the distro's default user (root when it has none).

Docker decides where the image and the container are stored (Docker Desktop's own disk). Docker runs one process in a container, so services that need systemd don't start by themselves, and `/mnt/c` and the Windows integration of WSL aren't there.

Closing the console window does not stop the container. While it runs, the row shows **Docker session running** with **Open shell** (opens another console window) and **Stop**. **Stop** asks "Stopping the docker, proceed?" with Yes and No, and the red alert "This will kill the containers". Yes removes the container, then its image. The export file is never touched.

Docker sessions run as long as the Backup Tool runs, also in the tray. When it closes, they are stopped and their containers and images removed:

- **Tray Exit:** asks first, see [Tray icon](#tray-icon-windows).
- **Ctrl+C in the console window:** asks first in the console, `(y/n)`. A second Ctrl+C closes anyway.
- **Closing the console window:** Windows doesn't let a program cancel that, so they're removed without asking.
- **Crash, PC shutdown or anything not removed in time:** at its next start, the Backup Tool removes every container and image it created (they're labeled `backup-tool.wsl-session`).

If a container ends on its own (for example Docker Desktop was closed), the next status check notices it and removes its image too.

### Import

**Import** restores the export as a new distro; the mapping's distro itself is not changed. It asks for:

- **New distro name:** letters, numbers, dots, dashes and underscores, not installed already. The default is `<distro>-restored`.
- **Install folder:** new or empty, the new distro's disk is saved there.
- **Default user (optional):** empty uses the default user of the mapping's distro when the export has that user, otherwise the new distro logs in as root.

`run-wsl-import.js` checks the name, the folder and the free space (about the export's size for a `tar`, more for a `tar.gz`), runs `wsl --import`, then sets the default user with `wsl --manage <name> --set-default-user`. When it fails or is stopped, a half imported distro is removed (`wsl --unregister`), so it can be tried again with the same name. Open the new distro with `wsl -d <name>`; remove it with `wsl --unregister <name>`.

## Command-line workflow

The web panel runs these same commands.

```powershell
# 1. Find what changed (copies nothing)
node run-inspect-folders.js

# 2. Preview the copy using the generated file list
node run-sync.js --config-files=YYYY-MM-DD-HH-MM-SS-sync-config-files.js --dry-run

# 3. Copy for real
node run-sync.js --config-files=YYYY-MM-DD-HH-MM-SS-sync-config-files.js
```

In steps 2 and 3, use the file name that step 1 prints on its `File config: ...` line. `run-sync.js` looks for config names in the current folder first, then in `configurations/`, so the file name alone is enough.

Alternatively, skip the inspect step and let the sync scan every folder itself:

```powershell
node run-sync.js --config=inspect.config.js --dry-run
node run-sync.js --config=inspect.config.js
```

## Commands

### `node run-inspect-folders.js [--with-hash] [--modified-time-threshold=<time>] [--mapping=<numbers>]`

- Reads `configurations/inspect.config.js`. The name is fixed.
- For each enabled mapping and each destination, walks the source tree and compares every file with its copy in the destination (see [How files are compared](#how-files-are-compared)). Disabled mappings are skipped.
- `--mapping=2` (or `--mapping=1,3`) inspects only those mappings, numbered from 1 in the config order, even if they are disabled.
- Skips any source or destination root that does not exist, and prints `Origin not found` or `Destination not found`. To fill a brand-new destination, use the folder-mode sync instead.
- For the mappings with `allowRemove: true`, also lists the destination files whose source no longer exists (respecting the filters).
- Prints the folders that have changes, with their counts of new, modified and to-remove files.
- If anything changed, writes both configs to `configurations/`.
- Always writes `logs/inspect-folders-<timestamp>.log`.

### `node run-sync.js [options]`

| Option | Effect |
|---|---|
| `--dry-run` | Shows and logs what would be copied or removed, without changing anything. |
| `--config=<file>` | Folder mode with the given config. Any file with a `mappings` array works, including `inspect.config.js`. Disabled mappings are skipped. |
| `--mapping=<numbers>` | Folder mode only: syncs only those mappings (`--mapping=2` or `--mapping=1,3`, numbered from 1 in the config order), even if they are disabled. |
| `--config-files=<file>` | File mode: syncs only the files listed in the given file, and deletes the copies in its `remove` list whose source still doesn't exist. |
| `--with-hash` | When the size matches but the source is newer, compares MD5 hashes before copying. |
| `--modified-time-threshold=<time>` | How much newer the source must be to count as changed (see [How files are compared](#how-files-are-compared)). In milliseconds (`2000`) or with a unit (`2s`, `500ms`). Overrides `settings.modifiedTimeThresholdMs` from the config. The inspect script takes it too. |
| `--allow-remove` | Folder mode only: deletes destination files that no longer exist in the source, respecting the filters, for every mapping of the run (without it, only for the mappings with `allowRemove: true`). It is skipped for a destination when a source folder or file could not be read. It has no effect in file mode. |

When no config option is given, the script picks its config like this:

1. If `configurations/sync-config-files.js` exists, it runs in file mode with that file.
2. Otherwise it runs in folder mode with `configurations/sync.config.js`. If that file doesn't exist either, it stops with `Config file not found`.

### `node run-wsl-export.js --mapping=<number>`

Exports the distro of that WSL mapping (numbered from 1 in the config order), see [Export](#export). `--triggered-by=<text>` is written in the log header (the scheduler uses it). Exit code 1 when it fails.

### `node run-wsl-import.js --mapping=<number> --name=<new name> --install=<folder> [--default-user=<user>]`

Imports the export of that WSL mapping as a new distro, see [Import](#import).

### `node run-mysql-export.js --mapping=<number>`

Dumps the database of that MySQL mapping, then rotates its previous dumps, see [MySQL mappings](#mysql-mappings). `--triggered-by=<text>` is written in the log header (the scheduler uses it). Exit code 1 when it fails.

### `node run-docker-import.js --mapping=<number>`

Loads the export of that WSL mapping into the Docker image `backup-tool-wsl-<distro>:session`. From the command line it only creates the image; the panel's **Run in Docker** also starts the container and opens the shell. Remove the image with `docker image rm backup-tool-wsl-<distro>:session`.

### Stopping

Ctrl+C, **Stop** in the web panel, or closing the console window ends a run. The log is still written, with `Status: INTERRUPTED`. An inspection also writes the configs it has collected up to that point. A stopped export puts the previous export back and starts the distro again if it was running; a stopped import removes the half imported distro; a stopped Docker import removes the image; a stopped MySQL export deletes its incomplete dump and removes no previous one.

## How files are compared

Both scripts use the same rules:

1. If the destination file is missing, the file is copied (`new`).
2. If the sizes differ, the file is copied (`modified`).
3. If the sizes match but the source's modified time is newer by more than the time tolerance:
   - without `--with-hash`, the file is copied;
   - with `--with-hash`, the MD5 hashes are compared and the file is copied only if they differ. Files over the hash size limit, and files whose hashing times out, are copied anyway and listed under `HASH ERRORS`.
4. Otherwise the file is already in sync (`OK`).

A destination file with the same size, and a modified time that is newer, the same, or older by no more than the tolerance, is never overwritten.

The time tolerance comes from, in this order:

1. the `--modified-time-threshold` flag;
2. `settings.modifiedTimeThresholdMs` in the config being used (set from the panel's **Time tolerance** field for `inspect.config.js`, and copied into each generated config);
3. the default, 2 seconds.

**Why 2 seconds:** FAT32 disks store modified times in 2-second steps. exFAT disks can store exact times, but many copy tools still write them in 2-second steps. A file copied that way can look up to 2 seconds older than its source, although it's identical. Without the tolerance, every such file would be copied again. Use 0 for an exact comparison. Each log header records the value used.

| Hash limit | Inspect | Sync |
|---|---|---|
| Max file size | 100 MB | 500 MB |
| Timeout per file | 10 s | 30 s |

Hashing reads both files completely. For files that a cloud drive (such as Google Drive for desktop) only streams on demand, that means downloading them.

After each copy, the sync sets the destination's modified time to match the source, then checks the copy. It compares sizes, and also hashes if the timestamps still differ by more than the threshold. A failed check is listed under `ERRORS`.

Google Drive shortcut files (`.gdoc`, `.gsheet`, `.gslides`, `.gform`, `.gmap`) are always skipped.

## Mapping options

Format of `configurations/inspect.config.js` (the web panel writes the same fields):

```js
module.exports = {
    settings: {
        modifiedTimeThresholdMs: 2000,           // time tolerance (optional, default 2000)
        schedule: {                              // the general schedule (optional)
            enabled: true,
            cron: '0 3 * * *'
        },
        logs: {                                  // log removal (optional, on by default, 30 days)
            removeOldLogs: true,
            keepDays: 30
        }
    },
    mappings: [
        {
            from: 'C:\\source\\documents',
            to: ['X:\\backup-1\\documents', 'Y:\\backup-2\\documents'],
            enabled: true,                       // false skips it in full inspections, syncs and schedules (default true)
            allowRemove: false,                  // true also deletes the copies of files deleted from the source (default false)
            schedule: {                          // optional, off by default
                enabled: true,
                cron: ''                         // empty = the general schedule
            },
            includeExtensions: [],               // only these extensions (empty = all), lowercase with the dot
            excludeExtensions: ['.tmp', '.log'],
            maxSizeBytes: 0,                     // skip files larger than this (0 = no limit)
            excludeHidden: true,                 // skip any path segment starting with "."
            excludeSystem: true,                 // skip System Volume Information, $RECYCLE.BIN, desktop.ini, Thumbs.db
            excludeNames: ['node_modules']       // skip any file or folder with exactly these names
        }
    ]
};
```

A WSL mapping has only these fields:

```js
{
    type: 'wsl',                                 // without "type", a mapping is a folder mapping
    distro: 'Ubuntu-24.04',                      // the name shown by wsl --list
    to: ['X:\\backup\\wsl'],                     // one folder, the export is saved there as Ubuntu-24.04.tar
    format: 'tar',                               // 'tar' (default) or 'tar.gz'
    enabled: true,
    schedule: {enabled: false, cron: ''}         // like the folder mappings
}
```

A MySQL mapping has only these fields; its connection is in its `environments/` file:

```js
{
    type: 'mysql',
    environment: '127_0_0_1-newssh_example_com-reldens.json', // the file in environments/
    to: ['X:\\backup\\databases'],                   // one folder
    rotate: 4,                                         // previous dumps kept after each export (0 = none)
    enabled: true,
    schedule: {enabled: false, cron: ''}
}
```

And its `environments/` file (the panel writes it):

```json
{
    "host": "127.0.0.1",
    "port": 3306,
    "user": "backup",
    "password": "...",
    "database": "reldens",
    "ssh": {
        "enabled": true,
        "host": "newssh.example.com",
        "port": 22,
        "user": "me",
        "keyPath": "C:\\Users\\me\\.ssh\\id_rsa",
        "keyPassword": "..."
    }
}
```

`to` is an array, and each destination is processed separately. Filters apply in folder mode only. In file mode the list is used as it is, because the inspect step has already filtered it.

## Logs

The name of `logs/sync-YYYYMMDD-HHMMSS.log` uses local time. The `Timestamp:` line inside the file is in UTC. Logs and generated configs are never overwritten: when two runs finish in the same second, the second file gets a `-2` suffix (`-3`, ...). Each sync log contains:

- A header with who started it (`Triggered By:` for scheduled runs), the config used, the dry-run, allow-remove and hash flags, the time tolerance and (for folder configs) which mappings ran. Interrupted runs also have a `Status: INTERRUPTED` line.
- `HASH ERRORS`
- `ALREADY SYNCED FILES`, one `OK | name | src -> dst` line per file.
- `UPDATED FILES`, one `SYNC | name | src -> dst` line per file. In a dry run, these are the files that would be copied.
- `REMOVED FILES`, one `RM | name | path` line per file. In a dry run, these are the files that would be removed.
- `ERRORS`

The **Last backup** card and the **History** table in the web panel show the latest synced files. Without the panel, open the newest `sync-*.log` whose header says `Dry Run: NO`, and read its `UPDATED FILES` section.

Each MySQL export writes `logs/mysql-export-*.log`: a header with the mapping, its environment file, the database, the host, the SSH tunnel, the file, the number of tables and rows, the size, the rotation and how many old dumps it removed, then its `STEPS` and `ERRORS`. Each WSL export, WSL import and Docker import writes `logs/wsl-export-*.log`, `logs/wsl-import-*.log` or `logs/docker-import-*.log`: a header with the mapping, the distro, the file, the result and the duration (and, for exports, the format, whether the distro was running and restarted, the estimated and exported size and the free space), then the `STEPS` it took, with their times, and its `ERRORS`. The History table shows them with their result.

**Old logs are removed by default.** The scheduler removes `sync-*`, `inspect-folders-*`, `wsl-export-*`, `wsl-import-*`, `docker-import-*`, `mysql-export-*`, `scheduler-*` and `console-*` logs older than `settings.logs.keepDays` (30 days) when it starts and once a day. Set `settings.logs.removeOldLogs` to `false` (the panel's **Remove old logs** checkbox) to keep every log. Other files in `logs/` are never removed.
