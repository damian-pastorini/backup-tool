/**
 * WSL Script Base
 *
 * What the WSL export, WSL import, Docker import and MySQL export scripts share: the --mapping and --triggered-by options, loading
 * the WSL mapping from configurations/inspect.config.js, the distro lock, the step list and the log written to
 * logs/<type>-YYYYMMDD-HHMMSS.log, and stopping (Ctrl+C, closing the console window or the "stop" IPC message from
 * the panel and the scheduler), which ends with the log saved and marked INTERRUPTED. No dependencies.
 */

const path = require('path');
const { StopSignalListener } = require('../common/stop-signal-listener');
const { MappingIdentity } = require('../common/mapping-identity');
const { DateStamp } = require('../common/date-stamp');
const { LogLines } = require('../scripts/log-lines');
const { UniqueFileWriter } = require('../scripts/unique-file-writer');
const { DistroLock } = require('./distro-lock');

class WslScriptBase
{

    constructor(props)
    {
        this.args = props.args;
        this.rootPath = props.rootPath;
        this.logType = props.logType;
        this.logTitle = props.logTitle;
        // the type of mapping the script runs, 'wsl' or 'mysql':
        this.mappingType = props.mappingType || 'wsl';
        this.logsPath = path.join(this.rootPath, 'logs');
        this.startTime = Date.now();
        this.identity = new MappingIdentity();
        this.dateStamp = new DateStamp();
        this.fileWriter = new UniqueFileWriter();
        this.stopSignalListener = new StopSignalListener();
        this.header = [];
        this.steps = [];
        this.errors = [];
        this.result = '';
        this.interrupted = false;
        this.isFinished = false;
        this.lock = false;
        this.mapping = false;
        this.mappingNumber = 0;
    }

    option(prefix)
    {
        for(let arg of this.args){
            if(arg.startsWith(prefix)){
                return arg.substring(prefix.length).trim();
            }
        }
        return '';
    }

    loadMapping()
    {
        let number = Number(this.option('--mapping='));
        if(!Number.isInteger(number) || 1 > number){
            return 'Use --mapping=N, the number of a '+this.mappingTypeLabel()+' mapping in configurations/inspect.config.js (from 1).';
        }
        let configPath = path.join(this.rootPath, 'configurations', 'inspect.config.js');
        let config;
        try{
            config = require(configPath);
        }catch(error){
            return 'Could not read '+configPath+': '+error.message;
        }
        let mappings = config && Array.isArray(config.mappings) ? config.mappings : [];
        let mapping = mappings[number-1];
        if(!mapping){
            return 'There is no mapping #'+number+', the config has '+mappings.length+' mappings.';
        }
        if(this.mappingType !== this.identity.typeOf(mapping)){
            return 'Mapping #'+number+' is not a '+this.mappingTypeLabel()+' mapping.';
        }
        this.mapping = mapping;
        this.mappingNumber = number;
        return '';
    }

    mappingTypeLabel()
    {
        return 'mysql' === this.mappingType ? 'MySQL' : 'WSL';
    }

    listenForStop(onStop)
    {
        this.stopSignalListener.listen(async () => {
            if(this.interrupted || this.isFinished){
                return;
            }
            this.interrupted = true;
            console.log('\n\nInterrupted. Cleaning up and saving the log...');
            await onStop();
            this.result = this.result || 'interrupted';
            await this.writeLog();
            this.releaseLock();
            process.exit(1);
        });
    }

    lockDistro(action)
    {
        this.lock = new DistroLock({logsPath: this.logsPath, distro: this.mapping.distro});
        return this.lock.acquire(action);
    }

    releaseLock()
    {
        if(this.lock){
            this.lock.release();
        }
    }

    step(message)
    {
        let line = this.dateStamp.readable(new Date())+' '+message;
        this.steps.push(line);
        console.log(message);
    }

    error(message)
    {
        this.errors.push(message);
        this.steps.push(this.dateStamp.readable(new Date())+' ERROR: '+message);
        console.error('ERROR: '+message);
    }

    addHeader(key, value)
    {
        this.header.push(key+': '+value);
    }

    async writeLog()
    {
        let log = new LogLines();
        log.push('=== '+this.logTitle+' ===');
        log.push('Timestamp: '+new Date().toISOString());
        let triggeredBy = this.option('--triggered-by=');
        if('' !== triggeredBy){
            log.push('Triggered By: '+triggeredBy);
        }
        for(let line of this.header){
            log.push(line);
        }
        log.push('Result: '+this.result);
        log.push('Duration: '+Math.round((Date.now()-this.startTime)/1000)+'s');
        if(this.interrupted){
            log.push('Status: INTERRUPTED');
        }
        log.push('');
        log.pushSection('STEPS', this.steps, (line) => {
            return line;
        });
        log.pushSection('ERRORS', this.errors, (line) => {
            return line;
        });
        log.push('=== END LOG ===');
        try{
            let logFile = await this.fileWriter.write(this.logsPath, this.logType+'-'+this.dateStamp.compact(new Date()), '.log', log.text());
            console.log('Log file: '+logFile);
        }catch(error){
            console.log('Failed to write log file: '+error.message);
        }
    }

    async finish(code)
    {
        this.isFinished = true;
        if(0 < this.errors.length){
            console.log('Errors: '+this.errors.length);
        }
        await this.writeLog();
        this.releaseLock();
        process.exit(code);
    }

    async fail(message)
    {
        this.error(message);
        this.result = this.result || 'failed: '+message;
        await this.finish(1);
    }

}

module.exports.WslScriptBase = WslScriptBase;
