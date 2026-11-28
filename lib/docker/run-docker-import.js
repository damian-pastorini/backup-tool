/**
 * Run Docker Import
 *
 * The run-docker-import.js script: loads the export of a WSL mapping into a Docker image (docker import), the first
 * step of "Run in Docker". The panel then starts the container from it (lib/docker/docker-sessions.js).
 * Option: --mapping=N. Writes logs/docker-import-YYYYMMDD-HHMMSS.log. No dependencies.
 */

const { spawn } = require('child_process');
const { WslScriptBase } = require('../wsl/wsl-script-base');
const { WslExportFile } = require('../wsl/wsl-export-file');
const { DockerNames } = require('./docker-names');

class RunDockerImport extends WslScriptBase
{

    constructor(props)
    {
        super(Object.assign({logType: 'docker-import', logTitle: 'DOCKER IMPORT LOG'}, props));
        this.exportFile = new WslExportFile();
        this.names = new DockerNames();
        this.importProcess = false;
        this.imageName = '';
    }

    async run()
    {
        let loadError = this.loadMapping();
        if(loadError){
            return this.fail(loadError);
        }
        let file = this.exportFile.describe(this.mapping);
        this.imageName = this.names.imageName(this.mapping.distro);
        this.addHeader('Mapping', '#'+this.mappingNumber);
        this.addHeader('Distro', this.mapping.distro);
        this.addHeader('Export File', file.path);
        this.addHeader('Docker Image', this.imageName);
        this.listenForStop(async () => {
            await this.cleanUp();
        });
        let lockError = this.lockDistro('Docker import');
        if(lockError){
            return this.fail(lockError);
        }
        if(!file.exists){
            return this.fail('The export file does not exist, export the distro first: '+file.path);
        }
        let docker = await this.names.check();
        if(!docker.available){
            return this.fail(docker.error);
        }
        this.step('Loading '+file.path+' ('+this.exportFile.formatSize(file.size)+') into the Docker image '
            +this.imageName+'...');
        let importError = await this.runImport(file.path);
        if(this.interrupted){
            return;
        }
        if(importError){
            await this.cleanUp();
            return this.fail(importError);
        }
        this.result = 'image '+this.imageName+' created';
        this.step('Done: '+this.result+'.');
        return this.finish(0);
    }

    runImport(filePath)
    {
        return new Promise((resolve) => {
            let output = '';
            let child = spawn('docker', [
                'import',
                '--change', 'LABEL '+this.names.label+'=true',
                '--change', 'CMD ["/bin/bash"]',
                filePath,
                this.imageName
            ], {windowsHide: true});
            this.importProcess = child;
            let onData = (chunk) => {
                output += chunk.toString();
            };
            child.stdout.on('data', onData);
            child.stderr.on('data', onData);
            let progressTimer = setInterval(() => {
                process.stdout.write('\rImporting... ('+Math.round((Date.now()-this.startTime)/1000)+'s)   ');
            }, 5000);
            let done = (message) => {
                clearInterval(progressTimer);
                this.importProcess = false;
                process.stdout.write('\n');
                resolve(message);
            };
            child.on('error', (error) => {
                done('Could not run docker import: '+error.message);
            });
            child.on('close', (code) => {
                done(0 === code ? '' : 'docker import failed (exit code '+code+'): '+output.trim());
            });
        });
    }

    async cleanUp()
    {
        if(this.importProcess){
            let child = this.importProcess;
            await new Promise((resolve) => {
                child.once('close', resolve);
                child.kill();
                setTimeout(resolve, 10000);
            });
        }
        await this.names.run(['image', 'rm', '-f', this.imageName], 60000);
    }

}

module.exports.RunDockerImport = RunDockerImport;
