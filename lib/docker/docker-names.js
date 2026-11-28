/**
 * Docker Names
 *
 * The names and the label of the Docker images and containers the Backup Tool creates from WSL exports, so they can
 * always be found and removed again (when a session is stopped, when the Backup Tool closes, and at its next start
 * after a crash). Also runs the docker CLI. No dependencies.
 */

const { execFile } = require('child_process');

class DockerNames
{

    constructor()
    {
        this.label = 'backup-tool.wsl-session';
    }

    slug(distro)
    {
        let slug = String(distro || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '');
        return '' === slug ? 'distro' : slug;
    }

    imageName(distro)
    {
        return 'backup-tool-wsl-'+this.slug(distro)+':session';
    }

    containerName(distro)
    {
        return 'backup-tool-wsl-'+this.slug(distro);
    }

    run(args, timeoutMs)
    {
        return new Promise((resolve) => {
            execFile('docker', args, {windowsHide: true, timeout: timeoutMs || 60000, maxBuffer: 16*1024*1024}, (error, stdout, stderr) => {
                resolve({
                    code: error ? ('number' === typeof error.code ? error.code : -1) : 0,
                    notInstalled: !!(error && 'ENOENT' === error.code),
                    stdout: String(stdout || '').replace(/\r/g, ''),
                    stderr: String(stderr || '').replace(/\r/g, ''),
                    error: error ? error.message : ''
                });
            });
        });
    }

    async check()
    {
        let result = await this.run(['version', '--format', '{{.Server.Version}}'], 15000);
        if(result.notInstalled){
            return {available: false, error: 'Docker is not installed (the docker command was not found).'};
        }
        if(0 !== result.code || '' === result.stdout.trim()){
            return {available: false, error: 'Docker is installed but not running, start Docker Desktop.'};
        }
        return {available: true, error: '', version: result.stdout.trim()};
    }

}

module.exports.DockerNames = DockerNames;
