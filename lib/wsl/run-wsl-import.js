/**
 * Run WSL Import
 *
 * The run-wsl-import.js script: imports the export of a WSL mapping as a new distro, with wsl --import.
 * Options: --mapping=N --name=<new distro name> --install=<install folder> [--default-user=<user name>]
 * The install folder must be new or empty. Without --default-user, the new distro gets the default user of the
 * mapping's distro when that user exists in the export, otherwise it logs in as root.
 * Writes logs/wsl-import-YYYYMMDD-HHMMSS.log. Windows only. No dependencies.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { WslScriptBase } = require('./wsl-script-base');
const { WslCommands } = require('./wsl-commands');
const { WslExportFile } = require('./wsl-export-file');

class RunWslImport extends WslScriptBase
{

    constructor(props)
    {
        super(Object.assign({logType: 'wsl-import', logTitle: 'WSL IMPORT LOG'}, props));
        this.wsl = new WslCommands();
        this.exportFile = new WslExportFile();
        this.importProcess = false;
        this.isImportStarted = false;
        this.isImportDone = false;
        this.name = '';
        this.installPath = '';
    }

    async run()
    {
        if(!this.wsl.isSupported()){
            return this.fail('WSL imports only work on Windows.');
        }
        let loadError = this.loadMapping();
        if(loadError){
            return this.fail(loadError);
        }
        this.name = this.option('--name=');
        this.installPath = this.option('--install=');
        let filePath = this.exportFile.filePath(this.mapping);
        this.addHeader('Mapping', '#'+this.mappingNumber);
        this.addHeader('Distro', this.mapping.distro);
        this.addHeader('Export File', filePath);
        this.addHeader('New Distro', this.name);
        this.addHeader('Install Folder', this.installPath);
        this.listenForStop(async () => {
            await this.cleanUp();
        });
        let lockError = this.lockDistro('import');
        if(lockError){
            return this.fail(lockError);
        }
        let checkError = await this.check(filePath);
        if(checkError){
            return this.fail(checkError);
        }
        this.step('Importing '+filePath+' as '+this.name+' in '+this.installPath+'...');
        let importError = await this.runImport(filePath);
        if(this.interrupted){
            return;
        }
        if(importError){
            await this.cleanUp();
            return this.fail(importError);
        }
        this.isImportDone = true;
        await this.applyDefaultUser();
        await this.wsl.terminate(this.name, 30000);
        this.result = 'imported as '+this.name;
        this.step('Done: '+this.name+' is installed. Open it with: wsl -d '+this.name);
        return this.finish(0);
    }

    async check(filePath)
    {
        if(!this.wsl.isValidName(this.name)){
            return 'The new distro name can only have letters, numbers, dots, dashes and underscores: '+this.name;
        }
        if(await this.wsl.findDistro(this.name)){
            return 'A distro named '+this.name+' is already installed, choose another name.';
        }
        if(!path.isAbsolute(this.installPath)){
            return 'The install folder must be a full path: '+this.installPath;
        }
        if(fs.existsSync(this.installPath)){
            let entries = [];
            try{
                entries = fs.readdirSync(this.installPath);
            }catch(error){
                return 'Could not read the install folder '+this.installPath+': '+error.message;
            }
            if(0 < entries.length){
                return 'The install folder is not empty: '+this.installPath;
            }
        }
        let file = this.exportFile.describe(this.mapping);
        if(!file.exists){
            return 'The export file does not exist, export the distro first: '+filePath;
        }
        try{
            fs.mkdirSync(this.installPath, {recursive: true});
        }catch(error){
            return 'Could not create the install folder '+this.installPath+': '+error.message;
        }
        // the new disk holds the files of the export; a .tar.gz unpacks to about twice its size or more:
        let needed = Math.round(file.size*('tar' === this.exportFile.formatOf(this.mapping) ? 1.1 : 2.5));
        let free = await this.exportFile.freeBytes(this.installPath);
        this.addHeader('Needed Space', this.exportFile.formatSize(needed));
        this.addHeader('Free Space', this.exportFile.formatSize(free));
        if(0 <= free && free < needed){
            return 'Not enough free space for the new distro: it needs about '+this.exportFile.formatSize(needed)
                +', there are '+this.exportFile.formatSize(free)+' free in '+this.installPath+'.';
        }
        return '';
    }

    runImport(filePath)
    {
        this.isImportStarted = true;
        return new Promise((resolve) => {
            let output = '';
            let child = spawn('wsl.exe', ['--import', this.name, this.installPath, filePath], {
                env: this.wsl.env,
                windowsHide: true
            });
            this.importProcess = child;
            let onData = (chunk) => {
                output += this.wsl.clean(chunk.toString());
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
                done('Could not run wsl --import: '+error.message);
            });
            child.on('close', (code) => {
                done(0 === code ? '' : 'wsl --import failed (exit code '+code+'): '+output.trim());
            });
        });
    }

    async applyDefaultUser()
    {
        let user = this.option('--default-user=');
        if('' === user){
            let source = await this.wsl.findDistro(this.mapping.distro);
            if(!source || 0 === source.defaultUid){
                this.step('No default user to set, '+this.name+' logs in as root. Set one with: wsl --manage '
                    +this.name+' --set-default-user <user>');
                return;
            }
            user = await this.wsl.userNameOf(this.name, source.defaultUid);
            if('' === user){
                this.step('The default user of '+this.mapping.distro+' (uid '+source.defaultUid+') is not in the export, '
                    +this.name+' logs in as root.');
                return;
            }
        }
        let userError = await this.wsl.setDefaultUser(this.name, user);
        if(userError){
            this.error('Could not set the default user '+user+': '+userError);
            return;
        }
        this.addHeader('Default User', user);
        this.step('Default user set to '+user+'.');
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
        if(!this.isImportStarted || this.isImportDone){
            return;
        }
        // a half imported distro is removed, so the import can be tried again with the same name:
        if(await this.wsl.findDistro(this.name)){
            let result = await this.wsl.wsl(['--unregister', this.name], 120000);
            this.step(0 === result.code ? 'Removed the incomplete distro '+this.name+'.' : 'Could not remove the incomplete distro '+this.name+': '+result.stderr.trim());
        }
    }

}

module.exports.RunWslImport = RunWslImport;
