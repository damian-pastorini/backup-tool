/**
 * Run WSL Export
 *
 * The run-wsl-export.js script: exports the distro of a WSL mapping to <destination>\<distro>.tar (or .tar.gz).
 *
 * Steps:
 * - measures the space the distro's files use (df inside it) to estimate the export size, and stops before touching
 *   the distro when the destination has no room for one more full copy (the previous export stays until the new one
 *   is complete);
 * - shuts the distro down (only that one, wsl --terminate), noting whether it was running;
 * - renames the previous export to original-YYYY-MM-DD-HH-MM-SS-<file>, exports with wsl --export, then deletes the
 *   original- file; when the export fails or is stopped, the incomplete file is deleted and the original is renamed
 *   back;
 * - starts the distro again, only when it was running before.
 * Writes logs/wsl-export-YYYYMMDD-HHMMSS.log. Windows only. No dependencies.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { WslScriptBase } = require('./wsl-script-base');
const { WslCommands } = require('./wsl-commands');
const { WslExportFile } = require('./wsl-export-file');

class RunWslExport extends WslScriptBase
{

    constructor(props)
    {
        super(Object.assign({logType: 'wsl-export', logTitle: 'WSL EXPORT LOG'}, props));
        this.wsl = new WslCommands();
        this.exportFile = new WslExportFile();
        // the export is about the size of the files inside the distro, plus the tar headers:
        this.estimateMargin = 1.1;
        this.wasRunning = false;
        this.isShutDown = false;
        this.filePath = '';
        this.originalPath = '';
        this.exportProcess = false;
        // only a file written by this export is ever deleted, never the previous export:
        this.isExportStarted = false;
        this.isExportDone = false;
    }

    async run()
    {
        if(!this.wsl.isSupported()){
            return this.fail('WSL exports only work on Windows.');
        }
        let loadError = this.loadMapping();
        if(loadError){
            return this.fail(loadError);
        }
        let distroName = this.mapping.distro;
        let format = this.exportFile.formatOf(this.mapping);
        this.filePath = this.exportFile.filePath(this.mapping);
        this.addHeader('Mapping', '#'+this.mappingNumber);
        this.addHeader('Distro', distroName);
        this.addHeader('Format', format);
        this.addHeader('Export File', this.filePath);
        this.listenForStop(async () => {
            await this.cleanUp();
        });
        let lockError = this.lockDistro('export');
        if(lockError){
            return this.fail(lockError);
        }
        let distro = await this.wsl.findDistro(distroName);
        if(!distro){
            return this.fail('The distro '+distroName+' is not installed.');
        }
        let folder = this.exportFile.folderOf(this.mapping);
        if(!fs.existsSync(folder)){
            return this.fail('The destination folder does not exist: '+folder);
        }
        this.wasRunning = await this.wsl.isRunning(distroName);
        this.addHeader('Was Running', this.wasRunning ? 'YES' : 'NO');
        this.step('Exporting '+distroName+' to '+this.filePath+' ('+format+').');
        let spaceError = await this.checkSpace(distro, format, folder);
        if(spaceError){
            return this.fail(spaceError);
        }
        if(this.interrupted){
            return;
        }
        this.step('Shutting down '+distroName+'...');
        this.isShutDown = true;
        let terminateError = await this.wsl.terminate(distroName);
        if(terminateError){
            await this.restartIfNeeded();
            return this.fail(terminateError);
        }
        if(this.interrupted){
            return;
        }
        let renameError = this.keepOriginal();
        if(renameError){
            await this.restartIfNeeded();
            return this.fail(renameError);
        }
        let exportError = await this.runExport(distroName, format);
        if(this.interrupted){
            return;
        }
        if(exportError){
            this.restoreOriginal();
            await this.restartIfNeeded();
            return this.fail(exportError);
        }
        this.isExportDone = true;
        this.removeOriginal();
        let size = this.exportFile.describe(this.mapping).size;
        this.addHeader('Exported Size', this.exportFile.formatSize(size)+' ('+size+' bytes)');
        await this.restartIfNeeded();
        this.result = 'exported '+this.exportFile.formatSize(size);
        this.step('Done: '+this.result+'.');
        return this.finish(0);
    }

    async checkSpace(distro, format, folder)
    {
        this.step('Measuring the space used inside '+distro.name+'...');
        let used = await this.wsl.usedBytes(distro.name);
        let previous = this.exportFile.describe(this.mapping);
        let baseBytes = used.bytes;
        let source = 'files inside the distro';
        if(0 === baseBytes){
            this.step('Could not measure the space used inside the distro ('+used.error+'), using '
                +(previous.exists ? 'the previous export size.' : 'the size of its disk file.'));
            baseBytes = previous.exists ? previous.size : this.diskFileSize(distro);
            source = previous.exists ? 'previous export' : 'disk file';
        }
        // a plain tar is never smaller than the previous one of the same files:
        if('tar' === format && previous.exists && previous.size > baseBytes){
            baseBytes = previous.size;
            source = 'previous export';
        }
        let estimate = Math.round(baseBytes*this.estimateMargin);
        let free = await this.exportFile.freeBytes(folder);
        this.addHeader('Estimated Size', this.exportFile.formatSize(estimate)+' (from the '+source+')');
        this.addHeader('Free Space', this.exportFile.formatSize(free));
        this.step('Estimated export size '+this.exportFile.formatSize(estimate)+', free at the destination '
            +this.exportFile.formatSize(free)+'.');
        if(0 > free){
            return 'Could not read the free space of '+folder+'.';
        }
        if(free < estimate){
            return 'Not enough free space in '+folder+': the export needs about '+this.exportFile.formatSize(estimate)
                +(previous.exists ? ' (the previous export is kept until the new one is complete)' : '')
                +', there are '+this.exportFile.formatSize(free)+' free. Nothing was changed.';
        }
        return '';
    }

    diskFileSize(distro)
    {
        try{
            return fs.statSync(path.join(distro.basePath, 'ext4.vhdx')).size;
        }catch(error){
            return 0;
        }
    }

    keepOriginal()
    {
        if(!fs.existsSync(this.filePath)){
            return '';
        }
        let originalPath = this.exportFile.originalPath(this.mapping, new Date());
        try{
            fs.renameSync(this.filePath, originalPath);
        }catch(error){
            return 'Could not rename the previous export to '+originalPath+': '+error.message;
        }
        this.originalPath = originalPath;
        this.step('Previous export kept as '+originalPath+' until the new one is complete.');
        return '';
    }

    runExport(distroName, format)
    {
        this.step('Running wsl --export...');
        this.isExportStarted = true;
        return new Promise((resolve) => {
            let output = '';
            let child = spawn('wsl.exe', ['--export', distroName, this.filePath, '--format', format], {
                env: this.wsl.env,
                windowsHide: true
            });
            this.exportProcess = child;
            let onData = (chunk) => {
                output += this.wsl.clean(chunk.toString());
            };
            child.stdout.on('data', onData);
            child.stderr.on('data', onData);
            let progressTimer = setInterval(() => {
                this.showProgress();
            }, 2000);
            let done = (message) => {
                clearInterval(progressTimer);
                this.exportProcess = false;
                process.stdout.write('\n');
                resolve(message);
            };
            child.on('error', (error) => {
                done('Could not run wsl --export: '+error.message);
            });
            child.on('close', (code) => {
                if(0 !== code){
                    return done('wsl --export failed (exit code '+code+'): '+output.trim());
                }
                if(!fs.existsSync(this.filePath)){
                    return done('wsl --export finished, but '+this.filePath+' was not created: '+output.trim());
                }
                done('');
            });
        });
    }

    showProgress()
    {
        let size = 0;
        try{
            size = fs.statSync(this.filePath).size;
        }catch(error){
            return;
        }
        let elapsed = Math.round((Date.now()-this.startTime)/1000);
        process.stdout.write('\rExported '+this.exportFile.formatSize(size)+' ('+elapsed+'s)   ');
    }

    removeOriginal()
    {
        if('' === this.originalPath){
            return;
        }
        try{
            fs.unlinkSync(this.originalPath);
            this.step('Removed the previous export '+this.originalPath+'.');
        }catch(error){
            this.error('Could not remove the previous export '+this.originalPath+': '+error.message);
        }
        this.originalPath = '';
    }

    restoreOriginal()
    {
        this.removeIncomplete();
        if('' === this.originalPath){
            return;
        }
        try{
            fs.renameSync(this.originalPath, this.filePath);
            this.step('Previous export restored as '+this.filePath+'.');
        }catch(error){
            this.error('Could not rename '+this.originalPath+' back to '+this.filePath+': '+error.message);
        }
        this.originalPath = '';
    }

    removeIncomplete()
    {
        if(!this.isExportStarted || this.isExportDone || !fs.existsSync(this.filePath)){
            return;
        }
        // wsl.exe can hold the file for a moment after it was stopped:
        for(let attempt = 0; attempt < 10; attempt++){
            try{
                fs.unlinkSync(this.filePath);
                this.step('Removed the incomplete export '+this.filePath+'.');
                return;
            }catch(error){
                if(9 === attempt){
                    this.error('Could not remove the incomplete export '+this.filePath+': '+error.message);
                    return;
                }
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
            }
        }
    }

    async restartIfNeeded()
    {
        if(!this.isShutDown){
            return;
        }
        this.isShutDown = false;
        if(!this.wasRunning){
            this.step(this.mapping.distro+' was not running before the export, it stays stopped.');
            this.addHeader('Restarted', 'NO');
            return;
        }
        this.step('Starting '+this.mapping.distro+' again...');
        let startError = await this.wsl.startKeptRunning(this.mapping.distro);
        if(startError){
            this.error(startError);
            this.addHeader('Restarted', 'FAILED');
            return;
        }
        this.addHeader('Restarted', 'YES');
        this.step(this.mapping.distro+' is running again.');
    }

    async cleanUp()
    {
        if(this.exportProcess){
            let child = this.exportProcess;
            await new Promise((resolve) => {
                child.once('close', resolve);
                child.kill();
                setTimeout(resolve, 10000);
            });
        }
        if(this.isExportDone){
            this.removeOriginal();
        }
        if(!this.isExportDone){
            this.restoreOriginal();
        }
        await this.restartIfNeeded();
    }

}

module.exports.RunWslExport = RunWslExport;
