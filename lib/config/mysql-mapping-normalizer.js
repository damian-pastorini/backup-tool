/**
 * MySQL Mapping Normalizer
 *
 * Validates a MySQL mapping edited in the web panel. The mapping saved in the config only has
 * {type: 'mysql', environment, to: [folder], rotate, enabled, schedule}; the connection (database and SSH, passwords
 * included) goes to its environments/<environment> file. When editing, an empty password keeps the saved one, so the
 * panel never needs to receive the passwords.
 */

const path = require('path');
const { FileHandler } = require('@reldens/server-utils');
const { FolderPathRules } = require('./folder-path-rules');
const { ScheduleNormalizer } = require('./schedule-normalizer');
const { EnvironmentFiles } = require('./environment-files');
const { MappingIdentity } = require('../common/mapping-identity');
const { MysqlDumpFiles } = require('../mysql/mysql-dump-files');

class MysqlMappingNormalizer
{

    constructor(props)
    {
        this.pathRules = new FolderPathRules();
        this.scheduleNormalizer = new ScheduleNormalizer();
        this.environments = new EnvironmentFiles({rootPath: props.rootPath});
        this.identity = new MappingIdentity();
        this.dumpFiles = new MysqlDumpFiles();
        this.maxRotate = 10000;
    }

    normalize(input, existing)
    {
        let warnings = [];
        let isExisting = this.identity.isMysql(existing) && this.environments.isValidName(existing.environment);
        let saved = isExisting ? this.environments.read(existing.environment) : {data: {}};
        let previous = saved.data || {};
        let connection = this.normalizeConnection(input.connection || {}, previous);
        if(connection.error){
            return connection;
        }
        let to = Array.isArray(input.to) ? input.to : [input.to];
        let folder = this.pathRules.normalize(to[0]);
        let folderError = this.pathRules.validate(folder, 'Destination folder');
        if(folderError){
            return {error: folderError};
        }
        if(!FileHandler.isFolder(folder)){
            warnings.push('Destination not found right now: '+folder+' (create it before exporting).');
        }
        let rotate = Number(undefined === input.rotate || '' === input.rotate ? this.dumpFiles.defaultRotate : input.rotate);
        if(!Number.isInteger(rotate) || 0 > rotate || this.maxRotate < rotate){
            return {error: 'Rotate must be a whole number from 0 to '+this.maxRotate+' (0 keeps no previous dump).'};
        }
        let schedule = this.scheduleNormalizer.normalize(input.schedule, 'The mapping schedule');
        if(schedule.error){
            return schedule;
        }
        if(connection.ssh.enabled && !FileHandler.exists(connection.ssh.keyPath)){
            warnings.push('SSH key not found right now: '+connection.ssh.keyPath);
        }
        let environmentName = isExisting
            ? existing.environment
            : this.environments.newName(this.dumpFiles.prefix(connection));
        return {
            warnings: warnings,
            environment: {name: environmentName, data: connection},
            mapping: {
                type: 'mysql',
                environment: environmentName,
                to: [folder],
                rotate: rotate,
                enabled: false !== input.enabled,
                schedule: schedule
            }
        };
    }

    normalizeConnection(input, previous)
    {
        let host = String(input.host || '').trim();
        let database = String(input.database || '').trim();
        let user = String(input.user || '').trim();
        if('' === host){
            return {error: 'Set the database host.'};
        }
        if('' === database){
            return {error: 'Set the database name.'};
        }
        if('' === user){
            return {error: 'Set the database user.'};
        }
        let port = this.port(input.port, 3306);
        if(!port){
            return {error: 'The database port must be a number from 1 to 65535.'};
        }
        let previousSsh = previous.ssh || {};
        let sshInput = input.ssh || {};
        let ssh = {
            enabled: true === sshInput.enabled,
            host: String(sshInput.host || '').trim(),
            port: this.port(sshInput.port, 22),
            user: String(sshInput.user || '').trim(),
            keyPath: String(sshInput.keyPath || '').trim(),
            keyPassword: '' === String(sshInput.keyPassword || '') ? String(previousSsh.keyPassword || '') : String(sshInput.keyPassword)
        };
        if(ssh.enabled){
            if('' === ssh.host || '' === ssh.user){
                return {error: 'Set the SSH host and user, or turn the SSH tunnel off.'};
            }
            if(!ssh.port){
                return {error: 'The SSH port must be a number from 1 to 65535.'};
            }
            if('' === ssh.keyPath || !path.isAbsolute(ssh.keyPath)){
                return {error: 'The SSH key must be a full path, like C:\\Users\\me\\.ssh\\id_rsa.'};
            }
        }
        return {
            host: host,
            port: port,
            user: user,
            password: '' === String(input.password || '') ? String(previous.password || '') : String(input.password),
            database: database,
            ssh: ssh
        };
    }

    port(value, defaultPort)
    {
        let port = Number(undefined === value || '' === value || null === value ? defaultPort : value);
        return Number.isInteger(port) && 0 < port && 65536 > port ? port : 0;
    }

}

module.exports.MysqlMappingNormalizer = MysqlMappingNormalizer;
