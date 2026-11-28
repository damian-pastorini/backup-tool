/**
 * Docker Import Script
 *
 * Loads the export of a WSL mapping of configurations/inspect.config.js into a Docker image (docker import), the first
 * step of "Run in Docker" in the web panel, which then starts the container. See lib/docker/run-docker-import.js.
 *
 * USAGE:
 * - node run-docker-import.js --mapping=3
 *
 * The image is named backup-tool-wsl-<distro>:session and labeled backup-tool.wsl-session, so the Backup Tool always
 * removes it again. Log: logs/docker-import-YYYYMMDD-HHMMSS.log
 */

const { RunDockerImport } = require('./lib/docker/run-docker-import');

new RunDockerImport({args: process.argv.slice(2), rootPath: process.cwd()}).run().catch((error) => {
    console.error('Fatal: '+error.message);
    process.exit(1);
});
