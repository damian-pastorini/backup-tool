/**
 * Environment Files
 *
 * The connection data of the MySQL mappings (database and SSH passwords included) lives in environments/<name>.json,
 * one file per mapping, never in configurations/inspect.config.js: that folder can be its own repository, while
 * environments/ is ignored by git. The mapping only keeps the file name ("environment"). No dependencies.
 */

const fs = require('fs');
const path = require('path');

class EnvironmentFiles
{

    constructor(props)
    {
        this.folderPath = path.join(props.rootPath, 'environments');
        this.namePattern = /^[A-Za-z0-9_.-]{1,120}\.json$/;
    }

    isValidName(name)
    {
        return this.namePattern.test(String(name || '')) && '.json' !== name;
    }

    filePath(name)
    {
        return path.join(this.folderPath, name);
    }

    exists(name)
    {
        return this.isValidName(name) && fs.existsSync(this.filePath(name));
    }

    read(name)
    {
        if(!this.isValidName(name)){
            return {error: 'Invalid environment file name: '+name};
        }
        let filePath = this.filePath(name);
        if(!fs.existsSync(filePath)){
            return {error: 'The environment file does not exist: '+filePath};
        }
        try{
            return {data: JSON.parse(fs.readFileSync(filePath, 'utf8'))};
        }catch(error){
            return {error: 'Could not read '+filePath+': '+error.message};
        }
    }

    write(name, data)
    {
        if(!this.isValidName(name)){
            return 'Invalid environment file name: '+name;
        }
        try{
            fs.mkdirSync(this.folderPath, {recursive: true});
            fs.writeFileSync(this.filePath(name), JSON.stringify(data, null, 4)+'\n', 'utf8');
            return '';
        }catch(error){
            return 'Could not save '+this.filePath(name)+': '+error.message;
        }
    }

    remove(name)
    {
        if(!this.exists(name)){
            return;
        }
        try{
            fs.unlinkSync(this.filePath(name));
        }catch(error){
            // left behind, it only holds the data of a mapping that no longer exists
        }
    }

    newName(baseName)
    {
        let base = String(baseName || 'mysql').replace(/[^A-Za-z0-9_-]+/g, '_').substring(0, 100) || 'mysql';
        for(let attempt = 1; attempt < 1000; attempt++){
            let name = base+(1 === attempt ? '' : '-'+attempt)+'.json';
            if(!fs.existsSync(this.filePath(name))){
                return name;
            }
        }
        return base+'-'+Date.now()+'.json';
    }

}

module.exports.EnvironmentFiles = EnvironmentFiles;
