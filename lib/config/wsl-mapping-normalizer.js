/**
 * WSL Mapping Normalizer
 *
 * Validates a WSL mapping edited in the web panel ({type: 'wsl', distro, to: [folder], format, enabled, schedule})
 * and returns it in the format saved in the config, with warnings for a distro or folder that doesn't exist now.
 */

const { FileHandler } = require('@reldens/server-utils');
const { FolderPathRules } = require('./folder-path-rules');
const { ScheduleNormalizer } = require('./schedule-normalizer');
const { WslCommands } = require('../wsl/wsl-commands');
const { WslExportFile } = require('../wsl/wsl-export-file');

class WslMappingNormalizer
{

    constructor()
    {
        this.pathRules = new FolderPathRules();
        this.scheduleNormalizer = new ScheduleNormalizer();
        this.wsl = new WslCommands();
        this.exportFile = new WslExportFile();
    }

    async normalize(input)
    {
        let warnings = [];
        let distro = String(input.distro || '').trim();
        if('' === distro){
            return {error: 'Choose the WSL distro to export.'};
        }
        if(!this.wsl.isValidName(distro)){
            return {error: 'Invalid distro name: '+distro};
        }
        if(!(await this.wsl.findDistro(distro))){
            warnings.push('The distro '+distro+' is not installed right now.');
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
        let format = String(input.format || this.exportFile.defaultFormat);
        if(-1 === this.exportFile.formats.indexOf(format)){
            return {error: 'The export format must be '+this.exportFile.formats.join(' or ')+'.'};
        }
        let schedule = this.scheduleNormalizer.normalize(input.schedule, 'The mapping schedule');
        if(schedule.error){
            return schedule;
        }
        return {
            warnings: warnings,
            mapping: {
                type: 'wsl',
                distro: distro,
                to: [folder],
                format: format,
                enabled: false !== input.enabled,
                schedule: schedule
            }
        };
    }

}

module.exports.WslMappingNormalizer = WslMappingNormalizer;
