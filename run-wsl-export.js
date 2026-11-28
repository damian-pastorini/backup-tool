/**
 * WSL Export Script
 *
 * Exports the distro of a WSL mapping of configurations/inspect.config.js to <destination>\<distro>.tar (or .tar.gz),
 * replacing the previous export. The distro is shut down for the export and started again afterwards, only when it
 * was running before. See lib/wsl/run-wsl-export.js for the steps. Windows only.
 *
 * USAGE:
 * - node run-wsl-export.js --mapping=3 (the number of the WSL mapping, from 1 in the config order)
 * - --triggered-by="schedule: mapping #3" is written in the log header (used by the scheduler)
 *
 * Ctrl+C, closing the console window or the "stop" IPC message (panel and scheduler) stop it: the incomplete file is
 * deleted, the previous export is put back, the distro is started again if it was running, and the log is saved.
 * Log: logs/wsl-export-YYYYMMDD-HHMMSS.log
 */

const { RunWslExport } = require('./lib/wsl/run-wsl-export');

new RunWslExport({args: process.argv.slice(2), rootPath: process.cwd()}).run().catch((error) => {
    console.error('Fatal: '+error.message);
    process.exit(1);
});
