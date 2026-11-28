/**
 * Mapping Selection
 *
 * Which mappings of a folder config a script runs: the ones given with --mapping (numbered from 1 in the config
 * order), or every mapping except the ones with "enabled: false". WSL and MySQL mappings are never inspected or
 * synced, they are exported with run-wsl-export.js and run-mysql-export.js. No dependencies.
 */

const { MappingIdentity } = require('../common/mapping-identity');

class MappingSelection
{

    constructor(props)
    {
        this.selectedNumbers = props.selectedNumbers;
        this.identity = new MappingIdentity();
    }

    isExplicit()
    {
        return 0 < this.selectedNumbers.length;
    }

    findMissing(mappings)
    {
        for(let number of this.selectedNumbers){
            if(mappings.length < number){
                return 'There is no mapping #'+number+', the config has '+mappings.length+' mappings.';
            }
            if(this.identity.isWsl(mappings[number-1])){
                return 'Mapping #'+number+' is a WSL mapping, export it with: node run-wsl-export.js --mapping='+number;
            }
            if(this.identity.isMysql(mappings[number-1])){
                return 'Mapping #'+number+' is a MySQL mapping, export it with: node run-mysql-export.js --mapping='+number;
            }
        }
        return '';
    }

    isIncluded(index, mapping)
    {
        if(!this.identity.isFolder(mapping)){
            return false;
        }
        // an explicit --mapping selection runs those mappings even when they are disabled:
        if(this.isExplicit()){
            return -1 !== this.selectedNumbers.indexOf(index+1);
        }
        return false !== mapping.enabled;
    }

    describe(mappings)
    {
        if(this.isExplicit()){
            return 'selected #'+this.selectedNumbers.join(', #');
        }
        let folderMappings = mappings.filter((mapping) => {
            return this.identity.isFolder(mapping);
        });
        let enabledCount = folderMappings.filter((mapping) => {
            return false !== mapping.enabled;
        }).length;
        return 'all enabled ('+enabledCount+' of '+folderMappings.length+')';
    }

}

module.exports.MappingSelection = MappingSelection;
