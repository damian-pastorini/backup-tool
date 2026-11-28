/**
 * Distro Lock
 *
 * Stops two exports, imports or Docker imports of the same distro from running at the same time, from the panel or
 * a schedule (even from two mappings of the same distro): logs/wsl-<distro>.lock holds the process id while one runs.
 * A lock whose process is gone is taken over. No dependencies.
 */

const fs = require('fs');
const path = require('path');

class DistroLock
{

    constructor(props)
    {
        this.lockPath = path.join(props.logsPath, 'wsl-'+props.distro+'.lock');
        this.isHeld = false;
    }

    acquire(action)
    {
        fs.mkdirSync(path.dirname(this.lockPath), {recursive: true});
        for(let attempt = 0; attempt < 2; attempt++){
            try{
                fs.writeFileSync(this.lockPath, JSON.stringify({pid: process.pid, action: action}), {flag: 'wx'});
                this.isHeld = true;
                return '';
            }catch(error){
                if('EEXIST' !== error.code){
                    return 'Could not create '+this.lockPath+': '+error.message;
                }
            }
            let owner = this.readOwner();
            if(owner && this.isAlive(owner.pid)){
                return 'Another '+(owner.action || 'job')+' of this distro is running (process '+owner.pid+').';
            }
            try{
                fs.unlinkSync(this.lockPath);
            }catch(error){
                // another process may have taken it over, the next attempt tells
            }
        }
        return 'Could not lock '+this.lockPath+', try again.';
    }

    readOwner()
    {
        try{
            return JSON.parse(fs.readFileSync(this.lockPath, 'utf8'));
        }catch(error){
            return false;
        }
    }

    isAlive(pid)
    {
        if(!Number.isInteger(pid) || 0 >= pid){
            return false;
        }
        try{
            process.kill(pid, 0);
            return true;
        }catch(error){
            return 'EPERM' === error.code;
        }
    }

    release()
    {
        if(!this.isHeld){
            return;
        }
        this.isHeld = false;
        try{
            fs.unlinkSync(this.lockPath);
        }catch(error){
            // already gone
        }
    }

}

module.exports.DistroLock = DistroLock;
