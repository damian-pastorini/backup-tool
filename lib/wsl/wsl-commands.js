/**
 * WSL Commands
 *
 * Runs wsl.exe and reg.exe for the WSL mappings: the installed distros (from the registry, so new or moved distros
 * are found without any config), which ones are running, the space used inside a distro, stopping and starting a
 * distro, and its default user. Windows only. No dependencies.
 */

const path = require('path');
const { execFile, spawn } = require('child_process');

class WslCommands
{

    constructor()
    {
        this.registryKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss';
        // without WSL_UTF8, wsl.exe prints its lists and messages in UTF-16:
        this.env = Object.assign({}, process.env, {WSL_UTF8: '1'});
        this.distroNamePattern = /^[A-Za-z0-9._-]{1,64}$/;
        this.keepRunningScript = path.join(__dirname, '..', '..', 'scripts', 'keep-distro-running.vbs');
    }

    isSupported()
    {
        return 'win32' === process.platform;
    }

    run(file, args, timeoutMs)
    {
        return new Promise((resolve) => {
            execFile(file, args, {env: this.env, windowsHide: true, timeout: timeoutMs || 60000, maxBuffer: 16*1024*1024}, (error, stdout, stderr) => {
                resolve({
                    code: error ? ('number' === typeof error.code ? error.code : -1) : 0,
                    stdout: this.clean(stdout),
                    stderr: this.clean(stderr),
                    error: error ? error.message : ''
                });
            });
        });
    }

    clean(text)
    {
        return String(text || '').replace(/\u0000/g, '').replace(/\r/g, '');
    }

    wsl(args, timeoutMs)
    {
        return this.run('wsl.exe', args, timeoutMs);
    }

    async listDistros()
    {
        if(!this.isSupported()){
            return [];
        }
        let result = await this.run('reg.exe', ['query', this.registryKey, '/s'], 15000);
        if(0 !== result.code){
            return [];
        }
        let distros = [];
        let current = false;
        for(let line of result.stdout.split('\n')){
            if(line.startsWith('HKEY_')){
                current = {key: line.trim(), name: '', basePath: '', defaultUid: 0, version: 2};
                distros.push(current);
                continue;
            }
            let match = /^\s+(\S+)\s+(REG_\w+)\s+(.*)$/.exec(line);
            if(!match || !current){
                continue;
            }
            if('DistributionName' === match[1]){
                current.name = match[3].trim();
            }
            if('BasePath' === match[1]){
                current.basePath = match[3].trim().replace(/^\\\\\?\\/, '');
            }
            if('DefaultUid' === match[1]){
                current.defaultUid = parseInt(match[3], 16) || 0;
            }
            if('Version' === match[1]){
                current.version = parseInt(match[3], 16) || 0;
            }
        }
        return distros.filter((distro) => {
            return '' !== distro.name;
        }).sort((a, b) => {
            return a.name.localeCompare(b.name);
        });
    }

    async findDistro(name)
    {
        let lower = String(name || '').toLowerCase();
        for(let distro of await this.listDistros()){
            if(distro.name.toLowerCase() === lower){
                return distro;
            }
        }
        return false;
    }

    async listRunning()
    {
        if(!this.isSupported()){
            return [];
        }
        // exits with an error code when nothing runs:
        let result = await this.wsl(['--list', '--running', '--quiet'], 15000);
        return result.stdout.split('\n').map((line) => {
            return line.trim();
        }).filter((line) => {
            return '' !== line;
        });
    }

    async isRunning(name)
    {
        return -1 !== (await this.listRunning()).indexOf(name);
    }

    async usedBytes(name)
    {
        // starts the distro when it's stopped:
        let result = await this.wsl(['-d', name, '-u', 'root', '--exec', 'df', '-B1', '--output=used', '/'], 120000);
        let lines = result.stdout.trim().split('\n');
        let used = Number(String(lines[lines.length-1] || '').trim());
        if(0 !== result.code || !Number.isFinite(used) || 0 >= used){
            return {bytes: 0, error: (result.stderr || result.error || result.stdout).trim()};
        }
        return {bytes: used, error: ''};
    }

    async terminate(name, timeoutMs)
    {
        let result = await this.wsl(['--terminate', name], 60000);
        if(0 !== result.code){
            return (result.stderr || result.stdout || result.error).trim() || 'wsl --terminate failed';
        }
        let deadline = Date.now()+(timeoutMs || 60000);
        while(Date.now() < deadline){
            if(!(await this.isRunning(name))){
                return '';
            }
            await this.wait(1000);
        }
        return name+' is still running after wsl --terminate.';
    }

    async startKeptRunning(name, timeoutMs)
    {
        // WSL stops an idle distro a few seconds after its last process ends. A hidden "sleep infinity" keeps it
        // running with its services, like an open terminal would. It must survive this process, but wsl.exe started
        // detached from Node opens a visible empty console, so wscript (no console) starts it hidden instead:
        let child = spawn('wscript.exe', [this.keepRunningScript, name], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true
        });
        child.on('error', () => {});
        child.unref();
        let deadline = Date.now()+(timeoutMs || 60000);
        while(Date.now() < deadline){
            await this.wait(2000);
            if(await this.isRunning(name)){
                return '';
            }
        }
        return name+' did not start again, open it to see the error.';
    }

    async setDefaultUser(name, user)
    {
        let result = await this.wsl(['--manage', name, '--set-default-user', user], 60000);
        if(0 !== result.code){
            return (result.stderr || result.stdout || result.error).trim() || 'wsl --manage --set-default-user failed';
        }
        return '';
    }

    async userNameOf(name, uid)
    {
        let result = await this.wsl(['-d', name, '-u', 'root', '--exec', 'getent', 'passwd', String(uid)], 60000);
        if(0 !== result.code){
            return '';
        }
        return result.stdout.trim().split(':')[0] || '';
    }

    isValidName(name)
    {
        return this.distroNamePattern.test(String(name || ''));
    }

    wait(ms)
    {
        return new Promise((resolve) => {
            setTimeout(resolve, ms);
        });
    }

}

module.exports.WslCommands = WslCommands;
