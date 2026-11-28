/**
 * Run MySQL Export
 *
 * The run-mysql-export.js script: dumps the database of a MySQL mapping (tables and data, in the HeidiSQL format) to
 * <destination>\[database host]-[tunnel host]-[database]-[Y-m-d-H-i-s].sql, connecting straight or through the SSH
 * tunnel set in its environments/ file. The dump is written to a .partial file first and only gets its name when it's
 * complete. Then the rotation keeps only the newest "rotate" previous dumps of the mapping (0 keeps none); a failed or
 * stopped export never removes anything. Writes logs/mysql-export-YYYYMMDD-HHMMSS.log.
 */

const fs = require('fs');
const path = require('path');
const { WslScriptBase } = require('../wsl/wsl-script-base');
const { EnvironmentFiles } = require('../config/environment-files');
const { MysqlConnector } = require('./mysql-connector');
const { MysqlDumpFiles } = require('./mysql-dump-files');
const { MysqlSqlWriter } = require('./mysql-sql-writer');

class RunMysqlExport extends WslScriptBase
{

    constructor(props)
    {
        super(Object.assign({logType: 'mysql-export', logTitle: 'MYSQL EXPORT LOG', mappingType: 'mysql'}, props));
        this.environments = new EnvironmentFiles({rootPath: this.rootPath});
        this.dumpFiles = new MysqlDumpFiles();
        this.connector = new MysqlConnector();
        this.partialPath = '';
        this.isWriting = false;
    }

    async run()
    {
        let loadError = this.loadMapping();
        if(loadError){
            return this.fail(loadError);
        }
        this.addHeader('Mapping', '#'+this.mappingNumber);
        this.addHeader('Environment', this.mapping.environment);
        this.listenForStop(async () => {
            this.connector.close();
            this.removePartial();
        });
        let loaded = this.environments.read(this.mapping.environment);
        if(loaded.error){
            return this.fail(loaded.error);
        }
        let environment = loaded.data;
        let isTunnel = !!(environment.ssh && true === environment.ssh.enabled);
        this.addHeader('Database', environment.database);
        this.addHeader('Host', environment.host+':'+(environment.port || 3306));
        this.addHeader('Tunnel', isTunnel ? environment.ssh.user+'@'+environment.ssh.host+':'+(environment.ssh.port || 22) : 'NO');
        let folder = String((this.mapping.to || [])[0] || '');
        if(!fs.existsSync(folder)){
            return this.fail('The destination folder does not exist: '+folder);
        }
        let filePath = path.join(folder, this.dumpFiles.fileName(environment, new Date()));
        this.partialPath = filePath+'.partial';
        this.addHeader('Export File', filePath);
        this.step('Connecting to '+environment.database+' on '+environment.host
            +(isTunnel ? ' through the SSH tunnel '+environment.ssh.host : '')+'...');
        try{
            await this.connector.connect(environment);
        }catch(error){
            this.connector.close();
            return this.fail('Could not connect: '+error.message);
        }
        if(this.interrupted){
            return;
        }
        this.step('Exporting the tables and their data...');
        let stats;
        try{
            this.isWriting = true;
            stats = await new MysqlSqlWriter({
                connector: this.connector,
                isStopped: () => {
                    return this.interrupted;
                },
                onProgress: (table, rowCount) => {
                    console.log('  '+table+': '+rowCount+' rows');
                }
            }).write(this.partialPath);
        }catch(error){
            this.connector.close();
            this.removePartial();
            return this.fail('The export failed: '+error.message);
        }
        this.connector.close();
        if(this.interrupted){
            return;
        }
        try{
            fs.renameSync(this.partialPath, filePath);
        }catch(error){
            this.removePartial();
            return this.fail('Could not rename the export to '+filePath+': '+error.message);
        }
        this.partialPath = '';
        let size = fs.statSync(filePath).size;
        this.addHeader('Tables', String(stats.tables));
        this.addHeader('Rows', String(stats.rows));
        this.addHeader('Exported Size', this.formatSize(size)+' ('+size+' bytes)');
        this.step('Exported '+stats.tables+' tables and '+stats.rows+' rows to '+filePath+'.');
        this.rotate(folder, environment, filePath);
        this.result = 'exported '+stats.tables+' tables, '+this.formatSize(size);
        return this.finish(0);
    }

    rotate(folder, environment, newFilePath)
    {
        let keep = this.dumpFiles.rotateOf(this.mapping);
        this.addHeader('Rotate', String(keep));
        let previous = this.dumpFiles.list(folder, environment).filter((filePath) => {
            return filePath !== newFilePath;
        });
        let removed = 0;
        for(let filePath of previous.slice(keep)){
            try{
                fs.unlinkSync(filePath);
                removed += 1;
                this.step('Rotation: removed '+filePath+'.');
            }catch(error){
                this.error('Rotation: could not remove '+filePath+': '+error.message);
            }
        }
        this.addHeader('Removed Old Dumps', String(removed));
        if(0 === removed){
            this.step('Rotation: '+previous.length+' previous dump(s), keeping up to '+keep+', nothing removed.');
        }
    }

    removePartial()
    {
        if('' === this.partialPath || !fs.existsSync(this.partialPath)){
            return;
        }
        try{
            fs.unlinkSync(this.partialPath);
            this.step('Removed the incomplete export '+this.partialPath+'.');
        }catch(error){
            this.error('Could not remove the incomplete export '+this.partialPath+': '+error.message);
        }
    }

    formatSize(bytes)
    {
        if(1073741824 <= bytes){
            return (Math.round(bytes/1073741824*10)/10)+' GB';
        }
        if(1048576 <= bytes){
            return (Math.round(bytes/1048576*10)/10)+' MB';
        }
        return (Math.round(bytes/1024*10)/10)+' KB';
    }

}

module.exports.RunMysqlExport = RunMysqlExport;
