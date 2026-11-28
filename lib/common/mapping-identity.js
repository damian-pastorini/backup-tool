/**
 * Mapping Identity
 *
 * The two mapping types of configurations/inspect.config.js and how each one is identified: a folder mapping by its
 * source folder ("from"), a WSL mapping by its distro ("wsl:Ubuntu-24.04"). The panel sends this id back when it
 * edits or runs a mapping, so the server can check the config did not change in between. No dependencies.
 */

class MappingIdentity
{

    constructor()
    {
        this.folderType = 'folders';
        this.wslType = 'wsl';
    }

    typeOf(mapping)
    {
        return mapping && this.wslType === mapping.type ? this.wslType : this.folderType;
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
        return String(mapping.from || '');
    }

    describe(mapping)
    {
        if(this.isWsl(mapping)){
            return 'WSL '+String(mapping.distro || '');
        }
        return String(mapping.from || '');
    }

}

module.exports.MappingIdentity = MappingIdentity;
