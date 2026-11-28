/**
 * MySQL Dump Files
 *
 * The names of the dumps of a MySQL mapping, [database host]-[tunnel host]-[database]-[Y-m-d-H-i-s].sql (without the
 * tunnel host when there's no SSH tunnel, every dot replaced by an underscore), and the rotation: after a successful
 * export, only the newest "rotate" previous dumps of the mapping are kept. No dependencies.
 */

const fs = require('fs');
const path = require('path');
const { DateStamp } = require('../common/date-stamp');

class MysqlDumpFiles
{

    constructor()
    {
        this.dateStamp = new DateStamp();
        this.datePattern = '\\d{4}-\\d{2}-\\d{2}-\\d{2}-\\d{2}-\\d{2}';
        this.defaultRotate = 4;
    }

    namePart(value)
    {
        return String(value || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
    }

    prefix(environment)
    {
        let parts = [this.namePart(environment.host)];
        if(environment.ssh && true === environment.ssh.enabled){
            parts.push(this.namePart(environment.ssh.host));
        }
        parts.push(this.namePart(environment.database));
        return parts.join('-');
    }

    fileName(environment, date)
    {
        return this.prefix(environment)+'-'+this.dateStamp.dashed(date)+'.sql';
    }

    rotateOf(mapping)
    {
        let rotate = Number(mapping && mapping.rotate);
        return Number.isInteger(rotate) && 0 <= rotate ? rotate : this.defaultRotate;
    }

    list(folder, environment)
    {
        // newest first: the date in the name sorts the same way as the time
        let pattern = new RegExp('^'+this.escape(this.prefix(environment))+'-'+this.datePattern+'\\.sql$');
        let names = [];
        try{
            names = fs.readdirSync(folder).filter((name) => {
                return pattern.test(name);
            });
        }catch(error){
            return [];
        }
        return names.sort().reverse().map((name) => {
            return path.join(folder, name);
        });
    }

    describeLatest(folder, environment)
    {
        let dumps = this.list(folder, environment);
        let info = {count: dumps.length, path: '', size: 0, modifiedAt: ''};
        if(0 === dumps.length){
            return info;
        }
        info.path = dumps[0];
        try{
            let stats = fs.statSync(dumps[0]);
            info.size = stats.size;
            info.modifiedAt = stats.mtime.toISOString();
        }catch(error){
            // removed in between
        }
        return info;
    }

    escape(text)
    {
        return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

}

module.exports.MysqlDumpFiles = MysqlDumpFiles;
