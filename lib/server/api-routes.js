/**
 * API Routes
 *
 * The web panel's HTTP API: status, jobs, logs and configs, the mappings and settings editor, the cron preview,
 * the folder picker, the WSL distros and export check, and the Docker sessions.
 */

const fs = require('fs');
const { CronExpression } = require('../scheduler/cron-expression');
const { MappingIdentity } = require('../common/mapping-identity');
const { WslCommands } = require('../wsl/wsl-commands');
const { WslExportFile } = require('../wsl/wsl-export-file');

class ApiRoutes
{

    constructor(props)
    {
        this.projectFiles = props.projectFiles;
        this.mappingsConfig = props.mappingsConfig;
        this.folderBrowser = props.folderBrowser;
        this.jobRunner = props.jobRunner;
        this.panelJobs = props.panelJobs;
        this.panelStatus = props.panelStatus;
        this.onShutdown = props.onShutdown;
        this.wslState = props.wslState;
        this.dockerSessions = props.dockerSessions;
        this.identity = new MappingIdentity();
        this.wsl = new WslCommands();
        this.wslExportFile = new WslExportFile();
    }

    register(app)
    {
        this.registerFileRoutes(app);
        this.registerJobRoutes(app);
        this.registerConfigRoutes(app);
        this.registerToolRoutes(app);
        this.registerWslRoutes(app);
    }

    registerFileRoutes(app)
    {
        app.get('/api/status', (req, res) => {
            return res.json(this.panelStatus.fetch());
        });
        app.get('/api/configs/:name', (req, res) => {
            if(!this.projectFiles.isConfigName(req.params.name)){
                return res.status(404).json({error: 'Unknown config.'});
            }
            let details = this.projectFiles.fetchConfigDetails(req.params.name);
            if(!details){
                return res.status(404).json({error: 'Config not found.'});
            }
            return res.json(details);
        });
        app.get('/api/logs/:name', (req, res) => {
            if(!this.projectFiles.isLogName(req.params.name)){
                return res.status(404).json({error: 'Unknown log.'});
            }
            let details = this.projectFiles.fetchLogDetails(req.params.name);
            if(!details){
                return res.status(404).json({error: 'Log not found.'});
            }
            return res.json(details);
        });
        app.get('/raw/logs/:name', (req, res) => {
            if(!this.projectFiles.isLogName(req.params.name)){
                return res.status(404).send('Unknown log.');
            }
            return res.type('text/plain').sendFile(this.projectFiles.logPath(req.params.name));
        });
        app.get('/raw/configs/:name', (req, res) => {
            if(!this.projectFiles.isConfigName(req.params.name)){
                return res.status(404).send('Unknown config.');
            }
            return res.type('text/plain').sendFile(this.projectFiles.configPath(req.params.name));
        });
    }

    registerJobRoutes(app)
    {
        app.get('/api/job', (req, res) => {
            return res.json({job: this.jobRunner.serialize(req.query.from)});
        });
        app.post('/api/run', (req, res) => {
            return this.sendResult(res, this.panelJobs.run(req.body || {}));
        });
        app.post('/api/stop', (req, res) => {
            return res.json({stopping: this.jobRunner.stop()});
        });
        // used by the tray's Exit: stops everything cleanly (Docker sessions too), only from this machine
        app.post('/api/shutdown', (req, res) => {
            if(!this.isLocalRequest(req)){
                return res.status(403).json({error: 'Only allowed from this machine.'});
            }
            res.json({stopping: true});
            setTimeout(() => {
                this.onShutdown();
            }, 100);
        });
    }

    registerConfigRoutes(app)
    {
        app.post('/api/mappings', async (req, res) => {
            return this.sendResult(res, await this.mappingsConfig.add(req.body || {}));
        });
        app.put('/api/mappings/:index', async (req, res) => {
            let body = req.body || {};
            return this.sendResult(res, await this.mappingsConfig.update(Number(req.params.index), body.expectedFrom, body.mapping || {}));
        });
        app.delete('/api/mappings/:index', (req, res) => {
            return this.sendResult(res, this.mappingsConfig.remove(Number(req.params.index), String(req.query.from || '')));
        });
        app.put('/api/mappings/:index/enabled', (req, res) => {
            let body = req.body || {};
            return this.sendResult(res, this.mappingsConfig.setEnabled(Number(req.params.index), body.expectedFrom, body.enabled));
        });
        app.put('/api/settings', (req, res) => {
            return this.sendResult(res, this.mappingsConfig.updateSettings(req.body || {}));
        });
        app.put('/api/mappings/:index/schedule', (req, res) => {
            let body = req.body || {};
            return this.sendResult(res, this.mappingsConfig.setScheduleEnabled(Number(req.params.index), body.expectedFrom, body.enabled));
        });
    }

    registerToolRoutes(app)
    {
        app.get('/api/cron', (req, res) => {
            let expression = new CronExpression(String(req.query.expression || ''));
            if(!expression.isValid()){
                return res.json({valid: false, error: expression.error});
            }
            let nextRuns = expression.nextRuns(new Date(), 3).map((date) => {
                return date.toISOString();
            });
            return res.json({valid: true, description: expression.describe(), nextRuns: nextRuns});
        });
        app.get('/api/browse', async (req, res) => {
            return this.sendResult(res, await this.folderBrowser.list(req.query.path || ''));
        });
        app.post('/api/folders', async (req, res) => {
            let body = req.body || {};
            return this.sendResult(res, await this.folderBrowser.createFolder(body.parent, body.name));
        });
    }

    registerWslRoutes(app)
    {
        app.get('/api/wsl/distros', async (req, res) => {
            return res.json(await this.wslState.list());
        });
        app.get('/api/wsl/export-check', async (req, res) => {
            return this.sendResult(res, await this.checkExport(Number(req.query.mapping), String(req.query.id || '')));
        });
        app.post('/api/docker/stop', async (req, res) => {
            let body = req.body || {};
            return this.sendResult(res, await this.dockerSessions.stop(String(body.distro || '')));
        });
        app.post('/api/docker/shell', (req, res) => {
            let body = req.body || {};
            return this.sendResult(res, this.dockerSessions.openShell(String(body.distro || '')));
        });
    }

    async checkExport(index, expectedId)
    {
        // what the Export confirmation shows: whether the file will be overwritten, the free space and an estimate
        let found = this.mappingsConfig.findForRun(index, expectedId);
        if(found.error){
            return found;
        }
        let mapping = found.mapping;
        if(!this.identity.isWsl(mapping)){
            return {error: 'Mapping #'+(index+1)+' is not a WSL mapping.'};
        }
        let file = this.wslExportFile.describe(mapping);
        let folder = this.wslExportFile.folderOf(mapping);
        let isRunning = await this.wsl.isRunning(mapping.distro);
        let estimateBytes = file.exists ? file.size : 0;
        // only measured when it's running: measuring starts a stopped distro, the export measures it anyway
        if(isRunning){
            let used = await this.wsl.usedBytes(mapping.distro);
            estimateBytes = Math.max(estimateBytes, used.bytes);
        }
        return {
            distro: mapping.distro,
            isRunning: isRunning,
            file: file,
            folderExists: '' !== folder && fs.existsSync(folder),
            freeBytes: await this.wslExportFile.freeBytes(folder),
            estimateBytes: Math.round(estimateBytes*1.1)
        };
    }

    sendResult(res, result)
    {
        if(result.error){
            return res.status(400).json(result);
        }
        return res.json(result);
    }

    isLocalRequest(req)
    {
        let address = String(req.socket.remoteAddress || '');
        return '127.0.0.1' === address || '::1' === address || '::ffff:127.0.0.1' === address;
    }

}

module.exports.ApiRoutes = ApiRoutes;
