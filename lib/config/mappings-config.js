/**
 * Mappings Config
 *
 * Loads, validates and saves the settings and the mappings (folder, WSL and MySQL mappings) of
 * configurations/inspect.config.js for the web panel editor. The file is rewritten as plain data on every save, so
 * comments or custom formatting are not kept. The connection of a MySQL mapping is saved in its environments/ file.
 */

const path = require('path');

const { FileHandler } = require('@reldens/server-utils');
const { MappingNormalizer } = require('./mapping-normalizer');
const { WslMappingNormalizer } = require('./wsl-mapping-normalizer');
const { MysqlMappingNormalizer } = require('./mysql-mapping-normalizer');
const { EnvironmentFiles } = require('./environment-files');
const { MappingIdentity } = require('../common/mapping-identity');
const { ConfigSettings } = require('./config-settings');

class MappingsConfig
{

    constructor(props)
    {
        this.configurationsPath = props.configurationsPath;
        this.filePath = FileHandler.joinPaths(this.configurationsPath, 'inspect.config.js');
        this.mappingNormalizer = new MappingNormalizer();
        this.wslMappingNormalizer = new WslMappingNormalizer();
        let rootPath = path.dirname(this.configurationsPath);
        this.mysqlMappingNormalizer = new MysqlMappingNormalizer({rootPath: rootPath});
        this.environments = new EnvironmentFiles({rootPath: rootPath});
        this.identity = new MappingIdentity();
        this.configSettings = new ConfigSettings();
    }

    load()
    {
        if(!FileHandler.exists(this.filePath)){
            return {settings: {}, mappings: []};
        }
        try{
            delete require.cache[require.resolve(this.filePath)];
            let config = require(this.filePath);
            if(!config || !Array.isArray(config.mappings)){
                return false;
            }
            let settings = config.settings && 'object' === typeof config.settings ? config.settings : {};
            return {settings: Object.assign({}, settings), mappings: config.mappings};
        }catch(error){
            return false;
        }
    }

    loadForEdit()
    {
        let config = this.load();
        if(false === config){
            return {error: 'configurations/inspect.config.js could not be read, fix it by hand before editing it here.'};
        }
        return config;
    }

    loadForMapping(index, expectedFrom)
    {
        let loaded = this.loadForEdit();
        if(loaded.error){
            return loaded;
        }
        let indexError = this.validateIndex(loaded.mappings, index, expectedFrom);
        if(indexError){
            return {error: indexError};
        }
        return loaded;
    }

    fetchSettings()
    {
        let config = this.load();
        return this.configSettings.describe(config ? config.settings : {});
    }

    updateSettings(input)
    {
        let loaded = this.loadForEdit();
        if(loaded.error){
            return loaded;
        }
        let settingsError = this.configSettings.apply(loaded.settings, input);
        if(settingsError){
            return {error: settingsError};
        }
        return this.save(loaded, []);
    }

    setScheduleEnabled(index, expectedFrom, enabled)
    {
        let loaded = this.loadForMapping(index, expectedFrom);
        if(loaded.error){
            return loaded;
        }
        let schedule = loaded.mappings[index].schedule || {};
        loaded.mappings[index].schedule = {enabled: true === enabled, cron: String(schedule.cron || '')};
        return this.save(loaded, []);
    }

    setEnabled(index, expectedFrom, enabled)
    {
        let loaded = this.loadForMapping(index, expectedFrom);
        if(loaded.error){
            return loaded;
        }
        loaded.mappings[index].enabled = true === enabled;
        return this.save(loaded, []);
    }

    findForRun(index, expectedFrom)
    {
        let loaded = this.loadForMapping(index, expectedFrom);
        if(loaded.error){
            return loaded;
        }
        return {mapping: loaded.mappings[index]};
    }

    async normalize(input, existing)
    {
        if(this.identity.isWsl(input)){
            return await this.wslMappingNormalizer.normalize(input);
        }
        if(this.identity.isMysql(input)){
            return this.mysqlMappingNormalizer.normalize(input, existing);
        }
        return this.mappingNormalizer.normalize(input);
    }

    saveEnvironment(result)
    {
        if(!result.environment){
            return '';
        }
        return this.environments.write(result.environment.name, result.environment.data);
    }

    removeEnvironment(mapping)
    {
        if(this.identity.isMysql(mapping)){
            this.environments.remove(mapping.environment);
        }
    }

    async add(input)
    {
        let loaded = this.loadForEdit();
        if(loaded.error){
            return loaded;
        }
        let result = await this.normalize(input);
        if(result.error){
            return result;
        }
        let duplicateError = this.mappingNormalizer.findDuplicate(loaded.mappings, result.mapping, -1);
        if(duplicateError){
            return {error: duplicateError};
        }
        let environmentError = this.saveEnvironment(result);
        if(environmentError){
            return {error: environmentError};
        }
        loaded.mappings.push(result.mapping);
        return this.save(loaded, result.warnings);
    }

    async update(index, expectedFrom, input)
    {
        let loaded = this.loadForMapping(index, expectedFrom);
        if(loaded.error){
            return loaded;
        }
        let existing = loaded.mappings[index];
        let result = await this.normalize(input, existing);
        if(result.error){
            return result;
        }
        let duplicateError = this.mappingNormalizer.findDuplicate(loaded.mappings, result.mapping, index);
        if(duplicateError){
            return {error: duplicateError};
        }
        let environmentError = this.saveEnvironment(result);
        if(environmentError){
            return {error: environmentError};
        }
        // a MySQL mapping changed to another type doesn't need its connection data anymore:
        if(!this.identity.isMysql(result.mapping)){
            this.removeEnvironment(existing);
        }
        loaded.mappings[index] = result.mapping;
        return this.save(loaded, result.warnings);
    }

    remove(index, expectedFrom)
    {
        let loaded = this.loadForMapping(index, expectedFrom);
        if(loaded.error){
            return loaded;
        }
        let removed = loaded.mappings.splice(index, 1)[0];
        let saved = this.save(loaded, []);
        if(!saved.error){
            this.removeEnvironment(removed);
        }
        return saved;
    }

    validateIndex(mappings, index, expectedFrom)
    {
        if(!Number.isInteger(index) || 0 > index || mappings.length <= index){
            return 'That mapping does not exist anymore, refresh the page.';
        }
        // protects against editing the wrong entry when the file changed after the page was loaded:
        if(this.identity.idOf(mappings[index]) !== expectedFrom){
            return 'The mappings changed since the page was loaded, refresh the page and try again.';
        }
        return '';
    }

    save(config, warnings)
    {
        if(!FileHandler.createFolder(this.configurationsPath)){
            return {error: 'Could not create the configurations folder: '+FileHandler.error.message};
        }
        let content = '/**\n * Backup settings and folder mappings, edited from the Backup Tool web panel.\n */\n\n'
            +'module.exports = {\n    settings: '+this.indentJson(config.settings || {})
            +',\n    mappings: '+this.indentJson(config.mappings)+'\n};\n';
        if(!FileHandler.writeFile(this.filePath, content)){
            return {error: 'Could not save configurations/inspect.config.js: '+FileHandler.error.message};
        }
        let saved = this.load();
        if(false === saved || saved.mappings.length !== config.mappings.length){
            return {error: 'The saved configurations/inspect.config.js could not be read back, check the file.'};
        }
        return {settings: saved.settings, mappings: saved.mappings, warnings: warnings};
    }

    indentJson(value)
    {
        return JSON.stringify(value, null, 4).replace(/\n/g, '\n    ');
    }

}

module.exports.MappingsConfig = MappingsConfig;
