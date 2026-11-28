/**
 * Panel Jobs
 *
 * Starts the inspections and syncs requested from the web panel (one at a time, with the JobRunner). A sync of a
 * mapping always inspects first and only syncs the generated file list when something changed. A WSL mapping runs
 * its export, its import or the Docker import of "Run in Docker", which then starts the Docker session. A MySQL
 * mapping runs its export. A mapping is never run by the panel and the schedule at the same time.
 */

const path = require('path');
const { FileHandler } = require('@reldens/server-utils');
const { MappingIdentity } = require('../common/mapping-identity');
const { WslCommands } = require('../wsl/wsl-commands');
const { WslExportFile } = require('../wsl/wsl-export-file');

class PanelJobs
{

    constructor(props)
    {
        this.jobRunner = props.jobRunner;
        this.scheduler = props.scheduler;
        this.mappingsConfig = props.mappingsConfig;
        this.projectFiles = props.projectFiles;
        this.schedulePlanner = props.schedulePlanner;
        this.dockerSessions = props.dockerSessions;
        this.identity = new MappingIdentity();
        this.wsl = new WslCommands();
        this.wslExportFile = new WslExportFile();
        this.wslActions = ['wsl-export', 'wsl-import', 'docker-run'];
        this.chainedSync = false;
        this.chainedDocker = false;
        // mappings the current panel job works on, so the scheduler skips them and the panel refuses scheduled ones:
        this.panelJobMappingKeys = new Set();
    }

    findPanelJobFor(mappingKey)
    {
        if(!this.jobRunner.isRunning() || !this.panelJobMappingKeys.has(mappingKey)){
            return '';
        }
        return 'the panel job "'+this.jobRunner.job.label+'"';
    }

    jobMappingKeys(params)
    {
        let config = this.mappingsConfig.load();
        let mappings = config ? config.mappings : [];
        if(undefined !== params.mapping && null !== params.mapping){
            let mapping = mappings[Number(params.mapping)];
            return mapping ? [this.schedulePlanner.mappingKey(mapping)] : [];
        }
        // full inspections cover the enabled mappings, syncs of a config file can touch any of them:
        return mappings.filter((mapping) => {
            return this.identity.isFolder(mapping) && ('inspect' !== params.action || false !== mapping.enabled);
        }).map((mapping) => {
            return this.schedulePlanner.mappingKey(mapping);
        });
    }

    findScheduledConflict(mappingKeys)
    {
        for(let key of mappingKeys){
            let runLabel = this.scheduler.findRunningLabel(key);
            if(runLabel){
                return 'The schedule is running '+key+' right now ('+runLabel+'), try again when it finishes.';
            }
        }
        return '';
    }

    run(params)
    {
        if(this.jobRunner.isRunning()){
            return {error: 'Another job is already running.'};
        }
        let isWslAction = -1 !== this.wslActions.indexOf(params.action);
        let isMysqlAction = 'mysql-export' === params.action;
        if('inspect' !== params.action && 'sync' !== params.action && !isWslAction && !isMysqlAction){
            return {error: 'Unknown action.'};
        }
        if((isWslAction || isMysqlAction) && (undefined === params.mapping || null === params.mapping)){
            return {error: 'Choose the mapping to run.'};
        }
        // a mapping is never run by the panel and the schedule at the same time:
        let mappingKeys = this.jobMappingKeys(params);
        let conflict = this.findScheduledConflict(mappingKeys);
        if(conflict){
            return {error: conflict};
        }
        this.panelJobMappingKeys = new Set(mappingKeys);
        if(isWslAction){
            return this.runWslJob(params);
        }
        if(isMysqlAction){
            return this.runMysqlJob(params);
        }
        if(undefined !== params.mapping && null !== params.mapping){
            return this.runMappingJob(params);
        }
        if('inspect' === params.action){
            let args = [];
            if(true === params.withHash){
                args.push('--with-hash');
            }
            return {job: this.serializeStarted(this.jobRunner.start('Inspection', 'run-inspect-folders.js', args))};
        }
        return this.runConfigSync(params);
    }

    runConfigSync(params)
    {
        let configName = String(params.config || '');
        if(!this.projectFiles.isConfigName(configName)){
            return {error: 'Unknown config: '+configName};
        }
        if(!FileHandler.exists(this.projectFiles.configPath(configName))){
            return {error: 'Config file not found: '+configName};
        }
        let isFilesConfig = this.projectFiles.isFilesConfig(configName);
        let args = [(isFilesConfig ? '--config-files=' : '--config=')+configName];
        if(true === params.dryRun){
            args.push('--dry-run');
        }
        if(true === params.withHash){
            args.push('--with-hash');
        }
        if(true === params.allowRemove && !isFilesConfig){
            args.push('--allow-remove');
        }
        let label = (true === params.dryRun ? 'Sync preview (dry run)' : 'Sync')+' - '+configName;
        return {job: this.serializeStarted(this.jobRunner.start(label, 'run-sync.js', args))};
    }

    runMappingJob(params)
    {
        let index = Number(params.mapping);
        let found = this.mappingsConfig.findForRun(index, params.expectedFrom);
        if(found.error){
            return found;
        }
        if(!this.identity.isFolder(found.mapping)){
            return {error: 'Mapping #'+(index+1)+' is an export mapping, it is exported, not inspected or synced.'};
        }
        let mappingLabel = 'mapping #'+(index+1)+' ('+found.mapping.from+')';
        let inspectArgs = ['--mapping='+(index+1)];
        if(true === params.withHash){
            inspectArgs.push('--with-hash');
        }
        if('inspect' === params.action || true === params.dryRun){
            return {job: this.serializeStarted(this.jobRunner.start('Inspection - '+mappingLabel, 'run-inspect-folders.js', inspectArgs))};
        }
        // like every backup: inspect first, then sync the generated file list only when something changed
        let job = this.jobRunner.start('Sync - '+mappingLabel+': inspection', 'run-inspect-folders.js', inspectArgs);
        if(job){
            this.chainedSync = {inspectionJobId: job.id, label: 'Sync - '+mappingLabel+': copying the changes'};
        }
        return {job: this.serializeStarted(job)};
    }

    runWslJob(params)
    {
        let index = Number(params.mapping);
        let found = this.mappingsConfig.findForRun(index, params.expectedFrom);
        if(found.error){
            return found;
        }
        let mapping = found.mapping;
        if(!this.identity.isWsl(mapping)){
            return {error: 'Mapping #'+(index+1)+' is not a WSL mapping.'};
        }
        if(!this.wsl.isSupported()){
            return {error: 'WSL mappings only work on Windows.'};
        }
        let mappingArg = '--mapping='+(index+1);
        let label = 'mapping #'+(index+1)+' ('+mapping.distro+')';
        if('wsl-export' === params.action){
            return {job: this.serializeStarted(this.jobRunner.start('WSL export - '+label, 'run-wsl-export.js', [mappingArg]))};
        }
        let file = this.wslExportFile.describe(mapping);
        if(!file.exists){
            return {error: 'There is no export of '+mapping.distro+' yet, run Export first: '+file.path};
        }
        if('wsl-import' === params.action){
            return this.runWslImport(params, mappingArg, label);
        }
        if(this.dockerSessions.has(mapping.distro)){
            return {error: 'A Docker session of '+mapping.distro+' is already running, stop it first.'};
        }
        let job = this.jobRunner.start('Run in Docker - '+label+': loading the image', 'run-docker-import.js', [mappingArg]);
        if(job){
            this.chainedDocker = {importJobId: job.id, distro: mapping.distro};
        }
        return {job: this.serializeStarted(job)};
    }

    runMysqlJob(params)
    {
        let index = Number(params.mapping);
        let found = this.mappingsConfig.findForRun(index, params.expectedFrom);
        if(found.error){
            return found;
        }
        if(!this.identity.isMysql(found.mapping)){
            return {error: 'Mapping #'+(index+1)+' is not a MySQL mapping.'};
        }
        let label = 'MySQL export - mapping #'+(index+1)+' ('+this.identity.describe(found.mapping)+')';
        return {job: this.serializeStarted(this.jobRunner.start(label, 'run-mysql-export.js', ['--mapping='+(index+1)]))};
    }

    runWslImport(params, mappingArg, label)
    {
        let name = String(params.name || '').trim();
        let installPath = String(params.installPath || '').trim();
        let defaultUser = String(params.defaultUser || '').trim();
        if(!this.wsl.isValidName(name)){
            return {error: 'The new distro name can only have letters, numbers, dots, dashes and underscores.'};
        }
        if(!path.isAbsolute(installPath) || /^[a-zA-Z]:[^\\/]/.test(installPath)){
            return {error: 'The install folder must be a full path, like D:\\WSL\\'+name+'.'};
        }
        if('' !== defaultUser && !/^[a-z_][a-z0-9_.-]{0,31}$/i.test(defaultUser)){
            return {error: 'Invalid default user name: '+defaultUser};
        }
        let args = [mappingArg, '--name='+name, '--install='+installPath];
        if('' !== defaultUser){
            args.push('--default-user='+defaultUser);
        }
        return {job: this.serializeStarted(this.jobRunner.start('WSL import - '+label+' as '+name, 'run-wsl-import.js', args))};
    }

    handleFinished(finishedJob)
    {
        this.startChainedSync(finishedJob);
        this.startChainedDocker(finishedJob);
        if(!this.jobRunner.isRunning()){
            this.panelJobMappingKeys = new Set();
        }
    }

    startChainedSync(finishedJob)
    {
        if(!this.chainedSync || this.chainedSync.inspectionJobId !== finishedJob.id){
            return;
        }
        let chain = this.chainedSync;
        this.chainedSync = false;
        let fileConfig = finishedJob.outputFiles['File config'];
        if(0 !== finishedJob.exitCode || !fileConfig){
            console.log(0 !== finishedJob.exitCode ? 'The inspection failed, nothing synced.' : 'No changes found, nothing to sync.');
            return;
        }
        this.jobRunner.start(chain.label, 'run-sync.js', ['--config-files='+fileConfig]);
    }

    startChainedDocker(finishedJob)
    {
        if(!this.chainedDocker || this.chainedDocker.importJobId !== finishedJob.id){
            return;
        }
        let chain = this.chainedDocker;
        this.chainedDocker = false;
        if(0 !== finishedJob.exitCode){
            console.log('The Docker image could not be created, no session started.');
            return;
        }
        this.dockerSessions.start(chain.distro).then((result) => {
            if(result.error){
                console.log(result.error);
                this.dockerSessions.lastMessage = result.error;
            }
        });
    }

    serializeStarted(job)
    {
        if(!job){
            return false;
        }
        return this.jobRunner.serialize(0);
    }

}

module.exports.PanelJobs = PanelJobs;
