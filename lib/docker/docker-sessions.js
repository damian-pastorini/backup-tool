/**
 * Docker Sessions
 *
 * The "Run in Docker" sessions of the WSL mappings, one per distro. After run-docker-import.js created the image, a
 * session starts its container in the background (sleep infinity) and opens a console window with a shell in it.
 * Closing that window does not stop the container: it keeps running while the Backup Tool runs (also in the tray).
 * Stopping a session removes its container and then its image. When the Backup Tool closes, every session is
 * stopped; anything left by a crash or a PC shutdown is removed at the next start (cleanLeftovers). Containers that
 * ended on their own (Docker Desktop closed) are noticed on the next status check and their image is removed too.
 */

const { spawn } = require('child_process');
const { DockerNames } = require('./docker-names');
const { WslCommands } = require('../wsl/wsl-commands');

class DockerSessions
{

    constructor()
    {
        this.names = new DockerNames();
        this.wsl = new WslCommands();
        this.sessions = new Map();
        this.dockerState = {available: false, error: 'Checking Docker...', checkedAt: 0};
        this.checkIntervalMs = 30000;
        this.isChecking = false;
        this.lastMessage = '';
    }

    describe()
    {
        // the status endpoint is synchronous, Docker is checked in the background and the last result is shown:
        if(Date.now()-this.dockerState.checkedAt > this.checkIntervalMs){
            this.refresh();
        }
        return {
            available: this.dockerState.available,
            error: this.dockerState.error,
            message: this.lastMessage,
            sessions: Array.from(this.sessions.values()).map((session) => {
                return {
                    distro: session.distro,
                    container: session.container,
                    image: session.image,
                    startedAt: session.startedAt
                };
            })
        };
    }

    count()
    {
        return this.sessions.size;
    }

    has(distro)
    {
        return this.sessions.has(distro);
    }

    async refresh()
    {
        if(this.isChecking){
            return;
        }
        this.isChecking = true;
        try{
            let state = await this.names.check();
            this.dockerState = {available: state.available, error: state.error, checkedAt: Date.now()};
            if(state.available && 0 < this.sessions.size){
                await this.removeEnded();
            }
        }finally{
            this.isChecking = false;
        }
    }

    async removeEnded()
    {
        let result = await this.names.run(['ps', '--filter', 'label='+this.names.label, '--format', '{{.Names}}'], 30000);
        if(0 !== result.code){
            return;
        }
        let running = result.stdout.split('\n').map((line) => {
            return line.trim();
        });
        for(let session of Array.from(this.sessions.values())){
            if(-1 === running.indexOf(session.container)){
                console.log('Docker session of '+session.distro+' ended, removing it.');
                this.lastMessage = 'The Docker session of '+session.distro+' ended, its container and image were removed.';
                await this.stop(session.distro);
            }
        }
    }

    async start(distro)
    {
        let container = this.names.containerName(distro);
        let image = this.names.imageName(distro);
        // a container with the same name can be left from an earlier session:
        await this.names.run(['rm', '-f', container], 60000);
        let result = await this.names.run([
            'run', '-d',
            '--name', container,
            '--hostname', this.names.slug(distro),
            '--label', this.names.label+'=true',
            image,
            'sleep', 'infinity'
        ], 120000);
        if(0 !== result.code){
            await this.names.run(['image', 'rm', '-f', image], 60000);
            return {error: 'Could not start the container: '+(result.stderr || result.error).trim()};
        }
        let distroInfo = await this.wsl.findDistro(distro);
        this.sessions.set(distro, {
            distro: distro,
            container: container,
            image: image,
            uid: distroInfo ? distroInfo.defaultUid : 0,
            startedAt: new Date().toISOString()
        });
        this.lastMessage = '';
        console.log('Docker session of '+distro+' started: container '+container+'.');
        this.openShell(distro);
        return {started: true};
    }

    openShell(distro)
    {
        let session = this.sessions.get(distro);
        if(!session){
            return {error: 'There is no Docker session of '+distro+'.'};
        }
        let execArgs = ['docker', 'exec', '-it'];
        if(0 < session.uid){
            // the default user of the distro, like a WSL terminal; Docker sets HOME from the image's passwd:
            execArgs.push('-u', String(session.uid));
        }
        execArgs.push(session.container, 'sh', '-c', 'cd ~; exec bash -l');
        // a new console window, also when the Backup Tool runs hidden in the tray:
        let child = spawn('cmd.exe', ['/c', 'start', 'Docker - '+distro].concat(execArgs), {
            detached: true,
            stdio: 'ignore'
        });
        child.on('error', (error) => {
            console.log('Could not open the Docker shell of '+distro+': '+error.message);
        });
        child.unref();
        return {opened: true};
    }

    async stop(distro)
    {
        let session = this.sessions.get(distro);
        let container = session ? session.container : this.names.containerName(distro);
        let image = session ? session.image : this.names.imageName(distro);
        let containerResult = await this.names.run(['rm', '-f', container], 120000);
        let imageResult = await this.names.run(['image', 'rm', '-f', image], 120000);
        this.sessions.delete(distro);
        console.log('Docker session of '+distro+' stopped: container and image removed.');
        let failed = [containerResult, imageResult].filter((result) => {
            return 0 !== result.code && !/No such/i.test(result.stderr);
        });
        if(0 < failed.length){
            return {error: 'Docker could not remove everything: '+failed[0].stderr.trim()};
        }
        return {stopped: true};
    }

    async stopAll()
    {
        let distros = Array.from(this.sessions.keys());
        if(0 === distros.length){
            return;
        }
        console.log('Stopping '+distros.length+' Docker session(s)...');
        await Promise.all(distros.map((distro) => {
            return this.stop(distro);
        }));
    }

    async cleanLeftovers()
    {
        let state = await this.names.check();
        this.dockerState = {available: state.available, error: state.error, checkedAt: Date.now()};
        if(!state.available){
            return;
        }
        let containers = await this.names.run(['ps', '-aq', '--filter', 'label='+this.names.label], 30000);
        let containerIds = this.lines(containers.stdout);
        if(0 < containerIds.length){
            await this.names.run(['rm', '-f'].concat(containerIds), 120000);
        }
        let images = await this.names.run(['images', '-q', '--filter', 'label='+this.names.label], 30000);
        let imageIds = this.lines(images.stdout);
        if(0 < imageIds.length){
            await this.names.run(['image', 'rm', '-f'].concat(imageIds), 120000);
        }
        if(0 < containerIds.length || 0 < imageIds.length){
            console.log('Removed '+containerIds.length+' container(s) and '+imageIds.length
                +' image(s) left by an earlier Docker session.');
        }
    }

    lines(text)
    {
        let unique = [];
        for(let line of String(text || '').split('\n')){
            let value = line.trim();
            if('' !== value && -1 === unique.indexOf(value)){
                unique.push(value);
            }
        }
        return unique;
    }

}

module.exports.DockerSessions = DockerSessions;
