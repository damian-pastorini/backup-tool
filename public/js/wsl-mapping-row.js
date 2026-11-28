class WslMappingRow
{

    constructor(props)
    {
        this.dom = props.dom;
        this.api = props.api;
        this.formatter = props.formatter;
        this.panelStatus = props.panelStatus;
        this.messages = props.messages;
        this.confirmModal = props.confirmModal;
        this.panelDialog = props.panelDialog;
        this.folderPicker = props.folderPicker;
        this.startJob = props.startJob;
        this.refresh = props.refresh;
    }

    render(index, mapping, isRunning, shared)
    {
        // shared: the renderers of the mappings list (schedule line, paths, edit and delete buttons)
        let destination = mapping.to[0] || {path: '', exists: false};
        let session = this.findSession(mapping.distro);
        return this.dom.h('div', {class: 'mapping'+(mapping.enabled ? '' : ' is-disabled')}, [
            shared.renderHead(index, mapping, [this.dom.pill('WSL export', 'running')]),
            shared.renderSchedule(index, mapping),
            this.renderDistro(mapping),
            this.dom.h('span', {class: 'arrow', text: '→'}),
            this.dom.h('div', {}, [
                shared.renderPath(destination.path, destination.exists),
                this.renderExportFile(mapping)
            ]),
            this.dom.h('div', {class: 'filters muted', text: 'Format: '+mapping.format+' - each export replaces '
                +'the previous file, which is kept until the new export is complete.'}),
            session ? this.renderSession(session) : '',
            this.renderActions(index, mapping, isRunning, session, shared)
        ]);
    }

    findSession(distro)
    {
        let docker = this.panelStatus.data.docker || {sessions: []};
        return (docker.sessions || []).filter((session) => {
            return session.distro === distro;
        })[0] || false;
    }

    renderDistro(mapping)
    {
        let state = 'checking...';
        let type = 'muted';
        if(mapping.distroChecked){
            state = mapping.distroExists ? (mapping.distroRunning ? 'running' : 'stopped') : 'not installed';
            type = mapping.distroExists ? (mapping.distroRunning ? 'ok' : 'muted') : 'danger';
        }
        let isFound = !mapping.distroChecked || mapping.distroExists;
        return this.dom.h('div', {class: 'path'}, [
            this.dom.h('span', {class: isFound ? 'ok-text' : 'danger-text', text: isFound ? '✓' : '✗'}),
            this.dom.h('code', {text: 'WSL: '+mapping.distro}),
            this.dom.pill(state, type)
        ]);
    }

    renderExportFile(mapping)
    {
        let file = mapping.exportFile;
        if(!file.exists){
            return this.dom.h('div', {class: 'muted', text: 'Not exported yet: '+file.path});
        }
        return this.dom.h('div', {class: 'muted'}, [
            this.dom.h('code', {text: file.path}),
            ' - '+this.formatSize(file.size)+', '+this.formatter.formatDateTime(file.modifiedAt)
        ]);
    }

    renderSession(session)
    {
        return this.dom.h('div', {class: 'mapping-head docker-session'}, [
            this.dom.pill('Docker session running', 'ok'),
            this.dom.h('span', {text: 'since '+this.formatter.formatDateTime(session.startedAt)+', container '}),
            this.dom.h('code', {text: session.container}),
            this.dom.h('button', {type: 'button', class: 'small', text: 'Open shell', onclick: () => {
                this.openShell(session.distro);
            }}),
            this.dom.h('button', {type: 'button', class: 'small danger', text: 'Stop', onclick: () => {
                this.stopSession(session.distro);
            }})
        ]);
    }

    renderActions(index, mapping, isRunning, session, shared)
    {
        let docker = this.panelStatus.data.docker || {available: false, error: ''};
        let hasFile = mapping.exportFile.exists;
        let runButton = (label, extraClass, isBlocked, title, onclick) => {
            let isOff = !mapping.enabled || isBlocked;
            return this.dom.h('button', {
                type: 'button',
                class: 'small'+(extraClass ? ' '+extraClass : ''),
                text: label,
                'data-run-button': '1',
                'data-mapping-disabled': isOff ? '1' : '',
                disabled: isOff || isRunning,
                title: !mapping.enabled ? 'Enable the mapping to run it' : (isBlocked ? title : false),
                onclick: onclick
            });
        };
        let dockerReason = !hasFile ? 'Export the distro first' : (session ? 'A Docker session is already running' : docker.error);
        return this.dom.h('div', {class: 'mapping-actions'}, [
            runButton('Export', 'primary', false, '', () => {
                this.exportMapping(index, mapping);
            }),
            runButton('Run in Docker', '', !hasFile || !!session || !docker.available, dockerReason, () => {
                this.runInDocker(index, mapping);
            }),
            runButton('Import', '', !hasFile, 'Export the distro first', () => {
                this.openImportDialog(index, mapping);
            }),
            shared.renderEditButton(index),
            shared.renderDeleteButton(index, mapping)
        ]);
    }

    async exportMapping(index, mapping)
    {
        let check;
        try{
            check = await this.api.request('/api/wsl/export-check?mapping='+index+'&id='+encodeURIComponent(mapping.id));
        }catch(error){
            this.messages.showMappingsNotice(error.message, 'warn');
            return;
        }
        let lines = [];
        if(check.isRunning){
            lines.push(check.distro+' will be shut down to run the export, and started again when it finishes.'
                +' Its open terminals and the programs started by hand in it are closed; its services start again.');
        }
        if(!check.isRunning){
            lines.push(check.distro+' is not running: it is shut down again after the export is measured, and stays stopped.');
        }
        lines.push('Export file: '+check.file.path);
        lines.push('Estimated size: '+(0 < check.estimateBytes ? this.formatSize(check.estimateBytes) : 'measured when the export starts')
            +', free at the destination: '+this.formatSize(check.freeBytes)+'.');
        let dangerLines = [];
        if(!check.folderExists){
            dangerLines.push('The destination folder does not exist, the export will fail. Create it first.');
        }
        if(check.file.exists){
            dangerLines.push('The file already exists, this export will overwrite it.');
        }
        if(0 < check.estimateBytes && 0 <= check.freeBytes && check.freeBytes < check.estimateBytes){
            dangerLines.push('There may not be enough free space. The export checks it again before shutting the distro down.');
        }
        let isConfirmed = await this.confirmModal.ask({
            title: 'Export '+check.distro+'?',
            lines: lines,
            dangerLines: dangerLines,
            yes: 'Export',
            no: 'Cancel'
        });
        if(isConfirmed){
            this.startJob({action: 'wsl-export', mapping: index, expectedFrom: mapping.id});
        }
    }

    runInDocker(index, mapping)
    {
        this.messages.showMappingsNotice(
            'Loading the export of '+mapping.distro+' into Docker. When it is ready, a console window opens with a'
            +' shell in the container. The container keeps running while the Backup Tool runs, stop it here.',
            'ok'
        );
        this.startJob({action: 'docker-run', mapping: index, expectedFrom: mapping.id});
    }

    async openShell(distro)
    {
        try{
            await this.api.request('/api/docker/shell', {distro: distro});
        }catch(error){
            this.messages.showMappingsNotice(error.message, 'warn');
        }
    }

    async stopSession(distro)
    {
        let isConfirmed = await this.confirmModal.ask({
            title: 'Stop the Docker session of '+distro,
            lines: ['Stopping the docker, proceed?'],
            dangerLines: ['This will kill the containers.'],
            yes: 'Yes',
            no: 'No'
        });
        if(!isConfirmed){
            return;
        }
        this.messages.showMappingsNotice('Stopping the Docker session of '+distro+'...', '');
        try{
            await this.api.request('/api/docker/stop', {distro: distro});
        }catch(error){
            this.messages.showMappingsNotice(error.message, 'warn');
            await this.refresh();
            return;
        }
        this.messages.showMappingsNotice('Docker session of '+distro+' stopped, its container and image were removed.', 'ok');
        await this.refresh();
    }

    openImportDialog(index, mapping)
    {
        let nameInput = this.dom.h('input', {type: 'text', id: 'import-name', value: mapping.distro+'-restored', spellcheck: 'false'});
        let installInput = this.dom.h('input', {type: 'text', id: 'import-install', spellcheck: 'false', placeholder: 'D:\\WSL\\'+mapping.distro+'-restored'});
        let userInput = this.dom.h('input', {type: 'text', id: 'import-user', spellcheck: 'false', placeholder: 'empty = the same user as '+mapping.distro});
        let errorBox = this.dom.h('div', {class: 'danger-text form-error', hidden: true});
        let form = this.dom.h('div', {class: 'dialog-body-inner'}, [
            this.dom.h('p', {text: 'Imports '+mapping.exportFile.path+' as a new WSL distro. '+mapping.distro+' itself is not changed.'}),
            this.dom.h('label', {class: 'field', for: 'import-name'}, [
                this.dom.h('span', {text: 'New distro name (letters, numbers, dots, dashes, underscores; not installed yet)'}),
                nameInput
            ]),
            this.dom.h('div', {class: 'field'}, [
                this.dom.h('span', {text: 'Install folder (new or empty, the new distro disk is saved there)'}),
                this.dom.h('div', {class: 'path-row'}, [
                    installInput,
                    this.dom.h('button', {type: 'button', class: 'small', text: 'Browse...', onclick: () => {
                        this.folderPicker.openPicker(installInput.value, (selectedPath) => {
                            installInput.value = selectedPath;
                        });
                    }})
                ])
            ]),
            this.dom.h('label', {class: 'field', for: 'import-user'}, [
                this.dom.h('span', {text: 'Default user (optional)'}),
                userInput
            ]),
            errorBox,
            this.dom.h('div', {class: 'buttons'}, [
                this.dom.h('button', {type: 'button', class: 'primary', text: 'Import', onclick: () => {
                    if('' === nameInput.value.trim() || '' === installInput.value.trim()){
                        errorBox.textContent = 'Set the new distro name and the install folder.';
                        errorBox.hidden = false;
                        return;
                    }
                    this.dom.byId('dialog').close();
                    this.startJob({
                        action: 'wsl-import',
                        mapping: index,
                        expectedFrom: mapping.id,
                        name: nameInput.value.trim(),
                        installPath: installInput.value.trim(),
                        defaultUser: userInput.value.trim()
                    });
                }}),
                this.dom.h('button', {type: 'button', class: 'ghost', text: 'Cancel', onclick: () => {
                    this.dom.byId('dialog').close();
                }})
            ])
        ]);
        this.dom.byId('dialog').dataset.mode = 'form';
        this.panelDialog.openDialog('Import '+mapping.distro+' as a new distro', [form]);
        this.dom.byId('dialog').addEventListener('close', () => {
            delete this.dom.byId('dialog').dataset.mode;
        }, {once: true});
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
