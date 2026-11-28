/**
 * WSL State
 *
 * The installed WSL distros and which ones are running, for the web panel. The status endpoint is synchronous, so
 * the last result is kept and refreshed in the background; list() always reads them again.
 */

const { WslCommands } = require('../wsl/wsl-commands');

class WslState
{

    constructor()
    {
        this.wsl = new WslCommands();
        this.state = {distros: [], running: [], checkedAt: 0};
        this.refreshIntervalMs = 15000;
        this.isRefreshing = false;
    }

    async list()
    {
        if(!this.wsl.isSupported()){
            return {supported: false, distros: []};
        }
        let distros = await this.wsl.listDistros();
        let running = await this.wsl.listRunning();
        this.state = {distros: distros, running: running, checkedAt: Date.now()};
        return {supported: true, distros: this.describeDistros()};
    }

    describeDistros()
    {
        return this.state.distros.map((distro) => {
            return {
                name: distro.name,
                running: -1 !== this.state.running.indexOf(distro.name),
                version: distro.version,
                basePath: distro.basePath
            };
        });
    }

    annotate(mapping)
    {
        if(Date.now()-this.state.checkedAt > this.refreshIntervalMs){
            this.refresh();
        }
        let found = this.state.distros.filter((distro) => {
            return distro.name === mapping.distro;
        })[0];
        mapping.distroChecked = 0 < this.state.checkedAt;
        mapping.distroExists = !!found;
        mapping.distroRunning = -1 !== this.state.running.indexOf(mapping.distro);
        return mapping;
    }

    async refresh()
    {
        if(this.isRefreshing || !this.wsl.isSupported()){
            return;
        }
        this.isRefreshing = true;
        try{
            await this.list();
        }catch(error){
            // kept as it was, retried on the next status
        }finally{
            this.isRefreshing = false;
        }
    }

}

module.exports.WslState = WslState;
