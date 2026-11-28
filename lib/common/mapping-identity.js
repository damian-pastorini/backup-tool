/**
 * Mapping Identity
 *
 * The mapping types of configurations/inspect.config.js and how each one is identified: a folder mapping by its
 * source folder ("from"), a WSL mapping by its distro ("wsl:Ubuntu-24.04"), a MySQL mapping by its environment file
 * ("mysql:localhost-reldens.json"). The panel sends this id back when it
 * edits or runs a mapping, so the server can check the config did not change in between. No dependencies.
 */

class MappingIdentity
{

    constructor()
    {
        this.folderType = 'folders';
        this.wslType = 'wsl';
        this.mysqlType = 'mysql';
    }

    typeOf(mapping)
    {
        if(mapping && (this.wslType === mapping.type || this.mysqlType === mapping.type)){
            return mapping.type;
        }
        return this.folderType;
    }

    isFolder(mapping)
    {
        return this.folderType === this.typeOf(mapping);
    }

    isMysql(mapping)
    {
        return this.mysqlType === this.typeOf(mapping);
    }

    isWsl(mapping)
    {
        return this.wslType === this.typeOf(mapping);
    }

    idOf(mapping)
    {
        if(!mapping){
            return '';
        }
        if(this.isWsl(mapping)){
            return 'wsl:'+String(mapping.distro || '');
        }
        if(this.isMysql(mapping)){
            return 'mysql:'+String(mapping.environment || '');
        }
        return String(mapping.from || '');
    }

    describe(mapping)
    {
        if(this.isWsl(mapping)){
            return 'WSL '+String(mapping.distro || '');
        }
        if(this.isMysql(mapping)){
            return 'MySQL '+String(mapping.environment || '').replace(/\.json$/, '');
        }
        return String(mapping.from || '');
    }

}

module.exports.MappingIdentity = MappingIdentity;
