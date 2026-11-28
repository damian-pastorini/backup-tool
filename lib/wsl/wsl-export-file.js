/**
 * WSL Export File
 *
 * Where a WSL mapping saves its export: <destination folder>\<distro>.tar (or .tar.gz). Each export replaces that
 * file; while it runs, the previous one is kept as original-YYYY-MM-DD-HH-MM-SS-<distro>.tar, so a failed export
 * never loses the last good backup. Also reads the free space of a folder's drive. No dependencies.
 */

const fs = require('fs');
const path = require('path');
const { DateStamp } = require('../common/date-stamp');

class WslExportFile
{

    constructor()
    {
        this.dateStamp = new DateStamp();
        this.formats = ['tar', 'tar.gz'];
        this.defaultFormat = 'tar';
    }

    formatOf(mapping)
    {
        let format = String(mapping && mapping.format || '');
        return -1 !== this.formats.indexOf(format) ? format : this.defaultFormat;
    }

    folderOf(mapping)
    {
        let to = mapping && Array.isArray(mapping.to) ? mapping.to : [];
        return String(to[0] || '');
    }

    fileName(mapping)
    {
        return String(mapping.distro || '')+'.'+this.formatOf(mapping);
    }

    filePath(mapping)
    {
        let folder = this.folderOf(mapping);
        if('' === folder){
            return '';
        }
        return path.join(folder, this.fileName(mapping));
    }

    originalPath(mapping, date)
    {
        return path.join(this.folderOf(mapping), 'original-'+this.dateStamp.dashed(date)+'-'+this.fileName(mapping));
    }

    describe(mapping)
    {
        let filePath = this.filePath(mapping);
        let info = {path: filePath, exists: false, size: 0, modifiedAt: ''};
        if('' === filePath){
            return info;
        }
        try{
            let stats = fs.statSync(filePath);
            if(stats.isFile()){
                info.exists = true;
                info.size = stats.size;
                info.modifiedAt = stats.mtime.toISOString();
            }
        }catch(error){
            // not exported yet
        }
        return info;
    }

    async freeBytes(folder)
    {
        try{
            let stats = await fs.promises.statfs(folder);
            return Number(stats.bavail)*Number(stats.bsize);
        }catch(error){
            return -1;
        }
    }

    formatSize(bytes)
    {
        if(!Number.isFinite(bytes) || 0 > bytes){
            return 'unknown';
        }
        if(1073741824 <= bytes){
            return (Math.round(bytes/1073741824*10)/10)+' GB';
        }
        return (Math.round(bytes/1048576*10)/10)+' MB';
    }

}

module.exports.WslExportFile = WslExportFile;
