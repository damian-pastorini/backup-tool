/**
 * WSL Import Script
 *
 * Imports the export of a WSL mapping of configurations/inspect.config.js as a new distro (wsl --import).
 * See lib/wsl/run-wsl-import.js. Windows only.
 *
 * USAGE:
 * - node run-wsl-import.js --mapping=3 --name=Ubuntu-24.04-restored --install=D:\WSL\Ubuntu-24.04-restored
 * - optional --default-user=<user name>: without it, the default user of the mapping's distro is used when the export
 *   has it, otherwise the new distro logs in as root
 *
 * The name must not be installed already and the install folder must be new or empty. When stopped, a half imported
 * distro is removed (wsl --unregister) so it can be tried again. Log: logs/wsl-import-YYYYMMDD-HHMMSS.log
 */

const { RunWslImport } = require('./lib/wsl/run-wsl-import');

new RunWslImport({args: process.argv.slice(2), rootPath: process.cwd()}).run().catch((error) => {
    console.error('Fatal: '+error.message);
    process.exit(1);
});
